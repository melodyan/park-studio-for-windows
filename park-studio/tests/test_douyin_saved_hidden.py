"""测试：抖音喜欢/收藏本地软删除（hidden）、已移除视图恢复、以及再次同步自动跳过。"""
from __future__ import annotations

import gc
import os
import sqlite3
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from park_studio import app as app_mod, config, dailies, db


def _with_temp_env(fn) -> None:
    prev_env = os.environ.get("PARK_STUDIO_DATA")
    with tempfile.TemporaryDirectory(prefix="ps_dy_hidden_", ignore_cleanup_errors=True) as td:
        tmp_path = Path(td)
        os.environ["PARK_STUDIO_DATA"] = str(tmp_path / "data")
        try:
            fn(tmp_path)
            gc.collect()
        finally:
            if prev_env is None:
                os.environ.pop("PARK_STUDIO_DATA", None)
            else:
                os.environ["PARK_STUDIO_DATA"] = prev_env


def test_legacy_migration_adds_hidden_columns(tmp_path: Path | None = None) -> None:
    def _run(root: Path) -> None:
        db_file = root / "legacy.db"
        conn = sqlite3.connect(db_file)
        conn.row_factory = sqlite3.Row
        conn.execute(
            """CREATE TABLE douyin_saved_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                aweme_id TEXT NOT NULL,
                source_type TEXT NOT NULL DEFAULT 'like',
                title TEXT NOT NULL DEFAULT '',
                desc TEXT NOT NULL DEFAULT '',
                author TEXT NOT NULL DEFAULT '',
                author_sec_uid TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL DEFAULT '',
                cover_url TEXT NOT NULL DEFAULT '',
                duration_ms INTEGER NOT NULL DEFAULT 0,
                digg_count INTEGER NOT NULL DEFAULT 0,
                comment_count INTEGER NOT NULL DEFAULT 0,
                collect_count INTEGER NOT NULL DEFAULT 0,
                share_count INTEGER NOT NULL DEFAULT 0,
                create_time INTEGER NOT NULL DEFAULT 0,
                day TEXT NOT NULL DEFAULT '',
                synced_at TEXT NOT NULL DEFAULT '',
                UNIQUE(aweme_id, source_type)
            )"""
        )
        conn.execute(
            """INSERT INTO douyin_saved_items(aweme_id, source_type, title, desc, day, synced_at)
               VALUES ('111', 'like', '旧记录', '旧描述', '2026-12-20', '2026-12-20 10:00')"""
        )
        conn.commit()

        # 先验证 db.init_db 迁移旧表
        db.init_db(conn)
        cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(douyin_saved_items)").fetchall()}
        assert "hidden" in cols
        assert "hidden_at" in cols

        row = conn.execute("SELECT hidden, hidden_at FROM douyin_saved_items WHERE aweme_id='111'").fetchone()
        assert int(row["hidden"]) == 0
        assert row["hidden_at"] == ""

        # 再验证 dailies._ensure_douyin_saved_table 对缺失列的幂等迁移
        db_file2 = root / "legacy2.db"
        conn2 = sqlite3.connect(db_file2)
        conn2.row_factory = sqlite3.Row
        conn2.execute(
            """CREATE TABLE douyin_saved_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                aweme_id TEXT NOT NULL,
                source_type TEXT NOT NULL DEFAULT 'like',
                title TEXT NOT NULL DEFAULT '',
                desc TEXT NOT NULL DEFAULT '',
                author TEXT NOT NULL DEFAULT '',
                author_sec_uid TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL DEFAULT '',
                cover_url TEXT NOT NULL DEFAULT '',
                duration_ms INTEGER NOT NULL DEFAULT 0,
                digg_count INTEGER NOT NULL DEFAULT 0,
                comment_count INTEGER NOT NULL DEFAULT 0,
                collect_count INTEGER NOT NULL DEFAULT 0,
                share_count INTEGER NOT NULL DEFAULT 0,
                create_time INTEGER NOT NULL DEFAULT 0,
                day TEXT NOT NULL DEFAULT '',
                synced_at TEXT NOT NULL DEFAULT '',
                UNIQUE(aweme_id, source_type)
            )"""
        )
        conn2.commit()
        dailies._ensure_douyin_saved_table(conn2)
        cols2 = {str(r[1]) for r in conn2.execute("PRAGMA table_info(douyin_saved_items)").fetchall()}
        assert "hidden" in cols2
        assert "hidden_at" in cols2
        assert "play_url" in cols2
        assert "transcript" in cols2
        assert "comments_json" in cols2
        assert "extracted_at" in cols2

        conn.close()
        conn2.close()

    if tmp_path is None:
        _with_temp_env(_run)
    else:
        _run(tmp_path)


def test_soft_delete_skip_on_resync_and_restore(tmp_path: Path | None = None) -> None:
    def _run(root: Path) -> None:
        config.save_config({"obsidianPath": str(root / "empty_obs")})
        db_file = root / "data" / "studio.db"
        app = app_mod.create_app(db_file, start_proactive=False)
        client = TestClient(app)

        conn = db.connect(db_file)
        try:
            # 1. 初次同步插入 2 条喜欢 + 1 条收藏
            res1 = dailies._upsert_douyin_saved_rows(
                conn,
                [
                    {
                        "aweme_id": "1001",
                        "source_type": "like",
                        "desc": "第一条喜欢视频",
                        "author": "作者A",
                        "create_time": 1798000000,
                    },
                    {
                        "aweme_id": "1002",
                        "source_type": "like",
                        "desc": "第二条喜欢视频",
                        "author": "作者B",
                        "create_time": 1798003600,
                    },
                    {
                        "aweme_id": "2001",
                        "source_type": "favorite",
                        "desc": "一条收藏视频",
                        "author": "作者C",
                        "create_time": 1798007200,
                    },
                ],
                now_str="2026-12-25 21:00",
                today_iso="2026-12-25",
            )
            conn.commit()
            assert res1 == {"newCount": 3, "skippedHidden": 0}

            r_list = client.get("/api/source/saved")
            assert r_list.status_code == 200
            d1 = r_list.json()
            assert d1["counts"]["all"] == 3
            assert d1["counts"]["douyin_like"] == 2
            assert d1["counts"]["douyin_favorite"] == 1
            assert d1["counts"]["hidden"] == 0

            # 2. 参数校验
            assert client.post("/api/source/saved/douyin-hidden", json={}).status_code == 400
            assert (
                client.post(
                    "/api/source/saved/douyin-hidden",
                    json={"aweme_id": "999999", "source_type": "like", "hidden": True},
                ).status_code
                == 404
            )

            # 3. 本地移除 1001
            r_hide = client.post(
                "/api/source/saved/douyin-hidden",
                json={"aweme_id": "1001", "source_type": "like", "hidden": True},
            )
            assert r_hide.status_code == 200
            hd = r_hide.json()
            assert hd["ok"] is True
            assert hd["hidden"] is True
            assert hd["hiddenAt"]
            assert hd["savedDaily"]["counts"]["all"] == 2
            assert hd["savedDaily"]["counts"]["douyin_like"] == 1
            assert hd["savedDaily"]["counts"]["hidden"] == 1

            # 验证默认和 douyin_like 不包含 1001
            d_all = client.get("/api/source/saved").json()
            assert {x["awemeId"] for x in d_all["items"]} == {"1002", "2001"}
            d_like = client.get("/api/source/saved?source=douyin_like").json()
            assert {x["awemeId"] for x in d_like["items"]} == {"1002"}

            # 验证已移除视图包含 1001 且带 hidden=True / hiddenAt
            d_hid = client.get("/api/source/saved?source=hidden").json()
            assert d_hid["total"] == 1
            assert len(d_hid["items"]) == 1
            hid_item = d_hid["items"][0]
            assert hid_item["awemeId"] == "1001"
            assert hid_item["hidden"] is True
            assert hid_item["hiddenAt"]

            # 4. 再次同步：包含已移除的 1001（甚至标题变更）、已存在的 1002、以及新增的 1003
            res2 = dailies._upsert_douyin_saved_rows(
                conn,
                [
                    {
                        "aweme_id": "1001",
                        "source_type": "like",
                        "desc": "如果被覆盖就会出现这个新标题",
                        "author": "作者A",
                        "create_time": 1798000000,
                    },
                    {
                        "aweme_id": "1002",
                        "source_type": "like",
                        "desc": "第二条喜欢视频（已更新）",
                        "author": "作者B",
                        "create_time": 1798003600,
                    },
                    {
                        "aweme_id": "1003",
                        "source_type": "like",
                        "desc": "新增喜欢视频",
                        "author": "作者D",
                        "create_time": 1798010800,
                    },
                ],
                now_str="2026-12-25 22:00",
                today_iso="2026-12-25",
            )
            conn.commit()
            assert res2 == {"newCount": 1, "skippedHidden": 1}

            # 1001 依然隐藏且标题未被覆盖；1002 已更新；1003 已新增
            d_after = client.get("/api/source/saved").json()
            assert d_after["counts"]["all"] == 3
            assert d_after["counts"]["hidden"] == 1
            assert {x["awemeId"] for x in d_after["items"]} == {"1002", "1003", "2001"}
            item_1002 = next(x for x in d_after["items"] if x["awemeId"] == "1002")
            assert "已更新" in item_1002["desc"]
            d_hid_after = client.get("/api/source/saved?source=hidden").json()
            assert d_hid_after["items"][0]["awemeId"] == "1001"
            assert d_hid_after["items"][0]["desc"] == "第一条喜欢视频"

            # 5. 恢复 1001
            r_unhide = client.post(
                "/api/source/saved/douyin-hidden",
                json={"aweme_id": "1001", "source_type": "like", "hidden": False},
            )
            assert r_unhide.status_code == 200
            uhd = r_unhide.json()
            assert uhd["ok"] is True
            assert uhd["hidden"] is False
            assert uhd["hiddenAt"] == ""
            assert uhd["savedDaily"]["counts"]["all"] == 4
            assert uhd["savedDaily"]["counts"]["hidden"] == 0

            d_restored = client.get("/api/source/saved").json()
            assert {x["awemeId"] for x in d_restored["items"]} == {"1001", "1002", "1003", "2001"}
            d_hid_empty = client.get("/api/source/saved?source=hidden").json()
            assert d_hid_empty["total"] == 0
            assert d_hid_empty["items"] == []
        finally:
            conn.close()
            client.close()
            del client, app
            gc.collect()

    if tmp_path is None:
        _with_temp_env(_run)
    else:
        _run(tmp_path)


if __name__ == "__main__":
    test_legacy_migration_adds_hidden_columns()
    test_soft_delete_skip_on_resync_and_restore()
    print("ALL TESTS PASSED: test_douyin_saved_hidden.py")

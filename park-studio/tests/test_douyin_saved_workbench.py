"""测试：个人收藏工作台升级（收件箱流转、自定义标签、跨字段搜索、多维筛选排序、真分页突破 200 条上限）。"""
from __future__ import annotations

import os
import sqlite3
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from park_studio import app as app_mod, config, dailies, db

CN = timezone(timedelta(hours=8))


def _with_temp_env(fn) -> None:
    prev_env = os.environ.get("PARK_STUDIO_DATA")
    with tempfile.TemporaryDirectory(prefix="ps_dy_wb_", ignore_cleanup_errors=True) as td:
        tmp_path = Path(td)
        os.environ["PARK_STUDIO_DATA"] = str(tmp_path / "data")
        try:
            fn(tmp_path)
        finally:
            if prev_env is None:
                os.environ.pop("PARK_STUDIO_DATA", None)
            else:
                os.environ["PARK_STUDIO_DATA"] = prev_env


def test_legacy_migration_adds_workbench_columns() -> None:
    def _run(root: Path) -> None:
        db_file = root / "legacy_wb.db"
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
               VALUES ('555', 'like', '旧收藏', '描述', '2026-12-20', '2026-12-20 10:00')"""
        )
        conn.commit()
        db.init_db(conn)
        cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(douyin_saved_items)").fetchall()}
        for col in ("hidden", "hidden_at", "status", "topic_id", "status_updated_at", "tags_json"):
            assert col in cols, f"missing column {col}"
        row = conn.execute(
            "SELECT status, topic_id, status_updated_at, tags_json FROM douyin_saved_items WHERE aweme_id='555'"
        ).fetchone()
        assert row["status"] == "inbox"
        assert int(row["topic_id"]) == 0
        assert row["status_updated_at"] == ""
        assert row["tags_json"] == "[]"
        conn.close()

    _with_temp_env(_run)


def test_workflow_tags_search_filter_sort_and_sync_preservation() -> None:
    def _run(root: Path) -> None:
        config.save_config({"obsidianPath": str(root / "empty_obs")})
        db_file = root / "data" / "studio.db"
        app = app_mod.create_app(db_file, start_proactive=False)
        client = TestClient(app)
        conn = db.connect(db_file)
        try:
            now_dt = datetime.now(CN)
            d_recent = (now_dt - timedelta(days=2)).strftime("%Y-%m-%d")
            d_mid = (now_dt - timedelta(days=15)).strftime("%Y-%m-%d")
            d_old = (now_dt - timedelta(days=65)).strftime("%Y-%m-%d")
            ts_recent = int((now_dt - timedelta(days=2)).timestamp())
            ts_mid = int((now_dt - timedelta(days=15)).timestamp())
            ts_old = int((now_dt - timedelta(days=65)).timestamp())

            dailies._upsert_douyin_saved_rows(
                conn,
                [
                    {
                        "aweme_id": "a1",
                        "source_type": "like",
                        "desc": "AI 自动剪辑提效方法",
                        "author": "甲作者",
                        "digg_count": 500,
                        "comment_count": 20,
                        "create_time": ts_recent,
                    },
                    {
                        "aweme_id": "a2",
                        "source_type": "like",
                        "desc": "普通日常 vlog",
                        "author": "甲作者",
                        "digg_count": 12000,
                        "comment_count": 80,
                        "create_time": ts_mid,
                    },
                    {
                        "aweme_id": "a3",
                        "source_type": "favorite",
                        "desc": "三个高转化钩子案例",
                        "author": "乙作者",
                        "digg_count": 300,
                        "comment_count": 500,
                        "create_time": ts_old,
                    },
                ],
                now_str="2026-12-25 20:00",
                today_iso=now_dt.strftime("%Y-%m-%d"),
            )
            # 给 a2 写入转写原文（用于测试搜索转写原文和已转写排序）与不同的 synced_at
            conn.execute(
                "UPDATE douyin_saved_items SET transcript=?, synced_at=? WHERE aweme_id='a2'",
                ("这里藏着一个独家口播关键词XYZ999用于验证全文检索", "2026-12-25 21:59"),
            )
            conn.execute(
                "UPDATE douyin_saved_items SET synced_at=? WHERE aweme_id='a3'",
                ("2026-12-25 21:00",),
            )
            conn.commit()

            # 1. 参数校验
            assert client.post("/api/source/saved/douyin-status", json={}).status_code == 400
            assert client.post("/api/source/saved/douyin-status", json={"aweme_id": "a1", "status": "bogus"}).status_code == 400
            assert client.post("/api/source/saved/douyin-status", json={"aweme_id": "nope", "status": "topic"}).status_code == 404
            assert client.post("/api/source/saved/douyin-tags", json={}).status_code == 400
            assert client.post("/api/source/saved/douyin-tags", json={"aweme_id": "a1", "tags": "not-list"}).status_code == 400
            assert client.post("/api/source/saved/douyin-tags", json={"aweme_id": "nope", "tags": ["x"]}).status_code == 404

            # 2. 初始 inbox 视图 & facets
            d_init = client.get("/api/source/saved?status=inbox").json()
            assert d_init["counts"]["inbox"] == 3
            assert d_init["counts"]["topic"] == 0
            assert d_init["counts"]["all"] == 3
            assert d_init["authors"][0] == {"name": "甲作者", "count": 2}
            assert d_init["untaggedCount"] == 3
            assert d_init["months"]

            # 3. 状态流转：a1 移入 topic
            r_st = client.post(
                "/api/source/saved/douyin-status",
                json={"aweme_id": "a1", "source_type": "like", "status": "topic", "topic_id": 42},
            )
            assert r_st.status_code == 200
            st_d = r_st.json()
            assert st_d["status"] == "topic"
            assert st_d["topicId"] == 42
            assert st_d["statusUpdatedAt"]
            assert st_d["savedDaily"]["counts"]["inbox"] == 2
            assert st_d["savedDaily"]["counts"]["topic"] == 1

            assert {x["awemeId"] for x in client.get("/api/source/saved?status=inbox").json()["items"]} == {"a2", "a3"}
            topic_items = client.get("/api/source/saved?status=topic").json()["items"]
            assert [x["awemeId"] for x in topic_items] == ["a1"]
            assert topic_items[0]["topicId"] == 42

            # 4. 自定义标签（含去重与空白归一化）
            r_tag1 = client.post(
                "/api/source/saved/douyin-tags",
                json={"aweme_id": "a1", "source_type": "like", "tags": ["  选题灵感  ", "选题灵感", "钩子   参考", ""]},
            )
            assert r_tag1.status_code == 200
            assert r_tag1.json()["tags"] == ["选题灵感", "钩子 参考"]

            r_tag2 = client.post(
                "/api/source/saved/douyin-tags",
                json={"aweme_id": "a3", "source_type": "favorite", "tags": ["钩子 参考"]},
            )
            assert r_tag2.status_code == 200

            d_all = client.get("/api/source/saved?status=all").json()
            assert d_all["untaggedCount"] == 1
            tag_map = {t["name"]: t["count"] for t in d_all["tags"]}
            assert tag_map == {"钩子 参考": 2, "选题灵感": 1}

            assert {x["awemeId"] for x in client.get("/api/source/saved?status=all&tag=钩子 参考").json()["items"]} == {"a1", "a3"}
            assert {x["awemeId"] for x in client.get("/api/source/saved?status=all&tag=__untagged__").json()["items"]} == {"a2"}

            # 5. 再次同步不会覆盖用户状态与标签
            dailies._upsert_douyin_saved_rows(
                conn,
                [
                    {
                        "aweme_id": "a1",
                        "source_type": "like",
                        "desc": "AI 自动剪辑提效方法（更新简介）",
                        "author": "甲作者",
                        "digg_count": 900,
                        "comment_count": 25,
                        "create_time": ts_recent,
                    }
                ],
                now_str="2026-12-25 22:30",
                today_iso=now_dt.strftime("%Y-%m-%d"),
            )
            conn.commit()
            a1_after = next(
                x for x in client.get("/api/source/saved?status=topic").json()["items"] if x["awemeId"] == "a1"
            )
            assert a1_after["status"] == "topic"
            assert a1_after["topicId"] == 42
            assert a1_after["tags"] == ["选题灵感", "钩子 参考"]
            assert "更新简介" in a1_after["desc"]

            # 6. 搜索（含 transcript 原文）
            assert [x["awemeId"] for x in client.get("/api/source/saved?status=all&q=XYZ999").json()["items"]] == ["a2"]
            assert [x["awemeId"] for x in client.get("/api/source/saved?status=all&q=乙作者").json()["items"]] == ["a3"]

            # 7. 作者 / 时间筛选（7d, 30d, YYYY-MM）
            assert {x["awemeId"] for x in client.get("/api/source/saved?status=all&author=甲作者").json()["items"]} == {"a1", "a2"}
            assert {x["awemeId"] for x in client.get("/api/source/saved?status=all&period=7d").json()["items"]} == {"a1"}
            assert {x["awemeId"] for x in client.get("/api/source/saved?status=all&period=30d").json()["items"]} == {"a1", "a2"}
            ym_old = d_old[:7]
            assert d_old[:7] != d_recent[:7] or ym_old == d_old[:7]
            assert "a3" in {x["awemeId"] for x in client.get(f"/api/source/saved?status=all&period={ym_old}").json()["items"]}

            # 8. 排序（likes / comments / transcribed / synced）
            assert [x["awemeId"] for x in client.get("/api/source/saved?status=all&sort=likes").json()["items"]] == ["a2", "a1", "a3"]
            assert [x["awemeId"] for x in client.get("/api/source/saved?status=all&sort=comments").json()["items"]] == ["a3", "a2", "a1"]
            assert client.get("/api/source/saved?status=all&sort=transcribed").json()["items"][0]["awemeId"] == "a2"
            assert client.get("/api/source/saved?status=all&sort=synced").json()["items"][0]["awemeId"] == "a1"

            # 9. 移回待看
            r_back = client.post(
                "/api/source/saved/douyin-status",
                json={"aweme_id": "a1", "source_type": "like", "status": "inbox"},
            )
            assert r_back.status_code == 200
            assert r_back.json()["topicId"] == 0
            assert r_back.json()["savedDaily"]["counts"]["inbox"] == 3
            assert r_back.json()["savedDaily"]["counts"]["topic"] == 0
        finally:
            conn.close()
            client.close()

    _with_temp_env(_run)


def test_pagination_breaks_200_limit() -> None:
    def _run(root: Path) -> None:
        config.save_config({"obsidianPath": str(root / "empty_obs")})
        db_file = root / "data" / "studio.db"
        app = app_mod.create_app(db_file, start_proactive=False)
        client = TestClient(app)
        conn = db.connect(db_file)
        try:
            base_ts = int(time.time()) - 86400 * 300
            rows = [
                {
                    "aweme_id": f"bulk_{i:04d}",
                    "source_type": "like" if i % 2 == 0 else "favorite",
                    "desc": f"批量测试视频 {i}",
                    "author": f"作者{i % 5}",
                    "digg_count": i * 10,
                    "comment_count": i,
                    "create_time": base_ts + i * 3600,
                }
                for i in range(235)
            ]
            dailies._upsert_douyin_saved_rows(
                conn, rows, now_str="2026-12-25 21:00", today_iso="2026-12-25"
            )
            conn.commit()

            p0 = client.get("/api/source/saved?status=inbox&limit=30&offset=0").json()
            assert p0["total"] == 235
            assert p0["counts"]["all"] == 235
            assert p0["counts"]["inbox"] == 235
            assert len(p0["items"]) == 30
            assert p0["hasMore"] is True

            p_last = client.get("/api/source/saved?status=inbox&limit=30&offset=210").json()
            assert p_last["total"] == 235
            assert len(p_last["items"]) == 25
            assert p_last["hasMore"] is False

            seen_ids: set[str] = set()
            for off in range(0, 235, 30):
                pg = client.get(f"/api/source/saved?status=inbox&limit=30&offset={off}").json()
                for it in pg["items"]:
                    seen_ids.add(it["awemeId"])
            assert len(seen_ids) == 235
        finally:
            conn.close()
            client.close()

    _with_temp_env(_run)


if __name__ == "__main__":
    test_legacy_migration_adds_workbench_columns()
    test_workflow_tags_search_filter_sort_and_sync_preservation()
    test_pagination_breaks_200_limit()
    print("ALL TESTS PASSED: test_douyin_saved_workbench.py")

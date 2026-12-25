"""测试：复盘中被置灰（hidden/muted）的视频不参与任何统计、图表、留存诊断、跨平台归因、周报或目标计算。"""
from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from park_studio import app as app_mod, config, db, metrics

CN = timezone(timedelta(hours=8))


def _with_temp_env(fn) -> None:
    prev_env = os.environ.get("PARK_STUDIO_DATA")
    with tempfile.TemporaryDirectory(prefix="ps_rev_mute_", ignore_cleanup_errors=True) as td:
        tmp_path = Path(td)
        os.environ["PARK_STUDIO_DATA"] = str(tmp_path / "data")
        try:
            fn(tmp_path)
        finally:
            if prev_env is None:
                os.environ.pop("PARK_STUDIO_DATA", None)
            else:
                os.environ["PARK_STUDIO_DATA"] = prev_env


def test_muted_works_excluded_from_all_review_analytics() -> None:
    def _run(root: Path) -> None:
        config.save_config({"obsidianPath": str(root / "empty_obs")})
        db_file = root / "data" / "studio.db"
        app = app_mod.create_app(db_file, start_proactive=False)
        client = TestClient(app)
        conn = db.connect(db_file)
        try:
            now_dt = datetime.now(CN)
            d1 = (now_dt - timedelta(days=1)).strftime("%Y-%m-%d")
            d2 = (now_dt - timedelta(days=2)).strftime("%Y-%m-%d")
            d3 = (now_dt - timedelta(days=3)).strftime("%Y-%m-%d")
            ts1 = int((now_dt - timedelta(days=1)).timestamp())
            ts2 = int((now_dt - timedelta(days=2)).timestamp())
            ts3 = int((now_dt - timedelta(days=3)).timestamp())

            rows = [
                (
                    "douyin", "hit1", "多智能体协同工作流实战指南", "https://www.douyin.com/video/hit1",
                    d1, ts1, 130, 10000, 300, 40, 200, 50,
                    json.dumps({
                        "completion_5s": 42.0,
                        "bounce_2s": 25.0,
                        "completion": 10.0,
                        "avg_view_s": 20.0,
                        "cover_ctr": 45.0,
                        "fans_gained": 50,
                        "home_visits": 500,
                    }),
                    d1,
                ),
                (
                    "douyin", "norm1", "Obsidian知识库搭建入门", "https://www.douyin.com/video/norm1",
                    d2, ts2, 120, 2000, 50, 10, 40, 10,
                    json.dumps({
                        "completion_5s": 40.0,
                        "bounce_2s": 30.0,
                        "completion": 5.0,
                        "avg_view_s": 12.0,
                        "cover_ctr": 35.0,
                        "fans_gained": 5,
                        "home_visits": 40,
                    }),
                    d2,
                ),
                (
                    "douyin", "bad1", "自动化口播流水线在家带娃", "https://www.douyin.com/video/bad1",
                    d3, ts3, 110, 0, 0, 0, 0, 0,
                    json.dumps({
                        "completion_5s": 0.0,
                        "bounce_2s": 100.0,
                        "completion": 0.0,
                        "avg_view_s": 1.0,
                        "cover_ctr": 0.0,
                        "fans_gained": 0,
                        "home_visits": 0,
                    }),
                    d3,
                ),
                # 与 bad1 同一期的视频号作品（用于验证部分置灰期次）
                (
                    "channels", "ch_bad1", "自动化口播流水线在家带娃", "https://channels.weixin.qq.com/ch_bad1",
                    d3, ts3, 110, 400, 20, 3, 10, 2,
                    "{}",
                    d3,
                ),
            ]
            conn.executemany(
                """INSERT INTO platform_works(
                     platform, work_id, title, url, published_at, published_ts, duration_sec,
                     views, likes, comments, favorites, shares, raw_json, collected_at
                   ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                rows,
            )
            conn.commit()

            # 1. 置灰 douyin:bad1
            r_mute = client.post(
                "/api/review/works/mute",
                json={"work_keys": ["douyin:bad1"], "muted": True},
            )
            assert r_mute.status_code == 200
            an = r_mute.json()["analytics"]
            dy = an["douyin"]

            # active 计数与统计排除 bad1
            assert dy["count"] == 2
            assert dy["sampleCount"] == 2
            assert dy["totalCount"] == 3
            assert dy["mutedCount"] == 1
            assert dy["medianViews"] == 6000
            assert dy["median5sPct"] == 41.0
            assert dy["median2sBouncePct"] == 27.5
            assert dy["median2sStayPct"] == 72.5
            assert dy["medianCoverCtrPct"] == 40.0
            assert dy["totalFansGained"] == 55
            assert an["activeWorksCount"] == 3
            assert an["totalWorks"] == 4
            assert an["mutedWorksCount"] == 1

            # retentionInsights 不得再出现 bad1 / 100.0% 跳出预警，且普通作品 5s 完播中位数排除 0.0%
            ins_text = " | ".join(x["html"] for x in dy["retentionInsights"])
            assert "自动化口播流水线" not in ins_text
            assert "100.0%" not in ins_text
            assert "40.0%" in ins_text

            # scatter 末尾保留 bad1（muted=True, diagTag=""）以便明细表展示并恢复
            assert len(dy["scatter"]) == 3
            assert dy["scatter"][-1]["work_id"] == "bad1"
            assert dy["scatter"][-1]["muted"] is True
            assert dy["scatter"][-1]["diagTag"] == ""
            assert all(not x["muted"] for x in dy["scatter"][:2])

            # 部分置灰期次：排除 muted 的 douyin 数据（0.0% 不进 verdict，breakdown 标记 muted=True）
            partial_ep = next(e for e in an["ageReviews"] if "channels:ch_bad1" in e["workKeys"])
            assert partial_ep["muted"] is False
            assert partial_ep["views"] == 400
            assert " 0.0%" not in partial_ep["verdict"]
            assert "2 秒留存" not in partial_ep["verdict"]
            assert "抖音 5 秒完播" not in partial_ep["verdict"]
            dy_row = next(p for p in partial_ep["platformBreakdown"] if p["platform"] == "douyin")
            assert dy_row["muted"] is True
            assert dy_row["sharePct"] == 0.0
            ch_row = next(p for p in partial_ep["platformBreakdown"] if p["platform"] == "channels")
            assert ch_row["muted"] is False
            assert ch_row["sharePct"] == 100.0

            # 周报 / platformHealth / watchouts / insights / goals
            wb = an["weeklyBrief"]
            assert all("自动化口播流水线" not in w["title"] or w["views"] == 400 for w in wb["watchouts"])
            assert all(w.get("bounce2sPct") != 100.0 for w in wb["watchouts"])
            dy_health = next(p for p in wb["platformHealth"] if p["platform"] == "douyin")
            assert dy_health["works"] == 2
            assert dy_health["views"] == 12000
            assert an["platformViews"]["douyin"] == 12000
            assert an["platformCounts"]["douyin"] == 3  # 同步状态检测保留全量计数

            # 2. 全部抖音作品都置灰时，不得回退到已置灰作品
            r_all_mute = client.post(
                "/api/review/works/mute",
                json={"work_keys": ["douyin:hit1", "douyin:norm1"], "muted": True},
            )
            assert r_all_mute.status_code == 200
            dy_all_m = r_all_mute.json()["analytics"]["douyin"]
            assert dy_all_m["count"] == 0
            assert dy_all_m["totalCount"] == 3
            assert dy_all_m["mutedCount"] == 3
            assert dy_all_m["medianViews"] == 0
            assert dy_all_m["median5sPct"] is None
            assert dy_all_m["retentionInsights"] == []
            assert dy_all_m["totalFansGained"] is None

            # 3. 恢复 hit1 / norm1，确认统计恢复正常，bad1 仍被排除
            r_unmute = client.post(
                "/api/review/works/mute",
                json={"work_keys": ["douyin:hit1", "douyin:norm1"], "muted": False},
            )
            assert r_unmute.status_code == 200
            dy_restored = r_unmute.json()["analytics"]["douyin"]
            assert dy_restored["count"] == 2
            assert dy_restored["mutedCount"] == 1
            assert dy_restored["medianViews"] == 6000
        finally:
            conn.close()
            client.close()

    _with_temp_env(_run)


if __name__ == "__main__":
    test_muted_works_excluded_from_all_review_analytics()
    print("ALL TESTS PASSED: test_review_muted_exclusion.py")

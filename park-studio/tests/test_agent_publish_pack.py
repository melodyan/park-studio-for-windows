"""Publish Pack Agent workflow tests (titles / covers / copy / all 3-in-1)."""
from __future__ import annotations

import json
import os
import struct
import sys
import tempfile
import time
import zlib
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from fastapi.testclient import TestClient  # noqa: E402

from park_studio import ai, app as app_mod, config, db, mcp_server, publisher  # noqa: E402


def _make_png(path: Path, width: int, height: int) -> Path:
    """Create a valid minimal RGB PNG with exact IHDR width/height."""
    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw_scan = b"".join(b"\x00" + b"\x18\x20\x30" * width for _ in range(height))
    idat = zlib.compress(raw_scan)
    png = b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", idat) + _chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)
    return path


def _seed_episode(client: TestClient, data_dir: Path, ep_dir: Path) -> int:
    """Insert one publish episode pointing at ep_dir with a dummy mp4 and transcript."""
    upload_dir = ep_dir / "final" / "上传"
    upload_dir.mkdir(parents=True, exist_ok=True)
    video = upload_dir / "视频（全平台）.mp4"
    video.write_bytes(b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom" + b"moov" + b"\x00" * 4096)

    conn = db.connect(data_dir / "studio.db")
    try:
        pj = {
            "episode": 99,
            "folder": str(ep_dir),
            "title": "不要重复造轮子",
            "description": "一条关于善用开源成品与三条死规矩的口播内容。",
            "transcript": "为了做自媒体，我用AI写了六七个小工具，结果今天十分钟全删了。与其重复造轮子，不如直接用开源成品。",
            "tags": ["AI工具", "开源"],
        }
        ts = db.now_iso()
        cur = conn.execute(
            """INSERT INTO publish_episodes(episode, nick, title, campaign, schedule, video_path, cover_v_path, cover_h_path, publish_json, created_at, updated_at)
               VALUES (99, '不要重复造轮子', '不要重复造轮子', 'EP99_test', '2026-12-26T19:00:00+08:00', ?, '', '', ?, ?, ?)""",
            (str(video), json.dumps(pj, ensure_ascii=False), ts, ts),
        )
        ep_id = int(cur.lastrowid)
        conn.commit()
        return ep_id
    finally:
        conn.close()


def test_config_defaults_and_resolver() -> None:
    for key in ("packTitlesPromptTemplate", "packCoversPromptTemplate", "packCopyPromptTemplate", "packAllPromptTemplate"):
        tpl = str(config.DEFAULT_CONFIG.get(key) or "")
        assert "不要调用任何skill" in tpl, f"{key} missing '不要调用任何skill'"
    assert config.DEFAULT_CONFIG["packAgentBackend"] == "inherit_cut"
    assert config.DEFAULT_CONFIG["packAgentDispatchMode"] == "inherit_cut"
    assert config.DEFAULT_CONFIG["packAgentOrcaAgent"] == "inherit_cut"
    assert isinstance(config.DEFAULT_CONFIG["packPromptPresets"], dict)

    # Inherit from cutAgent*
    cfg_inherit = {
        "aiBackend": "agy",
        "aiModel": "neon",
        "cutAgentBackend": "agy",
        "cutAgentModel": "gemini-4-hydrogen-low",
        "cutAgentDispatchMode": "orca",
        "cutAgentOrcaAgent": "codex",
        "cutAgentOrcaWorktree": "path:/tmp/wt",
        "packAgentBackend": "inherit_cut",
        "packAgentModel": "",
        "packAgentDispatchMode": "inherit_cut",
        "packAgentOrcaAgent": "inherit_cut",
        "packAgentOrcaWorktree": "",
    }
    r1 = ai.resolve_pack_agent_config(cfg_inherit)
    assert r1["backend"] == "agy"
    assert r1["model"] == "gemini-4-hydrogen-low"
    assert r1["dispatchMode"] == "orca"
    assert r1["orcaAgent"] == "codex"
    assert r1["orcaWorktree"] == "path:/tmp/wt"

    # Standalone override
    cfg_over = {
        **cfg_inherit,
        "packAgentBackend": "claude",
        "packAgentModel": "gemini-pro-orchestrator-neon",
        "packAgentDispatchMode": "cli",
        "packAgentOrcaAgent": "antigravity",
    }
    r2 = ai.resolve_pack_agent_config(cfg_over)
    assert r2["backend"] == "claude"
    assert r2["model"] == "gemini-pro-orchestrator-neon"
    assert r2["dispatchMode"] == "cli"
    assert r2["orcaAgent"] == "antigravity"
    assert r2["effectiveCfg"]["cutAgentBackend"] == "claude"
    assert r2["effectiveCfg"]["cutAgentModel"] == "gemini-pro-orchestrator-neon"


def test_prepare_brief_dispatch_poll_and_complete_all_kinds() -> None:
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        data_dir = Path(tmp) / "data"
        proj_root = Path(tmp) / "projects"
        ep_dir = proj_root / "2026-12-26-ep99-test"
        data_dir.mkdir(parents=True, exist_ok=True)
        ep_dir.mkdir(parents=True, exist_ok=True)

        old_env = os.environ.get("PARK_STUDIO_DATA")
        os.environ["PARK_STUDIO_DATA"] = str(data_dir)
        try:
            config.save_config({
                "projectRoot": str(proj_root),
                "cutAgentBackend": "agy",
                "cutAgentModel": "gemini-pro-orchestrator-neon",
                "cutAgentDispatchMode": "orca",
                "cutAgentOrcaAgent": "antigravity",
                "cutAgentAllowExec": True,
            })
            publisher.invalidate_preflight_cache()
            app = app_mod.create_app(db_file=data_dir / "studio.db")
            client = TestClient(app)
            ep_id = _seed_episode(client, data_dir, ep_dir)

            # 1. Prepare & brief for all 4 kinds
            for kind in ("titles", "covers", "copy", "all"):
                rp = client.post(f"/api/publish/{ep_id}/agent-prepare", json={"kind": kind, "headline": "别再重复造轮子", "subtitle": "3条死规矩"})
                assert rp.status_code == 200, rp.text
                ws = rp.json()["workspace"]
                assert ws["kind"] == kind
                assert "不要调用任何skill" in ws["userPrompt"]
                assert "Melody Studio 工作台落盘与衔接约定" in ws["fullPrompt"]
                assert Path(ws["scriptPath"]).is_file()
                assert "为了做自媒体" in Path(ws["scriptPath"]).read_text(encoding="utf-8")

                rb = client.get(f"/api/publish/{ep_id}/agent-brief", params={"kind": kind})
                assert rb.status_code == 200
                assert rb.json()["brief"]["kind"] == kind

            # 2. Dispatch via mocked Orca + revision follow-up
            with (
                patch.object(ai, "find_orca_cli", return_value="orca.exe"),
                patch.object(ai, "launch_orca_agent_session", return_value={
                    "ok": True, "transport": "orca", "backend": "orca/antigravity",
                    "agent": "antigravity", "model": "gemini-pro-orchestrator-neon",
                    "worktree": "active", "sessionId": "orca_session_id:11111111-2222-3333-4444-555555555555",
                    "resumeCmd": 'orca agent send orca_session_id:11111111-2222-3333-4444-555555555555 "<修改意见>"',
                }) as mock_launch,
                patch.object(ai, "send_orca_agent_message", return_value={"ok": True, "transport": "orca"}) as mock_send,
            ):
                rd = client.post(f"/api/publish/{ep_id}/agent-dispatch", json={"kind": "titles", "dispatch_mode": "orca"})
                assert rd.status_code == 200, rd.text
                assert rd.json()["transport"] == "orca"
                assert mock_launch.call_count == 1
                assert mock_launch.call_args.kwargs["model"] == "gemini-pro-orchestrator-neon"
                st = rd.json()["episode"]["publishJson"]["agent_pack"]["titles"]
                assert st["status"] == "running"
                assert st["sessionId"] == "orca_session_id:11111111-2222-3333-4444-555555555555"

                rr = client.post(f"/api/publish/{ep_id}/agent-dispatch", json={"kind": "titles", "revision_note": "把数字反差感再拉满"})
                assert rr.status_code == 200, rr.text
                assert mock_send.call_count == 1
                assert "把数字反差感再拉满" in mock_send.call_args.args[1]

            # 3. Drop titles JSON + strategy doc & poll
            analysis_dir = ep_dir / "analysis"
            upload_dir = ep_dir / "final" / "上传"
            t_doc = analysis_dir / "标题策略文档.md"
            t_doc.write_text("# 标题策略复现文档\n\n- 句式：数字 + 反差动作", encoding="utf-8")
            (analysis_dir / "agent-titles.json").write_text(json.dumps({
                "candidates": [
                    {"motive": "反差感", "title": "我写了7个AI工具，十分钟全删了", "reason": "强反差动作", "cover_text": "7个工具全删了"},
                    {"motive": "硬结果", "title": "少写三天代码，直接用开源成品", "reason": "省时收益直观", "cover_text": "少写三天代码"},
                ],
                "description": "一条讲如何戒掉重复造轮子的视频。",
                "tags": ["AI工作台", "开源成品"],
                "doc_path": str(t_doc),
            }, ensure_ascii=False), encoding="utf-8")
            rp_t = client.get(f"/api/publish/{ep_id}/agent-poll", params={"kind": "titles", "force": "true"})
            assert rp_t.status_code == 200, rp_t.text
            assert rp_t.json()["completed"] is True
            ep_after_t = rp_t.json()["episode"]
            assert len(ep_after_t["publishJson"]["title_candidates"]) == 2
            assert "句式：数字 + 反差动作" in ep_after_t["publishJson"]["agent_pack"]["titles"]["docContent"]

            # 4. Dispatch via mocked persistent CLI (auto-completes inside background job)
            def _fake_cli(*args, **kwargs):
                (analysis_dir / "agent-titles.json").write_text(json.dumps({
                    "candidates": [
                        {"motive": "悬念缺口", "title": "治住AI手痒造轮子，就靠这3条规矩", "reason": "留钩子", "cover_text": "3条死规矩"},
                    ],
                }, ensure_ascii=False), encoding="utf-8")
                return {
                    "ok": True, "transport": "cli", "backend": "agy", "model": "gemini-pro-orchestrator-neon",
                    "sessionId": "cli-conv-123", "resumeCmd": "agy -r cli-conv-123", "text": "已完成标题输出", "executed": True,
                }

            with patch.object(ai, "run_agent_cut_persistent", side_effect=_fake_cli):
                rc = client.post(f"/api/publish/{ep_id}/agent-dispatch", json={"kind": "titles", "dispatch_mode": "cli"})
                assert rc.status_code == 200, rc.text
                jid = rc.json()["job"]["id"]
                final_job = None
                for _ in range(50):
                    jr = client.get(f"/api/cut/jobs/{jid}").json()
                    if jr["state"] != "running":
                        final_job = jr
                        break
                    time.sleep(0.05)
                assert final_job and final_job["state"] == "done", final_job
                assert final_job["result"]["episode"]["publishJson"]["title_candidates"][0]["motive"] == "悬念缺口"
                assert final_job["result"]["episode"]["publishJson"]["agent_pack"]["titles"]["sessionId"] == "cli-conv-123"

            # 5. Covers completion via pure-Python PNG dimensions + aspect-ratio classification
            _make_png(upload_dir / "draft_a.png", 36, 48)   # 3:4 vertical -> cover_v
            _make_png(upload_dir / "draft_b.png", 48, 36)   # 4:3 horizontal -> cover_h
            _make_png(upload_dir / "draft_c.png", 64, 36)   # 16:9 widescreen -> cover_169
            c_doc = analysis_dir / "封面设计文档.md"
            c_doc.write_text("# 封面设计文档\n\n配色：深灰底 + 荧光黄大字。", encoding="utf-8")
            rcov = client.post(f"/api/publish/{ep_id}/agent-complete", json={"kind": "covers", "doc_path": str(c_doc)})
            assert rcov.status_code == 200, rcov.text
            ep_cov = rcov.json()["episode"]
            assert ep_cov["coverVPath"].endswith(publisher.COVER_V_NAME)
            assert ep_cov["coverHPath"].endswith(publisher.COVER_H_NAME)
            assert ep_cov["publishJson"]["cover_169_path"].endswith(publisher.COVER_169_NAME)
            assert ep_cov["preflight"]["cover_v"] is True
            assert ep_cov["preflight"]["cover_h"] is True
            assert "荧光黄大字" in ep_cov["publishJson"]["agent_pack"]["covers"]["docContent"]

            # 6. Copy completion & 文案.txt export
            p_doc = analysis_dir / "文案策略文档.md"
            p_doc.write_text("# 文案策略文档\n\n抖音短促，X 用英文观点句。", encoding="utf-8")
            (analysis_dir / "agent-copy.json").write_text(json.dumps({
                "platforms": {
                    "douyin": {"title": "7个工具十分钟全删了", "description": "别再重复造轮子，直接看这三条规矩。", "tags": ["AI工具", "效率"], "lang": "zh", "format": "video"},
                    "x": {"title": "I deleted 7 AI tools in 10 minutes", "description": "Stop rebuilding what already exists as open source.", "tags": ["ai", "devtools"], "lang": "en", "format": "text"},
                },
                "doc_path": str(p_doc),
            }, ensure_ascii=False), encoding="utf-8")
            rcopy = client.post(f"/api/publish/{ep_id}/agent-complete", json={"kind": "copy"})
            assert rcopy.status_code == 200, rcopy.text
            ep_cp = rcopy.json()["episode"]
            assert ep_cp["publishJson"]["platforms"]["douyin"]["title"] == "7个工具十分钟全删了"
            assert ep_cp["publishJson"]["platforms"]["x"]["lang"] == "en"
            copy_txt = Path(rcopy.json()["copyTxtPath"])
            assert copy_txt.is_file()
            txt_content = copy_txt.read_text(encoding="utf-8")
            assert "7个工具十分钟全删了" in txt_content
            assert "Stop rebuilding what already exists" in txt_content

            # 7. All-in-one (3-in-1) completion
            all_doc = analysis_dir / "发布包装复现文档.md"
            all_doc.write_text("# 发布包装复现文档\n\n全流程统一风格。", encoding="utf-8")
            (analysis_dir / "agent-pack-all.json").write_text(json.dumps({
                "candidates": [{"motive": "硬数字", "title": "3条规矩治好AI造轮子", "reason": "数字清晰", "cover_text": "3条规矩"}],
                "platforms": {"channels": {"title": "3条规矩治好AI造轮子", "description": "克制真诚分享。", "tags": ["效率"], "lang": "zh", "format": "video"}},
                "doc_path": str(all_doc),
            }, ensure_ascii=False), encoding="utf-8")
            rall = client.post(f"/api/publish/{ep_id}/agent-complete", json={"kind": "all"})
            assert rall.status_code == 200, rall.text
            assert set(rall.json()["ingested"]) >= {"1 个标题", "1 个平台文案"}
            assert "3 张封面" in rall.json()["ingested"]
            assert "全流程统一风格" in rall.json()["episode"]["publishJson"]["agent_pack"]["all"]["docContent"]

            # 8. MCP tools registered & dispatched cleanly
            tool_names = {t["name"] for t in mcp_server.TOOLS}
            assert "studio_get_publish_brief" in tool_names
            assert "studio_complete_agent_publish" in tool_names

            with patch.object(mcp_server, "_call_backend", return_value={"ok": True}) as mock_cb:
                mcp_server.dispatch_tool("studio_get_publish_brief", {"episode_id": ep_id, "kind": "copy"})
                assert mock_cb.call_args.args[:2] == ("GET", f"/api/publish/{ep_id}/agent-brief?kind=copy")
                mcp_server.dispatch_tool("studio_complete_agent_publish", {"episode_id": ep_id, "kind": "covers", "summary": "done"})
                assert mock_cb.call_args.args[:2] == ("POST", f"/api/publish/{ep_id}/agent-complete")
                assert mock_cb.call_args.args[2]["kind"] == "covers"
        finally:
            if old_env is None:
                os.environ.pop("PARK_STUDIO_DATA", None)
            else:
                os.environ["PARK_STUDIO_DATA"] = old_env


if __name__ == "__main__":
    test_config_defaults_and_resolver()
    print("[PASS] test_config_defaults_and_resolver")
    test_prepare_brief_dispatch_poll_and_complete_all_kinds()
    print("[PASS] test_prepare_brief_dispatch_poll_and_complete_all_kinds")
    print("ALL PUBLISH PACK AGENT TESTS PASSED")

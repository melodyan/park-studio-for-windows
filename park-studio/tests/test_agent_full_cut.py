"""Agent 全权剪辑全链路测试：设置提示词模板、上游定稿耦合、Orca/CLI 持久化会话、自动验收与下游发布衔接。"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from park_studio import ai, app as app_mod, config, cutter, mcp_server


def _make_fake_mp4(path: Path, *, with_faststart: bool = True) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    header = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    moov = b"\x00\x00\x00\x08moov"
    mdat = b"\x00\x00\x00\x08mdat" + (b"\x00" * 16000)
    data = header + (moov + mdat if with_faststart else mdat + moov)
    path.write_bytes(data)
    return path


@pytest.fixture()
def studio_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    data_dir = tmp_path / "data"
    proj_root = tmp_path / "projects"
    data_dir.mkdir(parents=True, exist_ok=True)
    proj_root.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("PARK_STUDIO_DATA", str(data_dir))
    monkeypatch.setenv("PARK_STUDIO_PROACTIVE", "0")
    config.save_config({
        "projectRoot": str(proj_root),
        "cutAgentBackend": "agy",
        "cutAgentAllowExec": True,
        "cutAgentDispatchMode": "orca",
        "cutAgentOrcaAgent": "antigravity",
    })
    db_file = data_dir / "studio.db"
    application = app_mod.create_app(db_file=db_file, start_proactive=False)
    client = TestClient(application)
    return {"tmp": tmp_path, "proj_root": proj_root, "client": client}


def test_prompt_template_rendering_and_settings_roundtrip(studio_env):
    client = studio_env["client"]
    # 1. 默认模板包含用户完整审美与复现文档要求，且不注入任何 skill 调用
    cfg = config.load_config()
    assert "不要调用任何skill" in cfg["cutAgentPromptTemplate"]
    assert "{{video_path}}" in cfg["cutAgentPromptTemplate"]

    # 2. 兼容 {{video_path}} 和 ${此处填入视频文件的具体文件路径}
    vp = r"E:\视频剪辑\不要重复造轮子\mv_20261222170504.mp4"
    rendered_a = cutter.render_agent_cut_prompt(cfg["cutAgentPromptTemplate"], video_path=vp)
    assert rendered_a.startswith(vp)
    assert "{{video_path}}" not in rendered_a

    rendered_b = cutter.render_agent_cut_prompt(
        "${此处填入视频文件的具体文件路径} 这是我的视频，请自由发挥",
        video_path=vp,
    )
    assert vp in rendered_b
    assert "${此处填入视频文件的具体文件路径}" not in rendered_b

    # 3. 通过 PUT /api/settings 保存自定义模板与复现模板列表
    custom_tpl = "{{video_path}} 自定义剪辑风格模板"
    presets = [{"id": "p1", "name": "极简黑白风格", "prompt": "{{video_path}} 复现极简黑白"}]
    r = client.put("/api/settings", json={
        "cutAgentPromptTemplate": custom_tpl,
        "cutAgentPromptPresets": presets,
        "cutAgentDispatchMode": "cli",
    })
    assert r.status_code == 200
    assert r.json()["config"]["cutAgentPromptTemplate"] == custom_tpl
    assert len(r.json()["config"]["cutAgentPromptPresets"]) == 1
    assert r.json()["config"]["cutAgentDispatchMode"] == "cli"


def test_orca_and_persistent_cli_launchers(tmp_path: Path):
    ep_dir = tmp_path / "ep"
    raw_dir = tmp_path / "raw"
    ep_dir.mkdir()
    raw_dir.mkdir()
    captured: list[list[str]] = []

    def fake_orca_runner(argv, **kwargs):
        captured.append(list(argv))
        if argv[1:3] == ["worktree", "list"]:
            return SimpleNamespace(returncode=0, stdout=f"id::path refs/heads/main host=local {tmp_path}\n", stderr="")
        return SimpleNamespace(
            returncode=0,
            stdout=json.dumps({"ok": True, "outcome": {"kind": "chat", "sessionId": "orca_session_id:11111111-2222-3333-4444-555555555555"}}),
            stderr="",
        )

    res_orca = ai.launch_orca_agent_session(
        "测试剪辑提示词",
        cwd=ep_dir,
        agent="antigravity",
        prompt_file=ep_dir / "analysis" / "agent-cut-prompt.md",
        runner=fake_orca_runner,
    )
    assert res_orca["ok"] is True
    assert res_orca["transport"] == "orca"
    assert res_orca["sessionId"] == "orca_session_id:11111111-2222-3333-4444-555555555555"
    launch_argv = captured[-1]
    assert "launch" in launch_argv and "--surface" in launch_argv and "chat" in launch_argv

    # 追发修改意见到同一 Orca 会话
    res_send = ai.send_orca_agent_message(res_orca["sessionId"], "开头节奏再紧一点", runner=fake_orca_runner)
    assert res_send["ok"] is True
    assert captured[-1][1:4] == ["agent", "send", res_orca["sessionId"]]

    # 持久化 agy CLI：必须带 --mode auto --output-format json --add-dir，且支持 -r 恢复
    agy_calls: list[list[str]] = []

    def fake_agy_runner(argv, **kwargs):
        agy_calls.append(list(argv))
        return SimpleNamespace(
            returncode=0,
            stdout=json.dumps({"conversation_id": "aaaa1111-bbbb-2222-cccc-333333333333", "result": "剪辑已完成"}),
            stderr="",
        )

    r_agy = ai.run_agent_cut_persistent(
        "剪辑提示词",
        cwd=ep_dir,
        extra_dirs=[raw_dir],
        cfg={"cutAgentBackend": "agy", "cutAgentAllowExec": True},
        runner=fake_agy_runner,
    )
    assert r_agy["sessionId"] == "aaaa1111-bbbb-2222-cccc-333333333333"
    assert r_agy["resumeCmd"] == "agy -r aaaa1111-bbbb-2222-cccc-333333333333"
    assert "--mode" in agy_calls[0] and "auto" in agy_calls[0]
    assert "--add-dir" in agy_calls[0] and str(raw_dir.resolve()) in agy_calls[0]

    r_agy_rev = ai.run_agent_cut_persistent(
        "再调一下音乐",
        cwd=ep_dir,
        resume_id=r_agy["sessionId"],
        cfg={"cutAgentBackend": "agy", "cutAgentAllowExec": True},
        runner=fake_agy_runner,
    )
    assert "-r" in agy_calls[1] and r_agy["sessionId"] in agy_calls[1]
    assert r_agy_rev["sessionId"] == r_agy["sessionId"]

    # 持久化 codex CLI：严禁传 --ephemeral，确保后期在 Codex 里可见
    codex_calls: list[list[str]] = []

    def fake_codex_runner(argv, **kwargs):
        codex_calls.append(list(argv))
        return SimpleNamespace(
            returncode=0,
            stdout='{"type":"thread.started","thread_id":"99998888-7777-6666-5555-444433332222"}\n{"type":"turn.completed","text":"ok"}\n',
            stderr="",
        )

    r_codex = ai.run_agent_cut_persistent(
        "剪辑提示词",
        cwd=ep_dir,
        extra_dirs=[raw_dir],
        cfg={"cutAgentBackend": "codex", "cutAgentAllowExec": True},
        runner=fake_codex_runner,
    )
    assert "--ephemeral" not in codex_calls[0]
    assert "--json" in codex_calls[0]
    assert r_codex["sessionId"] == "99998888-7777-6666-5555-444433332222"
    assert r_codex["resumeCmd"] == "codex resume 99998888-7777-6666-5555-444433332222"


def test_full_agent_cut_coupling_end_to_end(studio_env, monkeypatch: pytest.MonkeyPatch):
    client = studio_env["client"]
    tmp = studio_env["tmp"]

    # 1. Step 1-2：创建并定稿一条口播稿
    script_body = "不要重复造轮子，今天我用真实案例告诉你为什么直接复用成熟架构效率高十倍。" * 3
    t_res = client.post("/api/topics", json={"title": "不要重复造轮子", "body": script_body})
    assert t_res.status_code == 200
    topic_id = t_res.json()["id"]
    client.patch(f"/api/topics/{topic_id}", json={"finalize": True})

    # 2. 模拟原片（不依赖真实 ffprobe / whisper）
    raw_mp4 = _make_fake_mp4(tmp / "raw_footage" / "mv_test.mp4", with_faststart=True)
    monkeypatch.setattr(
        cutter,
        "probe_video",
        lambda p: {"duration": 185.0, "durationText": "03:05", "width": 1088, "height": 1920, "fps": 30.0, "sizeMb": 12.3},
    )
    monkeypatch.setattr(ai, "find_orca_cli", lambda: "orca")
    monkeypatch.setattr(
        ai,
        "launch_orca_agent_session",
        lambda prompt, **kw: {
            "ok": True,
            "transport": "orca",
            "backend": "orca/antigravity",
            "agent": "antigravity",
            "model": "default",
            "worktree": "path:E:/工作台",
            "sessionId": "orca_session_id:abcd-1234",
            "resumeCmd": 'orca agent send orca_session_id:abcd-1234 "<你的修改意见>"',
        },
    )

    # 3. 绑定 topic_id 到 cut_project 并调用 agent-prepare（不做本机转写）
    boot = client.get("/api/bootstrap").json()
    cut_id = boot["cutProject"]["id"]
    client.patch(f"/api/cut/{cut_id}", json={"topic_id": topic_id, "title": "不要重复造轮子", "mode": "agent", "reset_media": True})

    prep = client.post(f"/api/cut/{cut_id}/agent-prepare", json={
        "video_path": str(raw_mp4),
        "title": "不要重复造轮子",
    })
    assert prep.status_code == 200
    ws = prep.json()["workspace"]
    assert str(raw_mp4.resolve()) in ws["userPrompt"]
    assert "不要调用任何skill" in ws["userPrompt"]
    assert Path(ws["briefPath"]).is_file()
    assert Path(ws["scriptPath"]).is_file()
    assert script_body in Path(ws["scriptPath"]).read_text(encoding="utf-8")

    # 4. 派发到 Orca 可见会话
    disp = client.post(f"/api/cut/{cut_id}/agent-dispatch", json={
        "video_path": str(raw_mp4),
        "title": "不要重复造轮子",
        "prompt_text": ws["userPrompt"],
        "dispatch_mode": "orca",
        "orca_agent": "antigravity",
    })
    assert disp.status_code == 200
    assert disp.json()["transport"] == "orca"
    assert disp.json()["cutProject"]["agentSessionId"] == "orca_session_id:abcd-1234"
    assert disp.json()["cutProject"]["agentStatus"] == "running"

    # 5. 模拟 Agent 剪辑完毕：把成片 MP4 和详细剪辑手法文档写到约定路径（刻意把 mtime 设为 3 秒前以通过写入稳定门禁）
    out_mp4 = _make_fake_mp4(Path(ws["outputVideo"]), with_faststart=True)
    doc_md = Path(ws["docPath"])
    doc_md.parent.mkdir(parents=True, exist_ok=True)
    doc_md.write_text("# 剪辑手法文档\n\n## 整体风格\n高反差快节奏竖屏口播，花字居中偏下 22%，BGM 选用律动电子。", encoding="utf-8")
    # 将 mtime 设为 dispatchedAt + 0.1 并且距离现在超过 2 秒（通过更新 agentDispatchedAt 模拟等待）
    old_t = time.time() - 3.0
    os.utime(out_mp4, (old_t, old_t))
    os.utime(doc_md, (old_t, old_t))

    # 6. 轮询 force=true 自动验收并耦合入库发布工作台
    poll = client.get(f"/api/cut/{cut_id}/agent-poll?force=true")
    assert poll.status_code == 200
    pdata = poll.json()
    assert pdata["completed"] is True
    assert pdata["status"] == "done"
    assert pdata["docContent"].startswith("# 剪辑手法文档")

    ep = pdata["publishEpisode"]
    assert ep["videoPath"] == str(out_mp4.resolve())
    assert ep["preflight"]["video"]["exists"] is True
    assert ep["preflight"]["video"]["faststart"] is True
    # 关键验证：即使没做本机 Whisper 转写，下游 Step 4（标题/封面/多平台文案）也自动拿到了准确的上游定稿正文！
    assert script_body[:30] in ep["publishJson"]["transcript"]
    assert ep["publishJson"]["topic_id"] == topic_id
    assert ep["publishJson"]["agent_doc_path"] == str(doc_md.resolve())

    # 7. 验证 MCP 工具列表已注册 studio_get_cut_brief 与 studio_complete_agent_cut
    tool_names = {t["name"] for t in mcp_server.TOOLS}
    assert "studio_get_cut_brief" in tool_names
    assert "studio_complete_agent_cut" in tool_names

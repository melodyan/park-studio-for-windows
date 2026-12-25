"""统一本地 AI 引擎：默认支持 Gemini CLI（支持 neon / 自定义模型）、Claude Code CLI、Codex CLI 及可选 OpenAI 兼容 API。"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import httpx

from . import config

_IS_WIN = sys.platform.startswith("win")
EXTRA_PATH = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"


class AIError(RuntimeError):
    """给用户看的清晰中文报错。"""


def _which(name: str) -> str | None:
    found = shutil.which(name)
    if found:
        return found
    py_dir = str(Path(sys.executable).parent) if sys.executable else ""
    if py_dir:
        found = shutil.which(name, path=py_dir)
        if found:
            return found
    if not _IS_WIN:
        for prefix in ("/opt/homebrew/bin", "/usr/local/bin", str(Path.home() / ".local/bin")):
            cand = Path(prefix) / name
            if cand.is_file() and os.access(cand, os.X_OK):
                return str(cand)
    return None


def detect_agents() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    gemini_hint = (
        "npm install -g @google/gemini-cli 或改用 Antigravity CLI / GEMINI_API_KEY"
        if _IS_WIN
        else "brew install gemini-cli 或改用 Antigravity CLI / GEMINI_API_KEY"
    )
    for key, binary, hint in (
        ("agy", "agy", "安装 Antigravity CLI（antigravity.google）并运行 agy 登录"),
        ("gemini", "gemini", gemini_hint),
        ("claude", "claude", "安装 Claude Code 后在终端运行 claude 登录"),
        ("codex", "codex", "安装 Codex CLI 后在终端运行 codex login"),
    ):
        path = _which(binary)
        out[key] = {"installed": bool(path), "path": path or "", "hint": hint}
    has_gkey = bool(os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))
    out["gemini-api"] = {
        "installed": has_gkey,
        "path": "ENV:GOOGLE_API_KEY" if os.environ.get("GOOGLE_API_KEY") else ("ENV:GEMINI_API_KEY" if has_gkey else ""),
        "hint": "设置环境变量 GEMINI_API_KEY 或 GOOGLE_API_KEY（无需单独登录 CLI）",
    }
    return out


def _env() -> dict[str, str]:
    env = dict(os.environ)
    cur = env.get("PATH", "")
    if _IS_WIN:
        py_dir = str(Path(sys.executable).parent) if sys.executable else ""
        if py_dir and py_dir.lower() not in cur.lower():
            env["PATH"] = f"{py_dir}{os.pathsep}{cur}" if cur else py_dir
        env.setdefault("PYTHONUTF8", "1")
    else:
        env["PATH"] = f"{EXTRA_PATH}{os.pathsep}{cur}" if cur else EXTRA_PATH
    return env


def build_agy_argv(prompt: str, *, model: str = "") -> list[str]:
    binary = _which("agy") or "agy"
    argv = [binary, "-p", prompt, "--output-format", "text"]
    m = (model or "").strip()
    if m and m.lower() != "neon":
        argv += ["--model", m]
    return argv


def build_gemini_argv(prompt: str, *, model: str = "") -> list[str]:
    binary = _which("gemini") or "gemini"
    argv = [binary]
    m = (model or "").strip()
    if m:
        argv += ["-m", m]
    argv += ["-p", prompt, "-o", "text"]
    return argv


def build_claude_argv(prompt: str, *, model: str = "") -> list[str]:
    binary = _which("claude") or "claude"
    argv = [binary, "-p", prompt, "--output-format", "text"]
    m = (model or "").strip()
    if m and not m.lower().startswith("gemini") and m.lower() != "neon":
        argv += ["--model", m]
    return argv


def build_codex_argv(out_file: str, *, model: str = "") -> list[str]:
    binary = _which("codex") or "codex"
    argv = [binary, "exec", "--ignore-user-config", "--skip-git-repo-check",
            "-c", 'sandbox_mode="read-only"', "-o", out_file]
    m = (model or "").strip()
    if m and not m.lower().startswith("gemini") and m.lower() != "neon":
        argv += ["-m", m]
    argv += ["--ephemeral", "-"]
    return argv


def _clean_cli_output(text: str) -> str:
    # 去掉 Gemini/Codex CLI 常见的状态杂音行
    lines = []
    for ln in (text or "").splitlines():
        s = ln.strip()
        if s.startswith(("Loaded cached credentials", "Hook registry", "Warning:", "[WARN]")):
            continue
        lines.append(ln)
    return "\n".join(lines).strip()


def _exec_cli(
    runner: Any,
    argv: list[str],
    *,
    label: str,
    timeout: int,
    env: dict[str, str],
    cwd: str | None = None,
    input_text: str | None = None,
) -> Any:
    kwargs: dict[str, Any] = {
        "capture_output": True,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
        "timeout": timeout,
        "env": env,
        "check": False,
    }
    if cwd is not None:
        kwargs["cwd"] = cwd
    if input_text is not None:
        kwargs["input"] = input_text
    try:
        return runner(argv, **kwargs)
    except subprocess.TimeoutExpired as exc:
        raise AIError(f"{label} 超时（>{timeout}s），请稍后重试") from exc
    except OSError as exc:
        if getattr(exc, "winerror", None) == 206 or getattr(exc, "errno", None) == 7:
            raise AIError(
                f"{label} 输入过长，超出 Windows 命令行上限（约 32KB）。"
                "请在「系统 → AI 引擎」切换为 Codex（支持 stdin 管道）或 API 模式后重试。"
            ) from exc
        raise AIError(f"{label} 启动失败：{exc}") from exc


def run_prompt(
    prompt: str,
    *,
    system: str = "",
    cfg: dict[str, Any] | None = None,
    timeout: int = 120,
    runner: Any = subprocess.run,
) -> dict[str, Any]:
    """统一执行一次 AI 请求，返回 {"text", "backend", "model"}。"""
    cfg = cfg or config.load_config()
    backend = str(cfg.get("aiBackend") or "gemini").strip().lower()
    model = str(cfg.get("aiModel") or "").strip()
    full_prompt = f"<instructions>\n{system.strip()}\n</instructions>\n\n{prompt.strip()}" if system.strip() else prompt.strip()

    if backend == "api":
        return _run_api(full_prompt, cfg=cfg, timeout=timeout)

    if backend == "gemini-api":
        return _run_gemini_api(full_prompt, model=model, cfg=cfg, timeout=timeout)

    if backend == "agy":
        if not _which("agy") and runner is subprocess.run:
            if os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"):
                return _run_gemini_api(full_prompt, model=model, cfg=cfg, timeout=timeout)
            raise AIError("本机未检测到 agy（Antigravity CLI），可前往 antigravity.google 安装，或直接改用 Gemini API（自动读取 GOOGLE_API_KEY / GEMINI_API_KEY）")
        if _IS_WIN and runner is subprocess.run and len(full_prompt) > 26000 and (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")):
            return _run_gemini_api(full_prompt, model=model, cfg=cfg, timeout=timeout)
        argv = build_agy_argv(full_prompt, model=model)
        done = _exec_cli(runner, argv, label="Antigravity CLI (agy)", timeout=timeout, env=_env())
        if done.returncode != 0:
            detail = (done.stderr or done.stdout or "未知错误").strip()[-280:]
            raise AIError(f"Antigravity CLI (agy) 执行失败：{detail}")
        text = _clean_cli_output(done.stdout)
        if not text:
            raise AIError("Antigravity CLI (agy) 返回为空，请检查登录状态")
        return {"text": text, "backend": "agy", "model": model or "default"}

    if backend == "gemini":
        if not _which("gemini") and runner is subprocess.run:
            if _which("agy"):
                return run_prompt(prompt, system=system, cfg={**cfg, "aiBackend": "agy"}, timeout=timeout, runner=runner)
            if os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"):
                return _run_gemini_api(full_prompt, model=model, cfg=cfg, timeout=timeout)
            raise AIError("本机未检测到 gemini / agy CLI，且未设置 GEMINI_API_KEY / GOOGLE_API_KEY")
        if _IS_WIN and runner is subprocess.run and len(full_prompt) > 26000 and (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")):
            return _run_gemini_api(full_prompt, model=model, cfg=cfg, timeout=timeout)
        argv = build_gemini_argv(full_prompt, model=model)
        done = _exec_cli(runner, argv, label="Gemini CLI", timeout=timeout, env=_env())
        if done.returncode != 0 and model:
            # 如果指定的模型别名（如 neon）不被当前 CLI 版本识别，自动退回默认模型再试一次
            err_low = (done.stderr or "").lower()
            if any(k in err_low for k in ("model", "not found", "invalid", "404")):
                fallback_argv = build_gemini_argv(full_prompt, model="")
                done = _exec_cli(runner, fallback_argv, label="Gemini CLI", timeout=timeout, env=_env())
                if done.returncode == 0:
                    model = "default (fallback)"
        if done.returncode != 0:
            # 个人版 gemini-cli Code Assist 停服时，自动无缝回退到 Antigravity CLI 或本机 GOOGLE_API_KEY / GEMINI_API_KEY
            if runner is subprocess.run:
                if _which("agy"):
                    return run_prompt(prompt, system=system, cfg={**cfg, "aiBackend": "agy"}, timeout=timeout, runner=runner)
                if os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"):
                    return _run_gemini_api(full_prompt, model=model, cfg=cfg, timeout=timeout)
            detail = (done.stderr or done.stdout or "未知错误").strip()[-280:]
            raise AIError(f"Gemini CLI 执行失败：{detail}")
        text = _clean_cli_output(done.stdout)
        if not text:
            raise AIError("Gemini CLI 返回为空，请检查登录状态（终端运行 gemini 确认）")
        return {"text": text, "backend": "gemini", "model": model or "default"}

    if backend == "claude":
        if not _which("claude") and runner is subprocess.run:
            raise AIError("本机未检测到 claude CLI，请先安装并运行 claude 登录")
        argv = build_claude_argv(full_prompt, model=model)
        done = _exec_cli(runner, argv, label="Claude CLI", timeout=timeout, env=_env())
        if done.returncode != 0:
            raise AIError(f"Claude CLI 执行失败：{(done.stderr or done.stdout or '').strip()[-260:]}")
        text = (done.stdout or "").strip()
        if not text:
            raise AIError("Claude CLI 返回为空")
        return {"text": text, "backend": "claude", "model": model or "default"}

    if backend == "codex":
        if not _which("codex") and runner is subprocess.run:
            raise AIError("本机未检测到 codex CLI，请先安装并运行 codex login")
        with tempfile.NamedTemporaryFile(suffix=".txt", delete=False) as tmp:
            out_path = tmp.name
        try:
            argv = build_codex_argv(out_path, model=model)
            done = runner(argv, input=full_prompt, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=_env(), check=False)
            if done.returncode != 0:
                raise AIError(f"Codex CLI 执行失败：{(done.stderr or done.stdout or '').strip()[-260:]}")
            text = Path(out_path).read_text(encoding="utf-8", errors="replace").strip() if Path(out_path).is_file() else ""
            if not text:
                text = (done.stdout or "").strip()
            if not text:
                raise AIError("Codex CLI 返回为空")
            return {"text": text, "backend": "codex", "model": model or "default"}
        finally:
            try:
                Path(out_path).unlink(missing_ok=True)
            except OSError:
                pass

    raise AIError(f"不支持的 AI 后端：{backend}")


def _post_json_with_retry(
    url: str,
    *,
    params: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    payload: dict[str, Any],
    timeout: int,
    label: str,
) -> httpx.Response:
    import time

    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            return httpx.post(
                url,
                params=params,
                headers=headers,
                json=payload,
                timeout=timeout,
            )
        except httpx.TransportError as exc:
            last_exc = exc
            if attempt < 2:
                time.sleep(0.8 * (attempt + 1))
                continue
            raise AIError(
                f"{label} 网络连接失败（{type(exc).__name__}: {str(exc)[:140]}）。请检查代理是否稳定后重试，或在「系统 → 全局 Agent」切换其他引擎。"
            ) from exc
    raise AIError(f"{label} 请求失败：{last_exc}")


def _run_gemini_api(prompt: str, *, model: str = "", cfg: dict[str, Any], timeout: int) -> dict[str, Any]:
    key = str(cfg.get("geminiApiKey") or os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or cfg.get("apiKey") or "").strip()
    if not key:
        raise AIError("未找到 GEMINI_API_KEY 或 GOOGLE_API_KEY，请在环境变量中设置或改用 Antigravity CLI (agy)")
    m = (model or "").strip()
    if not m or m.lower() in ("neon", "default", "default (fallback)") or not m.lower().startswith("gemini"):
        m = "gemini-2.5-flash"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent"
    resp = _post_json_with_retry(
        url,
        params={"key": key},
        headers={"Content-Type": "application/json"},
        payload={"contents": [{"parts": [{"text": prompt}]}]},
        timeout=timeout,
        label="Gemini API",
    )
    if resp.status_code == 404 and m != "gemini-2.5-flash":
        m = "gemini-2.5-flash"
        resp = _post_json_with_retry(
            f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent",
            params={"key": key},
            headers={"Content-Type": "application/json"},
            payload={"contents": [{"parts": [{"text": prompt}]}]},
            timeout=timeout,
            label="Gemini API",
        )
    if resp.status_code >= 400:
        raise AIError(f"Gemini API 返回 {resp.status_code}：{resp.text[:220]}")
    data = resp.json()
    parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or [])
    text = "".join(str(p.get("text") or "") for p in parts).strip()
    if not text:
        raise AIError("Gemini API 返回为空")
    return {"text": text, "backend": "gemini-api", "model": m}


def _run_api(prompt: str, *, cfg: dict[str, Any], timeout: int) -> dict[str, Any]:
    base = str(cfg.get("apiBaseUrl") or "https://api.deepseek.com/v1").rstrip("/")
    is_local = any(h in base.lower() for h in ("127.0.0.1", "localhost", "0.0.0.0"))
    key = str(cfg.get("apiKey") or os.environ.get("DEEPSEEK_API_KEY") or os.environ.get("OPENAI_API_KEY") or ("ollama" if is_local else "")).strip()
    if not key:
        raise AIError("选择了可选 API 模式但未填写 API Key（请在「系统 → 全局 Agent」填写 API Key，或切回本机 Gemini / Antigravity / Claude / Codex）")
    model = str(cfg.get("apiModel") or "deepseek-chat")
    resp = _post_json_with_retry(
        f"{base}/chat/completions",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        payload={"model": model, "messages": [{"role": "user", "content": prompt}]},
        timeout=timeout,
        label="可选 API",
    )
    if resp.status_code >= 400:
        raise AIError(f"API 返回 {resp.status_code}：{resp.text[:200]}")
    data = resp.json()
    text = (((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
    if not text:
        raise AIError("API 返回为空")
    return {"text": text, "backend": "api", "model": model}


def extract_json_block(text: str) -> Any:
    """从 AI 返回文本中安全提取 JSON 对象或数组。"""
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    cand = m.group(1).strip() if m else text.strip()
    try:
        return json.loads(cand)
    except ValueError:
        for opener, closer in (("{", "}"), ("[", "]")):
            i, j = cand.find(opener), cand.rfind(closer)
            if i != -1 and j > i:
                try:
                    return json.loads(cand[i : j + 1])
                except ValueError:
                    pass
    return None


def run_cut_prompt(
    prompt: str,
    *,
    system: str = "",
    cfg: dict[str, Any] | None = None,
    timeout: int = 120,
    runner: Any = subprocess.run,
) -> dict[str, Any]:
    """按系统设置中的「独立剪辑 Agent」（cutAgentBackend / cutAgentModel / cutAgentCmd）执行剪辑规划或指令。"""
    cfg = cfg or config.load_config()
    cut_backend = str(cfg.get("cutAgentBackend") or "inherit").strip().lower()
    if not cut_backend or cut_backend == "inherit":
        return run_prompt(prompt, system=system, cfg=cfg, timeout=timeout, runner=runner)

    if cut_backend == "custom":
        cmd_tpl = str(cfg.get("cutAgentCmd") or "").strip()
        if not cmd_tpl:
            raise AIError("独立剪辑 Agent 选了「自定义命令」，但未填写 CLI 命令")
        done = runner(cmd_tpl, input=prompt, shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=_env(), check=False)
        if done.returncode != 0:
            raise AIError(f"自定义剪辑命令执行失败：{(done.stderr or done.stdout or '').strip()[-260:]}")
        return {"text": (done.stdout or "").strip(), "backend": "custom", "model": cmd_tpl.split()[0]}

    override = {
        **cfg,
        "aiBackend": cut_backend,
        "aiModel": str(cfg.get("cutAgentModel") or "").strip(),
    }
    return run_prompt(prompt, system=system, cfg=override, timeout=timeout, runner=runner)


def run_agent_execute(
    prompt: str,
    *,
    cwd: Path,
    cfg: dict[str, Any] | None = None,
    timeout: int = 360,
    runner: Any = subprocess.run,
) -> dict[str, Any]:
    """在用户显式授权（cutAgentAllowExec=True）下，以 workspace-write 权限在当前期次工程目录中执行真实剪辑/封面生成任务。"""
    cfg = cfg or config.load_config()
    if not cfg.get("cutAgentAllowExec"):
        raise AIError("尚未授权剪辑 Agent 执行本地文件操作。请在「系统 → 独立剪辑 Agent」或「引导设置」开启「允许剪辑 Agent 在工程目录内读写并执行脚本」。")

    cut_backend = str(cfg.get("cutAgentBackend") or "inherit").strip().lower()
    eff_backend = str(cfg.get("aiBackend") or "gemini").strip().lower() if cut_backend in ("", "inherit") else cut_backend
    model = str(cfg.get("cutAgentModel") or (cfg.get("aiModel") if cut_backend in ("", "inherit") else "") or "").strip()

    cwd = Path(cwd).expanduser().resolve()
    cwd.mkdir(parents=True, exist_ok=True)
    env = _env()

    if cut_backend == "custom":
        cmd_tpl = str(cfg.get("cutAgentCmd") or "").strip()
        if not cmd_tpl:
            raise AIError("独立剪辑 Agent 选了「自定义命令」，但未填写 CLI 命令")
        cmd = cmd_tpl.replace("{dir}", str(cwd)).replace("{worktable}", str(cwd / "analysis" / "worktable.json"))
        done = runner(cmd, input=prompt, shell=True, cwd=str(cwd), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env, check=False)
        if done.returncode != 0:
            raise AIError(f"自定义剪辑命令执行失败：{(done.stderr or done.stdout or '').strip()[-280:]}")
        return {"text": (done.stdout or "").strip(), "backend": "custom", "model": cmd.split()[0], "executed": True}

    if eff_backend in ("api", "gemini-api"):
        raise AIError(
            "纯 API 模式（Gemini API / 可选 API）只能生成文本方案，无法直接执行本机剪辑脚本。"
            "请在「系统 → 独立剪辑 Agent」指定本机 CLI（Claude Code / Codex / Gemini CLI / Antigravity）以开启真剪辑与自动做封面。"
        )

    if eff_backend == "claude":
        binary = _which("claude")
        if not binary and runner is subprocess.run:
            raise AIError("本机未检测到 claude CLI，请先安装并运行 claude 登录")
        argv = [
            binary or "claude",
            "-p", prompt,
            "--output-format", "text",
            "--allowedTools", "Bash,Read,Write,Edit",
        ]
        if model and not model.lower().startswith("gemini") and model.lower() != "neon":
            argv += ["--model", model]
        done = _exec_cli(runner, argv, label="Claude Code", timeout=timeout, env=env, cwd=str(cwd))
        if done.returncode != 0:
            raise AIError(f"Claude Code 剪辑执行失败：{(done.stderr or done.stdout or '').strip()[-280:]}")
        return {"text": (done.stdout or "").strip() or "Claude Code 执行完成", "backend": "claude", "model": model or "default", "executed": True}

    if eff_backend == "codex":
        binary = _which("codex")
        if not binary and runner is subprocess.run:
            raise AIError("本机未检测到 codex CLI，请先安装并运行 codex login")
        with tempfile.NamedTemporaryFile(suffix=".txt", delete=False) as tmp:
            out_path = tmp.name
        try:
            argv = [
                binary or "codex",
                "exec",
                "--skip-git-repo-check",
                "-s", "workspace-write",
                "-C", str(cwd),
                "-o", out_path,
            ]
            if model and not model.lower().startswith("gemini") and model.lower() != "neon":
                argv += ["-m", model]
            argv += ["--ephemeral", "-"]
            done = runner(argv, input=prompt, cwd=str(cwd), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env, check=False)
            if done.returncode != 0:
                raise AIError(f"Codex 剪辑执行失败：{(done.stderr or done.stdout or '').strip()[-280:]}")
            text = Path(out_path).read_text(encoding="utf-8", errors="replace").strip() if Path(out_path).is_file() else ""
            if not text:
                text = (done.stdout or "").strip() or "Codex 执行完成"
            return {"text": text, "backend": "codex", "model": model or "default", "executed": True}
        finally:
            try:
                Path(out_path).unlink(missing_ok=True)
            except OSError:
                pass

    if eff_backend == "gemini":
        binary = _which("gemini")
        if not binary and runner is subprocess.run:
            raise AIError("本机未检测到 gemini CLI，请先安装或将剪辑 Agent 切换为 Claude Code / Codex")
        argv = [binary or "gemini"]
        if model:
            argv += ["-m", model]
        argv += ["--yolo", "-p", prompt, "-o", "text"]
        done = _exec_cli(runner, argv, label="Gemini CLI", timeout=timeout, env=env, cwd=str(cwd))
        if done.returncode != 0:
            raise AIError(f"Gemini CLI 剪辑执行失败：{(done.stderr or done.stdout or '').strip()[-280:]}")
        return {"text": _clean_cli_output(done.stdout) or "Gemini CLI 执行完成", "backend": "gemini", "model": model or "default", "executed": True}

    if eff_backend == "agy":
        binary = _which("agy")
        if not binary and runner is subprocess.run:
            raise AIError("本机未检测到 agy CLI，请安装 Antigravity CLI 或改用 Claude Code / Codex")
        argv = build_agy_argv(prompt, model=model)
        done = _exec_cli(runner, argv, label="Antigravity CLI", timeout=timeout, env=env, cwd=str(cwd))
        if done.returncode != 0:
            raise AIError(f"Antigravity CLI 剪辑执行失败：{(done.stderr or done.stdout or '').strip()[-280:]}")
        return {"text": _clean_cli_output(done.stdout) or "Antigravity CLI 执行完成", "backend": "agy", "model": model or "default", "executed": True}

    raise AIError(f"不支持的剪辑执行引擎：{eff_backend}")


_UUID_RE = re.compile(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b")
_ORCA_SESSION_RE = re.compile(r"\borca_session_id:[0-9a-fA-F-]+\b")


def find_orca_cli() -> str | None:
    """探测本机 Orca CLI 可执行文件（优先环境变量、PATH、常见安装目录）。"""
    env_cmd = str(os.environ.get("ORCA_CLI_COMMAND") or "").strip()
    if env_cmd and Path(env_cmd).is_file():
        return env_cmd
    found = _which("orca")
    if found:
        return found
    candidates: list[Path] = []
    if _IS_WIN:
        local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        candidates.extend([
            Path(local_app) / "Programs" / "orca" / "resources" / "bin" / "orca.exe",
            Path(local_app) / "Programs" / "Orca" / "resources" / "bin" / "orca.exe",
        ])
    else:
        candidates.extend([
            Path("/Applications/Orca.app/Contents/Resources/bin/orca"),
            Path.home() / "Applications" / "Orca.app" / "Contents/Resources/bin/orca",
        ])
    for cand in candidates:
        if cand.is_file():
            return str(cand)
    return None


def detect_orca(*, runner: Any = subprocess.run) -> dict[str, Any]:
    """返回本机 Orca CLI 安装状态及可用 Agent 列表。"""
    orca_bin = find_orca_cli()
    if not orca_bin:
        return {"installed": False, "path": "", "agents": []}
    agents_list: list[dict[str, str]] = []
    if runner is subprocess.run:
        try:
            r = runner(
                [orca_bin, "agent", "installed"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=5,
                env=_env(),
                check=False,
            )
            if r.returncode == 0:
                for ln in (r.stdout or "").splitlines():
                    parts = ln.strip().split(None, 1)
                    if parts and re.match(r"^[a-zA-Z0-9_-]+$", parts[0]):
                        agents_list.append({"id": parts[0], "label": parts[1].strip() if len(parts) > 1 else parts[0]})
        except Exception:
            pass
    if not agents_list:
        agents_list = [
            {"id": "antigravity", "label": "Antigravity"},
            {"id": "codex", "label": "Codex"},
        ]
    return {"installed": True, "path": orca_bin, "agents": agents_list}


def _extract_id_recursive(obj: Any, keys: tuple[str, ...]) -> str:
    if isinstance(obj, dict):
        for k in keys:
            val = obj.get(k)
            if isinstance(val, str) and val.strip():
                return val.strip()
        for v in obj.values():
            found = _extract_id_recursive(v, keys)
            if found:
                return found
    elif isinstance(obj, list):
        for item in obj:
            found = _extract_id_recursive(item, keys)
            if found:
                return found
    return ""


def _resolve_orca_worktree(
    orca_bin: str,
    target_dir: Path,
    *,
    preferred: str = "",
    runner: Any = subprocess.run,
) -> str:
    pref = (preferred or "").strip()
    if pref:
        return pref
    norm_target = str(target_dir.expanduser().resolve()).replace("\\", "/").lower().rstrip("/")
    try:
        r = runner(
            [orca_bin, "worktree", "list"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=6,
            env=_env(),
            check=False,
        )
        if r.returncode == 0:
            candidates: list[tuple[int, str]] = []
            for ln in (r.stdout or "").splitlines():
                m = re.search(r"host=\S+\s+(.+?)\s*$", ln)
                if not m:
                    continue
                wt_path = m.group(1).strip()
                wt_norm = wt_path.replace("\\", "/").lower().rstrip("/")
                if norm_target == wt_norm or norm_target.startswith(wt_norm + "/"):
                    candidates.append((len(wt_norm), f"path:{wt_path}"))
            if candidates:
                candidates.sort(key=lambda x: x[0], reverse=True)
                return candidates[0][1]
    except Exception:
        pass
    return "active"


def _prepare_prompt_for_cli(
    prompt: str,
    *,
    prompt_file: Path | None,
    max_inline: int = 6000,
    task_hint: str = "",
) -> str:
    """长提示词落盘到文件，仅传短指令指向该文件，彻底规避 Windows 32KB 命令行长度上限。"""
    if prompt_file is not None:
        prompt_file.parent.mkdir(parents=True, exist_ok=True)
        prompt_file.write_text(prompt, encoding="utf-8")
    if prompt_file is not None and len(prompt) > max_inline:
        if task_hint.strip():
            return f"请先完整读取文件 {prompt_file}，并严格按其中的全部要求{task_hint.strip()}。"
        return (
            f"请先完整读取文件 {prompt_file}，并严格按其中的全部要求完成本次视频剪辑、"
            "输出详细剪辑文档以及完成后自动回调 Park Studio。"
        )
    return prompt


def resolve_pack_agent_config(cfg: dict[str, Any] | None = None) -> dict[str, Any]:
    """解析发布包装 Agent（标题/封面/文案）的生效配置，默认继承独立剪辑 Agent（cutAgent*）。"""
    cfg = cfg or config.load_config()
    raw_pack_backend = str(cfg.get("packAgentBackend") or "inherit_cut").strip().lower()
    if raw_pack_backend in ("", "inherit_cut"):
        cut_backend = str(cfg.get("cutAgentBackend") or "inherit").strip().lower()
        eff_cut_backend = cut_backend
        eff_model = str(cfg.get("packAgentModel") or cfg.get("cutAgentModel") or "").strip()
        eff_cmd = str(cfg.get("packAgentCmd") or cfg.get("cutAgentCmd") or "").strip()
        if cut_backend in ("", "inherit") and not eff_model:
            orca_model = str(cfg.get("aiModel") or "").strip()
        else:
            orca_model = eff_model
    else:
        eff_cut_backend = raw_pack_backend
        eff_model = str(cfg.get("packAgentModel") or "").strip()
        eff_cmd = str(cfg.get("packAgentCmd") or "").strip()
        orca_model = eff_model or (str(cfg.get("aiModel") or "").strip() if raw_pack_backend == "inherit" else "")

    raw_dm = str(cfg.get("packAgentDispatchMode") or "inherit_cut").strip().lower()
    dm = str(cfg.get("cutAgentDispatchMode") or "orca").strip().lower() if raw_dm in ("", "inherit_cut") else raw_dm
    if dm not in ("orca", "cli"):
        dm = "orca"

    raw_oa = str(cfg.get("packAgentOrcaAgent") or "inherit_cut").strip()
    oa = (str(cfg.get("cutAgentOrcaAgent") or "antigravity").strip() or "antigravity") if raw_oa in ("", "inherit_cut") else raw_oa

    orca_worktree = str(cfg.get("packAgentOrcaWorktree") or cfg.get("cutAgentOrcaWorktree") or "").strip()
    resolved_backend = str(cfg.get("aiBackend") or "agy").strip().lower() if eff_cut_backend in ("", "inherit") else eff_cut_backend
    effective_cfg = {
        **cfg,
        "cutAgentBackend": eff_cut_backend,
        "cutAgentModel": eff_model,
        "cutAgentCmd": eff_cmd,
    }
    return {
        "backend": resolved_backend,
        "cutBackendKey": eff_cut_backend,
        "model": orca_model,
        "cmd": eff_cmd,
        "dispatchMode": dm,
        "orcaAgent": oa,
        "orcaWorktree": orca_worktree,
        "effectiveCfg": effective_cfg,
    }


def launch_orca_agent_session(
    prompt: str,
    *,
    cwd: Path,
    agent: str = "antigravity",
    model: str = "",
    worktree: str = "",
    focus: bool = True,
    prompt_file: Path | None = None,
    task_hint: str = "",
    runner: Any = subprocess.run,
) -> dict[str, Any]:
    """在 Orca 中拉起一个真实可见的持久化 Chat 对话会话并自动提交剪辑提示词。"""
    orca_bin = find_orca_cli()
    if not orca_bin and runner is subprocess.run:
        raise AIError("本机未检测到 Orca CLI，请确认已安装并打开 Orca，或切换为「后台 Agent CLI」模式")
    orca_exe = orca_bin or "orca"
    ag = (agent or "antigravity").strip() or "antigravity"
    wt = _resolve_orca_worktree(orca_exe, cwd, preferred=worktree, runner=runner)
    effective_prompt = _prepare_prompt_for_cli(prompt, prompt_file=prompt_file, max_inline=6000, task_hint=task_hint)

    argv = [
        orca_exe, "agent", "launch",
        "--agent", ag,
        "--worktree", wt,
        "--surface", "chat",
        "--prompt", effective_prompt,
        "--json",
    ]
    m = (model or "").strip()
    if m and m.lower() not in ("default", "neon"):
        argv += ["--model", m]
    if focus:
        argv.append("--focus")

    done = _exec_cli(runner, argv, label=f"Orca Agent ({ag})", timeout=45, env=_env(), cwd=str(cwd))
    raw_out = (done.stdout or "").strip()
    raw_err = (done.stderr or "").strip()
    if done.returncode != 0:
        detail = (raw_err or raw_out or "未知错误")[-320:]
        raise AIError(f"Orca 启动剪辑会话失败（请确认 Orca 桌面端已打开）：{detail}")

    parsed = extract_json_block(raw_out) if raw_out else None
    session_id = ""
    if isinstance(parsed, dict):
        session_id = _extract_id_recursive(parsed, ("sessionId", "orcaSessionId", "agentSessionId", "session_id", "conversationId", "id"))
    if not session_id:
        m_sid = _ORCA_SESSION_RE.search(raw_out)
        if m_sid:
            session_id = m_sid.group(0)
        else:
            m_uuid = _UUID_RE.search(raw_out)
            if m_uuid:
                session_id = f"orca_session_id:{m_uuid.group(0)}"

    return {
        "ok": True,
        "transport": "orca",
        "backend": f"orca/{ag}",
        "agent": ag,
        "model": m or "default",
        "worktree": wt,
        "sessionId": session_id,
        "resumeCmd": f'orca agent send {session_id} "<你的修改意见>"' if session_id else "",
        "promptFile": str(prompt_file) if prompt_file else "",
        "raw": parsed if isinstance(parsed, dict) else {"stdout": raw_out[:500]},
    }


def send_orca_agent_message(
    session_id: str,
    prompt: str,
    *,
    prompt_file: Path | None = None,
    task_hint: str = "",
    runner: Any = subprocess.run,
) -> dict[str, Any]:
    """向已创建的 Orca 剪辑会话追发修改意见，复用同一条可见对话上下文。"""
    sid = (session_id or "").strip()
    if not sid:
        raise AIError("缺少 Orca 会话 ID，请重新发起剪辑任务")
    orca_bin = find_orca_cli()
    if not orca_bin and runner is subprocess.run:
        raise AIError("本机未检测到 Orca CLI")
    orca_exe = orca_bin or "orca"
    effective_prompt = _prepare_prompt_for_cli(prompt, prompt_file=prompt_file, max_inline=6000, task_hint=task_hint)
    argv = [orca_exe, "agent", "send", sid, effective_prompt, "--json"]
    done = _exec_cli(runner, argv, label="Orca Agent 追发消息", timeout=30, env=_env())
    if done.returncode != 0:
        detail = (done.stderr or done.stdout or "未知错误").strip()[-280:]
        raise AIError(f"向 Orca 会话追发修改意见失败：{detail}")
    return {
        "ok": True,
        "transport": "orca",
        "sessionId": sid,
        "raw": extract_json_block(done.stdout or "") or {"stdout": (done.stdout or "").strip()[:400]},
    }


def _parse_jsonl_or_json(raw: str) -> tuple[str, str]:
    """从 agy / codex / claude 的 JSON 或 JSONL 输出中提取 (session_id, text)。"""
    raw_s = (raw or "").strip()
    if not raw_s:
        return "", ""
    sid = ""
    texts: list[str] = []
    # 1. 先尝试整体 JSON
    try:
        obj = json.loads(raw_s)
        if isinstance(obj, dict):
            sid = _extract_id_recursive(obj, ("conversation_id", "conversationId", "session_id", "sessionId", "thread_id", "threadId"))
            txt = obj.get("result") or obj.get("text") or obj.get("output") or obj.get("message") or ""
            if isinstance(txt, str) and txt.strip():
                return sid, txt.strip()
            return sid, raw_s
    except ValueError:
        pass
    # 2. 按 JSONL 逐行解析（codex --json / stream-json）
    for ln in raw_s.splitlines():
        s = ln.strip()
        if not s.startswith("{"):
            continue
        try:
            obj = json.loads(s)
        except ValueError:
            continue
        if not isinstance(obj, dict):
            continue
        if not sid:
            sid = _extract_id_recursive(obj, ("thread_id", "threadId", "conversation_id", "conversationId", "session_id", "sessionId"))
        for k in ("result", "text", "last_message", "message"):
            v = obj.get(k)
            if isinstance(v, str) and v.strip():
                texts.append(v.strip())
    if texts:
        return sid, texts[-1]
    return sid, _clean_cli_output(raw_s)


def run_agent_cut_persistent(
    prompt: str,
    *,
    cwd: Path,
    extra_dirs: list[Path] | None = None,
    resume_id: str = "",
    prompt_file: Path | None = None,
    task_hint: str = "",
    cfg: dict[str, Any] | None = None,
    timeout: int = 900,
    runner: Any = subprocess.run,
) -> dict[str, Any]:
    """以持久化会话方式调用本机 Agent CLI（agy / codex / claude / gemini / custom）执行全权剪辑。

    特点：
    - 保留 conversation_id / thread_id / session_id（codex 绝不传 --ephemeral），后期可在对应 Agent 中查看并续聊；
    - 自动把原片所在目录加入 --add-dir，防止跨盘读写被沙盒拦截；
    - 支持通过 resume_id 在同一会话内追发返工修改指令。
    """
    cfg = cfg or config.load_config()
    if not cfg.get("cutAgentAllowExec"):
        raise AIError("尚未授权剪辑 Agent 执行本地文件操作。请在「系统 → 独立剪辑 Agent」开启「授权剪辑 Agent 真执行模式」。")

    cut_backend = str(cfg.get("cutAgentBackend") or "inherit").strip().lower()
    eff_backend = str(cfg.get("aiBackend") or "agy").strip().lower() if cut_backend in ("", "inherit") else cut_backend
    model = str(cfg.get("cutAgentModel") or (cfg.get("aiModel") if cut_backend in ("", "inherit") else "") or "").strip()

    cwd = Path(cwd).expanduser().resolve()
    cwd.mkdir(parents=True, exist_ok=True)
    dirs = [Path(d).expanduser().resolve() for d in (extra_dirs or []) if d]
    unique_dirs: list[Path] = []
    for d in dirs:
        if d.is_dir() and d != cwd and d not in unique_dirs:
            unique_dirs.append(d)

    env = _env()
    rid = (resume_id or "").strip()
    effective_prompt = _prepare_prompt_for_cli(prompt, prompt_file=prompt_file, max_inline=6000, task_hint=task_hint)

    if cut_backend == "custom":
        cmd_tpl = str(cfg.get("cutAgentCmd") or "").strip()
        if not cmd_tpl:
            raise AIError("独立剪辑 Agent 选了「自定义命令」，但未填写 CLI 命令")
        cmd = (
            cmd_tpl
            .replace("{dir}", str(cwd))
            .replace("{prompt_file}", str(prompt_file or ""))
            .replace("{worktable}", str(cwd / "analysis" / "worktable.json"))
        )
        done = runner(cmd, input=prompt, shell=True, cwd=str(cwd), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env, check=False)
        if done.returncode != 0:
            raise AIError(f"自定义剪辑命令执行失败：{(done.stderr or done.stdout or '').strip()[-280:]}")
        return {
            "ok": True,
            "transport": "cli",
            "backend": "custom",
            "model": cmd.split()[0],
            "sessionId": rid,
            "resumeCmd": "",
            "text": (done.stdout or "").strip() or "自定义剪辑命令执行完成",
            "executed": True,
        }

    if eff_backend in ("api", "gemini-api"):
        raise AIError(
            "纯 API 模式（Gemini API / 可选 API）只能输出文字，无法动手剪辑视频。"
            "请在「系统 → 独立剪辑 Agent」切换为 Antigravity (agy) / Codex / Claude Code，或改用「发送到 Orca 新会话」。"
        )

    if eff_backend == "agy":
        binary = _which("agy")
        if not binary and runner is subprocess.run:
            raise AIError("本机未检测到 agy CLI，请安装 Antigravity CLI 或改用 Orca / Codex")
        argv = [binary or "agy"]
        if rid:
            argv += ["-r", rid]
        argv += ["-p", effective_prompt, "--mode", "auto", "--output-format", "json"]
        if model and model.lower() != "neon":
            argv += ["--model", model]
        for d in unique_dirs:
            argv += ["--add-dir", str(d)]
        done = _exec_cli(runner, argv, label="Antigravity CLI (agy)", timeout=timeout, env=env, cwd=str(cwd))
        if done.returncode != 0:
            raise AIError(f"Antigravity CLI 剪辑执行失败：{(done.stderr or done.stdout or '').strip()[-320:]}")
        sid, text = _parse_jsonl_or_json(done.stdout or "")
        final_sid = sid or rid
        return {
            "ok": True,
            "transport": "cli",
            "backend": "agy",
            "model": model or "default",
            "sessionId": final_sid,
            "resumeCmd": f"agy -r {final_sid}" if final_sid else "agy agentview",
            "text": text or "Antigravity CLI 剪辑执行完成",
            "executed": True,
        }

    if eff_backend == "codex":
        binary = _which("codex")
        if not binary and runner is subprocess.run:
            raise AIError("本机未检测到 codex CLI，请先安装并运行 codex login")
        with tempfile.NamedTemporaryFile(suffix=".txt", delete=False) as tmp:
            out_path = tmp.name
        try:
            if rid:
                argv = [binary or "codex", "exec", "resume", rid, "--skip-git-repo-check", "--json", "-o", out_path]
                if model and not model.lower().startswith("gemini") and model.lower() != "neon":
                    argv += ["-m", model]
                argv.append("-")
            else:
                argv = [
                    binary or "codex", "exec",
                    "--skip-git-repo-check",
                    "-s", "workspace-write",
                    "-C", str(cwd),
                    "--json",
                    "-o", out_path,
                ]
                for d in unique_dirs:
                    argv += ["--add-dir", str(d)]
                if model and not model.lower().startswith("gemini") and model.lower() != "neon":
                    argv += ["-m", model]
                argv.append("-")
            done = runner(argv, input=prompt, cwd=str(cwd), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env, check=False)
            if done.returncode != 0:
                raise AIError(f"Codex 剪辑执行失败：{(done.stderr or done.stdout or '').strip()[-320:]}")
            sid, json_text = _parse_jsonl_or_json(done.stdout or "")
            final_sid = sid or rid
            text = Path(out_path).read_text(encoding="utf-8", errors="replace").strip() if Path(out_path).is_file() else ""
            if not text:
                text = json_text or "Codex 剪辑执行完成"
            return {
                "ok": True,
                "transport": "cli",
                "backend": "codex",
                "model": model or "default",
                "sessionId": final_sid,
                "resumeCmd": f"codex resume {final_sid}" if final_sid else "codex resume --last",
                "text": text,
                "executed": True,
            }
        finally:
            try:
                Path(out_path).unlink(missing_ok=True)
            except OSError:
                pass

    if eff_backend == "claude":
        binary = _which("claude")
        if not binary and runner is subprocess.run:
            raise AIError("本机未检测到 claude CLI，请先安装并运行 claude 登录")
        argv = [binary or "claude", "-p", effective_prompt, "--output-format", "json", "--allowedTools", "Bash,Read,Write,Edit"]
        if rid:
            argv += ["--resume", rid]
        if model and not model.lower().startswith("gemini") and model.lower() != "neon":
            argv += ["--model", model]
        done = _exec_cli(runner, argv, label="Claude Code", timeout=timeout, env=env, cwd=str(cwd))
        if done.returncode != 0:
            raise AIError(f"Claude Code 剪辑执行失败：{(done.stderr or done.stdout or '').strip()[-320:]}")
        sid, text = _parse_jsonl_or_json(done.stdout or "")
        final_sid = sid or rid
        return {
            "ok": True,
            "transport": "cli",
            "backend": "claude",
            "model": model or "default",
            "sessionId": final_sid,
            "resumeCmd": f"claude --resume {final_sid}" if final_sid else "",
            "text": text or "Claude Code 剪辑执行完成",
            "executed": True,
        }

    if eff_backend == "gemini":
        binary = _which("gemini")
        if not binary and runner is subprocess.run:
            raise AIError("本机未检测到 gemini CLI，请先安装或切换为 Orca / Antigravity / Codex")
        argv = [binary or "gemini"]
        if model:
            argv += ["-m", model]
        argv += ["--yolo", "-p", effective_prompt, "-o", "text"]
        done = _exec_cli(runner, argv, label="Gemini CLI", timeout=timeout, env=env, cwd=str(cwd))
        if done.returncode != 0:
            raise AIError(f"Gemini CLI 剪辑执行失败：{(done.stderr or done.stdout or '').strip()[-320:]}")
        return {
            "ok": True,
            "transport": "cli",
            "backend": "gemini",
            "model": model or "default",
            "sessionId": rid,
            "resumeCmd": "",
            "text": _clean_cli_output(done.stdout) or "Gemini CLI 剪辑执行完成",
            "executed": True,
        }

    raise AIError(f"不支持的剪辑执行引擎：{eff_backend}")

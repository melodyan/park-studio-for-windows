"""双模式本地视频剪辑引擎（一键粗剪 + 高级动效模式）与实时后台任务队列。

模式一 · 一键粗剪（内置 xuanti-cut / videocut 算法，面向开源用户开箱即用）：
  原片 .mp4/.mov → mlx-whisper / faster-whisper 本地免费转写（带词级时间戳）
  → 自动标出停顿 / 说错重来 / 语气词 → 勾选 Hook（1–3 句原话）与删留句
  → ffmpeg 两遍 -16 LUFS 响度统一 + ASS 字幕烧录 + faststart 渲染成片。

模式二 · 高级动效模式（对接 park-video-v2 / 剪映 SRT + 独立剪辑 Agent）：
  导入粗剪视频 + .srt（毫秒级解析，无需重复转写）→ 独立剪辑 Agent 自动挑 Hook 并排动效镜头表（Spec Table）
  → 导出 worktable.json 并支持界面一键后台触发独立剪辑 Agent / 自定义渲染命令。

渲染完成自动落盘到统一工程目录 <projectRoot>/YYYY-MM-DD_<标题>/final/上传/，并一键导入发布工作台。
"""
from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from . import ai, config, db, events, materials, projects, publisher, videocut

_IS_WIN = sys.platform.startswith("win")
CN = timezone(timedelta(hours=8))
EXTRA_BIN_DIRS = [str(Path.home() / "bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
FONTS = ("PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", "Source Han Sans SC", "WenQuanYi Micro Hei")
PUNCT_END = re.compile(r"([，。！？、；：,.!?;:…]+)$")


class CutError(RuntimeError):
    """清晰的中文错误说明。"""


def _bin_env() -> dict[str, str]:
    env = dict(os.environ)
    cur = env.get("PATH", "")
    if _IS_WIN:
        extras = [str(Path(sys.executable).parent)] if sys.executable else []
        user_bin = Path.home() / "bin"
        if user_bin.is_dir():
            extras.append(str(user_bin))
        cur_low = cur.lower()
        to_add = [d for d in extras if d and d.lower() not in cur_low]
        if to_add:
            env["PATH"] = os.pathsep.join(to_add) + (os.pathsep + cur if cur else "")
        env.setdefault("PYTHONUTF8", "1")
    else:
        env["PATH"] = os.pathsep.join(EXTRA_BIN_DIRS) + (os.pathsep + cur if cur else "")
    return env


def _which(cmd: str) -> str | None:
    found = shutil.which(cmd, path=_bin_env()["PATH"])
    return found


def _run(cmd: list[str], *, timeout: float = 120) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=_bin_env(), check=False)


_FC_SCRIPT_SUPPORT: dict[str, bool] = {}


def _filter_graph_args(ff: str, graph_file: Path) -> list[str]:
    """把滤镜图文件传给 ffmpeg：老版本（<=8.x）用 -filter_complex_script <file>；
    ffmpeg 9.x 已移除该选项，改用通用的 -/<option> <file> 写法（等价于 -filter_complex <file>）。"""
    if ff not in _FC_SCRIPT_SUPPORT:
        try:
            help_txt = _run([ff, "-hide_banner", "-h", "full"], timeout=15).stdout or ""
        except Exception:
            help_txt = ""
        _FC_SCRIPT_SUPPORT[ff] = "filter_complex_script" in help_txt
    if _FC_SCRIPT_SUPPORT[ff]:
        return ["-filter_complex_script", str(graph_file)]
    return ["-/filter_complex", str(graph_file)]


def detect_transcribe_engine(preferred: str = "") -> str | None:
    order = ["mlx_whisper", "faster_whisper", "whisper"]
    pref_mod = (preferred or "").replace("-", "_")
    if pref_mod in order:
        order.remove(pref_mod)
        order.insert(0, pref_mod)
    for mod in order:
        try:
            __import__(mod)
            return mod
        except ImportError:
            continue
    return None


def detect_font() -> str:
    if os.environ.get("PARK_CUT_FONT"):
        return os.environ["PARK_CUT_FONT"]
    if sys.platform == "darwin":
        return "PingFang SC"
    if sys.platform.startswith("win"):
        return "Microsoft YaHei"
    if _which("fc-list"):
        for cand in FONTS:
            if _run(["fc-list", cand, "family"]).stdout.strip():
                return cand
    return ""


def check_env(cfg: dict[str, Any] | None = None) -> dict[str, Any]:
    cfg = cfg or config.load_config()
    ff = _which("ffmpeg")
    fp = _which("ffprobe")
    has_ff = bool(ff and fp)
    filters_ok = False
    if has_ff:
        flt = _run([ff, "-hide_banner", "-filters"]).stdout
        filters_ok = bool(re.search(r"\bass\b", flt)) and "loudnorm" in flt
    default_pref = "mlx-whisper" if sys.platform == "darwin" else "faster-whisper"
    pref = str(cfg.get("transcribeEngine") or default_pref)
    eng = detect_transcribe_engine(pref)
    fnt = detect_font()
    fixes: list[str] = []
    if not has_ff:
        fixes.append("安装 ffmpeg：Windows 运行 winget install Gyan.FFmpeg（或手工安装并加入 PATH）" if _IS_WIN else "安装 ffmpeg：macOS 运行 brew install ffmpeg")
    elif not filters_ok:
        fixes.append("当前 ffmpeg 缺少 libass / loudnorm 滤镜，请安装完整版 ffmpeg")
    if not eng:
        fixes.append("安装本地语音转写：Apple Silicon 运行 pip install mlx-whisper；其他电脑运行 pip install faster-whisper")
    cut_backend = str(cfg.get("cutAgentBackend") or "inherit")
    eff_backend = str(cfg.get("aiBackend") or "gemini") if cut_backend == "inherit" else cut_backend
    return {
        "ffmpeg": has_ff,
        "ffmpegPath": ff or "",
        "filters": filters_ok,
        "transcribe": eng or "",
        "preferredTranscribe": pref,
        "font": fnt,
        "ready": has_ff and bool(eng),
        "cutAgent": {
            "mode": cut_backend,
            "effective": eff_backend,
            "model": str(cfg.get("cutAgentModel") or ""),
            "cmd": str(cfg.get("cutAgentCmd") or ""),
            "dispatchMode": str(cfg.get("cutAgentDispatchMode") or "orca"),
            "orcaAgent": str(cfg.get("cutAgentOrcaAgent") or "antigravity"),
        },
        "orca": ai.detect_orca(),
        "fixes": fixes,
    }


def probe_video(path: Path) -> dict[str, Any]:
    fp = _which("ffprobe")
    if not fp:
        raise CutError("未找到 ffprobe，请先安装 ffmpeg")
    if not path.is_file():
        raise CutError(f"找不到视频文件：{path}")
    r = _run([fp, "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)])
    data = json.loads(r.stdout or "{}")
    streams = data.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video" and not (s.get("disposition") or {}).get("attached_pic")), None)
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if v is None or a is None:
        raise CutError("该视频文件必须同时包含画面与音轨")
    w, h = int(v.get("width") or 0), int(v.get("height") or 0)
    rot = 0
    for sd in v.get("side_data_list") or []:
        if "rotation" in sd:
            rot = int(float(sd["rotation"]))
    rot = rot or int(float((v.get("tags") or {}).get("rotate") or 0))
    if abs(rot) % 180 == 90:
        w, h = h, w
    num, _, den = str(v.get("avg_frame_rate") or "30/1").partition("/")
    fps = float(num) / float(den or 1) if float(den or 1) else 30.0
    dur = float((data.get("format") or {}).get("duration") or 0)
    return {
        "duration": round(dur, 2),
        "durationText": fmt_mmss(dur),
        "width": w,
        "height": h,
        "fps": round(fps, 2),
        "sizeMb": round(path.stat().st_size / (1024 * 1024), 1),
    }


def fmt_mmss(sec: float) -> str:
    s = max(0, int(round(sec)))
    return f"{s // 60:02d}:{s % 60:02d}"


def _word_item(text: str, start: float, end: float) -> dict[str, Any]:
    text = (text or "").strip()
    m = PUNCT_END.search(text)
    punct = m.group(1) if m else ""
    return {"start": float(start), "end": float(end), "text": text[: len(text) - len(punct)] if punct else text, "punct": punct}


def parse_srt(srt_path: Path) -> dict[str, Any]:
    """直接解析剪映 / Whisper 导出的 .srt 字幕，毫秒级生成标准 sentences + marks 剪辑方案。"""
    if not srt_path.is_file():
        raise CutError(f"找不到字幕文件：{srt_path}")
    raw = srt_path.read_text(encoding="utf-8", errors="replace").lstrip("\ufeff")
    blocks = re.split(r"\r?\n\s*\r?\n", raw.strip())
    ts_re = re.compile(r"(\d{2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,.](\d{3})")

    def _to_sec(h: str, m: str, s: str, ms: str) -> float:
        return int(h) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0

    segs: list[dict[str, Any]] = []
    for blk in blocks:
        lines = [ln.strip() for ln in blk.splitlines() if ln.strip()]
        if len(lines) < 2:
            continue
        tm_idx = next((i for i, ln in enumerate(lines) if ts_re.search(ln)), None)
        if tm_idx is None:
            continue
        m = ts_re.search(lines[tm_idx])
        assert m is not None
        start = _to_sec(m.group(1), m.group(2), m.group(3), m.group(4))
        end = _to_sec(m.group(5), m.group(6), m.group(7), m.group(8))
        text = " ".join(lines[tm_idx + 1 :]).strip()
        if not text:
            continue
        segs.append({"start": start, "end": max(end, start + 0.05), "text": text, "words": []})

    if not segs:
        raise CutError("SRT 文件里没有有效字幕条目")
    return build_plan_from_transcript({"segments": segs, "engine": "srt"})


def transcribe_video(
    video: Path,
    *,
    cfg: dict[str, Any] | None = None,
    lang: str = "zh",
    model: str = "",
    log: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """用本机 mlx-whisper 或 faster-whisper 免费离线转写，输出带词级时间戳的 transcript。"""
    cfg = cfg or config.load_config()
    ff = _which("ffmpeg")
    if not ff:
        raise CutError("本机未安装 ffmpeg")
    default_pref = "mlx-whisper" if sys.platform == "darwin" else "faster-whisper"
    pref = str(cfg.get("transcribeEngine") or default_pref)
    eng = detect_transcribe_engine(pref)
    if not eng:
        raise CutError("本机未安装 mlx-whisper 或 faster-whisper")
    if not video.is_file():
        raise CutError(f"找不到视频文件：{video}")

    _log = log or (lambda _m: None)
    _log(f"使用引擎 {eng}，先用 ffmpeg 提取 16kHz 单声道音轨…")
    prompt = "以下是普通话的句子，使用简体中文。" if (lang or "zh") == "zh" else None

    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "audio.wav"
        r = _run([ff, "-nostdin", "-y", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000", str(wav)], timeout=1800)
        if r.returncode != 0:
            raise CutError("无法从该视频提取音频（可能无音轨或文件损坏）")
        _log("音轨提取完成，开始本机离线语音转写（首次运行会自动缓存模型权重）…")
        segs: list[dict[str, Any]] = []
        if eng == "mlx_whisper":
            import mlx_whisper

            repo = model or "mlx-community/whisper-large-v3-turbo"
            res = mlx_whisper.transcribe(
                str(wav),
                path_or_hf_repo=repo,
                word_timestamps=True,
                language=lang or None,
                initial_prompt=prompt,
            )
            for s in res.get("segments") or []:
                segs.append({
                    "start": float(s["start"]),
                    "end": float(s["end"]),
                    "text": str(s["text"]).strip(),
                    "words": [_word_item(w["word"], w["start"], w["end"]) for w in (s.get("words") or [])],
                })
        elif eng == "faster_whisper":
            from faster_whisper import WhisperModel

            m = WhisperModel(model or "small", compute_type="int8")
            got, _ = m.transcribe(str(wav), language=lang or None, word_timestamps=True, initial_prompt=prompt)
            for s in got:
                segs.append({
                    "start": float(s.start),
                    "end": float(s.end),
                    "text": s.text.strip(),
                    "words": [_word_item(w.word, w.start, w.end) for w in (s.words or [])],
                })
        else:
            import whisper

            res = whisper.load_model(model or "small").transcribe(str(wav), word_timestamps=True, language=lang or None, initial_prompt=prompt)
            for s in res.get("segments") or []:
                segs.append({
                    "start": float(s["start"]),
                    "end": float(s["end"]),
                    "text": str(s["text"]).strip(),
                    "words": [_word_item(w["word"], w["start"], w["end"]) for w in (s.get("words") or [])],
                })

    _log(f"转写完成：共 {len(segs)} 句语音片段")
    return {"segments": segs, "engine": eng}


def build_plan_from_transcript(transcript: dict[str, Any]) -> dict[str, Any]:
    sents = videocut.sentences_from_transcript(transcript)
    if not sents:
        raise CutError("转写里没有识别到有效口播句子")
    marks = videocut.analyze(sents)
    why_map = {"retake": "说错重来", "mistake": "喊了重来", "filler": "语气词"}
    by_id = {m["id"]: m for m in marks}
    lines = []
    for s in sents:
        mk = by_id.get(s["id"]) or {}
        cut_code = mk.get("cut")
        lines.append({
            "i": s["id"],
            "ts": fmt_mmss(s["start"]),
            "start": round(s["start"], 2),
            "end": round(s["end"], 2),
            "text": s["text"],
            "cut": cut_code or "",
            "cutReason": why_map.get(cut_code, "") if cut_code else "",
            "gapBefore": mk.get("gap_before", 0.0),
            "shot": 0,
        })
    default_drop = [m["id"] for m in marks if m["cut"]]
    return {
        "engine": transcript.get("engine", ""),
        "sentences": sents,
        "marks": marks,
        "lines": lines,
        "drop": default_drop,
        "hooks": [],
        "pause_s": videocut.PAUSE_S,
    }


def ai_plan_shots(
    plan_data: dict[str, Any],
    *,
    title: str,
    density: str = "中",
    cfg: dict[str, Any] | None = None,
    positioning_text: str = "",
) -> dict[str, Any]:
    """调用「独立剪辑 Agent」从全片真实逐字稿里挑高能开头 Hook（避开前 30 秒原开场白）、标明显卡壳废段，并规划时间轴动效镜头表。"""
    cfg = cfg or config.load_config()
    lines = plan_data.get("lines") or []
    drop_set = set(plan_data.get("drop") or [])
    kept = [ln for ln in lines if ln["i"] not in drop_set]
    if not kept:
        kept = lines
    if not kept:
        raise CutError("请先转写原片或导入 .srt 字幕，再让剪辑 Agent 排镜头表")

    # 读取素材库中真实动效风格名称供剪辑 Agent 参考
    mot_list = (materials.get_materials(kind="motion", limit=18, cfg=cfg).get("items") or [])
    style_hints = "、".join(m["name"] for m in mot_list[:12]) or "居中大字弹出、焦糖橙数据高亮卡、左右对比转场、录屏特写放大"

    target_n = {"低": "3-5", "中": "5-8", "高": "8-12"}.get(density, "5-8")
    # 覆盖全片最多 600 句（20–30 分钟长视频不再被 [:120] 截断后半段王炸 Hook）
    transcript_block = "\n".join(f"[{ln['i']}] ({ln['ts']}) {ln['text']}" for ln in kept[:600])
    total_dur = max((float(ln.get("end") or ln.get("start") or 0.0) for ln in kept), default=0.0)
    skip_opening_s = 30.0 if total_dur >= 60.0 else 0.0

    prompt = (
        f"{positioning_text}\n\n"
        f"你是一位顶级口播短视频导演与动效剪辑师。视频标题：《{title}》。\n"
        f"可选视觉动效风格参考：{style_hints}\n"
        f"动效密度要求：{density}（请规划 {target_n} 个关键视觉镜头卡）。\n\n"
        f"下面是带编号和时间戳的全片真实口播逐字稿：\n{transcript_block}\n\n"
        "严格只返回一个 JSON 对象，包含三个字段：\n"
        '1. "hooks": 从中后段挑出 1 段最抓人的原话句子编号数组（整数，支持连续多句短片段如 [199,200,201,202,203,204]，总时长建议 4–14 秒，绝不超过 20 秒）。'
        + (f"严禁挑选前 {int(skip_opening_s)} 秒的开场寒暄句当 Hook，否则会与正片开头重复播放！" if skip_opening_s > 0 else "")
        + " 必须是正文里最有反差、痛点或硬数字的金句，绝不编造新句子。\n"
        '2. "extra_cuts": 可选数组，列出正文中明显的卡壳、找页面自言自语、测试界面小翻车或中英文重复句的编号（整数数组，如 [4, 20, 21]；不确定就返回 []）。\n'
        '3. "shots": 数组，每个元素格式为 {"id": 1, "line_idx": 对应起始句子编号(整数), "ts": "MM:SS–MM:SS", "style": "动效风格名", "preview": "画面要弹出的核心短字(<=18字)", "reason": "为什么这里要加动效(<=40字)"}。'
    )
    res = ai.run_cut_prompt(prompt, cfg=cfg, timeout=120)
    parsed = ai.extract_json_block(res["text"])
    if not isinstance(parsed, dict):
        raise CutError("剪辑 Agent 返回格式无法解析为镜头表 JSON，请重试")

    by_idx = {int(ln["i"]): ln for ln in kept}
    valid_ids = set(by_idx.keys())
    raw_hooks = [int(x) for x in (parsed.get("hooks") or []) if isinstance(x, (int, float)) and int(x) in valid_ids]
    # 过滤前 30 秒开场句（当非开场句存在时），并按时长 ≤ MAX_HOOK_TOTAL_S & 句数 ≤ MAX_HOOKS 保护
    if skip_opening_s > 0:
        non_opening = [i for i in raw_hooks if float(by_idx[i].get("start") or 0.0) >= skip_opening_s]
        if non_opening:
            raw_hooks = non_opening
    hooks: list[int] = []
    acc_s = 0.0
    for hid in raw_hooks:
        if hid in hooks or len(hooks) >= videocut.MAX_HOOKS:
            break
        ln = by_idx[hid]
        dur = max(0.2, float(ln.get("end") or 0.0) - float(ln.get("start") or 0.0))
        if acc_s + dur > videocut.MAX_HOOK_TOTAL_S and hooks:
            break
        hooks.append(hid)
        acc_s += dur

    extra_cuts = [
        int(x) for x in (parsed.get("extra_cuts") or [])
        if isinstance(x, (int, float)) and int(x) in valid_ids and int(x) not in set(hooks)
    ][:24]

    raw_shots = parsed.get("shots") if isinstance(parsed.get("shots"), list) else []
    shots: list[dict[str, Any]] = []
    for idx, s in enumerate(raw_shots[:14], start=1):
        if not isinstance(s, dict):
            continue
        shots.append({
            "id": idx,
            "line_idx": int(s.get("line_idx") or 0),
            "ts": str(s.get("ts") or ""),
            "style": str(s.get("style") or "居中大字弹出"),
            "preview": str(s.get("preview") or "")[:36],
            "reason": str(s.get("reason") or "")[:120],
        })
    if not shots:
        raise CutError("剪辑 Agent 未产出镜头条目，请重试")
    return {"hooks": hooks, "extraCuts": extra_cuts, "shots": shots, "backend": res["backend"], "model": res["model"]}


def proofread_transcript_typos(
    plan_data: dict[str, Any],
    *,
    title: str = "",
    glossary: list[str] | None = None,
    cfg: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """烧字幕前的轻量 AI 错别字校对：只修正 ASR 同音错字与专有名词大小写，严禁改写口播原意或增删句子。"""
    cfg = cfg or config.load_config()
    lines = plan_data.get("lines") or []
    sents = plan_data.get("sentences") or []
    if not lines:
        raise CutError("请先完成本地转写，再执行字幕错别字校对")

    gloss_str = "、".join(glossary[:30]) if glossary else "Park Studio、GitHub、Agent、MCP、SaaS、AI、Obsidian、Chrome、Cookie、Token、中控大屏"
    fixes: dict[int, str] = {}
    batch_size = 90
    last_meta = {"backend": "", "model": ""}

    for start in range(0, len(lines), batch_size):
        chunk = lines[start:start + batch_size]
        block = "\n".join(f"[{ln['i']}] {ln['text']}" for ln in chunk)
        prompt = (
            f"你是严谨的中文语音字幕校对员。视频标题：《{title}》。\n"
            f"常见专有名词词表：{gloss_str}\n\n"
            "请检查下面语音识别出来的口播句子，**只修正明显的同音错别字和专有名词拼写**（如「中空大屏→中控大屏」「Github连接→GitHub链接」）：\n"
            "- 严禁改写说话人的用词、语序或润色文风；\n"
            "- 没有错别字的句子不要输出；\n"
            "- 严格只返回一个 JSON 对象：{\"fixes\": [{\"i\": 句子编号整数, \"text\": \"修正后的整句\"}]}。\n\n"
            f"{block}"
        )
        res = ai.run_cut_prompt(prompt, cfg=cfg, timeout=90)
        last_meta = {"backend": res["backend"], "model": res["model"]}
        parsed = ai.extract_json_block(res["text"])
        if not isinstance(parsed, dict):
            continue
        valid_chunk = {int(ln["i"]): str(ln["text"]) for ln in chunk}
        for item in (parsed.get("fixes") or []):
            if not isinstance(item, dict):
                continue
            try:
                idx = int(item["i"])
            except (KeyError, TypeError, ValueError):
                continue
            new_txt = str(item.get("text") or "").strip()
            old_txt = valid_chunk.get(idx, "")
            # 守卫：防模型乱改写（长度变化不能超过 30%）
            if old_txt and new_txt and new_txt != old_txt and abs(len(new_txt) - len(old_txt)) <= max(4, int(len(old_txt) * 0.30)):
                fixes[idx] = new_txt

    if fixes:
        for ln in lines:
            if ln["i"] in fixes:
                ln["text"] = fixes[ln["i"]]
        for s in sents:
            if s["id"] in fixes:
                s["text"] = fixes[s["id"]]
                # 同步清理逐词时间里被改字的错字（保守：当词数不同时退回按字均匀分布以免错字残留）
                if s.get("words"):
                    old_joined = "".join(str(w.get("text") or "") + str(w.get("punct") or "") for w in s["words"]).strip()
                    if old_joined != fixes[s["id"]]:
                        s["words"] = []

    return {"fixedCount": len(fixes), "fixes": fixes, "lines": lines, "sentences": sents, **last_meta}


def render_rough_cut(
    video: Path,
    plan_data: dict[str, Any],
    out_path: Path,
    *,
    drop: list[int],
    hooks: list[int],
    pause_s: float = videocut.PAUSE_S,
    burn_subs: bool = True,
    aspect: str = "keep",
    log: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """一键粗剪渲染：两遍 -16 LUFS 响度统一 + 可选 ASS 字幕烧录 + 可选 16:9 适配 + faststart MP4。"""
    ff = _which("ffmpeg")
    if not ff:
        raise CutError("本机未安装 ffmpeg")
    _log = log or (lambda _m: None)
    info = probe_video(video)
    sents = plan_data.get("sentences") or []
    try:
        videocut.validate_choices(sents, drop, hooks)
        parts = videocut.build_parts(sents, drop, hooks, pause_s=pause_s, total=info["duration"])
    except videocut.PlanError as exc:
        raise CutError(str(exc)) from exc

    pad_16x9 = (aspect == "16x9") and (info["width"] > info["height"])
    w, h = (1920, 1080) if pad_16x9 else videocut.out_size(info["width"], info["height"])
    fps = 25 if 24.5 <= info["fps"] <= 25.5 else 24 if 23 <= info["fps"] < 24.5 else 30
    by_id = {s["id"]: s for s in sents}
    font_name = detect_font() or "PingFang SC"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    def _ff(args: list[str], timeout: float) -> str:
        r = _run([ff, "-nostdin", "-hide_banner", "-y", *args], timeout=timeout)
        if r.returncode != 0:
            raise CutError("ffmpeg 渲染失败：" + (r.stderr or "")[-360:])
        return r.stderr[-6000:]

    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        spans = [sp for pt in parts for sp in pt.spans]
        _log(f"第 1/3 步：测量整片响度（目标 -16 LUFS · 共 {len(spans)} 个有效说话片段）…")
        (work / "measure.txt").write_text(
            videocut.graph(spans, w=2, h=2, fps=30, ass_path=None, loudnorm=videocut.loudnorm_filter(), video=False),
            encoding="utf-8",
        )
        tail = _ff(["-i", str(video), *_filter_graph_args(ff, work / "measure.txt"), "-map", "[a]", "-f", "null", "-"], timeout=max(120, info["duration"] * 2))
        m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", tail, re.S)
        measured = json.loads(m.group(0)) if m else None
        ln = videocut.loudnorm_filter(measured) if measured and float(measured.get("input_i", -99)) > -70 else None

        files: list[Path] = []
        for k, part in enumerate(parts):
            label = "前置 Hook" if part.kind == "hook" else "正文主片"
            _log(f"第 2/3 步：渲染分段 {k + 1}/{len(parts)}（{label} · {part.dur:.1f}s{' · 烧字幕' if burn_subs else ''}{' · 16:9' if pad_16x9 else ''}）…")
            ass_arg = None
            if burn_subs:
                ass = work / f"cap{k}.ass"
                ass.write_text(videocut.build_ass(videocut.cues_for_part(part, by_id, w, h), w, h, font_name), encoding="utf-8")
                ass_arg = str(ass)
            (work / f"graph{k}.txt").write_text(
                videocut.graph(part.spans, w=w, h=h, fps=fps, ass_path=ass_arg, loudnorm=ln, pad_16x9=pad_16x9),
                encoding="utf-8",
            )
            dst = work / f"part{k}.mp4"
            _ff(
                [
                    "-i", str(video), *_filter_graph_args(ff, work / f"graph{k}.txt"),
                    "-map", "[v]", "-map", "[a]",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(dst),
                ],
                timeout=max(300, part.dur * 12),
            )
            files.append(dst)

        _log("第 3/3 步：封装 faststart 成片并校验时长…")
        if len(files) == 1:
            shutil.move(str(files[0]), out_path)
        else:
            (work / "list.txt").write_text("".join(f"file '{f.as_posix()}'\n" for f in files), encoding="utf-8")
            _ff(["-f", "concat", "-safe", "0", "-i", str(work / "list.txt"), "-c", "copy", "-movflags", "+faststart", str(out_path)], timeout=600)

    got = probe_video(out_path)
    _log(f"成片渲染完成 ✓ {out_path.name}（{got['durationText']} · {got['sizeMb']} MB · faststart）")
    return {
        "file": str(out_path),
        "name": out_path.name,
        "seconds": got["duration"],
        "durationText": got["durationText"],
        "sizeMb": got["sizeMb"],
        "summary": videocut.summarize(parts, sents),
    }


def land_into_publish_project(
    conn: sqlite3.Connection,
    *,
    title: str,
    rendered_mp4: Path,
    transcript_text: str = "",
    ep_dir: Path | None = None,
    extra_publish_json: dict[str, Any] | None = None,
    cfg: dict[str, Any] | None = None,
    log: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """把成片落盘到统一标准工程目录 <projectRoot>/YYYY-MM-DD_<标题>/final/上传/ 并自动导入发布工作台（顺带透传逐字稿与上游元信息）。"""
    cfg = cfg or config.load_config()
    _log = log or (lambda _m: None)
    folder = Path(ep_dir).expanduser().resolve() if ep_dir else projects.scaffold_episode_dir(title, cfg=cfg)
    upload_dir = folder / "final" / "上传"
    upload_dir.mkdir(parents=True, exist_ok=True)
    target_mp4 = upload_dir / "视频（全平台）.mp4"
    if rendered_mp4.resolve() != target_mp4.resolve():
        shutil.copy2(rendered_mp4, target_mp4)
    copy_txt = upload_dir / "文案.txt"
    clean_tr = (transcript_text or "").strip()
    if not copy_txt.exists():
        copy_txt.write_text(f"{title}\n" + (f"\n{clean_tr[:800]}\n" if clean_tr else ""), encoding="utf-8")
    _log(f"已落盘到统一工程目录：{target_mp4}")
    imported = publisher.import_from_project_dir(conn, str(folder), cfg=cfg)
    ep = imported["episode"]
    pj = {**(ep.get("publishJson") or {})}
    changed = False
    if clean_tr:
        pj["transcript"] = clean_tr[:6000]
        changed = True
    if extra_publish_json:
        for k, v in extra_publish_json.items():
            if v is not None and v != "":
                pj[k] = v
                changed = True
    if changed:
        packed = publisher.pack_episode(conn, ep["id"], video_path=str(target_mp4), publish_json=pj)
        ep = packed["episode"]
        try:
            (upload_dir / "publish.json").write_text(json.dumps(ep.get("publishJson") or pj, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError:
            pass
    _log(f"已自动载入发布工作台（EP{ep['episode']}），可直接衔接封面生成与自动发布！")
    return {
        "folder": str(folder),
        "videoPath": str(target_mp4),
        "publishEpisode": ep,
    }


def render_agent_cut_prompt(
    template: str,
    *,
    video_path: str,
    title: str = "",
    script_path: str = "",
    output_path: str = "",
    doc_path: str = "",
) -> str:
    """用真实路径替换视频剪辑提示词模板中的变量（完全保留用户原文措辞与风格）。"""
    tpl = (template or "").strip() or config.DEFAULT_CUT_AGENT_PROMPT
    vp = (video_path or "").strip()
    repls = {
        "{{video_path}}": vp,
        "${video_path}": vp,
        "${此处填入视频文件的具体文件路径}": vp,
        "{{title}}": (title or "").strip(),
        "${title}": (title or "").strip(),
        "{{script_path}}": (script_path or "").strip(),
        "${script_path}": (script_path or "").strip(),
        "{{output_path}}": (output_path or "").strip(),
        "${output_path}": (output_path or "").strip(),
        "{{doc_path}}": (doc_path or "").strip(),
        "${doc_path}": (doc_path or "").strip(),
    }
    out = tpl
    had_video_placeholder = any(ph in tpl for ph in ("{{video_path}}", "${video_path}", "${此处填入视频文件的具体文件路径}"))
    for k, v in repls.items():
        if k in out:
            out = out.replace(k, v)
    if vp and not had_video_placeholder and vp not in out:
        out = f"{vp}\n\n{out}"
    return out


def build_agent_cut_coupling_footer(
    *,
    cut_id: int,
    output_video: Path,
    doc_path: Path,
    result_path: Path,
    script_path: Path | None = None,
    api_base: str = "http://127.0.0.1:8792",
) -> str:
    """生成轻量级工作台落盘与衔接约定（只约定文件路径与回调，绝不干涉 Agent 的审美、创意或工具选择）。"""
    lines = [
        "---",
        "【Park Studio 工作台落盘与衔接约定（仅约定输出路径以便衔接后续封面生成与自动发布，绝不限制你的剪辑创意、审美与实现方式）】",
        f"1. 最终成片 MP4 请直接输出到：{output_video}（H.264 + AAC，建议带 -movflags +faststart）",
        f"2. 详细剪辑手法文档请保存为 Markdown 文件：{doc_path}",
    ]
    if script_path and script_path.is_file():
        lines.append(f"3. 本期定稿口播稿路径（仅作专有名词/事实核对参考，不限制你的剪辑发挥）：{script_path}")
        next_idx = 4
    else:
        next_idx = 3
    lines.append(
        f"{next_idx}. 剪辑完成并落盘后，请顺手将结果回传给工作台（任选其一，或直接落盘到上述路径工作台也会自动识别）：\n"
        f"   - 写入 JSON 回执到 {result_path}（字段：output_video、doc_path、summary）；\n"
        f"   - 或调用本机回调接口：POST {api_base}/api/cut/{cut_id}/agent-complete（JSON 体含 output_video、doc_path、summary），"
        "或调用 MCP 工具 studio_complete_agent_cut。"
    )
    return "\n".join(lines)


def _lookup_upstream_topic(conn: sqlite3.Connection, *, topic_id: int | None, title: str) -> dict[str, Any]:
    """从 topics 表回查 Step 1-2 的定稿正文、选定 Hook 与审稿建议，打通上游耦合。"""
    row = None
    if topic_id:
        row = conn.execute("SELECT * FROM topics WHERE id=?", (int(topic_id),)).fetchone()
    if row is None and (title or "").strip():
        row = conn.execute(
            "SELECT * FROM topics WHERE trash=0 AND title=? ORDER BY updated_at DESC LIMIT 1",
            (title.strip(),),
        ).fetchone()
    if row is None:
        return {"topic_id": None, "title": title, "script_body": "", "hooks": [], "picked_hook": 0, "audit": {}}
    try:
        hooks = json.loads(row["hooks_json"] or "[]")
    except Exception:
        hooks = []
    try:
        audit = json.loads(row["audit_json"] or "{}")
    except Exception:
        audit = {}
    return {
        "topic_id": int(row["id"]),
        "title": str(row["title"] or title),
        "script_body": str(row["body"] or ""),
        "hooks": hooks if isinstance(hooks, list) else [],
        "picked_hook": int(row["picked_hook"] or 0),
        "audit": audit if isinstance(audit, dict) else {},
    }


def prepare_agent_cut_workspace(
    conn: sqlite3.Connection,
    *,
    cut_id: int,
    video_path: str,
    title: str = "",
    prompt_text: str = "",
    include_coupling_footer: bool = True,
    api_base: str = "http://127.0.0.1:8792",
    cfg: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """为「Agent 全权剪辑」秒级初始化统一工程目录、上游定稿文件与提示词任务包（不做本机语音预转写）。"""
    cfg = cfg or config.load_config()
    row = conn.execute("SELECT * FROM cut_projects WHERE id=?", (cut_id,)).fetchone()
    if not row:
        raise CutError("剪辑工程不存在")

    vp_str = (video_path or str(row["source_file"] or "")).strip()
    if not vp_str:
        raise CutError("请先选择或填写本机原片路径（.mp4 / .mov）")
    vp = Path(vp_str).expanduser().resolve()
    vinfo = probe_video(vp)

    clean_title = (title or str(row["title"] or "") or vp.stem).strip()
    upstream = _lookup_upstream_topic(conn, topic_id=row["topic_id"], title=clean_title)
    script_body = upstream["script_body"]

    # 优先沿用当前剪辑工程已创建的目录（避免跨天或改标题重复建空目录）
    existing_dir: Path | None = None
    meta_row = conn.execute("SELECT v FROM kv WHERE k=?", (f"cut_meta:{cut_id}",)).fetchone()
    prev_meta = json.loads(meta_row["v"]) if meta_row else {}
    prev_folder = str(prev_meta.get("agentFolder") or prev_meta.get("publishFolder") or "").strip()
    if prev_folder:
        cand = Path(prev_folder).expanduser()
        if cand.is_dir() and projects._safe_slug(clean_title) in cand.name:
            existing_dir = cand

    ep_dir = existing_dir or projects.scaffold_episode_dir(clean_title, script_body=script_body, cfg=cfg)
    for sub in ("analysis", "subtitles", "final/上传"):
        (ep_dir / sub).mkdir(parents=True, exist_ok=True)

    script_path = ep_dir / "拍摄提纲.md"
    if script_body.strip():
        script_path.write_text(f"# {clean_title}\n\n{script_body.strip()}\n", encoding="utf-8")

    output_video = ep_dir / "final" / "上传" / "视频（全平台）.mp4"
    doc_path = ep_dir / "analysis" / "剪辑手法文档.md"
    result_path = ep_dir / "analysis" / "agent-cut-result.json"
    brief_path = ep_dir / "analysis" / "agent-cut-brief.json"
    prompt_path = ep_dir / "analysis" / "agent-cut-prompt.md"

    base_tpl = (prompt_text or "").strip() or str(cfg.get("cutAgentPromptTemplate") or config.DEFAULT_CUT_AGENT_PROMPT)
    user_prompt = render_agent_cut_prompt(
        base_tpl,
        video_path=str(vp),
        title=clean_title,
        script_path=str(script_path) if script_path.is_file() else "",
        output_path=str(output_video),
        doc_path=str(doc_path),
    )
    footer = build_agent_cut_coupling_footer(
        cut_id=cut_id,
        output_video=output_video,
        doc_path=doc_path,
        result_path=result_path,
        script_path=script_path if script_path.is_file() else None,
        api_base=api_base,
    )
    already_has_contract = str(output_video) in user_prompt or "Park Studio 工作台落盘与衔接约定" in user_prompt
    full_prompt = f"{user_prompt}\n\n{footer}" if (include_coupling_footer and not already_has_contract) else user_prompt

    brief_payload = {
        "schema": "park-studio/agent-cut-brief/v1",
        "cut_id": cut_id,
        "episode": int(row["episode"]),
        "topic_id": upstream["topic_id"],
        "title": clean_title,
        "source_video": str(vp),
        "video_info": vinfo,
        "script_path": str(script_path) if script_path.is_file() else "",
        "script_chars": len(re.sub(r"\s+", "", script_body)),
        "output_video": str(output_video),
        "doc_path": str(doc_path),
        "result_path": str(result_path),
        "ep_dir": str(ep_dir),
        "callback_url": f"{api_base.rstrip('/')}/api/cut/{cut_id}/agent-complete",
        "user_prompt": user_prompt,
        "full_prompt": full_prompt,
        "created_at": db.now_iso(),
    }
    brief_path.write_text(json.dumps(brief_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    prompt_path.write_text(full_prompt, encoding="utf-8")

    conn.execute(
        "UPDATE cut_projects SET topic_id=?, title=?, source_file=?, duration=?, status='cutting', updated_at=? WHERE id=?",
        (upstream["topic_id"] or row["topic_id"], clean_title, str(vp), vinfo["durationText"], db.now_iso(), cut_id),
    )
    conn.commit()
    return {
        "cutId": cut_id,
        "episode": int(row["episode"]),
        "topicId": upstream["topic_id"],
        "title": clean_title,
        "sourceVideo": str(vp),
        "videoInfo": vinfo,
        "epDir": str(ep_dir),
        "outputVideo": str(output_video),
        "docPath": str(doc_path),
        "resultPath": str(result_path),
        "briefPath": str(brief_path),
        "promptPath": str(prompt_path),
        "scriptPath": str(script_path) if script_path.is_file() else "",
        "scriptBody": script_body,
        "scriptChars": len(re.sub(r"\s+", "", script_body)),
        "userPrompt": user_prompt,
        "couplingFooter": footer,
        "fullPrompt": full_prompt,
        "brief": brief_payload,
    }


def ensure_faststart(mp4_path: Path, *, log: Callable[[str], None] | None = None) -> dict[str, Any]:
    """校验 MP4 是否已 faststart；若未满足则 1 秒无损 -c copy -movflags +faststart 自动补齐。"""
    _log = log or (lambda _m: None)
    info = publisher.check_mp4_faststart(mp4_path)
    if not info.get("exists") or info.get("faststart"):
        return info
    ff = _which("ffmpeg")
    if not ff:
        return info
    tmp_path = mp4_path.with_name(f".{mp4_path.stem}.faststart.mp4")
    try:
        _log("检测到成片缺少 faststart，正在 1 秒无损补齐 -movflags +faststart…")
        r = _run([ff, "-nostdin", "-hide_banner", "-v", "error", "-y", "-i", str(mp4_path), "-c", "copy", "-movflags", "+faststart", str(tmp_path)], timeout=180)
        if r.returncode == 0 and tmp_path.is_file() and tmp_path.stat().st_size > 10_000:
            tmp_path.replace(mp4_path)
            return publisher.check_mp4_faststart(mp4_path)
    except Exception:
        pass
    finally:
        tmp_path.unlink(missing_ok=True)
    return publisher.check_mp4_faststart(mp4_path)


def find_agent_cut_outputs(
    ep_dir: Path,
    *,
    dispatched_at: float = 0.0,
    expected_video: Path | None = None,
    expected_doc: Path | None = None,
    source_video: Path | None = None,
) -> dict[str, Any]:
    """扫描标准工程目录与可选回执，检测 Agent 是否已稳定落盘成片与剪辑手法文档。"""
    folder = Path(ep_dir).expanduser()
    if not folder.is_dir():
        return {"ready": False, "writing": False, "videoPath": "", "docPath": "", "result": {}}

    src_resolved = source_video.expanduser().resolve() if source_video and source_video.exists() else None
    min_mtime = max(0.0, float(dispatched_at or 0.0) - 2.0)

    # 1. 读取 agent-cut-result.json 回执（若有）
    res_json: dict[str, Any] = {}
    res_file = folder / "analysis" / "agent-cut-result.json"
    if res_file.is_file() and (min_mtime <= 0 or res_file.stat().st_mtime >= min_mtime):
        try:
            parsed = json.loads(res_file.read_text(encoding="utf-8", errors="replace"))
            if isinstance(parsed, dict):
                res_json = parsed
        except Exception:
            pass

    # 2. 查找成片 MP4（优先回执 → 约定路径 → final/上传/*.mp4 → final/*.mp4 → 工程根目录新 .mp4）
    video_cand: Path | None = None
    explicit_candidates: list[Path] = []
    if res_json.get("output_video"):
        explicit_candidates.append(Path(str(res_json["output_video"])).expanduser())
    if expected_video is not None:
        explicit_candidates.append(expected_video)

    for cand in explicit_candidates:
        if cand.is_file() and cand.stat().st_size > 10_000:
            if min_mtime <= 0 or cand.stat().st_mtime >= min_mtime:
                video_cand = cand
                break

    if video_cand is None:
        search_dirs = [folder / "final" / "上传", folder / "final", folder]
        found_mp4s: list[Path] = []
        for sdir in search_dirs:
            if not sdir.is_dir():
                continue
            for p in sdir.iterdir():
                if not p.is_file() or p.name.startswith(".") or p.suffix.lower() not in (".mp4", ".mov"):
                    continue
                if src_resolved is not None and p.resolve() == src_resolved:
                    continue
                st = p.stat()
                if st.st_size <= 10_000:
                    continue
                if min_mtime > 0 and st.st_mtime < min_mtime:
                    continue
                found_mp4s.append(p)
            if found_mp4s:
                break
        if found_mp4s:
            found_mp4s.sort(key=lambda p: p.stat().st_mtime, reverse=True)
            video_cand = found_mp4s[0]

    # 3. 查找详细剪辑手法文档（.md）
    doc_cand: Path | None = None
    doc_explicit: list[Path] = []
    if res_json.get("doc_path"):
        doc_explicit.append(Path(str(res_json["doc_path"])).expanduser())
    if expected_doc is not None:
        doc_explicit.append(expected_doc)
    for cand in doc_explicit:
        if cand.is_file() and cand.stat().st_size > 20:
            if min_mtime <= 0 or cand.stat().st_mtime >= min_mtime:
                doc_cand = cand
                break
    if doc_cand is None:
        ignore_names = {"agent-cut-prompt.md", "拍摄提纲.md"}
        md_cands: list[Path] = []
        for sdir in (folder / "analysis", folder, folder / "final", folder / "final" / "上传"):
            if not sdir.is_dir():
                continue
            for p in sdir.iterdir():
                if p.is_file() and p.suffix.lower() == ".md" and p.name not in ignore_names and p.stat().st_size > 20:
                    if min_mtime <= 0 or p.stat().st_mtime >= min_mtime:
                        md_cands.append(p)
        if md_cands:
            md_cands.sort(key=lambda p: p.stat().st_mtime, reverse=True)
            doc_cand = md_cands[0]

    if video_cand is None:
        return {
            "ready": False,
            "writing": False,
            "videoPath": "",
            "docPath": str(doc_cand) if doc_cand else "",
            "result": res_json,
        }

    # 避免在 ffmpeg 仍在写入时提前导入：mtime 距今 < 1.5s 视为写入中
    age_s = time.time() - video_cand.stat().st_mtime
    if age_s < 1.5 and not res_json:
        return {
            "ready": False,
            "writing": True,
            "videoPath": str(video_cand),
            "docPath": str(doc_cand) if doc_cand else "",
            "result": res_json,
        }

    return {
        "ready": True,
        "writing": False,
        "videoPath": str(video_cand),
        "docPath": str(doc_cand) if doc_cand else "",
        "result": res_json,
    }


def _plain_text_from_srt(srt_path: Path) -> str:
    try:
        plan = parse_srt(srt_path)
        return "\n".join(str(ln.get("text") or "").strip() for ln in (plan.get("lines") or []) if str(ln.get("text") or "").strip())
    except Exception:
        return ""


def complete_agent_cut(
    conn: sqlite3.Connection,
    *,
    cut_id: int,
    output_video: str = "",
    doc_path: str = "",
    final_transcript: str = "",
    summary: str = "",
    cover_frame_timestamps: list[float] | None = None,
    cfg: dict[str, Any] | None = None,
    log: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """统一收敛入口：验收 Agent 产出的成片与剪辑文档 → 补齐 faststart → 入库发布工作台（无缝衔接封面与自动发布）。"""
    cfg = cfg or config.load_config()
    _log = log or (lambda _m: None)
    row = conn.execute("SELECT * FROM cut_projects WHERE id=?", (cut_id,)).fetchone()
    if not row:
        raise CutError("剪辑工程不存在")

    meta_row = conn.execute("SELECT v FROM kv WHERE k=?", (f"cut_meta:{cut_id}",)).fetchone()
    meta: dict[str, Any] = json.loads(meta_row["v"]) if meta_row else {}
    title = str(row["title"] or "未命名作品").strip()
    upstream = _lookup_upstream_topic(conn, topic_id=row["topic_id"], title=title)

    folder_raw = str(meta.get("agentFolder") or meta.get("publishFolder") or "").strip()
    ep_dir = Path(folder_raw).expanduser().resolve() if folder_raw else projects.scaffold_episode_dir(title, script_body=upstream["script_body"], cfg=cfg)
    ep_dir.mkdir(parents=True, exist_ok=True)

    # 自动探测（若调用方未显式传路径）
    scanned = find_agent_cut_outputs(
        ep_dir,
        dispatched_at=0.0,
        expected_video=ep_dir / "final" / "上传" / "视频（全平台）.mp4",
        expected_doc=ep_dir / "analysis" / "剪辑手法文档.md",
        source_video=Path(str(row["source_file"])).expanduser() if row["source_file"] else None,
    )
    res_json = scanned.get("result") or {}

    vp_str = (output_video or str(res_json.get("output_video") or "") or scanned.get("videoPath") or "").strip()
    if not vp_str:
        raise CutError(f"尚未在工程目录检测到新成片 MP4（目标路径：{ep_dir / 'final' / '上传' / '视频（全平台）.mp4'}）")
    vp = Path(vp_str).expanduser().resolve()
    if not vp.is_file():
        raise CutError(f"找不到成片文件：{vp}")

    vinfo = probe_video(vp)
    upload_dir = ep_dir / "final" / "上传"
    upload_dir.mkdir(parents=True, exist_ok=True)
    target_mp4 = upload_dir / "视频（全平台）.mp4"
    if vp != target_mp4.resolve():
        shutil.copy2(vp, target_mp4)
        vp = target_mp4.resolve()

    fs_info = ensure_faststart(vp, log=_log)

    # 定位并读取 Agent 写的详细剪辑手法文档
    dp_str = (doc_path or str(res_json.get("doc_path") or "") or scanned.get("docPath") or "").strip()
    doc_file = Path(dp_str).expanduser().resolve() if dp_str else None
    doc_content = ""
    if doc_file and doc_file.is_file():
        try:
            doc_content = doc_file.read_text(encoding="utf-8", errors="replace").strip()
        except OSError:
            doc_content = ""
    elif doc_file is None:
        dp_str = ""

    # 逐字稿兜底链：回执 > final.srt > Step 1-2 定稿正文（绝不丢上游准确文字） > 拍摄提纲.md
    tr_text = (final_transcript or str(res_json.get("final_transcript") or "")).strip()
    if not tr_text:
        for srt_cand in (ep_dir / "subtitles" / "final.srt", ep_dir / "subtitles" / "source.srt"):
            if srt_cand.is_file():
                tr_text = _plain_text_from_srt(srt_cand)
                if tr_text:
                    break
    if not tr_text:
        tr_text = upstream["script_body"].strip()
    if not tr_text and (ep_dir / "拍摄提纲.md").is_file():
        try:
            tr_text = (ep_dir / "拍摄提纲.md").read_text(encoding="utf-8", errors="replace").strip()
        except OSError:
            pass

    clean_summary = (summary or str(res_json.get("summary") or res_json.get("edit_summary") or "")).strip()
    if not clean_summary:
        clean_summary = f"Agent 全权剪辑完成：{vinfo['durationText']} · {vinfo['width']}×{vinfo['height']} · {vinfo['sizeMb']} MB"

    extra_pj: dict[str, Any] = {
        "topic_id": upstream["topic_id"],
        "cut_id": cut_id,
        "edit_engine": "agent_full",
        "script_body": upstream["script_body"][:6000] if upstream["script_body"] else "",
        "agent_doc_path": str(doc_file) if (doc_file and doc_file.is_file()) else "",
        "agent_edit_summary": clean_summary[:600],
    }
    ts_list = cover_frame_timestamps if cover_frame_timestamps is not None else res_json.get("cover_frame_timestamps")
    if isinstance(ts_list, list) and ts_list:
        extra_pj["cover_frame_timestamps"] = [float(x) for x in ts_list if isinstance(x, (int, float))][:6]

    landed = land_into_publish_project(
        conn,
        title=title,
        rendered_mp4=vp,
        transcript_text=tr_text,
        ep_dir=ep_dir,
        extra_publish_json=extra_pj,
        cfg=cfg,
        log=_log,
    )
    ep = landed["publishEpisode"]

    ts_now = db.now_iso()
    conn.execute("UPDATE cut_projects SET status='done', updated_at=? WHERE id=?", (ts_now, cut_id))
    new_meta = {
        **meta,
        "mode": "agent",
        "outputPath": landed["videoPath"],
        "publishFolder": landed["folder"],
        "agentFolder": landed["folder"],
        "agentStatus": "done",
        "agentDocPath": str(doc_file) if (doc_file and doc_file.is_file()) else "",
        "agentDocContent": doc_content[:24000],
        "agentSummary": clean_summary,
        "agentOutputInfo": vinfo,
        "publishEpisodeId": ep["id"],
        "completedAt": ts_now,
    }
    conn.execute("INSERT OR REPLACE INTO kv(k, v) VALUES (?, ?)", (f"cut_meta:{cut_id}", json.dumps(new_meta, ensure_ascii=False)))

    # 若 SOP active item 与本期一致，同步推进其状态与 episodeId
    wf_row = conn.execute("SELECT v FROM kv WHERE k='workflow_active_item'").fetchone()
    if wf_row and wf_row["v"]:
        try:
            wf_item = json.loads(wf_row["v"])
            if isinstance(wf_item, dict) and (wf_item.get("cutId") == cut_id or wf_item.get("title") == title):
                wf_item["episodeId"] = ep["id"]
                wf_item["outputPath"] = landed["videoPath"]
                wf_item["editEngineUsed"] = "agent_full"
                wf_item["updatedAt"] = ts_now
                conn.execute("INSERT OR REPLACE INTO kv(k, v) VALUES ('workflow_active_item', ?)", (json.dumps(wf_item, ensure_ascii=False),))
        except Exception:
            pass

    conn.commit()
    db.log_event(conn, f"EP{ep['episode']}", "Agent 全权剪辑", "成片验收并入库发布台", f"{vinfo['durationText']} · {vinfo['sizeMb']}MB")
    events.BUS.publish("agent_cut_done", {
        "cutId": cut_id,
        "episodeId": ep["id"],
        "videoPath": landed["videoPath"],
        "docPath": new_meta["agentDocPath"],
        "toast": f"Agent 剪辑完成并已入库 EP{ep['episode']}，可直接去生成封面与自动发布！",
    })
    return {
        "ok": True,
        "cutId": cut_id,
        "folder": landed["folder"],
        "videoPath": landed["videoPath"],
        "videoInfo": vinfo,
        "faststart": fs_info,
        "docPath": new_meta["agentDocPath"],
        "docContent": doc_content,
        "summary": clean_summary,
        "publishEpisode": ep,
    }


class CutJobManager:
    """线程安全的后台剪辑任务管理（供前端每秒轮询进度与实时日志）。"""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, dict[str, Any]] = {}

    def start(self, kind: str, title: str, fn: Callable[[Callable[[str], None]], dict[str, Any]]) -> dict[str, Any]:
        jid = uuid.uuid4().hex[:10]
        job = {
            "id": jid,
            "kind": kind,
            "title": title,
            "state": "running",
            "logs": [f"[{datetime.now(CN).strftime('%H:%M:%S')}] 启动任务：{title}"],
            "result": None,
            "error": "",
            "startedAt": time.time(),
            "finishedAt": 0.0,
        }
        with self._lock:
            self._jobs[jid] = job
            if len(self._jobs) > 25:
                oldest = sorted(self._jobs.keys(), key=lambda k: self._jobs[k]["startedAt"])[0]
                self._jobs.pop(oldest, None)

        def log_fn(msg: str) -> None:
            line = f"[{datetime.now(CN).strftime('%H:%M:%S')}] {msg}"
            with self._lock:
                self._jobs[jid]["logs"].append(line)

        def worker() -> None:
            try:
                res = fn(log_fn)
                with self._lock:
                    self._jobs[jid]["state"] = "done"
                    self._jobs[jid]["result"] = res
                    self._jobs[jid]["finishedAt"] = time.time()
            except Exception as exc:
                log_fn(f"失败：{exc}")
                with self._lock:
                    self._jobs[jid]["state"] = "failed"
                    self._jobs[jid]["error"] = str(exc)
                    self._jobs[jid]["finishedAt"] = time.time()

        threading.Thread(target=worker, daemon=True).start()
        return self.get(jid) or job

    def get(self, jid: str) -> dict[str, Any] | None:
        with self._lock:
            j = self._jobs.get(jid)
            if not j:
                return None
            return {**j, "logs": list(j["logs"])}


def _fmt_srt_ts(sec: float) -> str:
    ms = max(0, int(round(sec * 1000)))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, rem = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{rem:03d}"


def translate_srt(
    lines: list[dict[str, Any]],
    out_path: Path,
    *,
    target_lang: str = "en",
    bilingual: bool = False,
    cfg: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """用本机 AI 把逐字稿句级字幕翻译为英文（或中英双语）标准 .srt 文件，供 YouTube/TikTok/LinkedIn 外挂字幕。"""
    valid = [ln for ln in (lines or []) if str(ln.get("text") or "").strip()]
    if not valid:
        raise CutError("当前没有可翻译的字幕句子，请先转写原片或导入 .srt")
    cfg = cfg or config.load_config()
    lang_label = "natural, concise English subtitles (<=80 chars per cue)" if target_lang == "en" else "自然简洁的简体中文字幕"
    items_txt = "\n".join(f'{ln["i"]}: {str(ln.get("text") or "").strip()}' for ln in valid[:160])
    prompt = (
        f"You are a professional subtitle translator for short-form creator videos.\n"
        f"Translate every numbered line below into {lang_label}. Keep meaning sharp and spoken-natural.\n\n"
        f"{items_txt}\n\n"
        'Return strictly a JSON object mapping string line numbers to translated strings, e.g. {"0": "...", "1": "..."}.'
    )
    res = ai.run_prompt(prompt, cfg=cfg, timeout=120)
    parsed = ai.extract_json_block(res["text"])
    if not isinstance(parsed, dict):
        raise CutError("字幕翻译返回格式无法解析为 JSON，请重试")

    cues: list[str] = []
    idx_out = 1
    for pos, ln in enumerate(valid):
        orig = str(ln.get("text") or "").strip()
        tr = str(parsed.get(str(ln.get("i"))) or parsed.get(ln.get("i")) or orig).strip()
        start = float(ln.get("start") if ln.get("start") is not None else pos * 3.0)
        end = float(ln.get("end") if ln.get("end") is not None else start + 2.8)
        if end <= start:
            end = start + 1.5
        body = f"{tr}\n{orig}" if bilingual and tr != orig else tr
        cues.append(f"{idx_out}\n{_fmt_srt_ts(start)} --> {_fmt_srt_ts(end)}\n{body}")
        idx_out += 1

    out_path.parent.mkdir(parents=True, exist_ok=True)
    srt_text = "\n\n".join(cues) + "\n"
    out_path.write_text(srt_text, encoding="utf-8")
    return {
        "ok": True,
        "path": str(out_path),
        "cues": len(cues),
        "targetLang": target_lang,
        "bilingual": bilingual,
        "preview": "\n\n".join(cues[:6]),
        "backend": res["backend"],
        "model": res["model"],
    }


JOBS = CutJobManager()

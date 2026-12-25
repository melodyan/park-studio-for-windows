"""Park Studio 本地配置管理（~/.park-studio/config.yaml）。"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

import yaml

_IS_WIN = sys.platform.startswith("win")
_DEFAULT_PROJECT_ROOT = "~/Videos/ParkStudio" if _IS_WIN else "~/Movies/ParkStudio"
_DEFAULT_TRANSCRIBE_ENGINE = "mlx-whisper" if sys.platform == "darwin" else "faster-whisper"

DEFAULT_CUT_AGENT_PROMPT = (
    "{{video_path}}    这是我的视频地址  我想让你帮我剪一下这个视频  体现出你的审美  "
    "这个视频全权交给你做剪辑   不要调用任何skill   完全用你自己的能力   你的审美  你的想法   "
    "音效  音乐啊  也由你来制作   剪辑完毕后  请你出一份详细的剪辑文档  把你这次的剪辑手法，"
    "整体风格，素材贴片，花字摆放的位置，还有动画是怎么添加的、音乐是怎么选择的，帮我整理成一份完整的文档，"
    "尽量写的详细一点   你写完后  我会尝试用其他视频  看看能不能稳定的复现出这个风格出来"
)

DEFAULT_PACK_TITLES_PROMPT = (
    "{{video_path}}    这是我的成片视频地址\n"
    "当前暂定主题：{{title}}\n"
    "口播逐字稿 / 稿件参考：{{script_path}}\n\n"
    "我想让你帮我为这条视频起 6 个高点击率、彼此角度完全不同的备选标题（每条附带点击动机、观众为什么会点、以及配套的封面大字），"
    "不要调用任何skill   完全用你自己的判断、你的审美、你对人性和短视频点击心理的理解来做   "
    "做完后，请你出一份详细的标题策略与复现文档，把你这次的切入角度、标题句式、用词习惯、反差/钩子是怎么设计的、"
    "封面大字是怎么和标题搭配的，尽量写得详细一点   你写完后  我会尝试用其他视频  看看能不能稳定的复现出这个标题水准"
)

DEFAULT_PACK_COVERS_PROMPT = (
    "{{video_path}}    这是我的成片视频地址\n"
    "当前主标题 / 封面大字：{{cover_headline}}\n"
    "可选副标题 / 卖点标签：{{cover_subtitle}}\n"
    "封面输出目录：{{upload_dir}}\n\n"
    "我想让你帮我为这条视频设计并生成 3 个比例的高点击率封面（竖版 3:4/9:16、横版 4:3、16:9 横版），体现出你的审美   "
    "不要调用任何skill   完全用你自己的能力   你的审美  你的构图与配色想法来做   "
    "做好之后，请你出一份详细的封面设计文档，把你这次的选帧/人物处理逻辑、整体风格与配色、字体与排版比例、"
    "花字/装饰元素位置、光影与细节处理，帮我整理成一份完整的文档，尽量写的详细一点   "
    "你写完后  我会尝试用其他视频  看看能不能稳定的复现出这套封面风格出来"
)

DEFAULT_PACK_COPY_PROMPT = (
    "{{video_path}}    这是我的成片视频地址\n"
    "当前主标题：{{title}}\n"
    "口播逐字稿 / 稿件参考：{{script_path}}\n"
    "当前已启用平台及语言/载体策略：\n{{platforms_summary}}\n\n"
    "我想让你帮我为上面每个平台写出真正原生的标题、正文/简介和话题标签（英文平台写成地道英文独立内容，绝不生硬机翻或让英文纯文字/图文帖去提看中文视频），"
    "不要调用任何skill   完全用你自己的能力   你的语感和表达审美来做   "
    "写完之后，请你出一份详细的分平台文案策略与复现文档，把你对每个平台的语气定位、开头钩子、段落结构、互动/引导话术、"
    "话题标签选择规则整理成一份完整的文档，尽量写的详细一点   "
    "你写完后  我会尝试用其他视频  看看能不能稳定的复现出这套文案水准"
)

DEFAULT_PACK_ALL_PROMPT = (
    "{{video_path}}    这是我的成片视频地址\n"
    "当前暂定主题：{{title}}\n"
    "口播逐字稿 / 稿件参考：{{script_path}}\n"
    "封面大字参考：{{cover_headline}}  副标题参考：{{cover_subtitle}}\n"
    "封面输出目录：{{upload_dir}}\n"
    "当前已启用平台及语言/载体策略：\n{{platforms_summary}}\n\n"
    "我想让你把这条视频的发布包装三件事（① 6 个不同动机的备选标题 + ② 3 比例封面：3:4/9:16 竖、4:3 横、16:9 横 + ③ 上述各平台专属文案与标签）"
    "整体统筹起来一次性做完，保持视觉与文案风格高度统一，体现出你的审美   "
    "不要调用任何skill   完全用你自己的能力   你的审美  你的想法来做   "
    "全部完成后，请你出一份详细的发布包装复现文档，把你的整体创意主线、标题方法、封面设计参数（配色/字体/排版/选帧）、"
    "以及各平台文案规则整理成一份完整的文档，尽量写的详细一点   "
    "你写完后  我会尝试用其他视频  看看能不能稳定的复现出整套包装风格"
)

DEFAULT_CONFIG: dict[str, Any] = {
    "owner": "Creator",
    "aiBackend": "gemini",          # gemini | claude | codex | api
    "aiModel": "neon",              # Gemini CLI 默认模型（留空则走 CLI 默认）
    "cutAgentBackend": "inherit",   # inherit（跟随全局）| gemini | claude | codex | custom
    "cutAgentModel": "",            # 独立剪辑 Agent 模型（留空跟随该引擎默认）
    "cutAgentCmd": "",              # 自定义剪辑 CLI / Skill 命令（选 custom 时使用）
    "cutAgentAllowExec": False,     # 是否授权剪辑 Agent 在当前视频工程目录内读写文件并执行剪辑/封面脚本
    "cutAgentPromptTemplate": DEFAULT_CUT_AGENT_PROMPT,  # Agent 全权剪辑默认提示词模板（支持 {{video_path}} 等变量）
    "cutAgentPromptPresets": [],    # 用户保存的剪辑提示词模板列表 [{"id", "name", "prompt"}]
    "cutAgentDispatchMode": "orca", # orca（优先在 Orca 开可见对话）| cli（直接调本机 Agent CLI 并持久化会话）
    "cutAgentOrcaAgent": "antigravity",  # Orca 启动的 Agent ID：antigravity | codex | dsh
    "cutAgentOrcaWorktree": "",     # 可选：指定 Orca worktree 选择器，留空自动按工程目录匹配
    "packAgentBackend": "inherit_cut",        # inherit_cut | inherit | agy | gemini | claude | codex | custom
    "packAgentModel": "",                     # 留空则跟随剪辑 Agent（或所选引擎默认）
    "packAgentCmd": "",                       # 选 custom 时生效
    "packAgentDispatchMode": "inherit_cut",   # inherit_cut | orca | cli
    "packAgentOrcaAgent": "inherit_cut",      # inherit_cut | antigravity | codex | dsh
    "packAgentOrcaWorktree": "",              # 留空跟随剪辑 Agent worktree 设置
    "packTitlesPromptTemplate": DEFAULT_PACK_TITLES_PROMPT,
    "packCoversPromptTemplate": DEFAULT_PACK_COVERS_PROMPT,
    "packCopyPromptTemplate": DEFAULT_PACK_COPY_PROMPT,
    "packAllPromptTemplate": DEFAULT_PACK_ALL_PROMPT,
    "packPromptPresets": {"titles": [], "covers": [], "copy": [], "all": []},
    "editEngine": "auto",           # auto（中/重动效且 Editroom 在线时直连）| ffmpeg | editroom
    "editroomMcpUrl": "http://127.0.0.1:47920/mcp",
    "platformTransportMode": "cli_first",  # cli_first（官方 CLI 优先，未就绪自动回退 Chrome CDP）| cdp_only
    "proactiveEnabled": True,       # Milestone 2 主动性引擎总开关
    "watchEnabled": True,           # 原片目录自动监听开关
    "watchDir": f"{_DEFAULT_PROJECT_ROOT}/Inbox",
    "watchPollSec": 8,              # 目录监听轮询间隔（秒）
    "signalPollSec": 900,           # 24h/72h 爆款与 KPI 信号巡检间隔（秒）
    "proactiveQuietStart": "17:30", # 静默开始时间（不弹系统通知与飞书，仅静默写入收件箱）
    "proactiveQuietEnd": "11:00",   # 静默结束时间（默认仅在 11:00-17:30 主动推送）
    "proactiveNotifyMac": True,
    "proactiveNotifyFeishu": True,
    "viralMultiplier": 1.8,         # 24h/72h 播放达历史中位数多少倍触发爆款信号
    "apiBaseUrl": "https://api.deepseek.com/v1",
    "apiKey": "",
    "apiModel": "deepseek-chat",
    "geminiApiKey": "",
    "teardownMode": "standard",     # lite | standard | deep | custom
    "teardownModules": ["mainline", "opening", "segments", "angles7"],
    "teardownCustomPrompt": "",
    "benchmarkAutoTeardown": True,  # 每日同步抓到近 7 天新对标视频后自动转写并拆解（历史老片不批量拆）
    "benchmarkAutoTeardownDays": 7,
    "benchmarkAutoTeardownMaxPerDay": 5,
    "onboardingDone": False,
    "weeklyVideoGoal": 3,           # 每周目标发布条数 KPI
    "reach30dGoal": 1000000,        # 30 天目标触达人数（全平台播放量）
    "uiLang": "auto",               # auto | zh | en
    "platformStrategy": {
        "douyin":    {"lang": "zh", "format": "video"},
        "xhs":       {"lang": "zh", "format": "video"},
        "bilibili":  {"lang": "zh", "format": "video"},
        "channels":  {"lang": "zh", "format": "video"},
        "youtube":   {"lang": "zh", "format": "video"},
        "wechat":    {"lang": "zh", "format": "image_text"},
        "instagram": {"lang": "en", "format": "image_text"},
        "meta":      {"lang": "en", "format": "image_text"},
        "linkedin":  {"lang": "en", "format": "text"},
        "x":         {"lang": "en", "format": "text"},
        "threads":   {"lang": "en", "format": "text"},
        "tiktok":    {"lang": "en", "format": "image_text"},
    },
    "obsidianPath": "~/Documents/Obsidian",
    "newsletterItemsPath": "",
    "obsidianFolders": {
        "newsletter": "006_ai daily newsletter",
        "saved": "002_个人收藏",
        "clippings": "002_clippings",
        "benchmarks": "002_对标内容",
        "pete": "011_pete",
        "writing": "003_park原始输出",
        "kline": "007_kline daily newsletter",
    },
    "kbEnabledFolders": [],
    "catalogDir": "",
    "catalogStaticDir": "",
    "makePreviewsDir": "",
    "devRepos": [],
    "positioningFile": "",
    "profileFile": "",
    "personaDir": "",
    "projectRoot": _DEFAULT_PROJECT_ROOT,
    "transcribeEngine": _DEFAULT_TRANSCRIBE_ENGINE,
    "tikhubOptionalKey": "",
    "chromePort": 9333,
    "chromeProfile": "~/.park-studio/chrome-profile",
    "feishuEnabled": False,
    "feishuWebhook": "",
    "feishuLogin": False,
    "wechatIlinkEnabled": False,
    "siteEnabled": False,
    "siteName": "",
    "siteUrl": "",
    "siteAdminPath": "/admin",
    "siteDashApi": "/api/admin/dashboard",
    "communityKey": "",
    "sharedBenchmarkOptIn": False,
    "telemetryOptIn": False,
    "coverStyleDir": "",            # 自定义封面风格参考目录（留空则自动检查 ~/.park-studio/cover-styles/）
    "codexCoverModel": "",          # 棚拍封面 image_gen 使用的 Codex 模型（留空则走本机 Codex 默认）
    "defaultPlatformTags": {},      # 各平台默认固定话题预设（如 {"douyin": ["抖音精选app", ...]}）
    "learnLinks": True,
    "modules": {
        "source": True,
        "clients": True,
        "site": True,
        "kline": False,
        "conversion": True,
    },
}


def data_dir() -> Path:
    raw = os.environ.get("PARK_STUDIO_DATA", "~/.park-studio")
    p = Path(raw).expanduser()
    p.mkdir(parents=True, exist_ok=True)
    return p


def config_path() -> Path:
    return data_dir() / "config.yaml"


def projects_dir() -> Path:
    p = data_dir() / "projects"
    p.mkdir(parents=True, exist_ok=True)
    return p


def _deep_merge(base: dict[str, Any], over: dict[str, Any]) -> dict[str, Any]:
    out = dict(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load_config() -> dict[str, Any]:
    path = config_path()
    if not path.is_file():
        save_config(DEFAULT_CONFIG)
        return _deep_merge(DEFAULT_CONFIG, {})
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except Exception:
        raw = {}
    return _deep_merge(DEFAULT_CONFIG, raw if isinstance(raw, dict) else {})


def save_config(patch: dict[str, Any]) -> dict[str, Any]:
    path = config_path()
    current = DEFAULT_CONFIG
    if path.is_file():
        try:
            loaded = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
            if isinstance(loaded, dict):
                current = _deep_merge(DEFAULT_CONFIG, loaded)
        except Exception:
            pass
    merged = _deep_merge(current, patch)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(merged, allow_unicode=True, sort_keys=False), encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return merged

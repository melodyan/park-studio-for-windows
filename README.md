# 工作台 · Park Studio 本地内容中控

> 开源项目 [zinan92/park-studio](https://github.com/zinan92/park-studio)（v0.6.1，MIT）在本机的落地安装。
> 搭建日期：2026-12-21 ｜ 当前状态：**已安装并启动，Web 版可用；已配开机自启 + GitHub 关联 + 每周一自动更新（飞书通知）**
> 访问地址：<http://127.0.0.1:8792/>

## 这是什么

Park Studio 是一个 Local-first、Agent-First 的开源内容创作操作系统（Creator OS）：中控、选题、剪辑、发布、运营、复盘一条线。核心卖点：

- 本机运行（`127.0.0.1:8792`），数据存在 `C:\Users\Administrator\.park-studio\`，不经云端中转
- MCP 接入本机 Agent（Claude Code / Codex / Gemini CLI / Antigravity / Cursor 等），SSE 实时画布
- 视频粗剪、对标拆解、封面生成、双模式剪辑
- 12 平台按需填表（专用 Chrome CDP 隔离 Profile，默认端口 `:9333`）
- Obsidian 笔记库只读挂载（可选）

## 目录结构

```text
E:\工作台\
├── README.md                  # 本文件：项目总览
├── start-park-studio.bat      # 一键启动（自动判断是否已运行，并打开浏览器）
├── start-park-studio-server.bat # 后台启动服务（不开浏览器；开机自启用）
└── park-studio\               # 上游源码（git 仓库：origin=上游，main 上有 1 个本地 Windows 修复提交）
    ├── .git\                  # Git 历史（关联 https://github.com/zinan92/park-studio.git）
    ├── .venv\                 # 项目独立虚拟环境（Python 3.13.14）
    ├── src\park_studio\       # 源码：app.py / server.py / cdp.py / publisher.py ...
    ├── scripts\               # 上游脚本（install.sh / build-macos-app.sh 等，面向 macOS/Linux）
    ├── desktop\macos\         # macOS 桌面壳（Windows 不适用）
    ├── docs\                  # 上游文档
    ├── pyproject.toml         # 包定义与依赖
    └── README.md              # 上游说明
```

## 快速开始

**方式 A：双击一键启动（推荐）**

```text
E:\工作台\start-park-studio.bat
```

脚本会：进入 `park-studio` → 检查服务是否已在运行 → 未运行则最小化启动服务并轮询等待 → 打开 <http://127.0.0.1:8792/>。关闭「Park Studio Server」窗口即停止服务。

**方式 B：命令行启动**

```bat
cd /d E:\工作台\park-studio
set PYTHONUTF8=1
.venv\Scripts\python.exe -m park_studio.server serve --host 127.0.0.1 --port 8792
```

**环境自检**

```bat
cd /d E:\工作台\park-studio
set PYTHONUTF8=1
.venv\Scripts\park-studio.exe doctor
```

**开机自启（已配置）**

- 登录 Windows 时自动运行 `C:\Users\Administrator\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\Park Studio Server.bat`（GBK 编码），它调用 `E:\工作台\start-park-studio-server.bat`：先探测 `127.0.0.1:8792/api/health`，没运行才在最小化窗口拉起 `python -m park_studio.server serve`（不开浏览器）。
- 想关掉自启：删除启动文件夹里的 `Park Studio Server.bat` 即可。

## 自动更新与飞书通知

- 仓库已关联上游：`origin = https://github.com/zinan92/park-studio.git`，分支 `main`；本地提交 `83a23e2`（修 Windows Chrome 检测 `deps.py`）叠在 `origin/main` 之上。
- WorkBuddy 定时任务 **「Park Studio 工作台每周更新」**（ID `2d857872-6191-4094-ab00-b80a2a989e4d`）：每周一 09:00 自动执行，用 `git pull --rebase --autostash` 经本机 v2rayN 代理（`127.0.0.1:10808`）拉取上游更新 → 有更新则列出提交并重启 8792 服务做健康检查 → **无论结果如何都推送飞书群机器人**（Webhook 同 cheat-on-content，消息以 `AutoMedia` 开头、带精确到秒时间戳）。
- 拉取失败/冲突时不会强推或重置，只报告「需人工处理」；代理不通会尝试直连并回退 GitHub API 查最新提交。
- 手动更新可在 Git Bash 执行：
  `env -u HTTP_PROXY -u HTTPS_PROXY git -c http.proxy=http://127.0.0.1:10808 -c https.proxy=http://127.0.0.1:10808 pull --rebase --autostash origin main`

## 运行信息速查

| 项 | 值 |
|---|---|
| 源码版本 | park-studio 0.6.1（上游 main 分支，2026-12-11 提交） |
| 运行环境 | `E:\工作台\park-studio\.venv`，Python 3.13.14（要求 ≥ 3.11） |
| 核心依赖 | fastapi 0.168.3 / uvicorn 0.58.0 / pyyaml 6.0.5 / httpx 0.29.0 / websockets 17.4 / pydantic 2.14.4 |
| 服务地址 | <http://127.0.0.1:8792/>（仅本机回环监听） |
| 数据目录 | `C:\Users\Administrator\.park-studio\`（`config.yaml`、`studio.db`） |
| 当前 AI 引擎 | `aiBackend: agy` / `aiModel: neon`（Antigravity，已登录）；`cutAgentBackend: codex`（写稿/剪辑 Agent）；可改配置切回 `codex` |
| 扩展依赖（D 盘） | `D:\faster-whisper`（语音转写 faster-whisper 1.2.1）、`D:\yt-dlp`（链接解析 yt-dlp 2026.12.12），经 `.venv` 的 `.pth` 接入 |
| FFmpeg | 复用本机 `D:\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe` |
| 视频工程目录 | `E:\工作台\projects`（原片监听 `Inbox`） |
| 知识库 | `E:\知识库\ai-knowledge-base`（已挂载） |
| 上游仓库 | <https://github.com/zinan92/park-studio> |

## 文档索引

项目文档存放在知识库 `E:\知识库\ai-knowledge-base\`（本目录只留 README 与启动脚本）：

- [02-项目/20261221-Park Studio工作台搭建.md](<E:/知识库/ai-knowledge-base/02-项目/20261221-Park Studio工作台搭建.md>)：项目进度与待办（模板化：验收标准 / 阶段规划 / 任务清单 / 进度记录）
- [04-资产/20261221-流程-Park Studio工作台搭建记录-v1.md](<E:/知识库/ai-knowledge-base/04-资产/20261221-流程-Park Studio工作台搭建记录-v1.md>)：全轮次时间线 + 踩坑汇总（只记记录，不重复写步骤）
- [04-资产/20261221-流程-Park Studio工作台安装与配置-v1.md](<E:/知识库/ai-knowledge-base/04-资产/20261221-流程-Park Studio工作台安装与配置-v1.md>)：唯一可复用流程（落地结构 / 安装步骤 / 配置 / 自启 / Git 周更 / 知识库联动 / 运维速查 / 上游模块速览）

## 注意事项

- `park-studio` 现在是完整 git 仓库（`git init` 后 `reset` 到 `origin/main` 再提交本地修复），升级走上面的自动任务或手动 `git pull --rebase --autostash origin main`（需 v2rayN 代理，或去掉 `-c http.proxy=...` 用网络代理）。
- 上游面向 **macOS / Linux** 设计（launchd 开机自启、macOS 桌面壳、mlx-whisper 等仅 macOS 可用）；Windows 上可跑 Web 版，Chrome 检测已做 Windows 适配。
- 服务已配开机自启；当前运行中实例是冷启动验证后常驻的 `python.exe`（PID 见 8792 端口），若手动关掉，重新登录 Windows 或双击 `start-park-studio.bat` 即可。

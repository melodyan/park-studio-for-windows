# Park Studio 工作台 · Windows 适配清单

> 适用项目：`E:\工作台\park-studio`（基于上游 `zinan92/park-studio` v0.6.1）
> 创建日期：2026-12-22 ｜ 最近更新：2026-12-22
> 维护规则：**每完成一项源码修改并自检通过后，立即将对应条目由 `[ ]` 改为 `[x]`，并在文末「修改记录」补充改动文件与验证结果。**
> 生效提示：所有 `.py` 改动需重启后端服务生效——可直接双击 [restart-park-studio.bat](file:///e:/工作台/restart-park-studio.bat) 一键重启（静默后台运行），前端刷新页面即可加载最新 JS。

---

## 进度总览

| 分组 | 项数 | 已完成 | 待修改 |
|---|---:|---:|---:|
| 已完成基线（搭建时已落地） | 4 | 4 | 0 |
| P0 · 必改项（会报错/失效/损坏功能） | 5 | 5 | 0 |
| P1 · 体验增强与全面 Windows 化 | 12 | 12 | 0 |
| P2 · 无需修改（macOS 专属，不影响 Windows） | 2 | — | — |

---

## 基线 · 已完成的 Windows 适配

- [x] **B-01｜Chrome 检测跨平台复用**
  - 文件：`park-studio/src/park_studio/deps.py`（`_detect_chrome` 复用 `cdp.find_chrome_binary`）
  - 说明：解决 Windows 下体检页误报未安装 Chrome。
- [x] **B-02｜ASS 字幕路径转义兼容 Windows 与 FFmpeg 9**
  - 文件：`park-studio/src/park_studio/videocut.py`（`_esc_path`）
  - 说明：反斜杠统一转 `/`、冒号转 `\:` 并单引号包裹。
- [x] **B-03｜FFmpeg 9 滤镜图参数兼容**
  - 文件：`park-studio/src/park_studio/cutter.py`（`_filter_graph_args`）
  - 说明：自动探测是否支持 `-filter_complex_script`，否则改用 `-/filter_complex`。
- [x] **B-04｜Windows 启动脚本与开机自启**
  - 文件：`start-park-studio.bat`、`start-park-studio-server.bat`、系统 Startup 快捷脚本
  - 说明：预设 `PYTHONUTF8=1`、`PYTHONIOENCODING=utf-8`、`CUDA_VISIBLE_DEVICES=-1`，避免 GBK 乱码与缺失 cuBLAS 崩溃。

---

## P0 · 必改项（Windows 运行会直接报错、功能损坏或静默失效）

- [x] **W-01｜修复 `PATH` 拼接硬编码 `:` 导致的环境变量破坏**
  - 涉及文件：`ai.py`、`deps.py`、`cutter.py`、`platform_cli.py`
  - 已改：统一用 `os.pathsep`；Windows 下仅在必要时追加当前 Python 目录并注入 `PYTHONUTF8=1`；`_which()` / `_find_cli_binary()` 在 Windows 下走 `shutil.which`。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-02｜修复封面工坊 `covers.py` 在 Windows 下无字与路径转义失败**
  - 涉及文件：`covers.py`
  - 已改：新增 Windows 字体候选（优先 `msyhbd.ttc` / `msyh.ttc` / `simhei.ttf`）与统一 `_esc_filter_path()`（`\` → `/` 并转义 `:` 与 `'`）。
  - 状态：已完成（2026-12-22 实测 FFmpeg 9 生成 3 比例中文封面 + 英文图文卡 `usedDrawtext=True` 通过）

- [x] **W-03｜补齐 `/api/system/open-folder` 的 Windows 分支**
  - 涉及文件：`app.py`
  - 已改：补充 `elif _plat.system() == "Windows": os.startfile(str(target))`。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-04｜修复 MCP 配置生成（Codex TOML 反斜杠转义）与 stdio UTF-8 编码**
  - 涉及文件：`mcp_server.py`
  - 已改：TOML 路径用 `json.dumps` 正确转义、`re.sub` 改用 `lambda`、`entry["env"]` 注入 `PYTHONUTF8=1`、`run_stdio_server()` 强制 UTF-8。
  - 状态：已完成（2026-12-22 通过 `tomllib.loads` 实测解析验证）

- [x] **W-05｜统一子进程 UTF-8 编码，并规避 Windows `.cmd` 传长 Prompt 截断**
  - 涉及文件：`ai.py`、`covers.py`、`cutter.py`、`deps.py`、`benchmarks.py`、`dailies.py`、`platform_cli.py`
  - 已改：全部子进程 `text=True` 调用补充 `encoding="utf-8", errors="replace"`；`covers.py` 的 `codex exec` 改走 `stdin`。
  - 状态：已完成（2026-12-22 验证通过）

---

## P1 · 体验增强与全面 Windows 化

- [x] **W-06｜专用 Chrome CDP 的 Windows 路径与进程分离**
  - 涉及文件：`cdp.py`
  - 已改：`find_chrome_binary()` 补充 `PROGRAMFILES(X86)`、`msedge.exe` 与 `shutil.which("chrome")`；`ensure_chrome()` 在 Windows 下改用 `creationflags=CREATE_NEW_PROCESS_GROUP | DETACHED_PROCESS`。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-07｜开机自启与依赖体检的 Windows 适配**
  - 涉及文件：`daemon.py`、`deps.py`、`static/js/pages-more.js`
  - 已改：`daemon.py` 支持检测/生成 Windows Startup `.bat`；`deps.py` 替换为 `winget` / 手动指引；前端按钮按 OS 动态显示文案。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-08｜封面工坊无 `swift` 时的无效抽帧优化**
  - 涉及文件：`covers.py`
  - 已改：`pick_best_portrait_frame()` 在无 `swift` 时直接抽单帧，避免白抽 24 帧打分 `-1`。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-09｜默认配置按平台区分路径与转写引擎**
  - 涉及文件：`config.py`、`cutter.py`
  - 已改：Windows 默认 `transcribeEngine=faster-whisper`、`projectRoot=~/Videos/ParkStudio`（不影响已有 `config.yaml`）。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-10｜Windows 桌面系统 Toast 通知**
  - 涉及文件：`proactive.py`
  - 已改：在 `send_notifications()` 新增 Windows 分支，通过静默 PowerShell（`CREATE_NO_WINDOW` + `-EncodedCommand`）调用 WinRT `ToastNotificationManager` 弹出右下角系统通知，受同一静默时段护栏约束。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-11｜Web 版原生文件 / 文件夹选择器**
  - 涉及文件：`app.py`、`static/js/core.js`、`pages-home.js`、`pages-flow.js`、`pages-more.js`、`pages-ops.js`
  - 已改：后端新增 `POST /api/system/pick-path`（Windows 调置顶 WinForms 文件/目录选择框，macOS 兜底 `osascript`）；前端 `PS.pickNativePath()` 接通该接口，全部 6 处「选文件… / 选文件夹…」按钮在 Windows 浏览器中均可见可用。
  - 状态：已完成（2026-12-22 路由注册 + 5 个 JS 文件 `node --check` 验证通过）

- [x] **W-12｜专用 Chrome 窗口在 Windows 上自动置顶**
  - 涉及文件：`cdp.py`
  - 已改：新增 `_bring_to_front_windows(port)`，通过 `netstat -ano` 定位监听该调试端口的 Chrome PID，并用标准库 `ctypes` 调用 Win32 `EnumWindows` / `ShowWindow(SW_RESTORE)` / `SetForegroundWindow` 置顶窗口。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-13｜Windows 命令行 32KB 上限保护（长逐字稿防 `WinError 206`）**
  - 涉及文件：`ai.py`
  - 已改：抽取统一 `_exec_cli()` 封装，捕获 `WinError 206` / `E2BIG` 并给出切换 Codex（stdin）/ API 的明确中文提示；Windows 下超 26KB prompt 在存在 `GEMINI_API_KEY` / `GOOGLE_API_KEY` 时自动路由到 Gemini API。
  - 状态：已完成（2026-12-22 模拟 `WinError 206` 单元测试通过）

- [x] **W-14｜统一残留的 `~/Movies/ParkStudio` 硬编码兜底路径**
  - 涉及文件：`projects.py`、`proactive.py`、`workflow.py`
  - 已改：全部改为引用 `config.DEFAULT_CONFIG["projectRoot"]` 与 `config.DEFAULT_CONFIG["watchDir"]`。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-15｜封面中文智能分词兜底（避免把完整词拆成两行）**
  - 涉及文件：`covers.py`
  - 已改：`_word_breaks()` 增加「`swift` → 可选 `jieba` → 内置零依赖中文常见词保护表」三级回退，避免常见词被从中间劈开。
  - 状态：已完成（2026-12-22 实测断行 `['开源工作台短视频', '自动剪辑实战']` 通过）

- [x] **W-16｜前端界面与 CLI 文案全面去 macOS 残留**
  - 涉及文件：`app.py`、`server.py`、`core.js`、`pages-home.js`、`pages-flow.js`、`pages-more.js`、`pages-ops.js`
  - 已改：
    1. `/api/app/check-update` 返回 `os` 且 Windows 不下发 `.dmg` 下载链接，更新弹窗改为提示查看 Release / 源码拉取更新。
    2. 搜索快捷键提示在 Windows 显示 `Ctrl+K`（macOS 保持 `⌘K`）。
    3. 剪辑页动态显示当前转写引擎（不再写死 `mlx-whisper`），路径占位符按系统显示 Windows 示例。
    4. Cookie 迁移说明与 CLI 提示去除「跨 Mac / AirDrop / 仅 Keychain」局限表述，补充 Windows DPAPI 说明。
  - 状态：已完成（2026-12-22 验证通过）

- [x] **W-17｜无黑框静默后台运行 + 一键停止/重启脚本**
  - 涉及文件：`server.py`、`daemon.py`、`start-park-studio.bat`、`start-park-studio-server.bat`、`stop-park-studio.bat`、`restart-park-studio.bat`
  - 已改：
    1. `server.py` 新增 `_ensure_stdio_for_pythonw()`，在 `pythonw.exe` 无控制台启动时将 `stdout`/`stderr` 重定向到 `~/.park-studio/logs/server.log`，防止 uvicorn/logging 报错。
    2. `start-park-studio-server.bat` 与 `daemon.py` 优先使用 `pythonw.exe` 静默后台启动（任务栏不再常驻黑框）。
    3. 工作台根目录新增 [stop-park-studio.bat](file:///e:/工作台/stop-park-studio.bat) 与 [restart-park-studio.bat](file:///e:/工作台/restart-park-studio.bat)，一键精准停启 8792 服务并做健康检查。
  - 状态：已完成（2026-12-22 验证通过）

---

## P2 · 无需修改（纯 macOS 专属，不影响 Windows 运行）

| 模块 / 文件 | 说明 |
|---|---|
| `park-studio/desktop/macos/ParkStudioApp.swift`、`scripts/*.sh` | macOS 桌面壳与打包脚本，Windows 跑 Web 版 + `.bat` 即可 |
| `park-studio/src/park_studio/editroom.py` | Editroom 为 macOS 专属可选精剪软件，`auto` 模式下检测不到会自动回退内置 `ffmpeg` |

---

## 修改记录

| 日期 | 编号 | 修改文件 | 验证结果 |
|---|---|---|---|
| 2026-12-22 | B-01 ~ B-04 | 见基线清单 | 已完成并运行中 |
| 2026-12-22 | W-01 | `ai.py`、`deps.py`、`cutter.py`、`platform_cli.py` | `py_compile` + `PATH`/`PYTHONUTF8` 断言通过 |
| 2026-12-22 | W-02 | `covers.py` | 实测 `msyhbd.ttc` + FFmpeg 9 生成 3 比例中文封面及英文图文卡通过（`usedDrawtext=True`） |
| 2026-12-22 | W-03 | `app.py` | `py_compile` + FastAPI 装载通过 |
| 2026-12-22 | W-04 | `mcp_server.py` | `tomllib.loads` 实测解析 Windows 路径 TOML 与 `PYTHONUTF8=1` 通过 |
| 2026-12-22 | W-05 | `ai.py`、`covers.py`、`cutter.py`、`deps.py`、`benchmarks.py`、`dailies.py`、`platform_cli.py` | `py_compile` 全部通过，`codex exec` 已改走 `stdin` |
| 2026-12-22 | W-06 | `cdp.py` | `find_chrome_binary()` 实测命中本机 Chrome，Windows 启动参数已改用 `creationflags` |
| 2026-12-22 | W-07 | `daemon.py`、`deps.py`、`static/js/pages-more.js` | `daemon_status()` 识别本机 Startup `.bat`、`deps` 提示无 `brew`、`node --check` 通过 |
| 2026-12-22 | W-08 | `covers.py` | 无 `swift` 时直接抽单帧，避免 24 帧无效抽帧 |
| 2026-12-22 | W-09 | `config.py`、`cutter.py` | 默认 `transcribeEngine=faster-whisper`、`projectRoot=~/Videos/ParkStudio` 断言通过 |
| 2026-12-22 | W-10 | `proactive.py` | Windows WinRT Toast 静默调用接入完成，静默时段护栏断言通过 |
| 2026-12-22 | W-11 | `app.py`、`core.js`、`pages-home.js`、`pages-flow.js`、`pages-more.js`、`pages-ops.js` | `/api/system/pick-path` 注册通过，5 个 JS 文件 `node --check` 全部通过 |
| 2026-12-22 | W-12 | `cdp.py` | `_bring_to_front_windows()` 实测安全执行通过 |
| 2026-12-22 | W-13 | `ai.py` | 模拟 `WinError 206` 断言触发清晰中文 `AIError` 通过 |
| 2026-12-22 | W-14 | `projects.py`、`proactive.py`、`workflow.py` | `projects.project_root` 空值默认落至 `~/Videos/ParkStudio` 通过 |
| 2026-12-22 | W-15 | `covers.py` | 实测 `split_title_smart` 词边界保护生效（不劈断词） |
| 2026-12-22 | W-16 | `app.py`、`server.py`、`core.js`、`pages-home.js`、`pages-flow.js`、`pages-more.js`、`pages-ops.js` | 全量 28 个 `.py` `py_compile` + 5 个 `.js` `node --check` 通过 |
| 2026-12-22 | W-17 | `server.py`、`daemon.py`、`start-park-studio*.bat`、`stop-park-studio.bat`、`restart-park-studio.bat` | 脚本落盘与 `pythonw.exe` 日志重定向验证通过 |

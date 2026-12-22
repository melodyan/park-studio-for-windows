# 2026-12-22 迭代记录（新增需求 / 修改需求 / BUG 修复）

> 适用仓库：`https://github.com/melodyan/park-studio-for-windows`
> 适用分支：`main`
> 涵盖范围：2026-12-22 全天针对 Park Studio 工作台的 Windows 适配、功能增强与 BUG 修复

---

## 一、新增需求（新功能）

### 1. 运营「评论雷达」新增专用 Chrome CDP 自动扫描抖音评论
- **背景**：抖音官方 CLI（`douyin-open-cli` v1.0.11）服务端已下线评论读写接口，导致「扫描抖音评论」按钮被隐藏，工作台无法获取新评论。
- **实现**：
  - 后端 [operations.py](file:///e:/工作台/park-studio/src/park_studio/operations.py) 新增 `sync_douyin_comments_cdp()` 与 `_upsert_synced_comments()`：复用已登录的专用 Chrome，在后台打开抖音创作者中心评论页（`creator.douyin.com/creator-micro/interactive/comment`），通过页面原生签名的 XHR 接口（`/web/api/third_party/aweme/api/comment/read/aweme/v1/web/comment/list/select/`）分页拉取近期作品的真实评论；若库中暂无作品会自动拉取 `work_list` 并入库。
  - 接口 [app.py](file:///e:/工作台/park-studio/src/park_studio/app.py#L1125-L1134) `POST /api/ops/comments/sync` 改为异步支持 `transport: "cdp"`。
  - 前端 [pages-more.js](file:///e:/工作台/park-studio/src/park_studio/static/js/pages-more.js#L1415-L1430) 恢复右上角「**扫描抖音评论**」主按钮，并保留「打开抖音评论管理 ↗」快捷按钮。
- **实测结果**：成功扫描 8 条抖音作品，同步 54 条真实评论，自动识别 11 位高意向潜客，零报错。

### 2. 复盘页「反推选题」升级为「先看并勾选真实评论 → 反推 10 选题」交互流程
- **实现**：
  - 后端 [app.py](file:///e:/工作台/park-studio/src/park_studio/app.py#L2272-L2318) 新增 `GET /api/review/work-comments`，按 `work_id`（优先）或标题匹配返回 `comment_leads` 中已同步的真实评论（含作者、意图标签、点赞数、正文）。
  - 前端 [pages-ops.js](file:///e:/工作台/park-studio/src/park_studio/static/js/pages-ops.js#L1368-L1500) 将「反推选题」弹窗升级为两步交互：
    1. 展示该作品的全部真实评论列表（支持「全选 / 全不选」自由勾选），并附带「补充/粘贴其他评论」输入框（支持手动贴小红书/B站/视频号评论）；
    2. 点「基于选中评论反推 10 个选题」后在同一弹窗展示 10 个选题卡片，支持单条/全部一键加入选题池，以及「← 返回重选评论」重新生成。

### 3. 运营「评论雷达」新增「从当前评论反推 10 选题」入口
- **实现**：在 [pages-more.js](file:///e:/工作台/park-studio/src/park_studio/static/js/pages-more.js#L1565-L1765) 的评论商机雷达筛选栏右侧新增「**从当前评论反推 10 选题**」按钮，支持基于当前筛选条件（高意向 / 痛点 / 某个痛点聚类）一键把真实评论发给 AI 反推 10 个选题并直接写入选题池。

### 4. Windows 原生体验与运维工具集（首次提交已同步）
- Web 版原生文件/文件夹选择器（`POST /api/system/pick-path`，全站 6 处选文件/选目录按钮在 Windows 浏览器可用）。
- Windows 桌面系统 Toast 通知（静默 PowerShell WinRT，遵循静默时段护栏）。
- 新增 [stop-park-studio.bat](file:///e:/工作台/stop-park-studio.bat)、[restart-park-studio.bat](file:///e:/工作台/restart-park-studio.bat)，并升级 [start-park-studio-server.bat](file:///e:/工作台/start-park-studio-server.bat) 支持 `pythonw.exe` 无黑框静默运行。
- 产出 [WINDOWS-ADAPTATION.md](file:///e:/工作台/WINDOWS-ADAPTATION.md)（17 项适配清单）与 [FEATURES-CHECKLIST.md](file:///e:/工作台/FEATURES-CHECKLIST.md)（50 项全量功能验收表）。

---

## 二、修改需求（功能优化与改造）

### 1. 「反推选题」全面接入评论区与原片上下文，且数量从 3 个扩展为 10 个
- **修改文件**：[app.py](file:///e:/工作台/park-studio/src/park_studio/app.py#L2320-L2400)、[pages-ops.js](file:///e:/工作台/park-studio/src/park_studio/static/js/pages-ops.js)
- **改动详情**：
  - `ReviewNextTopicsReq` 新增 `work_id`、`count`（默认 `10`，范围 `1–15`）、`selected_comments`、`extra_comments` 字段。
  - `POST /api/review/next-topics` 自动或按勾选接入评论区真实留言，并同步检索 `publish_episodes` / `cut_projects` 里该视频已讲过的逐字稿/文案摘要，避免 AI 重复出旧题。
  - 每条返回选题新增 `comment_ref`（💬 评论区来源），加入选题池时一并写入正文。

### 2. Park Studio 全量 Windows 适配（17 项 `W-01 ~ W-17`，首次提交已同步）
- 修复 `PATH` 硬编码 `:` 拼接、封面工坊 Windows 字体与路径转义、`/api/system/open-folder` 打开资源管理器、MCP Codex TOML 反斜杠转义与 stdio UTF-8、全量 `subprocess` UTF-8 编码、`codex exec` 改走 `stdin`、专用 Chrome 路径/进程分离/Win32 自动置顶、Windows 启动项自启、无 `swift` 抽帧与中文词边界优化、平台默认配置、32KB 命令行上限保护与前端去 macOS 残留。

### 3. 本地环境数据清理与仓库隔离
- 清空 `C:\Users\Administrator\.park-studio\studio.db` 业务数据并保留 `config.yaml`、`chrome-profile` 与防重灌标记 `kv.seed_v1_done=1`。
- 配置 [.gitignore](file:///e:/工作台/.gitignore) 严格排除所有数据库文件（`*.db*` / `*.sqlite*`）、`.venv/`、`projects/`、个人配置/Cookie 与媒体文件。

---

## 三、修复的 BUG

### 1. 修复剪辑页「AI 纠错字幕」后再点「独立剪辑 Agent 挑 Hook」仍使用旧字幕且覆盖回退的问题
- **现象**：先点「AI 纠错字幕」修正错别字后，再点「独立剪辑 Agent 挑 Hook」，Agent 拿到的还是未纠错的旧逐字稿，且规划完成后会把界面里的字幕重新覆盖回旧版本。
- **根因**：[app.py](file:///e:/工作台/park-studio/src/park_studio/app.py#L1931-L1970) 中 `api_cut_proofread` 校对完后只更新了 `plan.json` 与 `cut_projects.lines_json`，**漏掉了更新 SQLite `kv` 表中的 `cut_plan:{cut_id}`**；而 `api_cut_ai_plan` 与 `api_cut_render` 均通过 `_load_cut_plan(cut_id)` 读取 `kv` 表。
- **修复**：
  - `api_cut_proofread` 同步将更新后的 `plan_data` 写回 `kv` 表的 `cut_plan:{cut_id}`；
  - `api_cut_ai_plan` 执行前先同步最新的 `dropIdx`（尊重用户手动删句），规划完成后将带 `shot` 标记与 `hooks` 的 `plan_data` 同步写回 `cut_plan:{cut_id}` 与 `plan.json`。

### 2. 修复「反推选题」完全未读评论区导致选题与评论区脱节的问题
- **根因**：原 `api_review_next_topics` 提示词仅传入标题、平台、播放量与倍数，未查询 `comment_leads` 表。
- **修复**：已接入 `comment_leads` 查询与前端评论勾选透传，实测产出选题精准对应评论区追问与痛点。

### 3. 修复 Windows 批处理脚本与 `pythonw.exe` 无控制台运行的兼容问题
- 非交互式环境下 `timeout /t 1` 报输入重定向错误 → 改为 `ping -n 2 127.0.0.1 >nul`；
- `start "" /b` 导致后台服务进程挂靠父控制台被连带退出 → 改为独立 `start "" "%PY%"`；
- `pythonw.exe` 启动时 `sys.stdout`/`sys.stderr` 为 `None` → 在 `server.py` 入口自动重定向至 `~/.park-studio/logs/server.log`。

### 4. 修复 `app.py` 新增 `PickPathReq` 未导入 `Field` 的 `NameError`
- 改用 `exts: list[str] | None = None`，验证通过。

---

## 四、本次提交涉及的代码与文档文件

| 文件 | 变更说明 |
|---|---|
| `CHANGELOG-2026-12-22.md` | 新增今日全量新增需求、修改需求与 BUG 修复文档 |
| `park-studio/src/park_studio/app.py` | 修复剪辑纠错→挑 Hook 同步 BUG；新增 `GET /api/review/work-comments`；升级 `POST /api/review/next-topics` 接入评论区/原片摘要并支持 10 选题；`/api/ops/comments/sync` 支持 `cdp` 异步扫描 |
| `park-studio/src/park_studio/operations.py` | 新增 `sync_douyin_comments_cdp()` 与 `_upsert_synced_comments()`，通过专用 Chrome CDP 自动抓取抖音创作者中心评论 |
| `park-studio/src/park_studio/static/js/pages-more.js` | 恢复「扫描抖音评论」主按钮；评论商机雷达新增「从当前评论反推 10 选题」入口 |
| `park-studio/src/park_studio/static/js/pages-ops.js` | 复盘页「反推选题」升级为先展示并勾选评论（含手动补充评论）→ 生成 10 个选题的两步交互弹窗 |

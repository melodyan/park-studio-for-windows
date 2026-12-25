# Melody Studio Windows 工作台 · 迭代更新记录（2026-12-26）

> 对应仓库：`https://github.com/melodyan/park-studio-for-windows`（`main` 分支）

---

## 一、新增功能

### 1. 发布包装页（`#pub-pack`）Agent 全权持久化会话工作流（标题 / 封面 / 分平台文案 / 三合一）
- **配置与默认提示词模板（`config.py` / `ai.py`）**：
  - 新增 4 套默认模板：`DEFAULT_PACK_TITLES_PROMPT`、`DEFAULT_PACK_COVERS_PROMPT`、`DEFAULT_PACK_COPY_PROMPT`、`DEFAULT_PACK_ALL_PROMPT`，均显式写明「**不要调用任何skill**」，交由 Agent 自主发挥。
  - 新增 `packAgentBackend`（默认 `inherit_cut`）、`packAgentModel`、`packAgentCmd`、`packAgentDispatchMode`（默认 `inherit_cut`）、`packAgentOrcaAgent`（默认 `inherit_cut`）、`packAgentOrcaWorktree`、`packTitlesPromptTemplate`、`packCoversPromptTemplate`、`packCopyPromptTemplate`、`packAllPromptTemplate`、`packPromptPresets`。
  - 新增 `ai.resolve_pack_agent_config(cfg)`，默认继承「独立剪辑 Agent」（`cutAgent*`），支持在 `#settings` 单独覆盖；`_prepare_prompt_for_cli()` 新增可选 `task_hint`（保持原剪辑默认提示不变），统一支持 Orca 与持久化 CLI 长提示词落盘引用。
- **后端引擎与接口（`publisher.py` / `app.py` / `core.js`）**：
  - 实现 `prepare_agent_pack_workspace()`、`find_agent_pack_outputs()`、`update_agent_pack_state()`、`complete_agent_pack()`，支持 `titles` / `covers` / `copy` / `all` 四种任务类型。
  - 自动写入 `analysis/口播原文与背景.md` 与 `brief`/`prompt` 文件，附带落盘路径与回调约定尾注。
  - 封面入库支持精确文件名、关键词与纯 Python PNG/JPEG/WEBP 宽高比自动分类（`_probe_image_dims` / `_classify_cover_images`），复制时保留真实扩展名，并在 `pack_episode()` 内清理 `_PREFLIGHT_CACHE` 避免预检缓存过期。
  - 新增 5 条路由：`GET /api/publish/{episode_id}/agent-brief`、`POST /api/publish/{episode_id}/agent-prepare`、`POST /api/publish/{episode_id}/agent-dispatch`（含 `revision_note` 同会话追发）、`GET /api/publish/{episode_id}/agent-poll`、`POST /api/publish/{episode_id}/agent-complete`。
  - `api_media_stream` 白名单补充 `cover_169_path` / `en_card_path`；前端 `core.js` SSE 新增监听 `agent_publish_done`。
- **MCP 工具扩展（`mcp_server.py`）**：
  - 新增并注册 `studio_get_publish_brief` 与 `studio_complete_agent_publish`（标准 MCP Tools 增至 19 个）。

### 2. 封面全屏 Lightbox 放大查看（`pages-ops.js`）
- 新增 `openCoverLightbox()` 全屏看图器，支持 `3:4 竖封面`、`4:3 横封面`、`16:9 封面` 及 `EN 图文卡` 点击图片或右上角 **`🔍 放大`** 查看原图。
- 支持 `适应窗口 ↔ 100% / 150% / 200%` 切换、鼠标滚轮缩放、`＋/－/重置`、点击图片切换原尺寸、左右切换多张封面、新标签打开原图、打开本地目录及快捷键（`Esc` / `←` / `→` / `+` / `-` / `0`）。

### 3. 生成文案与标题直接编辑（`pages-ops.js`）
- **③ 分平台文案（卡片内联编辑）**：卡片改为可完整阅读多行正文，提供突出显示的 **`✏️ 编辑`** 按钮（点击按钮或标题/正文均可展开宽幅内联编辑框），支持标题/正文实时字数统计、话题标签、设为平台默认固定话题，保存后同步更新 SQLite、`publish.json` 与 `final/上传/文案.txt`。
- **① 选标题（支持微调后采用）**：标题栏新增 **`✏️ 编辑主标题`**，每张备选标题卡片新增 **`✏️ 改后采用`**，可先修改主标题与配套封面大字再采用同步。

---

## 二、交互优化与界面精简

### 1. 提示词默认隐藏 + 一键直达入口（`pages-ops.js` / `pages-flow.js` / `pages-more.js`）
- 发布打包页（`#pub-pack`）、剪辑台（`#cut`）与系统设置页（`#settings`）的大段提示词全部改为默认折叠/隐藏，仅保留精简状态提示与展开开关，不影响直接派发、复制、切预设与保存。
- 发布打包页顶部新增 **`📝 包装提示词模板 ⚙`**，三合一及 ①/②/③ 三个模块右侧均新增 **`📝 提示词`** 一键展开/收起按钮。
- `#settings` 新增「发布包装 Agent（标题 · 封面 · 分平台文案）」配置卡片与 4-Tab 模板编辑器（`#saveAiCfg` 同步保存），修复 `<details>` 误挂 flex 类的问题并为折叠条增加清晰按钮外观；支持 `#settings/pack-prompt` 与 `#settings/cut-prompt` 深链自动展开并平滑滚动定位。

### 2. 移除所有前端复现文档展示（`pages-ops.js` / `pages-flow.js` / `pages-more.js`）
- 移除发布打包页审核台内的复现文档渲染卡片与相关按钮（`复制文档` / `存为复现提示词模板`），状态标签统一精简为 `✓ 已完成`，按钮统一为 `📝 提示词`。
- 移除剪辑台 `Agent 详细剪辑手法文档` 展示卡片与相关按钮；设置页与审核台说明文案精简为「默认不调用 Skill · 自主发挥」（后端落盘与接口保持兼容）。

### 3. 静态资源缓存版本号升级（`index.html`）
- 同步升级为 `core.js?v=35`、`pages-flow.js?v=42`、`pages-ops.js?v=35`、`pages-more.js?v=34`。

---

## 三、自动化测试与核验
- `park-studio/tests/test_agent_publish_pack.py`：配置继承与覆盖、4 类 `prepare`/`brief`、Mocked Orca 派发与 `revision_note` 追发、Mocked 持久化 CLI 后台任务自动入库、3 比例 PNG 尺寸自动分类、`文案.txt` 导出、三合一入库、MCP 工具分发 → `ALL PUBLISH PACK AGENT TESTS PASSED`
- 既有回归套件：`test_agent_full_cut.py`（3/3）、`test_douyin_saved_hidden.py`、`test_douyin_saved_workbench.py`、`test_review_muted_exclusion.py` → 全部通过
- 静态与界面核验：`py_compile`、`node --check`、本地服务 `restart-park-studio.bat` 重启 + `/api/bootstrap` 冒烟检查、无头浏览器 DOM 检查（零残留文档展示、零 JS 报错）与 `#pub-pack` 截图核验 → 全部通过

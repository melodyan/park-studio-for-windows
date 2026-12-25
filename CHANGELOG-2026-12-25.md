# Park Studio Windows 工作台 · 迭代更新记录（2026-12-25）

> 对应仓库：`https://github.com/melodyan/park-studio-for-windows`（`main` 分支）

---

## 一、新增功能

### 1. Agent 全权剪辑工作流与 Orca / CLI 持久化会话（`#cut`、`#settings`）
> 已从分支 `melodyan/feat-agent-video-editing` 无冲突合入 `main`（Commit `86f1b32` / Merge `59d6789`）

- **配置与提示词模板（`config.py` / `pages-more.js`）**：
  - 新增 `cutAgentPromptTemplate`（支持 `{{video_path}}` / `${此处填入视频文件的具体文件路径}` 占位符）、`cutAgentPromptPresets`（可复用剪辑风格模板列表）、`cutAgentDispatchMode`（`orca` / `cli`）、`cutAgentOrcaAgent`、`cutAgentOrcaWorktree`。
- **持久化会话调度（`ai.py` / `cutter.py`）**：
  - 支持 Orca 可见对话启动与追问修改意见（`launch_orca_agent_session` / `send_orca_agent_message`）；
  - 支持 `agy` / `codex` 等本机 Agent CLI 持久化会话与恢复（`run_agent_cut_persistent`）。
- **剪辑接口与全链路耦合（`app.py` / `pages-flow.js` / `core.js`）**：
  - 新增 `GET /api/cut/{cut_id}/agent-brief`、`POST /api/cut/{cut_id}/agent-prepare`、`POST /api/cut/{cut_id}/agent-dispatch`、`GET /api/cut/{cut_id}/agent-poll`、`POST /api/cut/{cut_id}/agent-complete`；
  - SSE 新增监听 `agent_cut_done`；
  - 自动验收成片 MP4（含 `faststart` 校验）与详细剪辑手法文档，并无缝回填发布工作台；即使跳过本机 Whisper 转写，下游标题/文案生成也会直接拿到上游定稿正文。
- **MCP 工具扩展（`mcp_server.py`）**：
  - 新增 `studio_get_cut_brief` 与 `studio_complete_agent_cut`（标准 MCP Tools 增至 17 个）。

### 2. 个人收藏（抖音喜欢/收藏）本地软删除与防复活同步（`#source/saved`）
- **数据库与老库自动迁移（`db.py` / `dailies.py`）**：
  - 为 `douyin_saved_items` 表新增 `hidden`、`hidden_at` 列（支持启动与访问时自动迁移老库）。
- **同步自动跳过 + 本地移除 / 恢复接口（`dailies.py` / `app.py`）**：
  - 新增 `POST /api/source/saved/douyin-hidden`；移除时仅打隐藏标记，不动抖音端红心；
  - 再次点「同步抖音喜欢 / 收藏」时，`_upsert_douyin_saved_rows` 自动跳过 `hidden != 0` 的条目（不覆盖、不复活、不计入新增），并在提示里展示跳过条数；
  - 左侧列表每行右侧与右侧详情页顶部均提供快捷「移除 / 恢复」按钮，有已移除条目时自动出现「🗑️ 已移除 N」筛选入口。

### 3. 个人收藏工作台升级：收件箱流转 + 搜索筛选排序 + 自定义标签 + 真分页（`#source/saved`）
- **数据库与状态保护（`db.py` / `dailies.py`）**：
  - `douyin_saved_items` 新增 `status`（`inbox` 待看 / `topic` 已入选题）、`topic_id`、`status_updated_at`、`tags_json` 列并支持老库幂等迁移；
  - 再次同步不会覆盖用户的隐藏状态、收件箱状态与自定义标签。
- **后端两阶段查询与真分页（`dailies.py` / `app.py`）**：
  - 彻底移除 `get_saved_daily` 原先写死的 `LIMIT 200` 截断，改为「轻量元信息投影 + SQLite 全文搜索命中 ID + 仅水合当前页切片」的两阶段查询；
  - 升级 `GET /api/source/saved` 支持 `status`、`source`、`q`（搜标题/作者/简介/转写原文/标签）、`author`、`tag`（含 `__untagged__` 未打标）、`period`（`7d` / `30d` / `YYYY-MM` / `YYYY-MM-DD`）、`sort`（`latest` / `synced` / `likes` / `comments` / `transcribed`）、`offset`、`limit`（默认每页 30 条真分页）；未传 `status` 时保持默认 `all` 以兼容既有调用；
  - 新增 `POST /api/source/saved/douyin-status` 与 `POST /api/source/saved/douyin-tags`。
- **前端三层工具栏与交互（`pages-flow.js` / `views.css`）**：
  - 状态流转条（`📥 待看 / ✅ 已入选题 / 📚 全部 / 🗑️ 已移除`）+ 搜索筛选排序条 + 自定义标签筛选条（含「未打标」计数）；
  - 详情页点「+ 加入选题」后自动归入「已入选题」并记录 `topic_id`，可随时「移回待看」；支持回车添加自定义标签（中英文逗号分隔）、一键删标与快捷打标；
  - 左侧列表支持每页 30 条上一页 / 下一页翻页，并展示状态与标签芯片。

---

## 二、需求修改与缺陷修复

### 1. 复盘页「置灰」视频全链路彻底退出统计与图表（`metrics.py` / `charts.js` / `pages-ops.js`）
- **根因**：此前置灰仅排除抖音 KPI 中位数与 `ageReviews` 排序，`retentionInsights`、留存体检柱状图、播放散点图、周报 `watchouts` / `platformHealth` / `insights` / `goals`、`diagTag` 以及跨平台部分置灰期次仍会混入置灰视频（例如抖音被隐藏的 `0` 播放 / `100.0%` 跳出异常视频）。
- **修复内容**：
  - 后端 `build_analytics` 所有统计、归因诊断、红黑榜、平台健康度、周报与目标计算均仅使用未置灰样本（全部置灰时不再回退到置灰样本池），同时在 `scatter` 末尾保留灰态行供明细表随时「恢复」；
  - 跨平台期次若仅部分平台置灰（如抖音置灰、视频号正常），自动按未置灰平台重算播放/互动/占比，并在明细表标注灰态与「已置灰」标签，不再把置灰抖音留存混入诊断；
  - 前端 `drawDouyinRetention` 与 `drawDouyinScatter` 及调用处同步过滤 `!w.muted`；
  - 修复抖音作品明细表切换排序时「反推选题」`data-next-idx` 索引错位问题；
  - 线上实测：抖音有效作品 `8` 条（已排除 `1` 条置灰），`5秒留存` 普通作品中位数从 `40.1%` 修正为 `40.3%`，误报的 `跳出预警（100.0%）` 已消除。

### 2. 静态资源缓存版本号刷新（`index.html`）
- 同步升级为 `views.css?v=28`、`charts.js?v=18`、`core.js?v=33`、`pages-flow.js?v=38`、`pages-ops.js?v=31`、`pages-more.js?v=29`。

---

## 三、自动化测试覆盖
- `park-studio/tests/test_agent_full_cut.py`：提示词模板渲染与设置往返、Orca 与持久化 CLI 启动/追问、端到端剪辑验收与发布台耦合 → `ALL TESTS PASSED`
- `park-studio/tests/test_douyin_saved_hidden.py`：老库迁移、参数校验、软删除、再次同步自动跳过且不覆盖原内容、恢复流程 → `ALL TESTS PASSED`
- `park-studio/tests/test_douyin_saved_workbench.py`：老库迁移、收件箱流转、标签归一化/筛选、同步不覆盖用户状态与标签、转写原文搜索、多维筛选排序与 235 条跨页分页 → `ALL TESTS PASSED`
- `park-studio/tests/test_review_muted_exclusion.py`：单条置灰、部分置灰跨平台期次、全部置灰不回退、恢复流程 → `ALL TESTS PASSED`

# Park Studio 工作台 · 全量功能清单（逐项验收表）

> 访问入口：<http://127.0.0.1:8792/#dashboard>
> 扫描范围：`E:\工作台\park-studio` 全部 28 个后端模块（135+ HTTP API、19 个 MCP 工具、5 个 CLI 子命令）+ 7 大前端工作台页面 + 工作台 Windows 脚本
> 使用方式：逐项实测体验后，将 `[ ]` 改为 `[x]`，并在「备注 / 待改」记下问题或优化想法。

---

## 一、中控台（Hub · `#dashboard` / `#pipeline`）

- [ ] **F-01｜总览大屏（`#dashboard`）**：唯一在制卡片（SOP 当前工位 + 快捷推进）、每周发布 KPI（如 `X/3`）与 30 天触达目标倒推、全平台粉丝与作品趋势图
- [ ] **F-02｜「上来就拍」全自动流水线（Autopilot）**：选一条本机原片，后台一键串行跑完「离线转写 → 标口误挑 Hook → `-16 LUFS` 渲染 → 6 动机标题 → 3 比例封面 → 12 平台文案适配」（`POST /api/autopilot/from-video`）
- [ ] **F-03｜首页主动收件箱（Inbox）**：展示新原片入库、24h/72h 爆款信号、KPI 节拍与停滞提醒，支持一键确认/忽略与直达处理页（`/api/inbox`）
- [ ] **F-04｜SSE 实时画布联动**：后端事件流实时推送，外部 Agent 操作时页面自动弹窗/刷新进度（`GET /api/events`）
- [ ] **F-05｜全站快捷搜索（`Ctrl+K`）**：跨工作台快速跳转任意页面、选题与功能
- [ ] **F-06｜流水线与回收站（`#pipeline`）**：查看所有在制/已发/已归档/回收站内容，支持归档（移入复盘）、丢进回收站、恢复与彻底清空（`/api/lifecycle/*`）

---

## 二、选题与写稿（Topic · `#source` / `#feed` / `#pool` / `#write` / `#audit` / `#scripts`）

- [ ] **F-07｜AI 日报 / 个人收藏（抖音喜欢与收藏）/ 开发日报（`#source`）**：按天读取 Obsidian 里的 AI 日报快讯与深读、本地 Git 开发日报；并在「个人收藏（`#source/saved`）」支持通过专用 Chrome CDP 一键同步当前登录抖音号的**「喜欢」与「收藏」视频列表**（`POST /api/source/saved/sync-douyin`），支持单条按需提取**本机 Whisper 完整口播转写原文 + 评论区精选 Top 20 热评**（`POST /api/source/saved/extract-douyin`），支持**本地软删除与恢复 + 同步自动跳过**（`POST /api/source/saved/douyin-hidden`）、**收件箱流转**（`待看 / 已入选题 / 全部 / 已移除`，点「+ 加入选题」自动归档，`POST /api/source/saved/douyin-status`）、**自定义主题标签**（增删/快捷打标/按标签与未打标筛选，`POST /api/source/saved/douyin-tags`）、**跨字段搜索（含转写原文）+ 作者/时间/排序筛选 + 突破 200 条上限的后端真分页**（每页 30 条），并一键打包文案/原文/热评加入选题池（`/api/source/*`）
- [ ] **F-08｜对标账号库与爆款榜（`#feed`）**：添加/解析/删除对标账号、批量同步近况、按「几倍平时播放」排序、导入本地对标库（`/api/benchmarks/*`）
- [ ] **F-09｜单条爆款链接 7 角度拆解**：粘贴任意 YouTube / B 站 / 抖音 / X 链接，通过 `yt-dlp` 拉字幕（无字幕自动下载音轨走本地 Whisper），AI 按 7 个角度拆解并可直接转选题（`POST /api/benchmarks/from-url`、`POST /api/benchmarks/teardown`）
- [ ] **F-10｜选题池管理（`#pool`）**：新建/编辑/阶段推进/归档选题（`/api/topics`）
- [ ] **F-11｜AI 辅助写稿与 Hook 生成（`#write`）**：基于选题与定位生成口播初稿（`/api/ai/draft`）、生成多条开头 Hook 备选（`/api/ai/hooks`）
- [ ] **F-12｜三路审稿与 Wendy 改写（`#audit`）**：AI 三路诊断口播稿问题（`/api/ai/audit`）、口语化改写润色（`/api/ai/wendy`）
- [ ] **F-13｜定稿与自动建标准工程目录（`#scripts`）**：标记定稿后自动在 `projectRoot` 下创建标准期次目录（`拍摄提纲.md` / `subtitles/` / `analysis/` / `final/上传/`）

---

## 三、剪辑与视觉素材（Cut · `#cut` / `#materials`）

- [ ] **F-14｜媒体与字幕导入 + 网页预览（`#cut`）**：支持原生文件选择框选取 `.mp4/.mov` 原片与 `.srt` 字幕，读取分辨率/帧率/时长并流式预览（`/api/cut/{id}/import-media`、`/api/media/stream`）
- [ ] **F-15｜本机免费离线语音转写 + 自动标口误**：调用本机 `faster-whisper` 生成词级时间戳逐字稿，自动标出长停顿、说错重来与语气词（`POST /api/cut/{id}/transcribe`）
- [ ] **F-16｜AI 字幕错别字校对**：烧字幕前自动修正同音错别字与专有名词拼写，不改原意（`POST /api/cut/{id}/proofread`）
- [ ] **F-17｜独立剪辑 Agent 排 Hook 与全权剪辑模式（`#cut`）**：按轻/中/重动效密度自动挑选高能 Hook、标废段并生成时间轴镜头表（`POST /api/cut/{id}/ai-plan`）；另支持 **Agent 全权剪辑模式**——内置可复用提示词模板（默认隐藏折叠、一键展开微调，并支持直跳 `#settings/cut-prompt`），支持 Orca 可见对话 / 本机 CLI 持久化会话派发与追问修改，完成后自动验收成片 MP4 并无缝回填发布台（界面保持清爽不展示复现文档，`GET/POST /api/cut/{id}/agent-*`）
- [ ] **F-18｜一键粗剪渲染成片**：基于勾选的删留句与 Hook，执行 FFmpeg 两遍 `-16 LUFS` 响度统一 + ASS 胶囊字幕烧录 + 可选 16:9 适配 + `faststart` 封装，自动落盘到 `final/上传/` 并载入发布台（`POST /api/cut/{id}/render`）
- [ ] **F-19｜高级动效导出与多语言字幕翻译**：导出标准 `worktable.json` 供外部剪辑 Agent 执行（`/api/cut/{id}/export-worktable`）；AI 翻译英文或中英双语 `.srt` 外挂字幕（`/api/cut/{id}/translate-srt`）
- [ ] **F-20｜视觉素材库（`#materials`）**：浏览内置及自定义视觉参考图片、动效模板与提示词（`/api/materials`）

---

## 四、多平台打包与发布（Publish · `#pub-pack` / `#pub-confirm` / `#pub-sent`）

- [ ] **F-21｜工程目录扫描与打包预检（`#pub-pack`）**：自动扫描 `projectRoot` 期次目录导入成片/封面/文案，校验 MP4 `faststart` 与文件完整度（`/api/projects`、`/api/publish/from-project`、`/api/publish/{id}/pack`）
- [ ] **F-22｜AI 6 动机备选标题 + Agent 全权起标题**：基于逐字稿/稿件生成 6 个不同点击动机（反差/冲突/数字/场景/悬念/结果）标题与推荐封面大字并一键采用（`/api/publish/{id}/titles`、`/pick-title`）；另支持 **Agent 全权起标题**（`agent-*`，带 `📝 提示词` 一键查看/默认隐藏）、**备选标题「改后采用」** 与 **「编辑主标题」**
- [ ] **F-23｜内置封面工坊（3 模式 × 3 比例 + Agent 全权做封面 + 全屏放大）**：
  - `local`：FFmpeg + Windows 微软雅黑 1 秒出竖版 9:16、横版 4:3、16:9 三张封面；
  - `studio`：Codex `image_gen` 棚拍级封面（支持自定义风格参考图）；
  - `agent`：支持独立 **Agent 全权做封面**（`agent-*`，带 `📝 提示词` 一键查看/默认隐藏）及纯 Python PNG/JPEG/WEBP 宽高比自动分类入库；
  - 所有封面与纯英文杂志图文卡均支持**点击放大全屏 Lightbox 预览**（适应窗口 / 100% / 150% / 200%、滚轮缩放、左右切图、快捷键 `Esc`/`←`/`→`、`POST /api/publish/{id}/generate-covers`）
- [ ] **F-24｜12 平台中英文案与话题适配 + 三合一全权包装 + 内联编辑**：国内平台中文、海外平台按策略转写英文/图文/短帖；支持 **Agent 全权写各平台文案** 及顶部 **「一键三合一交给 Agent」**（统筹标题+封面+文案，`agent-*`）；卡片支持完整多行阅读与**宽幅内联展开编辑**（实时字数统计、保存默认固定标签并同步 `publish.json` 与 `final/上传/文案.txt`，`/api/publish/{id}/localize`、`/platform-copy`）
- [ ] **F-25｜一键打开工程目录**：在打包页直接调用 Windows 资源管理器打开对应成片/上传文件夹（`POST /api/system/open-folder`）
- [ ] **F-26｜专用 Chrome 自动填表发布（`#pub-confirm`）**：单平台或批量并行填表（已针对抖音/小红书/微信视频号/微信公众号实测修复可见元素定位、短标题与标签防截断、0 字节视频拦截、微信视频号自动取消定位为「不显示位置」），支持断点续传（Checkpoint）、流式等封面、自动处理浏览器弹窗；**严格停在最终发布按钮前并截图留档**，由人工确认点击发出（`/api/publish/{id}/fill`、`/fill-batch`、`/checkpoints`、`/screenshot/{pid}`）
- [ ] **F-27｜官方平台 CLI 发布通道（可选）**：如已安装并授权 `douyin-open-cli`，优先走官方 CLI 通道并保留人工确认红线，否则平滑回退 Chrome CDP（`/api/publish/{id}/commit-cli`、`/api/cli-adapters`）
- [ ] **F-28｜自动取链与已发矩阵（`#pub-sent`）**：发布后自动从各平台抓取作品链接回填、支持手动标记状态/补链，查看全平台发布矩阵与日历（`/api/publish/{id}/sync`、`/mark`）

---

## 五、复盘与转化归因（Review · `#review` / `#conversion`）

- [ ] **F-29｜全平台粉丝与作品流量采集**：通过专用 Chrome CDP 自动采集已登录平台的最新粉丝数与作品播放/点赞/评论/收藏/分享数据（`POST /api/collect/followers`、`POST /api/collect/metrics`）
- [ ] **F-30｜同龄复盘、跨平台归组与作品置灰排除（`#review`）**：按 1/3/7 天发布同龄快照对比表现，支持单期跨平台诊断，支持把同一视频在多平台的作品手动合并/拆分/重置归组（`/api/metrics/overview`、`/api/review/episodes/*`）；支持作品/期次**「置灰」与恢复**（`POST /api/review/works/mute`），已置灰作品固定沉底展示且**彻底不参与留存归因、图表、跨平台诊断、周报与目标统计**
- [ ] **F-31｜AI 周报复盘与下期选题建议**：基于真实播放数据生成周度复盘洞察（`/api/review/weekly-ai`）和下期高概率选题建议（`/api/review/next-topics`）
- [ ] **F-32｜转化归因（`#conversion`）**：联动自有网站 UTM 漏斗，追踪内容带来的访问与转化归因

---

## 六、运营与私域承接（Ops · `#ops` / `#ops-avatar` / `#clients`）

- [ ] **F-33｜评论商机雷达与转化漏斗（`#ops`）**：同步已发视频评论、AI 自动识别高意向/提问/咨询评论、批量重分类与状态管理（`/api/ops/overview`、`/api/ops/comments/*`）
- [ ] **F-34｜评论回复与一键转化**：AI 生成/发送单条或批量回复、一键打开创作者评论后台、高意向评论一键转为 CRM 客户线索或新视频选题（`/to-client`、`/to-topic`）
- [ ] **F-35｜抖音 AI 分身控制台（`#ops-avatar`）**：查看并管理抖音官方分身状态、场景规则与人设配置（需配置 `douyin-open-cli`）
- [ ] **F-36｜咨询客户 CRM（`#clients`）**：客户线索列表、新增、阶段推进（新线索 → 沟通 → 成交）、金额/来源/下一步跟进记录与删除（`/api/clients`）

---

## 七、系统、定位与知识库（System · `#settings` / `#position` / `#kb` / `#site` / `#releases`）

- [ ] **F-37｜12 平台启停与登录体检（`#settings`）**：一键拉起专用 Chrome、打开全部登录页扫码、逐平台探活检测与按需启停海外平台（`/api/chrome/launch`、`/api/platforms/*`）
- [ ] **F-38｜Cookie 导出 / 导入（跨电脑迁移）**：通过 CDP 导出/注入已解密 Cookies JSON，解决换电脑重扫烦恼（`/api/chrome/cookies/export`、`/import`）
- [ ] **F-39｜全局 AI 引擎、独立剪辑 Agent 与发布包装 Agent 配置**：支持 `agy`（Antigravity）/ `gemini` / `claude` / `codex` / `gemini-api` / OpenAI 兼容 API / 自定义剪辑命令；剪辑 Agent 与新增的 **「发布包装 Agent（`packAgent*`）」**（默认继承剪辑 Agent，支持单独覆盖）均内置默认折叠的提示词模板编辑器（4-Tab 管理标题/封面/文案/三合一）、可复用预设列表及 Orca / CLI 派发模式，支持 `#settings/cut-prompt` 与 `#settings/pack-prompt` 深链直达展开，支持一键连通性测试与原生目录选择器（`/api/settings`、`/api/ai/test`、`/api/system/pick-path`）
- [ ] **F-40｜本地依赖体检与安装**：检测 FFmpeg、Whisper、`yt-dlp`、Node.js、Chrome 就绪状态与一键安装 Python 依赖（`/api/deps`、`/api/deps/install`）
- [ ] **F-41｜MCP 一键接入与飞书通知**：一键写入 Antigravity / Claude Code / Codex / Cursor 的 MCP 配置；配置飞书群机器人 Webhook 并测试推送（`/api/mcp/*`、`/api/feishu/test`）
- [ ] **F-42｜开机自启与守护进程日志**：检测/生成 Windows 启动目录脚本（开机静默自启），查看最近守护进程执行记录（`/api/daemon/install-launchd`）
- [ ] **F-43｜我的定位（`#position`）**：维护创作者定位卡、赛道原则与 Studio Positioning 人设文件查看/编辑/重载（`/api/positioning`、`/api/studio-positioning*`）
- [ ] **F-44｜Obsidian 知识库与语录库（`#kb`）**：只读挂载本地 Obsidian 仓库、勾选接入文件夹、关键词检索与阅读全文；管理「说过的话」金句语录库（`/api/kb/*`、`/api/vault/*`、`/api/said*`）
- [ ] **F-45｜个人网站接入（`#site`）**：绑定自有站后台 API 并测试连通性（`POST /api/site/test`）
- [ ] **F-46｜上新与版本检查（`#releases`）**：查看版本迭代日志与检查 GitHub 最新 Release（`GET /api/app/check-update`）

---

## 八、外部 Agent MCP 联动（JSON-RPC 2.0 over stdio）

- [ ] **F-47｜19 个标准 MCP Tools + 2 个 Resources**：接入 Antigravity / Claude Code / Codex / Cursor 后，支持对话驱动全流程：
  - 状态与模板：`studio_get_status`、`studio_list_workflows`、`park-studio://status`、`park-studio://workflows`
  - 生产流水线：`studio_start_item`、`studio_ingest_video`、`studio_apply_decisions`、`studio_produce_package`、`studio_get_cut_brief`、`studio_complete_agent_cut`、`studio_get_publish_brief`、`studio_complete_agent_publish`、`studio_sync_editroom_export`、`studio_archive_item`
  - 发布与采数：`studio_prepare_publish`、`studio_commit_cli_publish`、`studio_mark_published`、`studio_collect_metrics`
  - 主动巡检与 CLI：`studio_get_inbox`、`studio_scan_proactive`、`studio_cli_adapters_status`

---

## 九、CLI 命令行工具（`park-studio`）

- [ ] **F-48｜CLI 入口命令**：
  - `park-studio serve`（启动主服务）
  - `park-studio doctor` / `check`（环境全量自检）
  - `park-studio cookies export/import <file>`（导出/导入专用 Chrome Cookies）
  - `park-studio mcp serve / config / install <client>`（启动或安装 MCP）
  - `park-studio static`（纯静态前端预览）

---

## 十、后台主动引擎 & Windows 本地运维工具

- [ ] **F-49｜主动性后台引擎（Proactive）**：
  - 原片监听目录（`watchDir`，默认 `E:\工作台\projects\Inbox`）：文件拷完稳定后自动入库转写或温和排队；
  - 定时巡检 24h/72h 爆款信号与每周 KPI 节拍；
  - 硬静默时段护栏（如 `17:30–11:00` 只写收件箱，不弹 Windows Toast 也不推飞书）。
- [ ] **F-50｜Windows 启停与静默运行脚本**：
  - [start-park-studio.bat](file:///e:/工作台/start-park-studio.bat)（启动服务并打开浏览器）
  - [start-park-studio-server.bat](file:///e:/工作台/start-park-studio-server.bat)（`pythonw.exe` 无黑框后台启动，开机自启调用）
  - [stop-park-studio.bat](file:///e:/工作台/stop-park-studio.bat)（精准停止 8792 服务）
  - [restart-park-studio.bat](file:///e:/工作台/restart-park-studio.bat)（一键重启并健康检查）
  - 日志路径：`C:\Users\Administrator\.park-studio\logs\server.log`

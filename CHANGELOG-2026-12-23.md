# Park Studio Windows 工作台 · 迭代更新记录（2026-12-23）

> 对应仓库：`https://github.com/melodyan/park-studio-for-windows`（`main` 分支）

---

## 一、新增功能

### 1. 选题日报 → 个人收藏接入抖音「喜欢」与「收藏」列表（`#source/saved`）
- **需求背景**：在「找 · 日报与对标 → 个人收藏」中直接引入平时在抖音刷到并点赞/收藏的灵感视频，作为选题日报的第一批高质量私域信源。
- **实现方案**：
  - **数据存储（`db.py` / `dailies.py`）**：SQLite 新增 `douyin_saved_items` 表（自动迁移兼容旧库），保存视频标题、完整简介、作者、封面、点赞/评论/收藏/转发、时长、发布日期、视频流地址、转写原文与精选热评。
  - **无风控被动捕获同步（`dailies.py:sync_douyin_saved_cdp`）**：通过专用 Chrome CDP（`:9333`）注入 `Page.addScriptToEvaluateOnNewDocument`，被动捕获抖音网页版个人主页自身发出的 `/aweme/v1/web/aweme/favorite/`（喜欢）与 `/aweme/v1/web/aweme/listcollection/`（收藏）真实响应并自动翻页，彻底绕开手拼请求缺少 `uifid` / `a_bogus` 签名导致的 403 拦截。
  - **后端接口（`app.py`）**：
    - `POST /api/source/saved/sync-douyin`：一键同步当前登录抖音号的喜欢与收藏列表，并写入 `kv` 同步元信息。
    - `GET /api/source/saved?day=&source=`：合并本地 Obsidian 剪藏与抖音喜欢/收藏，支持按来源（`all` / `douyin_like` / `douyin_favorite` / `local`）与日期筛选。
  - **前端界面（`pages-flow.js` / `index.html`）**：在「个人收藏」页顶部增加来源筛选条、`同步抖音喜欢 / 收藏` 按钮与上次同步状态提示；右侧阅读器展示互动数据卡片、封面预览（`referrerpolicy="no-referrer"`）、`看原视频 ↗` 与 `+ 加入选题`。
- **实测结果**：成功同步当前登录账号（麦同学）15 条「抖音喜欢」视频，互动数据与封面正常展示。

### 2. 抖音喜欢/收藏视频一键提取「完整口播转写原文 + 评论区精选热评」
- **需求背景**：仅看视频简介不足以支撑深度选题与写稿，需要每条视频都能按需提取完整口播逐字稿和评论区高价值热评。
- **实现方案**：
  - **个人主页弹窗抓热评 + 本机离线转写（`dailies.py:extract_douyin_saved_detail`）**：
    - 通过个人主页弹窗 URL（`www.douyin.com/user/self?showTab=...&modal_id=<aweme_id>`）避免直接访问 `/video/<id>` 触发验证码中间页；
    - 发送快捷键 `x` 打开右侧评论抽屉，被动捕获 `comment/list` 响应并滚动加载，按点赞数/回复数/内容长度排序精选 Top 20 热评；
    - 同步获取最新视频流地址下载到临时文件，调用本机 `faster-whisper`（`cutter.transcribe_video`）零费用离线转写为自动分段的口播原文并持久化落库。
  - **后端接口（`app.py`）**：新增 `POST /api/source/saved/extract-douyin`，支持缓存复用与强制重新提取。
  - **前端联动（`pages-flow.js`）**：
    - 左侧列表显示 `已转写` / `热评 N` 徽章；
    - 右侧详情页新增 `🎙️ 提取转写原文 & 热评` 按钮、`📝 视频口播转写原文` 板块（含字数统计与一键复制）、`💬 评论区精选` 卡片；
    - 点击 `+ 加入选题` 时自动将 **原视频文案 + 口播转写原文 + 评论区精选** 打包写入选题池。
- **实测结果**：对《多个 ai，一份记忆》实测提取成功，输出 `899 字` 完整分段口播原文与 `10 条` 真实热评并永久落库。

---

## 二、关联修复回顾（已于前序 Commit `712366d` 推送）
- 修复抖音、小红书、微信视频号、微信公众号四平台自动发布填表异常（空视频拦截、Shadow DOM / 同源 iframe 可见元素定位、短标题与标签防截断）。
- 微信视频号自动上传新增 `_channels_clear_location`，自动点开「位置」下拉选择「不显示位置」，避免泄露当前 IP 定位。

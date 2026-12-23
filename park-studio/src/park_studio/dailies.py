"""搞钱日报（Pete 商业机会卡/流量卡 + 个人收藏/剪藏按天聚合）与开发日报（本地 Git 仓库真实变更日志）。

严格对齐 topic-studio 管理员版的信源结构与字段，100% 本地只读，零外部服务器依赖。
"""
from __future__ import annotations

import asyncio
import json
import re
import sqlite3
import subprocess
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

from . import cdp, config, cutter, db, vault

CN = timezone(timedelta(hours=8))
PETE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
PETE_IMAGE_MAX = 4_000_000

_LINE_HEAD = re.compile(r"^\*\*这条能带来什么[：:]")
_LINE_LINK = re.compile(r"^原?链接[：:]")
_LINE_RESULT = re.compile(r"^\*\*结果[：:]\s*\*\*\s*(.+)$")
_LINE_SEC = re.compile(r"^\*\*([^*\n]{1,30}?)[：:]\s*\*\*\s*(.*)$")
_STAT = re.compile(r"^([$¥￥]?\d[\d,.]*\s*(?:万|亿|[kKMw])?%?\+?(?:\s*(?:元|张|件|套|个|条)(?![一-鿿]))?(?:\s*/\s*[天月年])?)\s*(.*)$")
_STAT_URL = re.compile(r"\s*(https?://\S+)\s*$")
_STAT_MDLINK = re.compile(r"\s*\[[^\]]*\]\((https?://[^)\s]+)\)\s*$")
_REFERENCE_IMAGE = re.compile(r"TrustMRR|同种生意", re.I)

_WORDS = (
    ("增长", "增长"), ("成本", "成本"), ("MRR", "MRR"), ("收入", "收入"), ("营收", "收入"),
    ("成交", "成交"), ("播放", "播放"), ("浏览", "浏览"), ("曝光", "曝光"), ("收藏", "收藏"),
    ("点赞", "点赞"), ("star", "Star"), ("注册", "注册"), ("粉", "涨粉"),
)
_MONEY_WORDS = {"收入", "MRR", "成交"}
_TRAFFIC_WORDS = {"播放", "浏览", "曝光", "收藏", "点赞", "Star", "注册", "涨粉"}
_FILLER = re.compile(r"[（(][^）)]*[）)]|《[^》]*》|该帖|该片|帖文自述|作者自述|视频口述|作者|帖文|数量|同上")
_FLOW_KEYS = {"放哪一格": "放哪一格", "适合": "适合谁", "前置条件": "前置条件"}


def _short_label(label: str) -> str:
    plain = re.sub(r"[（(][^）)]*[）)]", "", label)
    low = plain.lower()
    for key, word in _WORDS:
        if key.lower() in low:
            return word
    return re.sub(r"\s+", " ", _FILLER.sub("", plain)).strip()[:12]


def _rank_stat(r: dict[str, Any]) -> int:
    if r["label"] in _MONEY_WORDS or (r["value"][:1] in "$¥￥" and r["label"] not in ("成本", "增长")):
        return 0
    return 1 if r["label"] in _TRAFFIC_WORDS else 2


def _parse_stat(item: str) -> dict[str, Any]:
    url = _STAT_MDLINK.search(item) or _STAT_URL.search(item)
    if url:
        item = item[: url.start()].strip()
    m = _STAT.match(item)
    return {
        "value": m.group(1).strip() if m else item,
        "label": _short_label(m.group(2).strip()) if m else "",
        "url": url.group(1) if url else None,
    }


def layout_moneycard(body: str) -> dict[str, Any]:
    results: list[dict[str, Any]] = []
    sections: list[dict[str, str]] = []
    for line in (body or "").splitlines():
        text = line.strip()
        if _LINE_HEAD.match(text) or _LINE_LINK.match(text):
            continue
        m = _LINE_RESULT.match(text)
        if m:
            results += [_parse_stat(it) for it in re.split(r"\s*[｜|]\s*", m.group(1).strip()) if it]
            continue
        m = _LINE_SEC.match(text)
        if m:
            sections.append({"label": m.group(1).strip(), "text": m.group(2).strip()})
        elif sections:
            sections[-1]["text"] += "\n" + line
        elif text:
            sections.append({"label": "", "text": line})
    for sec in sections:
        sec["text"] = re.sub(r"\n{3,}", "\n\n", sec["text"]).strip()
    proof = next((s for s in sections if s["label"].startswith("已证明")), None)
    has_target = any(s["label"] == "目标客户" for s in sections)
    rest: list[dict[str, str]] = []
    for s in sections:
        if s is proof or s["label"].startswith("没证明") or not s["text"]:
            continue
        if s["label"] == "钱从谁那来":
            if has_target:
                continue
            s = {**s, "label": "目标客户"}
        rest.append(s)
    rest.sort(key=lambda s: 0 if s["label"] == "目标客户" else 1)
    results.sort(key=_rank_stat)
    return {"results": results[:4], "proof": None if results else proof, "sections": rest}


def _resolve_pete_image(raw_path: str, pics_root: Path) -> Path | None:
    if not pics_root.is_dir():
        return None
    cand = Path(raw_path).expanduser()
    if not cand.is_file():
        # 兼容外部归档目录 011_pete/图/... 与 vault/011_pete/图/... 的不同前缀
        m = re.search(r"011_pete/图/(.+)$", raw_path)
        if m:
            cand = pics_root / m.group(1)
        else:
            cand = pics_root / Path(raw_path).name
    try:
        resolved = cand.resolve()
    except OSError:
        return None
    if resolved.suffix.lower() not in PETE_EXT or not resolved.is_file():
        return None
    if pics_root.resolve() not in resolved.parents:
        return None
    if resolved.stat().st_size > PETE_IMAGE_MAX:
        return None
    return resolved


def _parse_pete_card(block: str, day6: str, root: Path, pics_root: Path) -> dict[str, Any] | None:
    head, _, rest = block.partition("\n")
    m = re.match(r"^\s*(\d{1,2})[.、]\s*【([^】]*)】\s*(.+?)\s*$", head)
    if not m:
        return None
    verdict = next((v for v in ("值得试", "观察") if m.group(2).startswith(v)), None)
    if verdict is None:
        return None
    images: list[dict[str, str]] = []
    body_lines: list[str] = []
    in_pics = False
    for line in rest.splitlines():
        if re.match(r"^(?:[-*]\s*)?(?:\*\*)?(?:配图|样图)", line.strip()):
            in_pics = True
            continue
        if in_pics:
            pm = re.match(r"^\s*\d+[.)]\s*`([^`]+)`\s*(?:（(.*)）)?\s*$", line)
            if pm:
                caption = (pm.group(2) or "").strip()
                if not _REFERENCE_IMAGE.search(caption):
                    img = _resolve_pete_image(pm.group(1), pics_root)
                    if img is not None:
                        rel = str(img.relative_to(pics_root.resolve()))
                        images.append({"src": f"/api/source/pete-image?path={quote(rel)}", "caption": caption})
                continue
            if not line.strip():
                continue
            in_pics = False
        if re.match(r"^\s*内部[：:]", line) or line.strip() == "---":
            continue
        body_lines.append(line)
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(body_lines)).strip()
    url_m = re.search(r"^原?链接[：:]\s*(https?://[^\s｜|]+)", text, re.M)
    hl_m = re.search(r"^\*\*这条能带来什么[：:](.+?)\*\*\s*$", text, re.M)
    day_iso = f"20{day6[:2]}-{day6[2:4]}-{day6[4:]}"
    return {
        "id": f"pete:{day6}:{m.group(1)}",
        "day": day_iso,
        "verdict": verdict,
        "title": m.group(3).strip(),
        "headline": hl_m.group(1).strip() if hl_m else "",
        "url": url_m.group(1) if url_m else "",
        "body": text,
        "images": images,
        **layout_moneycard(text),
    }


def _parse_pete_flow_card(block: str, day6: str, root: Path, pics_root: Path) -> dict[str, Any] | None:
    head, _, rest = block.partition("\n")
    m = re.match(r"^\s*(\d{1,2})[.、]", head)
    if not m:
        return None
    fields: dict[str, str] = {}
    results: list[str] = []
    images: list[dict[str, str]] = []
    for line in rest.splitlines():
        text = re.sub(r"^【流量卡】\s*", "", line.strip())
        if text.startswith("**结果"):
            results.append(text)
            continue
        km = re.match(r"^([^：:]{1,8})[：:]\s*(.*)$", text)
        if not km:
            continue
        key, val = km.group(1).strip(), km.group(2).strip()
        if key == "样片/样图":
            for raw in re.findall(r"`([^`]+)`", val):
                img = _resolve_pete_image(raw, pics_root)
                if img is not None:
                    rel = str(img.relative_to(pics_root.resolve()))
                    images.append({"src": f"/api/source/pete-image?path={quote(rel)}", "caption": ""})
        else:
            fields.setdefault(key, val)
    title = fields.get("标题", "")
    if not title:
        return None
    link = fields.get("原链接", "")
    url_m = re.search(r"https?://[^\s｜|]+", link)
    more = link[url_m.end():].strip(" ｜|") if url_m else ""
    body_parts = results + [f"**{label}：** {fields[k]}" for k, label in _FLOW_KEYS.items() if fields.get(k)]
    if more:
        body_parts.append(f"**另见：** {more}")
    text = "\n\n".join(body_parts)
    day_iso = f"20{day6[:2]}-{day6[2:4]}-{day6[4:]}"
    return {
        "id": f"pete:{day6}:f{m.group(1)}",
        "day": day_iso,
        "verdict": "流量卡",
        "title": title,
        "headline": fields.get("一句话", ""),
        "url": url_m.group(0) if url_m else "",
        "body": text,
        "images": images,
        **layout_moneycard(text),
    }


def pete_dir(cfg: dict[str, Any] | None = None) -> Path:
    cfg = cfg or config.load_config()
    root = Path(str(cfg.get("obsidianPath") or "")).expanduser()
    rel = (cfg.get("obsidianFolders") or {}).get("pete", "011_pete")
    return root / rel


def scan_pete_cards(cfg: dict[str, Any] | None = None, *, limit_days: int = 60) -> list[dict[str, Any]]:
    folder = pete_dir(cfg)
    if not folder.is_dir():
        return []
    pics_root = folder / "图"
    out: list[dict[str, Any]] = []
    files = sorted(folder.glob("*.md"), reverse=True)
    for path in files:
        m = re.match(r"^(?:20)?(\d{6})\.md$", path.name)
        if not m:
            continue
        day6 = m.group(1)
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for head, parser in (("一", _parse_pete_card), ("二", _parse_pete_flow_card)):
            sec = re.search(rf"^## {head}、[^\n]*\n(.*?)(?=^## |\Z)", text, re.M | re.S)
            if not sec:
                continue
            for block in re.split(r"^### ", sec.group(1), flags=re.M)[1:]:
                card = parser(block, day6, folder, pics_root)
                if card:
                    out.append(card)
    out.sort(key=lambda c: (c["day"], c["id"]), reverse=True)
    return out


def _saved_item_day(path: Path, meta: dict[str, str]) -> str:
    # 1. 文件名前缀 YYMMDD_...（如 261120_X_...）
    m = re.match(r"^(\d{2})(\d{2})(\d{2})_", path.name)
    if m:
        return f"20{m.group(1)}-{m.group(2)}-{m.group(3)}"
    # 2. frontmatter created / date
    for k in ("created", "date", "saved_at"):
        val = str(meta.get(k) or "").strip()
        dm = re.match(r"^(\d{4}-\d{2}-\d{2})", val)
        if dm:
            return dm.group(1)
    # 3. 文件修改日期兜底
    return datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d")


def _load_card_states(conn: sqlite3.Connection | None) -> dict[str, str]:
    if conn is None:
        return {}
    row = conn.execute("SELECT v FROM kv WHERE k='moneycard_states'").fetchone()
    if not row:
        return {}
    try:
        data = json.loads(row["v"])
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def set_card_state(conn: sqlite3.Connection, card_id: str, state: str) -> dict[str, str]:
    if state not in ("ok", "wait", "out"):
        raise ValueError("无效审核状态")
    states = _load_card_states(conn)
    states[card_id] = state
    conn.execute("INSERT OR REPLACE INTO kv(k, v) VALUES ('moneycard_states', ?)", (json.dumps(states, ensure_ascii=False),))
    conn.commit()
    return states


def _fmt_duration(ms: int) -> str:
    sec = max(0, int(ms or 0) // 1000)
    if sec <= 0:
        return ""
    m, s = divmod(sec, 60)
    return f"{m}:{s:02d}" if m else f"{s}秒"


def _fmt_count(n: int) -> str:
    v = int(n or 0)
    if v >= 10000:
        return f"{v / 10000:.1f}万"
    return str(v)


def _douyin_title_from_desc(desc: str, aweme_id: str) -> str:
    clean = re.sub(r"\s+", " ", (desc or "").strip())
    # 去掉末尾成串的 #标签 用于标题展示，保留正文在 desc/body
    head = re.sub(r"(?:\s*#[^\s#]+)+$", "", clean).strip() or clean
    if not head:
        return f"抖音视频 {aweme_id}"
    return head[:68] + ("…" if len(head) > 68 else "")


def _ensure_douyin_saved_table(conn: sqlite3.Connection) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS douyin_saved_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            aweme_id TEXT NOT NULL,
            source_type TEXT NOT NULL DEFAULT 'like',
            title TEXT NOT NULL DEFAULT '',
            desc TEXT NOT NULL DEFAULT '',
            author TEXT NOT NULL DEFAULT '',
            author_sec_uid TEXT NOT NULL DEFAULT '',
            url TEXT NOT NULL DEFAULT '',
            cover_url TEXT NOT NULL DEFAULT '',
            duration_ms INTEGER NOT NULL DEFAULT 0,
            digg_count INTEGER NOT NULL DEFAULT 0,
            comment_count INTEGER NOT NULL DEFAULT 0,
            collect_count INTEGER NOT NULL DEFAULT 0,
            share_count INTEGER NOT NULL DEFAULT 0,
            create_time INTEGER NOT NULL DEFAULT 0,
            day TEXT NOT NULL DEFAULT '',
            synced_at TEXT NOT NULL DEFAULT '',
            play_url TEXT NOT NULL DEFAULT '',
            transcript TEXT NOT NULL DEFAULT '',
            comments_json TEXT NOT NULL DEFAULT '[]',
            extracted_at TEXT NOT NULL DEFAULT '',
            UNIQUE(aweme_id, source_type)
        )"""
    )
    cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(douyin_saved_items)").fetchall()}
    for col, ddl in (
        ("play_url", "TEXT NOT NULL DEFAULT ''"),
        ("transcript", "TEXT NOT NULL DEFAULT ''"),
        ("comments_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("extracted_at", "TEXT NOT NULL DEFAULT ''"),
    ):
        if col not in cols:
            conn.execute(f"ALTER TABLE douyin_saved_items ADD COLUMN {col} {ddl}")


async def sync_douyin_saved_cdp(
    conn: sqlite3.Connection,
    cfg: dict[str, Any] | None = None,
    *,
    max_likes: int = 60,
    max_favorites: int = 60,
) -> dict[str, Any]:
    """通过专用 Chrome CDP (:9333) 被动捕获抖音网页版自身发出的「喜欢」与「收藏」列表响应并写入 SQLite。"""
    cfg = cfg or config.load_config()
    st = cdp.ensure_chrome(cfg, foreground=False)
    if not st.get("online") or not st.get("ws_url"):
        return {"ok": False, "error": "专用 Chrome 未启动或无法连接 CDP，请先在「系统」检查浏览器状态"}

    _ensure_douyin_saved_table(conn)
    hook_js = """(() => {
      if (window.__psDyHooked) return;
      window.__psDyHooked = true;
      window.__psDy = { user: null, likes: [], favorites: [], likesDone: false, favDone: false, likesHasMore: false, favHasMore: false, seenLike: {}, seenFav: {} };
      function pickItem(a, sourceType) {
        const st = a.statistics || {};
        const cover = (a.video && a.video.cover && a.video.cover.url_list && a.video.cover.url_list[0])
          || (a.video && a.video.origin_cover && a.video.origin_cover.url_list && a.video.origin_cover.url_list[0])
          || '';
        const playUrl = (a.video && a.video.play_addr && a.video.play_addr.url_list && a.video.play_addr.url_list[0]) || '';
        return {
          aweme_id: String(a.aweme_id || ''),
          source_type: sourceType,
          desc: String(a.desc || ''),
          author: String((a.author && a.author.nickname) || ''),
          author_sec_uid: String((a.author && a.author.sec_uid) || ''),
          cover_url: String(cover || ''),
          play_url: String(playUrl || ''),
          duration_ms: Number((a.video && a.video.duration) || 0),
          digg_count: Number(st.digg_count || 0),
          comment_count: Number(st.comment_count || 0),
          collect_count: Number(st.collect_count || 0),
          share_count: Number(st.share_count || 0),
          create_time: Number(a.create_time || 0),
        };
      }
      function ingest(url, text) {
        if (!url || !text) return;
        const u = String(url);
        if (!u.includes('/aweme/v1/web/')) return;
        let data;
        try { data = JSON.parse(text); } catch (e) { return; }
        if (u.includes('/user/profile/self/')) {
          if (data && data.user && data.user.sec_uid) {
            window.__psDy.user = { sec_uid: String(data.user.sec_uid), nickname: String(data.user.nickname || '') };
          }
        } else if (u.includes('/aweme/favorite/')) {
          window.__psDy.likesDone = true;
          window.__psDy.likesHasMore = Boolean(data && data.has_more);
          const list = (data && Array.isArray(data.aweme_list)) ? data.aweme_list : [];
          for (const a of list) {
            const it = pickItem(a, 'like');
            if (it.aweme_id && !window.__psDy.seenLike[it.aweme_id]) {
              window.__psDy.seenLike[it.aweme_id] = 1;
              window.__psDy.likes.push(it);
            }
          }
        } else if (u.includes('/aweme/listcollection/')) {
          window.__psDy.favDone = true;
          window.__psDy.favHasMore = Boolean(data && data.has_more);
          const list = (data && Array.isArray(data.aweme_list)) ? data.aweme_list : [];
          for (const a of list) {
            const it = pickItem(a, 'favorite');
            if (it.aweme_id && !window.__psDy.seenFav[it.aweme_id]) {
              window.__psDy.seenFav[it.aweme_id] = 1;
              window.__psDy.favorites.push(it);
            }
          }
        }
      }
      const origOpen = XMLHttpRequest.prototype.open;
      const origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function(method, url) {
        this.__psUrl = url;
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function() {
        this.addEventListener('load', function() {
          try { ingest(this.__psUrl, this.responseText); } catch (e) {}
        });
        return origSend.apply(this, arguments);
      };
      const origFetch = window.fetch;
      if (typeof origFetch === 'function') {
        window.fetch = function(input) {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          return origFetch.apply(this, arguments).then(resp => {
            if (url.includes('/aweme/v1/web/')) {
              resp.clone().text().then(t => ingest(url, t)).catch(() => {});
            }
            return resp;
          });
        };
      }
    })();"""

    tid = ""
    nickname = ""
    sec_uid = ""
    likes_list: list[dict[str, Any]] = []
    fav_list: list[dict[str, Any]] = []

    async with cdp.CDPClient(st["ws_url"], cmd_timeout=30.0) as client:
        try:
            created = await client.send("Target.createTarget", {"url": "about:blank"})
            tid = str(created.get("targetId") or "")
            if not tid:
                return {"ok": False, "error": "无法在专用 Chrome 中打开标签页"}
            sid = await client.attach(tid)
            await client.send("Page.enable", {}, session_id=sid)
            await client.send("Page.addScriptToEvaluateOnNewDocument", {"source": hook_js}, session_id=sid)
            await client.send("Target.activateTarget", {"targetId": tid})

            # 1. 打开「喜欢」页，等待抖音前端自动拉取第一页，必要时滚动加载更多
            await client.send("Page.navigate", {"url": "https://www.douyin.com/user/self?showTab=like"}, session_id=sid)
            for _ in range(24):
                await asyncio.sleep(0.5)
                snap = await client.evaluate(
                    sid,
                    "window.__psDy ? { done: window.__psDy.likesDone, n: window.__psDy.likes.length, hasMore: window.__psDy.likesHasMore, user: window.__psDy.user } : null",
                )
                if isinstance(snap, dict) and snap.get("done"):
                    break
            for _ in range(3):
                snap = await client.evaluate(
                    sid,
                    "window.__psDy ? { n: window.__psDy.likes.length, hasMore: window.__psDy.likesHasMore } : null",
                )
                if not isinstance(snap, dict) or not snap.get("hasMore") or int(snap.get("n") or 0) >= max_likes:
                    break
                await client.evaluate(sid, "window.scrollTo(0, document.body.scrollHeight)")
                await asyncio.sleep(1.5)

            like_res = await client.evaluate(
                sid,
                "window.__psDy ? { user: window.__psDy.user, likes: window.__psDy.likes } : null",
            )
            if isinstance(like_res, dict):
                u = like_res.get("user") or {}
                nickname = str(u.get("nickname") or "")
                sec_uid = str(u.get("sec_uid") or "")
                likes_list = list(like_res.get("likes") or [])[:max_likes]

            # 2. 打开「收藏 → 视频」页，被动捕获抖音前端发出的 listcollection 响应
            await client.send(
                "Page.navigate",
                {"url": "https://www.douyin.com/user/self?showTab=favorite_collection&showSubTab=video"},
                session_id=sid,
            )
            for _ in range(20):
                await asyncio.sleep(0.5)
                snap = await client.evaluate(
                    sid,
                    "window.__psDy ? { done: window.__psDy.favDone, n: window.__psDy.favorites.length, hasMore: window.__psDy.favHasMore, user: window.__psDy.user } : null",
                )
                if isinstance(snap, dict) and snap.get("done"):
                    break
            for _ in range(3):
                snap = await client.evaluate(
                    sid,
                    "window.__psDy ? { n: window.__psDy.favorites.length, hasMore: window.__psDy.favHasMore } : null",
                )
                if not isinstance(snap, dict) or not snap.get("hasMore") or int(snap.get("n") or 0) >= max_favorites:
                    break
                await client.evaluate(sid, "window.scrollTo(0, document.body.scrollHeight)")
                await asyncio.sleep(1.5)

            fav_res = await client.evaluate(
                sid,
                "window.__psDy ? { user: window.__psDy.user, favorites: window.__psDy.favorites } : null",
            )
            if isinstance(fav_res, dict):
                if not sec_uid and isinstance(fav_res.get("user"), dict):
                    nickname = str(fav_res["user"].get("nickname") or nickname)
                    sec_uid = str(fav_res["user"].get("sec_uid") or "")
                fav_list = list(fav_res.get("favorites") or [])[:max_favorites]
        finally:
            if tid:
                try:
                    await client.send("Target.closeTarget", {"targetId": tid})
                except Exception:
                    pass

    if not sec_uid and not likes_list and not fav_list:
        return {
            "ok": False,
            "needLogin": True,
            "error": "未检测到抖音网页版（www.douyin.com）登录态，请先在专用 Chrome 打开抖音扫码登录后重试",
        }

    now_dt = datetime.now(CN)
    now_str = now_dt.strftime("%Y-%m-%d %H:%M")
    today_iso = now_dt.strftime("%Y-%m-%d")
    all_rows = likes_list + fav_list

    existing_keys = {
        (r["aweme_id"], r["source_type"])
        for r in conn.execute("SELECT aweme_id, source_type FROM douyin_saved_items").fetchall()
    }
    new_count = 0
    for item in all_rows:
        aid = str(item.get("aweme_id") or "").strip()
        stype = "favorite" if item.get("source_type") == "favorite" else "like"
        if not aid:
            continue
        if (aid, stype) not in existing_keys:
            new_count += 1
        desc = str(item.get("desc") or "").strip()
        title = _douyin_title_from_desc(desc, aid)
        ct = int(item.get("create_time") or 0)
        day_iso = datetime.fromtimestamp(ct, CN).strftime("%Y-%m-%d") if ct > 0 else today_iso
        url = f"https://www.douyin.com/video/{aid}"
        conn.execute(
            """INSERT INTO douyin_saved_items(
                 aweme_id, source_type, title, desc, author, author_sec_uid, url, cover_url,
                 duration_ms, digg_count, comment_count, collect_count, share_count,
                 create_time, day, synced_at, play_url
               ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
               ON CONFLICT(aweme_id, source_type) DO UPDATE SET
                 title=excluded.title, desc=excluded.desc, author=excluded.author,
                 author_sec_uid=excluded.author_sec_uid, cover_url=excluded.cover_url,
                 duration_ms=excluded.duration_ms, digg_count=excluded.digg_count,
                 comment_count=excluded.comment_count, collect_count=excluded.collect_count,
                 share_count=excluded.share_count, create_time=excluded.create_time,
                 day=excluded.day, synced_at=excluded.synced_at,
                 play_url=CASE WHEN excluded.play_url != '' THEN excluded.play_url ELSE play_url END""",
            (
                aid,
                stype,
                title,
                desc,
                str(item.get("author") or ""),
                str(item.get("author_sec_uid") or ""),
                url,
                str(item.get("cover_url") or ""),
                int(item.get("duration_ms") or 0),
                int(item.get("digg_count") or 0),
                int(item.get("comment_count") or 0),
                int(item.get("collect_count") or 0),
                int(item.get("share_count") or 0),
                ct,
                day_iso,
                now_str,
                str(item.get("play_url") or ""),
            ),
        )

    meta = {
        "nickname": nickname,
        "lastSyncedAt": now_str,
        "likesCount": len(likes_list),
        "favoritesCount": len(fav_list),
    }
    conn.execute(
        "INSERT OR REPLACE INTO kv(k, v) VALUES ('douyin_saved_meta', ?)",
        (json.dumps(meta, ensure_ascii=False),),
    )
    conn.commit()
    total_db = conn.execute("SELECT COUNT(*) FROM douyin_saved_items").fetchone()[0]
    return {
        "ok": True,
        "nickname": nickname,
        "likesCount": len(likes_list),
        "favoritesCount": len(fav_list),
        "newCount": new_count,
        "total": int(total_db),
        "lastSyncedAt": now_str,
    }


def _download_and_transcribe_video(play_url: str, cfg: dict[str, Any]) -> str:
    """下载抖音视频流到临时文件并用本机 Whisper（cutter.transcribe_video）离线转写为口播原文。"""
    if not play_url or not play_url.startswith("http"):
        return ""
    headers = {
        "Referer": "https://www.douyin.com/",
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        ),
    }
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(prefix="ps_dy_", suffix=".mp4", delete=False) as tf:
            tmp_path = Path(tf.name)
        with httpx.Client(headers=headers, follow_redirects=True, timeout=60.0, trust_env=False) as hc:
            with hc.stream("GET", play_url) as resp:
                if resp.status_code >= 400:
                    return ""
                total_bytes = 0
                with tmp_path.open("wb") as f:
                    for chunk in resp.iter_bytes(chunk_size=131072):
                        if chunk:
                            f.write(chunk)
                            total_bytes += len(chunk)
                            if total_bytes > 220 * 1024 * 1024:
                                break
        if not tmp_path.is_file() or tmp_path.stat().st_size < 2048:
            return ""
        tr = cutter.transcribe_video(tmp_path, cfg=cfg, lang="zh")
        segs = tr.get("segments") or []
        lines: list[str] = []
        buf: list[str] = []
        buf_len = 0
        for seg in segs:
            txt = re.sub(r"\s+", " ", str(seg.get("text") or "")).strip()
            if not txt:
                continue
            buf.append(txt)
            buf_len += len(txt)
            if buf_len >= 90 or txt.endswith(("。", "！", "？", ".", "!", "?")):
                lines.append("".join(buf) if all(ord(c) > 127 or c in "，。！？、：；" for c in txt[:2]) else " ".join(buf))
                buf, buf_len = [], 0
        if buf:
            lines.append("".join(buf))
        if lines:
            return "\n\n".join(lines).strip()
        return str(tr.get("text") or "").strip()
    finally:
        if tmp_path and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def _format_douyin_saved_row(r: sqlite3.Row) -> dict[str, Any]:
    stype = str(r["source_type"] or "like")
    src_key = "douyin_favorite" if stype == "favorite" else "douyin_like"
    tag = "抖音收藏" if stype == "favorite" else "抖音喜欢"
    ct = int(r["create_time"] or 0)
    pub_str = datetime.fromtimestamp(ct, CN).strftime("%Y-%m-%d %H:%M") if ct > 0 else str(r["synced_at"] or "")
    dur_str = _fmt_duration(int(r["duration_ms"] or 0))
    stats = [
        {"label": "点赞", "value": _fmt_count(int(r["digg_count"] or 0))},
        {"label": "评论", "value": _fmt_count(int(r["comment_count"] or 0))},
        {"label": "收藏", "value": _fmt_count(int(r["collect_count"] or 0))},
        {"label": "转发", "value": _fmt_count(int(r["share_count"] or 0))},
    ]
    if dur_str:
        stats.append({"label": "时长", "value": dur_str})
    stat_line = " · ".join(f"{s['label']} {s['value']}" for s in stats)
    desc_full = str(r["desc"] or "").strip()
    transcript = str(r["transcript"] or "").strip()
    try:
        comments = json.loads(str(r["comments_json"] or "[]"))
        if not isinstance(comments, list):
            comments = []
    except Exception:
        comments = []
    extracted_at = str(r["extracted_at"] or "").strip()

    body_parts = [
        f"**来源**：{tag}（作者：{r['author'] or '未知'}）",
        f"**互动数据**：{stat_line}",
    ]
    if desc_full:
        body_parts.append(f"## 原视频文案\n\n{desc_full}")
    if transcript:
        body_parts.append(f"## 视频口播转写原文\n\n{transcript}")
    if comments:
        cmt_lines = []
        for c in comments[:15]:
            who = c.get("user") or "网友"
            ip = f"（{c['ip']}）" if c.get("ip") else ""
            digg = f"👍{c.get('digg', 0)}" if c.get("digg") else ""
            cmt_lines.append(f"- **{who}**{ip} {digg}：{c.get('text', '')}".strip())
        body_parts.append("## 评论区精选\n\n" + "\n".join(cmt_lines))
    if r["url"]:
        body_parts.append(f"**原视频链接**：{r['url']}")

    return {
        "id": f"dy:{stype}:{r['aweme_id']}",
        "awemeId": str(r["aweme_id"]),
        "sourceType": stype,
        "kind": src_key,
        "source": src_key,
        "tag": tag,
        "title": str(r["title"] or _douyin_title_from_desc(desc_full, str(r["aweme_id"]))),
        "author": str(r["author"] or ""),
        "site": "抖音",
        "url": str(r["url"] or ""),
        "coverUrl": str(r["cover_url"] or ""),
        "stats": stats,
        "statLine": stat_line,
        "desc": desc_full,
        "transcript": transcript,
        "hasTranscript": bool(transcript),
        "comments": comments,
        "commentsCount": len(comments),
        "extractedAt": extracted_at,
        "day": str(r["day"] or ""),
        "date": pub_str,
        "sortTs": ct or 0,
        "excerpt": (desc_full[:140] + "…") if len(desc_full) > 140 else desc_full,
        "body": "\n\n".join(body_parts),
    }


async def extract_douyin_saved_detail(
    conn: sqlite3.Connection,
    aweme_id: str,
    source_type: str = "like",
    cfg: dict[str, Any] | None = None,
    *,
    force: bool = False,
) -> dict[str, Any]:
    """为单条抖音喜欢/收藏视频提取「视频口播转写原文（本机 Whisper）」与「评论区精选热评（CDP 被动捕获）」。"""
    cfg = cfg or config.load_config()
    _ensure_douyin_saved_table(conn)
    stype = "favorite" if source_type == "favorite" else "like"
    row = conn.execute(
        "SELECT * FROM douyin_saved_items WHERE aweme_id=? AND source_type=?",
        (aweme_id, stype),
    ).fetchone()
    if not row:
        row = conn.execute(
            "SELECT * FROM douyin_saved_items WHERE aweme_id=? LIMIT 1",
            (aweme_id,),
        ).fetchone()
    if not row:
        return {"ok": False, "error": "本地未找到该视频记录，请先同步抖音喜欢/收藏列表"}
    stype = str(row["source_type"] or "like")

    if not force and str(row["transcript"] or "").strip() and str(row["extracted_at"] or "").strip():
        item = _format_douyin_saved_row(row)
        return {
            "ok": True,
            "cached": True,
            "awemeId": aweme_id,
            "transcriptLen": len(item["transcript"]),
            "commentsCount": item["commentsCount"],
            "extractedAt": item["extractedAt"],
            "item": item,
        }

    st = cdp.ensure_chrome(cfg, foreground=False)
    if not st.get("online") or not st.get("ws_url"):
        return {"ok": False, "error": "专用 Chrome 未启动或无法连接 CDP，请先在「系统」检查浏览器状态"}

    hook_js = f"""(() => {{
      if (window.__psExtHooked) return;
      window.__psExtHooked = true;
      const targetId = {json.dumps(aweme_id)};
      window.__psExt = {{ playUrl: '', comments: [], seenCid: {{}}, cmtDone: false }};
      function pickPlay(a) {{
        if (!a || String(a.aweme_id || '') !== targetId) return;
        const urls = (a.video && a.video.play_addr && a.video.play_addr.url_list) || [];
        if (urls[0]) window.__psExt.playUrl = String(urls[0]);
      }}
      function ing(u, t) {{
        if (!u || !t) return;
        const s = String(u);
        if (s.includes('/aweme/v1/web/aweme/favorite/') || s.includes('/aweme/v1/web/aweme/listcollection/')) {{
          try {{
            const d = JSON.parse(t);
            for (const a of (d.aweme_list || [])) pickPlay(a);
          }} catch (e) {{}}
        }} else if (s.includes('/aweme/v1/web/aweme/detail/')) {{
          try {{
            const d = JSON.parse(t);
            pickPlay(d.aweme_detail || d);
          }} catch (e) {{}}
        }} else if (s.includes('comment/list')) {{
          window.__psExt.cmtDone = true;
          try {{
            const d = JSON.parse(t);
            for (const c of (d.comments || [])) {{
              const cid = String(c.cid || '');
              const txt = String(c.text || '').trim();
              if (!txt || (cid && window.__psExt.seenCid[cid])) continue;
              if (cid) window.__psExt.seenCid[cid] = 1;
              window.__psExt.comments.push({{
                cid,
                user: String((c.user && c.user.nickname) || '网友'),
                ip: String(c.ip_label || ''),
                digg: Number(c.digg_count || 0),
                replies: Number(c.reply_comment_total || 0),
                text: txt,
                create_time: Number(c.create_time || 0),
              }});
            }}
          }} catch (e) {{}}
        }}
      }}
      const oo = XMLHttpRequest.prototype.open, os = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function(m, u) {{ this.__u = u; return oo.apply(this, arguments); }};
      XMLHttpRequest.prototype.send = function() {{
        this.addEventListener('load', function() {{ try {{ ing(this.__u, this.responseText); }} catch (e) {{}} }});
        return os.apply(this, arguments);
      }};
      const of = window.fetch;
      if (typeof of === 'function') {{
        window.fetch = function(inp) {{
          const u = typeof inp === 'string' ? inp : (inp && inp.url) || '';
          return of.apply(this, arguments).then(r => {{
            if (u.includes('/aweme/v1/web/')) r.clone().text().then(t => ing(u, t)).catch(() => {{}});
            return r;
          }});
        }};
      }}
    }})();"""

    modal_url = (
        f"https://www.douyin.com/user/self?showTab=favorite_collection&showSubTab=video&modal_id={aweme_id}"
        if stype == "favorite"
        else f"https://www.douyin.com/user/self?showTab=like&modal_id={aweme_id}"
    )

    tid = ""
    fresh_play_url = ""
    captured_comments: list[dict[str, Any]] = []
    async with cdp.CDPClient(st["ws_url"], cmd_timeout=30.0) as client:
        try:
            created = await client.send("Target.createTarget", {"url": "about:blank"})
            tid = str(created.get("targetId") or "")
            if not tid:
                return {"ok": False, "error": "无法在专用 Chrome 打开标签页"}
            sid = await client.attach(tid)
            await client.send("Page.enable", {}, session_id=sid)
            await client.send("Page.addScriptToEvaluateOnNewDocument", {"source": hook_js}, session_id=sid)
            await client.send("Target.activateTarget", {"targetId": tid})
            await client.send("Page.navigate", {"url": modal_url}, session_id=sid)
            for _ in range(20):
                await asyncio.sleep(0.5)
                ready = await client.evaluate(
                    sid,
                    "location.hostname.endsWith('douyin.com') && document.readyState === 'complete'",
                )
                if ready:
                    break
            await asyncio.sleep(3.5)

            # 按抖音网页版快捷键 'x' 打开右侧评论抽屉，被动捕获 comment/list
            for attempt in range(2):
                await client.send(
                    "Input.dispatchKeyEvent",
                    {"type": "keyDown", "key": "x", "code": "KeyX", "windowsVirtualKeyCode": 88},
                    session_id=sid,
                )
                await client.send(
                    "Input.dispatchKeyEvent",
                    {"type": "keyUp", "key": "x", "code": "KeyX", "windowsVirtualKeyCode": 88},
                    session_id=sid,
                )
                for _ in range(8):
                    await asyncio.sleep(0.5)
                    done = await client.evaluate(sid, "Boolean(window.__psExt && window.__psExt.cmtDone)")
                    if done:
                        break
                if await client.evaluate(sid, "Boolean(window.__psExt && window.__psExt.cmtDone)"):
                    break
                await asyncio.sleep(1.5)

            # 尝试在评论列表容器内向下滚一次加载更多热评
            await client.evaluate(
                sid,
                """(() => {
                  const box = document.querySelector('[data-e2e="comment-list"]') || document.querySelector('[class*="comment-mainContent"]');
                  if (box) {
                    const sc = box.closest('[style*="overflow"]') || box.parentElement || box;
                    sc.scrollTop = sc.scrollHeight;
                  }
                })()""",
            )
            await asyncio.sleep(1.5)

            cap = await client.evaluate(
                sid,
                """(() => {
                  let playUrl = (window.__psExt && window.__psExt.playUrl) || '';
                  if (!playUrl) {
                    const v = document.querySelector('video');
                    const src = (v && (v.currentSrc || v.src)) || '';
                    if (src && src.startsWith('http')) playUrl = src;
                  }
                  if (!playUrl) {
                    const srcEl = document.querySelector('video source[src^="http"]');
                    if (srcEl) playUrl = srcEl.getAttribute('src') || '';
                  }
                  return {
                    playUrl,
                    comments: (window.__psExt && window.__psExt.comments) || [],
                  };
                })()""",
            )
            if isinstance(cap, dict):
                fresh_play_url = str(cap.get("playUrl") or "").strip()
                captured_comments = list(cap.get("comments") or [])
        finally:
            if tid:
                try:
                    await client.send("Target.closeTarget", {"targetId": tid})
                except Exception:
                    pass

    # 排序并精选 Top 20 热评（按点赞数、回复数、内容丰富度排序）
    def _cmt_rank(c: dict[str, Any]) -> tuple[int, int, int]:
        txt = str(c.get("text") or "").strip()
        rich = 1 if len(txt) >= 8 else 0
        return (int(c.get("digg") or 0), int(c.get("replies") or 0), rich)

    captured_comments.sort(key=_cmt_rank, reverse=True)
    curated_comments: list[dict[str, Any]] = []
    for c in captured_comments[:20]:
        ct = int(c.get("create_time") or 0)
        curated_comments.append({
            "user": str(c.get("user") or "网友"),
            "ip": str(c.get("ip") or ""),
            "digg": int(c.get("digg") or 0),
            "replies": int(c.get("replies") or 0),
            "text": str(c.get("text") or "").strip(),
            "time": datetime.fromtimestamp(ct, CN).strftime("%m-%d %H:%M") if ct > 0 else "",
        })

    play_url = fresh_play_url or str(row["play_url"] or "").strip()
    transcript = str(row["transcript"] or "").strip()
    transcribe_err = ""
    if play_url and (force or not transcript):
        try:
            transcript = await asyncio.to_thread(_download_and_transcribe_video, play_url, cfg)
        except Exception as exc:
            transcribe_err = str(exc)

    now_str = datetime.now(CN).strftime("%Y-%m-%d %H:%M")
    conn.execute(
        """UPDATE douyin_saved_items
           SET play_url = CASE WHEN ? != '' THEN ? ELSE play_url END,
               transcript = CASE WHEN ? != '' THEN ? ELSE transcript END,
               comments_json = CASE WHEN ? != '[]' THEN ? ELSE comments_json END,
               extracted_at = ?
           WHERE aweme_id = ? AND source_type = ?""",
        (
            play_url,
            play_url,
            transcript,
            transcript,
            json.dumps(curated_comments, ensure_ascii=False),
            json.dumps(curated_comments, ensure_ascii=False),
            now_str,
            aweme_id,
            stype,
        ),
    )
    conn.commit()
    updated_row = conn.execute(
        "SELECT * FROM douyin_saved_items WHERE aweme_id=? AND source_type=?",
        (aweme_id, stype),
    ).fetchone()
    item = _format_douyin_saved_row(updated_row) if updated_row else {}
    return {
        "ok": True,
        "cached": False,
        "awemeId": aweme_id,
        "transcriptLen": len(transcript),
        "commentsCount": len(curated_comments),
        "extractedAt": now_str,
        "transcribeNote": transcribe_err or ("转写完成" if transcript else "未获取到可转写音轨"),
        "item": item,
    }


def _load_douyin_saved_meta(conn: sqlite3.Connection | None) -> dict[str, Any]:
    if conn is None:
        return {}
    row = conn.execute("SELECT v FROM kv WHERE k='douyin_saved_meta'").fetchone()
    if not row:
        return {}
    try:
        data = json.loads(row["v"])
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def get_saved_daily(
    day: str | None = None,
    *,
    conn: sqlite3.Connection | None = None,
    cfg: dict[str, Any] | None = None,
    source: str | None = None,
) -> dict[str, Any]:
    """个人收藏与剪藏聚合（合并本地 Obsidian 收藏/剪藏 + 抖音「喜欢」与「收藏」列表）。"""
    cfg = cfg or config.load_config()
    root = Path(str(cfg.get("obsidianPath") or "")).expanduser()
    folders = cfg.get("obsidianFolders") or {}

    card_urls: set[str] = set()
    all_items: list[dict[str, Any]] = []
    counts = {"all": 0, "douyin_like": 0, "douyin_favorite": 0, "local": 0}

    # 1. 读取已同步的抖音「喜欢」与「收藏」
    if conn is not None:
        _ensure_douyin_saved_table(conn)
        rows = conn.execute(
            """SELECT * FROM douyin_saved_items
               ORDER BY create_time DESC, id DESC LIMIT 200"""
        ).fetchall()
        for r in rows:
            item = _format_douyin_saved_row(r)
            counts[item["source"]] += 1
            all_items.append(item)

    # 2. 扫描本地 Obsidian 002_个人收藏 与 002_clippings（最多近 100 篇）
    for key, tag in (("saved", "收藏"), ("clippings", "剪下")):
        sub = root / folders.get(key, "002_个人收藏" if key == "saved" else "002_clippings")
        if not sub.is_dir():
            continue
        files = [p for p in sub.glob("*.md") if p.is_file() and not p.name.startswith(".") and p.name.lower() != "readme.md"]
        files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        for p in files[:100]:
            try:
                raw = p.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            meta, body = vault.parse_frontmatter(raw)
            url = meta.get("url") or meta.get("source") or ""
            if url and not re.match(r"^https?://", url):
                url = ""
            if url and vault.url_key(url) in card_urls:
                continue
            d_iso = _saved_item_day(p, meta)
            rel = str(p.relative_to(root))
            mtime = int(p.stat().st_mtime)
            counts["local"] += 1
            all_items.append({
                "id": rel,
                "kind": "article" if key == "saved" else "clipping",
                "source": "local",
                "tag": tag,
                "title": vault._title_of(p, body, meta),
                "author": meta.get("author") or "",
                "site": vault.site_of(url) if url else "",
                "url": url,
                "day": d_iso,
                "date": datetime.fromtimestamp(mtime).strftime("%Y-%m-%d %H:%M"),
                "sortTs": mtime,
                "excerpt": vault._excerpt_of(body),
                "body": body[:20000],
            })

    counts["all"] = len(all_items)
    all_items.sort(key=lambda x: (x.get("day") or "", x.get("sortTs") or 0), reverse=True)
    days = sorted({x["day"] for x in all_items if x.get("day")}, reverse=True)[:60]
    douyin_meta = _load_douyin_saved_meta(conn)

    filtered = all_items
    if source and source in ("douyin_like", "douyin_favorite", "local"):
        filtered = [x for x in filtered if x.get("source") == source]

    picked_day = day if (day and day != "all" and day in days) else "all"
    if picked_day != "all":
        filtered = [x for x in filtered if x.get("day") == picked_day]

    return {
        "day": picked_day,
        "latest": picked_day == "all" or (bool(days) and picked_day == days[0]),
        "days": days,
        "cards": [],
        "items": filtered,
        "total": len(filtered),
        "counts": counts,
        "douyinMeta": douyin_meta,
    }


# ==================== 开发日报（对齐 topic-studio shipped.py + devHTML） ====================
_SKIP_COMMIT = re.compile(r"^(docs|test|tests|chore|ci|refactor|style|build|merge|测试|文档)(\([^)]*\))?\s*[:：]?", re.I)
_KIND_COMMIT = re.compile(r"^(feat|fix|perf)(\([^)]*\))?\s*[:：]\s*", re.I)
_PR_NUM = re.compile(r"\s*\(#(\d+)\)\s*$")
_TRAILER = re.compile(r"^(co-authored-by|signed-off-by)\s*:|^🤖|generated with \[?claude", re.I)
_SEP, _END = "\x1f", "\x1e"


def _clean_why(body: str) -> str:
    for line in (body or "").splitlines():
        ln = line.strip().lstrip("*-• ").strip()
        if ln and not _TRAILER.search(ln) and not ln.startswith("---") and not _KIND_COMMIT.match(ln):
            ln = ln[:240]
            if ln[-1] in "，,、；;：:":
                end = ln.rfind("。")
                ln = ln[: end + 1] if end > 0 else ln.rstrip("，,、；;：:")
            return ln
    return ""


def _repo_changelog(repo_path: Path, *, days: int = 14) -> list[dict[str, Any]]:
    if not (repo_path / ".git").exists():
        return []
    since = (datetime.now(CN) - timedelta(days=days)).strftime("%Y-%m-%d")

    def run_log(extra: list[str]) -> str:
        try:
            proc = subprocess.run(
                [
                    "git", "-c", f"safe.directory={repo_path}", "-C", str(repo_path),
                    "log", *extra, "--date=iso-strict",
                    f"--format=%H{_SEP}%ad{_SEP}%s{_SEP}%b{_END}",
                ],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=6,
                check=False,
            )
            return proc.stdout if proc.returncode == 0 else ""
        except Exception:
            return ""

    raw = run_log([f"--since={since}", "-n", "80"])
    if not raw.strip():
        raw = run_log(["-n", "25"])
    if not raw.strip():
        return []

    grouped: dict[str, list[dict[str, Any]]] = {}
    for rec in raw.split(_END):
        parts = rec.strip("\n").split(_SEP)
        if len(parts) < 3:
            continue
        sha, raw_dt, subject = parts[0].strip(), parts[1].strip(), parts[2].strip()
        body = parts[3] if len(parts) > 3 else ""
        if not subject or _SKIP_COMMIT.match(subject):
            continue
        m = _KIND_COMMIT.match(subject)
        kind = "fix" if m and m.group(1).lower() in ("fix", "perf") else "new"
        title = _PR_NUM.sub("", subject[m.end():] if m else subject).strip()
        try:
            dt = datetime.fromisoformat(raw_dt).astimezone(CN)
        except ValueError:
            continue
        grouped.setdefault(dt.date().isoformat(), []).append({
            "sha": sha[:7],
            "kind": kind,
            "title": title,
            "why": _clean_why(body),
            "at": dt.strftime("%H:%M"),
        })
    return [{"day": d, "items": grouped[d]} for d in sorted(grouped.keys(), reverse=True)]


def get_dev_daily(cfg: dict[str, Any] | None = None, *, days: int = 14) -> dict[str, Any]:
    """扫描本地 Git 仓库近 14 天的新功能与修复日志（默认包含 Park Studio 自身 + config.devRepos）。"""
    cfg = cfg or config.load_config()
    self_repo = Path(__file__).resolve().parents[2]
    repos_cfg = cfg.get("devRepos") or []

    specs: list[tuple[str, Path]] = []
    if isinstance(repos_cfg, list) and repos_cfg:
        for entry in repos_cfg:
            if isinstance(entry, dict) and entry.get("path"):
                specs.append((str(entry.get("name") or Path(entry["path"]).name), Path(entry["path"]).expanduser()))
            elif isinstance(entry, str):
                p = Path(entry).expanduser()
                specs.append((p.name, p))
    else:
        specs.append(("Park Studio", self_repo))

    sections: list[dict[str, Any]] = []
    for name, path in specs:
        if not path.is_dir():
            continue
        sections.append({"name": name, "path": str(path), "days": _repo_changelog(path, days=days)})
    return {"days_range": days, "sections": sections}

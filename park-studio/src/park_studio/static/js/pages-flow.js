/* 选题工作台（日报·对标 / 爆款榜 / 拆解报告 / 选题池 / 写稿骨架 / 审稿改写 / 定稿） + 剪辑工作台（待剪 / 剪辑中 3 步镜头表 Spec Table / 剪好了） */
(function () {
  'use strict';
  const PS = window.PS;

  // ==================== 选题 · 找：日报 · 对标（#source，完整对齐管理员版 topic-studio） ====================
  let srcTab = 'newsletter', srcIdx = 0, srcDay = '', savedDay = 'all', savedSource = 'all', savedStatus = 'inbox', savedQ = '', savedAuthor = '', savedTag = '', savedPeriod = 'all', savedSort = 'latest', savedOffset = 0, srcItemId = '', savedSelKey = '';
  const SAVED_PAGE_SIZE = 30;
  const PRESET_SAVED_TAGS = ['选题灵感', '钩子参考', '口播结构', '剪辑参考', '商业变现'];
  const issueCache = new Map();
  const savedCache = new Map();
  const itemDetailCache = new Map();

  const origLink = url => /^https?:\/\//.test(url || '')
    ? `<a class="src-orig" href="${PS.esc(url)}" target="_blank" rel="noopener noreferrer" data-ext="1">原文 ↗</a>`
    : '';
  const cnMonthDay = iso => {
    const m = String(iso || '').match(/(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${Number(m[2])} 月 ${Number(m[3])} 日` : String(iso || '');
  };
  const NUM_RE = /(<a\b[^>]*>[\s\S]*?<\/a>|https?:\/\/[^\s<]+)|([$¥￥]\d[\d,.]*\+?|\d[\d,.]*\s*(?:万|亿)\+?|\d{1,3}(?:,\d{3})+\+?)/g;
  const bigNums = html => html.replace(NUM_RE, (m, keep, n) => keep ? m : `<b class="money-num">${n}</b>`);

  function renderNewsletterReader(it, loading = false, hlStats = null) {
    if (!it) return '<p class="sub" style="padding:36px 0;text-align:center">点左边任意一条，在这里读全文。</p>';
    const meta = [it.author, it.site, cnMonthDay(it.day)].filter(Boolean).join(' · ');
    const stats = Array.isArray(hlStats?.stats) ? hlStats.stats : [];
    const statsHtml = stats.length
      ? `<div class="money-stats" style="margin:10px 0 12px">${stats.map(s => `<div class="money-stat"><b>${PS.esc(s.value)}</b><span class="sub">${PS.esc(s.label)}</span></div>`).join('')}${hlStats?.unverified ? '<span class="pill" style="align-self:center;font-size:11px">原文注：自述 / 未经独立核验</span>' : ''}</div>`
      : '';
    const deepHtml = it.deep
      ? `<div class="src-deep"><div class="src-full-h">深读</div><div class="src-md">${PS.md(it.deep)}</div></div>`
      : '';
    let origHtml = '';
    if (loading) {
      origHtml = PS.skeleton ? PS.skeleton('正在读取本地原文…', 4) : '<div class="src-notice">正在读取本地原文…</div>';
    } else if (it.original) {
      origHtml = `<div class="src-full-h">原文</div><div class="src-md">${PS.md(it.original)}</div>`;
    } else {
      origHtml = `<div class="src-notice">这一条的原文未落盘在本地日报管道目录，${it.url ? '可点标题旁的「原文 ↗」去原帖看。' : '当前仅有上面的摘要。'}</div>`;
    }
    return `
      <div class="src-read-h">
        <h2>${PS.esc(it.title)}${origLink(it.url)}</h2>
        <div class="row wrap">
          <span class="sub grow">${PS.esc(meta)}</span>
          <button class="btn primary s" type="button" id="addTopicBtn">+ 加入选题</button>
        </div>
      </div>
      ${statsHtml}
      <div class="src-daily">
        ${it.group ? `<span class="src-cat-pill">${PS.esc(it.group)}</span>` : ''}
        ${it.summary ? `<p>${bigNums(PS.esc(it.summary))}</p>` : ''}
      </div>
      ${deepHtml}
      ${origHtml}
    `;
  }

  function renderMoneyCardReader(c) {
    const [hero, ...more] = c.images || [];
    const res = c.results || [];
    const secs = c.sections || [];
    const fig = (im, cls) => `<figure class="${cls}"><a href="${PS.esc(im.src)}" target="_blank" rel="noopener"><img src="${PS.esc(im.src)}" alt="${PS.esc(im.caption || '')}"></a>${im.caption ? `<figcaption>${PS.esc(im.caption)}</figcaption>` : ''}</figure>`;
    const revHtml = c.state === 'ok'
      ? `<span class="pill good">已通过</span><button class="btn s" type="button" data-mcstate="wait">撤下</button>`
      : c.state === 'out'
        ? `<span class="pill">不要了</span><button class="btn s" type="button" data-mcstate="wait">改回等审</button>`
        : `<button class="btn s" type="button" data-mcstate="out">不要</button><button class="btn primary s" type="button" data-mcstate="ok">通过</button>`;
    return `
      <div class="src-read-h">
        <h2>${PS.esc(c.title)}${origLink(c.url)}</h2>
        <div class="row wrap">
          <span class="pill ${c.verdict === '值得试' ? 'accent' : c.verdict === '流量卡' ? 'info' : ''}">${PS.esc(c.verdict || '机会卡')}</span>
          <span class="sub grow">${PS.esc(cnMonthDay(c.day))} · Pete 出卡</span>
          ${revHtml}
          <button class="btn primary s" type="button" id="addTopicBtn">+ 加入选题</button>
        </div>
      </div>
      <div class="money-detail">
        ${c.headline ? `<p class="m0 money-what">${PS.esc(c.headline)}</p>` : ''}
        ${res.length ? `<div class="money-stats">${res.map(r => `<div class="money-stat"><b>${PS.esc(r.value)}</b>${r.label ? `<span class="sub">${PS.esc(r.label)}</span>` : ''}${r.url ? `<a class="money-ref" href="${PS.esc(r.url)}" target="_blank" rel="noopener noreferrer">成就 reference ↗</a>` : ''}</div>`).join('')}</div>` : ''}
        ${c.proof ? `<div class="money-proof"><span class="money-lbl">${PS.esc(c.proof.label)}</span><div class="src-md">${bigNums(PS.md(c.proof.text))}</div></div>` : ''}
        ${secs.map(x => `<div class="money-sec">${x.label ? `<b>${PS.esc(x.label)}</b>` : ''}<div class="src-md">${bigNums(PS.md(x.text))}</div></div>`).join('')}
        ${hero ? `<div class="money-media">${fig(hero, 'money-hero')}${more.length ? `<div class="money-thumbs">${more.map(im => fig(im, 'money-thumb')).join('')}</div>` : ''}</div>` : ''}
        ${c.url ? `<div class="row"><a class="btn s" href="${PS.esc(c.url)}" target="_blank" rel="noopener noreferrer">看原帖 ↗</a></div>` : ''}
      </div>
    `;
  }

  function renderNoteReader(cur, allGlobalTags = []) {
    if (!cur) return '<p class="sub" style="padding:36px 0;text-align:center">暂无内容</p>';
    const isDouyin = cur.source === 'douyin_like' || cur.source === 'douyin_favorite';
    const meta = [cur.author, cur.site, cur.date || (cur.day ? cnMonthDay(cur.day) : '')].filter(Boolean).join(' · ');
    const stats = Array.isArray(cur.stats) ? cur.stats : [];
    const statsHtml = stats.length
      ? `<div class="money-stats" style="margin:10px 0 12px">${stats.map(s => `<div class="money-stat"><b>${PS.esc(s.value)}</b><span class="sub">${PS.esc(s.label)}</span></div>`).join('')}</div>`
      : '';
    const coverHtml = cur.coverUrl
      ? `<div style="margin:10px 0 14px"><a href="${PS.esc(cur.url || '#')}" target="_blank" rel="noopener noreferrer"><img src="${PS.esc(cur.coverUrl)}" referrerpolicy="no-referrer" alt="" style="max-height:220px;max-width:100%;border-radius:10px;border:1px solid var(--line);object-fit:cover"></a></div>`
      : '';
    const tagCls = cur.source === 'douyin_favorite' ? 'accent' : cur.source === 'douyin_like' ? 'hot' : '';

    if (isDouyin) {
      const hasExt = Boolean(cur.hasTranscript || (cur.comments && cur.comments.length));
      const extractBtn = `<button class="btn ${hasExt ? '' : 'primary'} s" type="button" id="extractDouyinBtn" data-force="${hasExt ? '1' : '0'}">${hasExt ? '重新提取原文与热评' : '🎙️ 提取转写原文 & 热评'}</button>`;
      const hideBtn = cur.hidden
        ? `<button class="btn s" type="button" id="toggleHideDouyinBtn" data-hide="0" title="恢复到个人收藏列表">恢复到收藏</button>`
        : `<button class="btn danger s" type="button" id="toggleHideDouyinBtn" data-hide="1" title="仅从本地移除，不动抖音端红心，下次同步自动跳过">本地移除</button>`;
      const backInboxBtn = (cur.status === 'topic' && !cur.hidden)
        ? `<button class="btn s" type="button" id="toggleStatusDouyinBtn" data-next-st="inbox" title="移回待看收件箱">移回待看</button>`
        : '';
      const curTags = Array.isArray(cur.tags) ? cur.tags : [];
      const suggestTags = Array.from(new Set([...(Array.isArray(allGlobalTags) ? allGlobalTags : []), ...PRESET_SAVED_TAGS]))
        .filter(t => t && !curTags.includes(t))
        .slice(0, 8);
      const tagsEditorHtml = `
        <div class="saved-tags-box" id="savedTagsBox">
          <div class="row wrap" style="gap:6px;align-items:center">
            <span class="sub" style="font-size:11.5px;flex-shrink:0">标签：</span>
            ${curTags.map(t => `<span class="saved-tag-chip">${PS.esc(t)}<button type="button" class="saved-tag-del" data-rmtag="${PS.esc(t)}" title="移除标签" aria-label="移除标签">×</button></span>`).join('')}
            <input type="text" id="savedTagInput" class="saved-tag-input" placeholder="+ 输入标签回车" maxlength="24" autocomplete="off">
          </div>
          ${suggestTags.length ? `<div class="row wrap" style="gap:5px;margin-top:6px;align-items:center">
            <span class="sub" style="font-size:11px">快捷打标：</span>
            ${suggestTags.map(t => `<button type="button" class="saved-tag-suggest" data-addtag="${PS.esc(t)}">+ ${PS.esc(t)}</button>`).join('')}
          </div>` : ''}
        </div>`;
      const descHtml = cur.desc
        ? `<div class="src-daily" style="margin:10px 0 14px"><div class="sub" style="font-size:11.5px;margin-bottom:4px">原视频简介</div><p class="m0">${PS.esc(cur.desc)}</p></div>`
        : '';
      const transcriptHtml = cur.transcript
        ? `<div class="src-deep" style="margin-top:14px">
            <div class="row" style="align-items:center;margin-bottom:8px">
              <div class="src-full-h m0">📝 视频口播转写原文</div>
              <span class="sub" style="font-size:11.5px;margin-left:8px">${cur.transcript.length} 字${cur.extractedAt ? ` · ${PS.esc(cur.extractedAt)}` : ''}</span>
              <span class="grow"></span>
              <button class="btn s" type="button" id="copyTranscriptBtn">复制原文</button>
            </div>
            <div class="src-md" style="white-space:pre-wrap;line-height:1.75">${PS.esc(cur.transcript)}</div>
          </div>`
        : `<div class="src-notice" style="margin-top:12px">尚未提取口播转写原文。点上方「🎙️ 提取转写原文 & 热评」，会自动用本机 Whisper 转写完整口播稿并抓取该视频评论区精选热评。</div>`;

      const cmts = Array.isArray(cur.comments) ? cur.comments : [];
      const commentsHtml = cmts.length
        ? `<div class="src-deep" style="margin-top:14px">
            <div class="row" style="align-items:center;margin-bottom:8px">
              <div class="src-full-h m0">💬 评论区精选（Top ${cmts.length}）</div>
            </div>
            <div class="stack tight">
              ${cmts.map(c => `
                <div style="padding:10px 12px;border-radius:10px;background:var(--sunk);border:1px solid var(--line)">
                  <div class="row wrap" style="gap:6px;margin-bottom:4px;font-size:12px">
                    <b>${PS.esc(c.user || '网友')}</b>
                    ${c.ip ? `<span class="sub">${PS.esc(c.ip)}</span>` : ''}
                    ${c.time ? `<span class="sub">${PS.esc(c.time)}</span>` : ''}
                    <span class="grow"></span>
                    ${c.digg ? `<span class="pill" style="padding:1px 6px;font-size:11px">👍 ${PS.esc(String(c.digg))}</span>` : ''}
                    ${c.replies ? `<span class="sub">💬 ${PS.esc(String(c.replies))} 回复</span>` : ''}
                  </div>
                  <div style="font-size:13.5px;line-height:1.6">${PS.esc(c.text || '')}</div>
                </div>
              `).join('')}
            </div>
          </div>`
        : (cur.extractedAt ? `<div class="src-notice" style="margin-top:10px">本次提取未获取到公开热评（可能评论较少或已关闭评论）。</div>` : '');

      const statusPill = cur.hidden
        ? `<span class="pill" style="display:inline-flex">已本地移除${cur.hiddenAt ? ` · ${PS.esc(cur.hiddenAt)}` : ''} · 同步时自动跳过</span>`
        : cur.status === 'topic'
          ? `<span class="pill good" style="display:inline-flex">✓ 已入选题${cur.statusUpdatedAt ? ` · ${PS.esc(cur.statusUpdatedAt)}` : ''}</span>`
          : `<span class="pill info" style="display:inline-flex">📥 待看</span>`;

      return `
        <div class="src-read-h">
          <h2>${PS.esc(cur.title)}${origLink(cur.url)}</h2>
          <div class="row wrap" style="gap:6px">
            <span class="sub grow">${PS.esc(meta)}</span>
            ${extractBtn}
            ${cur.url ? `<a class="btn s" href="${PS.esc(cur.url)}" target="_blank" rel="noopener noreferrer">看原视频 ↗</a>` : ''}
            ${backInboxBtn}
            <button class="btn primary s" type="button" id="addTopicBtn">${cur.status === 'topic' ? '+ 再建选题' : '+ 加入选题'}</button>
            ${hideBtn}
          </div>
        </div>
        <div class="row wrap" style="gap:6px;margin-bottom:8px;align-items:center">
          ${cur.tag ? `<span class="pill ${tagCls}" style="display:inline-flex">${PS.esc(cur.tag)}</span>` : ''}
          ${statusPill}
        </div>
        ${tagsEditorHtml}
        ${statsHtml}
        ${coverHtml}
        ${descHtml}
        ${transcriptHtml}
        ${commentsHtml}
      `;
    }

    return `
      <div class="src-read-h">
        <h2>${PS.esc(cur.title)}${origLink(cur.url)}</h2>
        <div class="row wrap">
          <span class="sub grow">${PS.esc(meta)}</span>
          ${cur.url ? `<a class="btn s" href="${PS.esc(cur.url)}" target="_blank" rel="noopener noreferrer">看原文 ↗</a>` : ''}
          <button class="btn primary s" type="button" id="addTopicBtn">+ 加入选题</button>
        </div>
      </div>
      ${cur.tag ? `<span class="pill ${tagCls}" style="margin-bottom:8px;display:inline-flex">${PS.esc(cur.tag)}</span>` : ''}
      ${statsHtml}
      ${coverHtml}
      <div class="src-md">${PS.md(cur.body || cur.excerpt || '')}</div>
    `;
  }

  function renderDevDailyHTML(d) {
    const sections = d?.sections || [];
    const row = x => `<li>
      <span class="pill ${x.kind === 'fix' ? 'info' : 'good'}">${x.kind === 'fix' ? '修好了' : '新功能'}</span>
      <span class="min0"><b>${PS.esc(x.title)}</b>${x.why ? `<span class="sub">${PS.esc(x.why)}</span>` : ''}</span>
      ${x.at ? `<span class="sub mono" style="font-size:12px">${PS.esc(x.at)}</span>` : ''}
    </li>`;
    const renderDays = list => list.map(g => `<div class="pd-day"><b class="pd-day-h">${PS.esc(cnMonthDay(g.day))}</b><ul class="pd-list">${g.items.map(row).join('')}</ul></div>`).join('');
    const renderOlder = list => list.length
      ? `<details class="pd-older"><summary>更早的 · ${list.reduce((a, g) => a + g.items.length, 0)} 条</summary>${renderDays(list)}</details>`
      : '';
    return `<div class="stack">
      <p class="sub m0">这几天做了什么：本机 Git 仓库近 ${d?.days_range || 14} 天的新功能与修复（默认展开最新一天，更早的收起来）。</p>
      ${sections.map(sec => `<section class="card stack">
        <div class="card-h" style="margin-bottom:2px"><h3>${PS.esc(sec.name)}</h3><span class="sub mono" style="font-size:11.5px">${PS.esc(sec.path || '')}</span></div>
        ${sec.days?.length ? renderDays(sec.days.slice(0, 1)) + renderOlder(sec.days.slice(1)) : '<p class="sub m0">这几天没有新提交。</p>'}
      </section>`).join('') || '<section class="card"><p class="sub m0">暂未配置本地 Git 仓库。</p></section>'}
    </div>`;
  }

  PS.pages.source = async function (sub, arg) {
    if (['newsletter', 'saved', 'dev', 'bench', 'obsidian', 'materials', 'kline'].includes(sub)) {
      if (srcTab !== sub) { srcTab = sub; srcIdx = 0; srcItemId = ''; savedSelKey = ''; }
    }
    if (srcTab === 'newsletter' && arg) {
      if (srcDay !== arg) { srcDay = arg; srcItemId = ''; }
    }
    if (srcTab === 'saved' && arg) {
      if (arg !== 'all' && savedPeriod !== arg) { savedPeriod = arg; savedOffset = 0; savedSelKey = ''; }
      savedDay = arg;
    }
    if (srcTab === 'bench') return PS.pages.feed();
    if (srcTab === 'materials') return PS.pages.materials(arg);
    if (srcTab === 'obsidian') return PS.pages.kb ? PS.pages.kb() : null;

    let iss = PS._newsletterIssue || null;
    if (srcTab === 'newsletter') {
      const wantDay = srcDay || (iss ? iss.day : '');
      if (wantDay && issueCache.has(wantDay)) {
        iss = issueCache.get(wantDay);
      } else if (!iss || (srcDay && iss.day !== srcDay)) {
        try {
          const r = await PS.api('GET', `/api/source/newsletter${srcDay ? `?day=${encodeURIComponent(srcDay)}` : ''}`);
          if (r.issue) {
            iss = r.issue;
            issueCache.set(iss.day, iss);
            if (!srcDay) PS._newsletterIssue = iss;
          }
        } catch (e) {}
      } else if (iss) {
        issueCache.set(iss.day, iss);
      }
    }

    let savedD = PS._savedDaily || null;
    if (srcTab === 'saved') {
      const wantStatus = savedStatus || 'inbox';
      const wantSrc = savedSource || 'all';
      const wantPeriod = savedPeriod || 'all';
      const wantAuthor = savedAuthor || '';
      const wantTag = savedTag || '';
      const wantSort = savedSort || 'latest';
      const wantQ = (savedQ || '').trim();
      const wantOffset = Math.max(0, Number(savedOffset || 0));
      const skey = [wantStatus, wantSrc, wantPeriod, wantAuthor, wantTag, wantSort, wantQ, wantOffset].join('|');
      if (savedCache.has(skey)) {
        savedD = savedCache.get(skey);
      } else {
        try {
          const qs = new URLSearchParams();
          qs.set('status', wantStatus);
          if (wantSrc && wantSrc !== 'all') qs.set('source', wantSrc);
          if (wantPeriod && wantPeriod !== 'all') qs.set('period', wantPeriod);
          if (wantAuthor) qs.set('author', wantAuthor);
          if (wantTag) qs.set('tag', wantTag);
          if (wantSort && wantSort !== 'latest') qs.set('sort', wantSort);
          if (wantQ) qs.set('q', wantQ);
          qs.set('offset', String(wantOffset));
          qs.set('limit', String(SAVED_PAGE_SIZE));
          const r = await PS.api('GET', `/api/source/saved?${qs.toString()}`);
          if (r) {
            savedD = r;
            savedCache.set(skey, r);
            PS._savedDaily = PS._savedDaily
              ? { ...PS._savedDaily, counts: r.counts, total: r.counts?.all ?? r.total, douyinMeta: r.douyinMeta || PS._savedDaily.douyinMeta }
              : { ...r, total: r.counts?.all ?? r.total };
          }
        } catch (e) {}
      }
    }

    let devD = PS._devDaily || null;
    if (srcTab === 'dev' && !devD) {
      try { devD = await PS.api('GET', '/api/source/dev'); PS._devDaily = devD; } catch (e) {}
    }

    const newsCount = (PS._newsletterIssue?.total) || (iss?.total) || PS.S.sources.newsletter.length;
    const savedCount = (PS._savedDaily?.counts?.all) ?? (PS._savedDaily?.total) ?? (savedD?.counts?.all) ?? (savedD?.total) ?? PS.S.sources.saved.length;
    let body = '';
    let flatItems = [];

    if (srcTab === 'newsletter' && iss && iss.parts?.length) {
      iss.parts.forEach(p => p.groups.forEach(g => g.items.forEach(it => flatItems.push(it))));
      const highlights = Array.isArray(iss.highlights) ? iss.highlights : [];
      const hlById = new Map(highlights.map(h => [h.id, h]));
      if (!srcItemId || !flatItems.some(x => x.id === srcItemId)) {
        srcItemId = highlights[0]?.id || flatItems[0]?.id || '';
      }
      const highlightHtml = highlights.length ? `
        <div class="src-day" style="background:color-mix(in srgb,var(--accent-soft) 55%,var(--sunk));color:var(--accent)">💰 搞钱与增长亮点 ${highlights.length} 条</div>
        ${highlights.map(h => `
          <div class="src-row ${h.id === srcItemId ? 'on' : ''}" data-open="${PS.esc(h.id)}" style="border-left:3px solid var(--accent)">
            <div class="row wrap" style="gap:5px;margin-bottom:4px">
              ${(h.stats || []).map(s => `<span class="pill ${s.kind === 'money' ? 'hot' : 'accent'}" style="padding:1px 7px;font-size:11px;font-weight:700">${PS.esc(s.value)} ${PS.esc(s.label)}</span>`).join('')}
              ${h.unverified ? '<span class="pill" style="padding:1px 6px;font-size:10px;opacity:.75">自述/未核验</span>' : ''}
            </div>
            <div><button class="src-t" type="button" data-open="${PS.esc(h.id)}">${PS.esc(h.title)}</button>${origLink(h.url)}</div>
            <div class="src-meta" style="margin-top:2px">
              <span class="sub">${PS.esc([h.group, h.author, h.site].filter(Boolean).join(' · '))}</span>
            </div>
          </div>
        `).join('')}
      ` : '';
      const listHtml = `
        <div class="src-issue-h">
          <div class="min0">
            <div class="sub" style="font-size:12px">${iss.latest ? '最新一期' : '往期'}</div>
            <b class="clip1" style="font-size:15px">${PS.esc(iss.title)}</b>
          </div>
          <select id="srcDay" aria-label="选择期数">
            ${(iss.days || [iss.day]).map(d => `<option value="${PS.esc(d)}" ${d === iss.day ? 'selected' : ''}>${PS.esc(d)}</option>`).join('')}
          </select>
        </div>
        ${highlightHtml}
        ${iss.parts.map(p => `
          <div class="src-day">${PS.esc(p.name)} ${p.count} 条</div>
          ${p.groups.map(g => `
            ${g.name ? `<div class="src-group">${PS.esc(g.name)}</div>` : ''}
            ${g.items.map(it => `
              <div class="src-row ${it.id === srcItemId ? 'on' : ''}" data-open="${PS.esc(it.id)}">
                <div class="src-meta">
                  <span class="sub">${PS.esc([it.author, it.site].filter(Boolean).join(' · '))}</span>
                  ${hlById.has(it.id) ? '<span class="pill hot" style="padding:1px 6px;font-size:10.5px">💰 亮点</span>' : ''}
                  ${it.hasDeep ? '<span class="pill info" style="padding:1px 6px;font-size:10.5px">深读</span>' : ''}
                </div>
                <div><button class="src-t" type="button" data-open="${PS.esc(it.id)}">${PS.esc(it.title)}</button>${origLink(it.url)}</div>
                ${it.summary ? `<p class="src-x">${PS.esc(it.summary)}</p>` : ''}
              </div>
            `).join('')}
          `).join('')}
        `).join('')}
      `;
      const activeBasic = flatItems.find(x => x.id === srcItemId) || flatItems[0];
      const cacheKey = activeBasic ? `${iss.day}:${activeBasic.id}` : '';
      const cached = cacheKey ? itemDetailCache.get(cacheKey) : null;
      body = `<div class="src-split" id="srcSplit">
        <div class="card flush src-list" id="srcList">${listHtml}</div>
        <div class="card src-read" id="srcRead">${renderNewsletterReader(cached || activeBasic, !cached && !!activeBasic, hlById.get(srcItemId))}</div>
      </div>`;
    } else if (srcTab === 'saved') {
      const cards = savedD?.cards || [];
      const items = savedD?.items || [];
      const counts = savedD?.counts || { all: items.length, inbox: items.length, topic: 0, douyin_like: 0, douyin_favorite: 0, local: 0, hidden: 0 };
      const authorsList = Array.isArray(savedD?.authors) ? savedD.authors : [];
      const monthsList = Array.isArray(savedD?.months) ? savedD.months : [];
      const tagsList = Array.isArray(savedD?.tags) ? savedD.tags : [];
      const globalTagNames = tagsList.map(t => t.name);
      const untaggedCount = Number(savedD?.untaggedCount || 0);
      const totalMatched = Number(savedD?.total ?? items.length);
      const curOffset = Number(savedD?.offset ?? savedOffset ?? 0);
      const pageNow = Math.floor(curOffset / SAVED_PAGE_SIZE) + 1;
      const pageTotal = Math.max(1, Math.ceil(totalMatched / SAVED_PAGE_SIZE));
      const hasActiveFilter = Boolean((savedQ || '').trim() || savedSource !== 'all' || savedAuthor || savedTag || savedPeriod !== 'all' || savedSort !== 'latest');
      const dyMeta = savedD?.douyinMeta || {};
      const syncHint = dyMeta.lastSyncedAt
        ? `上次同步：${dyMeta.lastSyncedAt}${dyMeta.nickname ? `（${dyMeta.nickname}）` : ''} · 喜欢 ${counts.douyin_like ?? 0} · 收藏 ${counts.douyin_favorite ?? 0}${counts.hidden ? ` · 已移除 ${counts.hidden}` : ''}`
        : '通过专用 Chrome 一键拉取当前登录抖音号的「喜欢」与「收藏」列表';

      const statusBarHtml = `
        <div class="row wrap" style="gap:8px;align-items:center;margin-top:-6px;margin-bottom:8px">
          <div class="seg">
            <button type="button" class="${savedStatus === 'inbox' ? 'on' : ''}" data-savst="inbox">📥 待看 ${counts.inbox ?? 0}</button>
            <button type="button" class="${savedStatus === 'topic' ? 'on' : ''}" data-savst="topic">✅ 已入选题 ${counts.topic ?? 0}</button>
            <button type="button" class="${savedStatus === 'all' ? 'on' : ''}" data-savst="all">📚 全部 ${counts.all ?? 0}</button>
            ${(counts.hidden || savedStatus === 'hidden') ? `<button type="button" class="${savedStatus === 'hidden' ? 'on' : ''}" data-savst="hidden">🗑️ 已移除 ${counts.hidden ?? 0}</button>` : ''}
          </div>
          <span class="sub grow" style="font-size:12px">${PS.esc(syncHint)}</span>
          <button class="btn primary s" type="button" id="syncDouyinSavedBtn">同步抖音喜欢 / 收藏</button>
        </div>`;

      const monthOpts = monthsList.map(m => `<option value="${PS.esc(m.month)}" ${savedPeriod === m.month ? 'selected' : ''}>${PS.esc(m.month)} (${m.count})</option>`).join('');
      const extraDayOpt = /^\d{4}-\d{2}-\d{2}$/.test(savedPeriod)
        ? `<option value="${PS.esc(savedPeriod)}" selected>${PS.esc(savedPeriod)}</option>`
        : '';

      const filterBarHtml = `
        <div class="saved-filter-bar">
          <input type="search" id="savedSearch" class="saved-search-in" value="${PS.esc(savedQ)}" placeholder="搜标题 / 作者 / 简介 / 转写原文…" autocomplete="off">
          <button class="btn s" type="button" id="savedSearchBtn">搜索</button>
          <select id="savedSrcSel" aria-label="来源筛选">
            <option value="all" ${savedSource === 'all' ? 'selected' : ''}>全部来源</option>
            <option value="douyin_like" ${savedSource === 'douyin_like' ? 'selected' : ''}>❤️ 抖音喜欢 (${counts.douyin_like ?? 0})</option>
            <option value="douyin_favorite" ${savedSource === 'douyin_favorite' ? 'selected' : ''}>⭐ 抖音收藏 (${counts.douyin_favorite ?? 0})</option>
            ${counts.local ? `<option value="local" ${savedSource === 'local' ? 'selected' : ''}>📝 本地剪藏 (${counts.local})</option>` : ''}
          </select>
          <select id="savedAuthorSel" aria-label="作者筛选" style="max-width:155px">
            <option value="">全部作者</option>
            ${authorsList.map(a => `<option value="${PS.esc(a.name)}" ${savedAuthor === a.name ? 'selected' : ''}>${PS.esc(a.name)} (${a.count})</option>`).join('')}
            ${savedAuthor && !authorsList.some(a => a.name === savedAuthor) ? `<option value="${PS.esc(savedAuthor)}" selected>${PS.esc(savedAuthor)}</option>` : ''}
          </select>
          <select id="savedPeriodSel" aria-label="时间筛选">
            <option value="all" ${savedPeriod === 'all' ? 'selected' : ''}>全部时间</option>
            <option value="7d" ${savedPeriod === '7d' ? 'selected' : ''}>近 7 天</option>
            <option value="30d" ${savedPeriod === '30d' ? 'selected' : ''}>近 30 天</option>
            ${monthOpts}
            ${extraDayOpt}
          </select>
          <select id="savedSortSel" aria-label="排序方式">
            <option value="latest" ${savedSort === 'latest' ? 'selected' : ''}>最新发布</option>
            <option value="synced" ${savedSort === 'synced' ? 'selected' : ''}>最近同步</option>
            <option value="likes" ${savedSort === 'likes' ? 'selected' : ''}>点赞最高</option>
            <option value="comments" ${savedSort === 'comments' ? 'selected' : ''}>评论最多</option>
            <option value="transcribed" ${savedSort === 'transcribed' ? 'selected' : ''}>已转写优先</option>
          </select>
          ${hasActiveFilter ? `<button class="btn ghost s" type="button" id="savedResetBtn">重置</button>` : ''}
        </div>`;

      const tagBarHtml = (tagsList.length || savedTag)
        ? `<div class="saved-tag-bar">
            <button type="button" class="saved-tag-pill ${!savedTag ? 'on' : ''}" data-savtag="">全部标签</button>
            ${tagsList.map(t => `<button type="button" class="saved-tag-pill ${savedTag === t.name ? 'on' : ''}" data-savtag="${PS.esc(t.name)}"># ${PS.esc(t.name)} <span>${t.count}</span></button>`).join('')}
            ${untaggedCount ? `<button type="button" class="saved-tag-pill ${savedTag === '__untagged__' ? 'on' : ''}" data-savtag="__untagged__">未打标 <span>${untaggedCount}</span></button>` : ''}
            ${savedTag && savedTag !== '__untagged__' && !tagsList.some(t => t.name === savedTag) ? `<button type="button" class="saved-tag-pill on" data-savtag="${PS.esc(savedTag)}"># ${PS.esc(savedTag)} <span>0</span></button>` : ''}
          </div>`
        : '';

      const toolbarHtml = statusBarHtml + filterBarHtml + tagBarHtml;

      if (cards.length || items.length) {
        const allKeys = [...cards.map(c => `c:${c.id}`), ...items.map((it, i) => `i:${i}`)];
        if (!savedSelKey || !allKeys.includes(savedSelKey)) savedSelKey = allKeys[0] || '';

        const cardRows = cards.map(c => {
          const key = `c:${c.id}`;
          const top = (c.results || [])[0];
          return `<div class="src-row ${savedSelKey === key ? 'on' : ''}" data-skey="${PS.esc(key)}">
            <div class="src-meta">
              <span class="pill ${c.verdict === '值得试' ? 'accent' : c.verdict === '流量卡' ? 'info' : ''}" style="padding:1px 7px;font-size:11px">${PS.esc(c.verdict || '机会卡')}</span>
              <span class="sub">Pete 商业机会卡</span>
            </div>
            <div><button class="src-t" type="button" data-skey="${PS.esc(key)}">${PS.esc(c.title)}</button>${origLink(c.url)}</div>
            ${top ? `<p class="src-x"><b class="money-num">${PS.esc(top.value)}</b> ${PS.esc(top.label)}</p>` : (c.headline ? `<p class="src-x">${PS.esc(c.headline)}</p>` : '')}
          </div>`;
        }).join('');

        const itemRows = items.map((it, i) => {
          const key = `i:${i}`;
          const pillCls = it.source === 'douyin_favorite' ? 'accent' : it.source === 'douyin_like' ? 'hot' : '';
          const dyStype = it.sourceType || (it.source === 'douyin_favorite' ? 'favorite' : 'like');
          const rowActBtn = it.awemeId
            ? (it.hidden
              ? `<button class="src-row-act restore" type="button" data-dy-toggle="0" data-aweme="${PS.esc(it.awemeId)}" data-stype="${PS.esc(dyStype)}" data-idx="${i}" title="恢复到个人收藏">恢复</button>`
              : `<button class="src-row-act remove" type="button" data-dy-toggle="1" data-aweme="${PS.esc(it.awemeId)}" data-stype="${PS.esc(dyStype)}" data-idx="${i}" title="从本地移除（下次同步不再拉回）">移除</button>`)
            : '';
          const rowTags = Array.isArray(it.tags) && it.tags.length
            ? `<div class="saved-row-tags">${it.tags.slice(0, 4).map(t => `<span class="saved-mini-tag">#${PS.esc(t)}</span>`).join('')}${it.tags.length > 4 ? `<span class="saved-mini-tag">+${it.tags.length - 4}</span>` : ''}</div>`
            : '';
          return `<div class="src-row ${savedSelKey === key ? 'on' : ''}" data-skey="${key}">
            <div class="src-meta">
              <span class="pill ${pillCls}" style="padding:1px 7px;font-size:11px">${PS.esc(it.tag || '收藏')}</span>
              ${it.status === 'topic' && !it.hidden ? '<span class="pill good" style="padding:1px 6px;font-size:10.5px">已入选题</span>' : ''}
              ${it.hasTranscript ? '<span class="pill good" style="padding:1px 6px;font-size:10.5px">已转写</span>' : ''}
              ${it.commentsCount ? `<span class="pill info" style="padding:1px 6px;font-size:10.5px">热评 ${it.commentsCount}</span>` : ''}
              <span class="sub">${PS.esc([it.author, it.day || it.site].filter(Boolean).join(' · '))}</span>
              ${rowActBtn}
            </div>
            <div><button class="src-t" type="button" data-skey="${key}">${PS.esc(it.title)}</button>${origLink(it.url)}</div>
            ${it.statLine ? `<p class="src-x" style="font-size:11.5px;opacity:.85">${PS.esc(it.statLine)}</p>` : (it.excerpt ? `<p class="src-x">${PS.esc(it.excerpt)}</p>` : '')}
            ${rowTags}
          </div>`;
        }).join('');

        const renderSavedCurrent = () => {
          if (savedSelKey.startsWith('c:')) {
            const cid = savedSelKey.slice(2);
            const card = cards.find(c => c.id === cid);
            return card ? renderMoneyCardReader(card) : '<p class="sub">暂无内容</p>';
          }
          const idx = Number(savedSelKey.slice(2) || 0);
          return renderNoteReader(items[idx] || items[0], globalTagNames);
        };

        const stTitleMap = {
          inbox: '待看收件箱',
          topic: '已入选题',
          all: '全部个人收藏',
          hidden: '本地已移除（同步自动跳过）',
        };
        const listHeadSub = stTitleMap[savedStatus] || '个人收藏';
        const pagerHtml = totalMatched > SAVED_PAGE_SIZE
          ? `<div class="saved-pager">
              <button class="btn s" type="button" id="savedPrevBtn" ${curOffset <= 0 ? 'disabled' : ''}>‹ 上一页</button>
              <span class="sub" style="font-size:12px">第 ${pageNow} / ${pageTotal} 页（共 ${totalMatched} 条）</span>
              <button class="btn s" type="button" id="savedNextBtn" ${!savedD?.hasMore ? 'disabled' : ''}>下一页 ›</button>
            </div>`
          : '';
        body = `
          ${toolbarHtml}
          <div class="src-split" id="srcSplit">
            <div class="card flush src-list" id="srcList">
              <div class="src-issue-h">
                <div class="min0">
                  <div class="sub" style="font-size:12px">${PS.esc(listHeadSub)}</div>
                  <b class="clip1" style="font-size:15px">共 ${totalMatched} 条${pageTotal > 1 ? ` · 第 ${pageNow}/${pageTotal} 页` : ''}</b>
                </div>
              </div>
              ${cards.length ? `<div class="src-group">Pete 商业机会卡 · ${cards.length} 张</div>${cardRows}` : ''}
              ${items.length ? itemRows : ''}
              ${pagerHtml}
            </div>
            <div class="card src-read" id="srcRead">${renderSavedCurrent()}</div>
          </div>`;
      } else if (hasActiveFilter) {
        body = `
          ${toolbarHtml}
          <section class="card stack" style="align-items:flex-start;padding:28px">
            <h3 class="m0">没有匹配当前筛选条件的视频</h3>
            <p class="sub m0">试试换个关键词、清空作者/时间/标签筛选，或切到「全部」视图看看。</p>
            <div class="row wrap" style="gap:8px;margin-top:6px">
              <button class="btn primary s" type="button" id="savedResetBtnEmpty">重置全部筛选</button>
              ${savedStatus !== 'all' ? '<button class="btn s" type="button" data-savst="all">查看全部收藏</button>' : ''}
            </div>
          </section>`;
      } else if (savedStatus === 'hidden') {
        body = `
          ${toolbarHtml}
          <section class="card stack" style="align-items:flex-start;padding:28px">
            <h3 class="m0">暂无本地移除的视频</h3>
            <p class="sub m0">在「抖音喜欢 / 收藏」列表中点「移除」或详情页「本地移除」的视频会出现在这里，且下次同步会自动跳过，不会再被拉回。若误删可随时一键恢复。</p>
            <div class="row wrap" style="gap:8px;margin-top:6px">
              <button class="btn primary s" type="button" data-savst="inbox">返回待看</button>
            </div>
          </section>`;
      } else if (savedStatus === 'inbox' && (counts.all ?? 0) > 0) {
        body = `
          ${toolbarHtml}
          <section class="card stack" style="align-items:flex-start;padding:28px">
            <h3 class="m0">🎉 待看收件箱已清空</h3>
            <p class="sub m0">所有同步进来的视频都已处理完毕。你可以去「已入选题」或「全部」回顾，或点右上角同步新的抖音喜欢 / 收藏。</p>
            <div class="row wrap" style="gap:8px;margin-top:6px">
              <button class="btn primary s" type="button" data-savst="topic">查看已入选题 (${counts.topic ?? 0})</button>
              <button class="btn s" type="button" data-savst="all">查看全部 (${counts.all ?? 0})</button>
            </div>
          </section>`;
      } else if (savedStatus === 'topic') {
        body = `
          ${toolbarHtml}
          <section class="card stack" style="align-items:flex-start;padding:28px">
            <h3 class="m0">还没有已入选题的视频</h3>
            <p class="sub m0">在「待看」里浏览视频并点「+ 加入选题」，会自动归入这里，保持收件箱清爽。</p>
            <div class="row wrap" style="gap:8px;margin-top:6px">
              <button class="btn primary s" type="button" data-savst="inbox">去待看收件箱 (${counts.inbox ?? 0})</button>
            </div>
          </section>`;
      } else {
        body = `
          ${toolbarHtml}
          <section class="card stack" style="align-items:flex-start;padding:28px">
            <h3 class="m0">当前还没有收藏或喜欢的视频</h3>
            <p class="sub m0">点右上角「同步抖音喜欢 / 收藏」，会通过专用 Chrome 自动拉取你抖音账号的「喜欢」和「收藏」视频列表，方便搜索、打标并一键加入选题池。</p>
            <div class="row wrap" style="gap:8px;margin-top:6px">
              <button class="btn primary s" type="button" id="syncDouyinSavedBtnEmpty">立即同步抖音喜欢 / 收藏</button>
              <a class="btn s" href="#settings">或去配置 Obsidian 剪藏目录 ›</a>
            </div>
          </section>`;
      }
    } else if (srcTab === 'dev') {
      body = renderDevDailyHTML(devD);
    } else if (srcTab === 'obsidian' || srcTab === 'newsletter' || srcTab === 'saved') {
      const list = srcTab === 'obsidian' ? (PS.S.obsidianNotes || []) : (PS.S.sources[srcTab] || []);
      const cur = list[srcIdx] || list[0];
      const headTitle = srcTab === 'saved' ? '搞钱日报' : srcTab === 'obsidian' ? 'Obsidian 原始输出' : 'AI 日报';
      if (!list.length) {
        body = PS.previewCard({
          badge: '示例预览 · 当前严格零假数据',
          title: `本地暂未扫描到「${headTitle}」内容`,
          desc: `请前往「系统」确认你的 Obsidian 目录（当前：${PS.S.settings.obsidianPath}）已正确挂载。接入后会自动按天聚合 AI 日报、搞钱机会卡与个人收藏。下方为接入后的效果预览图：`,
          img: '/img/previews/topic.png',
          primaryBtn: '<a class="btn primary s" href="#settings">去配置 Obsidian 目录 ›</a>',
        });
      } else {
        body = `<div class="src-split" id="srcSplit">
        <div class="card flush src-list" id="srcList">
          <div class="src-issue-h">
            <div class="min0">
              <div class="sub" style="font-size:12px">${srcTab === 'obsidian' ? PS.esc(PS.S.settings.obsidianPath) : '本地 Obsidian 只读'}</div>
              <b class="clip1" style="font-size:15px">${headTitle} · ${list.length} 篇</b>
            </div>
          </div>
          ${list.map((it, i) => `<div class="src-row ${i === srcIdx ? 'on' : ''}" data-si="${i}">
            <div class="src-meta">
              <span class="sub">${PS.esc([it.author || it.tag, it.site, it.date].filter(Boolean).join(' · '))}</span>
            </div>
            <div><button class="src-t" type="button" data-si="${i}">${PS.esc(it.title)}</button>${origLink(it.url)}</div>
            ${it.excerpt ? `<p class="src-x">${PS.esc(it.excerpt)}</p>` : ''}
          </div>`).join('')}
        </div>
        <div class="card src-read" id="srcRead">${renderNoteReader(cur)}</div>
      </div>`;
      }
    } else if (srcTab === 'materials') {
      body = `<div class="grid-3">${PS.S.sources.materials.map(m => `<div class="card stack tight">
        <span class="pill info" style="width:fit-content">${PS.esc(m.cat)}</span>
        <b>${PS.esc(m.title)}</b><span class="sub">${PS.esc(m.hint)}</span>
        <button class="btn s" style="width:fit-content;margin-top:4px" onclick="PS.toast('已复制提示词模板','good')">复制模板</button>
      </div>`).join('')}</div>`;
    } else {
      body = `<div class="grid-3">${PS.S.sources.kline.map(k => `<div class="card stack tight">
        <div class="row"><b>${k.sym}</b><span class="grow"></span><span class="pill ${k.chg.startsWith('+') ? 'good' : 'warn'}">${k.chg}</span></div>
        <div class="kpi-val" style="font-size:22px">${k.price}</div>
        <span class="sub">${k.note}</span>
      </div>`).join('')}</div>`;
    }

    const main = PS.shell('source', [['选题工作台', '#source'], ['Melody 信源', '#source']], `
      <div class="ph">
        <div>
          <h1>找 · 日报与对标</h1>
          <p>AI 日报（顶部自动高亮钱与流量/用户增长数字）、开发日报、对标爆款与个人收藏，默认看最新一天。</p>
        </div>
        <div class="acts">
          <div class="seg">
            <button class="${srcTab === 'newsletter' ? 'on' : ''}" onclick="location.hash='#source/newsletter'">AI 日报 ${newsCount}</button>
            <button class="${srcTab === 'dev' ? 'on' : ''}" onclick="location.hash='#source/dev'">开发日报</button>
            <button onclick="location.hash='#feed'">对标爆款 ${PS.S.benchmarks?.total || ''}</button>
            <button onclick="location.hash='#materials'">素材库</button>
            <button class="${srcTab === 'saved' ? 'on' : ''}" onclick="location.hash='#source/saved'">个人收藏 ${savedCount}</button>
          </div>
        </div>
      </div>
      ${body}
    `);

    const bindAddTopic = (getItem, onAdded) => {
      main.querySelector('#addTopicBtn')?.addEventListener('click', async () => {
        const it = getItem();
        if (!it) return;
        const parts = [];
        if (it.summary) parts.push(`## 日报摘要\n\n${it.summary}`);
        if (it.headline) parts.push(`## 一句话\n\n${it.headline}`);
        if (it.deep) parts.push(`## 深读\n\n${it.deep}`);
        if (it.original) parts.push(`## 原文\n\n${it.original}`);
        else if (it.body) parts.push(it.body);
        const fullBody = parts.join('\n\n').slice(0, 12000);
        const ref = it.group ? `AI 日报 · ${it.group}` : it.verdict ? `搞钱日报 · ${it.verdict}` : (it.tag || '信源');
        let created = null;
        try {
          created = await PS.api('POST', '/api/topics', { title: it.title, source_ref: ref, body: fullBody });
          PS.S.topics.unshift(created);
        } catch {
          PS.S.topics.unshift({ id: Date.now(), title: it.title, stage: '写', score: 14, updated: '刚刚', trash: false });
        }
        PS.save();
        if (typeof onAdded === 'function') {
          try {
            const handled = await onAdded(it, created);
            if (handled) return;
          } catch (_) {}
        }
        PS.toast('已加入「选题池」（已写入本地 SQLite）', 'good');
      });
    };

    if (srcTab === 'newsletter' && iss && flatItems.length) {
      const hlById = new Map((Array.isArray(iss.highlights) ? iss.highlights : []).map(h => [h.id, h]));
      let currentDetail = itemDetailCache.get(`${iss.day}:${srcItemId}`) || flatItems.find(x => x.id === srcItemId);
      let reqSeq = 0;
      const readBox = main.querySelector('#srcRead');
      const listBox = main.querySelector('#srcList');

      const openNewsletterItem = async id => {
        srcItemId = id;
        const basic = flatItems.find(x => x.id === id);
        if (!basic) return;
        listBox.querySelectorAll('.src-row.on').forEach(el => el.classList.remove('on'));
        listBox.querySelectorAll(`.src-row[data-open="${id}"]`).forEach(el => el.classList.add('on'));
        const ck = `${iss.day}:${id}`;
        const hl = hlById.get(id);
        if (itemDetailCache.has(ck)) {
          currentDetail = itemDetailCache.get(ck);
          readBox.innerHTML = renderNewsletterReader(currentDetail, false, hl);
          readBox.scrollTop = 0;
          bindAddTopic(() => currentDetail);
          return;
        }
        const mine = ++reqSeq;
        currentDetail = basic;
        readBox.innerHTML = renderNewsletterReader(basic, true, hl);
        readBox.scrollTop = 0;
        try {
          const detail = await PS.api('GET', `/api/source/newsletter/item?day=${encodeURIComponent(iss.day)}&id=${encodeURIComponent(id)}`);
          if (mine !== reqSeq) return;
          itemDetailCache.set(ck, detail);
          currentDetail = detail;
          readBox.innerHTML = renderNewsletterReader(detail, false, hl);
          bindAddTopic(() => currentDetail);
        } catch (e) {
          if (mine !== reqSeq) return;
          readBox.innerHTML = renderNewsletterReader(basic, false, hl);
          bindAddTopic(() => currentDetail);
        }
      };

      listBox.addEventListener('click', e => {
        if (e.target.closest('[data-ext]')) return;
        const row = e.target.closest('[data-open]');
        if (row) openNewsletterItem(row.dataset.open);
      });
      main.querySelector('#srcDay')?.addEventListener('change', e => {
        srcDay = e.target.value;
        srcItemId = '';
        location.hash = `#source/newsletter/${encodeURIComponent(srcDay)}`;
      });

      if (!itemDetailCache.has(`${iss.day}:${srcItemId}`)) {
        openNewsletterItem(srcItemId);
      } else {
        bindAddTopic(() => currentDetail);
      }
    } else if (srcTab === 'saved') {
      const refreshSaved = () => PS.pages.source('saved');
      const syncSavedMeta = sd => {
        if (!sd) return;
        PS._savedDaily = PS._savedDaily
          ? { ...PS._savedDaily, counts: sd.counts, total: sd.counts?.all ?? sd.total, douyinMeta: sd.douyinMeta || PS._savedDaily.douyinMeta }
          : { ...sd, total: sd.counts?.all ?? sd.total };
      };
      const resetAllFilters = () => {
        savedQ = '';
        savedSource = 'all';
        savedAuthor = '';
        savedTag = '';
        savedPeriod = 'all';
        savedSort = 'latest';
        savedOffset = 0;
        savedSelKey = '';
        refreshSaved();
      };

      const bindSyncBtn = btn => {
        if (!btn) return;
        btn.addEventListener('click', async () => {
          const origTxt = btn.textContent;
          btn.disabled = true;
          btn.textContent = '正在同步抖音喜欢 / 收藏…';
          try {
            const r = await PS.api('POST', '/api/source/saved/sync-douyin');
            savedCache.clear();
            if (r.savedDaily) syncSavedMeta(r.savedDaily);
            savedStatus = 'inbox';
            savedSource = 'all';
            savedPeriod = 'all';
            savedAuthor = '';
            savedTag = '';
            savedQ = '';
            savedSort = 'latest';
            savedOffset = 0;
            savedSelKey = '';
            const skipNote = r.skippedHidden ? `，已跳过 ${r.skippedHidden} 条本地移除` : '';
            PS.toast(`同步完成：抖音喜欢 ${r.likesCount} 条 · 收藏 ${r.favoritesCount} 条（新增 ${r.newCount} 条${skipNote}）`, 'good');
            refreshSaved();
          } catch (e) {
            PS.toast(e?.message || '同步失败，请确认专用 Chrome 已登录抖音网页版', 'bad');
            btn.disabled = false;
            btn.textContent = origTxt;
          }
        });
      };
      bindSyncBtn(main.querySelector('#syncDouyinSavedBtn'));
      bindSyncBtn(main.querySelector('#syncDouyinSavedBtnEmpty'));

      main.querySelectorAll('[data-savst]').forEach(b => {
        b.addEventListener('click', () => {
          const nextSt = b.dataset.savst || 'inbox';
          if (nextSt === 'hidden' || savedStatus === 'hidden') {
            savedPeriod = 'all';
            savedAuthor = '';
            savedTag = '';
          }
          savedStatus = nextSt;
          savedOffset = 0;
          savedSelKey = '';
          refreshSaved();
        });
      });

      const searchIn = main.querySelector('#savedSearch');
      const runSearch = () => {
        const nextQ = (searchIn?.value || '').trim();
        if (nextQ === savedQ && savedOffset === 0) return;
        savedQ = nextQ;
        savedOffset = 0;
        savedSelKey = '';
        refreshSaved();
      };
      searchIn?.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); runSearch(); }
      });
      searchIn?.addEventListener('search', () => {
        if (!(searchIn.value || '').trim() && savedQ) runSearch();
      });
      main.querySelector('#savedSearchBtn')?.addEventListener('click', runSearch);
      main.querySelector('#savedSrcSel')?.addEventListener('change', e => {
        savedSource = e.target.value || 'all';
        savedOffset = 0;
        savedSelKey = '';
        refreshSaved();
      });
      main.querySelector('#savedAuthorSel')?.addEventListener('change', e => {
        savedAuthor = e.target.value || '';
        savedOffset = 0;
        savedSelKey = '';
        refreshSaved();
      });
      main.querySelector('#savedPeriodSel')?.addEventListener('change', e => {
        savedPeriod = e.target.value || 'all';
        savedOffset = 0;
        savedSelKey = '';
        refreshSaved();
      });
      main.querySelector('#savedSortSel')?.addEventListener('change', e => {
        savedSort = e.target.value || 'latest';
        savedOffset = 0;
        savedSelKey = '';
        refreshSaved();
      });
      main.querySelectorAll('[data-savtag]').forEach(b => {
        b.addEventListener('click', () => {
          const t = b.dataset.savtag || '';
          savedTag = (t && t === savedTag) ? '' : t;
          savedOffset = 0;
          savedSelKey = '';
          refreshSaved();
        });
      });
      main.querySelector('#savedResetBtn')?.addEventListener('click', resetAllFilters);
      main.querySelector('#savedResetBtnEmpty')?.addEventListener('click', resetAllFilters);
      main.querySelector('#savedPrevBtn')?.addEventListener('click', () => {
        savedOffset = Math.max(0, Number(savedD?.offset ?? savedOffset) - SAVED_PAGE_SIZE);
        savedSelKey = '';
        window.scrollTo({ top: 0 });
        refreshSaved();
      });
      main.querySelector('#savedNextBtn')?.addEventListener('click', () => {
        if (!savedD?.hasMore) return;
        savedOffset = Number(savedD?.offset ?? savedOffset) + SAVED_PAGE_SIZE;
        savedSelKey = '';
        window.scrollTo({ top: 0 });
        refreshSaved();
      });

      const readBox = main.querySelector('#srcRead');
      const listBox = main.querySelector('#srcList');
      const cards = savedD?.cards || [];
      const items = savedD?.items || [];
      const globalTagNames = (Array.isArray(savedD?.tags) ? savedD.tags : []).map(t => t.name);
      if (readBox && listBox && (cards.length || items.length)) {
        const curObj = () => savedSelKey.startsWith('c:')
          ? cards.find(c => c.id === savedSelKey.slice(2))
          : items[Number(savedSelKey.slice(2) || 0)];

        const adjustSelAfterRemoval = rowIdx => {
          const curIdx = savedSelKey.startsWith('i:') ? Number(savedSelKey.slice(2)) : -1;
          if (typeof rowIdx === 'number' && rowIdx >= 0) {
            if (items.length <= 1) savedSelKey = '';
            else if (curIdx === rowIdx) savedSelKey = `i:${Math.min(rowIdx, items.length - 2)}`;
            else if (curIdx > rowIdx) savedSelKey = `i:${curIdx - 1}`;
          }
          if (items.length <= 1 && savedOffset > 0) {
            savedOffset = Math.max(0, savedOffset - SAVED_PAGE_SIZE);
          }
        };

        const toggleDouyinHidden = async (awemeId, sourceType, hide, rowIdx) => {
          const r = await PS.api('POST', '/api/source/saved/douyin-hidden', {
            aweme_id: awemeId,
            source_type: sourceType || 'like',
            hidden: Boolean(hide),
          });
          adjustSelAfterRemoval(rowIdx);
          savedCache.clear();
          if (r.savedDaily) syncSavedMeta(r.savedDaily);
          else PS._savedDaily = null;
          PS.toast(hide ? '已从本地移除（下次同步不会再拉回，可在「已移除」中恢复）' : '已恢复到个人收藏列表', 'good');
          refreshSaved();
        };

        const updateDouyinStatus = async (obj, nextStatus, topicId, rowIdx) => {
          const r = await PS.api('POST', '/api/source/saved/douyin-status', {
            aweme_id: obj.awemeId,
            source_type: obj.sourceType || (obj.source === 'douyin_favorite' ? 'favorite' : 'like'),
            status: nextStatus,
            topic_id: topicId || 0,
          });
          obj.status = r.status || nextStatus;
          obj.topicId = r.topicId || 0;
          obj.statusUpdatedAt = r.statusUpdatedAt || '';
          if ((savedStatus === 'inbox' && nextStatus === 'topic') || (savedStatus === 'topic' && nextStatus === 'inbox')) {
            adjustSelAfterRemoval(rowIdx);
          }
          savedCache.clear();
          if (r.savedDaily) syncSavedMeta(r.savedDaily);
          else PS._savedDaily = null;
          return r;
        };

        const updateDouyinTags = async (obj, nextTags) => {
          const r = await PS.api('POST', '/api/source/saved/douyin-tags', {
            aweme_id: obj.awemeId,
            source_type: obj.sourceType || (obj.source === 'douyin_favorite' ? 'favorite' : 'like'),
            tags: nextTags,
          });
          obj.tags = Array.isArray(r.tags) ? r.tags : nextTags;
          savedCache.clear();
          if (r.savedDaily) syncSavedMeta(r.savedDaily);
          else PS._savedDaily = null;
          refreshSaved();
        };

        const bindReaderActs = () => {
          bindAddTopic(curObj, async (it, created) => {
            if (!it?.awemeId) return false;
            const rowIdx = savedSelKey.startsWith('i:') ? Number(savedSelKey.slice(2)) : -1;
            const wasInbox = it.status !== 'topic';
            await updateDouyinStatus(it, 'topic', created?.id || 0, rowIdx);
            PS.toast(wasInbox ? '已加入「选题池」并移入「已入选题」' : '已再建选题并同步至「选题池」', 'good');
            refreshSaved();
            return true;
          });
          readBox.querySelector('#toggleStatusDouyinBtn')?.addEventListener('click', async e => {
            const btn = e.currentTarget;
            const obj = curObj();
            if (!obj?.awemeId) return;
            const rowIdx = savedSelKey.startsWith('i:') ? Number(savedSelKey.slice(2)) : -1;
            const nextSt = btn.dataset.nextSt || 'inbox';
            btn.disabled = true;
            try {
              await updateDouyinStatus(obj, nextSt, 0, rowIdx);
              PS.toast(nextSt === 'inbox' ? '已移回「待看」收件箱' : '已标记为「已入选题」', 'good');
              refreshSaved();
            } catch (err) {
              PS.toast(err?.message || '更新状态失败', 'bad');
              btn.disabled = false;
            }
          });
          const tagInput = readBox.querySelector('#savedTagInput');
          tagInput?.addEventListener('keydown', async e => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const obj = curObj();
            if (!obj?.awemeId) return;
            const rawParts = (tagInput.value || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
            if (!rawParts.length) return;
            const nextTags = Array.from(new Set([...(obj.tags || []), ...rawParts])).slice(0, 12);
            tagInput.disabled = true;
            try {
              await updateDouyinTags(obj, nextTags);
              PS.toast('已更新标签', 'good');
            } catch (err) {
              PS.toast(err?.message || '保存标签失败', 'bad');
              tagInput.disabled = false;
            }
          });
          readBox.querySelectorAll('[data-addtag]').forEach(b => {
            b.addEventListener('click', async () => {
              const obj = curObj();
              const t = b.dataset.addtag || '';
              if (!obj?.awemeId || !t) return;
              const nextTags = Array.from(new Set([...(obj.tags || []), t])).slice(0, 12);
              b.disabled = true;
              try {
                await updateDouyinTags(obj, nextTags);
              } catch (err) {
                PS.toast(err?.message || '添加标签失败', 'bad');
                b.disabled = false;
              }
            });
          });
          readBox.querySelectorAll('[data-rmtag]').forEach(b => {
            b.addEventListener('click', async () => {
              const obj = curObj();
              const t = b.dataset.rmtag || '';
              if (!obj?.awemeId || !t) return;
              const nextTags = (obj.tags || []).filter(x => x !== t);
              b.disabled = true;
              try {
                await updateDouyinTags(obj, nextTags);
              } catch (err) {
                PS.toast(err?.message || '移除标签失败', 'bad');
                b.disabled = false;
              }
            });
          });
          readBox.querySelector('#toggleHideDouyinBtn')?.addEventListener('click', async e => {
            const btn = e.currentTarget;
            const obj = curObj();
            if (!obj || !obj.awemeId) return;
            const hide = btn.dataset.hide === '1';
            const rowIdx = savedSelKey.startsWith('i:') ? Number(savedSelKey.slice(2)) : -1;
            const origTxt = btn.textContent;
            btn.disabled = true;
            try {
              await toggleDouyinHidden(
                obj.awemeId,
                obj.sourceType || (obj.source === 'douyin_favorite' ? 'favorite' : 'like'),
                hide,
                rowIdx,
              );
            } catch (err) {
              PS.toast(err?.message || (hide ? '移除失败' : '恢复失败'), 'bad');
              btn.disabled = false;
              btn.textContent = origTxt;
            }
          });
          readBox.querySelector('#copyTranscriptBtn')?.addEventListener('click', () => {
            const obj = curObj();
            if (obj?.transcript) {
              navigator.clipboard?.writeText(obj.transcript).catch(() => {});
              PS.toast('已复制视频转写原文', 'good');
            }
          });
          readBox.querySelector('#extractDouyinBtn')?.addEventListener('click', async e => {
            const btn = e.currentTarget;
            const obj = curObj();
            if (!obj || !obj.awemeId) return;
            const force = btn.dataset.force === '1';
            const origTxt = btn.textContent;
            btn.disabled = true;
            btn.textContent = '正在抓取热评并用 Whisper 转写…';
            try {
              const r = await PS.api('POST', '/api/source/saved/extract-douyin', {
                aweme_id: obj.awemeId,
                source_type: obj.sourceType || (obj.source === 'douyin_favorite' ? 'favorite' : 'like'),
                force,
              });
              if (r.item) {
                const idx = Number(savedSelKey.slice(2) || 0);
                if (items[idx] && items[idx].awemeId === obj.awemeId) {
                  Object.assign(items[idx], r.item);
                }
              }
              savedCache.clear();
              readBox.innerHTML = renderNoteReader(curObj(), globalTagNames);
              bindReaderActs();
              PS.toast(`提取完成：转写 ${r.transcriptLen || 0} 字 · 精选热评 ${r.commentsCount || 0} 条`, 'good');
            } catch (err) {
              PS.toast(err?.message || '提取失败，请检查专用 Chrome 与本机 Whisper', 'bad');
              btn.disabled = false;
              btn.textContent = origTxt;
            }
          });
          readBox.querySelectorAll('[data-mcstate]').forEach(b => b.onclick = async () => {
            const c = curObj();
            if (!c) return;
            const st = b.dataset.mcstate;
            await PS.api('POST', '/api/source/moneycard-state', { id: c.id, state: st }).catch(() => {});
            c.state = st;
            readBox.innerHTML = renderMoneyCardReader(c);
            bindReaderActs();
            PS.toast(st === 'ok' ? '已标记「通过」' : st === 'out' ? '已标记「不要」' : '已改回等审', 'good');
          });
        };

        listBox.addEventListener('click', async e => {
          const actBtn = e.target.closest('[data-dy-toggle]');
          if (actBtn) {
            e.stopPropagation();
            const hide = actBtn.dataset.dyToggle === '1';
            const awemeId = actBtn.dataset.aweme || '';
            const stype = actBtn.dataset.stype || 'like';
            const rowIdx = Number(actBtn.dataset.idx);
            if (!awemeId) return;
            actBtn.disabled = true;
            try {
              await toggleDouyinHidden(awemeId, stype, hide, Number.isFinite(rowIdx) ? rowIdx : -1);
            } catch (err) {
              PS.toast(err?.message || (hide ? '移除失败' : '恢复失败'), 'bad');
              actBtn.disabled = false;
            }
            return;
          }
          if (e.target.closest('[data-ext]')) return;
          const row = e.target.closest('[data-skey]');
          if (!row) return;
          savedSelKey = row.dataset.skey;
          listBox.querySelectorAll('.src-row.on').forEach(el => el.classList.remove('on'));
          row.classList.add('on');
          const obj = curObj();
          readBox.innerHTML = savedSelKey.startsWith('c:') ? renderMoneyCardReader(obj) : renderNoteReader(obj, globalTagNames);
          readBox.scrollTop = 0;
          bindReaderActs();
        });
        bindReaderActs();
      }
    } else if (srcTab !== 'dev') {
      const list = srcTab === 'obsidian' ? (PS.S.obsidianNotes || []) : (PS.S.sources[srcTab] || []);
      main.querySelector('#srcList')?.addEventListener('click', e => {
        if (e.target.closest('[data-ext]')) return;
        const row = e.target.closest('[data-si]');
        if (row) { srcIdx = +row.dataset.si; PS.pages.source(); }
      });
      bindAddTopic(() => list[srcIdx] || list[0]);
    }
  };

  // ==================== 选题 · 爆款榜（#feed） & 拆解报告（#chai） ====================
  let feedScope = 'shared'; // shared | mine

  // ==================== 选题 · 找：真实对标爆款库（002_对标内容 + 追踪账号每日抓取 + 本地 Agent 拆解） ====================
  let bmAuthor = '';
  let bmSort = 'latest';
  let bmSelId = '';
  const bmDetailCache = new Map();

  const TEARDOWN_MODES = [
    { id: 'lite', label: '⚡ 极简速览' },
    { id: 'standard', label: '🎯 7 角度' },
    { id: 'deep', label: '🔬 深度全维' },
    { id: 'custom', label: '⚙ 自定义' },
  ];
  const TEARDOWN_MODULE_OPTS = [
    { id: 'mainline', label: '一句话主线 + 爆款原因 + 2 开头钩子' },
    { id: 'opening', label: '前 15 秒抓手与核心承诺' },
    { id: 'segments', label: '全片结构分节（3–5 段留存作用）' },
    { id: 'angles7', label: 'Dan Koe 7 个可换切入角度 + 80–130 字可直接念开头 + Top 2 最能打' },
    { id: 'agenda', label: '人设动机 / 私域变现路径 / 照抄雷区' },
    { id: 'pacing', label: '信息密度节奏与画面 / B-roll 手法' },
  ];

  PS.pages.feed = async function () {
    let bm = PS.S.benchmarks;
    try {
      bm = await PS.api('GET', `/api/benchmarks?author=${encodeURIComponent(bmAuthor)}&sort=${encodeURIComponent(bmSort)}&limit=120`);
      PS.S.benchmarks = bm;
    } catch (e) {}
    bm = bm || { total: 0, hit3x: 0, authors: [], tracked: [], items: [] };
    const items = bm.items || [];
    if (!bmSelId || !items.some(x => x.id === bmSelId)) bmSelId = items[0]?.id || '';
    const tdMode = PS.S.settings.teardownMode || 'standard';
    const tdModules = Array.isArray(PS.S.settings.teardownModules) && PS.S.settings.teardownModules.length
      ? PS.S.settings.teardownModules
      : ['mainline', 'opening', 'segments', 'angles7'];
    const tdCustom = PS.S.settings.teardownCustomPrompt || '';

    const renderStructured = det => {
      const st = det?.structured;
      if (!st || typeof st !== 'object') return '';
      const angles = Array.isArray(st.angles) ? st.angles : [];
      const strongestMap = new Map();
      for (const s of (Array.isArray(st.strongest) ? st.strongest : [])) {
        if (s && typeof s.index === 'number') strongestMap.set(s.index, s.why || '');
        else if (s && s.lens) {
          const hit = angles.findIndex(a => a && a.lens === s.lens);
          if (hit >= 0) strongestMap.set(hit, s.why || '');
        }
      }
      const blocks = [];
      if (st.opening && (st.opening.hook || st.opening.promise)) {
        blocks.push(`<div class="card stack tight" style="background:var(--sunk);border:0">
          <b style="font-size:13px">开头 15 秒抓手</b>
          ${st.opening.hook ? `<div style="font-size:13px"><b>前 3 秒打断：</b>${PS.esc(st.opening.hook)}</div>` : ''}
          ${st.opening.promise ? `<div style="font-size:13px"><b>核心承诺：</b>${PS.esc(st.opening.promise)}</div>` : ''}
        </div>`);
      }
      if (Array.isArray(st.segments) && st.segments.length) {
        blocks.push(`<div class="card stack tight" style="background:var(--sunk);border:0">
          <b style="font-size:13px">全片结构分节</b>
          <div class="stack tight">${st.segments.map((sg, i) => `<div style="font-size:12.5px">
            <span class="pill" style="font-size:11px;padding:1px 7px">${i + 1}. ${PS.esc(sg.part || '')}</span>
            <span class="sub" style="margin-left:6px">${PS.esc(sg.role || '')}</span>
            <div style="margin-top:3px;color:var(--ink-2)">${PS.esc(sg.summary || '')}</div>
          </div>`).join('')}</div>
        </div>`);
      }
      if (st.universal_truth || angles.length) {
        blocks.push(`<div class="stack tight" style="margin-top:4px">
          ${st.universal_truth ? `<div class="callout-warm"><b>底层共通真相：</b>${PS.esc(st.universal_truth)}</div>` : ''}
          ${angles.length ? `<div class="row" style="margin-top:6px"><b style="font-size:14px">7 个可换切入角度（Dan Koe · Find your angle）</b><span class="sub" style="font-size:12px">选一个最顺口的直接进写稿台</span></div>
          <div class="stack tight" style="gap:10px">
            ${angles.map((a, idx) => {
              const topWhy = strongestMap.has(idx) ? strongestMap.get(idx) : null;
              return `<div class="card stack tight" style="padding:12px 14px;${topWhy !== null ? 'border:1.5px solid var(--accent);background:color-mix(in srgb,var(--accent-soft) 35%,var(--surface))' : ''}">
                <div class="row" style="gap:8px;flex-wrap:wrap">
                  <span class="pill ${topWhy !== null ? 'accent' : ''}">${idx + 1}. ${PS.esc(a.lens || `角度 ${idx + 1}`)}</span>
                  ${topWhy !== null ? `<span class="pill good">★ 最能打</span>` : ''}
                  ${topWhy ? `<span class="sub" style="font-size:12px">${PS.esc(topWhy)}</span>` : ''}
                  <span class="grow"></span>
                  <button class="btn primary s" type="button" data-use-angle="${idx}">用这个角度写 ›</button>
                </div>
                ${a.say ? `<blockquote style="margin:4px 0;padding:8px 12px;border-left:3px solid var(--accent);background:var(--sunk);border-radius:6px;font-size:13.5px;line-height:1.65">“${PS.esc(a.say)}”</blockquote>` : ''}
                ${a.text ? `<div style="font-size:12.5px;color:var(--ink-2)"><b>展开方向：</b>${PS.esc(a.text)}</div>` : ''}
                ${a.needs_own ? `<div class="sub" style="font-size:11.5px">✎ 需补个人真实细节：${PS.esc(a.needs_own)}</div>` : ''}
              </div>`;
            }).join('')}
          </div>` : ''}
        </div>`);
      }
      if (st.agenda && (st.agenda.persona || st.agenda.funnel || st.agenda.risk)) {
        blocks.push(`<div class="card stack tight" style="background:var(--sunk);border:0">
          <b style="font-size:13px">变现与人设动机</b>
          ${st.agenda.persona ? `<div style="font-size:12.5px"><b>人设定位：</b>${PS.esc(st.agenda.persona)}</div>` : ''}
          ${st.agenda.funnel ? `<div style="font-size:12.5px"><b>转化路径：</b>${PS.esc(st.agenda.funnel)}</div>` : ''}
          ${st.agenda.risk ? `<div style="font-size:12.5px;color:var(--warn)"><b>照抄雷区：</b>${PS.esc(st.agenda.risk)}</div>` : ''}
        </div>`);
      }
      if (st.pacing && (st.pacing.rhythm || st.pacing.visuals)) {
        blocks.push(`<div class="card stack tight" style="background:var(--sunk);border:0">
          <b style="font-size:13px">节奏与画面手法</b>
          ${st.pacing.rhythm ? `<div style="font-size:12.5px"><b>节奏密度：</b>${PS.esc(st.pacing.rhythm)}</div>` : ''}
          ${st.pacing.visuals ? `<div style="font-size:12.5px"><b>画面 / 字幕：</b>${PS.esc(st.pacing.visuals)}</div>` : ''}
        </div>`);
      }
      return blocks.length ? `<div class="stack tight" style="margin-top:14px">${blocks.join('')}</div>` : '';
    };

    const renderBmReader = (det, loading = false) => {
      if (!det) return '<div style="padding:28px" class="sub">左侧选一条对标爆款查看拆解报告，或点击右上角「+ 添加对标账号 / AI 拆解新视频」。</div>';
      const multBadge = det.multiple > 0
        ? `<span class="pill ${det.multiple >= 3 ? 'accent' : 'good'}">${det.multiple}× 平时</span>`
        : '';
      const modeLabel = TEARDOWN_MODES.find(m => m.id === (det.structured?.mode || tdMode))?.label || '🎯 7 角度';
      return `
        <div class="stack tight" style="padding-bottom:14px;border-bottom:1px solid var(--line-soft)">
          <div class="row" style="gap:7px;flex-wrap:wrap">
            ${PS.plogo(det.platform || 'douyin', 18)}
            <b>${PS.esc(det.author)}</b>
            ${multBadge}
            ${det.likes ? `<span class="pill">赞 ${PS.fmt(det.likes)}</span>` : ''}
            ${det.structured?.mode ? `<span class="pill accent">${PS.esc(modeLabel)}</span>` : ''}
            ${det.published ? `<span class="sub mono" style="font-size:12px">${PS.esc(det.published)}</span>` : ''}
            <span class="grow"></span>
            ${det.url ? `<a class="btn s" href="${PS.esc(det.url)}" target="_blank" rel="noopener">原视频 ↗</a>` : ''}
            <button class="btn s" id="bmReTearBtn">${PS.icon('spark', 'sm')}按「${PS.esc(TEARDOWN_MODES.find(m => m.id === tdMode)?.label || '7 角度')}」重拆</button>
            <button class="btn primary s" id="bmAddTopicBtn">+ 加入选题池</button>
          </div>
          <h2 class="m0" style="font-size:19px;line-height:1.35">${PS.esc(det.title)}</h2>
        </div>
        ${det.mainline ? `<div class="callout-warm" style="margin-top:14px"><b>主线：</b>${PS.esc(det.mainline)}</div>` : ''}
        ${det.whyHit ? `<div class="card stack tight" style="margin-top:12px;background:var(--sunk);border:0"><b style="font-size:13px">为什么爆</b><div class="md-body">${PS.md(det.whyHit)}</div></div>` : ''}
        ${renderStructured(det)}
        <div class="md-body" style="margin-top:14px">${loading ? (PS.skeleton ? PS.skeleton('正在加载完整拆解与逐字稿…', 5) : '<p class="sub">正在加载完整拆解与逐字稿…</p>') : PS.md(det.body || det.excerpt || '暂无正文')}</div>`;
    };

    const listHtml = `
      <div class="src-issue-h" style="flex-wrap:wrap;gap:8px">
        <div class="min0">
          <div class="sub" style="font-size:12px">已入库 ${bm.total} 条 · 3× 爆款 ${bm.hit3x} 条</div>
          <b class="clip1" style="font-size:14.5px">对标爆款榜（真实库）</b>
        </div>
        <select id="bmAuthorSel" aria-label="按对标博主筛选" style="max-width:150px">
          <option value="">全部博主 (${bm.authors?.length || 0})</option>
          ${(bm.authors || []).map(a => `<option value="${PS.esc(a.name)}" ${a.name === bmAuthor ? 'selected' : ''}>${PS.esc(a.name)} (${a.count})</option>`).join('')}
        </select>
      </div>
      ${items.map(it => `<div class="src-row ${it.id === bmSelId ? 'on' : ''}" data-bmid="${PS.esc(it.id)}">
        <div class="src-meta">
          ${it.multiple > 0 ? `<span class="pill ${it.multiple >= 3 ? 'accent' : ''}" style="padding:1px 7px;font-size:11px">${it.multiple}×</span>` : ''}
          ${it.mainline ? '<span class="pill good" style="padding:1px 6px;font-size:10.5px">已拆解</span>' : ''}
          <span class="sub">${PS.esc(it.author)}${it.likes ? ` · 赞 ${PS.kfmt(it.likes)}` : ''}${it.published ? ` · ${it.published.slice(5)}` : ''}</span>
        </div>
        <div><button class="src-t" type="button" data-bmid="${PS.esc(it.id)}">${PS.esc(it.title)}</button>${origLink(it.url)}</div>
        ${it.excerpt ? `<p class="src-x">${PS.esc(it.excerpt)}</p>` : ''}
      </div>`).join('') || '<div style="padding:24px" class="sub">暂无对标内容，点右上角添加对标账号或配置 Obsidian 对标目录。</div>'}`;

    const trackedBar = (bm.tracked || []).length
      ? `<div class="card row" style="padding:10px 14px;flex-wrap:wrap;gap:8px;align-items:center">
          <span class="sub" style="font-size:12px;font-weight:600">每日追踪（${bm.tracked.length}）：</span>
          ${bm.tracked.map(acc => `<span class="pill" style="display:inline-flex;align-items:center;gap:5px;padding:3px 9px">
            ${PS.plogo(acc.platform, 14)}
            ${acc.kind === 'teacher' ? '<span style="font-size:10px;padding:0 4px;border-radius:4px;background:var(--accent-soft);color:var(--accent);font-weight:700">老师</span>' : ''}
            <b>${PS.esc(acc.name)}</b>
            <span class="sub" style="font-size:11px">${PS.esc(acc.last_fetched_at)}</span>
            <button type="button" class="link-muted" data-bm-fetch="${acc.id}" style="font-size:11.5px;color:var(--accent)">抓最新</button>
            <button type="button" class="link-muted" data-bm-del="${acc.id}" style="font-size:11px">×</button>
          </span>`).join('')}
          <span class="grow"></span>
          <button type="button" class="btn s" id="bmAutoTearBtn" title="只针对近 7 天新发布且未拆解的对标视频，自动转写并生成拆解报告">⚡ 自动拆解近 7 天新片</button>
          <button type="button" class="btn s" id="bmSyncAllBtn">🔄 更新全部对标</button>
        </div>`
      : '';

    const activeBasic = items.find(x => x.id === bmSelId) || items[0];
    const cached = activeBasic ? bmDetailCache.get(activeBasic.id) : null;

    const main = PS.shell('feed', [['选题工作台', '#source'], ['对标爆款库', '#feed']], `
      <div class="ph">
        <div>
          <h1>对标爆款库</h1>
          <p>支持 3 层可配置拆解（极简速览 / Dan Koe 7 角度 / 深度全维 / 自定义模块与 Prompt）· 直接读取 Obsidian <code>002_对标内容</code>（${bm.total} 条）。</p>
        </div>
        <div class="acts" style="flex-wrap:wrap">
          <div class="seg" id="bmModeSeg" title="切换 AI 拆解深度与角度模板">
            ${TEARDOWN_MODES.map(m => `<button class="${tdMode === m.id ? 'on' : ''}" data-tdm="${m.id}">${m.label}</button>`).join('')}
          </div>
          <div class="seg">
            <button class="${bmSort === 'latest' ? 'on' : ''}" data-bms="latest">最新</button>
            <button class="${bmSort === 'multiple' ? 'on' : ''}" data-bms="multiple">按几倍平时</button>
            <button class="${bmSort === 'likes' ? 'on' : ''}" data-bms="likes">按点赞</button>
          </div>
          <button class="btn" id="bmAddAccBtn">+ 添加对标账号</button>
          <button class="btn" id="bmUrlTearBtn">${PS.icon('spark', 'sm')}贴链接一键拆解</button>
          <button class="btn primary" id="bmNewTearBtn">${PS.icon('spark', 'sm')}AI 拆解新视频</button>
          <a class="btn" href="#source">回日报</a>
        </div>
      </div>
      ${trackedBar}
      <div class="src-split" id="bmSplit">
        <div class="card flush src-list" id="bmList">${listHtml}</div>
        <div class="card src-read" id="bmRead">${renderBmReader(cached || activeBasic, !cached && !!activeBasic)}</div>
      </div>
    `);

    const readBox = main.querySelector('#bmRead');
    const listBox = main.querySelector('#bmList');
    let curDetail = cached || activeBasic;

    const openCustomTeardownModal = () => {
      PS.modal({
        title: '自定义对标拆解模板（模块勾选 + Prompt 模板）',
        wide: true,
        body: `<div class="stack">
          <div>
            <b style="font-size:13px">第 2 层：按需勾选拆解模块</b>
            <div class="stack tight" style="margin-top:8px">
              ${TEARDOWN_MODULE_OPTS.map(opt => `<label class="row" style="gap:8px;cursor:pointer;font-size:13px">
                <input type="checkbox" data-td-mod="${opt.id}" ${tdModules.includes(opt.id) ? 'checked' : ''} style="accent-color:var(--accent)">
                <span>${PS.esc(opt.label)}</span>
              </label>`).join('')}
            </div>
          </div>
          <div>
            <b style="font-size:13px">第 3 层：完全自定义 Prompt 模板（留空则按上方勾选模块自动组装）</b>
            <p class="sub m0" style="font-size:12px;margin:4px 0 6px">可用占位符：<code>{title}</code> 标题 · <code>{author}</code> 作者 · <code>{url}</code> 链接 · <code>{transcript}</code> 逐字稿 · <code>{positioning}</code> 我的定位</p>
            <textarea id="tdCustomPromptIn" rows="6" placeholder="例如：请只帮我拆解这条视频的 3 个情绪钩子、2 个评论区争议点，以及适合我方 B 站/抖音的 100 字开场白…\n\n标题：{title}\n逐字稿：{transcript}">${PS.esc(tdCustom)}</textarea>
          </div>
        </div>`,
        foot: `<button class="btn" data-close>取消</button><button class="btn primary" id="tdSaveCustom">保存自定义配置并启用</button>`,
        onOpen(mb, close) {
          mb.querySelector('#tdSaveCustom').onclick = async () => {
            const mods = [...mb.querySelectorAll('[data-td-mod]:checked')].map(el => el.dataset.tdMod);
            const promptTxt = mb.querySelector('#tdCustomPromptIn').value.trim();
            PS.S.settings.teardownMode = 'custom';
            PS.S.settings.teardownModules = mods.length ? mods : ['mainline'];
            PS.S.settings.teardownCustomPrompt = promptTxt;
            await PS.api('PUT', '/api/settings', {
              teardownMode: 'custom',
              teardownModules: PS.S.settings.teardownModules,
              teardownCustomPrompt: promptTxt,
            }).catch(() => {});
            PS.save();
            close();
            PS.toast('已保存自定义拆解模板（写入 config.yaml）✓', 'good');
            PS.pages.feed();
          };
        },
      });
    };

    main.querySelectorAll('[data-tdm]').forEach(b => b.onclick = async () => {
      const m = b.dataset.tdm;
      if (m === 'custom') return openCustomTeardownModal();
      PS.S.settings.teardownMode = m;
      await PS.api('PUT', '/api/settings', { teardownMode: m }).catch(() => {});
      PS.save();
      PS.toast(`已切换拆解模式：${TEARDOWN_MODES.find(x => x.id === m)?.label || m}`, 'good');
      PS.pages.feed();
    });

    const bindReaderBtns = det => {
      main.querySelector('#bmAddTopicBtn')?.addEventListener('click', async () => {
        if (!det) return;
        const body = [det.mainline ? `## 对标主线\n${det.mainline}` : '', det.whyHit ? `## 为什么爆\n${det.whyHit}` : '', det.url ? `参考原视频：${det.url}` : ''].filter(Boolean).join('\n\n');
        try {
          const created = await PS.api('POST', '/api/topics', { title: det.title, source_ref: `对标 · ${det.author}`, body });
          PS.S.topics.unshift(created);
          PS.save();
          PS.toast('已加入「选题池」（写入本地 SQLite）', 'good');
        } catch (err) { PS.toast(err.message || '加入失败', 'warn'); }
      });
      main.querySelectorAll('[data-use-angle]').forEach(btn => btn.onclick = async () => {
        const idx = +btn.dataset.useAngle;
        const angle = det?.structured?.angles?.[idx];
        if (!angle) return;
        const title = `${det.title}（${angle.lens}角度）`;
        const body = [
          angle.say ? `## 开场（可直接开口念）\n${angle.say}` : '',
          angle.text ? `## 展开方向\n${angle.text}` : '',
          angle.needs_own ? `## 待补个人真实素材\n- ${angle.needs_own}` : '',
          det.structured?.universal_truth ? `## 底层真相\n${det.structured.universal_truth}` : '',
          det.url ? `参考对标：${det.url}` : '',
        ].filter(Boolean).join('\n\n');
        try {
          const created = await PS.api('POST', '/api/topics', {
            title,
            source_ref: `7 角度拆解 · ${angle.lens} · ${det.author}`,
            body,
          });
          PS.S.topics.unshift(created);
          PS.selectTopicForWrite(created.id);
          PS.toast(`已用「${angle.lens}」角度新建草稿，正在进入写稿台 ✓`, 'good');
          location.hash = `#write/${created.id}`;
        } catch (err) {
          PS.toast(err.message || '建稿失败', 'warn');
        }
      });
      main.querySelector('#bmReTearBtn')?.addEventListener('click', async e => {
        if (!det) return;
        const btn = e.currentTarget;
        const old = btn.innerHTML;
        btn.disabled = true; btn.textContent = 'AI 拆解中…';
        try {
          const r = await PS.api('POST', '/api/benchmarks/teardown', {
            title: det.title,
            author: det.author,
            url: det.url,
            transcript: (det.body || '').slice(0, 5500),
            mode: tdMode,
            modules: tdMode === 'custom' ? tdModules : null,
            custom_prompt: tdMode === 'custom' ? tdCustom : '',
          });
          PS.S.benchmarks = r.benchmarks;
          bmSelId = r.id;
          bmDetailCache.set(r.id, {
            id: r.id, kind: 'db', title: det.title, author: det.author || 'AI 拆解', platform: det.platform || 'douyin',
            url: det.url || '', published: new Date().toISOString().slice(0, 10), likes: det.likes || 0, multiple: det.multiple || 0,
            mainline: r.mainline, whyHit: r.whyHit, body: r.body, structured: r.structured,
          });
          PS.toast(`已由 ${r.backend}/${r.model} 按「${r.mode}」模式生成拆解报告 ✓`, 'good');
          PS.pages.feed();
        } catch (err) {
          PS.toast(err.message || '拆解失败', 'warn');
          btn.disabled = false; btn.innerHTML = old;
        }
      });
    };

    const openBm = async id => {
      bmSelId = id;
      const basic = items.find(x => x.id === id);
      if (!basic) return;
      listBox.querySelectorAll('.src-row.on').forEach(el => el.classList.remove('on'));
      listBox.querySelector(`.src-row[data-bmid="${CSS.escape(id)}"]`)?.classList.add('on');
      if (bmDetailCache.has(id)) {
        curDetail = bmDetailCache.get(id);
        readBox.innerHTML = renderBmReader(curDetail, false);
        readBox.scrollTop = 0;
        bindReaderBtns(curDetail);
        return;
      }
      readBox.innerHTML = renderBmReader(basic, true);
      try {
        const det = await PS.api('GET', `/api/benchmarks/detail?id=${encodeURIComponent(id)}`);
        bmDetailCache.set(id, det);
        curDetail = det;
        readBox.innerHTML = renderBmReader(det, false);
        bindReaderBtns(det);
      } catch (e) {
        readBox.innerHTML = renderBmReader(basic, false);
        bindReaderBtns(basic);
      }
    };

    listBox.addEventListener('click', e => {
      if (e.target.closest('[data-ext]')) return;
      const row = e.target.closest('[data-bmid]');
      if (row) openBm(row.dataset.bmid);
    });
    main.querySelector('#bmAuthorSel')?.addEventListener('change', e => { bmAuthor = e.target.value; bmSelId = ''; PS.pages.feed(); });
    main.querySelectorAll('[data-bms]').forEach(b => b.onclick = () => { bmSort = b.dataset.bms; PS.pages.feed(); });
    main.querySelectorAll('[data-bm-fetch]').forEach(b => b.onclick = async () => {
      const id = b.dataset.bmFetch;
      b.textContent = '抓取中…';
      try {
        const r = await PS.api('POST', `/api/benchmarks/accounts/${id}/fetch`, {});
        PS.S.benchmarks = r.benchmarks;
        PS.toast(`已从「${r.name}」抓取 ${r.fetched} 条作品并算好倍数`, r.fetched ? 'good' : 'warn');
        PS.pages.feed();
      } catch (err) { PS.toast(err.message || '抓取失败', 'warn'); b.textContent = '抓最新'; }
    });
    main.querySelectorAll('[data-bm-del]').forEach(b => b.onclick = async () => {
      const r = await PS.api('DELETE', `/api/benchmarks/accounts/${b.dataset.bmDel}`);
      PS.S.benchmarks = r.benchmarks;
      PS.pages.feed();
    });

    main.querySelector('#bmAutoTearBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = '自动转写拆解中…';
      try {
        const r = await PS.api('POST', '/api/benchmarks/auto-teardown?days=7&limit=5', {});
        PS.S.benchmarks = r.benchmarks;
        if (!r.candidates) {
          PS.toast('近 7 天新发布对标均已拆解完成（无新增待拆） ✓', 'good');
        } else {
          PS.toast(`已自动转写并拆解 ${r.processedCount}/${r.candidates} 条近 7 天新片 ✓`, r.processedCount ? 'good' : 'warn');
        }
        PS.pages.feed();
      } catch (err) {
        btn.disabled = false; btn.textContent = '⚡ 自动拆解近 7 天新片';
        PS.toast(err.message || '自动拆解失败', 'warn');
      }
    });

    main.querySelector('#bmSyncAllBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = '全量抓取中…';
      try {
        const r = await PS.api('POST', '/api/benchmarks/sync-all?force=true', {});
        PS.S.benchmarks = r.benchmarks;
        PS.toast(`已同步 ${r.synced}/${r.checked} 个账号，入库 ${r.fetchedTotal} 条作品${r.viralHits?.length ? `（发现 ${r.viralHits.length} 条 3× 爆款！）` : ''} ✓`, 'good');
        PS.pages.feed();
      } catch (err) {
        btn.disabled = false; btn.textContent = '🔄 更新全部对标';
        PS.toast(err.message || '批量抓取失败', 'warn');
      }
    });

    main.querySelector('#bmAddAccBtn').onclick = () => {
      let resolvedCache = null;
      PS.modal({
        title: '添加对标 / 老师账号（支持主页链接或单条视频自动反查作者）',
        wide: true,
        body: `<div class="stack">
          <div class="callout-warm" style="font-size:13px;line-height:1.6">
            <b>Topic Studio 同款智能识别：</b>直接粘贴抖音/小红书/B 站/YouTube/X 的<b>主页链接、手机整段分享口令，或任意一条视频链接</b>，自动识别作者 Profile 并纳入每日追踪。
          </div>
          <div class="row" style="gap:8px;align-items:flex-end">
            <div class="grow">
              <label class="sub" style="display:block;margin-bottom:4px">主页链接 / 分享口令 / 单条视频链接</label>
              <input type="text" id="baInput" placeholder="https://www.douyin.com/video/... 或 https://v.douyin.com/... 或 @username">
            </div>
            <button type="button" class="btn" id="baResolveBtn" style="height:36px">自动识别作者</button>
          </div>
          <div id="baResolvedBox" class="sub" style="font-size:12px"></div>
          <div class="row" style="gap:10px;flex-wrap:wrap">
            <div class="grow" style="min-width:160px">
              <label class="sub" style="display:block;margin-bottom:4px">博主昵称（识别后可微调）</label>
              <input type="text" id="baName" placeholder="自动识别或手动填写">
            </div>
            <div style="min-width:120px">
              <label class="sub" style="display:block;margin-bottom:4px">平台</label>
              <select id="baPlat"><option value="douyin">抖音</option><option value="bilibili">B 站</option><option value="youtube">YouTube</option><option value="xhs">小红书</option><option value="x">X</option></select>
            </div>
            <div style="min-width:120px">
              <label class="sub" style="display:block;margin-bottom:4px">账号角色</label>
              <select id="baKind"><option value="benchmark">对标账号</option><option value="teacher">老师账号</option></select>
            </div>
          </div>
        </div>`,
        foot: `<button class="btn" data-close>取消</button><button class="btn primary" id="baSave">添加并每日追踪</button>`,
        onOpen(mb, close) {
          const runResolve = async () => {
            const raw = mb.querySelector('#baInput').value.trim();
            if (!raw) return PS.toast('请先粘贴主页或视频链接', 'warn');
            const btn = mb.querySelector('#baResolveBtn');
            const box = mb.querySelector('#baResolvedBox');
            btn.disabled = true; btn.textContent = '识别中…';
            box.textContent = '正在展开短链 / 反查作者 Profile…';
            try {
              const r = await PS.api('POST', '/api/benchmarks/accounts/resolve', { input: raw });
              resolvedCache = r;
              if (r.name && !mb.querySelector('#baName').value.trim()) mb.querySelector('#baName').value = r.name;
              if (r.platform) mb.querySelector('#baPlat').value = r.platform;
              box.innerHTML = `<span class="pill good" style="font-size:11px">✓ 已识别${r.fromVideo ? '（从视频自动反查作者）' : ''}</span> <code class="mono" style="font-size:11.5px">${PS.esc(r.url)}</code>`;
            } catch (err) {
              resolvedCache = null;
              box.innerHTML = `<span style="color:var(--warn)">${PS.esc(err.message || '识别失败')}</span>`;
            } finally {
              btn.disabled = false; btn.textContent = '自动识别作者';
            }
          };
          mb.querySelector('#baResolveBtn').onclick = runResolve;
          mb.querySelector('#baSave').onclick = async e => {
            const btn = e.currentTarget;
            const raw = mb.querySelector('#baInput').value.trim();
            const name = mb.querySelector('#baName').value.trim();
            const platform = mb.querySelector('#baPlat').value;
            const kind = mb.querySelector('#baKind').value;
            if (!raw) return PS.toast('请粘贴主页链接或单条视频链接', 'warn');
            btn.disabled = true; btn.textContent = '识别并保存中…';
            try {
              const r = await PS.api('POST', '/api/benchmarks/accounts', {
                input: resolvedCache?.url || raw,
                url: resolvedCache?.url || raw,
                name: name || resolvedCache?.name || '',
                platform: platform || resolvedCache?.platform || '',
                kind,
                followers: resolvedCache?.followers || 0,
              });
              PS.S.benchmarks = r.benchmarks;
              close();
              PS.toast(`已添加${kind === 'teacher' ? '老师' : '对标'}账号「${r.account.name}」并加入每日追踪 ✓`, 'good');
              PS.pages.feed();
            } catch (err) {
              btn.disabled = false; btn.textContent = '添加并每日追踪';
              PS.toast(err.message || '添加失败', 'warn');
            }
          };
        },
      });
    };

    main.querySelector('#bmUrlTearBtn').onclick = () => {
      PS.modal({
        title: '粘贴任意视频链接 → 自动抓字幕 + 7 角度拆解',
        wide: true,
        body: `<div class="stack">
          <div class="callout-warm" style="font-size:13px">支持 YouTube / B 站 / 抖音 / X 链接：本机 <code>yt-dlp</code> 自动拉字幕（无字幕时自动走本机 Whisper 转写），再按当前拆解模式生成完整报告。</div>
          <div><label class="sub" style="display:block;margin-bottom:4px">视频链接</label><input type="url" id="urlTearIn" placeholder="https://www.youtube.com/watch?v=... 或 https://www.bilibili.com/video/..."></div>
          <div><label class="sub" style="display:block;margin-bottom:4px">拆解模式</label>
            <select id="urlTearMode">${TEARDOWN_MODES.map(m => `<option value="${m.id}" ${m.id === tdMode ? 'selected' : ''}>${m.label}</option>`).join('')}</select>
          </div>
        </div>`,
        foot: `<button class="btn" data-close>取消</button><button class="btn primary" id="urlTearRun">抓取字幕并拆解</button>`,
        onOpen(mb, close) {
          mb.querySelector('#urlTearRun').onclick = async e => {
            const url = mb.querySelector('#urlTearIn').value.trim();
            if (!url) return PS.toast('请先粘贴视频链接', 'warn');
            const pickedMode = mb.querySelector('#urlTearMode').value;
            e.currentTarget.disabled = true; e.currentTarget.textContent = '抓取字幕 & AI 拆解中…';
            try {
              const r = await PS.api('POST', '/api/benchmarks/from-url', {
                url,
                mode: pickedMode,
                modules: pickedMode === 'custom' ? tdModules : null,
                custom_prompt: pickedMode === 'custom' ? tdCustom : '',
              });
              PS.S.benchmarks = r.benchmarks;
              bmSelId = r.id;
              bmDetailCache.set(r.id, {
                id: r.id, kind: 'db', title: r.fetched?.title || url, author: r.fetched?.author || 'AI 拆解',
                platform: 'youtube', url, published: new Date().toISOString().slice(0, 10),
                likes: 0, multiple: 0, mainline: r.mainline, whyHit: r.whyHit, body: r.body, structured: r.structured,
              });
              close();
              PS.toast(`已从链接抓字幕并完成 ${r.mode} 拆解 ✓`, 'good');
              PS.pages.feed();
            } catch (err) {
              PS.toast(err.message || '链接抓取或拆解失败', 'warn');
              e.currentTarget.disabled = false; e.currentTarget.textContent = '抓取字幕并拆解';
            }
          };
        },
      });
    };

    main.querySelector('#bmNewTearBtn').onclick = () => {
      PS.modal({
        title: '用本机 Agent / API 拆解一条新爆款视频',
        wide: true,
        body: `<div class="stack">
          <div><label class="sub" style="display:block;margin-bottom:4px">视频标题</label><input type="text" id="ntTitle" placeholder="输入爆款视频标题"></div>
          <div class="sys-2col">
            <div><label class="sub" style="display:block;margin-bottom:4px">作者</label><input type="text" id="ntAuthor" placeholder="博主名称"></div>
            <div><label class="sub" style="display:block;margin-bottom:4px">拆解模式</label>
              <select id="ntMode">${TEARDOWN_MODES.map(m => `<option value="${m.id}" ${m.id === tdMode ? 'selected' : ''}>${m.label}</option>`).join('')}</select>
            </div>
          </div>
          <div><label class="sub" style="display:block;margin-bottom:4px">原视频链接（可选）</label><input type="url" id="ntUrl" placeholder="https://..."></div>
          <div><label class="sub" style="display:block;margin-bottom:4px">逐字稿或内容摘录（贴得越全拆得越准）</label><textarea id="ntBody" rows="7" placeholder="把口播逐字稿或视频内容粘贴到这里…"></textarea></div>
        </div>`,
        foot: `<button class="btn" data-close>取消</button><button class="btn primary" id="ntRun">开始 AI 拆解</button>`,
        onOpen(mb, close) {
          mb.querySelector('#ntRun').onclick = async e => {
            const title = mb.querySelector('#ntTitle').value.trim();
            if (!title) return PS.toast('先填视频标题', 'warn');
            const pickedMode = mb.querySelector('#ntMode').value;
            e.currentTarget.disabled = true; e.currentTarget.textContent = 'AI 拆解中…';
            try {
              const r = await PS.api('POST', '/api/benchmarks/teardown', {
                title,
                author: mb.querySelector('#ntAuthor').value.trim(),
                url: mb.querySelector('#ntUrl').value.trim(),
                transcript: mb.querySelector('#ntBody').value.trim(),
                mode: pickedMode,
                modules: pickedMode === 'custom' ? tdModules : null,
                custom_prompt: pickedMode === 'custom' ? tdCustom : '',
              });
              PS.S.benchmarks = r.benchmarks;
              bmSelId = r.id;
              bmDetailCache.set(r.id, {
                id: r.id, kind: 'db', title, author: mb.querySelector('#ntAuthor').value.trim() || 'AI 拆解',
                platform: 'douyin', url: mb.querySelector('#ntUrl').value.trim(), published: new Date().toISOString().slice(0, 10),
                likes: 0, multiple: 0, mainline: r.mainline, whyHit: r.whyHit, body: r.body, structured: r.structured,
              });
              close();
              PS.toast(`拆解完成（${r.backend}/${r.model} · ${r.mode}）✓`, 'good');
              PS.pages.feed();
            } catch (err) {
              PS.toast(err.message || '拆解失败', 'warn');
              e.currentTarget.disabled = false; e.currentTarget.textContent = '开始 AI 拆解';
            }
          };
        },
      });
    };

    if (activeBasic && !cached) openBm(activeBasic.id);
    else bindReaderBtns(curDetail);
  };

  PS.pages.chai = function () { return PS.pages.feed(); };

  // ==================== 视觉素材库（四大类：图片 / 视频动效 / 做视频 / 视频案例） ====================
  let matKind = 'image';
  let matCat = '';
  let matQ = '';
  let matTopic = '';
  let matOffset = 0;
  let matDensity = localStorage.getItem('ps:matDensity') || 'compact';
  const MAT_PAGE_SIZE = 72;

  PS.pages.materials = async function (sub) {
    if (['image', 'motion', 'video', 'cases'].includes(sub)) {
      if (matKind !== sub) { matKind = sub; matCat = ''; matOffset = 0; }
    }
    let data = PS.S.materials;
    try {
      data = await PS.api('GET', `/api/materials?kind=${encodeURIComponent(matKind)}&cat=${encodeURIComponent(matCat)}&q=${encodeURIComponent(matQ)}&offset=${matOffset}&limit=${MAT_PAGE_SIZE}`);
      PS.S.materials = data;
    } catch (e) {}
    data = data || { kind: matKind, counts: { image: 0, motion: 0, video: 0, cases: 0, all: 0 }, total: 0, offset: 0, limit: MAT_PAGE_SIZE, hasMore: false, categories: [], items: [] };
    const counts = data.counts || { image: 0, motion: 0, video: 0, cases: 0, all: 0 };
    const totalAll = counts.all || (counts.image + counts.motion + counts.video + (counts.cases || 0));
    const fillVar = txt => {
      if (!matTopic.trim()) return txt || '';
      return String(txt || '').replace(/\{topic\}|\{script\}/g, matTopic.trim());
    };
    const gridCls = matDensity === 'ultra' ? 'mat-grid ultra' : matDensity === 'large' ? 'mat-grid large' : 'mat-grid';
    const pageNow = Math.floor((data.offset || 0) / MAT_PAGE_SIZE) + 1;
    const pageTotal = Math.max(1, Math.ceil((data.total || 0) / MAT_PAGE_SIZE));

    const main = PS.shell('materials', [['剪辑工作台', '#cut'], ['视觉素材库', '#materials']], `
      <div class="ph">
        <div>
          <h1>视觉素材库（共 ${totalAll.toLocaleString()} 款）</h1>
          <p>四大类全量即拿即用：图片风格（${counts.image}）、视频动效与场景卡（${counts.motion}）、做视频模板（${counts.video}，悬停播样片）、真实爆款案例（${(counts.cases || 0).toLocaleString()}）。</p>
        </div>
        <div class="acts">
          <div class="seg" style="flex-wrap:wrap">
            <button class="${matKind === 'image' ? 'on' : ''}" data-mk="image">图片 (${counts.image})</button>
            <button class="${matKind === 'motion' ? 'on' : ''}" data-mk="motion">视频动效 (${counts.motion})</button>
            <button class="${matKind === 'video' ? 'on' : ''}" data-mk="video">做视频 (${counts.video})</button>
            <button class="${matKind === 'cases' ? 'on' : ''}" data-mk="cases">视频案例 (${(counts.cases || 0).toLocaleString()})</button>
          </div>
        </div>
      </div>

      <div class="card row" style="padding:9px 12px;flex-wrap:wrap;gap:8px">
        <input type="search" id="matSearch" value="${PS.esc(matQ)}" placeholder="搜索风格名、作者、模型或关键词…" style="max-width:220px">
        <input type="text" id="matTopicIn" value="${PS.esc(matTopic)}" placeholder="填入你的主题（自动替换提示词里的 {topic} / {script}）" class="grow" style="min-width:200px">
        <div class="seg" id="matDensitySeg" title="切换每行缩略图密度">
          <button type="button" class="${matDensity === 'ultra' ? 'on' : ''}" data-md="ultra">极密</button>
          <button type="button" class="${matDensity === 'compact' ? 'on' : ''}" data-md="compact">紧凑</button>
          <button type="button" class="${matDensity === 'large' ? 'on' : ''}" data-md="large">大图</button>
        </div>
        <span class="sub" style="font-size:12px;white-space:nowrap">命中 ${data.total.toLocaleString()} 款 · ${pageNow}/${pageTotal} 页</span>
      </div>

      <div class="row" style="flex-wrap:wrap;gap:5px">
        <button class="pill ${!matCat ? 'accent' : ''}" data-mc="" style="cursor:pointer;border:0">全部</button>
        ${(data.categories || []).slice(0, 24).map(c => `<button class="pill ${matCat === c.name ? 'accent' : ''}" data-mc="${PS.esc(c.name)}" style="cursor:pointer;border:0">${PS.esc(c.name)} ${c.count}</button>`).join('')}
      </div>

      <div class="${gridCls}">
        ${(data.items || []).map((it, idx) => {
          const mediaHtml = it.video
            ? `<video src="${PS.esc(it.video)}${it.preview ? '' : '#t=0.5'}" ${it.preview ? `poster="${PS.esc(it.preview)}" preload="none"` : 'preload="metadata"'} muted loop playsinline onmouseover="this.play().catch(()=>{})" onmouseout="this.pause()"></video><span class="mat-play" aria-hidden="true">▶</span>`
            : it.preview
              ? `<img src="${PS.esc(it.preview)}" alt="${PS.esc(it.name)}" loading="lazy">`
              : `<div class="mat-media-empty"><b>${PS.esc(it.name)}</b><span style="font-size:10px;opacity:.72">${PS.esc(it.en || it.cat)}</span></div>`;
          return `<article class="mat-card">
            <div class="mat-media" data-mview="${idx}" title="点击查看大图 / 播放完整样片">
              ${mediaHtml}
              <span class="mat-cat-badge">${PS.esc(it.cat)}</span>
            </div>
            <div class="mat-body">
              <div class="mat-name clip1" data-mview="${idx}" title="${PS.esc(it.name + (it.en ? ' · ' + it.en : ''))}">${PS.esc(it.name)}</div>
              <p class="mat-sum clip1" title="${PS.esc(it.sum || it.fit || '')}">${PS.esc(it.sum || it.fit || it.en || '')}</p>
              <div class="mat-acts">
                <button class="btn primary s grow" data-mcopy="${idx}">复制提示词</button>
                <button class="btn s" data-mview="${idx}">详情</button>
                ${it.url ? `<a class="btn s" href="${PS.esc(it.url)}" target="_blank" rel="noopener" title="打开原帖/仓库">↗</a>` : ''}
              </div>
            </div>
          </article>`;
        }).join('') || '<div class="card sub">没有匹配的素材，换个关键词试试。</div>'}
      </div>

      ${data.total > MAT_PAGE_SIZE ? `<div class="row" style="justify-content:center;gap:10px;padding:10px 0">
        <button class="btn s" id="matPrev" ${matOffset <= 0 ? 'disabled' : ''}>‹ 上一页</button>
        <span class="sub">第 ${pageNow} / ${pageTotal} 页（共 ${data.total.toLocaleString()} 款）</span>
        <button class="btn s" id="matNext" ${!data.hasMore ? 'disabled' : ''}>下一页 ›</button>
      </div>` : ''}
    `);

    main.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => { matKind = b.dataset.mk; matCat = ''; matOffset = 0; PS.pages.materials(matKind); });
    main.querySelectorAll('[data-mc]').forEach(b => b.onclick = () => { matCat = b.dataset.mc; matOffset = 0; PS.pages.materials(matKind); });
    main.querySelectorAll('[data-md]').forEach(b => b.onclick = () => {
      matDensity = b.dataset.md;
      try { localStorage.setItem('ps:matDensity', matDensity); } catch (_) {}
      PS.pages.materials(matKind);
    });
    main.querySelector('#matSearch').onkeydown = e => { if (e.key === 'Enter') { matQ = e.target.value; matOffset = 0; PS.pages.materials(matKind); } };
    main.querySelector('#matPrev')?.addEventListener('click', () => { matOffset = Math.max(0, matOffset - MAT_PAGE_SIZE); PS.pages.materials(matKind); });
    main.querySelector('#matNext')?.addEventListener('click', () => { if (data.hasMore) { matOffset += MAT_PAGE_SIZE; PS.pages.materials(matKind); } });
    main.querySelector('#matTopicIn').oninput = e => { matTopic = e.target.value; };
    main.querySelectorAll('[data-mcopy]').forEach(b => b.onclick = () => {
      const it = (data.items || [])[+b.dataset.mcopy];
      if (!it) return;
      navigator.clipboard?.writeText(fillVar(it.prompt || it.sum));
      PS.toast(`已复制「${it.name}」提示词 ✓`, 'good');
    });
    main.querySelectorAll('[data-mview]').forEach(b => b.onclick = () => {
      const it = (data.items || [])[+b.dataset.mview];
      if (!it) return;
      PS.modal({
        title: `${it.name}${it.en ? ' · ' + it.en : ''}`,
        wide: true,
        body: `<div class="stack">
          ${it.video ? `<video src="${PS.esc(it.video)}" controls autoplay loop muted style="width:100%;max-height:320px;border-radius:10px;background:#111"></video>`
            : it.preview ? `<img src="${PS.esc(it.preview)}" style="width:100%;max-height:360px;object-fit:contain;border-radius:10px;background:var(--sunk)">` : ''}
          <p class="m0">${PS.esc(it.sum || '')}</p>
          ${it.fit ? `<div class="callout-warm"><b>适用场景：</b>${PS.esc(it.fit)}</div>` : ''}
          <div><label class="sub" style="display:block;margin-bottom:4px">提示词 / 导演规范</label><pre class="codebox">${PS.esc(fillVar(it.prompt || it.sum))}</pre></div>
        </div>`,
        foot: `<button class="btn primary" id="mCopyModal">复制提示词</button><button class="btn" data-close>关闭</button>`,
        onOpen(mb) {
          mb.querySelector('#mCopyModal').onclick = () => {
            navigator.clipboard?.writeText(fillVar(it.prompt || it.sum));
            PS.toast('已复制到剪贴板 ✓', 'good');
          };
        },
      });
    });
  };

  // ==================== 选题 · 写：选题池（#pool） → 骨架/写稿（#write） → 审稿（#audit） ====================
  PS.pages.pool = function () {
    const alive = PS.S.topics.filter(t => !t.trash);
    const readyToShoot = alive.filter(t => !!t.final_at);
    const drafts = alive.filter(t => !t.final_at);
    const trashed = PS.S.topics.filter(t => t.trash);

    const main = PS.shell('pool', [['选题工作台', '#source'], ['选题与写稿', '#pool']], `
      <div class="ph">
        <div>
          <h1>选题与写稿</h1>
          <p>每条视频就是一个产品（Item）：在这里立项写稿、审稿定稿；定稿后一键送去「开拍与剪辑」，不让半成品乱堆积。</p>
        </div>
      </div>

      <div class="card">
        <form class="row" id="quickAdd">
          <input type="text" id="qaInput" class="grow" placeholder="有新选题？写一句题目直接立项进入生产线…">
          <button class="btn primary" type="submit">+ 立项开写</button>
        </form>
      </div>

      ${readyToShoot.length ? `<div class="stack tight">
        <div class="row" style="padding:2px 2px">
          <b style="font-size:13.5px">已定稿 · 待开拍（${readyToShoot.length}）</b>
          <span class="sub" style="font-size:12px">稿子已经敲定，随时照着提词器拍完导入剪辑</span>
        </div>
        ${readyToShoot.map(t => `<div class="card row" style="padding:13px 16px;gap:10px">
          <span class="pill good">已定稿</span>
          <div class="min0 grow">
            <b style="font-size:14.5px">${PS.esc(t.title)}</b>
            <div class="sub" style="margin-top:2px">定稿于 ${PS.esc((t.final_at || t.updated || '').slice(0, 16).replace('T', ' '))}</div>
          </div>
          <button class="btn s" data-open-topic="${t.id}">看稿 / 微调</button>
          <button class="btn primary s" data-shoot-topic="${t.id}">去开拍 / 剪辑 ›</button>
          <button class="btn ghost s" data-trash="${t.id}" title="不做了，移出生产线">${PS.icon('trash', 'sm')}</button>
        </div>`).join('')}
      </div>` : ''}

      <div class="stack tight">
        <div class="row" style="padding:2px 2px">
          <b style="font-size:13.5px">草稿中 · 待写 / 待审（${drafts.length}）</b>
          <span class="sub" style="font-size:12px">点进去完成「写稿 → 三路审稿 → 定稿」</span>
        </div>
        ${drafts.length ? drafts.map(t => `<div class="card row" style="padding:13px 16px;gap:10px">
          <span class="pill info">${PS.esc(t.stage || '写稿')}</span>
          <div class="min0 grow">
            <b style="font-size:14.5px">${PS.esc(t.title)}</b>
            <div class="sub" style="margin-top:2px">选题分 ${t.score}/15 · ${PS.esc(t.updated)}</div>
          </div>
          <button class="btn primary s" data-open-topic="${t.id}">继续写稿 ›</button>
          <button class="btn ghost s" data-trash="${t.id}" title="不做了，移出生产线">${PS.icon('trash', 'sm')}</button>
        </div>`).join('') : '<div class="card sub" style="padding:18px;text-align:center">当前没有进行中的草稿，上方输入一句话或在「日报 · 对标」里点「+ 加入选题」即可立项。</div>'}
      </div>

      ${trashed.length ? `<details class="sub"><summary>已移出 / 归档（${trashed.length} 条）</summary>
        <div class="stack tight" style="margin-top:8px">${trashed.map(t => `<div class="row card" style="padding:10px 14px"><span class="grow">${PS.esc(t.title)}</span><button class="btn s" data-res="${t.id}">恢复到草稿</button></div>`).join('')}</div>
      </details>` : ''}
    `, 'narrow');

    main.querySelector('#quickAdd').onsubmit = async e => {
      e.preventDefault();
      const v = main.querySelector('#qaInput').value.trim();
      if (!v) return;
      let created = null;
      try {
        created = await PS.api('POST', '/api/topics', { title: v, source_ref: '手动添加' });
        PS.S.topics.unshift(created);
      } catch {
        created = { id: Date.now(), title: v, stage: '写', score: 13, updated: '刚刚', trash: false };
        PS.S.topics.unshift(created);
      }
      PS.save();
      PS.toast('已立项，直接进入写稿工位 ✓', 'good');
      if (created?.id) {
        PS.selectTopicForWrite(created.id);
        location.hash = `#write/${created.id}`;
      } else {
        PS.pages.pool();
      }
    };
    main.querySelectorAll('[data-open-topic]').forEach(b => b.onclick = () => {
      const id = +b.dataset.openTopic;
      PS.selectTopicForWrite(id);
      location.hash = `#write/${id}`;
    });
    main.querySelectorAll('[data-shoot-topic]').forEach(b => b.onclick = async () => {
      const t = PS.selectTopicForWrite(+b.dataset.shootTopic);
      if (t && PS.S.cutProject) {
        const titleChanged = (PS.S.cutProject.title || '').trim() !== (t.title || '').trim();
        if (PS.S.cutProject.id) {
          const updated = await PS.api('PATCH', `/api/cut/${PS.S.cutProject.id}`, titleChanged ? { topic_id: t.id, title: t.title, mode: 'agent', reset_media: true } : { topic_id: t.id, title: t.title }).catch(() => null);
          if (updated) PS.S.cutProject = { ...PS.S.cutProject, ...updated };
        }
        if (titleChanged) {
          PS.S.cutProject.title = t.title;
          PS.S.cutProject.sourceFile = '';
          PS.S.cutProject.lines = [];
          PS.S.cutProject.shots = [];
          PS.S.cutProject.outputPath = '';
          PS.S.cutProject.videoInfo = null;
          PS.S.cutProject.hasRealTranscript = false;
        }
        PS.save();
      }
      cutStep = 'import';
      location.hash = '#cut/import';
    });
    main.querySelectorAll('[data-trash]').forEach(b => b.onclick = async () => {
      const id = +b.dataset.trash;
      const h = PS.S.topics.find(x => x.id === id);
      if (h) h.trash = true;
      await PS.api('POST', '/api/lifecycle/archive', { kind: 'topic', id, action: 'drop' }).catch(() =>
        PS.api('PATCH', `/api/topics/${id}`, { trash: true }).catch(() => {})
      );
      PS.save(); PS.pages.pool();
    });
    main.querySelectorAll('[data-res]').forEach(b => b.onclick = async () => {
      const id = +b.dataset.res;
      const h = PS.S.topics.find(x => x.id === id);
      if (h) h.trash = false;
      PS.api('PATCH', `/api/topics/${id}`, { trash: false }).catch(() => {});
      PS.save(); PS.pages.pool();
    });
  };

  PS.selectTopicForWrite = function (id) {
    const t = PS.S.topics.find(x => x.id === +id);
    if (!t) return null;
    PS.S.activeTopicId = t.id;
    PS.S.script.id = t.id;
    PS.S.script.title = t.title || '';
    PS.S.script.body = t.body || '';
    PS.S.script.audit = (t.audit && Array.isArray(t.audit.revised))
      ? t.audit
      : { value: '', resonance: '', rhythm: '', revised: [] };
    PS.S.cutProject.hooks = Array.isArray(t.hooks) ? [...t.hooks] : [];
    PS.S.cutProject.pickedHook = Number(t.picked_hook || 0);
    PS.save();
    return t;
  };

  PS.pages.write = function (subId) {
    if (subId && +subId !== PS.S.activeTopicId) {
      PS.selectTopicForWrite(+subId);
    } else if (PS.S.activeTopicId) {
      const t = PS.S.topics.find(x => x.id === PS.S.activeTopicId);
      if (t && PS.S.script.id !== t.id) PS.selectTopicForWrite(t.id);
    }
    const sc = PS.S.script;
    const cp = PS.S.cutProject;
    const chars = (sc.body || '').replace(/\s/g, '').length;

    const main = PS.shell('write', [['选题工作台', '#source'], ['选题与写稿', '#pool'], ['写稿', '#write']], `
      ${PS.itemPipelineBar('write', sc.title)}
      <div class="ph">
        <div>
          <h1>骨架与口播稿</h1>
          <p>${chars} 字 · 预计口播 ${Math.max(1, Math.round(chars / 250))} 分钟 · 本机 AI：<b>${PS.esc(PS.S.settings.aiBackend)} / ${PS.esc(PS.S.settings.aiModel || 'default')}</b></p>
        </div>
        <div class="acts">
          <button class="btn" id="aiHooksBtn">${PS.icon('spark', 'sm')}用本机 AI 重写钩子</button>
          <button class="btn" id="openSaid">插入「我说过的话」</button>
        </div>
      </div>

      <div class="card stack">
        <b style="font-size:14px">① 挑一个开头钩子（单选）</b>
        <div class="stack tight">
          ${(cp.hooks || []).length ? cp.hooks.map((h, i) => `<label class="hook-opt ${cp.pickedHook === i ? 'on' : ''}">
            <input type="radio" name="hk" value="${i}" ${cp.pickedHook === i ? 'checked' : ''}>
            <span style="font-size:13.5px">${PS.esc(h)}</span>
          </label>`).join('') : '<div class="sub" style="font-size:12.5px">还没有开头钩子，点右上角「用本机 AI 重写钩子」一键生成 4 条。</div>'}
        </div>
      </div>

      <div class="card stack">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <b style="font-size:14px">② 口播全文</b>
          <span class="grow"></span>
          <button class="btn s" id="aiDraftBtn">${PS.icon('spark', 'sm')}AI 一键扩写口播初稿</button>
          <button class="link-muted" id="openPrompter">打开提词器</button>
        </div>
        <input type="text" id="scTitle" value="${PS.esc(sc.title)}" style="font-weight:700" placeholder="输入本期选题标题…">
        <textarea class="script-ed" id="scBody" placeholder="在这里写口播正文，或点上方「AI 一键扩写口播初稿」自动生成…">${PS.esc(sc.body)}</textarea>
        <div class="row">
          <button class="btn" id="saveSc">保存草稿</button>
          <span class="grow"></span>
          <button class="btn primary" id="goAuditBtn">去审稿（三路诊断） ›</button>
        </div>
      </div>
    `, 'narrow');

    const persistDraft = async (silent = false) => {
      sc.title = main.querySelector('#scTitle').value.trim();
      sc.body = main.querySelector('#scBody').value;
      if (PS.S.activeTopicId) {
        const curT = PS.S.topics.find(x => x.id === PS.S.activeTopicId);
        if (curT) { curT.title = sc.title; curT.body = sc.body; curT.picked_hook = cp.pickedHook; curT.hooks = [...(cp.hooks || [])]; }
        await PS.api('PATCH', `/api/topics/${PS.S.activeTopicId}`, { title: sc.title, body: sc.body, picked_hook: cp.pickedHook }).catch(() => {});
      }
      PS.save();
      if (!silent) PS.toast('草稿已写入本地 SQLite', 'good');
    };

    main.querySelectorAll('input[name="hk"]').forEach(r => r.onchange = () => {
      cp.pickedHook = +r.value;
      PS.save();
      PS.pages.write();
    });
    main.querySelector('#saveSc').onclick = () => persistDraft(false);
    main.querySelector('#goAuditBtn').onclick = async () => {
      await persistDraft(true);
      location.hash = '#audit';
    };
    main.querySelector('#aiDraftBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const old = btn.innerHTML;
      const curTitle = main.querySelector('#scTitle').value.trim();
      const curBody = main.querySelector('#scBody').value;
      if (!curTitle) return PS.toast('请先填选题标题再扩写', 'warn');
      btn.disabled = true; btn.textContent = 'AI 扩写初稿中…';
      try {
        const res = await PS.api('POST', '/api/ai/draft', { topic_id: PS.S.activeTopicId, title: curTitle, body: curBody });
        if (res.body) {
          sc.title = curTitle; sc.body = res.body;
          const curT = PS.S.topics.find(x => x.id === PS.S.activeTopicId);
          if (curT) { curT.title = curTitle; curT.body = res.body; }
          PS.save();
          PS.toast(`已由 ${res.backend}/${res.model} 扩写完整口播初稿 ✓`, 'good');
          PS.pages.write(PS.S.activeTopicId);
        }
      } catch (err) {
        PS.toast(err.message || '扩写失败', 'warn');
        btn.disabled = false; btn.innerHTML = old;
      }
    });
    main.querySelector('#aiHooksBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = '本机 AI 生成中…';
      try {
        const curTitle = main.querySelector('#scTitle').value;
        const curBody = main.querySelector('#scBody').value;
        sc.title = curTitle; sc.body = curBody;
        const res = await PS.api('POST', '/api/ai/hooks', { topic_id: PS.S.activeTopicId, title: curTitle, body: curBody });
        if (res.hooks?.length) {
          cp.hooks = res.hooks; cp.pickedHook = 0;
          const curT = PS.S.topics.find(x => x.id === PS.S.activeTopicId);
          if (curT) { curT.title = curTitle; curT.body = curBody; curT.hooks = [...res.hooks]; curT.picked_hook = 0; }
          PS.save(); PS.toast(`本机 ${res.backend}/${res.model} 已生成 ${res.hooks.length} 条钩子`, 'good'); PS.pages.write(PS.S.activeTopicId);
        }
      } catch (err) {
        PS.toast(err.message, 'warn');
        btn.disabled = false; btn.textContent = '用本机 AI 重写钩子';
      }
    });
    main.querySelector('#openSaid').onclick = () => {
      PS.modal({
        title: '从「我说过的话」挑一句真话插进去',
        body: `<div class="stack tight">${PS.S.said.filter(x => !x.muted).map(x => `<div class="row" style="padding:10px 12px;background:var(--sunk);border-radius:9px"><span class="grow">${PS.esc(x.text)}</span><button class="btn primary s" data-ins="${x.id}">插入</button></div>`).join('')}</div>`,
        onOpen(m, close) {
          m.querySelectorAll('[data-ins]').forEach(b => b.onclick = () => {
            const it = PS.S.said.find(x => x.id === +b.dataset.ins);
            sc.body = sc.body.trim() + '\n\n' + it.text;
            PS.save();
            close();
            PS.toast('已插入口播稿', 'good');
            PS.pages.write();
          });
        },
      });
    };
    main.querySelector('#openPrompter').onclick = () => {
      PS.modal({
        title: '全屏提词器', wide: true,
        body: `<div class="prompter-screen">${PS.esc(sc.body).replace(/\n/g, '<br><br>')}</div>`,
        foot: `<button class="btn primary" data-close>关闭</button>`,
      });
    };
  };

  PS.pages.audit = function () {
    const sc = PS.S.script || { title: '', body: '', audit: {} };
    const au = (sc.audit && typeof sc.audit === 'object') ? sc.audit : {};
    const revised = Array.isArray(au.revised) ? au.revised : [];
    const valTxt = au.value || '';
    const resTxt = au.resonance || au.resonate || '';
    const rhyTxt = au.rhythm || au.pace || '';
    const hasAudit = Boolean(revised.length || valTxt || resTxt || rhyTxt);
    const chars = (sc.body || '').replace(/\s/g, '').length;
    const tagCls = { '新': 'tag-new', '改': 'tag-edit', '待填': 'tag-todo' };

    const main = PS.shell('audit', [['选题工作台', '#source'], ['选题与写稿', '#pool'], ['审稿 · 改写', '#audit']], `
      ${PS.itemPipelineBar('audit', sc.title)}
      <div class="ph">
        <div>
          <h1>改写 · 审稿单</h1>
          <p>三路并行诊断（价值 · 共鸣 · 节奏） · 当前稿件：<b>${PS.esc(sc.title || '未命名选题')}</b>（${chars} 字）</p>
        </div>
        <div class="acts">
          <button class="btn ${hasAudit ? '' : 'primary'}" id="runAiAudit">${PS.icon('spark', 'sm')}${hasAudit ? '本机 AI 重审' : '开始三路诊断'}</button>
          <a class="btn" href="#write">自己改</a>
          ${revised.length ? '<button class="btn primary" id="acceptAll">一键接受改写</button>' : ''}
        </div>
      </div>

      ${hasAudit ? `
        <div class="card stack tight">
          <div class="callout-warm">
            <b>价值：</b>${PS.esc(valTxt || '–')}<br>
            <b>共鸣：</b>${PS.esc(resTxt || '–')}<br>
            <b>节奏：</b>${PS.esc(rhyTxt || '–')}
          </div>
        </div>

        <div class="card stack">
          ${revised.length ? revised.map(p => `<div style="line-height:1.85;font-size:14.5px;padding:8px 12px;border-radius:8px;background:${p.tag === '待填' ? 'var(--hot-soft)' : 'transparent'}">
            ${p.tag && p.tag !== '留' ? `<span class="${tagCls[p.tag] || ''}">【${PS.esc(p.tag)}】</span>` : ''}${PS.esc(p.text || '')}
          </div>`).join('') : '<div class="sub">本次审稿未返回逐段改写建议，点右上角「本机 AI 重审」再试。</div>'}
        </div>
      ` : `
        <div class="card stack" style="padding:26px 24px">
          <b style="font-size:15.5px">这篇口播稿还没跑过三路诊断</b>
          <p class="sub m0" style="line-height:1.6">AI 会从「价值密度 / 情绪共鸣 / 口语节奏」三条线同时挑毛病，并标出每一段是【留】、【改】、【新】还是【待填】。</p>
          ${sc.body ? `<div style="padding:12px 14px;border-radius:10px;background:var(--sunk);font-size:13px;max-height:180px;overflow:auto;white-space:pre-wrap;line-height:1.6">${PS.esc(sc.body.slice(0, 600))}${sc.body.length > 600 ? '…' : ''}</div>` : '<div class="callout-warm">正文还是空的，建议先回「写稿」用 AI 扩写初稿，或者直接贴入你的口播文字后再来审稿。</div>'}
          <div class="row" style="gap:8px;margin-top:4px">
            <button class="btn primary" id="runAiAuditEmpty">${PS.icon('spark', 'sm')}立即运行三路并行诊断</button>
            <a class="btn" href="#write">回写稿页补充正文</a>
          </div>
        </div>
      `}

      <div class="row">
        <a class="link-muted" href="#write">‹ 回到骨架</a>
        <span class="grow"></span>
        <button class="btn primary" id="finalizeBtn">稿子定了 → 进定稿与剪辑台 ›</button>
      </div>
    `, 'narrow');

    const triggerAudit = async btn => {
      if (!(sc.body || '').trim() && !(sc.title || '').trim()) {
        return PS.toast('请先填写标题或口播正文再审稿', 'warn');
      }
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = '三路诊断中…';
      try {
        const res = await PS.api('POST', '/api/ai/audit', { topic_id: PS.S.activeTopicId, title: sc.title, body: sc.body });
        if (res.audit) {
          PS.S.script.audit = res.audit;
          const curT = PS.S.topics.find(x => x.id === PS.S.activeTopicId);
          if (curT) curT.audit = res.audit;
          PS.save();
          PS.toast(`本机 ${res.backend}/${res.model} 三路审稿完成 ✓`, 'good');
          PS.pages.audit();
        }
      } catch (err) {
        PS.toast(err.message || '三路审稿失败', 'warn');
        btn.disabled = false; btn.innerHTML = old;
      }
    };
    main.querySelector('#runAiAudit')?.addEventListener('click', e => triggerAudit(e.currentTarget));
    main.querySelector('#runAiAuditEmpty')?.addEventListener('click', e => triggerAudit(e.currentTarget));
    main.querySelector('#acceptAll')?.addEventListener('click', async () => {
      if (!revised.length) return PS.toast('请先运行三路诊断生成改写稿', 'warn');
      PS.S.script.body = revised.map(p => p.text || '').filter(Boolean).join('\n\n');
      if (PS.S.activeTopicId) {
        const curT = PS.S.topics.find(x => x.id === PS.S.activeTopicId);
        if (curT) curT.body = PS.S.script.body;
        await PS.api('PATCH', `/api/topics/${PS.S.activeTopicId}`, { body: PS.S.script.body }).catch(() => {});
      }
      PS.save();
      PS.toast('已采用改写版本并写入 SQLite ✓', 'good');
      location.hash = '#write';
    });
    main.querySelector('#finalizeBtn').onclick = async () => {
      if (PS.S.activeTopicId) {
        await PS.api('PATCH', `/api/topics/${PS.S.activeTopicId}`, { title: sc.title, body: sc.body, finalize: true }).catch(() => {});
      }
      if (PS.S.cutProject && sc.title) {
        const titleChanged = (PS.S.cutProject.title || '').trim() !== sc.title.trim();
        const patch = titleChanged ? { topic_id: PS.S.activeTopicId || null, title: sc.title, mode: 'agent', reset_media: true } : { topic_id: PS.S.activeTopicId || null, title: sc.title };
        if (PS.S.cutProject.id) {
          const updated = await PS.api('PATCH', `/api/cut/${PS.S.cutProject.id}`, patch).catch(() => null);
          if (updated) PS.S.cutProject = { ...PS.S.cutProject, ...updated };
        }
        if (titleChanged) {
          PS.S.cutProject.title = sc.title;
          PS.S.cutProject.sourceFile = '';
          PS.S.cutProject.lines = [];
          PS.S.cutProject.shots = [];
          PS.S.cutProject.hookIdx = [];
          PS.S.cutProject.dropIdx = [];
          PS.S.cutProject.outputPath = '';
          PS.S.cutProject.videoInfo = null;
          PS.S.cutProject.hasRealTranscript = false;
        }
      }
      cutStep = 'import';
      PS.save();
      PS.toast('稿子已定稿！先打开提词器拍完原片，再在下方导入剪辑 ✓', 'good');
      location.hash = '#cut/import';
    };
  };

  // ==================== 选题 · 定：定稿网格（#scripts） & 定稿详情（#done） ====================
  PS.pages.scripts = function () {
    const main = PS.shell('scripts', [['选题工作台', '#source'], ['定稿', '#scripts']], `
      <div class="ph">
        <div>
          <h1>定稿</h1>
          <p>定好稿的每一篇都在这里，点开就能照着提词器拍，或者直接送进「剪辑工作台」。</p>
        </div>
      </div>
      <div class="grid-3">
        ${PS.S.episodes.map(e => `<a class="card stack tight" href="#done/${e.id}" style="color:var(--ink);text-decoration:none">
          <div class="row"><span class="pill good">定稿了</span><span class="sub">EP${e.episode}</span><span class="grow"></span><span class="sub">${PS.esc(e.finalAt || '今天')}</span></div>
          <b class="clip2" style="font-size:15px">${PS.esc(e.title)}</b>
          <span class="sub">${e.chars} 字 · 约 ${Math.round(e.durationSec / 60)} 分钟</span>
        </a>`).join('')}
      </div>
    `, 'mid');
  };

  PS.pages.done = function (id) {
    const ep = PS.S.episodes.find(e => e.id === +(id || 105)) || PS.S.episodes[0];
    const main = PS.shell('done', [['选题工作台', '#source'], ['定稿', '#scripts'], [`EP${ep.episode}`, `#done/${ep.id}`]], `
      <div class="ph">
        <div>
          <span class="pill good" style="margin-bottom:6px">定稿了 · EP${ep.episode}</span>
          <h1>${PS.esc(ep.title)}</h1>
        </div>
        <div class="acts">
          <button class="btn" id="copyFull">复制全文</button>
          <button class="btn" id="openTp">提词器</button>
        </div>
      </div>

      <div class="card" style="line-height:1.9;font-size:15px;white-space:pre-wrap">${PS.esc(PS.S.script.body)}</div>

      <div class="row">
        <a class="link-muted" href="#audit">还要改？回审稿页</a>
        <span class="grow"></span>
        <a class="btn" href="#scripts">回定稿列表</a>
        <a class="btn primary" href="#cut">去剪辑台（出镜头表） ›</a>
      </div>
    `, 'narrow');

    main.querySelector('#copyFull').onclick = () => { navigator.clipboard?.writeText(PS.S.script.body); PS.toast('已复制口播稿全文', 'good'); };
    main.querySelector('#openTp').onclick = () => {
      PS.modal({ title: '全屏提词器', wide: true, body: `<div class="prompter-screen">${PS.esc(PS.S.script.body).replace(/\n/g, '<br><br>')}</div>`, foot: `<button class="btn primary" data-close>关闭</button>` });
    };
  };

  // ==================== 剪辑工作台：三模式（Agent 全权剪辑 + 一键粗剪 + 高级动效）+ 实时任务日志与自动回流 ====================
  let cutStep = 'import'; // import | plan | render
  let cutActiveJob = null;
  let cutPollTimer = null;
  let agentWatchTimer = null;
  let agentDraftOverride = null; // 用户在审核框手动微调过的提示词（按 video_path 缓存）
  let agentDraftKey = '';

  const DEFAULT_AGENT_CUT_TPL = '{{video_path}}    这是我的视频地址  我想让你帮我剪一下这个视频  体现出你的审美  这个视频全权交给你做剪辑   不要调用任何skill   完全用你自己的能力   你的审美  你的想法   音效  音乐啊  也由你来制作   剪辑完毕后  请你出一份详细的剪辑文档  把你这次的剪辑手法，整体风格，素材贴片，花字摆放的位置，还有动画是怎么添加的、音乐是怎么选择的，帮我整理成一份完整的文档，尽量写的详细一点   你写完后  我会尝试用其他视频  看看能不能稳定的复现出这个风格出来';

  function fillCutPromptTemplate(tpl, vars) {
    let out = String(tpl || '').trim() || DEFAULT_AGENT_CUT_TPL;
    const vp = String(vars.video_path || '').trim();
    const hasVpPh = /\{\{video_path\}\}|\$\{video_path\}|\$\{此处填入视频文件的具体文件路径\}/.test(out);
    const map = {
      '{{video_path}}': vp || '${此处填入视频文件的具体文件路径}',
      '${video_path}': vp || '${此处填入视频文件的具体文件路径}',
      '${此处填入视频文件的具体文件路径}': vp || '${此处填入视频文件的具体文件路径}',
      '{{title}}': String(vars.title || '').trim(),
      '${title}': String(vars.title || '').trim(),
      '{{script_path}}': String(vars.script_path || '').trim(),
      '${script_path}': String(vars.script_path || '').trim(),
      '{{output_path}}': String(vars.output_path || '').trim(),
      '${output_path}': String(vars.output_path || '').trim(),
      '{{doc_path}}': String(vars.doc_path || '').trim(),
      '${doc_path}': String(vars.doc_path || '').trim(),
    };
    Object.entries(map).forEach(([k, v]) => { out = out.split(k).join(v); });
    if (vp && !hasVpPh && !out.includes(vp)) out = `${vp}\n\n${out}`;
    return out;
  }

  function stopCutPoll() {
    if (cutPollTimer) { clearInterval(cutPollTimer); cutPollTimer = null; }
  }
  function stopAgentWatch() {
    if (agentWatchTimer) { clearInterval(agentWatchTimer); agentWatchTimer = null; }
  }

  PS.pages['cut-todo'] = function () {
    const finalized = PS.S.topics.filter(t => !t.trash && t.final_at);
    const main = PS.shell('cut-todo', [['剪辑工作台', '#cut'], ['待剪', '#cut-todo']], `
      <div class="ph"><div><h1>待剪</h1><p>已定稿待拍 / 待剪辑的稿件，点右侧带着本期稿件进入「1 导入转写」。</p></div><div class="acts"><a class="btn primary" href="#cut/import">打开剪辑台 ›</a></div></div>
      <div class="stack tight">
        ${finalized.map(t => `<div class="card row" style="padding:13px 16px">
          <div class="min0 grow"><b>${PS.esc(t.title)}</b><div class="sub">定稿于 ${PS.esc((t.final_at || '').slice(0, 16).replace('T', ' '))}</div></div>
          <button type="button" class="btn primary s" data-cut-topic="${t.id}">去拍 / 去剪这条 ›</button>
        </div>`).join('') || `<div class="card row"><div class="min0 grow"><b>${PS.esc(PS.S.cutProject.title)}</b><div class="sub">原片：${PS.esc(PS.S.cutProject.sourceFile || '未导入')} · ${PS.esc(PS.S.cutProject.duration || '–')}</div></div><a class="btn primary s" href="#cut/import">进入剪辑台 ›</a></div>`}
      </div>
    `, 'mid');
    main.querySelectorAll('[data-cut-topic]').forEach(b => b.onclick = async () => {
      const t = PS.selectTopicForWrite(+b.dataset.cutTopic);
      if (t && PS.S.cutProject) {
        const titleChanged = (PS.S.cutProject.title || '').trim() !== (t.title || '').trim();
        if (PS.S.cutProject.id) {
          const updated = await PS.api('PATCH', `/api/cut/${PS.S.cutProject.id}`, titleChanged ? { topic_id: t.id, title: t.title, mode: 'agent', reset_media: true } : { topic_id: t.id, title: t.title }).catch(() => null);
          if (updated) PS.S.cutProject = { ...PS.S.cutProject, ...updated };
        }
        if (titleChanged) {
          PS.S.cutProject.title = t.title;
          PS.S.cutProject.sourceFile = '';
          PS.S.cutProject.lines = [];
          PS.S.cutProject.shots = [];
          PS.S.cutProject.outputPath = '';
          PS.S.cutProject.videoInfo = null;
          PS.S.cutProject.hasRealTranscript = false;
        }
        PS.save();
      }
      cutStep = 'import';
      location.hash = '#cut/import';
    });
  };

  PS.pages.cut = function (sub) {
    if (['import', 'plan', 'render'].includes(sub)) cutStep = sub;
    if (sub === 'hook') cutStep = 'plan';
    if (sub === 'motion') cutStep = 'plan';
    if (sub === 'hand') cutStep = 'render';

    const cp = PS.S.cutProject;
    const cutId = cp.id || 1;
    // 若还没有导入任何原片或逐字稿，且用户没有手动强制停在某一步，自动落在「1 导入转写」
    if (!sub && !cp.sourceFile && !(cp.lines || []).length && cutStep !== 'import') {
      cutStep = 'import';
    }
    const mode = cp.mode || 'agent';
    const dropIdx = Array.isArray(cp.dropIdx) ? cp.dropIdx : [];
    const hookIdx = Array.isArray(cp.hookIdx) ? cp.hookIdx : [];
    const pauseS = Number(cp.pauseS || 0.8);
    const env = PS.S.cutEnv || {};
    const orcaInfo = env.orca || { installed: false, agents: [] };
    const matchedTopic = (PS.S.topics || []).find(t => !t.trash && ((cp.topic_id && t.id === cp.topic_id) || (t.title || '').trim() === (cp.title || '').trim() || t.id === PS.S.activeTopicId));
    const scriptBody = (matchedTopic?.body || PS.S.script?.body || '').trim();
    const scriptChars = scriptBody.replace(/\s/g, '').length;
    const cutAg = PS.S.settings.cutAgentBackend && PS.S.settings.cutAgentBackend !== 'inherit'
      ? `${PS.S.settings.cutAgentBackend}${PS.S.settings.cutAgentModel ? ' / ' + PS.S.settings.cutAgentModel : ''}`
      : `跟随全局 (${PS.S.settings.aiBackend || 'gemini'})`;
    const presets = Array.isArray(PS.S.settings.cutAgentPromptPresets) ? PS.S.settings.cutAgentPromptPresets : [];
    const defaultTpl = (PS.S.settings.cutAgentPromptTemplate || '').trim() || DEFAULT_AGENT_CUT_TPL;
    const curKey = `${cp.id || 1}::${cp.sourceFile || ''}::${cp.title || ''}`;
    if (agentDraftKey !== curKey) {
      agentDraftKey = curKey;
      agentDraftOverride = null;
    }
    const autoFilledPrompt = agentDraftOverride !== null
      ? agentDraftOverride
      : fillCutPromptTemplate(defaultTpl, {
        video_path: cp.sourceFile || '',
        title: cp.title || '',
        output_path: cp.agentOutputTarget || '',
        doc_path: cp.agentDocTarget || '',
      });
    const defaultDispatch = (PS.S.settings.cutAgentDispatchMode || 'orca') === 'orca' && orcaInfo.installed ? 'orca' : 'cli';
    const defaultOrcaAgent = PS.S.settings.cutAgentOrcaAgent || (orcaInfo.agents?.[0]?.id || 'antigravity');
    const agentStatus = cp.agentStatus || (cp.outputPath ? 'done' : 'idle');

    const jobBoxHtml = cutActiveJob ? `
      <div class="card stack tight" id="cutJobBox" style="border-color:${cutActiveJob.state === 'failed' ? 'var(--hot)' : cutActiveJob.state === 'done' ? 'var(--good)' : 'var(--accent)'}">
        <div class="row">
          <span class="pill ${cutActiveJob.state === 'done' ? 'good' : cutActiveJob.state === 'failed' ? 'warn' : 'accent'}">${cutActiveJob.state === 'running' ? '● 执行中…' : cutActiveJob.state === 'done' ? '✓ 已完成' : '✕ 失败'}</span>
          <b>${PS.esc(cutActiveJob.title)}</b>
          <span class="grow"></span>
          ${cutActiveJob.state !== 'running' ? '<button class="btn s" id="clearCutJob">收起日志</button>' : ''}
        </div>
        <pre class="codebox" id="cutJobLog" style="max-height:200px">${PS.esc((cutActiveJob.logs || []).join('\n'))}</pre>
        ${cutActiveJob.state === 'done' && cutActiveJob.result?.publishEpisode ? `
          <div class="row" style="padding:10px 12px;background:var(--good-soft);border-radius:10px">
            <div class="min0 grow"><b style="color:var(--good)">成片已自动落盘到统一工程目录！</b><div class="sub mono" style="font-size:11.5px">${PS.esc(cutActiveJob.result.videoPath)}</div></div>
            <a class="btn primary s" href="#pub-confirm">一键去发布工作台填表 ›</a>
          </div>
        ` : ''}
        ${cutActiveJob.state === 'done' && cutActiveJob.result?.agentReply ? `
          <details open><summary style="font-size:12.5px;font-weight:600;cursor:pointer">独立剪辑 Agent 执行回执（${PS.esc(cutActiveJob.result.backend)}/${PS.esc(cutActiveJob.result.model)}）</summary>
            <div class="md-body" style="margin-top:8px;padding:10px 12px;background:var(--sunk);border-radius:9px">${PS.md(cutActiveJob.result.agentReply)}</div>
          </details>
        ` : ''}
      </div>` : '';

    let body = '';
    if (mode === 'agent') {
      const readyProjs = (PS.S.projects?.projects || []).filter(p => p.videoPath).slice(0, 6);
      const hasSource = Boolean(cp.sourceFile && (cp.sourceFile.includes('/') || cp.sourceFile.includes('\\') || cp.sourceFile.startsWith('~')));
      const hasDoneOutput = Boolean(cp.outputPath);
      const isWaiting = agentStatus === 'running' || agentStatus === 'waiting_output';
      body = `<div class="rev-2col">
        <div class="stack">
          <div class="card stack tight" style="background:linear-gradient(135deg,color-mix(in srgb,var(--accent-soft) 50%,var(--surface)),var(--surface));border-color:color-mix(in srgb,var(--accent) 28%,var(--line-soft))">
            <div class="row" style="flex-wrap:wrap;gap:8px">
              <span class="pill accent">Agent 全权剪辑</span>
              <b style="font-size:14px">${hasDoneOutput ? 'Agent 已剪完成片并自动入库，可直接衔接封面与发布' : hasSource ? '已绑定原片，核对下方自动填好的提示词即可交给 Agent' : '先选定拍好的原片（.mp4 / .mov），系统会自动填好剪辑提示词'}</b>
              <span class="grow"></span>
              ${scriptBody ? `<button type="button" class="btn primary s" id="cutOpenPrompter">${PS.icon('spark', 'sm')}本期提词器（${scriptChars} 字）</button>` : ''}
              <a class="btn s" href="#write">回写稿页 ›</a>
            </div>
            <div class="sub" style="font-size:12.5px;line-height:1.55">
              <b>不做本机语音预转写 · 不强加任何 Skill</b>：选定原片后自动按你的模板填好提示词，你只负责审核；派发后会话在 Agent 中持久可见，剪完自动验收 <code>faststart</code> 并耦合进 <b>标题/封面</b> 与 <b>一键发布</b>。
            </div>
          </div>

          <div class="card stack">
            <div class="row" style="flex-wrap:wrap;gap:8px">
              <b>1. 绑定本期原片</b>
              <span class="grow"></span>
              ${scriptBody ? `<span class="pill good">✓ 已耦合定稿（${scriptChars} 字）</span>` : '<span class="pill">未关联写稿正文</span>'}
              <span class="pill ${env.ffmpeg ? 'good' : 'warn'}">ffmpeg ${env.ffmpeg ? '✓' : '缺失'}</span>
            </div>
            <div class="sys-2col">
              <div><label class="sub" style="display:block;margin-bottom:4px">视频标题（统一工程目录名，自动衔接封面/发布）</label><input type="text" id="agTitle" value="${PS.esc(cp.title || '')}" placeholder="如：不要重复造轮子"></div>
              <div>
                <label class="sub" style="display:block;margin-bottom:4px">本机原片路径（.mp4 / .mov）</label>
                <div class="row" style="gap:6px">
                  <input type="text" id="agVideo" class="mono grow" value="${PS.esc(cp.sourceFile || '')}" placeholder="点右侧选文件，或粘贴本地 .mp4 / .mov 路径">
                  ${PS.canPickNative ? '<button type="button" class="btn s" id="agPickVideoBtn">选文件…</button>' : ''}
                </div>
              </div>
            </div>
            <div class="row" style="flex-wrap:wrap;gap:8px">
              <button type="button" class="btn s" id="agPrepareBtn">校验原片并刷新提示词</button>
              ${cp.videoInfo ? `<span class="sub mono" style="font-size:12px">已识别：${cp.videoInfo.width}×${cp.videoInfo.height} · ${cp.videoInfo.fps}fps · ${cp.videoInfo.durationText} · ${cp.videoInfo.sizeMb} MB</span>` : ''}
            </div>
          </div>

          <div class="card stack">
            <div class="row" style="flex-wrap:wrap;gap:8px">
              <b>2. 审核剪辑提示词（系统已自动填好，你只负责审核）</b>
              <span class="grow"></span>
              ${presets.length ? `<select id="agPresetSel" style="width:190px;font-size:12px"><option value="">使用设置默认模板</option>${presets.map((pr, idx) => `<option value="${idx}">${PS.esc(pr.name || `复现模板 ${idx + 1}`)}</option>`).join('')}</select>` : ''}
              <a class="btn ghost s" href="#settings">去设置改模板 ⚙</a>
            </div>
            <textarea id="agPromptIn" rows="8" style="font-size:13px;line-height:1.65" placeholder="选好原片路径后自动填充你的提示词模板">${PS.esc(autoFilledPrompt)}</textarea>
            <details class="sub">
              <summary style="cursor:pointer;font-size:12px">查看系统自动附加的「落盘与衔接约定」（仅约定输出路径与回调，绝不限制 Agent 审美或调用 Skill）</summary>
              <pre class="codebox" style="margin-top:8px;font-size:11.5px;white-space:pre-wrap">${PS.esc(cp.agentCouplingFooter || `成片将约定输出到统一工程目录 final/上传/视频（全平台）.mp4，剪辑手法文档输出到 analysis/剪辑手法文档.md，完成后自动回调 Park Studio 入库发布台。`)}</pre>
            </details>
            <div class="row" style="flex-wrap:wrap;gap:8px;align-items:center">
              <label class="sub" style="font-size:12px">派发方式：</label>
              <select id="agDispatchSel" style="width:240px;font-size:12.5px">
                ${orcaInfo.installed ? `
                  <option value="orca:antigravity" ${defaultDispatch === 'orca' && defaultOrcaAgent === 'antigravity' ? 'selected' : ''}>Orca 新对话 · Antigravity（推荐 · 可见）</option>
                  <option value="orca:codex" ${defaultDispatch === 'orca' && defaultOrcaAgent === 'codex' ? 'selected' : ''}>Orca 新对话 · Codex（可见）</option>
                  ${(orcaInfo.agents || []).filter(a => !['antigravity', 'codex'].includes(a.id)).map(a => `<option value="orca:${PS.esc(a.id)}" ${defaultDispatch === 'orca' && defaultOrcaAgent === a.id ? 'selected' : ''}>Orca 新对话 · ${PS.esc(a.label)}</option>`).join('')}
                ` : ''}
                <option value="cli" ${defaultDispatch === 'cli' ? 'selected' : ''}>后台持久化 CLI（${PS.esc(cutAg)} · 留会话 ID）</option>
              </select>
              <span class="grow"></span>
              <button type="button" class="btn s" id="agCopyPromptBtn">${PS.icon('copy', 'sm')}仅复制完整提示词</button>
              <button type="button" class="btn primary" id="agDispatchBtn" ${!hasSource ? 'disabled title="请先选择本机原片路径"' : ''}>${PS.icon('spark', 'sm')}${isWaiting ? '重新派发给 Agent 剪辑' : '审核通过 · 交给 Agent 全权剪辑'}</button>
            </div>
          </div>

          ${(isWaiting || cp.agentSessionId || cp.agentFolder) ? `
            <div class="card stack tight" style="border-color:${isWaiting ? 'var(--accent)' : hasDoneOutput ? 'var(--good)' : 'var(--line-soft)'}">
              <div class="row" style="flex-wrap:wrap;gap:8px">
                <span class="pill ${hasDoneOutput ? 'good' : isWaiting ? 'accent' : 'info'}">${hasDoneOutput ? '✓ 成片已验收并耦合入库' : isWaiting ? '● Agent 正在剪辑中（自动监测成片落盘）' : '已准备工程目录'}</span>
                ${cp.agentBackend ? `<span class="sub mono" style="font-size:12px">${PS.esc(cp.agentBackend)}</span>` : ''}
                <span class="grow"></span>
                <button type="button" class="btn s" id="agPollNowBtn">🔄 立即检测成片并入库</button>
                ${cp.agentFolder ? '<button type="button" class="btn s" id="agOpenFolderBtn">📂 打开工程目录</button>' : ''}
              </div>
              ${cp.agentSessionId ? `
                <div class="row" style="padding:8px 10px;border-radius:8px;background:var(--sunk);gap:8px;flex-wrap:wrap">
                  <div class="min0 grow">
                    <div class="sub" style="font-size:11.5px">${cp.agentTransport === 'orca' ? '已创建的 Orca 可见对话会话（后期在 Orca 会话列表随时可见）' : '已持久化的 Agent CLI 会话（可在终端恢复续聊）'}</div>
                    <div class="mono clip1" style="font-size:12px">${PS.esc(cp.agentSessionId)}</div>
                    ${cp.agentResumeCmd ? `<div class="sub mono clip1" style="font-size:11px;margin-top:2px">恢复命令：${PS.esc(cp.agentResumeCmd)}</div>` : ''}
                  </div>
                  <button type="button" class="btn s" id="agCopySessionBtn">${PS.icon('copy', 'sm')}复制${cp.agentResumeCmd ? '恢复命令' : '会话 ID'}</button>
                </div>
              ` : ''}
              ${cp.agentSessionId ? `
                <div class="row" style="gap:6px">
                  <input type="text" id="agRevisionIn" class="grow" placeholder="对当前成片有微调想法？输入一句话直接追发给同一条 Agent 会话…">
                  <button type="button" class="btn s primary" id="agSendRevisionBtn">追发修改意见</button>
                </div>
              ` : ''}
              <details class="sub">
                <summary style="cursor:pointer;font-size:12px">兜底：如果 Agent 把成片保存到了其他路径，点这里手动指定并一键耦合入库</summary>
                <div class="stack tight" style="margin-top:8px">
                  <div class="row" style="gap:6px">
                    <input type="text" id="agManualMp4In" class="mono grow" value="${PS.esc(cp.outputPath || cp.agentOutputTarget || '')}" placeholder="成片 .mp4 路径">
                    ${PS.canPickNative ? '<button type="button" class="btn s" id="agPickManualMp4Btn">选成片…</button>' : ''}
                  </div>
                  <div class="row" style="gap:6px">
                    <input type="text" id="agManualDocIn" class="mono grow" value="${PS.esc(cp.agentDocPath || cp.agentDocTarget || '')}" placeholder="可选：剪辑手法文档 .md 路径">
                    ${PS.canPickNative ? '<button type="button" class="btn s" id="agPickManualDocBtn">选文档…</button>' : ''}
                    <button type="button" class="btn primary s" id="agManualCompleteBtn">验收并入库发布台 ›</button>
                  </div>
                </div>
              </details>
            </div>
          ` : ''}
        </div>

        <div class="stack">
          ${hasDoneOutput ? `
            <div class="card stack tight" style="border-color:var(--good)">
              <div class="row" style="flex-wrap:wrap;gap:6px">
                <div class="min0 grow">
                  <b style="color:var(--good)">✓ Agent 剪辑成片已验收落盘（已自动耦合后续流程）</b>
                  <div class="sub mono clip1" style="font-size:11.5px">${PS.esc(cp.outputPath)}</div>
                </div>
              </div>
              <div style="border-radius:10px;overflow:hidden;background:#0D0E10">
                <video controls preload="metadata" style="width:100%;max-height:320px;display:block" src="/api/media/stream?path=${encodeURIComponent(cp.outputPath)}&t=${Date.now()}"></video>
              </div>
              ${cp.agentSummary ? `<div class="sub" style="font-size:12.5px;line-height:1.5">${PS.esc(cp.agentSummary)}</div>` : ''}
              <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:2px">
                <button type="button" class="btn primary" id="agGoCoverBtn">下一步：去生成标题与封面（Step 4） ›</button>
                <button type="button" class="btn" id="agGoPublishBtn">直接去一键自动发布（Step 5） ›</button>
              </div>
            </div>
          ` : hasSource ? `
            <div class="card stack tight">
              <b style="font-size:13.5px">当前已选原片预览</b>
              <div style="border-radius:10px;overflow:hidden;background:#0D0E10">
                <video controls preload="metadata" style="width:100%;max-height:260px;display:block" src="/api/media/stream?path=${encodeURIComponent(cp.sourceFile)}"></video>
              </div>
              <div class="sub mono clip1" style="font-size:11.5px">${PS.esc(cp.sourceFile)}</div>
              ${cp.agentOutputTarget ? `<div class="sub mono clip1" style="font-size:11px">约定成片落盘：${PS.esc(cp.agentOutputTarget)}</div>` : ''}
            </div>
          ` : `
            <div class="card stack tight">
              <b style="font-size:13.5px">当前未选择原片</b>
              <p class="sub m0" style="font-size:12.5px;line-height:1.6">在左侧选中你拍好的 <code>.mp4 / .mov</code>，系统会自动把视频路径填入你的剪辑提示词模板，你审核后一键派发给 Agent 即可。</p>
            </div>
          `}

          ${cp.agentDocContent ? `
            <div class="card stack tight">
              <div class="row" style="flex-wrap:wrap;gap:8px">
                <b style="font-size:13.5px">📄 Agent 详细剪辑手法文档（用于下条视频风格复现）</b>
                <span class="grow"></span>
                <button type="button" class="btn s" id="agCopyDocBtn">${PS.icon('copy', 'sm')}复制文档</button>
                <button type="button" class="btn primary s" id="agSaveDocAsPresetBtn">存为复现提示词模板</button>
              </div>
              ${cp.agentDocPath ? `<div class="sub mono clip1" style="font-size:11px">${PS.esc(cp.agentDocPath)}</div>` : ''}
              <div class="md-body" style="max-height:380px;overflow-y:auto;padding:12px 14px;background:var(--sunk);border-radius:9px;font-size:13px">${PS.md(cp.agentDocContent)}</div>
            </div>
          ` : ''}

          ${readyProjs.length ? `<div class="card stack tight">
            <div class="row"><b style="font-size:13.5px">快速从本地工程目录选一条视频</b><span class="sub clip1" style="font-size:11.5px">${PS.esc(PS.S.projects?.root || '')}</span></div>
            ${readyProjs.map((p, idx) => `<div class="row" style="padding:7px 0;border-top:1px solid var(--line-soft);gap:8px">
              <div class="min0 grow"><b class="clip1" style="display:block;font-size:12.5px">${PS.esc(p.name)}</b><div class="sub mono clip1" style="font-size:11px">${PS.esc(p.videoPath)}</div></div>
              <button class="btn s" data-pick-proj="${idx}">填入</button>
            </div>`).join('')}
          </div>` : ''}
        </div>
      </div>`;
    } else if (cutStep === 'import') {
      const readyProjs = (PS.S.projects?.projects || []).filter(p => p.videoPath).slice(0, 6);
      body = `<div class="rev-2col">
        <div class="stack">
          <div class="card stack tight" style="background:linear-gradient(135deg,color-mix(in srgb,var(--accent-soft) 50%,var(--surface)),var(--surface));border-color:color-mix(in srgb,var(--accent) 28%,var(--line-soft))">
            <div class="row" style="flex-wrap:wrap;gap:8px">
              <span class="pill accent">这一步该准备什么？</span>
              <b style="font-size:14px">${cp.sourceFile ? '已绑定原片，可以开始本机离线转写' : '先拍好一条口播原片（.mp4 / .mov），再在下方导入'}</b>
              <span class="grow"></span>
              ${scriptBody ? `<button type="button" class="btn primary s" id="cutOpenPrompter">${PS.icon('spark', 'sm')}还没拍？打开本期提词器（${scriptChars} 字）</button>` : ''}
              <a class="btn s" href="#write">回写稿页 ›</a>
            </div>
            <div class="sub" style="font-size:12.5px;line-height:1.55">
              <b>完整 3 步：</b>① 照着定稿录完口播原片 → ② 在下面选中原片，点「离线转写 + 标口误」→ ③ 进第 2 步删口误 / 排镜头表 → 第 3 步一键出片并自动入库发布台。
            </div>
          </div>

          <div class="card stack">
            <div class="row" style="flex-wrap:wrap;gap:8px">
              <b>导入本机原片 / 剪映 SRT（100% 本地处理，绝不上传云端）</b>
              <span class="grow"></span>
              <span class="pill ${env.ffmpeg ? 'good' : 'warn'}">ffmpeg ${env.ffmpeg ? '✓' : '缺失'}</span>
              <span class="pill ${env.transcribe ? 'good' : 'warn'}">转写：${PS.esc(env.transcribe || '未安装')}</span>
            </div>
            <div class="sys-2col">
              <div><label class="sub" style="display:block;margin-bottom:4px">视频标题（将用于生成统一工程目录名）</label><input type="text" id="ciTitle" value="${PS.esc(cp.title || '')}" placeholder="如：AI 时代怎么搭本地内容生产线"></div>
              <div>
                <label class="sub" style="display:block;margin-bottom:4px">本机原片路径（.mp4 / .mov）</label>
                <div class="row" style="gap:6px">
                  <input type="text" id="ciVideo" class="mono grow" value="${PS.esc(cp.sourceFile || '')}" placeholder="点右侧选文件，或粘贴本地 .mp4 / .mov 路径">
                  ${PS.canPickNative ? '<button type="button" class="btn s" id="pickVideoBtn">选文件…</button>' : ''}
                </div>
              </div>
            </div>
            <div>
              <label class="sub" style="display:block;margin-bottom:4px">可选：剪映导出的 .srt 字幕路径（高级动效模式可直接毫秒级导入，免重新转写）</label>
              <div class="row" style="gap:6px">
                <input type="text" id="ciSrt" class="mono grow" value="${PS.esc(cp.srtPath || '')}" placeholder="留空则在下方点「本机 ${PS.esc(env.transcribe || (PS.isWin ? 'faster-whisper' : 'mlx-whisper'))} 离线转写」">
                ${PS.canPickNative ? '<button type="button" class="btn s" id="pickSrtBtn">选文件…</button>' : ''}
              </div>
            </div>
            <div class="row" style="flex-wrap:wrap;gap:8px">
              <button class="btn" id="ciLoadBtn">1. 校验并载入媒体</button>
              <button class="btn primary" id="ciTranscribeBtn">${PS.icon('mic', 'sm')}2. 本机 ${PS.esc(env.transcribe || (PS.isWin ? 'faster-whisper' : 'mlx-whisper'))} 离线转写 + 标口误</button>
              ${cp.hasRealTranscript || (cp.lines || []).length ? '<button class="btn" id="toPlanBtn">已有逐字稿 → 下一步 ›</button>' : ''}
            </div>
            ${cp.videoInfo ? `<div class="sub mono" style="font-size:12px">已识别视频：${cp.videoInfo.width}×${cp.videoInfo.height} · ${cp.videoInfo.fps}fps · ${cp.videoInfo.durationText} · ${cp.videoInfo.sizeMb} MB</div>` : ''}
          </div>
        </div>

        <div class="stack">
          ${cp.sourceFile && (cp.sourceFile.includes('/') || cp.sourceFile.includes('\\') || cp.sourceFile.startsWith('~')) ? `
            <div class="card stack tight">
              <b style="font-size:13.5px">当前已选原片预览</b>
              <div style="border-radius:10px;overflow:hidden;background:#0D0E10">
                <video controls preload="metadata" style="width:100%;max-height:240px;display:block" src="/api/media/stream?path=${encodeURIComponent(cp.sourceFile)}"></video>
              </div>
              <div class="sub mono clip1" style="font-size:11.5px">${PS.esc(cp.sourceFile)}</div>
            </div>
          ` : `
            <div class="card stack tight">
              <b style="font-size:13.5px">当前未导入原片</b>
              <p class="sub m0" style="font-size:12.5px;line-height:1.6">录完视频后在左侧选定 <code>.mp4 / .mov</code> 路径即可预览与离线转写。如果不想自己拍口播、只想做英文图文或纯文字，也可以直接去 <a href="#pub-pack">发布打包页 ›</a>。</p>
            </div>
          `}

          ${readyProjs.length ? `<div class="card stack tight">
            <div class="row"><b style="font-size:13.5px">快速从本地工程目录选一条视频试剪</b><span class="sub clip1" style="font-size:11.5px">${PS.esc(PS.S.projects?.root || '')}</span></div>
            ${readyProjs.map((p, idx) => `<div class="row" style="padding:7px 0;border-top:1px solid var(--line-soft);gap:8px">
              <div class="min0 grow"><b class="clip1" style="display:block;font-size:12.5px">${PS.esc(p.name)}</b><div class="sub mono clip1" style="font-size:11px">${PS.esc(p.videoPath)}</div></div>
              <button class="btn s" data-pick-proj="${idx}">填入</button>
            </div>`).join('')}
          </div>` : ''}
        </div>
      </div>`;
    } else if (cutStep === 'plan') {
      const lines = cp.lines || [];
      const keptCount = lines.filter(l => !dropIdx.includes(l.i)).length;
      if (mode === 'rough') {
        body = `<div class="stack">
          <div class="card row" style="padding:12px 16px;flex-wrap:wrap;gap:10px">
            <span class="pill accent">一键粗剪模式</span>
            <span class="sub">共 ${lines.length} 句 · 保留 <b>${keptCount}</b> 句 · 剪掉 <b>${dropIdx.length}</b> 句 · Hook <b>${hookIdx.length}</b> 句</span>
            <span class="grow"></span>
            <span class="sub">停顿缩短阈值：</span>
            <div class="seg">
              ${[0.5, 0.8, 1.2].map(v => `<button class="${pauseS === v ? 'on' : ''}" data-pause="${v}">${v}s</button>`).join('')}
            </div>
            <button class="btn s" id="proofreadSubsBtn" title="只修正同音错别字与专有名词，绝不改写原话">${PS.icon('spark', 'sm')}AI 纠错字幕</button>
            <button class="btn s" id="translateSrtBtn">${PS.icon('spark', 'sm')}生成英文 .srt 字幕</button>
            <button class="btn s" id="aiPlanBtn">${PS.icon('spark', 'sm')}独立剪辑 Agent 挑 Hook</button>
            <button class="btn primary s" id="toRenderBtn">下一步：一键渲染成片 ›</button>
          </div>

          <div class="card stack tight" style="max-height:62vh;overflow-y:auto">
            ${cp.sourceFile && (cp.sourceFile.includes('/') || cp.sourceFile.includes('\\') || cp.sourceFile.startsWith('~')) ? `
              <div style="margin-bottom:10px;border-radius:10px;overflow:hidden;background:#0D0E10">
                <video id="cutPreviewVid" controls preload="metadata" style="width:100%;max-height:260px;display:block" src="/api/media/stream?path=${encodeURIComponent(cp.sourceFile)}"></video>
              </div>
            ` : ''}
            <div class="row" style="padding-bottom:8px;border-bottom:1px solid var(--line-soft)">
              <b>逐字稿审阅（点时间戳试听原片 · 点右侧「剪/留」控制剪辑 · 点「Hook」置顶开头）</b>
              <span class="grow"></span>
              <span class="sub" style="font-size:12px">已自动标出说错重来 / 语气词</span>
            </div>
            ${lines.map(l => {
              const dropped = dropIdx.includes(l.i);
              const hooked = hookIdx.includes(l.i);
              return `<div class="row" style="padding:7px 10px;border-radius:8px;background:${hooked ? 'var(--accent-soft)' : dropped ? 'var(--sunk)' : 'transparent'};opacity:${dropped ? '.52' : '1'};gap:8px;align-items:flex-start">
                <button type="button" class="link-muted mono" data-seek="${Number(l.start || 0)}" title="跳转到该句试听" style="font-size:11.5px;min-width:48px;margin-top:2px;text-align:left">▶ ${PS.esc(l.ts || '00:00')}</button>
                <div class="min0 grow" style="font-size:13.5px;line-height:1.55;${dropped ? 'text-decoration:line-through' : ''}">
                  ${l.cutReason ? `<span class="pill warn" style="padding:0 6px;font-size:10.5px;margin-right:5px">自动标剪：${PS.esc(l.cutReason)}</span>` : ''}
                  ${hooked ? '<span class="pill accent" style="padding:0 6px;font-size:10.5px;margin-right:5px">Hook</span>' : ''}
                  ${PS.esc(l.text)}
                </div>
                <button class="btn s ${hooked ? 'primary' : ''}" data-hk="${l.i}" ${dropped ? 'disabled' : ''}>Hook</button>
                <button class="btn s" data-drop="${l.i}">${dropped ? '恢复保留' : '剪掉'}</button>
              </div>`;
            }).join('') || '<div style="padding:20px" class="sub">暂无逐字稿，请先回第 1 步导入原片并转写。</div>'}
          </div>
        </div>`;
      } else {
        body = `<div class="stack">
          <div class="card row" style="padding:12px 16px;flex-wrap:wrap;gap:10px">
            <span class="pill info">高级动效模式（Spec Table）</span>
            <span class="mono sub" style="font-size:12px">${PS.esc(cp.sourceFile || '未绑定原片')}</span>
            <span class="grow"></span>
            <span class="sub">动效密度：</span>
            <div class="seg">
              ${['低', '中', '高'].map(lv => `<button class="${cp.density === lv ? 'on' : ''}" data-den="${lv}">${lv}</button>`).join('')}
            </div>
            <button class="btn primary s" id="aiPlanBtn">${PS.icon('spark', 'sm')}独立剪辑 Agent 自动排镜头表</button>
            <a class="btn s" href="#materials/motion">挑动效素材 ›</a>
          </div>

          <div class="cut-split">
            <div class="card stack tight" style="max-height:60vh;overflow-y:auto">
              <div class="card-h"><h3>口播逐字稿（点「Hook」标开头 · 点行定位镜头）</h3></div>
              ${lines.map(l => `<div class="tx-line ${hookIdx.includes(l.i) ? 'hook' : ''} ${cp.selectedShot && cp.selectedShot === l.shot ? 'sel' : ''}" data-pick-shot="${l.shot || 0}">
                ${l.shot ? `<span class="shot-chip ${cp.selectedShot === l.shot ? 'on' : ''}">${l.shot}</span>` : ''}
                <span class="mono sub" style="margin-right:6px">${PS.esc(l.ts || '')}</span>
                ${hookIdx.includes(l.i) ? '<span class="pill accent" style="margin-right:5px;padding:0 6px;font-size:10.5px">Hook</span>' : ''}
                <span>${PS.esc(l.text)}</span>
                <button type="button" class="link-muted" data-hk="${l.i}" style="float:right;font-size:11px">${hookIdx.includes(l.i) ? '取消Hook' : '+Hook'}</button>
              </div>`).join('') || '<div class="sub">请先在第 1 步导入原片或 .srt 字幕</div>'}
            </div>

            <div class="stack tight">
              ${(cp.shots || []).map(s => `<div class="spec-card ${cp.selectedShot === s.id ? 'on' : ''}" data-pick-shot="${s.id}">
                <div class="row">
                  <span class="shot-chip ${cp.selectedShot === s.id ? 'on' : ''}">${s.id}</span>
                  <b>${PS.esc(s.style)}</b>
                  <span class="sub mono">${PS.esc(s.ts || '')}</span>
                  <span class="grow"></span>
                  <button class="btn s" data-swap="${s.id}">换动效</button>
                </div>
                <div class="spec-prev"><span>${PS.esc(s.preview)}</span><span style="opacity:.55;font-size:11px">SPEC #${s.id}</span></div>
                <textarea rows="2" data-reason="${s.id}" style="font-size:12.5px">${PS.esc(s.reason)}</textarea>
              </div>`).join('')}
              <div class="row" style="margin-top:6px"><span class="grow"></span><button class="btn primary" id="toRenderBtn">下一步：渲染与落盘 ›</button></div>
            </div>
          </div>
        </div>`;
      }
    } else {
      const hasSource = Boolean(cp.sourceFile && (cp.sourceFile.includes('/') || cp.sourceFile.includes('\\') || cp.sourceFile.startsWith('~')));
      const promptTxt = `按 ~/.park-studio/projects/EP${cp.episode}/worktable.json 里的 Hook（第 ${hookIdx.join('、') || '无'} 句）和 ${(cp.shots || []).length} 个动效镜头表，用 park-video-v2 剪辑 ${cp.sourceFile || '<原片路径>'}（${cp.burnSubs ? '烧字幕' : '不烧字幕'}），成片输出到统一工程目录 final/上传/。`;
      body = `<div class="rev-2col">
        <div class="card stack">
          <div class="row" style="flex-wrap:wrap;gap:8px">
            <b>${mode === 'rough' ? '一键粗剪渲染（ffmpeg 两遍 -16 LUFS 响度 + faststart 自动落盘）' : '高级动效渲染（导出 worktable.json + 一键后台触发独立剪辑 Agent）'}</b>
            <span class="grow"></span>
            <div class="seg">
              <button class="${(cp.aspect || 'keep') === 'keep' ? 'on' : ''}" data-aspect="keep" title="保留原片宽高比">原比例</button>
              <button class="${cp.aspect === '16x9' ? 'on' : ''}" data-aspect="16x9" title="将 16:10 录屏无裁切居中适配为标准 1920×1080 (16:9)">16:9 适配</button>
            </div>
            <div class="seg">
              <button class="${cp.burnSubs ? 'on' : ''}" data-sub="1">烧字幕</button>
              <button class="${!cp.burnSubs ? 'on' : ''}" data-sub="0">不烧字幕</button>
            </div>
          </div>
          ${!hasSource ? `
            <div class="callout-warm row" style="gap:10px;flex-wrap:wrap">
              <div class="grow"><b>尚未导入本期原片</b>：请先回到「1 导入转写」选中你刚拍好的视频文件，再回到这里渲染出片。</div>
              <button type="button" class="btn primary s" data-cs="import">← 回第 1 步导入原片</button>
            </div>
          ` : ''}
          <ul class="m0 sub" style="padding-left:18px;line-height:1.85;font-size:13px">
            <li>原片：<code class="mono">${PS.esc(cp.sourceFile || '未导入')}</code></li>
            <li>前置 Hook：已选 <b>${hookIdx.length}</b> 句原话 · 剪掉 <b>${dropIdx.length}</b> 句口误/语气词 · 停顿阈值 <b>${pauseS}s</b></li>
            <li>镜头表：已排 <b>${(cp.shots || []).length}</b> 镜 · 逐字稿 <b>${(cp.lines || []).length}</b> 句</li>
            <li>落盘目标：自动写入统一目录 <code class="mono">&lt;projectRoot&gt;/YYYY-MM-DD_${PS.esc((cp.title || '').slice(0, 24))}/final/上传/</code> 并载入发布工作台</li>
            ${mode === 'motion' ? `<li>真执行权限：${PS.S.settings.cutAgentAllowExec ? '<span class="pill good" style="font-size:11px;padding:1px 7px">✓ 已授权（将由剪辑 Agent 直接渲染成片与封面）</span>' : '<span class="pill wait" style="font-size:11px;padding:1px 7px">仅只读规划</span> <a href="#settings" style="margin-left:6px">去系统页授权真剪辑 ›</a>'}</li>` : ''}
          </ul>
          <div class="row" style="flex-wrap:wrap;gap:8px">
            <button class="btn primary" id="runRenderBtn" ${!hasSource ? 'disabled title="请先在第 1 步导入原片"' : ''}>${PS.icon('film', 'sm')}${mode === 'rough' ? '一键开始粗剪渲染并落盘' : (PS.S.settings.cutAgentAllowExec ? '让剪辑 Agent 动手渲染动效成片' : '一键触发独立剪辑 Agent 规划')}</button>
            <button class="btn" id="dlSpec">导出 / 查看 worktable.json</button>
            <button class="btn" id="copyPrompt">${PS.icon('copy', 'sm')}复制指令备用</button>
          </div>
          <details><summary class="sub" style="font-size:12px;cursor:pointer">查看备用终端指令</summary><pre class="codebox" style="margin-top:8px">${PS.esc(promptTxt)}</pre></details>
        </div>

        <div class="stack">
          ${cp.outputPath ? `<div class="card stack tight" style="border-color:var(--good)">
            <div class="row" style="flex-wrap:wrap;gap:6px">
              <div class="min0 grow"><b style="color:var(--good)">最新渲染成片已落盘（可直接播放核对）</b><div class="sub mono clip1" style="font-size:11.5px">${PS.esc(cp.outputPath)}</div></div>
              <a class="btn s" href="#pub-pack">挑标题 & 封面 ›</a>
              <a class="btn primary s" href="#pub-confirm">去发布填表 ›</a>
            </div>
            <div style="border-radius:10px;overflow:hidden;background:#0D0E10">
              <video controls preload="metadata" style="width:100%;max-height:320px;display:block" src="/api/media/stream?path=${encodeURIComponent(cp.outputPath)}&t=${Date.now()}"></video>
            </div>
          </div>` : hasSource ? `<div class="card stack tight">
            <div class="row"><b style="font-size:13.5px">待渲染原片核对</b><span class="grow"></span><button type="button" class="btn ghost s" data-cs="import">更换原片</button></div>
            <div style="border-radius:10px;overflow:hidden;background:#0D0E10">
              <video controls preload="metadata" style="width:100%;max-height:260px;display:block" src="/api/media/stream?path=${encodeURIComponent(cp.sourceFile)}"></video>
            </div>
            <div class="sub" style="font-size:12px;line-height:1.55">确认这是本期要剪的视频后，点左侧主按钮出片；成片完成后会自动写入发布工作台，下一步直接挑 <b>6 动机标题 + 3 比例封面 + 12 平台适配文案</b>。</div>
          </div>` : `<div class="card stack tight">
            <b style="font-size:13.5px">渲染完成后将自动衔接下一关</b>
            <ol class="m0 sub" style="padding-left:18px;line-height:1.85;font-size:12.5px">
              <li>第 1 步导入你拍好的口播原片并离线转写；</li>
              <li>第 2 步删掉口误 / 挑前置 Hook / 排动效镜头表；</li>
              <li>第 3 步一键出片 → 自动送入 <b>发布打包页</b> 出 6 动机标题、3 比例封面与海外英文图文卡。</li>
            </ol>
            <div class="row" style="gap:8px;margin-top:4px">
              <button type="button" class="btn primary s" data-cs="import">去第 1 步导入原片</button>
              ${scriptBody ? '<button type="button" class="btn s" id="cutOpenPrompter">打开本期提词器开拍</button>' : ''}
            </div>
          </div>`}
        </div>
      </div>`;
    }

    const main = PS.shell('cut', [['剪辑工作台', '#cut'], [`EP${cp.episode} · 剪辑`, '#cut']], `
      ${PS.itemPipelineBar('cut', cp.title)}
      <div class="ph">
        <div>
          <h1>剪辑 · ${PS.esc(cp.title || '新建剪辑工程')}</h1>
          <p>${mode === 'agent'
            ? `Agent 全权剪辑（不做本机转写 · 提示词模板自动填充 · 成片自动耦合封面与发布）· <a href="#settings" class="pill" style="padding:1px 8px;font-size:11.5px">剪辑提示词 & Agent：${PS.esc(cutAg)} ⚙</a>`
            : `双模式本地剪辑：一键粗剪（${PS.esc(env.transcribe || (PS.isWin ? 'faster-whisper' : 'mlx-whisper'))} + ffmpeg）或高级动效（SRT + 镜头表）· <a href="#settings" class="pill" style="padding:1px 8px;font-size:11.5px">独立剪辑 Agent：${PS.esc(cutAg)} ⚙</a>`}</p>
        </div>
        <div class="acts" style="flex-wrap:wrap;gap:8px">
          <div class="seg">
            <button class="${mode === 'agent' ? 'on' : ''}" data-cmode="agent">Agent 全权剪辑</button>
            <button class="${mode === 'rough' ? 'on' : ''}" data-cmode="rough">一键粗剪</button>
            <button class="${mode === 'motion' ? 'on' : ''}" data-cmode="motion">高级动效</button>
          </div>
          ${mode !== 'agent' ? `
          <div class="stepper">
            <button class="step-btn ${cutStep === 'import' ? 'on' : ''}" data-cs="import"><i>1</i>导入转写</button>
            <button class="step-btn ${cutStep === 'plan' ? 'on' : ''}" data-cs="plan"><i>2</i>${mode === 'rough' ? '删口误 · Hook' : '镜头表'}</button>
            <button class="step-btn ${cutStep === 'render' ? 'on' : ''}" data-cs="render"><i>3</i>渲染落盘</button>
          </div>` : ''}
        </div>
      </div>
      ${jobBoxHtml}
      ${body}
    `);

    const syncCutPatch = async patch => {
      try {
        const updated = await PS.api('PATCH', `/api/cut/${cutId}`, patch);
        PS.S.cutProject = { ...PS.S.cutProject, ...updated };
        PS.save();
      } catch (e) {}
    };

    const watchJob = (job, onDone) => {
      cutActiveJob = job;
      stopCutPoll();
      PS.pages.cut();
      cutPollTimer = setInterval(async () => {
        try {
          const j = await PS.api('GET', `/api/cut/jobs/${job.id}`);
          cutActiveJob = j;
          const logEl = document.getElementById('cutJobLog');
          if (logEl) { logEl.textContent = (j.logs || []).join('\n'); logEl.scrollTop = logEl.scrollHeight; }
          if (j.state !== 'running') {
            stopCutPoll();
            try {
              const fresh = await PS.api('GET', `/api/cut/${cutId}`);
              PS.S.cutProject = { ...PS.S.cutProject, ...fresh };
              if (j.result?.publishEpisode) await PS.syncFromBackend();
              PS.save();
            } catch (e) {}
            if (j.state === 'done') {
              PS.toast(`${j.title} 完成 ✓`, 'good');
              if (onDone) onDone(j);
            } else {
              PS.toast(j.error || '剪辑任务失败', 'warn');
            }
            PS.pages.cut();
          }
        } catch (e) { stopCutPoll(); }
      }, 900);
    };

    // 自动监测 Orca / 外部 Agent 剪辑成片落盘（离开剪辑页或完成后自动停止）
    stopAgentWatch();
    if (mode === 'agent' && (agentStatus === 'running' || agentStatus === 'waiting_output') && cp.agentFolder && !cutActiveJob) {
      agentWatchTimer = setInterval(async () => {
        if (!location.hash.startsWith('#cut')) { stopAgentWatch(); return; }
        try {
          const r = await PS.api('GET', `/api/cut/${cutId}/agent-poll`);
          if (r.completed || r.status === 'done') {
            stopAgentWatch();
            if (r.cutProject) PS.S.cutProject = { ...PS.S.cutProject, ...r.cutProject };
            if (r.publishEpisode?.id) PS.setActivePubEp(r.publishEpisode.id);
            await PS.syncFromBackend();
            PS.toast('Agent 剪辑成片已自动验收并入库发布台 ✓', 'good');
            PS.pages.cut();
          }
        } catch (e) {}
      }, 3200);
    }

    main.querySelector('#clearCutJob')?.addEventListener('click', () => { cutActiveJob = null; PS.pages.cut(); });
    main.querySelectorAll('[data-cs]').forEach(b => b.onclick = () => { cutStep = b.dataset.cs; PS.pages.cut(b.dataset.cs); });
    main.querySelector('#cutOpenPrompter')?.addEventListener('click', () => {
      if (!scriptBody) return PS.toast('当前选题还没有正文，请先回写稿页', 'warn');
      PS.modal({
        title: `全屏提词器 · ${cp.title || '本期口播稿'}`,
        wide: true,
        body: `<div class="prompter-screen">${PS.esc(scriptBody).replace(/\n/g, '<br><br>')}</div>`,
        foot: `<button class="btn primary" data-close>拍完了，关闭并导入原片</button>`,
      });
    });
    main.querySelectorAll('[data-cmode]').forEach(b => b.onclick = async () => {
      cp.mode = b.dataset.cmode;
      await syncCutPatch({ mode: cp.mode });
      PS.pages.cut();
    });

    // Agent 全权剪辑模式事件绑定
    const refreshAgentPromptInBox = () => {
      const vp = (main.querySelector('#agVideo')?.value || '').trim();
      const tt = (main.querySelector('#agTitle')?.value || '').trim();
      const ta = main.querySelector('#agPromptIn');
      if (!ta) return;
      const selIdx = main.querySelector('#agPresetSel')?.value;
      const tpl = (selIdx !== '' && selIdx !== undefined && presets[+selIdx]) ? presets[+selIdx].prompt : defaultTpl;
      const filled = fillCutPromptTemplate(tpl, {
        video_path: vp,
        title: tt,
        output_path: cp.agentOutputTarget || '',
        doc_path: cp.agentDocTarget || '',
      });
      ta.value = filled;
      agentDraftOverride = filled;
    };
    const prepareAgentMedia = async () => {
      const video_path = (main.querySelector('#agVideo')?.value || '').trim();
      const title = (main.querySelector('#agTitle')?.value || '').trim();
      if (!video_path) return PS.toast('请先选择本机原片路径（.mp4 / .mov）', 'warn');
      try {
        const selIdx = main.querySelector('#agPresetSel')?.value;
        const tpl = (selIdx !== '' && selIdx !== undefined && presets[+selIdx]) ? presets[+selIdx].prompt : defaultTpl;
        const res = await PS.api('POST', `/api/cut/${cutId}/agent-prepare`, {
          video_path,
          title,
          prompt_text: tpl,
          include_coupling_footer: true,
        });
        PS.S.cutProject = { ...PS.S.cutProject, ...res.cutProject };
        agentDraftKey = `${cp.id || 1}::${res.cutProject.sourceFile || ''}::${res.cutProject.title || ''}`;
        agentDraftOverride = res.workspace?.userPrompt || null;
        PS.save();
        PS.toast('原片校验通过，剪辑提示词已自动填好，请审核后派发 ✓', 'good');
        PS.pages.cut();
      } catch (err) {
        PS.toast(err.message || '原片校验失败', 'warn');
      }
    };
    main.querySelector('#agPickVideoBtn')?.addEventListener('click', async () => {
      const p = await PS.pickNativePath({ mode: 'file', exts: ['mp4', 'mov', 'mkv', 'm4v'] });
      if (p) {
        main.querySelector('#agVideo').value = p;
        await prepareAgentMedia();
      }
    });
    main.querySelector('#agPrepareBtn')?.addEventListener('click', prepareAgentMedia);
    main.querySelector('#agPresetSel')?.addEventListener('change', refreshAgentPromptInBox);
    main.querySelector('#agPromptIn')?.addEventListener('input', e => { agentDraftOverride = e.currentTarget.value; });
    main.querySelector('#agCopyPromptBtn')?.addEventListener('click', async () => {
      const video_path = (main.querySelector('#agVideo')?.value || '').trim();
      const title = (main.querySelector('#agTitle')?.value || '').trim();
      const prompt_text = (main.querySelector('#agPromptIn')?.value || '').trim();
      try {
        let full = prompt_text;
        if (video_path) {
          const res = await PS.api('POST', `/api/cut/${cutId}/agent-prepare`, { video_path, title, prompt_text, include_coupling_footer: true });
          PS.S.cutProject = { ...PS.S.cutProject, ...res.cutProject };
          full = res.workspace?.fullPrompt || prompt_text;
        }
        await navigator.clipboard?.writeText(full);
        PS.toast('已复制完整剪辑提示词（含工作台落盘路径约定） ✓', 'good');
      } catch (err) {
        navigator.clipboard?.writeText(prompt_text);
        PS.toast('已复制提示词 ✓', 'good');
      }
    });
    main.querySelector('#agDispatchBtn')?.addEventListener('click', async e => {
      const video_path = (main.querySelector('#agVideo')?.value || '').trim();
      const title = (main.querySelector('#agTitle')?.value || '').trim();
      const prompt_text = (main.querySelector('#agPromptIn')?.value || '').trim();
      if (!video_path) return PS.toast('请先选择本机原片路径', 'warn');
      if (!prompt_text) return PS.toast('剪辑提示词不能为空', 'warn');
      const selVal = main.querySelector('#agDispatchSel')?.value || 'cli';
      const isOrca = selVal.startsWith('orca:');
      const dispatch_mode = isOrca ? 'orca' : 'cli';
      const orca_agent = isOrca ? selVal.slice(5) : '';
      const btn = e.currentTarget;
      const oldHtml = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = isOrca ? '正在 Orca 拉起剪辑会话…' : '正在派发后台 Agent CLI…';
      try {
        const res = await PS.api('POST', `/api/cut/${cutId}/agent-dispatch`, {
          video_path,
          title,
          prompt_text,
          include_coupling_footer: true,
          dispatch_mode,
          orca_agent,
          focus_orca: true,
        });
        if (res.cutProject) PS.S.cutProject = { ...PS.S.cutProject, ...res.cutProject };
        PS.save();
        if (res.transport === 'orca') {
          PS.toast(`已在 Orca 开启可见剪辑对话（${orca_agent}）！工作台将自动检测成片落盘 ✓`, 'good');
          PS.pages.cut();
        } else if (res.job) {
          watchJob(res.job, j => {
            if (j.result?.publishEpisode?.id) PS.setActivePubEp(j.result.publishEpisode.id);
          });
        } else {
          PS.pages.cut();
        }
      } catch (err) {
        PS.toast(err.message || '派发剪辑 Agent 失败', 'warn');
        btn.disabled = false;
        btn.innerHTML = oldHtml;
      }
    });
    main.querySelector('#agPollNowBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const r = await PS.api('GET', `/api/cut/${cutId}/agent-poll?force=true`);
        if (r.cutProject) PS.S.cutProject = { ...PS.S.cutProject, ...r.cutProject };
        if (r.completed || r.status === 'done') {
          if (r.publishEpisode?.id) PS.setActivePubEp(r.publishEpisode.id);
          await PS.syncFromBackend();
          PS.toast('已检测到成片并自动耦合入库发布台 ✓', 'good');
        } else if (r.writing) {
          PS.toast('检测到成片正在写入中，请稍候几秒再试', 'info');
        } else {
          PS.toast('暂未在约定目录检测到新成片 MP4，Agent 可能仍在剪辑中', 'warn');
        }
        PS.pages.cut();
      } catch (err) {
        PS.toast(err.message || '检测失败', 'warn');
        btn.disabled = false;
      }
    });
    main.querySelector('#agOpenFolderBtn')?.addEventListener('click', () => {
      if (cp.agentFolder) PS.api('POST', '/api/system/open-folder', { path: cp.agentFolder }).catch(() => {});
    });
    main.querySelector('#agCopySessionBtn')?.addEventListener('click', () => {
      const txt = cp.agentResumeCmd || cp.agentSessionId || '';
      if (txt) {
        navigator.clipboard?.writeText(txt);
        PS.toast('已复制会话恢复信息 ✓', 'good');
      }
    });
    main.querySelector('#agSendRevisionBtn')?.addEventListener('click', async e => {
      const note = (main.querySelector('#agRevisionIn')?.value || '').trim();
      if (!note) return PS.toast('请输入你想让 Agent 微调的修改意见', 'warn');
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await PS.api('POST', `/api/cut/${cutId}/agent-dispatch`, { revision_note: note });
        if (res.cutProject) PS.S.cutProject = { ...PS.S.cutProject, ...res.cutProject };
        PS.save();
        if (res.job) {
          watchJob(res.job, j => {
            if (j.result?.publishEpisode?.id) PS.setActivePubEp(j.result.publishEpisode.id);
          });
        } else {
          PS.toast('已追发修改意见到原 Orca 对话会话，工作台将继续自动监测新成片 ✓', 'good');
          PS.pages.cut();
        }
      } catch (err) {
        PS.toast(err.message || '追发修改意见失败', 'warn');
        btn.disabled = false;
      }
    });
    main.querySelector('#agPickManualMp4Btn')?.addEventListener('click', async () => {
      const p = await PS.pickNativePath({ mode: 'file', exts: ['mp4', 'mov'] });
      if (p) main.querySelector('#agManualMp4In').value = p;
    });
    main.querySelector('#agPickManualDocBtn')?.addEventListener('click', async () => {
      const p = await PS.pickNativePath({ mode: 'file', exts: ['md', 'txt'] });
      if (p) main.querySelector('#agManualDocIn').value = p;
    });
    main.querySelector('#agManualCompleteBtn')?.addEventListener('click', async e => {
      const output_video = (main.querySelector('#agManualMp4In')?.value || '').trim();
      const doc_path = (main.querySelector('#agManualDocIn')?.value || '').trim();
      e.currentTarget.disabled = true;
      try {
        const res = await PS.api('POST', `/api/cut/${cutId}/agent-complete`, { output_video, doc_path });
        if (res.cutProject) PS.S.cutProject = { ...PS.S.cutProject, ...res.cutProject };
        if (res.publishEpisode?.id) PS.setActivePubEp(res.publishEpisode.id);
        await PS.syncFromBackend();
        PS.toast('成片已验收并自动入库发布台，可直接去生成封面与自动发布 ✓', 'good');
        PS.pages.cut();
      } catch (err) {
        PS.toast(err.message || '入库失败', 'warn');
        e.currentTarget.disabled = false;
      }
    });
    main.querySelector('#agGoCoverBtn')?.addEventListener('click', async () => {
      if (cp.publishEpisodeId) PS.setActivePubEp(cp.publishEpisodeId);
      await PS.syncFromBackend();
      location.hash = '#pub-pack';
    });
    main.querySelector('#agGoPublishBtn')?.addEventListener('click', async () => {
      if (cp.publishEpisodeId) PS.setActivePubEp(cp.publishEpisodeId);
      await PS.syncFromBackend();
      location.hash = '#pub-confirm';
    });
    main.querySelector('#agCopyDocBtn')?.addEventListener('click', () => {
      if (cp.agentDocContent) {
        navigator.clipboard?.writeText(cp.agentDocContent);
        PS.toast('已复制 Agent 剪辑手法文档 ✓', 'good');
      }
    });
    main.querySelector('#agSaveDocAsPresetBtn')?.addEventListener('click', async () => {
      const name = window.prompt('给这套可复现风格模板起个名字：', `${cp.title || '视频'} · 风格复现版`);
      if (!name || !name.trim()) return;
      const presetPrompt = `{{video_path}}    这是我的新视频地址  请你完全复现下面这份剪辑手法文档中的整体风格、剪辑节奏、花字位置、动效和配乐思路来剪辑这条视频（不要调用任何skill，按文档里的细节稳定复现）：\n\n${cp.agentDocContent || ''}`;
      const nextPresets = [...presets, { id: `preset_${Date.now()}`, name: name.trim(), prompt: presetPrompt }];
      PS.S.settings.cutAgentPromptPresets = nextPresets;
      await PS.api('PUT', '/api/settings', { cutAgentPromptPresets: nextPresets }).catch(() => {});
      PS.save();
      PS.toast(`已保存复现模板「${name.trim()}」，下条视频可在剪辑页下拉一键套用 ✓`, 'good');
      PS.pages.cut();
    });

    // Step 1: 导入原片/SRT + 后台离线转写
    main.querySelector('#pickVideoBtn')?.addEventListener('click', async () => {
      const p = await PS.pickNativePath({ mode: 'file', exts: ['mp4', 'mov', 'mkv', 'm4v'] });
      if (p) main.querySelector('#ciVideo').value = p;
    });
    main.querySelector('#pickSrtBtn')?.addEventListener('click', async () => {
      const p = await PS.pickNativePath({ mode: 'file', exts: ['srt'] });
      if (p) main.querySelector('#ciSrt').value = p;
    });
    const readyProjs = (PS.S.projects?.projects || []).filter(p => p.videoPath).slice(0, 6);
    main.querySelectorAll('[data-pick-proj]').forEach(b => b.onclick = async () => {
      const p = readyProjs[+b.dataset.pickProj];
      if (!p) return;
      if (mode === 'agent') {
        if (main.querySelector('#agTitle')) main.querySelector('#agTitle').value = p.title || p.name;
        if (main.querySelector('#agVideo')) main.querySelector('#agVideo').value = p.videoPath;
        await prepareAgentMedia();
        return;
      }
      main.querySelector('#ciTitle').value = p.title || p.name;
      main.querySelector('#ciVideo').value = p.videoPath;
    });
    main.querySelector('#ciLoadBtn')?.addEventListener('click', async e => {
      const video_path = main.querySelector('#ciVideo').value.trim();
      const srt_path = main.querySelector('#ciSrt').value.trim();
      const title = main.querySelector('#ciTitle').value.trim();
      e.currentTarget.disabled = true;
      try {
        const res = await PS.api('POST', `/api/cut/${cutId}/import-media`, { video_path, srt_path, title, mode });
        PS.S.cutProject = { ...PS.S.cutProject, ...res.cutProject };
        PS.save();
        PS.toast(srt_path ? '已载入视频与 SRT 字幕，直接进入第 2 步 ✓' : '原片校验通过！点击「2. 本机离线转写」生成逐字稿', 'good');
        if (srt_path) cutStep = 'plan';
        PS.pages.cut();
      } catch (err) {
        PS.toast(err.message || '导入失败', 'warn');
        e.currentTarget.disabled = false;
      }
    });
    main.querySelector('#ciTranscribeBtn')?.addEventListener('click', async e => {
      const video_path = main.querySelector('#ciVideo').value.trim();
      if (!video_path) return PS.toast('请先填好本机原片 .mp4 / .mov 路径', 'warn');
      e.currentTarget.disabled = true;
      try {
        await PS.api('POST', `/api/cut/${cutId}/import-media`, {
          video_path, srt_path: '', title: main.querySelector('#ciTitle').value.trim(), mode,
        });
        const res = await PS.api('POST', `/api/cut/${cutId}/transcribe`, { video_path, lang: 'zh' });
        watchJob(res.job, () => { cutStep = 'plan'; });
      } catch (err) {
        PS.toast(err.message || '启动转写失败', 'warn');
        e.currentTarget.disabled = false;
      }
    });
    main.querySelector('#toPlanBtn')?.addEventListener('click', () => { cutStep = 'plan'; PS.pages.cut(); });
    main.querySelector('#toRenderBtn')?.addEventListener('click', () => { cutStep = 'render'; PS.pages.cut(); });

    // Step 2: 删口误 / 勾 Hook / 停顿阈值 / 独立剪辑 Agent 排镜头 / 播放器点句跳秒
    main.querySelectorAll('[data-seek]').forEach(btn => btn.onclick = () => {
      const vid = main.querySelector('#cutPreviewVid');
      if (!vid) return;
      vid.currentTime = Math.max(0, Number(btn.dataset.seek || 0));
      vid.play().catch(() => {});
    });
    main.querySelectorAll('[data-hk]').forEach(el => el.onclick = async e => {
      e.stopPropagation();
      const i = +el.dataset.hk;
      cp.hookIdx = hookIdx.includes(i) ? hookIdx.filter(x => x !== i) : [...hookIdx, i].slice(0, 20).sort((a, b) => a - b);
      await syncCutPatch({ hook_idx: cp.hookIdx });
      PS.pages.cut();
    });
    main.querySelectorAll('[data-drop]').forEach(el => el.onclick = async () => {
      const i = +el.dataset.drop;
      cp.dropIdx = dropIdx.includes(i) ? dropIdx.filter(x => x !== i) : [...dropIdx, i].sort((a, b) => a - b);
      if (cp.dropIdx.includes(i) && (cp.hookIdx || []).includes(i)) {
        cp.hookIdx = cp.hookIdx.filter(x => x !== i);
      }
      await syncCutPatch({ drop_idx: cp.dropIdx, hook_idx: cp.hookIdx });
      PS.pages.cut();
    });
    main.querySelectorAll('[data-pause]').forEach(b => b.onclick = async () => {
      cp.pauseS = Number(b.dataset.pause);
      await syncCutPatch({ pause_s: cp.pauseS });
      PS.pages.cut();
    });
    main.querySelectorAll('[data-den]').forEach(b => b.onclick = async () => {
      cp.density = b.dataset.den;
      await syncCutPatch({ density: cp.density });
      PS.pages.cut();
    });
    main.querySelector('#translateSrtBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = 'AI 翻译英文 .srt 中…';
      try {
        const res = await PS.api('POST', `/api/cut/${cutId}/translate-srt`, { target_lang: 'en', bilingual: false });
        if (res.cutProject) PS.S.cutProject = { ...PS.S.cutProject, ...res.cutProject };
        PS.toast(`已生成英文外挂字幕（${res.cues} 句）→ ${res.path}`, 'good');
        PS.modal({
          title: `英文 .srt 字幕已导出（${res.cues} 句）`,
          wide: true,
          body: `<div class="stack tight">
            <div class="sub mono" style="font-size:12px">文件路径：${PS.esc(res.path)}</div>
            <pre class="codebox">${PS.esc(res.preview || '')}</pre>
          </div>`,
          foot: `<button class="btn primary" data-close>关闭</button>`,
        });
      } catch (err) {
        PS.toast(err.message || '英文字幕生成失败', 'warn');
      } finally {
        btn.disabled = false; btn.innerHTML = old;
      }
    });
    main.querySelector('#proofreadSubsBtn')?.addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      try {
        const res = await PS.api('POST', `/api/cut/${cutId}/proofread`, {});
        watchJob(res.job);
      } catch (err) {
        PS.toast(err.message || 'AI 字幕校对启动失败', 'warn');
        e.currentTarget.disabled = false;
      }
    });
    main.querySelector('#aiPlanBtn')?.addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      try {
        const res = await PS.api('POST', `/api/cut/${cutId}/ai-plan`, {});
        watchJob(res.job);
      } catch (err) {
        PS.toast(err.message || '独立剪辑 Agent 规划失败', 'warn');
        e.currentTarget.disabled = false;
      }
    });
    main.querySelectorAll('[data-pick-shot]').forEach(el => el.onclick = e => {
      if (e.target.closest('button,textarea')) return;
      const sid = +el.dataset.pickShot;
      if (sid) { cp.selectedShot = sid; PS.pages.cut(); }
    });
    main.querySelectorAll('[data-swap]').forEach(b => b.onclick = async () => {
      const s = (cp.shots || []).find(x => x.id === +b.dataset.swap);
      if (!s) return;
      const styles = ['画中画 · 居中大字弹出', '数据高亮卡（焦橙冲击）', '左右分屏对比动效', '关键词阶梯浮现', '录屏特写放大'];
      s.style = styles[(styles.indexOf(s.style) + 1) % styles.length];
      await syncCutPatch({ shots: cp.shots });
      PS.pages.cut();
    });

    // Step 3: 渲染与落盘
    main.querySelectorAll('[data-aspect]').forEach(b => b.onclick = () => {
      cp.aspect = b.dataset.aspect;
      PS.save();
      PS.pages.cut();
    });
    main.querySelectorAll('[data-sub]').forEach(b => b.onclick = async () => {
      cp.burnSubs = b.dataset.sub === '1';
      await syncCutPatch({ burn_subs: cp.burnSubs });
      PS.pages.cut();
    });
    main.querySelector('#runRenderBtn')?.addEventListener('click', async e => {
      e.currentTarget.disabled = true;
      try {
        const res = await PS.api('POST', `/api/cut/${cutId}/render`, {
          mode, drop_idx: cp.dropIdx || [], hook_idx: cp.hookIdx || [], pause_s: cp.pauseS || 0.8, burn_subs: !!cp.burnSubs, aspect: cp.aspect || 'keep',
        });
        watchJob(res.job);
      } catch (err) {
        PS.toast(err.message || '渲染启动失败', 'warn');
        e.currentTarget.disabled = false;
      }
    });
    main.querySelector('#copyPrompt')?.addEventListener('click', () => {
      const pTxt = `按 ~/.park-studio/projects/EP${cp.episode}/worktable.json 里的 Hook（第 ${hookIdx.join('、') || '无'} 句）和 ${(cp.shots || []).length} 个动效镜头表，用 park-video-v2 剪辑 ${cp.sourceFile}（${cp.burnSubs ? '烧字幕' : '不烧字幕'}），成片输出到统一工程目录 final/上传/。`;
      navigator.clipboard?.writeText(pTxt);
      PS.toast('已复制备用渲染指令 ✓', 'good');
    });
    main.querySelector('#dlSpec')?.addEventListener('click', async () => {
      const res = await PS.api('POST', `/api/cut/${cutId}/export-worktable`);
      PS.toast(`已导出到：${res.path}`, 'good');
      PS.modal({
        title: `worktable.json 已落盘：${res.path}`, wide: true,
        body: `<pre class="codebox">${PS.esc(JSON.stringify(res.payload, null, 2))}</pre>`,
        foot: `<button class="btn primary" data-close>关闭</button>`,
      });
    });
  };

  PS.pages['cut-done'] = function () {
    const readyProjs = (PS.S.projects?.projects || []).filter(p => p.videoPath);
    PS.shell('cut-done', [['剪辑工作台', '#cut'], ['剪好了', '#cut-done']], `
      <div class="ph"><div><h1>剪好了（统一工程目录成片）</h1><p>扫描自 <code class="mono">${PS.esc(PS.S.projects?.root || '')}</code>，共 ${readyProjs.length} 个可直接载入发布工作台的成片工程。</p></div></div>
      <div class="stack tight">
        ${readyProjs.map(p => `<div class="card row" style="padding:13px 16px">
          <div class="min0 grow"><b>${PS.esc(p.name)}</b><div class="sub mono clip1" style="font-size:12px">${PS.esc(p.videoPath)}</div></div>
          <a class="btn primary s" href="#pub-pack">载入发布打包 ›</a>
        </div>`).join('') || '<div class="card sub">暂无已剪好的成片，去「剪辑中」一键粗剪即可自动落盘到这里。</div>'}
      </div>
    `, 'mid');
  };
})();

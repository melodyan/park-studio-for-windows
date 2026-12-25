/* 发布工作台（待发 / 打包 / 确认·自研专用Chrome填表 / 已发·矩阵与日历） + 复盘工作台（同龄复盘与抖音分析 / 转化归因） */
(function () {
  'use strict';
  const PS = window.PS;

  const STATE_META = {
    published:     { label: '已发 · 已取链', cls: 'good' },
    scheduled:     { label: '已定时', cls: 'info' },
    awaiting_user: { label: '填好 · 等你点发', cls: 'wait' },
    running:       { label: '专用 Chrome 填表中…', cls: 'accent' },
    failed:        { label: '上传 / 填表失败', cls: 'warn' },
    planned:       { label: '待开跑', cls: '' },
  };

  let curPubEpId = null;
  let showArchivedPub = false;

  // ==================== 发布包装 Agent 状态与模板（标题 / 封面 / 分平台文案 / 三合一） ====================
  const PACK_DEFAULT_TPLS = {
    titles: '{{video_path}}    这是我的成片视频地址\n当前暂定主题：{{title}}\n口播逐字稿 / 稿件参考：{{script_path}}\n\n我想让你帮我为这条视频起 6 个高点击率、彼此角度完全不同的备选标题（每条附带点击动机、观众为什么会点、以及配套的封面大字），不要调用任何skill   完全用你自己的判断、你的审美、你对人性和短视频点击心理的理解来做   做完后，请你出一份详细的标题策略与复现文档，把你这次的切入角度、标题句式、用词习惯、反差/钩子是怎么设计的、封面大字是怎么和标题搭配的，尽量写得详细一点   你写完后  我会尝试用其他视频  看看能不能稳定的复现出这个标题水准',
    covers: '{{video_path}}    这是我的成片视频地址\n当前主标题 / 封面大字：{{cover_headline}}\n可选副标题 / 卖点标签：{{cover_subtitle}}\n封面输出目录：{{upload_dir}}\n\n我想让你帮我为这条视频设计并生成 3 个比例的高点击率封面（竖版 3:4/9:16、横版 4:3、16:9 横版），体现出你的审美   不要调用任何skill   完全用你自己的能力   你的审美  你的构图与配色想法来做   做好之后，请你出一份详细的封面设计文档，把你这次的选帧/人物处理逻辑、整体风格与配色、字体与排版比例、花字/装饰元素位置、光影与细节处理，帮我整理成一份完整的文档，尽量写的详细一点   你写完后  我会尝试用其他视频  看看能不能稳定的复现出这套封面风格出来',
    copy: '{{video_path}}    这是我的成片视频地址\n当前主标题：{{title}}\n口播逐字稿 / 稿件参考：{{script_path}}\n当前已启用平台及语言/载体策略：\n{{platforms_summary}}\n\n我想让你帮我为上面每个平台写出真正原生的标题、正文/简介和话题标签（英文平台写成地道英文独立内容，绝不生硬机翻或让英文纯文字/图文帖去提看中文视频），不要调用任何skill   完全用你自己的能力   你的语感和表达审美来做   写完之后，请你出一份详细的分平台文案策略与复现文档，把你对每个平台的语气定位、开头钩子、段落结构、互动/引导话术、话题标签选择规则整理成一份完整的文档，尽量写的详细一点   你写完后  我会尝试用其他视频  看看能不能稳定的复现出这套文案水准',
    all: '{{video_path}}    这是我的成片视频地址\n当前暂定主题：{{title}}\n口播逐字稿 / 稿件参考：{{script_path}}\n封面大字参考：{{cover_headline}}  副标题参考：{{cover_subtitle}}\n封面输出目录：{{upload_dir}}\n当前已启用平台及语言/载体策略：\n{{platforms_summary}}\n\n我想让你把这条视频的发布包装三件事（① 6 个不同动机的备选标题 + ② 3 比例封面：3:4/9:16 竖、4:3 横、16:9 横 + ③ 上述各平台专属文案与标签）整体统筹起来一次性做完，保持视觉与文案风格高度统一，体现出你的审美   不要调用任何skill   完全用你自己的能力   你的审美  你的想法来做   全部完成后，请你出一份详细的发布包装复现文档，把你的整体创意主线、标题方法、封面设计参数（配色/字体/排版/选帧）、以及各平台文案规则整理成一份完整的文档，尽量写的详细一点   你写完后  我会尝试用其他视频  看看能不能稳定的复现出整套包装风格',
  };
  const PACK_KIND_UI = {
    titles: { label: '选标题', cfgKey: 'packTitlesPromptTemplate', docLabel: '标题策略与复现文档' },
    covers: { label: '封面工坊', cfgKey: 'packCoversPromptTemplate', docLabel: '封面设计与复现文档' },
    copy:   { label: '分平台文案', cfgKey: 'packCopyPromptTemplate', docLabel: '分平台文案与复现文档' },
    all:    { label: '三合一全套包装', cfgKey: 'packAllPromptTemplate', docLabel: '发布包装完整复现文档' },
  };
  const PACK_KINDS = ['titles', 'covers', 'copy', 'all'];
  const packOpenPanels = {};    // { `${epId}:${kind}`: true/false }
  const packPromptVisible = {}; // { `${epId}:${kind}`: true/false }（默认隐藏大段提示词）
  const packDraftOverrides = {}; // { `${epId}:${kind}`: string }
  const packEditingPlats = {};  // { `${epId}:${pid}`: true/false }（分平台文案卡片内联编辑态）
  const packActiveJobs = {};     // { `${epId}:${kind}`: jobObj }
  const packJobTimers = {};      // { `${epId}:${kind}`: timerId }
  let packWatchTimer = null;

  function openCoverLightbox(items, startIdx = 0) {
    if (!Array.isArray(items) || !items.length) return;
    let idx = Math.max(0, Math.min(startIdx, items.length - 1));
    let zoom = 0; // 0 = fit-to-window; >0 = multiplier of naturalWidth (0.5 .. 3.0)

    const overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:120;background:rgba(10,11,14,.92);backdrop-filter:blur(8px);display:flex;flex-direction:column;color:#f3f4f6';
    overlay.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;padding:12px 18px;border-bottom:1px solid rgba(255,255,255,.1);flex-wrap:wrap">
        <div class="min0" style="display:flex;flex-direction:column;gap:2px;margin-right:auto">
          <b id="lbTitle" style="font-size:14px"></b>
          <span id="lbPath" class="mono clip1" style="font-size:11px;color:rgba(255,255,255,.6);max-width:46vw"></span>
        </div>
        <button type="button" class="btn s" id="lbZoomOut" title="缩小 (-)">－</button>
        <button type="button" class="btn s" id="lbZoomLbl" title="点击切换适应窗口 / 100% / 150% / 200%" style="min-width:86px">适应窗口</button>
        <button type="button" class="btn s" id="lbZoomIn" title="放大 (+)">＋</button>
        <button type="button" class="btn ghost s" id="lbReset" style="color:#d1d5db">重置</button>
        <button type="button" class="btn ghost s" id="lbOpenTab" style="color:#d1d5db">新标签打开</button>
        <button type="button" class="btn ghost s" id="lbOpenDir" style="color:#d1d5db">📂 打开目录</button>
        <button type="button" class="btn s" id="lbClose">关闭 (Esc)</button>
      </div>
      <div id="lbStage" style="position:relative;flex:1;overflow:auto;display:flex;align-items:center;justify-content:center;padding:24px">
        <img id="lbImg" alt="" style="border-radius:10px;box-shadow:0 18px 60px rgba(0,0,0,.6);background:#111;user-select:none">
      </div>
      ${items.length > 1 ? `
        <div style="display:flex;align-items:center;justify-content:center;gap:14px;padding:10px 18px;border-top:1px solid rgba(255,255,255,.1)">
          <button type="button" class="btn s" id="lbPrev">‹ 上一张</button>
          <span id="lbPager" class="mono" style="font-size:12px;color:rgba(255,255,255,.72)"></span>
          <button type="button" class="btn s" id="lbNext">下一张 ›</button>
        </div>
      ` : ''}
    `;

    const imgEl = overlay.querySelector('#lbImg');
    const titleEl = overlay.querySelector('#lbTitle');
    const pathEl = overlay.querySelector('#lbPath');
    const zoomBtn = overlay.querySelector('#lbZoomLbl');
    const pagerEl = overlay.querySelector('#lbPager');
    const stageEl = overlay.querySelector('#lbStage');

    const applyZoom = () => {
      if (zoom <= 0) {
        imgEl.style.width = '';
        imgEl.style.maxWidth = '92vw';
        imgEl.style.maxHeight = '78vh';
        imgEl.style.objectFit = 'contain';
        imgEl.style.cursor = 'zoom-in';
        zoomBtn.textContent = '适应窗口';
      } else {
        const natW = imgEl.naturalWidth || 960;
        imgEl.style.maxWidth = 'none';
        imgEl.style.maxHeight = 'none';
        imgEl.style.width = `${Math.round(natW * zoom)}px`;
        imgEl.style.objectFit = '';
        imgEl.style.cursor = 'zoom-out';
        zoomBtn.textContent = `${Math.round(zoom * 100)}%`;
      }
    };

    const renderItem = () => {
      const it = items[idx];
      zoom = 0;
      titleEl.textContent = `${it.label} · ${idx + 1} / ${items.length}`;
      pathEl.textContent = it.path || '';
      imgEl.alt = it.label || '';
      imgEl.src = it.url;
      if (pagerEl) pagerEl.textContent = `${idx + 1} / ${items.length}`;
      applyZoom();
    };

    const stepZoom = delta => {
      if (zoom <= 0) zoom = delta > 0 ? 1.0 : 0.75;
      else zoom = Math.max(0.5, Math.min(3.0, Math.round((zoom + delta) * 100) / 100));
      applyZoom();
    };

    const cycleZoom = () => {
      const stops = [0, 1.0, 1.5, 2.0];
      const curIdx = stops.findIndex(v => Math.abs(v - zoom) < 0.05);
      zoom = stops[(curIdx + 1) % stops.length];
      applyZoom();
    };

    const close = () => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
    };

    const onKey = e => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft' && items.length > 1) { idx = (idx - 1 + items.length) % items.length; renderItem(); }
      else if (e.key === 'ArrowRight' && items.length > 1) { idx = (idx + 1) % items.length; renderItem(); }
      else if (e.key === '+' || e.key === '=') stepZoom(0.25);
      else if (e.key === '-' || e.key === '_') stepZoom(-0.25);
      else if (e.key === '0') { zoom = 0; applyZoom(); }
    };

    imgEl.onclick = e => { e.stopPropagation(); zoom = zoom <= 0 ? 1.0 : 0; applyZoom(); };
    stageEl.onclick = e => { if (e.target === stageEl) close(); };
    stageEl.addEventListener('wheel', e => {
      e.preventDefault();
      stepZoom(e.deltaY < 0 ? 0.2 : -0.2);
    }, { passive: false });
    overlay.querySelector('#lbZoomIn').onclick = () => stepZoom(0.25);
    overlay.querySelector('#lbZoomOut').onclick = () => stepZoom(-0.25);
    overlay.querySelector('#lbZoomLbl').onclick = cycleZoom;
    overlay.querySelector('#lbReset').onclick = () => { zoom = 0; applyZoom(); };
    overlay.querySelector('#lbOpenTab').onclick = () => window.open(items[idx].url, '_blank', 'noopener');
    overlay.querySelector('#lbOpenDir').onclick = () => {
      const p = items[idx].path;
      if (p) PS.api('POST', '/api/system/open-folder', { path: p }).catch(() => {});
    };
    overlay.querySelector('#lbClose').onclick = close;
    overlay.querySelector('#lbPrev')?.addEventListener('click', () => { idx = (idx - 1 + items.length) % items.length; renderItem(); });
    overlay.querySelector('#lbNext')?.addEventListener('click', () => { idx = (idx + 1) % items.length; renderItem(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    renderItem();
  }

  function pKey(epId, kind) { return `${epId}:${kind}`; }

  function stopPackWatch() {
    if (packWatchTimer) { clearInterval(packWatchTimer); packWatchTimer = null; }
  }
  function stopPackJobPoll(key) {
    if (packJobTimers[key]) { clearInterval(packJobTimers[key]); delete packJobTimers[key]; }
  }

  function resolvePackAgentPrefs() {
    const s = PS.S.settings || {};
    const orcaInfo = (PS.S.cutEnv || {}).orca || { installed: false, agents: [] };
    const rawBackend = (s.packAgentBackend || 'inherit_cut').toLowerCase();
    const cutBackend = (s.cutAgentBackend || 'inherit').toLowerCase();
    let label = '';
    if (rawBackend === 'inherit_cut') {
      label = cutBackend !== 'inherit'
        ? `${cutBackend}${s.packAgentModel || s.cutAgentModel ? ' / ' + (s.packAgentModel || s.cutAgentModel) : ''}`
        : `跟随全局 (${s.aiBackend || 'gemini'})`;
    } else if (rawBackend === 'inherit') {
      label = `跟随全局 (${s.aiBackend || 'gemini'})`;
    } else {
      label = `${rawBackend}${s.packAgentModel ? ' / ' + s.packAgentModel : ''}`;
    }
    const rawDm = (s.packAgentDispatchMode || 'inherit_cut').toLowerCase();
    const effDm = rawDm === 'inherit_cut' ? (s.cutAgentDispatchMode || 'orca') : rawDm;
    const defaultDispatch = effDm === 'orca' && orcaInfo.installed ? 'orca' : 'cli';
    const rawOa = s.packAgentOrcaAgent || 'inherit_cut';
    const defaultOrcaAgent = rawOa === 'inherit_cut' ? (s.cutAgentOrcaAgent || orcaInfo.agents?.[0]?.id || 'antigravity') : rawOa;
    return { label, defaultDispatch, defaultOrcaAgent, orcaInfo };
  }

  function getPackState(ep, kind) {
    return ((ep?.publishJson || {}).agent_pack || {})[kind] || {};
  }

  function getPackPresets(kind) {
    const all = (PS.S.settings || {}).packPromptPresets;
    if (all && typeof all === 'object' && Array.isArray(all[kind])) return all[kind];
    return [];
  }

  function buildPlatformsSummaryClient() {
    return PS.activePlats().map(pid => {
      const p = PS.PLATFORMS[pid] || { name: pid };
      const def = {
        douyin: { lang: 'zh', format: 'video' }, xhs: { lang: 'zh', format: 'video' },
        bilibili: { lang: 'zh', format: 'video' }, channels: { lang: 'zh', format: 'video' },
        youtube: { lang: 'zh', format: 'video' }, wechat: { lang: 'zh', format: 'image_text' },
        instagram: { lang: 'en', format: 'image_text' }, meta: { lang: 'en', format: 'image_text' },
        tiktok: { lang: 'en', format: 'image_text' }, linkedin: { lang: 'en', format: 'text' },
        x: { lang: 'en', format: 'text' }, threads: { lang: 'en', format: 'text' },
      }[pid] || { lang: 'en', format: 'text' };
      const st = ((PS.S.settings || {}).platformStrategy || {})[pid] || def;
      const lang = st.lang || def.lang;
      const fmt = st.format || def.format;
      const lTxt = lang === 'en' ? 'EN 英文' : lang === 'bilingual' ? '中英双语' : 'ZH 中文';
      const fTxt = fmt === 'video' ? '视频' : fmt === 'image_text' ? '图文（不传中文视频）' : '纯文字（不传视频）';
      return `- ${pid}（${p.name}）：语言=${lTxt}；载体=${fTxt}`;
    }).join('\n');
  }

  function fillPackPromptTemplate(kind, tpl, ep, extra) {
    const meta = PACK_KIND_UI[kind];
    let out = String(tpl || '').trim() || PACK_DEFAULT_TPLS[kind];
    const ex = extra || {};
    const epFolder = (ep.publishJson || {}).folder || '';
    const uploadDir = ex.upload_dir || (epFolder ? `${epFolder.replace(/[\\/]$/, '')}/final/上传` : 'final/上传');
    const map = {
      video_path: ex.video_path || ep.videoPath || '（暂无本地成片路径，请结合口播原文创作）',
      title: ex.title || ep.publishJson?.title || ep.title || '',
      cover_headline: ex.cover_headline || document.getElementById('covHeadlineIn')?.value?.trim() || ep.publishJson?.cover_headline || ep.publishJson?.title || ep.title || '',
      cover_subtitle: ex.cover_subtitle || document.getElementById('covSubtitleIn')?.value?.trim() || '无',
      platforms_summary: ex.platforms_summary || buildPlatformsSummaryClient(),
      upload_dir: uploadDir,
      script_path: ex.script_path || (epFolder ? `${epFolder.replace(/[\\/]$/, '')}/analysis/口播原文与背景.md` : 'analysis/口播原文与背景.md'),
      doc_path: ex.doc_path || '',
    };
    Object.entries(map).forEach(([k, v]) => {
      out = out.split(`{{${k}}}`).join(String(v || ''));
      out = out.split(`\${${k}}`).join(String(v || ''));
    });
    return out;
  }

  function packStatusBadge(ep, kind) {
    const st = getPackState(ep, kind);
    const key = pKey(ep.id, kind);
    const job = packActiveJobs[key];
    if (job?.state === 'running' || st.status === 'running' || st.status === 'waiting_output') {
      return '<span class="pill accent" style="font-size:10.5px;padding:1px 7px">● Agent 执行中</span>';
    }
    if (st.status === 'done') {
      return '<span class="pill good" style="font-size:10.5px;padding:1px 7px">✓ 已完成</span>';
    }
    return '';
  }

  function renderPackAgentPanel(ep, kind) {
    const key = pKey(ep.id, kind);
    const st = getPackState(ep, kind);
    const job = packActiveJobs[key];
    const isRunning = st.status === 'running' || st.status === 'waiting_output' || job?.state === 'running';
    const isOpen = !!packOpenPanels[key] || isRunning;
    if (!isOpen) return '';

    const meta = PACK_KIND_UI[kind];
    const prefs = resolvePackAgentPrefs();
    const presets = getPackPresets(kind);
    const defTpl = String((PS.S.settings || {})[meta.cfgKey] || '').trim() || PACK_DEFAULT_TPLS[kind];
    const promptVal = packDraftOverrides[key] !== undefined
      ? packDraftOverrides[key]
      : (st.promptDraft || fillPackPromptTemplate(kind, defTpl, ep));
    const promptVisible = !!packPromptVisible[key];
    const promptLen = String(promptVal || '').replace(/\s/g, '').length;

    return `<div class="card stack tight" data-pack-panel="${kind}" style="margin-top:6px;padding:13px 15px;border:1px solid color-mix(in srgb,var(--accent) 32%,var(--line-soft));background:color-mix(in srgb,var(--accent-soft) 18%,var(--surface))">
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <span class="pill accent" style="font-size:11px">${meta.label} · Agent 审核台</span>
        ${isRunning ? '<span class="pill accent" style="font-size:11px">● 正在执行（自动监测落盘）</span>' : st.status === 'done' ? '<span class="pill good" style="font-size:11px">✓ 已验收并入库</span>' : '<span class="sub" style="font-size:11.5px">默认不调用 Skill · 自主发挥</span>'}
        <span class="grow"></span>
        ${presets.length ? `<select data-pack-preset="${kind}" style="width:185px;font-size:12px"><option value="">使用设置默认模板</option>${presets.map((pr, idx) => `<option value="${idx}">${PS.esc(pr.name || `复现模板 ${idx + 1}`)}</option>`).join('')}</select>` : ''}
        <a class="btn ghost s" href="#settings/pack-prompt" style="font-size:11.5px">去设置改模板 ⚙</a>
        <button type="button" class="btn ghost s" data-pack-close="${kind}" style="font-size:11.5px">收起</button>
      </div>

      <div class="row" style="flex-wrap:wrap;gap:8px;padding:7px 10px;border-radius:8px;background:var(--sunk)">
        <span class="sub" style="font-size:12px">${promptVisible ? `当前提示词（${promptLen} 字）` : `提示词已按模板填好 · ${promptLen} 字（已隐藏，可直接派发）`}</span>
        <span class="grow"></span>
        <button type="button" class="btn ghost s" data-pack-toggle-prompt="${kind}" style="font-size:11.5px">${promptVisible ? '隐藏提示词' : '展开查看 / 微调'}</button>
      </div>

      <div class="stack tight" ${promptVisible ? '' : 'hidden'}>
        <textarea data-pack-prompt="${kind}" rows="6" style="font-size:12.5px;line-height:1.6" placeholder="审核或微调发给 Agent 的提示词…">${PS.esc(promptVal)}</textarea>

        <details class="sub">
          <summary style="cursor:pointer;font-size:11.5px">查看系统自动附加的「落盘与衔接约定」（仅约定输出路径与回调，绝不限制 Agent 审美或调用 Skill）</summary>
          <pre class="codebox" style="margin-top:6px;font-size:11px;white-space:pre-wrap">${PS.esc(st.couplingFooter || '展开或点击「刷新提示词」后自动生成精确的落盘路径、JSON 格式与回调地址。')}</pre>
        </details>
      </div>

      <div class="row" style="flex-wrap:wrap;gap:8px;align-items:center">
        <button type="button" class="btn s" data-pack-refresh="${kind}">刷新提示词</button>
        <select data-pack-dispatch-sel="${kind}" style="width:230px;font-size:12px">
          ${prefs.orcaInfo.installed ? `
            <option value="orca:antigravity" ${prefs.defaultDispatch === 'orca' && prefs.defaultOrcaAgent === 'antigravity' ? 'selected' : ''}>Orca 新对话 · Antigravity（推荐）</option>
            <option value="orca:codex" ${prefs.defaultDispatch === 'orca' && prefs.defaultOrcaAgent === 'codex' ? 'selected' : ''}>Orca 新对话 · Codex</option>
            ${(prefs.orcaInfo.agents || []).filter(a => !['antigravity', 'codex'].includes(a.id)).map(a => `<option value="orca:${PS.esc(a.id)}" ${prefs.defaultDispatch === 'orca' && prefs.defaultOrcaAgent === a.id ? 'selected' : ''}>Orca 新对话 · ${PS.esc(a.label)}</option>`).join('')}
          ` : ''}
          <option value="cli" ${prefs.defaultDispatch === 'cli' ? 'selected' : ''}>后台持久化 CLI（${PS.esc(prefs.label)}）</option>
        </select>
        <span class="grow"></span>
        <button type="button" class="btn s" data-pack-copy-prompt="${kind}">${PS.icon('copy', 'sm')}仅复制完整提示词</button>
        <button type="button" class="btn primary s" data-pack-dispatch="${kind}">${PS.icon('spark', 'sm')}${isRunning ? '重新派发给 Agent' : '审核通过 · 交给 Agent 执行'}</button>
      </div>

      ${job ? `
        <div class="card stack tight" style="padding:10px 12px;border-color:${job.state === 'failed' ? 'var(--hot)' : job.state === 'done' ? 'var(--good)' : 'var(--accent)'}">
          <div class="row">
            <span class="pill ${job.state === 'done' ? 'good' : job.state === 'failed' ? 'warn' : 'accent'}">${job.state === 'running' ? '● 执行中…' : job.state === 'done' ? '✓ 已完成' : '✕ 失败'}</span>
            <b style="font-size:12.5px">${PS.esc(job.title)}</b>
            <span class="grow"></span>
            ${job.state !== 'running' ? `<button type="button" class="btn ghost s" data-pack-clear-job="${kind}">收起日志</button>` : ''}
          </div>
          <pre class="codebox" id="packJobLog_${kind}" style="max-height:170px;font-size:11.5px">${PS.esc((job.logs || []).join('\n'))}</pre>
        </div>
      ` : ''}

      ${(isRunning || st.sessionId || st.epDir) ? `
        <div class="stack tight" style="padding:9px 11px;border-radius:9px;background:var(--sunk)">
          <div class="row" style="flex-wrap:wrap;gap:6px">
            <span class="sub" style="font-size:11.5px">${st.backend ? `引擎：${PS.esc(st.backend)}` : '等待派发'}</span>
            <span class="grow"></span>
            <button type="button" class="btn s" data-pack-poll="${kind}">🔄 立即检测结果并入库</button>
            ${st.epDir ? `<button type="button" class="btn s" data-pack-open-dir="${kind}">📂 打开工程目录</button>` : ''}
          </div>
          ${st.sessionId ? `
            <div class="row" style="gap:6px;flex-wrap:wrap">
              <div class="min0 grow">
                <div class="sub mono clip1" style="font-size:11px">会话 ID：${PS.esc(st.sessionId)}</div>
                ${st.resumeCmd ? `<div class="sub mono clip1" style="font-size:10.5px">恢复命令：${PS.esc(st.resumeCmd)}</div>` : ''}
              </div>
              <button type="button" class="btn ghost s" data-pack-copy-sid="${kind}" style="font-size:11px">${PS.icon('copy', 'sm')}复制恢复命令</button>
            </div>
            <div class="row" style="gap:6px">
              <input type="text" data-pack-rev-in="${kind}" class="grow" style="font-size:12px" placeholder="想让 Agent 按这个方向微调？输入一句话直接追发给同一条会话…">
              <button type="button" class="btn primary s" data-pack-rev-send="${kind}">追发修改意见</button>
            </div>
          ` : ''}
        </div>
      ` : ''}
    </div>`;
  }

  function pubEpisodes(includeArchived = false) {
    const all = PS.backendOnline
      ? (Array.isArray(PS.S.publishEpisodes) ? PS.S.publishEpisodes : [])
      : ((PS.S.publishEpisodes && PS.S.publishEpisodes.length) ? PS.S.publishEpisodes : PS.S.episodes);
    if (includeArchived) return all;
    return all.filter(e => !(e.archived || e.publishJson?.archived));
  }

  async function archivePubEpisode(ep, action = 'done', rerender) {
    if (!ep) return;
    try {
      const res = await PS.api('POST', '/api/lifecycle/archive', { kind: 'publish', id: ep.id, action });
      if (res.lifecycle) PS.S.lifecycle = res.lifecycle;
      await PS.syncFromBackend().catch(() => {});
      curPubEpId = null;
      PS.S.activePubEpId = null;
      PS.save();
      PS.toast(`《${(ep.title || ep.nick || '').slice(0, 18)}》已移入复盘，不再占据待办 ✓`, 'good');
      if (rerender) rerender();
    } catch (err) {
      PS.toast(err.message || '归档失败', 'warn');
    }
  }

  function applyPubRes(res) {
    if (res.episodes?.length) {
      PS.S.publishEpisodes = res.episodes;
      for (const pe of res.episodes) {
        const hit = PS.S.episodes.find(e => e.episode === pe.episode);
        if (hit) {
          hit.dbId = pe.id;
          hit.videoPath = pe.videoPath;
          hit.publishJson = pe.publishJson;
          hit.preflight = pe.preflight;
          for (const [pid, t] of Object.entries(pe.tasks || {})) {
            hit.tasks[pid] = { ...(hit.tasks[pid] || {}), ...t, m: t.m || hit.tasks[pid]?.m || null };
          }
        }
      }
    }
    if (res.chromeStatus) {
      PS.S.chromeStatus = res.chromeStatus;
      PS.S.daemon.chromeOnline = !!res.chromeStatus.online;
    }
    if (res.projects) PS.S.projects = res.projects;
    if (res.daemonLogs) PS.S.daemonLogs = res.daemonLogs;
    PS.save();
  }

  // ==================== 发布 · 待发（#pub-todo） ====================
  PS.pages['pub-todo'] = function () {
    const list = pubEpisodes();
    const ep = list[0];
    PS.shell('pub-todo', [['发布工作台', '#pub-confirm'], ['待发 · 排期', '#pub-todo']], `
      <div class="ph">
        <div><h1>待发 · 排期队列</h1><p>刚剪完、准备生成多平台文案与 publish.json 的内容（SQLite 持久化）。</p></div>
      </div>
      <div class="stack">
        ${list.map(e => `<div class="card row">
          <div class="min0 grow">
            <b>EP${e.episode} · ${PS.esc(e.title)}</b>
            <div class="sub">计划发布：${PS.esc((e.schedule || '').slice(0, 16).replace('T', ' '))} · ${e.preflight?.video?.exists ? PS.esc(e.preflight.video.note) : '尚未绑定本地成片路径'}</div>
          </div>
          <button class="btn s" onclick="location.hash='#pub-pack'">打包 publish.json</button>
          <a class="btn primary s" href="#pub-confirm">去填表 ›</a>
        </div>`).join('')}
      </div>
    `, 'mid');
  };

  // ==================== 发布 · 打包（#pub-pack · 统一标准工程目录自动识别） ====================
  PS.pages['pub-pack'] = function () {
    const activeList = pubEpisodes(false);
    const allList = pubEpisodes(true);
    const archivedCount = Math.max(0, allList.length - activeList.length);
    const list = showArchivedPub ? allList : activeList;
    if (PS.S.activePubEpId && list.some(e => e.id === PS.S.activePubEpId)) {
      curPubEpId = PS.S.activePubEpId;
    }
    const ep = list.find(e => e.id === curPubEpId) || list[0] || null;
    curPubEpId = ep ? ep.id : null;
    PS.S.activePubEpId = ep ? ep.id : null;
    const pf = ep?.preflight || { video: { exists: false, faststart: false, note: '未检测' }, cover_v: false, cover_h: false };
    const projState = PS.S.projects || { root: PS.S.settings.projectRoot || '~/Movies/ParkStudio', mounted: false, projects: [] };
    const readyProjs = (projState.projects || []).filter(p => p.stage === 'ready');
    const cuttingProjs = (projState.projects || []).filter(p => p.stage !== 'ready');

    const projRow = p => {
      const coversN = [p.coverVPath, p.coverHPath, p.cover169Path].filter(Boolean).length;
      return `<div class="row" style="padding:10px 12px;border-radius:10px;background:var(--sunk);gap:10px">
        <div class="min0 grow">
          <div class="row" style="gap:6px">
            <b class="clip1" style="font-size:13.5px">${PS.esc(p.title)}</b>
            <span class="pill ${p.stage === 'ready' ? 'good' : 'info'}">${PS.esc(p.stageLabel)}</span>
          </div>
          <div class="row" style="gap:6px;margin-top:4px;font-size:11.5px">
            <span class="sub mono">${PS.esc(p.date || p.name)}</span>
            ${p.videoPath ? '<span class="pill good">成片 MP4 ✓</span>' : '<span class="pill">无成片</span>'}
            ${coversN ? `<span class="pill good">${coversN} 张封面 ✓</span>` : ''}
            ${p.copyPath ? '<span class="pill good">文案.txt ✓</span>' : ''}
          </div>
        </div>
        ${p.stage === 'ready'
          ? `<button class="btn primary s" data-import-proj="${PS.esc(p.folder)}">一键载入 → 去填表</button>`
          : `<span class="sub" style="font-size:12px">待剪完出片</span>`}
      </div>`;
    };

    const epCardHtml = !ep ? `
      <div class="card stack" style="padding:26px 24px">
        <div class="row" style="gap:8px;flex-wrap:wrap">
          <span class="pill good">流水线清爽</span>
          <b style="font-size:15.5px">当前没有待打包的成片</b>
        </div>
        <p class="sub m0" style="line-height:1.65">已发布的视频都已经自动归档进「复盘」。在剪辑工作台渲染完新成片后会自动进入这里，或者直接从上方「本机工程目录」一键载入。</p>
        <div class="row" style="gap:8px;margin-top:4px;flex-wrap:wrap">
          <a class="btn primary s" href="#cut">去剪辑工作台 ›</a>
          <a class="btn s" href="#review">去复盘看已发视频 ›</a>
          ${archivedCount ? `<button class="btn ghost s" id="togArchivedPack">查看已归档的 ${archivedCount} 条历史记录</button>` : ''}
        </div>
      </div>
    ` : `
      <div class="card stack">
        <div class="row" style="flex-wrap:wrap;gap:8px">
          <b style="font-size:14.5px">当前包装视频</b>
          <select id="pkSel" style="width:260px">${list.map(e => `<option value="${e.id}" ${e.id === ep.id ? 'selected' : ''}>EP${e.episode} · ${PS.esc(e.nick)}${(e.archived || e.publishJson?.archived) ? ' (已归档)' : ''}</option>`).join('')}</select>
          <span class="grow"></span>
          <span class="pill ${pf.video?.exists ? (pf.video.faststart ? 'good' : 'wait') : ''}">${pf.video?.exists ? PS.esc(pf.video.note) : '未绑定视频'}</span>
          <span class="pill ${pf.cover_v ? 'good' : ''}">竖封面 ${pf.cover_v ? '✓' : '–'}</span>
          <span class="pill ${pf.cover_h ? 'good' : ''}">横/16:9 封面 ${pf.cover_h ? '✓' : '–'}</span>
          ${ep.publishJson?.copy_txt_path ? '<span class="pill good">文案.txt ✓</span>' : ''}
          ${(ep.videoPath || ep.publishJson?.folder) ? '<button class="btn s" id="pkOpenFolderBtn" title="在访达中打开 final/上传 文件夹，方便手动拖拽上传">📂 打开上传文件夹</button>' : ''}
          ${!(ep.archived || ep.publishJson?.archived) ? '<button class="btn s" id="pkArchiveBtn" title="已发完或不再推进，从发布队列移入复盘">✓ 已发完 · 移入复盘</button>' : ''}
          ${showArchivedPub ? '<button class="btn ghost s" id="togArchivedPack">隐藏已归档</button>' : ''}
        </div>
        ${ep.videoPath && (ep.videoPath.includes('/') || ep.videoPath.includes('\\') || ep.videoPath.startsWith('~')) ? `
          <details class="sub" style="margin-top:2px">
            <summary style="cursor:pointer;font-weight:600">▶ 试看本期成片视频（检查开头 Hook 与烧录字幕）</summary>
            <div style="margin-top:8px;border-radius:10px;overflow:hidden;background:#0D0E10">
              <video controls preload="metadata" style="width:100%;max-height:360px;display:block" src="/api/media/stream?path=${encodeURIComponent(ep.videoPath)}&t=${Date.now()}"></video>
            </div>
          </details>
        ` : ''}
        <details class="sub">
          <summary>高级：手动覆盖成片路径或排期时间</summary>
          <div class="stack" style="margin-top:10px">
            <div class="sys-2col">
              <div>
                <label class="sub" style="display:block;margin-bottom:4px">本地成片路径</label>
                <div class="row" style="gap:6px">
                  <input type="text" id="pkVideo" class="mono grow" value="${PS.esc(ep.videoPath || '')}" placeholder="${PS.isWin ? 'E:\\工作台\\projects\\...\\final\\上传\\视频.mp4' : '~/Movies/ParkStudio/.../final/上传/视频.mp4'}">
                  ${PS.canPickNative ? '<button type="button" class="btn s" id="pickPkVideoBtn">选文件…</button>' : ''}
                </div>
              </div>
              <div>
                <label class="sub" style="display:block;margin-bottom:4px">计划发布时间（ISO）</label>
                <input type="text" id="pkSched" class="mono" value="${PS.esc(ep.schedule || '')}" placeholder="2026-11-24T19:00:00+08:00">
              </div>
            </div>
            <div><button class="btn primary s" id="pkSaveBtn">${PS.icon('check', 'sm')}保存并导出 publish.json</button></div>
          </div>
        </details>

        <div style="border-top:1px solid var(--line-soft);padding-top:12px" class="stack tight">
          <div class="row" style="flex-wrap:wrap;gap:8px;padding:9px 12px;border-radius:10px;background:color-mix(in srgb,var(--accent-soft) 32%,var(--sunk))">
            <span class="pill accent" style="font-size:11px">Agent 全权包装</span>
            <b style="font-size:13px">一次统筹标题 + 3 比例封面 + 分平台文案（视觉与语气高度统一）</b>
            ${packStatusBadge(ep, 'all')}
            <span class="grow"></span>
            <button type="button" class="btn ghost s" data-open-pack-prompt="all">📝 提示词</button>
            <button type="button" class="btn primary s" data-toggle-pack-agent="all">${PS.icon('spark', 'sm')}${packOpenPanels[pKey(ep.id, 'all')] ? '收起三合一审核台' : '🚀 一键三合一交给 Agent'}</button>
          </div>
          ${renderPackAgentPanel(ep, 'all')}
        </div>

        <div style="border-top:1px solid var(--line-soft);padding-top:12px" class="stack tight">
          <div class="row" style="flex-wrap:wrap;gap:8px">
            <b style="font-size:13.5px">① 选标题 · 6 个不同动机备选（反差 / 冲突 / 数字 / 场景 / 悬念 / 结果）</b>
            ${packStatusBadge(ep, 'titles')}
            <span class="sub" style="font-size:12px">自动读取你的口播逐字稿或稿件，每条标明点击动机与推荐封面大字</span>
            <span class="grow"></span>
            <button type="button" class="btn s" id="editMainTitleBtn">✏️ 编辑主标题</button>
            <button type="button" class="btn ghost s" data-open-pack-prompt="titles">📝 提示词</button>
            <button type="button" class="btn primary s" data-toggle-pack-agent="titles">${PS.icon('spark', 'sm')}Agent 全权起标题</button>
            <button class="btn s" id="genTitlesBtn">⚡ 快速生成 6 动机标题</button>
          </div>
          ${renderPackAgentPanel(ep, 'titles')}
          ${(ep.publishJson?.title_candidates || []).length ? `
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(275px,1fr));gap:10px">
              ${(ep.publishJson.title_candidates || []).map((c, idx) => {
                const picked = ep.publishJson?.picked_title_idx === idx;
                return `<div class="card stack tight" style="padding:11px 13px;background:${picked ? 'color-mix(in srgb,var(--accent-soft) 38%,var(--surface))' : 'var(--sunk)'};border:${picked ? '1.5px solid var(--accent)' : '1px solid transparent'}">
                  <div class="row" style="gap:6px">
                    <span class="pill ${picked ? 'accent' : 'info'}" style="font-size:11px;padding:1px 7px">${PS.esc(c.motive || `角度 ${idx + 1}`)}</span>
                    <span class="grow"></span>
                    <button type="button" class="btn ghost s" data-edit-title-cand="${idx}" style="padding:2px 7px;font-size:11px">✏️ 改后采用</button>
                    <button type="button" class="btn s ${picked ? 'good' : 'primary'}" data-pick-title="${idx}">${picked ? '✓ 当前已选' : '采用这个标题'}</button>
                  </div>
                  <div style="font-size:14px;font-weight:700;line-height:1.4">${PS.esc(c.title)}</div>
                  ${c.reason ? `<div class="sub" style="font-size:12px;line-height:1.45">为什么会点：${PS.esc(c.reason)}</div>` : ''}
                  ${c.cover_text ? `<div class="sub mono" style="font-size:11px;color:var(--accent)">推荐封面大字：${PS.esc(c.cover_text)}</div>` : ''}
                </div>`;
              }).join('')}
            </div>
          ` : `<div class="sub" style="font-size:12.5px;padding:6px 0">点击右侧「AI 生成 6 个动机标题」，自动根据逐字稿出 6 个不同动机的备选标题与封面大字（选定后自动同步到下方封面工坊）。</div>`}
        </div>

        <div style="border-top:1px solid var(--line-soft);padding-top:12px" class="stack tight">
          <div class="row" style="flex-wrap:wrap;gap:8px">
            <b style="font-size:13.5px">② 封面工坊 · 一键生成 3 比例封面（9:16 竖 / 4:3 横 / 16:9 横）</b>
            ${packStatusBadge(ep, 'covers')}
            <span class="sub" style="font-size:12px">自动保存到 <code>final/上传/</code>，不用跳去 Canva / PS</span>
            <span class="grow"></span>
            <button type="button" class="btn ghost s" data-open-pack-prompt="covers">📝 提示词</button>
            <button type="button" class="btn primary s" data-toggle-pack-agent="covers">${PS.icon('spark', 'sm')}Agent 全权做封面</button>
            <button class="btn s" id="genCoverLocalBtn">⚡ 1 秒本地抽帧出 3 张封面</button>
            <button class="btn s" id="genCoverAgentBtn" title="优先用 Vision 人脸打分挑帧 + Codex image_gen 出棚拍级 3:4 / 4:3 并自动垫出 16:9">棚拍级精做封面</button>
          </div>
          <div class="sys-2col">
            <input type="text" id="covHeadlineIn" value="${PS.esc(ep.publishJson?.cover_headline || ep.publishJson?.title || ep.title || '')}" placeholder="封面主标题（大字，建议 12–24 字）">
            <input type="text" id="covSubtitleIn" value="" placeholder="可选副标题 / 卖点标签（如：全流程开源 · 零 API 费）">
          </div>
          ${renderPackAgentPanel(ep, 'covers')}
          ${(() => {
            const stamp = Date.now();
            const coverItems = [
              ['3:4 竖封面（抖音/视频号）', ep.publishJson?.cover_v_path || ep.coverVPath],
              ['4:3 横封面（小红书/抖音）', ep.publishJson?.cover_h_path || ep.coverHPath],
              ['16:9 封面（B站/YouTube）', ep.publishJson?.cover_169_path || ep.coverHPath],
            ].filter(([, p]) => !!p).map(([label, p]) => ({
              label,
              path: p,
              url: `/api/media/stream?path=${encodeURIComponent(p)}&t=${stamp}`,
            }));
            if (!coverItems.length) return '';
            return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin-top:4px">
              ${coverItems.map((it, idx) => `<div class="card stack tight" style="padding:8px;background:var(--sunk);border:0">
                <div class="row" style="gap:6px">
                  <span class="sub" style="font-size:11px;font-weight:600">${it.label}</span>
                  <span class="grow"></span>
                  <button type="button" class="btn ghost s" data-zoom-cover="${idx}" style="padding:1px 6px;font-size:11px">🔍 放大</button>
                </div>
                <img src="${it.url}" alt="${it.label}" data-zoom-cover="${idx}" title="点击放大查看原图" style="width:100%;height:175px;object-fit:contain;border-radius:7px;background:#111;cursor:zoom-in" onerror="this.style.display='none'">
              </div>`).join('')}
            </div>`;
          })()}
        </div>

        <div style="border-top:1px solid var(--line-soft);padding-top:12px" class="stack tight">
          <div class="row" style="flex-wrap:wrap;gap:8px">
            <b style="font-size:13.5px">③ 分平台语言 & 载体策略（当前已启用 ${PS.activePlats().length} 个平台）</b>
            ${packStatusBadge(ep, 'copy')}
            <span class="sub" style="font-size:12px">点击小标签可自由切 <code>ZH / EN / 双语</code> 和 <code>🎬 视频 / 🖼️ 图文 / 📝 纯文字</code>（海外图文/文字绝不误传中文口播视频）</span>
            <span class="grow"></span>
            <button type="button" class="btn ghost s" data-open-pack-prompt="copy">📝 提示词</button>
            <button type="button" class="btn primary s" data-toggle-pack-agent="copy">${PS.icon('spark', 'sm')}Agent 全权写各平台文案</button>
            <button class="btn s" id="localizeCopyBtn2">⚡ AI 快速按策略适配</button>
          </div>
          ${renderPackAgentPanel(ep, 'copy')}
          ${ep.publishJson?.en_card_path ? `<div class="row" style="padding:9px 12px;border-radius:10px;background:var(--sunk);gap:12px">
            <img src="/api/media/stream?path=${encodeURIComponent(ep.publishJson.en_card_path)}&t=${Date.now()}" alt="English Visual Card" data-zoom-cover="en_card" title="点击放大查看英文图文卡" style="width:68px;height:85px;object-fit:cover;border-radius:7px;background:#111;flex:none;cursor:zoom-in">
            <div class="min0 grow">
              <div class="row" style="gap:6px"><span class="pill accent">EN 图文卡 ✓</span><b style="font-size:13px">已自动生成纯英文杂志图文卡片（供 IG / Meta 独立发布，不含中文口播）</b><span class="grow"></span><button type="button" class="btn ghost s" data-zoom-cover="en_card" style="padding:2px 8px;font-size:11.5px">🔍 放大查看</button></div>
              <div class="sub mono clip1" style="font-size:11px;margin-top:4px">${PS.esc(ep.publishJson.en_card_path)}</div>
            </div>
          </div>` : ''}
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:10px">
            ${PS.activePlats().map(pid => {
              const p = PS.PLATFORMS[pid];
              const pCopy = (ep.publishJson?.platforms || {})[pid];
              const defStrat = {
                douyin: { lang: 'zh', format: 'video' }, xhs: { lang: 'zh', format: 'video' },
                bilibili: { lang: 'zh', format: 'video' }, channels: { lang: 'zh', format: 'video' },
                youtube: { lang: 'zh', format: 'video' }, wechat: { lang: 'zh', format: 'image_text' },
                instagram: { lang: 'en', format: 'image_text' }, meta: { lang: 'en', format: 'image_text' },
                tiktok: { lang: 'en', format: 'image_text' }, linkedin: { lang: 'en', format: 'text' },
                x: { lang: 'en', format: 'text' }, threads: { lang: 'en', format: 'text' },
              }[pid] || { lang: 'en', format: 'text' };
              const savedStrat = (PS.S.settings.platformStrategy || {})[pid] || defStrat;
              const curLang = savedStrat.lang || defStrat.lang;
              const curFmt = savedStrat.format || defStrat.format;
              const langLabel = curLang === 'en' ? 'EN 英文' : curLang === 'bilingual' ? '双语' : 'ZH 中文';
              const fmtLabel = curFmt === 'video' ? '🎬 视频' : curFmt === 'image_text' ? '🖼️ 图文' : '📝 纯文字';
              const curTitle = pCopy?.title || ep.publishJson?.title || ep.title || '';
              const curDesc = pCopy?.description || ep.publishJson?.description || '';
              const curTags = (pCopy?.tags || []).map(t => `#${String(t).replace(/^#/, '')}`).join(' ');
              const isEditing = !!packEditingPlats[pKey(ep.id, pid)];
              if (isEditing) {
                return `<div class="card stack tight" style="grid-column:1 / -1;padding:14px 16px;background:var(--surface);border:1.5px solid var(--accent)">
                  <div class="row" style="gap:6px;flex-wrap:wrap">
                    ${PS.plogo(pid, 18)}<b style="font-size:13.5px">编辑 ${p.name} 文案</b>
                    <span class="pill accent" style="font-size:10.5px;padding:1px 6px">${langLabel}</span>
                    <span class="pill" style="font-size:10.5px;padding:1px 6px">${fmtLabel}</span>
                    <span class="grow"></span>
                    <span class="sub" style="font-size:11.5px">保存后自动同步 SQLite、publish.json 与 文案.txt</span>
                  </div>
                  <div>
                    <div class="row" style="margin-bottom:4px"><label class="sub" style="font-size:12px">标题</label><span class="grow"></span><span class="sub mono" data-ed-tcnt="${pid}" style="font-size:11px">${curTitle.length} 字</span></div>
                    <input type="text" data-ed-title="${pid}" value="${PS.esc(curTitle)}" placeholder="输入平台标题">
                  </div>
                  <div>
                    <div class="row" style="margin-bottom:4px"><label class="sub" style="font-size:12px">正文 / 简介</label><span class="grow"></span><span class="sub mono" data-ed-dcnt="${pid}" style="font-size:11px">${curDesc.length} 字</span></div>
                    <textarea rows="7" data-ed-desc="${pid}" style="font-size:13px;line-height:1.65" placeholder="输入平台正文或简介">${PS.esc(curDesc)}</textarea>
                  </div>
                  <div>
                    <label class="sub" style="display:block;margin-bottom:4px;font-size:12px">话题标签（空格或逗号分隔，带不带 # 均可）</label>
                    <input type="text" class="mono" data-ed-tags="${pid}" value="${PS.esc(curTags)}" placeholder="#AI工作台 #一人公司 #开源项目">
                  </div>
                  <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
                    <label class="row" style="gap:6px;cursor:pointer;font-size:12px"><input type="checkbox" data-ed-deftags="${pid}"> 将这组话题保存为「${PS.esc(p.name)}」默认固定话题</label>
                    <span class="grow"></span>
                    <button type="button" class="btn s" data-cancel-plat="${pid}">取消</button>
                    <button type="button" class="btn primary s" data-save-plat="${pid}">💾 保存并同步 文案.txt</button>
                  </div>
                </div>`;
              }
              return `<div class="card stack tight" style="padding:11px 13px;background:var(--sunk);border:0">
                <div class="row" style="gap:5px;flex-wrap:wrap">
                  ${PS.plogo(pid, 18)}<b style="font-size:13px">${p.name}</b>
                  <button type="button" class="pill ${curLang === 'en' ? 'accent' : 'info'}" data-tog-lang="${pid}" title="点击切换该平台语言：ZH / EN / 双语" style="font-size:10.5px;padding:1px 6px;border:0;cursor:pointer">${langLabel}</button>
                  <button type="button" class="pill" data-tog-fmt="${pid}" title="点击切换该平台载体：视频 / 图文 / 纯文字（选图文或纯文字时绝不上传中文口播视频）" style="font-size:10.5px;padding:1px 6px;border:0;cursor:pointer">${fmtLabel}</button>
                  <span class="grow"></span>
                  <button type="button" class="btn ghost s" data-copy-plat="${pid}" title="一键复制该平台标题、正文与话题" style="padding:2px 7px;font-size:11px">复制</button>
                  <button type="button" class="btn s" data-edit-plat="${pid}" title="直接在当前卡片展开编辑该平台标题、正文与话题" style="padding:2px 8px;font-size:11px">✏️ 编辑</button>
                  ${pCopy ? '<span class="pill good" style="font-size:10px;padding:1px 5px">已适配</span>' : '<span class="sub" style="font-size:10.5px">原稿</span>'}
                </div>
                <div style="font-size:12.5px;font-weight:600;line-height:1.4;cursor:pointer" data-edit-plat="${pid}" title="点击直接编辑文案">${PS.esc(curTitle)}</div>
                <div class="sub" data-edit-plat="${pid}" title="点击直接编辑文案" style="font-size:12px;line-height:1.6;white-space:pre-wrap;max-height:130px;overflow-y:auto;cursor:pointer">${PS.esc(curDesc || '点击「编辑」或「AI 快速按策略适配」填写')}</div>
                ${(pCopy?.tags || []).length ? `<div class="sub mono clip1" style="font-size:11px;color:var(--accent)">${pCopy.tags.map(t => `#${PS.esc(t)}`).join(' ')}</div>` : ''}
              </div>`;
            }).join('')}
          </div>
        </div>

        <details class="sub">
          <summary>查看完整 publish.json 原始数据</summary>
          <pre class="codebox" style="margin-top:8px">${PS.esc(JSON.stringify(ep.publishJson || {}, null, 2))}</pre>
        </details>
      </div>
    `;

    const main = PS.shell('pub-pack', [['发布工作台', '#pub-confirm'], ['1. 标题 / 封面 / 文案', '#pub-pack']], `
      ${PS.itemPipelineBar('pack', ep?.title || '')}
      <div class="ph">
        <div>
          <h1>1. 标题 · 封面 · 分平台文案</h1>
          <p>出厂包装工位：选好 6 动机标题、生成 3 比例封面、按各平台策略适配中英文文案，准备好后一步进入「一键填表发布」。</p>
        </div>
        <div class="acts">
          <a class="btn s" href="#settings/pack-prompt">📝 包装提示词模板 ⚙</a>
          <button class="btn" id="rescanProj">${PS.icon('refresh', 'sm')}重新扫描目录</button>
          ${ep ? `<button class="btn primary" id="localizeCopyBtn">${PS.icon('spark', 'sm')}一键分平台适配文案（含中译英）</button>` : ''}
          <a class="btn" href="#pub-confirm">2. 一键填表发布 ›</a>
        </div>
      </div>

      <div class="card stack">
        <div class="card-h" style="margin-bottom:2px">
          <h3>本机工程目录 <span class="pill ${projState.mounted ? 'good' : 'wait'}" style="margin-left:6px">${projState.mounted ? `已挂载 · ${readyProjs.length} 期可发` : '目录未挂载'}</span></h3>
          <span class="sub mono" style="font-size:12px">${PS.esc(projState.root)}</span>
        </div>
        ${readyProjs.length
          ? `<div class="stack tight">${readyProjs.slice(0, 6).map(projRow).join('')}</div>`
          : `<div class="src-notice">当前目录暂未扫到含 <code class="mono">final/上传/</code> 的可发成片（可在「系统」页修改统一工程目录）。</div>`}
        ${cuttingProjs.length ? `<details class="sub"><summary>还有 ${cuttingProjs.length} 个剪辑中 / 草稿目录</summary>
          <div class="stack tight" style="margin-top:8px">${cuttingProjs.slice(0, 6).map(projRow).join('')}</div>
        </details>` : ''}
      </div>

      ${epCardHtml}
    `);

    main.querySelector('#togArchivedPack')?.addEventListener('click', () => {
      showArchivedPub = !showArchivedPub;
      PS.pages['pub-pack']();
    });
    main.querySelector('#pkArchiveBtn')?.addEventListener('click', () => archivePubEpisode(ep, 'done', () => PS.pages['pub-pack']()));
    main.querySelector('#pkOpenFolderBtn')?.addEventListener('click', async () => {
      const target = ep.videoPath || ep.publishJson?.folder || '';
      if (!target) return;
      try {
        await PS.api('POST', '/api/system/open-folder', { path: target });
        PS.toast('已在系统文件夹中打开 final/上传/ ✓', 'good');
      } catch (err) {
        PS.toast(err.message || '打开文件夹失败', 'warn');
      }
    });
    main.querySelectorAll('[data-copy-plat]').forEach(b => b.onclick = () => {
      const pid = b.dataset.copyPlat;
      const pCopy = (ep.publishJson?.platforms || {})[pid] || {};
      const t = pCopy.title || ep.publishJson?.title || ep.title || '';
      const d = pCopy.description || ep.publishJson?.description || '';
      const tags = (pCopy.tags || []).map(x => `#${String(x).replace(/^#/, '')}`).join(' ');
      const full = [t, d, tags].filter(Boolean).join('\n\n');
      navigator.clipboard?.writeText(full);
      PS.toast(`已复制 ${PS.PLATFORMS[pid]?.name || pid} 标题、正文与话题 ✓`, 'good');
    });
    main.querySelectorAll('[data-edit-plat]').forEach(b => b.onclick = () => {
      if (!ep) return;
      const pid = b.dataset.editPlat;
      packEditingPlats[pKey(ep.id, pid)] = true;
      PS.pages['pub-pack']();
      setTimeout(() => {
        const el = document.querySelector(`[data-ed-desc="${pid}"]`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    });
    main.querySelectorAll('[data-cancel-plat]').forEach(b => b.onclick = () => {
      if (!ep) return;
      delete packEditingPlats[pKey(ep.id, b.dataset.cancelPlat)];
      PS.pages['pub-pack']();
    });
    main.querySelectorAll('[data-ed-title]').forEach(inp => inp.oninput = () => {
      const cnt = main.querySelector(`[data-ed-tcnt="${inp.dataset.edTitle}"]`);
      if (cnt) cnt.textContent = `${inp.value.length} 字`;
    });
    main.querySelectorAll('[data-ed-desc]').forEach(ta => ta.oninput = () => {
      const cnt = main.querySelector(`[data-ed-dcnt="${ta.dataset.edDesc}"]`);
      if (cnt) cnt.textContent = `${ta.value.length} 字`;
    });
    main.querySelectorAll('[data-save-plat]').forEach(btn => btn.onclick = async () => {
      if (!ep) return;
      const pid = btn.dataset.savePlat;
      const pName = PS.PLATFORMS[pid]?.name || pid;
      const rawTags = (main.querySelector(`[data-ed-tags="${pid}"]`)?.value || '').trim();
      const tagsArr = rawTags ? rawTags.split(/[\s,，]+/).map(x => x.replace(/^#/, '').trim()).filter(Boolean) : [];
      btn.disabled = true;
      try {
        const res = await PS.api('PATCH', `/api/publish/${ep.id}/platform-copy`, {
          platform: pid,
          title: (main.querySelector(`[data-ed-title="${pid}"]`)?.value || '').trim(),
          description: (main.querySelector(`[data-ed-desc="${pid}"]`)?.value || '').trim(),
          tags: tagsArr,
          save_default_tags: !!main.querySelector(`[data-ed-deftags="${pid}"]`)?.checked,
        });
        applyPubRes(res);
        delete packEditingPlats[pKey(ep.id, pid)];
        PS.toast(`${pName} 文案已保存并落盘 文案.txt ✓`, 'good');
        PS.pages['pub-pack']();
      } catch (err) {
        PS.toast(err.message || '保存失败', 'warn');
        btn.disabled = false;
      }
    });
    if (ep) {
      const lbStamp = Date.now();
      const lbItems = [
        ['3:4 竖封面（抖音/视频号）', ep.publishJson?.cover_v_path || ep.coverVPath],
        ['4:3 横封面（小红书/抖音）', ep.publishJson?.cover_h_path || ep.coverHPath],
        ['16:9 封面（B站/YouTube）', ep.publishJson?.cover_169_path || ep.coverHPath],
      ].filter(([, p]) => !!p).map(([label, p]) => ({
        label,
        path: p,
        url: `/api/media/stream?path=${encodeURIComponent(p)}&t=${lbStamp}`,
      }));
      let enCardLbIdx = -1;
      if (ep.publishJson?.en_card_path) {
        enCardLbIdx = lbItems.length;
        lbItems.push({
          label: '英文图文卡（IG / Meta / LinkedIn）',
          path: ep.publishJson.en_card_path,
          url: `/api/media/stream?path=${encodeURIComponent(ep.publishJson.en_card_path)}&t=${lbStamp}`,
        });
      }
      main.querySelectorAll('[data-zoom-cover]').forEach(el => el.onclick = e => {
        e.stopPropagation();
        const raw = el.dataset.zoomCover;
        const startIdx = raw === 'en_card' ? enCardLbIdx : +raw;
        if (startIdx >= 0 && lbItems[startIdx]) openCoverLightbox(lbItems, startIdx);
      });
    }
    if (main.querySelector('#pkSel')) main.querySelector('#pkSel').onchange = e => { curPubEpId = +e.target.value; PS.pages['pub-pack'](); };
    main.querySelector('#pickPkVideoBtn')?.addEventListener('click', async () => {
      const p = await PS.pickNativePath({ mode: 'file', exts: ['mp4', 'mov', 'mkv'] });
      if (p) main.querySelector('#pkVideo').value = p;
    });
    const runLocalize = async btn => {
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = 'AI 正在按平台本地化改写（含中→英）…';
      try {
        const res = await PS.api('POST', `/api/publish/${ep.id}/localize`, { platforms: PS.activePlats() });
        applyPubRes(res);
        PS.toast(`已由 ${res.backend}/${res.model} 为 ${res.localized} 个平台生成专属文案并写入 publish.json ✓`, 'good');
        PS.pages['pub-pack']();
      } catch (err) {
        PS.toast(err.message || '本地化适配失败', 'warn');
        btn.disabled = false; btn.innerHTML = old;
      }
    };
    main.querySelector('#genTitlesBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = 'AI 构思 6 个动机标题中…';
      try {
        const res = await PS.api('POST', `/api/publish/${ep.id}/titles`, {});
        applyPubRes(res);
        if (res.lifecycle) PS.S.lifecycle = res.lifecycle;
        PS.toast(`已由 ${res.backend}/${res.model} 生成 ${res.candidates?.length || 6} 个动机备选标题 ✓`, 'good');
        PS.pages['pub-pack']();
      } catch (err) {
        PS.toast(err.message || '生成标题失败', 'warn');
        btn.disabled = false; btn.innerHTML = old;
      }
    });
    main.querySelectorAll('[data-pick-title]').forEach(b => b.onclick = async () => {
      const idx = +b.dataset.pickTitle;
      try {
        const res = await PS.api('POST', `/api/publish/${ep.id}/pick-title`, { index: idx });
        applyPubRes(res);
        if (res.lifecycle) PS.S.lifecycle = res.lifecycle;
        PS.toast(`已采用标题并同步到封面大字：${res.title.slice(0, 20)} ✓`, 'good');
        PS.pages['pub-pack']();
      } catch (err) {
        PS.toast(err.message || '采用标题失败', 'warn');
      }
    });
    const openTitleEditModal = (titleInit, coverInit, modalTitle, indexVal) => {
      PS.modal({
        title: modalTitle,
        body: `<div class="stack">
          <div><label class="sub" style="display:block;margin-bottom:4px">主标题</label><input type="text" id="edTitleText" value="${PS.esc(titleInit || '')}" placeholder="输入标题"></div>
          <div><label class="sub" style="display:block;margin-bottom:4px">配套封面大字</label><input type="text" id="edTitleCover" value="${PS.esc(coverInit || '')}" placeholder="输入简短封面大字"></div>
        </div>`,
        foot: `<button class="btn" data-close>取消</button><button class="btn primary" id="edTitleSave">保存并采用</button>`,
        onOpen(mb, close) {
          mb.querySelector('#edTitleSave').onclick = async () => {
            const title = mb.querySelector('#edTitleText').value.trim();
            const cover_text = mb.querySelector('#edTitleCover').value.trim();
            if (!title) return PS.toast('标题不能为空', 'warn');
            try {
              const payload = { title, cover_text };
              if (indexVal !== undefined && indexVal !== null) payload.index = indexVal;
              const res = await PS.api('POST', `/api/publish/${ep.id}/pick-title`, payload);
              applyPubRes(res);
              if (res.lifecycle) PS.S.lifecycle = res.lifecycle;
              close();
              PS.toast(`已更新主标题并同步到封面大字：${res.title.slice(0, 20)} ✓`, 'good');
              PS.pages['pub-pack']();
            } catch (err) {
              PS.toast(err.message || '保存标题失败', 'warn');
            }
          };
        },
      });
    };
    main.querySelector('#editMainTitleBtn')?.addEventListener('click', () => {
      openTitleEditModal(ep.publishJson?.title || ep.title || '', ep.publishJson?.cover_headline || '', '编辑当前主标题与封面大字', null);
    });
    main.querySelectorAll('[data-edit-title-cand]').forEach(b => b.onclick = () => {
      const idx = +b.dataset.editTitleCand;
      const c = (ep.publishJson?.title_candidates || [])[idx];
      if (!c) return;
      openTitleEditModal(c.title || '', c.cover_text || '', '微调备选标题并采用', idx);
    });
    main.querySelector('#localizeCopyBtn')?.addEventListener('click', e => runLocalize(e.currentTarget));
    main.querySelector('#localizeCopyBtn2')?.addEventListener('click', e => runLocalize(e.currentTarget));
    const savePlatStrat = async (pid, patch) => {
      const curMap = { ...(PS.S.settings.platformStrategy || {}) };
      curMap[pid] = { ...(curMap[pid] || {}), ...patch };
      PS.S.settings.platformStrategy = curMap;
      PS.save();
      await PS.api('PUT', '/api/settings', { platformStrategy: { [pid]: curMap[pid] } }).catch(() => {});
      PS.pages['pub-pack']();
    };
    const LANG_CYCLE = ['zh', 'en', 'bilingual'];
    const FMT_CYCLE = ['video', 'image_text', 'text'];
    main.querySelectorAll('[data-tog-lang]').forEach(b => b.onclick = () => {
      const pid = b.dataset.togLang;
      const cur = (PS.S.settings.platformStrategy?.[pid]?.lang) || (['douyin', 'xhs', 'bilibili', 'channels', 'youtube', 'wechat'].includes(pid) ? 'zh' : 'en');
      const next = LANG_CYCLE[(LANG_CYCLE.indexOf(cur) + 1) % LANG_CYCLE.length];
      savePlatStrat(pid, { lang: next });
      PS.toast(`${PS.PLATFORMS[pid].name} 语言已切换为 ${next.toUpperCase()}（写入 config.yaml）`, 'good');
    });
    main.querySelectorAll('[data-tog-fmt]').forEach(b => b.onclick = () => {
      const pid = b.dataset.togFmt;
      const cur = (PS.S.settings.platformStrategy?.[pid]?.format) || (['douyin', 'xhs', 'bilibili', 'channels', 'youtube'].includes(pid) ? 'video' : ['instagram', 'meta', 'tiktok', 'wechat'].includes(pid) ? 'image_text' : 'text');
      const next = FMT_CYCLE[(FMT_CYCLE.indexOf(cur) + 1) % FMT_CYCLE.length];
      savePlatStrat(pid, { format: next });
      const lab = next === 'video' ? '🎬 视频' : next === 'image_text' ? '🖼️ 图文（不传中文视频）' : '📝 纯文字（不传视频）';
      PS.toast(`${PS.PLATFORMS[pid].name} 发布载体已切为：${lab}`, 'good');
    });
    const runCoverGen = async (btn, mode) => {
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = mode === 'agent' ? '剪辑 Agent 精做封面中…' : '本地极速出图中…';
      try {
        const res = await PS.api('POST', `/api/publish/${ep.id}/generate-covers`, {
          mode,
          headline: main.querySelector('#covHeadlineIn')?.value.trim() || ep.title || '',
          subtitle: main.querySelector('#covSubtitleIn')?.value.trim() || '',
        });
        applyPubRes(res);
        PS.toast(mode === 'agent' ? `剪辑 Agent 已生成 3 比例封面并写入 final/上传/ ✓` : '1 秒本地生成 3 比例封面完成 ✓', 'good');
        PS.pages['pub-pack']();
      } catch (err) {
        PS.toast(err.message || '封面生成失败', 'warn');
        btn.disabled = false; btn.innerHTML = old;
      }
    };
    main.querySelector('#genCoverLocalBtn')?.addEventListener('click', e => runCoverGen(e.currentTarget, 'local'));
    main.querySelector('#genCoverAgentBtn')?.addEventListener('click', e => runCoverGen(e.currentTarget, 'agent'));
    main.querySelector('#rescanProj').onclick = async e => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        PS.S.projects = await PS.api('GET', '/api/projects');
        PS.save();
        PS.toast(`已扫描 ${(PS.S.projects.projects || []).length} 个本机工程目录`, 'good');
        PS.pages['pub-pack']();
      } catch (err) { PS.toast(err.message, 'warn'); btn.disabled = false; }
    };
    main.querySelectorAll('[data-import-proj]').forEach(b => b.onclick = async e => {
      const btn = e.currentTarget;
      const folder = b.dataset.importProj;
      btn.disabled = true; btn.textContent = '载入中…';
      try {
        const res = await PS.api('POST', '/api/publish/from-project', { folder });
        applyPubRes(res);
        if (res.episode?.id) curPubEpId = res.episode.id;
        PS.toast(`已载入《${res.episode?.nick || ''}》成片、封面与文案，正进入填表确认页`, 'good');
        location.hash = '#pub-confirm';
      } catch (err) {
        PS.toast(err.message || '载入失败', 'warn');
        btn.disabled = false; btn.textContent = '一键载入 → 去填表';
      }
    });
    main.querySelector('#pkSaveBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await PS.api('POST', `/api/publish/${ep.id}/pack`, {
          video_path: main.querySelector('#pkVideo').value.trim(),
          schedule: main.querySelector('#pkSched').value.trim(),
        });
        applyPubRes(res);
        PS.toast(`已真实导出 ${res.path}`, 'good');
        PS.pages['pub-pack']();
      } catch (err) {
        PS.toast(err.message || '导出失败', 'warn');
        btn.disabled = false;
      }
    });

    // ==================== 发布包装 Agent 面板事件绑定（titles / covers / copy / all） ====================
    if (ep) {
      const watchPackJob = (kind, job) => {
        const key = pKey(ep.id, kind);
        packActiveJobs[key] = job;
        stopPackJobPoll(key);
        PS.pages['pub-pack']();
        packJobTimers[key] = setInterval(async () => {
          try {
            const j = await PS.api('GET', `/api/cut/jobs/${job.id}`);
            packActiveJobs[key] = j;
            const logEl = document.getElementById(`packJobLog_${kind}`);
            if (logEl) { logEl.textContent = (j.logs || []).join('\n'); logEl.scrollTop = logEl.scrollHeight; }
            if (j.state !== 'running') {
              stopPackJobPoll(key);
              await PS.syncFromBackend().catch(() => {});
              if (j.state === 'done') PS.toast(`${j.title} 完成 ✓`, 'good');
              else PS.toast(j.error || `${PACK_KIND_UI[kind].label} Agent 任务失败`, 'warn');
              if (location.hash.startsWith('#pub-pack')) PS.pages['pub-pack']();
            }
          } catch (_) { stopPackJobPoll(key); }
        }, 950);
      };

      const callPackPrepare = async (kind, promptText) => {
        const res = await PS.api('POST', `/api/publish/${ep.id}/agent-prepare`, {
          kind,
          prompt_text: promptText || '',
          include_coupling_footer: true,
          headline: main.querySelector('#covHeadlineIn')?.value?.trim() || '',
          subtitle: main.querySelector('#covSubtitleIn')?.value?.trim() || '',
        });
        applyPubRes(res);
        packDraftOverrides[pKey(ep.id, kind)] = res.workspace?.userPrompt || promptText || '';
        return res;
      };

      // 自动监测 Orca / 外部 Agent 落盘
      stopPackWatch();
      const watchingKinds = PACK_KINDS.filter(k => {
        const st = getPackState(ep, k);
        const key = pKey(ep.id, k);
        return (st.status === 'running' || st.status === 'waiting_output') && st.epDir && !(packActiveJobs[key]?.state === 'running');
      });
      if (watchingKinds.length) {
        packWatchTimer = setInterval(async () => {
          if (!location.hash.startsWith('#pub-pack')) { stopPackWatch(); return; }
          let anyDone = false;
          for (const k of watchingKinds) {
            try {
              const r = await PS.api('GET', `/api/publish/${ep.id}/agent-poll?kind=${k}`);
              if (r.completed || r.status === 'done') {
                applyPubRes(r);
                anyDone = true;
                PS.toast(`Agent 已完成「${PACK_KIND_UI[k].label}」并自动入库 ✓`, 'good');
              }
            } catch (_) {}
          }
          if (anyDone) {
            stopPackWatch();
            await PS.syncFromBackend().catch(() => {});
            PS.pages['pub-pack']();
          }
        }, 3200);
      }

      main.querySelectorAll('[data-toggle-pack-agent]').forEach(btn => btn.onclick = async () => {
        const kind = btn.dataset.togglePackAgent;
        const key = pKey(ep.id, kind);
        if (packOpenPanels[key]) {
          packOpenPanels[key] = false;
          PS.pages['pub-pack']();
          return;
        }
        packOpenPanels[key] = true;
        const st = getPackState(ep, kind);
        PS.pages['pub-pack']();
        if (!st.promptDraft && !st.couplingFooter) {
          try {
            await callPackPrepare(kind, '');
            if (location.hash.startsWith('#pub-pack')) PS.pages['pub-pack']();
          } catch (err) {
            PS.toast(err.message || '准备提示词失败', 'warn');
          }
        }
      });

      main.querySelectorAll('[data-open-pack-prompt]').forEach(btn => btn.onclick = async () => {
        const kind = btn.dataset.openPackPrompt;
        const key = pKey(ep.id, kind);
        if (packOpenPanels[key] && packPromptVisible[key]) {
          packPromptVisible[key] = false;
          PS.pages['pub-pack']();
          return;
        }
        packOpenPanels[key] = true;
        packPromptVisible[key] = true;
        const st = getPackState(ep, kind);
        PS.pages['pub-pack']();
        if (!st.promptDraft && !st.couplingFooter) {
          try {
            await callPackPrepare(kind, '');
            if (location.hash.startsWith('#pub-pack')) PS.pages['pub-pack']();
          } catch (err) {
            PS.toast(err.message || '准备提示词失败', 'warn');
          }
        }
      });

      main.querySelectorAll('[data-pack-close]').forEach(btn => btn.onclick = () => {
        packOpenPanels[pKey(ep.id, btn.dataset.packClose)] = false;
        PS.pages['pub-pack']();
      });

      main.querySelectorAll('[data-pack-toggle-prompt]').forEach(btn => btn.onclick = () => {
        const key = pKey(ep.id, btn.dataset.packTogglePrompt);
        packPromptVisible[key] = !packPromptVisible[key];
        PS.pages['pub-pack']();
      });

      main.querySelectorAll('[data-pack-prompt]').forEach(ta => ta.oninput = e => {
        packDraftOverrides[pKey(ep.id, ta.dataset.packPrompt)] = e.currentTarget.value;
      });

      main.querySelectorAll('[data-pack-preset]').forEach(sel => sel.onchange = () => {
        const kind = sel.dataset.packPreset;
        const presets = getPackPresets(kind);
        const defTpl = String((PS.S.settings || {})[PACK_KIND_UI[kind].cfgKey] || '').trim() || PACK_DEFAULT_TPLS[kind];
        const tpl = (sel.value !== '' && presets[+sel.value]) ? presets[+sel.value].prompt : defTpl;
        const filled = fillPackPromptTemplate(kind, tpl, ep);
        packDraftOverrides[pKey(ep.id, kind)] = filled;
        const ta = main.querySelector(`[data-pack-prompt="${kind}"]`);
        if (ta) ta.value = filled;
      });

      main.querySelectorAll('[data-pack-refresh]').forEach(btn => btn.onclick = async () => {
        const kind = btn.dataset.packRefresh;
        const sel = main.querySelector(`[data-pack-preset="${kind}"]`);
        const presets = getPackPresets(kind);
        const defTpl = String((PS.S.settings || {})[PACK_KIND_UI[kind].cfgKey] || '').trim() || PACK_DEFAULT_TPLS[kind];
        const tpl = (sel && sel.value !== '' && presets[+sel.value]) ? presets[+sel.value].prompt : defTpl;
        btn.disabled = true;
        try {
          await callPackPrepare(kind, tpl);
          PS.toast(`已刷新「${PACK_KIND_UI[kind].label}」提示词与落盘路径约定 ✓`, 'good');
          PS.pages['pub-pack']();
        } catch (err) {
          PS.toast(err.message || '刷新失败', 'warn');
          btn.disabled = false;
        }
      });

      main.querySelectorAll('[data-pack-copy-prompt]').forEach(btn => btn.onclick = async () => {
        const kind = btn.dataset.packCopyPrompt;
        const ta = main.querySelector(`[data-pack-prompt="${kind}"]`);
        const promptText = (ta?.value || '').trim();
        try {
          const res = await callPackPrepare(kind, promptText);
          await navigator.clipboard?.writeText(res.workspace?.fullPrompt || promptText);
          PS.toast('已复制完整提示词（含工作台落盘与回调约定） ✓', 'good');
        } catch (_) {
          navigator.clipboard?.writeText(promptText);
          PS.toast('已复制提示词 ✓', 'good');
        }
      });

      main.querySelectorAll('[data-pack-dispatch]').forEach(btn => btn.onclick = async () => {
        const kind = btn.dataset.packDispatch;
        const ta = main.querySelector(`[data-pack-prompt="${kind}"]`);
        const prompt_text = (ta?.value || '').trim();
        if (!prompt_text) return PS.toast('提示词不能为空', 'warn');
        const selVal = main.querySelector(`[data-pack-dispatch-sel="${kind}"]`)?.value || 'cli';
        const isOrca = selVal.startsWith('orca:');
        const dispatch_mode = isOrca ? 'orca' : 'cli';
        const orca_agent = isOrca ? selVal.slice(5) : '';
        const oldHtml = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = isOrca ? '正在 Orca 拉起会话…' : '正在派发后台 CLI…';
        try {
          const res = await PS.api('POST', `/api/publish/${ep.id}/agent-dispatch`, {
            kind,
            prompt_text,
            include_coupling_footer: true,
            headline: main.querySelector('#covHeadlineIn')?.value?.trim() || '',
            subtitle: main.querySelector('#covSubtitleIn')?.value?.trim() || '',
            dispatch_mode,
            orca_agent,
            focus_orca: true,
          });
          applyPubRes(res);
          packOpenPanels[pKey(ep.id, kind)] = true;
          if (res.transport === 'orca') {
            PS.toast(`已在 Orca 开启「${PACK_KIND_UI[kind].label}」会话（${orca_agent}），落盘后自动入库 ✓`, 'good');
            PS.pages['pub-pack']();
          } else if (res.job) {
            watchPackJob(kind, res.job);
          } else {
            PS.pages['pub-pack']();
          }
        } catch (err) {
          PS.toast(err.message || '派发失败', 'warn');
          btn.disabled = false;
          btn.innerHTML = oldHtml;
        }
      });

      main.querySelectorAll('[data-pack-clear-job]').forEach(btn => btn.onclick = () => {
        delete packActiveJobs[pKey(ep.id, btn.dataset.packClearJob)];
        PS.pages['pub-pack']();
      });

      main.querySelectorAll('[data-pack-poll]').forEach(btn => btn.onclick = async () => {
        const kind = btn.dataset.packPoll;
        btn.disabled = true;
        try {
          const r = await PS.api('GET', `/api/publish/${ep.id}/agent-poll?kind=${kind}&force=true`);
          applyPubRes(r);
          if (r.completed || r.status === 'done') {
            await PS.syncFromBackend().catch(() => {});
            PS.toast(`已检测到「${PACK_KIND_UI[kind].label}」产出并自动入库 ✓`, 'good');
          } else if (r.writing) {
            PS.toast('检测到文件正在写入中，请稍候几秒再试', 'info');
          } else {
            PS.toast(r.error || '暂未在约定目录检测到新产出文件，Agent 可能仍在执行中', 'warn');
          }
          PS.pages['pub-pack']();
        } catch (err) {
          PS.toast(err.message || '检测失败', 'warn');
          btn.disabled = false;
        }
      });

      main.querySelectorAll('[data-pack-open-dir]').forEach(btn => btn.onclick = () => {
        const st = getPackState(ep, btn.dataset.packOpenDir);
        if (st.epDir) PS.api('POST', '/api/system/open-folder', { path: st.epDir }).catch(() => {});
      });

      main.querySelectorAll('[data-pack-copy-sid]').forEach(btn => btn.onclick = () => {
        const st = getPackState(ep, btn.dataset.packCopySid);
        const txt = st.resumeCmd || st.sessionId || '';
        if (txt) { navigator.clipboard?.writeText(txt); PS.toast('已复制会话恢复命令 ✓', 'good'); }
      });

      main.querySelectorAll('[data-pack-rev-send]').forEach(btn => btn.onclick = async () => {
        const kind = btn.dataset.packRevSend;
        const inp = main.querySelector(`[data-pack-rev-in="${kind}"]`);
        const note = (inp?.value || '').trim();
        if (!note) return PS.toast('请输入你想让 Agent 微调的修改意见', 'warn');
        btn.disabled = true;
        try {
          const res = await PS.api('POST', `/api/publish/${ep.id}/agent-dispatch`, { kind, revision_note: note });
          applyPubRes(res);
          if (res.job) watchPackJob(kind, res.job);
          else {
            PS.toast(`已追发修改意见到原 Orca「${PACK_KIND_UI[kind].label}」会话 ✓`, 'good');
            PS.pages['pub-pack']();
          }
        } catch (err) {
          PS.toast(err.message || '追发失败', 'warn');
          btn.disabled = false;
        }
      });
    }
  };

  // ==================== 发布 · 确认（#pub-confirm · 100% MIT 开源自研专用 Chrome 填表引擎） ====================
  PS.pages['pub-confirm'] = function () {
    const activeList = pubEpisodes(false);
    const allList = pubEpisodes(true);
    const archivedCount = Math.max(0, allList.length - activeList.length);
    const list = showArchivedPub ? allList : activeList;
    if (PS.S.activePubEpId && list.some(e => e.id === PS.S.activePubEpId)) {
      curPubEpId = PS.S.activePubEpId;
    }
    const ep = list.find(e => e.id === curPubEpId) || list[0] || null;
    curPubEpId = ep ? ep.id : null;
    PS.S.activePubEpId = ep ? ep.id : null;
    const active = PS.activePlats();

    if (!ep) {
      const main = PS.shell('pub-confirm', [['发布工作台', '#pub-confirm'], ['2. 一键填表发布', '#pub-confirm']], `
        ${PS.itemPipelineBar('publish', '')}
        <div class="ph">
          <div>
            <h1>2. 一键填表发布</h1>
            <p>自研开源多平台填表引擎：自动在专用 Chrome 打开创作页、填文案/传视频并截图留档；发完一键归档进复盘。</p>
          </div>
        </div>
        <div class="card stack" style="padding:32px 26px">
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <span class="pill good">全部清零</span>
            <b style="font-size:16.5px">目前没有待发布的视频</b>
          </div>
          <p class="sub m0" style="line-height:1.7;max-width:640px">所有已发布的视频都已经自动归档进「复盘」看板，不再干扰你的待办列表。等你把下一条视频剪完出片，或者从工程目录载入新成片，它会自动出现在这里等待一键分发。</p>
          <div class="row" style="gap:8px;margin-top:6px;flex-wrap:wrap">
            <a class="btn primary" href="#cut">去剪辑工作台 ›</a>
            <a class="btn" href="#pub-pack">从本机工程目录载入 ›</a>
            <a class="btn" href="#review">去复盘看已发视频数据 ›</a>
            ${archivedCount ? `<button class="btn ghost s" id="togArchivedCf">查看已归档的 ${archivedCount} 条历史记录</button>` : ''}
          </div>
        </div>
      `);
      main.querySelector('#togArchivedCf')?.addEventListener('click', () => {
        showArchivedPub = true;
        PS.pages['pub-confirm']();
      });
      return;
    }

    const main = PS.shell('pub-confirm', [['发布工作台', '#pub-confirm'], ['2. 一键填表发布', '#pub-confirm']], `
      ${PS.itemPipelineBar('publish', ep.title)}
      <div class="ph">
        <div>
          <h1>2. 一键填表发布</h1>
          <p>100% MIT 自研 CDP 引擎（零闭源插件）：自动在专用 Chrome 打开创作页、填文案/传视频并截图留档；国内四家严格停在「等你点发」，发完一键进复盘。</p>
        </div>
        <div class="acts" style="flex-wrap:wrap;gap:8px">
          <select id="cfSel" style="width:230px">${list.map(e => `<option value="${e.id}" ${e.id === ep.id ? 'selected' : ''}>EP${e.episode} · ${PS.esc(e.nick)}${(e.archived || e.publishJson?.archived) ? ' (已归档)' : ''}</option>`).join('')}</select>
          <button class="btn s" id="cfCheckLoggedBtn" title="只勾选当前已登录的平台">只选已登录</button>
          <button class="btn" id="cfLocalizeBtn">${PS.icon('spark', 'sm')}分平台适配文案（中→英）</button>
          <button class="btn primary" id="fillAll">${PS.icon('chrome', 'sm')}分批填表已勾选平台</button>
          ${!(ep.archived || ep.publishJson?.archived) ? '<button class="btn good" id="cfArchiveBtn" title="本条视频已发完，移出发布待办并进入复盘">✓ 已发完 · 移入复盘</button>' : '<button class="btn ghost s" id="togArchivedCf">隐藏已归档</button>'}
        </div>
      </div>

      <section class="pub-grid">
        ${active.map(pid => {
          const p = PS.PLATFORMS[pid];
          const t = ep.tasks[pid] || { state: 'planned', detail: '等待开跑' };
          const sm = STATE_META[t.state] || STATE_META.planned;
          const platState = (PS.S.platforms || {})[pid] || {};
          const isLogged = platState.loggedIn !== false;
          const defaultChecked = isLogged && ['planned', 'failed'].includes(t.state);
          let btn = '';
          if (t.state === 'planned') {
            btn = `<button class="btn primary s" data-fill="${pid}">填这一家</button>`;
          } else if (t.state === 'failed') {
            btn = `<button class="btn primary s" data-fill="${pid}">重试填表</button>`
              + (t.hasScreenshot ? `<button class="btn s" data-shot="${pid}">看现场截图</button>` : '');
          } else if (t.state === 'awaiting_user') {
            btn = `<button class="btn good s" data-sync="${pid}">我已点发 → 自动取链</button>`
              + `<button class="btn s" data-mark="${pid}">贴链确认</button>`
              + (t.hasScreenshot ? `<button class="btn s" data-shot="${pid}">看截图</button>` : '');
          } else if (t.state === 'scheduled') {
            btn = `<button class="btn s" data-sync="${pid}">核对定时并取链</button><button class="btn s" data-mark="${pid}">改状态</button>`;
          } else if (t.state === 'published') {
            btn = `<a class="btn s" href="${PS.esc(t.url || '#')}" target="_blank" rel="noopener">打开作品 ↗</a>`
              + (t.hasScreenshot ? `<button class="btn s" data-shot="${pid}">存档</button>` : `<button class="btn s" data-fill="${pid}">重填</button>`);
          }

          const stMap = PS.S.settings.platformStrategy || {};
          const pStrat = stMap[pid] || {
            lang: ['douyin', 'xhs', 'bilibili', 'channels', 'youtube', 'wechat'].includes(pid) ? 'zh' : 'en',
            format: ['douyin', 'xhs', 'bilibili', 'channels', 'youtube'].includes(pid) ? 'video' : ['instagram', 'meta', 'tiktok', 'wechat'].includes(pid) ? 'image_text' : 'text',
          };
          const stratTag = `${(pStrat.lang || 'zh').toUpperCase()} · ${pStrat.format === 'video' ? '🎬 视频' : pStrat.format === 'image_text' ? '🖼️ 图文' : '📝 纯文字'}`;

          return `<div class="pub-card ${t.state}">
            <div class="row">
              <input type="checkbox" data-pick-plat="${pid}" ${defaultChecked ? 'checked' : ''} title="勾选加入批量填表队列" style="width:15px;height:15px;cursor:pointer;flex:none">
              ${PS.plogo(pid, 22)}<b>${p.name}</b>
              <span class="pill" style="font-size:10px;padding:1px 6px">${stratTag}</span>
              ${!isLogged ? '<span class="pill warn" style="font-size:10px;padding:1px 5px">未登录</span>' : ''}
              <span class="grow"></span>
              <span class="pill ${sm.cls}">${sm.label}</span>
            </div>
            <div class="sub" style="min-height:38px;line-height:1.55">${PS.esc(t.detail || '就绪')}</div>
            <div class="row" style="margin-top:auto;padding-top:8px;border-top:1px solid var(--line-soft);gap:6px">
              ${btn}
              <span class="grow"></span>
              <span class="sub" style="font-size:11px">${p.mode === 'manual' ? '只填不发' : '核对后发'}</span>
            </div>
          </div>`;
        }).join('')}
      </section>
    `);

    main.querySelector('#cfSel').onchange = e => { curPubEpId = +e.target.value; PS.pages['pub-confirm'](); };
    main.querySelector('#cfArchiveBtn')?.addEventListener('click', () => archivePubEpisode(ep, 'done', () => PS.pages['pub-confirm']()));
    main.querySelector('#togArchivedCf')?.addEventListener('click', () => { showArchivedPub = false; PS.pages['pub-confirm'](); });
    main.querySelector('#cfLocalizeBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = 'AI 本地化适配中…';
      try {
        const res = await PS.api('POST', `/api/publish/${ep.id}/localize`, { platforms: active });
        applyPubRes(res);
        PS.toast(`已为 ${res.localized} 个平台生成本地化文案（含英文平台改写）✓`, 'good');
        PS.pages['pub-confirm']();
      } catch (err) {
        PS.toast(err.message || '本地化适配失败', 'warn');
        btn.disabled = false; btn.innerHTML = old;
      }
    });

    async function fillOne(pid, btnEl) {
      const p = PS.PLATFORMS[pid];
      if (btnEl) { btnEl.disabled = true; btnEl.textContent = 'Chrome 填表中…'; }
      try {
        const res = await PS.api('POST', `/api/publish/${ep.id}/fill`, { platform: pid });
        applyPubRes(res);
        PS.toast(res.ok ? `${p.name} 已校验填妥并截图留档，请亲自点发布` : (res.detail || res.reason || `${p.name} 填表未通过校验`), res.ok ? 'good' : 'warn');
        PS.pages['pub-confirm']();
      } catch (err) {
        PS.toast(err.message || `${p.name} 填表失败`, 'warn');
        if (btnEl) { btnEl.disabled = false; btnEl.textContent = '填这一家'; }
      }
    }

    main.querySelector('#cfCheckLoggedBtn')?.addEventListener('click', () => {
      main.querySelectorAll('[data-pick-plat]').forEach(cb => {
        const pid = cb.dataset.pickPlat;
        const isLogged = ((PS.S.platforms || {})[pid] || {}).loggedIn !== false;
        const st = ep.tasks[pid]?.state || 'planned';
        cb.checked = isLogged && ['planned', 'failed'].includes(st);
      });
      PS.toast('已按登录状态刷新勾选队列 ✓', 'good');
    });
    main.querySelectorAll('[data-fill]').forEach(b => b.onclick = e => fillOne(b.dataset.fill, e.currentTarget));
    main.querySelector('#fillAll').onclick = async e => {
      const picked = [...main.querySelectorAll('[data-pick-plat]:checked')].map(cb => cb.dataset.pickPlat);
      const todo = picked.length ? picked : active.filter(pid => ['planned', 'failed'].includes(ep.tasks[pid]?.state || 'planned'));
      if (!todo.length) return PS.toast('请先勾选至少 1 个待填表平台');
      const btn = e.currentTarget;
      btn.disabled = true;
      for (let i = 0; i < todo.length; i++) {
        btn.textContent = `正在填 ${PS.PLATFORMS[todo[i]].name} (${i + 1}/${todo.length})…`;
        await fillOne(todo[i], null);
      }
      btn.disabled = false;
    };

    main.querySelectorAll('[data-sync]').forEach(b => b.onclick = async e => {
      const pid = b.dataset.sync;
      const btn = e.currentTarget;
      const old = btn.textContent;
      btn.disabled = true; btn.textContent = '后台扫链中…';
      try {
        const res = await PS.api('POST', `/api/publish/${ep.id}/sync`, { platform: pid });
        applyPubRes(res);
        if (res.found) {
          PS.toast(`${PS.PLATFORMS[pid].name} 链接已自动写回：${res.url}`, 'good');
        } else {
          PS.toast(res.reason || '暂未扫到新发布作品，可稍后重试或点「贴链确认」', 'warn');
        }
        PS.pages['pub-confirm']();
      } catch (err) {
        PS.toast(err.message || '自动取链失败', 'warn');
        btn.disabled = false; btn.textContent = old;
      }
    });

    main.querySelectorAll('[data-mark]').forEach(b => b.onclick = () => {
      const pid = b.dataset.mark;
      const p = PS.PLATFORMS[pid];
      const cur = ep.tasks[pid] || {};
      PS.modal({
        title: `手动确认已发布 · EP${ep.episode} · ${p.name}`,
        body: `<div class="stack">
          <div><label class="sub" style="display:block;margin-bottom:4px">作品链接（可选）</label><input type="url" id="mkUrl" value="${PS.esc(cur.url || '')}" placeholder="https://..."></div>
          <div><label class="sub" style="display:block;margin-bottom:4px">状态</label>
            <select id="mkState"><option value="published" selected>已发布</option><option value="scheduled">已定时</option><option value="planned">重置为待开跑</option></select>
          </div>
        </div>`,
        foot: `<button class="btn" data-close>取消</button><button class="btn primary" id="mkSave">保存状态</button>`,
        onOpen(mb, close) {
          mb.querySelector('#mkSave').onclick = async () => {
            const url = mb.querySelector('#mkUrl').value.trim();
            const state = mb.querySelector('#mkState').value;
            const res = await PS.api('POST', `/api/publish/${ep.id}/mark`, { platform: pid, state, url });
            applyPubRes(res);
            close();
            PS.toast(`${p.name} 状态已写入 SQLite`, 'good');
            PS.pages['pub-confirm']();
          };
        },
      });
    });

    main.querySelectorAll('[data-shot]').forEach(b => b.onclick = () => {
      const pid = b.dataset.shot;
      const p = PS.PLATFORMS[pid];
      const t = ep.tasks[pid] || {};
      const imgUrl = `/api/publish/${ep.id}/screenshot/${pid}?t=${Date.now()}`;
      PS.modal({
        title: `提交前截图存档 · EP${ep.episode} · ${p.name}`,
        wide: true,
        body: `<div class="stack">
          <div class="sub mono" style="font-size:12px">存档路径：${PS.esc(t.screenshot || `~/.park-studio/projects/EP${ep.episode}/publish_shots/${pid}.jpg`)}</div>
          <img src="${imgUrl}" alt="提交前截图" style="width:100%;border-radius:10px;border:1px solid var(--line-soft)" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'src-notice',textContent:'暂无本机实拍截图（点击「填这一家」后会自动截取提交前画面）'}))">
        </div>`,
        foot: `<button class="btn primary" data-close>关闭</button>`,
      });
    });
  };

  // ==================== 发布 · 已发（#pub-sent · 极简矩阵 + 14 天分发日历） ====================
  let sentView = 'matrix';

  PS.pages['pub-sent'] = function () {
    const active = PS.activePlats();
    const realEps = PS.S.analytics?.episodes || [];
    let body = '';

    if (!realEps.length) {
      body = `<div class="card stack">
        <b>暂无已发作品记录</b>
        <p class="sub m0">点击中控大屏右上角「立即采数」或复盘页「立即采流量」，专用 Chrome 会自动从各平台拉取你已发布的全部作品并生成全平台矩阵。</p>
      </div>`;
    } else if (sentView === 'matrix') {
      body = `
        <div class="row sub" style="font-size:12.5px">
          <span>每条内容 × 每个平台 1 格（共 ${realEps.length} 期真实已发作品）：</span>
          <span><b style="color:var(--good)">✓</b> 已发布并采回数据（点击直达原链接）</span>
          <span>○ 暂未采到</span>
        </div>
        <section class="card pad-0">
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>作品</th>${active.map(pid => `<th style="text-align:center">${PS.PLATFORMS[pid].name}</th>`).join('')}<th class="n">合计播放</th></tr></thead>
            <tbody>
              ${realEps.map(e => `<tr>
                <td><b>${PS.esc(e.title)}</b><div class="sub" style="font-size:11.5px">${PS.esc(e.published_at || '日期未标')} · 已归并 ${e.platformCount} 平台</div></td>
                ${active.map(pid => {
                  const pw = e.platforms?.[pid];
                  if (pw) return `<td style="text-align:center"><a class="sym ok" href="${PS.esc(pw.url || '#')}" target="_blank" rel="noopener" data-tip="${PS.PLATFORMS[pid].name} · 播放 ${PS.fmt(pw.views)} · 赞 ${PS.fmt(pw.likes)}">✓</a></td>`;
                  return `<td style="text-align:center"><span class="sym none">○</span></td>`;
                }).join('')}
                <td class="n"><b>${PS.fmt(e.views)}</b></td>
              </tr>`).join('')}
            </tbody>
          </table></div>
        </section>`;
    } else {
      const cells = [];
      for (let off = -13; off <= 0; off++) {
        const dt = new Date(Date.now() + off * 864e5);
        const pad = n => String(n).padStart(2, '0');
        const ds = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
        const hits = realEps.filter(e => (e.published_at || '').slice(0, 10) === ds);
        cells.push(`<div class="cal-day ${off === 0 ? 'today' : ''}">
          <div class="row" style="justify-content:space-between;font-size:12px"><b class="mono">${ds.slice(5)}</b><span class="sub">${off === 0 ? '今天' : ''}</span></div>
          ${hits.map(e => `<div class="cal-ep pub" onclick="location.hash='#review'"><b>${PS.esc(e.nick)}</b><div class="sub" style="font-size:10.5px">${PS.kfmt(e.views)} 播放</div></div>`).join('')}
        </div>`);
      }
      body = `<div class="cal-grid">${cells.join('')}</div>`;
    }

    const main = PS.shell('pub-sent', [['发布工作台', '#pub-confirm'], ['已发 · 矩阵与日历', '#pub-sent']], `
      <div class="ph">
        <div><h1>已发 · 全平台矩阵</h1><p>100% 真实已发作品在 ${active.length} 个平台的归并与播放总览。</p></div>
        <div class="acts">
          <div class="seg">
            <button class="${sentView === 'matrix' ? 'on' : ''}" id="vMat">矩阵表</button>
            <button class="${sentView === 'cal' ? 'on' : ''}" id="vCal">近 14 天日历</button>
          </div>
        </div>
      </div>
      ${body}
    `);

    main.querySelector('#vMat').onclick = () => { sentView = 'matrix'; PS.pages['pub-sent'](); };
    main.querySelector('#vCal').onclick = () => { sentView = 'cal'; PS.pages['pub-sent'](); };
  };

  // ==================== 复盘 · 宽屏作品分析、跨平台主从复盘与可视化经营周报（#review） ====================
  let revTab = 'douyin';
  let dySort = 'date';
  let ageSelIdx = 0;
  let ageFilter = 'all';
  let ageSort = 'date';

  PS.pages.review = function (sub) {
    if (['douyin', 'age', 'weekly'].includes(sub)) revTab = sub;
    const an = PS.S.analytics || {};
    const dy = an.douyin || { count: 0, medianViews: 0, medianLikes: 0, favLikePct: 0, hit3xCount: 0, scatter: [] };
    const ageAll = an.ageReviews || [];
    const wb = an.weeklyBrief || null;
    const fmtDur = s => s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : (s ? `${s}s` : '–');
    const dyFan = PS.fanStats('douyin');

    const retBar = (val, tone) => {
      if (val == null) return '<span class="sub">–</span>';
      const w = Math.max(4, Math.min(100, Number(val)));
      return `<span class="ret-mini"><b>${val}%</b><span class="ret-mini-bar ${tone || ''}"><i style="width:${w}%"></i></span></span>`;
    };

    let body = '';
    let sortedDy = [...(dy.scatter || [])];
    const dyHasAny = (dy.totalCount ?? dy.scatter?.length ?? dy.count ?? 0) > 0;
    const dyActiveCount = dy.sampleCount ?? dy.count ?? 0;
    let filteredAge = [...ageAll];

    if (revTab === 'douyin') {
      if (dySort === 'views') sortedDy.sort((a, b) => (b.views || 0) - (a.views || 0));
      else if (dySort === 'c5s') sortedDy.sort((a, b) => (b.completion5sPct ?? -1) - (a.completion5sPct ?? -1));
      else if (dySort === 'stay2s') sortedDy.sort((a, b) => (b.stay2sPct ?? -1) - (a.stay2sPct ?? -1));
      else if (dySort === 'fans') sortedDy.sort((a, b) => (b.fansGained ?? -1) - (a.fansGained ?? -1));
      // 置灰作品固定沉底，并保持 sortedDy 与 data-next-idx 一致
      sortedDy.sort((a, b) => Number(Boolean(a.muted)) - Number(Boolean(b.muted)));

      if (!dyHasAny) {
        body = PS.previewCard({
          badge: '示例预览 · 接入真实数据后自动替换',
          title: '尚未采集到抖音作品与留存数据',
          desc: '在专用 Chrome 登录抖音创作者中心后点「立即采流量」，这里会自动生成 2 秒留存、5 秒完播、封面点击率、单条涨粉与 3× 爆款对比分析。下方为实测效果预览图：',
          img: '/img/previews/review.png',
          secondaryHtml: '<a class="btn s" href="#settings">去登录抖音 ›</a>',
          primaryBtn: `<button class="btn primary s" onclick="document.getElementById('revCollectBtn')?.click()">${PS.icon('refresh', 'sm')}立即采流量</button>`,
        });
      } else {
        const sampleBadge = `<span class="pill" style="font-size:11px">规则推断 · 基于 ${dyActiveCount} 条实测作品</span>${dy.mutedCount ? `<span class="pill" style="font-size:11px">已排除 ${dy.mutedCount} 条置灰</span>` : ''}${dy.lowSample ? '<span class="pill wait" style="font-size:11px">样本不足 10 条，仅供参考</span>' : ''}`;
        body = `
        <div class="kpi-row">
          <div class="kpi-card">
            <div class="kpi-lab">抖音粉丝</div>
            <div class="kpi-val">${PS.fmt(dyFan.total)}</div>
            <div class="sub" style="font-size:11.5px;margin-top:4px">7日 ${PS.sgn(dyFan.d7)} · 作品涨粉 ${dy.totalFansGained != null ? '+' + PS.fmt(dy.totalFansGained) : '待同步'}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lab">中位播放 · 3× 爆款</div>
            <div class="kpi-val">${dy.count ? PS.kfmt(dy.medianViews) : '–'}</div>
            <div class="sub" style="font-size:11.5px;margin-top:4px"><b style="color:var(--accent)">${dy.hit3xCount || 0} 条</b> 3×爆款 · 点赞中位 ${dy.count ? PS.fmt(dy.medianLikes) : '–'}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lab">2 秒留存（2s 跳出）</div>
            <div class="kpi-val" style="color:${(dy.median2sStayPct || 0) >= 60 ? 'var(--good)' : 'var(--ink)'}">${dy.median2sStayPct != null ? dy.median2sStayPct + '%' : '待采'}</div>
            <div class="sub" style="font-size:11.5px;margin-top:4px">${dy.median2sBouncePct != null ? `2秒跳出中位 ${dy.median2sBouncePct}%` : '点「立即采流量」同步'}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lab">5 秒完播率（中位）</div>
            <div class="kpi-val" style="color:${(dy.median5sPct || 0) >= 35 ? 'var(--good)' : 'var(--accent)'}">${dy.median5sPct != null ? dy.median5sPct + '%' : '待采'}</div>
            <div class="sub" style="font-size:11.5px;margin-top:4px">${dy.medianCompletionPct != null ? `全片完播中位 ${dy.medianCompletionPct}%` : '开头抓人核心指标'}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lab">平均播放时长</div>
            <div class="kpi-val">${dy.medianAvgViewS != null ? dy.medianAvgViewS + 's' : '待采'}</div>
            <div class="sub" style="font-size:11.5px;margin-top:4px">收藏 / 赞比 <b>${dy.count ? dy.favLikePct + '%' : '–'}</b></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-lab">封面点击率（中位）</div>
            <div class="kpi-val">${dy.medianCoverCtrPct != null ? dy.medianCoverCtrPct + '%' : '待采'}</div>
            <div class="sub" style="font-size:11.5px;margin-top:4px">主页访问 ${dy.totalHomeVisits != null ? PS.fmt(dy.totalHomeVisits) : '–'}</div>
          </div>
        </div>

        ${(dy.retentionInsights && dy.retentionInsights.length) ? `
          <section class="card stack tight" style="padding:14px 18px">
            <div class="row" style="gap:8px;flex-wrap:wrap"><b style="font-size:13.5px">抖音留存与爆款归因</b>${sampleBadge}<span class="sub" style="font-size:12px">基于真实 2s 跳出 / 5s 完播 / 封面点击 / 单条涨粉按中位数规则计算</span></div>
            <div class="rev-2col-eq" style="gap:10px">
              ${dy.retentionInsights.map(i => `<div class="ins-item" style="background:var(--sunk);padding:10px 12px;border-radius:10px"><em class="${i.cls}">${i.tag}</em><div>${i.html}</div></div>`).join('')}
            </div>
          </section>
        ` : ''}

        <div class="rev-2col-eq">
          <div class="card stack">
            <div class="card-h">
              <h3>开头留存体检（2秒留存 × 5秒完播）</h3>
              <span class="sub">浅柱=2s留存 · 实柱=5s完播（金=3×爆款）· 绿点=封面点击</span>
            </div>
            <div class="chart-box tall" id="dyRetentionChart"></div>
          </div>
          <div class="card stack">
            <div class="card-h">
              <h3>时长 × 播放散点图（参与复盘 ${dyActiveCount} 条）</h3>
              <span class="sub">金色圆点 = 高于中位数 3 倍以上 · 悬停看完整留存与涨粉</span>
            </div>
            <div class="chart-box tall" id="dyScatter"></div>
          </div>
        </div>

        ${sortedDy.length ? `
          <section class="card pad-0">
            <div class="card-h" style="padding:14px 18px 8px;flex-wrap:wrap;gap:10px">
              <div>
                <h3 style="margin:0">抖音作品实测明细（含留存 / 封面 / 涨粉）</h3>
                <span class="sub" style="font-size:12px">来自抖音创作者后台实时拉取 · 点标题直达原视频</span>
              </div>
              <div class="seg" id="dySortSeg">
                ${[
                  ['date', '按最新'],
                  ['views', '按播放'],
                  ['c5s', '按 5s 完播'],
                  ['stay2s', '按 2s 留存'],
                  ['fans', '按单条涨粉'],
                ].map(([k, lab]) => `<button type="button" class="${dySort === k ? 'on' : ''}" data-dysort="${k}">${lab}</button>`).join('')}
              </div>
            </div>
            <div class="tbl-wrap"><table class="tbl">
              <thead><tr>
                <th style="min-width:260px">标题与诊断</th>
                <th>发布日</th>
                <th class="n">时长</th>
                <th class="n">播放 / 倍数</th>
                <th class="n">2s 留存 / 跳出</th>
                <th class="n">5s 完播</th>
                <th class="n">均看 / 完播</th>
                <th class="n">封面点击</th>
                <th class="n">单条涨粉</th>
                <th class="n">赞 · 藏 · 评</th>
                <th class="n">操作</th>
              </tr></thead>
              <tbody>${sortedDy.map((w, idx) => `<tr style="${w.muted ? 'opacity:.45;filter:grayscale(.65)' : ''}">
                <td>
                  <a href="${PS.esc(w.url || '#')}" target="_blank" rel="noopener" style="font-weight:600;display:block">${PS.esc(w.title)}</a>
                  ${w.muted ? '<span class="pill" style="font-size:10.5px;padding:1px 6px;margin-top:4px;margin-right:4px;display:inline-flex">已置灰 · 不计统计</span>' : ''}
                  ${w.diagTag && !w.muted ? `<span class="pill ${w.diagTone || ''}" style="font-size:10.5px;padding:1px 6px;margin-top:4px;display:inline-flex">${PS.esc(w.diagTag)}</span>` : ''}
                </td>
                <td class="mono sub" style="font-size:12px;white-space:nowrap">${PS.esc(w.published_at || '–')}</td>
                <td class="n mono sub">${fmtDur(w.sec)}</td>
                <td class="n" style="white-space:nowrap"><b>${PS.fmt(w.views)}</b> <span class="pill ${w.mult >= 3 && !w.muted ? 'accent' : ''}" style="font-size:11px;padding:1px 6px">${w.mult}×</span></td>
                <td class="n" style="white-space:nowrap">
                  ${retBar(w.stay2sPct, (w.bounce2sPct || 0) >= 42 ? 'warn' : ((w.stay2sPct || 0) >= 65 ? 'good' : ''))}
                  ${w.bounce2sPct != null ? `<div class="sub" style="font-size:10.5px">跳出 ${w.bounce2sPct}%</div>` : ''}
                </td>
                <td class="n" style="white-space:nowrap">${retBar(w.completion5sPct, (w.completion5sPct || 0) >= 42 ? 'good' : ((w.completion5sPct || 0) < 30 ? 'warn' : ''))}</td>
                <td class="n mono" style="white-space:nowrap">
                  <div>${w.avgViewS != null ? w.avgViewS + 's' : '–'}</div>
                  <div class="sub" style="font-size:10.5px">${w.completionPct != null ? `完播 ${w.completionPct}%` : ''}</div>
                </td>
                <td class="n mono" style="white-space:nowrap">${w.coverCtrPct != null ? `<b>${w.coverCtrPct}%</b>` : '<span class="sub">–</span>'}</td>
                <td class="n mono" style="white-space:nowrap">
                  ${w.fansGained != null ? `<b style="color:${w.fansGained >= 200 ? 'var(--good)' : 'var(--ink)'}">+${PS.fmt(w.fansGained)}</b>` : '<span class="sub">–</span>'}
                  ${w.homeVisits ? `<div class="sub" style="font-size:10.5px">主页 ${PS.kfmt(w.homeVisits)}</div>` : ''}
                </td>
                <td class="n mono sub" style="font-size:12px;white-space:nowrap">${PS.fmt(w.likes)} / ${PS.fmt(w.favorites)} / ${PS.fmt(w.comments)}</td>
                <td class="n" style="white-space:nowrap">
                  <button type="button" class="btn s ${w.mult >= 3 && !w.muted ? 'primary' : ''}" data-next-idx="${idx}">反推选题</button>
                  <button type="button" class="btn s" data-mute-wk="${PS.esc(w.workKey || `douyin:${w.work_id}`)}" data-mute-to="${w.muted ? '0' : '1'}" title="${w.muted ? '恢复参与复盘统计' : '置灰并沉底，不计入复盘均值与诊断'}">${w.muted ? '恢复' : '置灰'}</button>
                </td>
              </tr>`).join('')}</tbody>
            </table></div>
          </section>
        ` : ''}
      `;
      }
    } else if (revTab === 'age') {
      if (ageFilter === 'multi') filteredAge = filteredAge.filter(e => (e.platformCount || Object.keys(e.platforms || {}).length) >= 2);
      if (ageSort === 'views') filteredAge.sort((a, b) => (b.views || 0) - (a.views || 0));
      else if (ageSort === 'inter') filteredAge.sort((a, b) => (b.interRate || 0) - (a.interRate || 0));
      // 无论按什么排序，已置灰期次始终沉底显示在最下方
      filteredAge.sort((a, b) => Number(Boolean(a.muted)) - Number(Boolean(b.muted)));
      if (ageSelIdx >= filteredAge.length) ageSelIdx = 0;

      const multiCount = ageAll.filter(e => (e.platformCount || Object.keys(e.platforms || {}).length) >= 2).length;
      if (!ageAll.length) {
        body = PS.previewCard({
          badge: '示例预览 · 接入真实数据后自动替换',
          title: '暂无跨平台单期复盘数据',
          desc: '点击「立即采流量」，系统会自动归并各平台发过的同一期作品，支持手动合并/拆开，并持续按天记录快照生成 1/3/7 天同龄对比。下方为效果预览图：',
          img: '/img/previews/review.png',
          secondaryHtml: '<a class="btn s" href="#settings">去登录平台 ›</a>',
          primaryBtn: `<button class="btn primary s" onclick="document.getElementById('revCollectBtn')?.click()">${PS.icon('refresh', 'sm')}立即采流量</button>`,
        });
      } else {
        const cur = filteredAge[ageSelIdx] || filteredAge[0];
        const bdown = cur ? (cur.platformBreakdown || Object.entries(cur.platforms || {}).map(([pid, pw]) => ({
          platform: pid, name: PS.PLATFORMS[pid]?.name || pid, views: pw.views || 0,
          sharePct: cur.views ? Math.round((pw.views / cur.views) * 1000) / 10 : 0,
          likes: pw.likes || 0, favorites: pw.favorites || 0, comments: pw.comments || 0,
          interRate: pw.views ? Math.round(((pw.likes + pw.favorites + pw.comments + (pw.shares || 0)) / pw.views) * 1000) / 10 : 0,
          url: pw.url || '',
        }))) : [];
        const dyEntry = bdown.find(x => x.platform === 'douyin' && !x.muted && (x.completion5sPct != null || x.stay2sPct != null));

        body = `
          <div class="row" style="flex-wrap:wrap;gap:10px">
            <div class="seg" id="ageFilterSeg">
              <button type="button" class="${ageFilter === 'all' ? 'on' : ''}" data-af="all">全部期次 (${ageAll.length})</button>
              <button type="button" class="${ageFilter === 'multi' ? 'on' : ''}" data-af="multi">多平台归并 (${multiCount})</button>
            </div>
            <div class="seg" id="ageSortSeg">
              <button type="button" class="${ageSort === 'date' ? 'on' : ''}" data-as="date">按最新</button>
              <button type="button" class="${ageSort === 'views' ? 'on' : ''}" data-as="views">按播放最高</button>
              <button type="button" class="${ageSort === 'inter' ? 'on' : ''}" data-as="inter">按互动率</button>
            </div>
            <span class="grow"></span>
            <span class="sub" style="font-size:12px">左侧选一期，右侧看全平台拆解、留存漏斗与 1/3/7 天快照</span>
          </div>

          ${!cur ? '<div class="card"><span class="sub">当前筛选下暂无期次，请切回「全部期次」。</span></div>' : `
          <div class="ep-split">
            <div class="ep-list">
              ${filteredAge.map((ep, i) => `<button type="button" class="ep-item ${i === ageSelIdx ? 'on' : ''}" data-age-idx="${i}" style="${ep.muted ? 'opacity:.46;filter:grayscale(.65)' : ''}">
                <div class="row" style="gap:6px">
                  <span class="pill ${i === ageSelIdx && !ep.muted ? 'accent' : ''}" style="font-size:11px;padding:1px 7px">${PS.esc(ep.published_at || '近期')}</span>
                  ${ep.muted ? '<span class="pill" style="font-size:10.5px;padding:1px 6px">已置灰</span>' : `<span class="sub" style="font-size:11.5px">${ep.platformCount || Object.keys(ep.platforms || {}).length} 平台</span>`}
                  <span class="grow"></span>
                  ${!ep.muted && ep.multVsAccount != null ? `<span class="pill ${ep.multVsAccount >= 2.5 ? 'good' : ''}" style="font-size:10.5px;padding:1px 6px">${ep.multVsAccount}×</span>` : ''}
                </div>
                <b class="clip2" style="font-size:13.5px;line-height:1.38">${PS.esc(ep.title)}</b>
                <div class="row" style="gap:8px;font-size:12px">
                  <span><b>${PS.kfmt(ep.views)}</b> 播放</span>
                  <span class="sub">互动率 ${ep.interRate}%</span>
                  <span class="grow"></span>
                  <span class="row" style="gap:3px">${Object.keys(ep.platforms || {}).slice(0, 5).map(pid => PS.plogo(pid, 14)).join('')}</span>
                </div>
              </button>`).join('')}
            </div>

            <div class="card stack" style="padding:20px 22px">
              <div class="row" style="flex-wrap:wrap;gap:8px;align-items:flex-start">
                <div class="grow min0">
                  <div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:wrap">
                    <span class="pill ${cur.muted ? '' : 'accent'}">${PS.esc(cur.published_at || '已发布')}</span>
                    ${cur.muted ? '<span class="pill">已置灰 · 沉底不计统计</span>' : ''}
                    <span class="pill">已归并 ${bdown.length} 平台</span>
                    ${cur.duration_sec ? `<span class="pill">时长 ${fmtDur(cur.duration_sec)}</span>` : ''}
                    ${!cur.muted && cur.ratio != null ? `<span class="pill ${cur.ratio >= 1 ? 'good' : 'warn'}">较上期 ${cur.ratio}×</span>` : ''}
                  </div>
                  <h2 class="m0" style="font-size:19px;line-height:1.35">${PS.esc(cur.title)}</h2>
                </div>
                <div class="row" style="gap:6px;flex-wrap:wrap">
                  <button type="button" class="btn s" id="toggleMuteEpBtn" title="${cur.muted ? '恢复此期参与复盘统计与正常排序' : '置灰此期并沉底，不计入中位数、爆款倍数与诊断'}">${cur.muted ? '恢复参与复盘' : '置灰沉底'}</button>
                  <button type="button" class="btn s" id="mergeEpBtn">合并其他期次到此期</button>
                  ${an.hasManualOverrides ? '<button type="button" class="btn s" id="resetMergeBtn">恢复自动归并</button>' : ''}
                  <button type="button" class="btn primary s" data-next-ep="${PS.esc(cur.title)}" data-next-views="${cur.views || 0}">${PS.icon('spark', 'sm')}爆款反推下期 10 选题</button>
                </div>
              </div>

              <div class="wb-story ${cur.multVsAccount >= 2.5 ? 'good' : (cur.multVsAccount <= 0.5 ? 'warn' : '')}">
                <div class="row" style="gap:6px;flex-wrap:wrap"><b style="font-size:12.5px">单期跨平台诊断</b><span class="pill" style="font-size:10.5px;padding:0 6px">规则推断 · 基于 ${cur.diagMeta?.sampleCount || ageAll.length} 期样本</span>${cur.diagMeta?.lowSample ? '<span class="pill wait" style="font-size:10.5px;padding:0 6px">样本偏少仅供参考</span>' : ''}</div>
                <div style="font-size:13px">${PS.esc(cur.verdict || '')}${cur.prevViews ? `（对比上期《${PS.esc(cur.prevTitle)}》${PS.fmt(cur.prevViews)} 播放）` : ''}</div>
              </div>

              <div class="kpi-row" style="grid-template-columns:repeat(4,minmax(0,1fr))">
                <div class="kpi-card"><div class="kpi-lab">全平台总播放</div><div class="kpi-val">${PS.fmt(cur.views)}</div></div>
                <div class="kpi-card"><div class="kpi-lab">全平台总互动</div><div class="kpi-val">${PS.fmt(cur.inter)}</div><div class="sub" style="font-size:11.5px">互动率 ${cur.interRate}%</div></div>
                <div class="kpi-card"><div class="kpi-lab">主力阵地</div><div class="kpi-val" style="font-size:20px">${PS.esc(cur.leadName || '–')}</div><div class="sub" style="font-size:11.5px">贡献 ${cur.leadSharePct || 0}% 播放</div></div>
                <div class="kpi-card"><div class="kpi-lab">收藏 / 点赞</div><div class="kpi-val">${cur.likes ? PS.pct(cur.favorites || 0, cur.likes, 0) : '–'}</div><div class="sub" style="font-size:11.5px">赞 ${PS.fmt(cur.likes || 0)} · 藏 ${PS.fmt(cur.favorites || 0)}</div></div>
              </div>

              <div class="stack tight">
                <b style="font-size:13.5px">各平台流量分布占比</b>
                <div class="stack tight" style="gap:8px">
                  ${bdown.map(p => {
                    const col = PS.PLATFORMS[p.platform]?.color || 'var(--accent)';
                    return `<div class="ep-bar-row">
                      <span class="row" style="gap:6px">${PS.plogo(p.platform, 16)}<b>${PS.esc(p.name)}</b></span>
                      <div class="ep-bar-track"><div class="ep-bar-fill" style="width:${Math.max(2, p.sharePct)}%;background:${col}"></div></div>
                      <span class="mono" style="text-align:right"><b>${PS.kfmt(p.views)}</b> <span class="sub">(${p.sharePct}%)</span></span>
                    </div>`;
                  }).join('')}
                </div>
              </div>

              ${dyEntry ? `
                <div class="stack tight" style="padding:12px 14px;border-radius:12px;background:var(--sunk)">
                  <b style="font-size:13px">抖音开头与留存漏斗（本条实测）</b>
                  <div class="kpi-row" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px">
                    <div><div class="kpi-lab">2 秒留存</div><div style="font-size:18px;font-weight:700">${dyEntry.stay2sPct ?? '–'}%</div></div>
                    <div><div class="kpi-lab">5 秒完播</div><div style="font-size:18px;font-weight:700;color:var(--accent)">${dyEntry.completion5sPct ?? '–'}%</div></div>
                    <div><div class="kpi-lab">全片完播</div><div style="font-size:18px;font-weight:700">${dyEntry.completionPct ?? '–'}%</div></div>
                    <div><div class="kpi-lab">均看时长</div><div style="font-size:18px;font-weight:700">${dyEntry.avgViewS != null ? dyEntry.avgViewS + 's' : '–'}</div></div>
                    <div><div class="kpi-lab">封面点击</div><div style="font-size:18px;font-weight:700">${dyEntry.coverCtrPct ?? '–'}%</div></div>
                    <div><div class="kpi-lab">单条涨粉</div><div style="font-size:18px;font-weight:700;color:var(--good)">+${PS.fmt(dyEntry.fansGained || 0)}</div></div>
                  </div>
                </div>
              ` : ''}

              <div class="tbl-wrap"><table class="tbl">
                <thead><tr><th>平台</th><th class="n">播放</th><th class="n">流量占比</th><th class="n">点赞</th><th class="n">收藏</th><th class="n">评论</th><th class="n">互动率</th><th class="n">操作</th></tr></thead>
                <tbody>${bdown.map(p => {
                  const wid = cur.platforms?.[p.platform]?.work_id || '';
                  const wkey = wid ? `${p.platform}:${wid}` : '';
                  return `<tr style="${p.muted ? 'opacity:.48;filter:grayscale(.65)' : ''}">
                  <td><span class="row" style="gap:6px">${PS.plogo(p.platform, 15)}<b>${PS.esc(p.name)}</b>${p.muted ? '<span class="pill" style="font-size:10px;padding:0 5px">已置灰</span>' : ''}</span></td>
                  <td class="n"><b>${PS.fmt(p.views)}</b></td>
                  <td class="n mono sub">${p.sharePct}%</td>
                  <td class="n mono">${PS.fmt(p.likes)}</td>
                  <td class="n mono">${PS.fmt(p.favorites)}</td>
                  <td class="n mono">${PS.fmt(p.comments)}</td>
                  <td class="n mono">${p.interRate}%</td>
                  <td class="n" style="white-space:nowrap">
                    ${p.url ? `<a class="btn s" href="${PS.esc(p.url)}" target="_blank" rel="noopener">查看 ↗</a>` : ''}
                    ${(bdown.length >= 2 && wkey) ? `<button type="button" class="btn s" data-split-wk="${PS.esc(wkey)}" title="若归并错误，可将此平台拆出为独立一期">拆开</button>` : ''}
                  </td>
                </tr>`;
                }).join('')}</tbody>
              </table></div>

              <div class="row" style="flex-wrap:wrap;gap:8px;padding-top:6px;border-top:1px solid var(--line-soft)">
                <b style="font-size:12.5px">同龄快照轨迹：</b>
                ${cur.snapshots?.length
                  ? cur.snapshots.map(s => `<span class="pill" style="font-size:11.5px">${PS.esc(s.day)} · 第 ${s.age} 天 · <b>${PS.kfmt(s.views)}</b></span>`).join('<span class="sub">→</span>')
                  : '<span class="sub" style="font-size:12px">持续每日采数后将自动记录第 1 / 3 / 7 天增长曲线</span>'}
              </div>
            </div>
          </div>
          `}
        `;
      }
    } else {
      const memo = wb?.aiMemo || null;
      body = (!wb || !an.hasLiveWorks) ? PS.previewCard({
        badge: '示例预览 · 接入真实数据后自动替换',
        title: '暂无真实经营周报数据',
        desc: '点击右上角「立即采流量」拉取真实作品与粉丝数据后，这里会自动生成可视化经营周报与 AI 深度操盘手解读。下方为效果预览图：',
        img: '/img/previews/review.png',
        secondaryHtml: '<a class="btn s" href="#settings">去配置 AI 与平台 ›</a>',
        primaryBtn: `<button class="btn primary s" onclick="document.getElementById('revCollectBtn')?.click()">${PS.icon('refresh', 'sm')}立即采流量</button>`,
      }) : `
        <section class="wb-hero">
          <div class="row" style="flex-wrap:wrap;gap:10px;align-items:center">
            <span class="pill accent">经营周报 · ${PS.esc(wb.generatedAt || '')}</span>
            <span class="pill">规则汇总 · 基于 ${an.activeWorksCount ?? an.totalWorks ?? 0} 条实测作品${an.mutedWorksCount ? `（已排除 ${an.mutedWorksCount} 条置灰）` : ''}</span>
            <span class="grow"></span>
            <button type="button" class="btn primary s" id="aiWeeklyBtn">${PS.icon('spark', 'sm')}✨ AI 深度解读本周</button>
            <button type="button" class="btn s" id="copyWeeklyBtn">复制飞书 / Markdown 周报</button>
          </div>
          <div id="aiWeeklyErr" hidden class="ps-err-banner danger"></div>
          <h2 class="m0" style="font-size:18px;line-height:1.45">${PS.esc(wb.headline || '')}</h2>
          ${memo ? `
            <div class="card stack tight" style="background:var(--surface);border-color:color-mix(in srgb,var(--accent) 30%,var(--line-soft));padding:14px 16px">
              <div class="row" style="gap:8px">
                <span class="pill good">AI 操盘手解读</span>
                <span class="sub" style="font-size:11.5px">${PS.esc(memo.generatedAt || '')} · ${PS.esc(memo.backend || '')}${memo.model ? '/' + PS.esc(memo.model) : ''}</span>
              </div>
              <div style="font-size:13.5px;font-weight:600;line-height:1.5">${PS.esc(memo.summary || '')}</div>
              <div class="wb-memo-grid">
                ${memo.working ? `<div class="wb-story good"><b style="font-size:12px">正在奏效</b><span style="font-size:12.5px">${PS.esc(memo.working)}</span></div>` : ''}
                ${memo.leak ? `<div class="wb-story warn"><b style="font-size:12px">最大漏水点</b><span style="font-size:12.5px">${PS.esc(memo.leak)}</span></div>` : ''}
                ${(memo.nextMoves && memo.nextMoves.length) ? `<div class="wb-story"><b style="font-size:12px">下周最优先动作</b><ul style="margin:2px 0 0;padding-left:16px;font-size:12.5px">${memo.nextMoves.map(m => `<li>${PS.esc(m)}</li>`).join('')}</ul></div>` : ''}
              </div>
            </div>
          ` : ''}
        </section>

        <div class="kpi-row">
          ${(wb.kpis || []).map(k => `<div class="kpi-card">
            <div class="kpi-lab">${PS.esc(k.lab)}</div>
            <div class="kpi-val" style="${k.tone === 'good' ? 'color:var(--good)' : k.tone === 'accent' ? 'color:var(--accent)' : ''}">${PS.esc(k.val)}</div>
            <div class="sub" style="font-size:11.5px;margin-top:4px">${PS.esc(k.sub || '')}</div>
          </div>`).join('')}
        </div>

        <div class="rev-2col">
          <div class="stack">
            <section class="card stack tight">
              <div class="card-h"><h3>本周发生了什么（经营复盘）</h3><span class="sub">把冷冰冰的数字翻译成发生的变化</span></div>
              <div class="stack tight" style="gap:10px">
                ${(wb.whatHappened || []).map(s => `<div class="wb-story ${s.tone || ''}">
                  <div class="row" style="gap:6px"><span class="pill ${s.tone || ''}" style="font-size:10.5px;padding:1px 7px">${PS.esc(s.tag)}</span><b style="font-size:13.5px">${PS.esc(s.title)}</b></div>
                  <div class="sub" style="font-size:12.5px;line-height:1.5;margin-top:2px">${PS.esc(s.detail)}</div>
                </div>`).join('') || '<div class="sub">暂无足够变化数据</div>'}
              </div>
            </section>

            <section class="card stack tight">
              <div class="card-h"><h3>下周行动清单</h3><span class="sub">点右侧直接跳对应工作台执行</span></div>
              <div class="stack tight" style="gap:9px">
                ${(wb.nextWeekActions || []).map(a => `<div class="wb-action">
                  <span class="pill ${a.priority === 'P0' ? 'accent' : ''}" style="font-size:11px;flex:none">${PS.esc(a.priority)}</span>
                  <div class="grow min0">
                    <b style="font-size:13.5px;display:block">${PS.esc(a.title)}</b>
                    <div class="sub" style="font-size:12px;margin-top:3px">${PS.esc(a.detail)}</div>
                  </div>
                  <a class="btn s" href="${PS.esc(a.hash || '#dashboard')}" style="flex:none">${PS.esc(a.cta || '去执行 ›')}</a>
                </div>`).join('')}
              </div>
            </section>
          </div>

          <div class="stack">
            <section class="card pad-0">
              <div class="card-h" style="padding:14px 16px 6px"><h3>各平台健康度体检</h3><span class="sub">粉丝 + 作品播放归因</span></div>
              <div class="tbl-wrap"><table class="tbl">
                <thead><tr><th>平台</th><th class="n">粉丝 (7日)</th><th class="n">作品</th><th class="n">累计播放</th><th class="n">互动率</th><th>阵地定位</th></tr></thead>
                <tbody>${(wb.platformHealth || []).map(p => `<tr>
                  <td><span class="row" style="gap:6px">${PS.plogo(p.platform, 15)}<b>${PS.esc(p.name)}</b></span></td>
                  <td class="n mono">${PS.fmt(p.fans)} <span class="sub" style="font-size:11px">(${PS.sgn(p.d7Fans)})</span></td>
                  <td class="n mono">${p.works}</td>
                  <td class="n mono"><b>${PS.kfmt(p.views)}</b> <span class="sub" style="font-size:11px">${p.viewSharePct}%</span></td>
                  <td class="n mono">${p.interRate}%</td>
                  <td><span class="pill ${p.role === '核心主阵地' ? 'accent' : ''}" style="font-size:10.5px;padding:1px 6px">${PS.esc(p.role)}</span></td>
                </tr>`).join('')}</tbody>
              </table></div>
            </section>

            <section class="card stack tight">
              <div class="card-h"><h3>红黑榜：Top 3 代表作 vs 需优化作品</h3></div>
              <div class="stack tight" style="gap:8px">
                <div class="sub" style="font-size:11.5px;font-weight:700;color:var(--good)">🏆 表现最好（值得做续集）</div>
                ${(wb.winners || []).map(w => `<div class="row" style="padding:8px 10px;border-radius:9px;background:var(--sunk);gap:8px">
                  <div class="grow min0">
                    <b class="clip1" style="font-size:13px;display:block">${PS.esc(w.title)}</b>
                    <div class="sub" style="font-size:11.5px">${PS.esc(w.published_at || '')} · ${PS.esc(w.reason || '')}</div>
                  </div>
                  <b class="mono" style="white-space:nowrap">${PS.kfmt(w.views)}</b>
                </div>`).join('') || '<div class="sub">暂无数据</div>'}

                ${(wb.watchouts && wb.watchouts.length) ? `
                  <div class="sub" style="font-size:11.5px;font-weight:700;color:var(--warn);margin-top:6px">⚠️ 值得复盘改进（低播放 / 高跳出）</div>
                  ${wb.watchouts.map(w => `<div class="row" style="padding:8px 10px;border-radius:9px;background:var(--sunk);gap:8px">
                    <div class="grow min0">
                      <b class="clip1" style="font-size:13px;display:block">${PS.esc(w.title)}</b>
                      <div class="sub" style="font-size:11.5px">${PS.esc(w.published_at || '')} · ${PS.esc(w.reason || '')}</div>
                    </div>
                    <span class="mono sub" style="white-space:nowrap">${PS.kfmt(w.views)}</span>
                  </div>`).join('')}
                ` : ''}
              </div>
            </section>
          </div>
        </div>

        <details class="card" style="padding:12px 16px">
          <summary style="cursor:pointer;font-size:12.5px;font-weight:600;color:var(--ink-2)">查看可粘贴到飞书 / 微信群的纯文本周报</summary>
          <pre class="codebox" id="weeklyPre" style="margin-top:10px">${PS.esc(an.weeklyReport || '')}</pre>
        </details>
      `;
    }

    const revLastAt = an.lastMetricsAt || PS.S.daemon.lastMetricsAt || '未采集';
    const main = PS.shell('review', [['复盘工作台', '#dashboard'], ['同龄复盘 · 抖音分析', '#review']], `
      <div class="ph">
        <div><h1>复盘与作品分析</h1><p>100% 来自专用 Chrome 实测采集（已入库 ${an.totalWorks || 0} 条作品 · 跨平台归并 ${an.totalEpisodes || 0} 期 · <span title="${PS.esc(revLastAt)}">数据更新时间：<b>${PS.esc(PS.fmtRelTime(revLastAt))}</b></span>${dy.hasRetention ? ' · 已同步抖音 2s 留存 / 5s 完播 / 封面点击 / 单条涨粉' : ''}）。</p></div>
        <div class="acts"><button class="btn primary" id="revCollectBtn">${PS.icon('refresh', 'sm')}立即采流量</button></div>
      </div>
      ${PS.syncAlertBanner()}
      <div class="utabs">
        <button class="utab ${revTab === 'douyin' ? 'on' : ''}" onclick="location.hash='#review/douyin'">抖音作品分析 (${dy.count || 0})</button>
        <button class="utab ${revTab === 'age' ? 'on' : ''}" onclick="location.hash='#review/age'">跨平台单期复盘 (${ageAll.length})</button>
        <button class="utab ${revTab === 'weekly' ? 'on' : ''}" onclick="location.hash='#review/weekly'">真实数据周报</button>
      </div>
      ${body}
    `);
    if (revTab === 'douyin' && dyHasAny) {
      const dyActiveScatter = (dy.scatter || []).filter(w => !w.muted);
      PS.drawDouyinRetention(main.querySelector('#dyRetentionChart'), dyActiveScatter, dy.median5sPct);
      PS.drawDouyinScatter(main.querySelector('#dyScatter'), dyActiveScatter, dy.medianViews);
      main.querySelectorAll('[data-dysort]').forEach(b => b.onclick = () => { dySort = b.dataset.dysort; PS.pages.review('douyin'); });
      main.querySelectorAll('[data-mute-wk]').forEach(b => b.onclick = async () => {
        const wk = b.dataset.muteWk;
        const toMuted = b.dataset.muteTo === '1';
        try {
          const res = await PS.api('POST', '/api/review/works/mute', { work_keys: [wk], muted: toMuted });
          if (res.analytics) PS.S.analytics = res.analytics;
          PS.save();
          PS.toast(toMuted ? '已置灰并沉底（不计入复盘均值）✓' : '已恢复参与复盘统计 ✓', 'good');
          PS.pages.review('douyin');
        } catch (err) { PS.toast(err.message || '操作失败', 'warn'); }
      });
    }
    if (revTab === 'age') {
      main.querySelectorAll('[data-af]').forEach(b => b.onclick = () => { ageFilter = b.dataset.af; ageSelIdx = 0; PS.pages.review('age'); });
      main.querySelectorAll('[data-as]').forEach(b => b.onclick = () => { ageSort = b.dataset.as; ageSelIdx = 0; PS.pages.review('age'); });
      main.querySelectorAll('[data-age-idx]').forEach(b => b.onclick = () => { ageSelIdx = +b.dataset.ageIdx; PS.pages.review('age'); });
      main.querySelector('#toggleMuteEpBtn')?.addEventListener('click', async () => {
        const cur = filteredAge[ageSelIdx] || filteredAge[0];
        if (!cur) return;
        const wks = (cur.workKeys && cur.workKeys.length)
          ? cur.workKeys
          : Object.entries(cur.platforms || {}).map(([pid, pw]) => `${pid}:${pw.work_id}`).filter(k => !k.endsWith(':'));
        if (!wks.length) return PS.toast('未找到可置灰的作品 ID', 'warn');
        const toMuted = !cur.muted;
        try {
          const res = await PS.api('POST', '/api/review/works/mute', { work_keys: wks, muted: toMuted });
          if (res.analytics) PS.S.analytics = res.analytics;
          PS.save();
          ageSelIdx = 0;
          PS.toast(toMuted ? '已将本期置灰并沉底（不计入复盘均值与诊断）✓' : '已恢复本期参与复盘统计 ✓', 'good');
          PS.pages.review('age');
        } catch (err) { PS.toast(err.message || '操作失败', 'warn'); }
      });
      main.querySelectorAll('[data-split-wk]').forEach(b => b.onclick = async () => {
        const wk = b.dataset.splitWk;
        try {
          const res = await PS.api('POST', '/api/review/episodes/split', { work_key: wk });
          if (res.analytics) PS.S.analytics = res.analytics;
          PS.save();
          PS.toast('已将该平台作品拆出为独立一期 ✓', 'good');
          PS.pages.review('age');
        } catch (err) {
          PS.toast(err.message || '拆开失败', 'warn');
        }
      });
      main.querySelector('#resetMergeBtn')?.addEventListener('click', async () => {
        try {
          const res = await PS.api('POST', '/api/review/episodes/reset-overrides', {});
          if (res.analytics) PS.S.analytics = res.analytics;
          PS.save();
          PS.toast('已恢复自动跨平台归并规则 ✓', 'good');
          PS.pages.review('age');
        } catch (err) { PS.toast(err.message || '重置失败', 'warn'); }
      });
      main.querySelector('#mergeEpBtn')?.addEventListener('click', () => {
        const cur = filteredAge[ageSelIdx] || filteredAge[0];
        if (!cur) return;
        const others = ageAll.filter(e => e.id !== cur.id);
        if (!others.length) return PS.toast('没有其他可合并的期次', 'warn');
        PS.modal({
          title: `合并其他期次到《${cur.nick}》`,
          wide: true,
          body: `<div class="stack tight">
            <p class="sub m0">勾选实际属于同一期、但因各平台标题不同未被自动归并的作品：</p>
            <div class="stack tight" style="max-height:360px;overflow:auto">
              ${others.map((ep, i) => `<label class="row" style="padding:8px 10px;border-radius:9px;background:var(--sunk);gap:10px;cursor:pointer">
                <input type="checkbox" data-merge-idx="${i}" style="accent-color:var(--accent)">
                <div class="min0 grow">
                  <b class="clip1" style="font-size:13px">${PS.esc(ep.title)}</b>
                  <div class="sub" style="font-size:11.5px">${PS.esc(ep.published_at || '')} · ${ep.platformCount} 平台 · ${PS.kfmt(ep.views)} 播放</div>
                </div>
              </label>`).join('')}
            </div>
          </div>`,
          foot: `<button class="btn" data-close>取消</button><button class="btn primary" id="confirmMergeBtn">确认合并为同一期</button>`,
          onOpen(mb, close) {
            mb.querySelector('#confirmMergeBtn').onclick = async () => {
              const picked = [...mb.querySelectorAll('[data-merge-idx]:checked')].map(el => others[+el.dataset.mergeIdx]).filter(Boolean);
              if (!picked.length) return PS.toast('请先勾选至少一个要合并的期次', 'warn');
              const keys = [...(cur.workKeys || [])];
              for (const ep of picked) keys.push(...(ep.workKeys || []));
              try {
                const res = await PS.api('POST', '/api/review/episodes/merge', { work_keys: keys });
                if (res.analytics) PS.S.analytics = res.analytics;
                PS.save();
                close();
                PS.toast(`已合并为同一期（覆盖 ${keys.length} 条跨平台作品）✓`, 'good');
                PS.pages.review('age');
              } catch (err) {
                PS.toast(err.message || '合并失败', 'warn');
              }
            };
          },
        });
      });
    }
    main.querySelector('#copyWeeklyBtn')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(an.weeklyReport || '');
      PS.toast('飞书 / Markdown 周报已复制到剪贴板 ✓', 'good');
    });
    main.querySelector('#aiWeeklyBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const errBox = main.querySelector('#aiWeeklyErr');
      if (errBox) { errBox.hidden = true; errBox.innerHTML = ''; }
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = 'AI 正在深度解读本周数据…';
      try {
        const res = await PS.api('POST', '/api/review/weekly-ai', {});
        if (res.memo && PS.S.analytics?.weeklyBrief) {
          PS.S.analytics.weeklyBrief.aiMemo = res.memo;
          PS.save();
        }
        PS.toast('AI 深度周报解读已生成 ✓', 'good');
        PS.pages.review('weekly');
      } catch (err) {
        const msg = err.message || 'AI 解读失败，请检查系统 AI 配置或 API Key';
        PS.toast(msg, 'warn');
        if (errBox) {
          errBox.hidden = false;
          errBox.innerHTML = `<div class="row" style="gap:8px;flex-wrap:wrap"><b>⚠ AI 深度解读失败</b><span class="sub">${PS.esc(msg)}</span><span class="grow"></span><a class="btn s" href="#settings">去系统页配置 AI / 测试连通性 ›</a></div>`;
        }
        btn.disabled = false; btn.innerHTML = old;
      }
    });

    const openNextTopicsFlow = async (btn, payload) => {
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = '加载评论区…';
      let comments = [];
      try {
        const q = new URLSearchParams({ title: payload.title || '', work_id: payload.work_id || '', limit: '40' });
        const cr = await PS.api('GET', `/api/review/work-comments?${q.toString()}`);
        comments = cr.comments || [];
      } catch (err) {
        comments = [];
      } finally {
        btn.disabled = false; btn.innerHTML = old;
      }

      const intentCls = it => it.intent === 'high_intent' ? 'hot' : (it.intent === 'question' ? 'accent' : '');
      PS.modal({
        title: `从评论区反推 10 个选题 · ${payload.title.slice(0, 24)}`,
        wide: true,
        body: `<div id="ntStepPick" class="stack tight">
          <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
            <span class="pill ${comments.length ? 'good' : ''}">${comments.length ? `已加载 ${comments.length} 条真实评论` : '暂无已同步评论'}</span>
            <span class="sub" style="font-size:12px">${comments.length ? '勾选你最想回应的评论区提问/观点，再点击下方按钮生成 10 个选题' : '可先去「运营 → 评论雷达」点「扫描抖音评论」，或直接在下方粘贴几条评论'}</span>
            <span class="grow"></span>
            ${comments.length ? '<button type="button" class="btn ghost s" id="ntSelAll">全选</button><button type="button" class="btn ghost s" id="ntSelNone">全不选</button>' : ''}
          </div>
          ${comments.length ? `<div class="stack tight" style="max-height:36vh;overflow-y:auto;padding:8px 10px;border-radius:10px;background:var(--sunk)">
            ${comments.map((c, idx) => `<label class="row" style="gap:8px;align-items:flex-start;padding:6px 4px;border-bottom:1px solid var(--line-soft);cursor:pointer">
              <input type="checkbox" data-nt-ck="${idx}" checked style="margin-top:3px;accent-color:var(--accent)">
              <div class="grow" style="font-size:12.5px;line-height:1.5">
                <div class="row" style="gap:6px;flex-wrap:wrap">
                  <b>@${PS.esc(c.authorName)}</b>
                  <span class="pill ${intentCls(c)}" style="font-size:10.5px;padding:0 6px">${PS.esc(c.intentTag || '评论')}</span>
                  ${c.diggCount ? `<span class="sub" style="font-size:11px">👍 ${c.diggCount}</span>` : ''}
                </div>
                <div style="color:var(--ink);margin-top:2px">${PS.esc(c.text)}</div>
              </div>
            </label>`).join('')}
          </div>` : ''}
          <div>
            <label class="sub" style="display:block;margin-bottom:4px;font-size:12px">补充/粘贴其他评论或痛点（可选，每行一条；小红书/B站/视频号评论也可贴这里）</label>
            <textarea id="ntExtraComments" rows="2" placeholder="例如：Windows 没显卡怎么跑？&#10;能不能出一期手把手配置教程？"></textarea>
          </div>
        </div>
        <div id="ntStepResult" class="stack tight" hidden></div>`,
        foot: `<button class="btn" data-close>关闭</button><button class="btn" id="ntBackBtn" hidden>← 返回重选评论</button><button class="btn primary" id="ntGenBtn">${PS.icon('spark', 'sm')}基于选中评论反推 10 个选题</button><button class="btn primary" id="addAllNextBtn" hidden>全部加入选题池</button>`,
        onOpen(mb, close) {
          const stepPick = mb.querySelector('#ntStepPick');
          const stepRes = mb.querySelector('#ntStepResult');
          const genBtn = mb.querySelector('#ntGenBtn');
          const backBtn = mb.querySelector('#ntBackBtn');
          const addAllBtn = mb.querySelector('#addAllNextBtn');
          let lastList = [];

          mb.querySelector('#ntSelAll')?.addEventListener('click', () => {
            mb.querySelectorAll('[data-nt-ck]').forEach(el => { el.checked = true; });
          });
          mb.querySelector('#ntSelNone')?.addEventListener('click', () => {
            mb.querySelectorAll('[data-nt-ck]').forEach(el => { el.checked = false; });
          });

          backBtn.onclick = () => {
            stepRes.hidden = true;
            stepPick.hidden = false;
            backBtn.hidden = true;
            addAllBtn.hidden = true;
            genBtn.hidden = false;
          };

          const addOne = async item => {
            const bodyTxt = [
              item.comment_ref ? `## 评论区痛点来源\n${item.comment_ref}` : '',
              item.hook ? `## 开场钩子\n${item.hook}` : '',
              item.angle ? `## 切入角度\n${item.angle}` : '',
              `反推自爆款：${payload.title}`,
            ].filter(Boolean).join('\n\n');
            const created = await PS.api('POST', '/api/topics', { title: item.title, source_ref: '复盘评论反推', body: bodyTxt });
            PS.S.topics.unshift(created);
            PS.save();
          };

          genBtn.onclick = async () => {
            const selected = [];
            mb.querySelectorAll('[data-nt-ck]:checked').forEach(el => {
              const c = comments[+el.dataset.ntCk];
              if (c) selected.push(`[${c.intentTag || '评论'} · 赞${c.diggCount || 0}] @${c.authorName}: ${c.text}`);
            });
            const extra = (mb.querySelector('#ntExtraComments')?.value || '').trim();
            const oldTxt = genBtn.innerHTML;
            genBtn.disabled = true; genBtn.textContent = 'AI 正在结合评论反推 10 个选题…';
            try {
              const res = await PS.api('POST', '/api/review/next-topics', {
                ...payload,
                count: 10,
                selected_comments: selected,
                extra_comments: extra,
              });
              lastList = res.topics || [];
              const cCount = Number(res.commentCount || 0);
              stepRes.innerHTML = `<div class="stack tight" style="max-height:60vh;overflow-y:auto;padding-right:4px">
                <div class="row" style="gap:8px;padding:8px 12px;border-radius:8px;background:${cCount ? 'rgba(46,204,113,.1)' : 'var(--sunk)'};font-size:12.5px">
                  <span class="pill ${cCount ? 'good' : ''}">${cCount ? `已结合 ${cCount} 条选中评论` : '基于标题反推'}</span>
                  <span class="sub">共产出 ${lastList.length} 个选题 · 点右侧直接加入选题池</span>
                </div>
                ${lastList.map((it, i) => `<div class="card stack tight" style="background:var(--sunk);border:0;padding:12px 14px">
                  <div class="row" style="gap:8px">
                    <span class="pill accent">选题 #${i + 1}</span>
                    <b style="font-size:14px">${PS.esc(it.title)}</b>
                    <span class="grow"></span>
                    <button type="button" class="btn primary s" data-add-next="${i}">+ 加入选题池</button>
                  </div>
                  ${it.comment_ref ? `<div style="font-size:12px;color:var(--accent)"><b>💬 评论区来源：</b>${PS.esc(it.comment_ref)}</div>` : ''}
                  ${it.angle ? `<div class="sub" style="font-size:12.5px"><b>切入角度：</b>${PS.esc(it.angle)}</div>` : ''}
                  ${it.hook ? `<blockquote style="margin:4px 0 0;padding:7px 10px;border-left:3px solid var(--accent);background:var(--surface);border-radius:6px;font-size:13px">“${PS.esc(it.hook)}”</blockquote>` : ''}
                </div>`).join('')}
              </div>`;
              stepRes.querySelectorAll('[data-add-next]').forEach(b => b.onclick = async () => {
                const item = lastList[+b.dataset.addNext];
                if (!item) return;
                b.disabled = true; b.textContent = '已加入 ✓';
                await addOne(item);
                PS.toast(`已加入选题池：${item.title.slice(0, 18)} ✓`, 'good');
              });
              stepPick.hidden = true;
              stepRes.hidden = false;
              genBtn.hidden = true;
              backBtn.hidden = false;
              addAllBtn.hidden = false;
              addAllBtn.textContent = `全部加入选题池（${lastList.length} 条）`;
            } catch (err) {
              PS.toast(err.message || '反推失败', 'warn');
            } finally {
              genBtn.disabled = false; genBtn.innerHTML = oldTxt;
            }
          };

          addAllBtn.onclick = async () => {
            for (const item of lastList) await addOne(item);
            close();
            PS.toast(`已将 ${lastList.length} 个选题全部加入「选题池」 ✓`, 'good');
            location.hash = '#pool';
          };
        },
      });
    };
    main.querySelectorAll('[data-next-idx]').forEach(b => b.onclick = () => {
      const w = sortedDy[+b.dataset.nextIdx];
      if (!w) return;
      openNextTopicsFlow(b, { title: w.title, work_id: w.work_id || '', views: w.views || 0, multiple: w.mult || 0, platform: 'douyin' });
    });
    main.querySelectorAll('[data-next-ep]').forEach(b => b.onclick = () => {
      openNextTopicsFlow(b, { title: b.dataset.nextEp, views: +(b.dataset.nextViews || 0), multiple: 0, platform: 'all' });
    });
    main.querySelector('#revCollectBtn')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const old = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = '专用 Chrome 采集作品中…';
      try {
        const res = await PS.api('POST', '/api/collect/metrics', {});
        if (res.analytics) PS.S.analytics = res.analytics;
        if (res.platformStatus) PS.S.platformStatus = { ...PS.S.platformStatus, ...res.platformStatus };
        if (res.syncState) PS.S.syncState = res.syncState;
        if (res.daemonLogs) PS.S.daemonLogs = res.daemonLogs;
        if (res.last_metrics_at) PS.S.daemon.lastMetricsAt = res.last_metrics_at;
        PS.save();
        const errs = res.errors || [];
        if (errs.length) {
          const names = [...new Set(errs.map(x => x.name))].join('、');
          PS.toast(`已采 ${res.collected || 0} 条作品，但 ${names} 采集失败或未登录（详见顶部提醒）`, 'warn');
        } else {
          PS.toast(`已实测采集 ${res.collected || 0} 条作品流量与留存并写入 SQLite ✓`, res.collected ? 'good' : 'warn');
        }
        PS.pages.review(revTab);
      } catch (err) {
        PS.toast(err.message || '采集失败', 'warn');
        btn.disabled = false;
        btn.innerHTML = old;
      }
    });
  };

  // ==================== 复盘 · 转化归因（#conversion · 零假数据，直连用户配置的个人网站） ====================
  PS.pages.conversion = function () {
    const s = PS.S.settings || {};
    const channels = PS.S.siteChannels || [];
    const realEps = PS.S.analytics?.episodes || [];
    const recent3Views = realEps.slice(0, 3).reduce((acc, e) => acc + (e.views || 0), 0);
    const hasSite = !!(s.siteUrl && s.siteUrl.trim());
    const totReg = channels.reduce((acc, x) => acc + (x.reg || 0), 0);
    const totVip = channels.reduce((acc, x) => acc + (x.vip || 0), 0);
    const totRev = channels.reduce((acc, x) => acc + (x.revenue || 0), 0);

    const main = PS.shell('conversion', [['复盘工作台', '#dashboard'], ['转化归因', '#conversion']], `
      <div class="ph">
        <div>
          <h1>转化归因${s.siteName ? ` · ${PS.esc(s.siteName)}` : ''}</h1>
          <p>严格零假数据：接入你自己的站点只读接口与 UTM 参数后，实时关联作品播放、站点注册与付费收入。</p>
        </div>
        <div class="acts">
          ${hasSite ? `<button class="btn primary" id="convSyncBtn">${PS.icon('refresh', 'sm')}实时拉取站点转化</button>` : ''}
          <a class="btn ${hasSite ? '' : 'primary'}" href="#site">配置个人网站 ›</a>
        </div>
      </div>
      <div id="convErrBox" hidden class="ps-err-banner danger"></div>
      ${(!hasSite || !channels.length) ? PS.previewCard({
        badge: '示例预览 · 当前严格零假数据',
        title: hasSite ? `已配置站点 ${s.siteName || s.siteUrl}，尚未拉取到转化渠道数据` : '尚未接入你的个人网站 / 知识站',
        desc: hasSite
          ? `点击右上角「实时拉取站点转化」从 ${s.siteUrl}${s.siteDashApi || '/api/admin/dashboard'} 读取真实 UTM 渠道注册与收入数据（绝不用写死数字充数）。`
          : '在「个人网站」页填写你的站点 URL 与只读转化接口后，这里会自动展示「近 3 期真实播放 → 注册 → 付费 → 归因收入」完整漏斗。',
        img: '/img/previews/hub.png',
        secondaryHtml: '<a class="btn s" href="#site">前往配置个人网站 ›</a>',
        primaryBtn: hasSite ? `<button class="btn primary s" id="convSyncBtn2">${PS.icon('refresh', 'sm')}立即拉取真实数据</button>` : '',
      }) : `
        <div class="funnel-steps">
          <div class="fstep"><div class="kpi-lab">近 3 期实测播放</div><div class="kpi-val">${PS.fmt(recent3Views)}</div><div class="fstep-bar"><i style="width:100%"></i></div></div>
          <div class="fstep"><div class="kpi-lab">站点注册</div><div class="kpi-val">${PS.fmt(totReg)}</div><div class="fstep-bar"><i style="width:${recent3Views ? Math.min(100, Math.max(8, Math.round((totReg / Math.max(1, recent3Views)) * 10000))) : 50}%"></i></div></div>
          <div class="fstep"><div class="kpi-lab">付费会员</div><div class="kpi-val">${PS.fmt(totVip)}</div><div class="fstep-bar"><i style="width:${totReg ? Math.min(100, Math.max(8, Math.round((totVip / totReg) * 100))) : 30}%"></i></div></div>
          <div class="fstep"><div class="kpi-lab">归因收入</div><div class="kpi-val" style="color:var(--good)">¥${PS.fmt(totRev)}</div><div class="fstep-bar"><i style="width:24%"></i></div></div>
        </div>
        <section class="card pad-0">
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>来源平台</th><th class="n">注册</th><th class="n">会员</th><th class="n">转化率</th><th class="n">归因收入</th></tr></thead>
            <tbody>${channels.map(c => `<tr>
              <td><span class="plat-tag">${PS.plogo(c.source, 18)}${PS.esc(c.label || c.source)}</span></td>
              <td class="n">${PS.fmt(c.reg)}</td><td class="n">${PS.fmt(c.vip)}</td>
              <td class="n"><b>${PS.pct(c.vip, c.reg, 1)}</b></td>
              <td class="n" style="color:var(--good)"><b>¥${PS.fmt(c.revenue)}</b></td>
            </tr>`).join('')}</tbody>
          </table></div>
        </section>
      `}
    `, 'mid');

    const doSync = async btn => {
      const errBox = main.querySelector('#convErrBox');
      if (errBox) { errBox.hidden = true; errBox.innerHTML = ''; }
      const old = btn.innerHTML;
      btn.disabled = true; btn.textContent = '拉取站点转化中…';
      try {
        const res = await PS.api('POST', '/api/site/test', { siteUrl: s.siteUrl, siteDashApi: s.siteDashApi });
        if (!res.ok) throw new Error(res.error || '站点返回异常状态码');
        PS.S.siteChannels = res.channels || [];
        PS.save();
        PS.toast(PS.S.siteChannels.length ? `已同步 ${PS.S.siteChannels.length} 个渠道真实转化数据 ✓` : '站点已连通，但接口暂未返回 channels 数组', PS.S.siteChannels.length ? 'good' : 'warn');
        PS.pages.conversion();
      } catch (err) {
        const msg = err.message || '拉取站点转化数据失败';
        PS.toast(msg, 'warn');
        if (errBox) {
          errBox.hidden = false;
          errBox.innerHTML = `<div class="row" style="gap:8px;flex-wrap:wrap"><b>⚠ 站点转化接口异常</b><span class="sub">${PS.esc(msg)}</span><span class="grow"></span><a class="btn s" href="#site">检查站点配置 ›</a></div>`;
        }
        btn.disabled = false; btn.innerHTML = old;
      }
    };
    main.querySelector('#convSyncBtn')?.addEventListener('click', e => doSync(e.currentTarget));
    main.querySelector('#convSyncBtn2')?.addEventListener('click', e => doSync(e.currentTarget));
  };
})();

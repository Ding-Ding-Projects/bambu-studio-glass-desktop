// MakerWorld staff picks and MakerLab share one regional feed on Home and Discover.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const { Kit, bsg: api, bsgUi: ui } = window;
  const { el, icon } = Kit;
  const root = document.getElementById('ws-discover');
  const home = document.getElementById('home-discover');
  const kinds = ['staff', 'labs'];
  const mode = () => ui.wording?.mode() || 'en';
  const t = (en, zh) => mode() === 'both' && en !== zh ? en + ' / ' + zh : mode() === 'yue' ? zh : en;
  const label = kind => kind === 'staff' ? t('Online Models', '網上模型') : 'MakerLab';
  const button = (name, title, run, className = 'is-tonal') =>
    el('button', { type: 'button', class: 'g-btn ' + className, onclick: run }, icon(name, 18), el('span', { text: title }));
  let hostedRegion = 'global', hostedEnabled = false;
  try {
    hostedEnabled = localStorage.getItem('discover-enabled') === 'true';
    hostedRegion = localStorage.getItem('discover-region') === 'cn' ? 'cn' : 'global';
  } catch {}
  let selected = 'all', result, request = 0, activeKey = '', loading = false;
  const toolbar = el('header', { class: 'g-card dc-toolbar' });
  const search = Kit.search({ label: 'Discover', onChange: renderResults });
  const filters = el('div', { class: 'dc-filters', role: 'group' });
  const content = el('div', { class: 'dc-content' });
  const state = el('p', { role: 'status', class: 'dc-status' });
  const actions = el('div', { class: 'dc-actions' });
  const refresh = button('refresh', '', () => load(true));
  root.append(toolbar, el('div', { class: 'dc-tools' }, filters, refresh), state, content, actions);

  function policy() {
    const cloud = ui.cloud?.state();
    const account = cloud?.account;
    const region = api.hosted ? hostedRegion : cloud?.region === 'CN' ? 'cn' : 'global';
    const reason = api.hosted ? '' : !cloud ? 'pending' : cloud.available === false ? 'unavailable'
      : cloud.localOnly ? 'localOnly' : cloud.termsDeclined ? 'declined' : !cloud.termsAccepted ? 'unanswered' : '';
    const enabled = api.hosted ? hostedEnabled : !reason;
    return { region, enabled, reason, staff: !account?.restricted && !account?.modelsDisabled && !cloud?.modelsDisabled,
      labs: !account?.restricted && !account?.makerlabDisabled && !cloud?.makerlabDisabled };
  }
  function updateHosted(enabled, region) {
    hostedEnabled = enabled;
    hostedRegion = region;
    try {
      localStorage.setItem('discover-enabled', String(enabled));
      localStorage.setItem('discover-region', region);
    } catch {}
    renderControls();
    load();
  }
  const maxMiB = api.hosted ? 64 : 128;
  function importError(reason) {
    const messages = {
      type: t('Choose an STL, OBJ or 3MF file.', '請揀 STL、OBJ 或 3MF 檔案。'),
      size: t(`Choose a file no larger than ${maxMiB} MiB.`, `請揀 ${maxMiB} MiB 或以下嘅檔案。`),
      empty: t('The selected file is empty.', '揀咗嘅檔案係空白嘅。'),
      source: t('Only direct downloads from supported MakerWorld addresses can be imported.', '只可直接匯入由支援嘅 MakerWorld 網址下載嘅檔案。'),
      busy: t('Wait for the current download to finish.', '請等而家嘅下載完成。'),
      full: t('The hosted file library is full. Free space before uploading.', '主機檔案庫已滿，請騰出空間再上載。'),
      upload: t('Upload did not finish. Check your connection and try again.', '上載未完成，請檢查網絡再試。'),
      download: t('The download was interrupted. Try downloading again.', '下載中斷，請重新下載。'),
      switched: t('The active project changed. No plates were replaced.', '目前嘅專案有變，冇取代任何打印板。'),
      read: t('The file could not be opened. Check the file and try again.', '開唔到檔案，請檢查檔案再試。')
    };
    ui.toast(messages[reason] || messages.read, { error: true });
  }
  async function prepare({ path, project, error }) {
    if (error || !path) return importError(error);
    try {
      if (!project) return await ui.openFile('model', path);
      const previous = new Set(ui.sessions.dock.api.panels.map(panel => panel.id));
      if (!await ui.openProject(path)) return importError('read');
      const owner = ui.sessions.owner();
      if (window.BsgTabState.key(ui.project()?.path) !== window.BsgTabState.key(path)) return importError('switched');
      // A repeat selection is navigation. Never replace a previously opened plate.
      if (previous.has(owner.id) || owner.revision !== 0) {
        ui.toast(t('This project is already open. Its plates were kept.', '呢個專案已經開啟，原有嘅打印板會保留。'));
        return;
      }
      const imported = await ui.openProjectInPrepare(path, { name: ui.project().title, expectedOwner: owner });
      if (!imported && (ui.sessions.current() !== owner.id || !ui.sessions.valid(owner) ||
        window.BsgTabState.key(ui.project()?.path) !== window.BsgTabState.key(path))) importError('switched');
    } catch { importError('read'); }
  }
  api.onDiscoverImport?.(prepare);
  async function pick(project) {
    try {
      // Review the original name before transferring a browser file to the host.
      let file, path;
      if (api.hosted) {
        file = await new Promise(resolve => {
          const input = el('input', { type: 'file', accept: project ? '.3mf' : '.stl,.obj' });
          input.onchange = () => resolve(input.files[0]);
          input.oncancel = () => resolve(null);
          input.click();
        });
        if (!file) return;
        if (!(project ? /\.3mf$/i : /\.(stl|obj)$/i).test(file.name)) return importError('type');
        if (!file.size) return importError('empty');
        if (file.size > maxMiB * 1024 * 1024) return importError('size');
      } else {
        path = project ? await api.project.pick() : await api.pickModel();
        if (!path) return;
      }
      const name = file ? file.name + ' · ' + file.size.toLocaleString() + ' bytes' : String(path).split(/[\\/]/).pop();
      if (!await Kit.confirm({ title: file ? t('Upload to this host and import into Prepare?', '上載到呢部主機並匯入準備工作區？') : t('Import into Prepare?', '匯入準備工作區？'),
        body: [el('strong', { dataset: { noWords: '' }, text: name }), t('Review the model before slicing. Nothing will print automatically.', '切片前請檢查模型，唔會自動打印。')],
        confirmLabel: t('Import', '匯入'), cancelLabel: t('Cancel', '取消') })) return;
      if (file) {
        const uploaded = await api.dropped(file);
        if (!uploaded?.path) return importError(uploaded?.error === 'The hosted file library is full.' ? 'full' : 'upload');
        path = uploaded.path;
      }
      await prepare({ path, project });
    } catch { importError(api.hosted ? 'upload' : 'read'); }
  }
  async function open(url, kind, item) {
    try {
      const check = () => {
        const current = policy();
        const origin = current.region === 'cn' ? 'https://makerworld.com.cn' : 'https://makerworld.com';
        if (!current.enabled || !current[kind] || new URL(url).origin !== origin) throw Error();
      };
      check();
      if (api.hosted && item) {
        // Official pages require their own origin. Show only the checked catalogue data here.
        const title = item.titleZh ? t(item.title, item.titleZh) : item.title;
        const description = item.descriptionZh ? t(item.description, item.descriptionZh) : item.description;
        const go = await Kit.dialog({
          title: label(kind),
          body: (_done, box) => {
            box.classList.add('dc-dialog');
            return el('div', { class: 'dc-preview' },
              item.image ? el('img', { alt: '', src: item.image }) : null,
              el('h3', { text: title, dataset: { noWords: '' } }),
              item.author ? el('p', { text: item.author, dataset: { noWords: '' } }) : null,
              description ? el('p', { text: description, dataset: { noWords: '' } }) : null,
              item.likes != null ? el('p', { text: t('Likes', '讚好') + ' · ' + item.likes.toLocaleString() }) : null,
              item.downloads != null ? el('p', { text: t('Downloads', '下載') + ' · ' + item.downloads.toLocaleString() }) : null,
              el('strong', { text: new URL(url).hostname, dataset: { noWords: '' } }),
              el('p', { text: t('Use the official page to download a model. Return here to review the file before uploading it.',
                '請去官方網頁下載模型，然後返嚟檢查檔案，再決定係咪上載。') }));
          },
          actions: [
            { label: t('Back', '返回'), value: false },
            { label: t('Open official tab', '另開官方分頁'), icon: 'globe', kind: 'filled', cta: true, value: true }
          ]
        });
        if (!go) return;
        check();
      }
      if (await api.discoverOpen(url) === false) throw Error();
    } catch { ui.toast(t('Could not open MakerWorld. Check the connection or browser permissions.', '開唔到 MakerWorld。請檢查網絡或瀏覽器權限。'), { error: true }); }
  }
  function renderControls() {
    const title = t('Discover', '探索');
    root.setAttribute('aria-label', title);
    search.input.placeholder = t('Search models, tools or creators', '搜尋模型、工具或創作者');
    search.input.setAttribute('aria-label', search.input.placeholder);
    toolbar.replaceChildren(el('h1', { text: title }), search.el);
    if (api.hosted) {
      toolbar.append(button('globe', hostedEnabled ? t('Go offline', '轉用離線模式') : t('Load online content', '載入網上內容'),
        () => updateHosted(!hostedEnabled, hostedRegion)),
      button('refresh', hostedRegion === 'cn' ? t('Region: China', '地區：中國') : t('Region: Global', '地區：全球'),
        () => updateHosted(hostedEnabled, hostedRegion === 'cn' ? 'global' : 'cn')));
    }
    filters.setAttribute('aria-label', title);
    filters.replaceChildren(...['all', ...kinds].map(kind => {
      const control = button(kind === 'all' ? 'globe' : kind === 'labs' ? 'box' : 'cube',
        kind === 'all' ? t('All', '全部') : label(kind), () => select(kind), '');
      control.dataset.kind = kind;
      return control;
    }));
    actions.replaceChildren(el('p', { text: api.hosted
      ? t('Select a card for details. Open the official tab to download a file, then review it here before uploading (64 MiB maximum). Bambu sign-in requires Glass desktop.', '揀張卡查看詳情。另開官方分頁下載，返嚟檢查先上載（上限 64 MiB）。登入 Bambu 帳戶請用桌面版。')
      : t('Review a download before importing it into Prepare. Nothing prints automatically.', '匯入準備工作區之前先檢查下載檔案，唔會自動打印。') }),
    button('folder', t('Import STL or OBJ', '匯入 STL 或 OBJ'), () => pick(false)),
    button('box', t('Import 3MF', '匯入 3MF'), () => pick(true)));
    select(selected);
  }
  function select(kind) {
    selected = kind;
    for (const control of filters.children) control.setAttribute('aria-pressed', String(control.dataset.kind === kind));
    renderResults();
  }
  function card(item, kind) {
    const lab = kind === 'labs';
    const title = item.titleZh ? t(item.title, item.titleZh) : item.title;
    const description = item.descriptionZh ? t(item.description, item.descriptionZh) : item.description;
    const thumb = el('span', { class: 'dc-cover' }, icon(lab ? 'box' : 'cube', 32));
    if (item.image) thumb.append(el('img', { alt: '', loading: 'lazy', src: item.image }));
    const initial = !lab && item.author ? Array.from(item.author.trim())[0] : '';
    const footer = el('span', { class: 'dc-meta' },
      item.avatar ? el('img', { alt: '', loading: 'lazy', src: item.avatar })
        : initial ? el('b', { class: 'dc-initial', 'aria-hidden': 'true', text: initial }) : null,
      el('span', { class: 'dc-author', text: item.author }));
    if (!lab) {
      const fmt = new Intl.NumberFormat(mode() === 'yue' ? 'zh-HK' : 'en', { notation: 'compact' });
      for (const [value, name, symbol] of [[item.likes, t('Likes', '讚好'), '♡'], [item.downloads, t('Downloads', '下載'), '↓']]) {
        if (value != null) footer.append(el('span', { class: 'dc-stat', title: name + ' ' + value },
          el('span', { class: 'g-sr', text: name }), el('span', { 'aria-hidden': 'true', text: symbol }), fmt.format(value)));
      }
    }
    return el('button', { type: 'button', class: 'dc-card', dataset: { g: 'tile', noWords: '' }, onclick: () => open(item.url, kind, item) },
      thumb, el('strong', { text: title }), description ? el('span', { class: 'dc-description', text: description }) : null, footer);
  }
  function section(kind, list, compact) {
    const more = button('arrow', compact ? t('More', '更多') : t('Open MakerWorld', '開啟 MakerWorld'), () => {
      if (compact) { search.clear(); ui.showWorkspace('discover', kind); search.focus(); }
      else open('https://' + (policy().region === 'cn' ? 'makerworld.com.cn/zh/' : 'makerworld.com/en/') + (kind === 'staff' ? 'models' : 'makerlab'), kind);
    }, '');
    more.setAttribute('aria-label', label(kind) + ' · ' + more.textContent);
    return el('section', { class: 'g-card dc-section dc-' + kind },
      el('div', { class: 'dc-heading' }, icon(kind === 'staff' ? 'cube' : 'box', 22), el('h2', { text: label(kind) }), more),
      el('div', { class: 'dc-grid' }, (compact ? list.slice(0, 5) : list).map(item => card(item, kind))));
  }
  function desktopAccess() {
    const { reason, staff, labs } = policy();
    const limited = !staff && !labs;
    const selectedAllowed = selected === 'all' ? staff && labs : selected === 'staff' ? staff : labs;
    if (!reason && selectedAllowed) return false;
    const restricted = limited || (!reason && (!staff || !labs));
    const title = restricted
      ? limited ? t('Online content is restricted', '網上內容受限制')
        : t((staff ? 'MakerLab' : 'Online Models') + ' is unavailable', (staff ? 'MakerLab' : '網上模型') + ' 暫時無法使用')
      : reason === 'pending' ? t('Checking network settings', '檢查緊網絡設定')
      : reason === 'unavailable' ? t('Bambu Lab services are unavailable', '暫時用唔到 Bambu Lab 服務')
      : reason === 'unanswered' ? t('Choose whether to browse online', '選擇係咪瀏覽網上內容')
      : t('Local network only', '只用本機網絡');
    const review = !restricted && (reason === 'declined' || reason === 'unanswered') && typeof ui.cloud?.reviewTerms === 'function';
    const detail = restricted
      ? t('Your account or profile limits access to this content. You can still import local files.', '你嘅帳戶或設定限制咗呢啲內容，仍然可以匯入本機檔案。')
      : review
        ? t('You can import local files without going online. To browse MakerWorld, review the Bambu Lab service terms. Opening them changes nothing. If you agree, Glass may download the network plug-in.',
          '唔上網都可以匯入本機檔案。想瀏覽 MakerWorld，可以先睇 Bambu Lab 服務條款。打開條款唔會改設定。同意之後，Glass 可能會下載網絡插件。')
        : reason === 'localOnly' ? t('This profile limits access to the local network. You can still import files below.', '呢個設定只容許使用本機網絡。你仍然可以喺下面匯入檔案。')
        : t('You can still import local files below.', '你仍然可以喺下面匯入本機檔案。');
    const card = el('section', { class: 'g-card dc-access', 'aria-labelledby': 'dc-access-title' },
      icon('shield', 24), el('div', {}, el('h2', { id: 'dc-access-title', text: title }), el('p', { text: detail })));
    if (review) {
      const action = button('file', t('Review network terms', '查看網絡服務條款'), () => ui.cloud.reviewTerms());
      action.setAttribute('aria-haspopup', 'dialog');
      action.setAttribute('aria-controls', 'terms');
      card.append(action);
    }
    content.append(card);
    return !!reason || limited || selected !== 'all';
  }
  function renderResults() {
    content.replaceChildren();
    if (!api.hosted && desktopAccess()) return;
    if (!result) return;
    const matcher = search.matcher();
    for (const kind of kinds) {
      if (selected !== 'all' && selected !== kind) continue;
      const list = result[kind].filter(item => matcher.test([item.title, item.titleZh, item.author, item.description, item.descriptionZh].join(' ')));
      if (list.length) content.append(section(kind, list, false));
    }
    if (!loading && !content.childElementCount && result.state === 'fresh') content.append(el('p', {
      text: search.input.value ? t('No matches. Try another search.', '搵唔到結果，請試其他字眼。') : t('No items available. Refresh to try again.', '暫時冇內容，請重新整理。') }));
  }
  function render() {
    const { enabled, staff, labs } = policy();
    const messages = {
      loading: t('Loading MakerWorld…', '載入 MakerWorld 中…'),
      local: t('Online Models and MakerLab are off. Local files still work.', '網上模型同 MakerLab 已關閉。仍然可以開啟本機檔案。'),
      restricted: t('Online content is unavailable for this account.', '呢個帳戶無法使用網上內容。'),
      offline: t('MakerWorld is unavailable. Check your connection and retry.', '連接唔到 MakerWorld。請檢查網絡再試。'),
      partial: t('Part of the catalogue is unavailable. Retry to update it.', '部分內容暫時無法載入，請再試。'),
      stale: t('Offline. Showing saved results.', '現正離線，顯示上次儲存嘅結果。'),
      fresh: t('Updated', '更新時間')
    };
    const status = loading ? 'loading' : !enabled ? 'local' : result?.state || 'offline';
    state.textContent = messages[status] + (result?.updatedAt ? ' · ' + window.BsgTime.stamp(result.updatedAt) : '');
    refresh.hidden = !enabled || (!api.hosted && !staff && !labs);
    refresh.disabled = loading;
    refresh.lastChild.textContent = ['offline', 'partial', 'stale'].includes(status) ? t('Retry', '再試') : t('Refresh', '重新整理');
    home.replaceChildren();
    if (status !== 'fresh') home.append(el('div', { class: 'g-card dc-heading' }, icon('globe', 22),
      el('span', { text: state.textContent }), button('arrow', t('Discover', '探索'), () => ui.showWorkspace('discover'))));
    for (const kind of kinds) if (result?.[kind]?.length) home.append(section(kind, result[kind], true));
    content.setAttribute('aria-busy', String(loading));
    renderResults();
  }
  async function load(refresh = false) {
    const opts = policy();
    const key = JSON.stringify(opts);
    if (!refresh && key === activeKey && (loading || (result?.updatedAt && Date.now() - result.updatedAt < 6 * 3600000))) return;
    if (key !== activeKey) result = null;
    activeKey = key;
    const id = ++request;
    loading = opts.enabled && (opts.staff || opts.labs);
    if (!loading) { result = { state: 'restricted', staff: [], labs: [] }; render(); return; }
    render();
    try {
      const data = await api.discoverList({ region: opts.region, refresh });
      if (id !== request) return;
      result = Array.isArray(data?.staff) && Array.isArray(data?.labs)
        ? { ...data, staff: opts.staff ? data.staff : [], labs: opts.labs ? data.labs : [] } : null;
    } catch { if (id === request) result = null; }
    if (id === request) { loading = false; render(); }
  }
  ui.onShow('discover', kind => { if (kinds.includes(kind)) select(kind); load(); });
  ui.onShow('home', () => load());
  ui.cloud?.onChange(() => { if (activeKey && activeKey !== JSON.stringify(policy())) load(); });
  ui.addCommand({ label: () => t('Discover', '探索'), run: () => ui.showWorkspace('discover') });
  new MutationObserver(() => { renderControls(); render(); }).observe(document.body, { attributes: true, attributeFilter: ['data-lang'] });
  renderControls();
  if (!root.hidden || !document.getElementById('ws-home').hidden) load();
})();

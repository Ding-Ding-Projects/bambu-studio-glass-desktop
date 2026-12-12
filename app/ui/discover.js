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
    const enabled = api.hosted ? hostedEnabled : !!cloud?.termsAccepted && !cloud.termsDeclined && !cloud.localOnly;
    return { region, enabled, staff: !account?.restricted && !account?.modelsDisabled && !cloud?.modelsDisabled,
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
  const importError = () => ui.toast(t('Only STL, OBJ and 3MF downloads up to 128 MiB can be imported. Check the file and try again.',
    '只可匯入 128 MiB 或以下嘅 STL、OBJ 或 3MF 檔案。請檢查檔案再試。'), { error: true });
  async function prepare({ path, project, error }) {
    if (error || !path) return importError();
    try {
      if (project) await ui.openProjectInPrepare(path);
      else await ui.openFile('model', path);
    } catch { importError(); }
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
        if (!(project ? /\.3mf$/i : /\.(stl|obj)$/i).test(file.name) || !file.size || file.size > 128 * 1024 * 1024) return importError();
      } else {
        path = project ? await api.project.pick() : await api.pickModel();
        if (!path) return;
      }
      const name = file ? file.name + ' · ' + file.size.toLocaleString() + ' bytes' : String(path).split(/[\\/]/).pop();
      if (!await Kit.confirm({ title: file ? t('Upload to this host and import into Prepare?', '上載到呢部主機並匯入準備工作區？') : t('Import into Prepare?', '匯入準備工作區？'),
        body: [el('strong', { dataset: { noWords: '' }, text: name }), t('Review the model before slicing. Nothing will print automatically.', '切片前請檢查模型，唔會自動打印。')],
        confirmLabel: t('Import', '匯入'), cancelLabel: t('Cancel', '取消') })) return;
      if (file) path = (await api.dropped(file))?.path;
      await prepare({ path, project });
    } catch { importError(); }
  }
  async function open(url) {
    try {
      if (!policy().enabled || await api.discoverOpen(url) === false) throw Error();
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
      ? t('MakerWorld opens in a separate tab. Download a file there, then review it here. Bambu account sign-in uses the desktop edition.', 'MakerWorld 會喺新分頁開啟。下載後，返嚟呢度檢查檔案。登入 Bambu 帳戶請用桌面版。')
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
    const footer = el('span', { class: 'dc-meta' },
      item.avatar ? el('img', { alt: '', loading: 'lazy', src: item.avatar }) : null,
      el('span', { text: item.author }));
    if (!lab) {
      const fmt = new Intl.NumberFormat(mode() === 'yue' ? 'zh-HK' : 'en', { notation: 'compact' });
      for (const [value, name, symbol] of [[item.likes, t('Likes', '讚好'), '♡'], [item.downloads, t('Downloads', '下載'), '↓']]) {
        if (value != null) footer.append(el('span', { class: 'dc-stat', title: name + ' ' + value },
          el('span', { class: 'g-sr', text: name }), el('span', { 'aria-hidden': 'true', text: symbol }), fmt.format(value)));
      }
    }
    return el('button', { type: 'button', class: 'dc-card', dataset: { g: 'tile', noWords: '' }, onclick: () => open(item.url) },
      thumb, el('strong', { text: title }), description ? el('span', { class: 'dc-description', text: description }) : null, footer);
  }
  function section(kind, list, compact) {
    const more = button('arrow', compact ? t('More', '更多') : t('Open MakerWorld', '開啟 MakerWorld'), () => {
      if (compact) { search.clear(); ui.showWorkspace('discover', kind); search.focus(); }
      else open('https://' + (policy().region === 'cn' ? 'makerworld.com.cn/zh/' : 'makerworld.com/en/') + (kind === 'staff' ? 'models' : 'makerlab'));
    }, '');
    more.setAttribute('aria-label', label(kind) + ' · ' + more.textContent);
    return el('section', { class: 'g-card dc-section dc-' + kind },
      el('div', { class: 'dc-heading' }, icon(kind === 'staff' ? 'cube' : 'box', 22), el('h2', { text: label(kind) }), more),
      el('div', { class: 'dc-grid' }, (compact ? list.slice(0, 5) : list).map(item => card(item, kind))));
  }
  function renderResults() {
    content.replaceChildren();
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
    const { enabled } = policy();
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
    state.textContent = messages[status] + (result?.updatedAt ? ' · ' + new Date(result.updatedAt).toLocaleString() : '');
    refresh.hidden = !enabled;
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
  ui.addCommand({ label: 'Discover', run: () => ui.showWorkspace('discover') });
  new MutationObserver(() => { renderControls(); render(); }).observe(document.body, { attributes: true, attributeFilter: ['data-lang'] });
  renderControls();
  if (!root.hidden || !document.getElementById('ws-home').hidden) load();
})();

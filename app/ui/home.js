// Home: quick starts, recent files, saved printers and the account line.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const Match = window.BsgMatch;
  const Recents = window.BsgRecents;
  const root = document.getElementById('ws-home');

  let recents = [];
  let mode = 'all';
  let info = null;

  const tile = (icon, title, sub, run) => el('button', { type: 'button', class: 'g-tile', dataset: { g: 'tile' }, onclick: run },
    el('span', { class: 'g-tile-ic' }, Kit.icon(icon, 24)), el('span', {}, el('strong', { text: title }), el('small', { text: sub })));

  // ---------- Recent files ----------
  const recentCount = el('span', { class: 'g-cap', 'aria-live': 'polite' });
  const recentGrid = el('div', { class: 'g-recents' });
  const recentSearch = Kit.search({ label: 'recent files', placeholder: 'Search recent files', onChange: renderRecents });
  const modes = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Which recent files to show' },
    [['all', 'All'], ['pinned', 'Pinned'], ['week', 'This week']].map(([v, label]) => el('button', { type: 'button', 'aria-pressed': String(v === mode), dataset: { v }, text: label,
      onclick: () => { mode = v; for (const b of modes.children) b.setAttribute('aria-pressed', String(b.dataset.v === v)); renderRecents(); } })));

  async function openRecent(e) {
    const r = await api.recents.open(e.path);
    if (!r.ok) {
      ui.toast(r.error, { error: true, action: r.missing ? { label: 'Remove from the list', run: () => removeRecent(e) } : undefined });
      return;
    }
    await ui.openFile(r.kind, r.path);
  }
  async function removeRecent(e) { recents = await api.recents.remove(e.path); renderRecents(); }
  async function pinRecent(e) { recents = await api.recents.pin(e.path, !e.pinned); renderRecents(); }

  function renderRecents() {
    const m = recentSearch.matcher();
    const pool = Recents.filter(recents, mode, Date.now());
    const shown = pool.filter((e) => m.test(`${e.name} ${e.folder}`));
    recentCount.textContent = recents.length ? Match.countText(shown.length, recents.length) : '';
    recentGrid.textContent = '';
    if (!recents.length) {
      recentGrid.append(el('div', { class: 'g-empty', style: { gridColumn: '1 / -1' } }, el('span', { class: 'g-float' }, Kit.icon('history', 36)), el('p', { text: 'No recent files yet. Files you open show up here.' })));
      return;
    }
    if (!shown.length) { recentGrid.append(el('div', { class: 'g-none', style: { gridColumn: '1 / -1' }, text: 'No recent file matches this search.' })); return; }
    for (const e of shown) {
      const open = el('button', { type: 'button', class: 'g-tile g-recent' + (e.exists ? '' : ' is-missing'), dataset: { g: 'tile' }, title: e.path, onclick: () => openRecent(e) },
        el('span', { class: 'g-chip' + (e.exists ? '' : ' is-warn'), text: e.exists ? Recents.KIND_LABEL[e.kind] : 'Missing' }),
        el('strong', { text: e.name }),
        el('small', { text: Recents.whenText(e.at, Date.now()) }));
      const pin = el('button', { type: 'button', class: 'g-ibtn', 'aria-pressed': String(e.pinned), 'aria-label': e.pinned ? `Unpin ${e.name}` : `Pin ${e.name}`, title: e.pinned ? 'Unpin' : 'Pin', onclick: () => pinRecent(e) }, Kit.icon('pin', 18));
      const drop = el('button', { type: 'button', class: 'g-ibtn', 'aria-label': `Remove ${e.name} from the list`, title: 'Remove from the list', onclick: () => removeRecent(e) }, Kit.icon('x', 18));
      recentGrid.append(el('div', { class: 'g-recent-cell' }, open, el('div', { class: 'g-recent-pin' }, pin, drop)));
    }
  }
  async function loadRecents() { recents = await api.recents.list(); renderRecents(); }

  // ---------- Printers ----------
  const printerCount = el('span', { class: 'g-cap', 'aria-live': 'polite' });
  const printerList = el('div', { class: 'g-col', style: { gap: '2px', marginTop: '8px' } });
  const printerSearch = Kit.search({ label: 'printers on Home', placeholder: 'Search printers', onChange: renderPrinters });
  function renderPrinters() {
    const { list, connected } = ui.printers ? ui.printers() : { list: [], connected: [] };
    const m = printerSearch.matcher();
    const shown = list.filter((p) => m.test(`${p.name} ${p.host}`));
    printerSearch.el.hidden = list.length === 0;
    printerCount.textContent = list.length ? `${Match.countText(shown.length, list.length)}, ${connected.length} connected` : '';
    printerList.textContent = '';
    if (!list.length) {
      printerList.append(el('p', { class: 'g-cap', text: 'No printers yet. Add one that is on your network.' }),
        el('div', { class: 'g-ctl' }, el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => ui.showWorkspace('device') }, Kit.icon('plus', 18), 'Add a printer')));
      return;
    }
    if (!shown.length) { printerList.append(el('div', { class: 'g-none', text: 'No printer matches this search.' })); return; }
    for (const p of shown) {
      const on = connected.includes(p.id);
      printerList.append(el('button', { type: 'button', class: 'g-opt', title: on ? 'Connected' : 'Not connected', onclick: () => { ui.selectPrinter(p.id); ui.showWorkspace('device'); } },
        el('span', { text: p.name }), el('span', { class: 'g-cap', text: p.host }), el('span', { class: 'g-dot' + (on ? ' is-on' : '') })));
    }
  }

  // ---------- Account and build ----------
  const accountLine = el('p', { class: 'g-cap' });
  const buildLine = el('p', { class: 'g-cap' });
  function renderAccount() {
    const st = ui.cloud && ui.cloud.state();
    accountLine.textContent = st && st.account && st.account.signedIn
      ? `Signed in${st.account.name ? ' as ' + st.account.name : ''}.`
      : 'Not signed in. Slicing and printers on your network work without an account.';
  }
  function renderBuild() {
    const engine = ui.engine ? (ui.engine.ok ? `Engine ${ui.engine.version}.` : 'The engine was not found.') : '';
    const slicing = !slicer ? '' : slicer.available ? ' The full slicing engine is installed.' : ' The full slicing engine is not installed, so slicing prints walls only.';
    buildLine.textContent = `${info ? `Version ${info.version}. ` : ''}${engine}${slicing}`;
  }
  let slicer = null;
  if (api.slicer) api.slicer.state().then((s) => { slicer = s || { available: false }; renderBuild(); }, () => { slicer = { available: false }; renderBuild(); });

  // ---------- Layout ----------
  root.append(el('div', { class: 'g-home' },
    el('div', { class: 'g-home-head', dataset: { g: 'view' } },
      el('div', {}, el('h1', { class: 'g-hero', text: 'Pick up where you left off' }), el('p', { text: 'Open a model, slice it, look at the layers, and send it to a printer.' }))),
    el('div', { class: 'g-quick' },
      tile('cube', 'Open a model', 'An STL or OBJ file, onto the plate', () => ui.pickModel()),
      tile('layers', 'Open a G-code file', 'Look at it layer by layer', () => ui.pickGcode()),
      tile('box', 'Open a project', 'A 3MF file: plates, parts and pictures', () => ui.pickProject()),
      tile('printer', 'Add a printer', 'One that is on your network', () => ui.showWorkspace('device'))),
    el('div', { class: 'g-home-cols' },
      el('div', { class: 'g-card', id: 'card-recents', dataset: { g: 'card', lockable: 'Recent files card' } },
        el('div', { class: 'g-card-head' }, el('h2', { text: 'Recent files' }), el('span', { class: 'g-spacer' }), recentCount),
        el('div', { class: 'g-filterline' }, recentSearch.el, modes),
        recentGrid),
      el('div', { class: 'g-col' },
        el('div', { class: 'g-card', id: 'card-home-printers', dataset: { g: 'card', lockable: 'Printers card on Home' } },
          el('div', { class: 'g-card-head' }, el('h2', { text: 'Printers' }), el('span', { class: 'g-spacer' }), printerCount),
          printerSearch.el, printerList),
        el('div', { class: 'g-card', dataset: { g: 'card' } },
          el('div', { class: 'g-card-head' }, el('h2', { text: 'Bambu account' })),
          accountLine,
          el('div', { class: 'g-ctl' }, el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => ui.showWorkspace('device') }, Kit.icon('user', 18), 'Open account'))),
        el('div', { class: 'g-card', dataset: { g: 'card' } },
          el('div', { class: 'g-card-head' }, el('h2', { text: 'This build' })),
          buildLine)))));

  document.addEventListener('bsg:recents', loadRecents);
  document.addEventListener('bsg:printers', renderPrinters);
  document.addEventListener('bsg:engine', renderBuild);
  if (ui.cloud) ui.cloud.onChange(renderAccount);
  ui.onShow('home', () => { loadRecents(); renderPrinters(); renderAccount(); renderBuild(); });
  api.appInfo().then((i) => { info = i; renderBuild(); });
  loadRecents(); renderPrinters(); renderAccount(); renderBuild();
})();

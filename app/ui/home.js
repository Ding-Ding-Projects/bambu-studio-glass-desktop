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

  const tile = (icon, title, sub, run, lead) => el('button', { type: 'button', class: 'g-tile g-hm-act' + (lead ? ' is-lead' : ''), dataset: { g: 'tile' }, onclick: run },
    el('span', { class: 'g-tile-ic' }, Kit.icon(icon, 24)), el('span', {}, el('strong', { text: title }), el('small', { text: sub })));

  // A small drawing of the plate for each recent file, as on the board: two shapes on a grid,
  // placed from the file name so the same file always looks the same.
  function hash(text) { let h = 2166136261; for (const c of String(text)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function plateArt(e) {
    const h = hash(e.path);
    const art = el('span', { class: 'g-hm-art', 'aria-hidden': 'true' }, el('span', { class: 'g-hm-plate' }));
    const shapes = e.kind === 'gcode' ? ['layers'] : ['a', 'b'];
    shapes.forEach((k, i) => {
      const n = (h >>> (i * 8)) & 255;
      const round = e.kind === 'model' ? i === 0 : (n & 1) === 1;
      const w = 36 + (n % 5) * 8;
      const part = el('span', { class: 'g-hm-shape g-float' + (round ? ' is-round' : '') + (i ? ' is-b' : '') + (k === 'layers' ? ' is-layers' : '') });
      part.style.setProperty('--w', (k === 'layers' ? 86 : w) + 'px');
      part.style.setProperty('--h', (k === 'layers' ? 44 : round ? w : Math.round(w * (0.7 + (n % 3) * 0.15))) + 'px');
      part.style.setProperty('--x', (k === 'layers' ? 0 : (i ? 34 : -34) + ((n % 7) - 3) * 3) + 'px');
      part.style.setProperty('--d', (i * 0.6) + 's');
      art.append(part);
    });
    return art;
  }

  // ---------- Recent files ----------
  const recentCount = el('span', { class: 'g-chip g-hm-count', 'aria-live': 'polite' });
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

  const KIND_ICON = { model: 'cube', project: 'box', gcode: 'layers' };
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
      const kind = Recents.KIND_LABEL[e.kind];
      const open = el('button', { type: 'button', class: 'g-tile g-recent' + (e.exists ? '' : ' is-missing'), dataset: { g: 'tile' }, title: e.path, onclick: () => openRecent(e) },
        plateArt(e),
        el('span', { class: 'g-hudchip g-hm-when', text: Recents.whenText(e.at, Date.now()) }),
        el('strong', { text: e.name }),
        el('small', { text: e.folder || kind }),
        el('span', { class: 'g-hm-chips' },
          // With the print chips beside it, the kind shows as the same icon its Open button uses.
          e.exists && e.sum
            ? el('span', { class: 'g-chip g-hm-kindic', title: kind, role: 'img', 'aria-label': kind }, Kit.icon(KIND_ICON[e.kind] || 'file', 15))
            : el('span', { class: 'g-chip' + (e.exists ? '' : ' is-warn'), text: e.exists ? kind : 'Missing' }),
          ...Recents.sumChips(e.sum).map((c) => el('span', { class: 'g-chip g-hm-sum is-' + c.kind, title: c.kind === 'time' ? 'Print time when last sliced' : c.kind === 'grams' ? 'Ink used when last sliced' : `Main Ink when last sliced: ${c.text}` },
            c.kind === 'time' ? Kit.icon('clock', 14) : c.kind === 'ink' ? el('span', { class: 'g-hm-swatch', style: { background: c.colour || 'var(--acc)' } }) : null,
            c.kind === 'ink' ? el('span', { class: 'g-hm-inkname', text: c.text }) : c.text)),
          e.pinned ? el('span', { class: 'g-chip' }, Kit.icon('pin', 14), 'Pinned') : null));
      const pin = el('button', { type: 'button', class: 'g-ibtn g-hm-mini' + (e.pinned ? ' is-on' : ''), 'aria-pressed': String(e.pinned), 'aria-label': e.pinned ? `Unpin ${e.name}` : `Pin ${e.name}`, title: e.pinned ? 'Unpin' : 'Pin', onclick: () => pinRecent(e) }, Kit.icon('pin', 16));
      const drop = el('button', { type: 'button', class: 'g-ibtn g-hm-mini', 'aria-label': `Remove ${e.name} from the list`, title: 'Remove from the list', onclick: () => removeRecent(e) }, Kit.icon('x', 16));
      recentGrid.append(el('div', { class: 'g-recent-cell' }, open, el('div', { class: 'g-recent-pin' }, pin, drop)));
    }
    renderHead();
  }
  async function loadRecents() { recents = await api.recents.list(); renderRecents(); renderHead(); }

  // ---------- Printers ----------
  const printerCount = el('span', { class: 'g-pill is-ok', 'aria-live': 'polite' });
  const printerList = el('div', { class: 'g-hm-prlist' });
  const printerSearch = Kit.search({ label: 'printers on Home', placeholder: 'Search printers', onChange: renderPrinters });
  function printerLine(p, on) {
    const s = p.status || {};
    if (!on) return { text: 'Not connected', busy: false };
    const active = /RUNNING|PREPARE|PAUSE/.test(String(s.state || ''));
    if (active) return { text: `Printing ${s.job || 'a job'}`, busy: true, pct: Math.max(0, Math.min(100, Math.round(s.percent || 0))), left: s.remainingMin };
    const t = typeof s.bed === 'number' ? `, plate ${Math.round(s.bed)} °C` : '';
    return { text: `Idle${t}`, busy: false };
  }
  function renderPrinters() {
    const { list, connected } = ui.printers ? ui.printers() : { list: [], connected: [] };
    const m = printerSearch.matcher();
    const shown = list.filter((p) => m.test(`${p.name} ${p.host}`));
    printerSearch.el.hidden = list.length === 0;
    printerCount.hidden = list.length === 0;
    printerCount.textContent = '';
    printerCount.append(el('span', { class: 'g-dot' + (connected.length ? ' is-on' : '') }), `${connected.length} of ${list.length} connected`);
    printerCount.className = 'g-pill' + (connected.length ? ' is-ok' : ' is-muted');
    printerList.textContent = '';
    if (!list.length) {
      printerList.append(el('div', { class: 'g-hm-prempty' }, el('span', { class: 'g-hm-pric' }, Kit.icon('printer', 22)),
        el('p', { class: 'g-cap', text: 'No printers yet. Add one that is on your network.' }),
        el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => (ui.device && ui.device.openAdd ? ui.device.openAdd() : ui.showWorkspace('device')) }, Kit.icon('plus', 18), 'Add a printer')));
      return;
    }
    if (!shown.length) { printerList.append(el('div', { class: 'g-none', text: 'No printer matches this search.' })); return; }
    for (const p of shown) {
      const on = connected.includes(p.id);
      const line = printerLine(p, on);
      const text = el('span', { class: 'g-hm-prtext' }, el('strong', { text: p.name }), el('small', { text: line.text }));
      if (line.busy) {
        const fill = el('span', { class: 'g-hm-fill' }); fill.style.width = line.pct + '%';
        text.append(el('span', { class: 'g-hm-prog' }, el('span', { class: 'g-hm-track' }, fill),
          el('b', { text: `${line.pct}%${Number.isFinite(line.left) ? `, ${Math.round(line.left)} min` : ''}` })));
      }
      printerList.append(el('button', { type: 'button', class: 'g-hm-pr' + (line.busy ? ' is-busy' : '') + (on ? ' is-on' : ''), title: on ? 'Connected' : 'Not connected',
        onclick: () => { ui.selectPrinter(p.id); ui.showWorkspace('device'); } },
        el('span', { class: 'g-hm-pric' + (line.busy ? ' g-halo' : '') }, Kit.icon('printer', 22)), text,
        el('span', { class: 'g-pill' + (on ? '' : ' is-muted'), text: on ? 'LAN' : 'Offline' })));
    }
    renderHead();
  }

  // ---------- Account and build ----------
  const accountLine = el('p', { class: 'g-cap' });
  const buildLine = el('p', { class: 'g-cap g-hm-build' });
  const signLabel = el('span', { text: 'Sign in' });
  function renderAccount() {
    const st = ui.cloud && ui.cloud.state();
    if (st?.available === false) {
      accountLine.textContent = ui.cloud.pluginText();
      signLabel.textContent = 'Discover';
      return;
    }
    const inNow = !!(st && st.account && st.account.signedIn);
    accountLine.textContent = inNow
      ? `Signed in${st.account.name ? ' as ' + st.account.name : ''}.`
      : 'Not signed in. Slicing and printers on your network work without an account.';
    signLabel.textContent = inNow ? 'Account' : 'Sign in';
  }
  function renderBuild() {
    const engine = ui.engine ? (ui.engine.ok ? `Engine ${ui.engine.version}.` : 'The engine was not found.') : '';
    const slicing = !slicer ? '' : slicer.available ? ' The full slicing engine is installed.' : ' The full slicing engine is not installed, so slicing prints walls only.';
    buildLine.textContent = `${info ? `Version ${info.version}. ` : ''}${engine}${slicing}`;
  }
  let slicer = null;
  if (api.slicer) api.slicer.state().then((s) => { slicer = s || { available: false }; renderBuild(); }, () => { slicer = { available: false }; renderBuild(); });

  // ---------- Update card, as on the board: a build on its way, then the update ready ----------
  // The main process asks GitHub (app/updates.cjs). Nothing downloads until Restart and update.
  const upd = el('section', { class: 'g-card g-hm-upd', id: 'card-home-update', dataset: { g: 'card' }, 'aria-live': 'polite', hidden: true });
  let updState = null;
  let updTab = 0;
  const hhmm = (iso) => window.BsgTime.clock(iso);
  const stageIcon = (st) => st === 'done' ? el('span', { class: 'g-hm-uok' }, Kit.icon('check', 14))
    : st === 'run' ? el('span', { class: 'g-hm-urun g-spin' }, Kit.icon('history', 16)) : el('span', { class: 'g-hm-uwait' }, Kit.icon('clock', 16));
  function contentsList(c) {
    const list = el('div', { class: 'g-hm-ulist' });
    if (!c.contents || !c.contents.length) list.append(el('div', { class: 'g-hm-urow is-text' }, el('span', { class: 'g-hm-uic' }, Kit.icon('info', 16)), el('span', { text: 'The list of changes could not be read.' })));
    for (const text of c.contents || []) list.append(el('div', { class: 'g-hm-urow is-text' }, el('span', { class: 'g-hm-uic' }, Kit.icon('spark', 16)), el('span', { class: 'g-hm-utext', text })));
    if (c.more) list.append(el('div', { class: 'g-hm-umore', text: `and ${c.more} more ${c.more === 1 ? 'change' : 'changes'}` }));
    return list;
  }
  function renderComing(c) {
    const ran = c.soFarMin == null ? '' : `${c.soFarMin} min so far`;
    const left = c.leftMin == null ? '' : `, about ${c.leftMin} min left (estimate)`;
    const tabs = el('div', { class: 'g-seg g-hm-utabs', role: 'group', 'aria-label': 'Update details' },
      ['Stages', 'What it brings'].map((label, i) => el('button', { type: 'button', 'aria-pressed': String(updTab === i), onclick: () => { updTab = i; renderUpdate(); } },
        el('span', { class: 'g-ck', 'aria-hidden': 'true' }, Kit.icon('check', 14)), el('span', { text: label }))));
    const stages = el('div', { class: 'g-hm-ulist' }, c.stages.map((s) => el('div', { class: 'g-hm-urow' },
      stageIcon(s.state), el('span', { class: 'g-hm-uname', text: s.name }),
      el('span', { class: 'g-hm-umini' }, el('span', { class: s.state === 'run' ? 'g-flow' : '', style: { width: s.pct + '%' } })),
      el('span', { class: 'g-hm-uright is-' + s.state, text: s.right }))));
    upd.replaceChildren(
      el('div', { class: 'g-hm-uhead' },
        el('span', { class: 'g-hm-ubadge' }, Kit.icon('download', 22)),
        el('span', { class: 'g-hm-utitle' }, el('strong', { text: 'Update coming soon' }), el('span', { text: `Version ${c.version}, build ${c.run}` })),
        el('span', { class: 'g-chip g-hm-ubuild' }, el('span', { class: 'g-dot g-pulse' }), 'Building')),
      el('div', { class: 'g-hm-usegs', 'aria-hidden': 'true' }, c.stages.map((s) => el('span', { class: 'is-' + s.state }, s.state === 'run' ? el('span', { class: 'g-flow', style: { width: s.pct + '%' } }) : null))),
      el('div', { class: 'g-hm-uwhen', text: `Started ${hhmm(c.startedAt)}${ran ? ', ' + ran : ''}${left}` }),
      tabs,
      updTab === 0 ? stages : contentsList(c),
      el('button', { type: 'button', class: 'g-btn is-tonal g-hm-ucheck', onclick: () => api.updates.check() }, Kit.icon('refresh', 18), 'Check again'));
  }
  function renderReady(r, install) {
    const chips = el('span', { class: 'g-hm-uchips' },
      el('span', { class: 'g-chip', text: `${r.changes} ${r.changes === 1 ? 'change' : 'changes'}` }),
      r.sizeMB ? el('span', { class: 'g-chip', text: `${r.sizeMB} MB` }) : null,
      r.hashed ? el('span', { class: 'g-chip', text: 'SHA-256 listed' }) : null);
    let foot;
    if (install && install.phase !== 'failed') {
      const words = install.phase === 'downloading' ? `Downloading the update, ${install.pct}%` : install.phase === 'checking' ? 'Checking the SHA-256 of the download' : 'Starting setup. The app closes and opens again updated.';
      foot = el('div', { class: 'g-hm-uprog' }, el('div', { class: 'g-progress is-busy' }, el('div', { style: { width: (install.pct || 2) + '%' } })), el('span', { text: words }));
    } else {
      const go = r.canInstall
        ? el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => api.updates.install() }, Kit.icon('download', 18), el('span', { text: 'Restart and update' }))
        : el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => api.updates.page() }, Kit.icon('globe', 18), el('span', { text: 'Open the download page' }));
      foot = el('div', { class: 'g-hm-uacts' }, go, el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => api.updates.later() }, Kit.icon('x', 18), 'Not now'));
    }
    upd.replaceChildren(el('div', { class: 'g-hm-uready' },
      el('span', { class: 'g-hm-uburst' }, el('span', { class: 'ho-ring', 'aria-hidden': 'true' }), el('span', { class: 'ho-ring2', 'aria-hidden': 'true' }), el('span', { class: 'g-zoom' }, Kit.icon('check', 30))),
      el('strong', { class: 'g-rise', text: `Update ready: version ${r.version}` }),
      el('span', { class: 'g-rise g-hm-usub', text: `Build ${r.run} published at ${hhmm(r.publishedAt)}. It installs only when you choose, and your projects stay where they are.` }),
      chips,
      install && install.phase === 'failed' ? el('span', { class: 'g-hm-uerr', role: 'alert', text: install.error }) : null,
      foot));
  }
  function renderUpdate(s) {
    if (s) updState = s;
    const st = updState || {};
    upd.classList.toggle('is-ready', st.state === 'ready');
    if (st.state === 'coming') { upd.hidden = false; renderComing(st.coming); }
    else if (st.state === 'ready') { upd.hidden = false; renderReady(st.ready, st.install); }
    else { upd.hidden = true; upd.replaceChildren(); }
  }
  if (api.updates) { api.updates.onChange(renderUpdate); api.updates.state().then(renderUpdate, () => {}); }

  // ---------- Head line ----------
  const headLine = el('p', { class: 'g-hm-sub' });
  function renderHead() {
    const { list, connected } = ui.printers ? ui.printers() : { list: [], connected: [] };
    const files = recents.length === 1 ? '1 recent file' : `${recents.length} recent files`;
    const printing = list.filter((p) => connected.includes(p.id) && /RUNNING|PREPARE|PAUSE/.test(String((p.status || {}).state || ''))).length;
    const prn = list.length ? `, ${connected.length} of ${list.length} printers connected${printing ? `, ${printing} printing` : ''}` : ', no printers yet';
    headLine.textContent = recents.length || list.length ? files + prn : 'Open a model, slice it, look at the layers, and send it to a printer.';
  }

  // ---------- Layout, as on the board: the main column and a side column ----------
  root.append(el('div', { class: 'g-home g-hm' },
    el('div', { class: 'g-hm-main' },
      el('section', { class: 'g-card g-hm-head', dataset: { g: 'card' } },
        el('div', { class: 'g-hm-title' }, el('h1', { class: 'g-hero', text: 'Pick up where you left off' }), headLine),
        el('div', { class: 'g-hm-find' }, recentSearch.el)),
      el('div', { class: 'g-quick g-hm-quick' },
        tile('cube', 'Open a model', 'STL, OBJ or 3MF project', () => ui.pickModel(), true),
        tile('box', 'Open a project', 'Any .3mf file, with its plates', () => ui.pickProject()),
        tile('layers', 'Open a G-code file', 'Look at it layer by layer', () => ui.pickGcode()),
        tile('printer', 'Add a printer', 'One on your network', () => (ui.device && ui.device.openAdd ? ui.device.openAdd() : ui.showWorkspace('device')))),
      el('section', { class: 'g-card g-hm-recents', id: 'card-recents', dataset: { g: 'card', lockable: 'Recent files card' } },
        el('div', { class: 'g-hm-rhead' }, el('h2', { text: 'Recent files' }), recentCount, el('span', { class: 'g-spacer' }), modes),
        recentGrid),
      el('div', { id: 'home-discover' })),
    el('aside', { class: 'g-hm-side' },
      el('section', { class: 'g-card g-hm-printers', id: 'card-home-printers', dataset: { g: 'card', lockable: 'Printers card on Home' } },
        el('div', { class: 'g-hm-shead' }, el('h2', { text: 'Printers' }), el('span', { class: 'g-spacer' }), printerCount),
        printerSearch.el, printerList),
      upd,
      el('section', { class: 'g-card g-hm-account', dataset: { g: 'card' } },
        el('div', { class: 'g-hm-acrow' },
          el('span', { class: 'g-hm-avatar', 'aria-hidden': 'true' }, Kit.icon('user', 22)),
          el('div', { class: 'g-hm-actext' }, el('h2', { class: 'g-sr', text: 'Bambu account' }), accountLine),
          el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => ui.cloud?.state()?.available === false ? ui.showWorkspace('discover') : (ui.device && ui.device.openAccount ? ui.device.openAccount() : ui.showWorkspace('device')) }, Kit.icon('user', 18), signLabel)),
        el('h2', { class: 'g-sr', text: 'This build' }),
        buildLine))));

  document.addEventListener('bsg:recents', loadRecents);
  document.addEventListener('bsg:printers', renderPrinters);
  document.addEventListener('bsg:engine', renderBuild);
  if (ui.cloud) ui.cloud.onChange(renderAccount);
  ui.onShow('home', () => { loadRecents(); renderPrinters(); renderAccount(); renderBuild(); renderHead(); });
  api.appInfo().then((i) => { info = i; renderBuild(); });
  loadRecents(); renderPrinters(); renderAccount(); renderBuild();
})();

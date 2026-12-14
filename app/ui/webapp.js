// The Web app builder page: elements to click or drag in, the layers tree, a live preview at desktop,
// tablet and phone widths, an inspector for content, style and data, and Deploy, which saves the next
// version as a Git commit and starts it with docker compose. Roll back starts the version before.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const W = window.BSG_WEBAPP;
  const el = Kit.el;
  const api = window.bsg && window.bsg.webapp;
  const root = document.getElementById('ws-webapp');
  if (!root || !api || !W) return;

  const ICON = { section: 'box', heading: 'text', text: 'file', image: 'image', button: 'target', cards: 'grid', form: 'edit', table: 'chart' };
  const STEPS = [['files', 'Write the project files'], ['commit', 'Commit the version'], ['build', 'Build and start with Docker'], ['health', 'Check the site answers']];
  const st = { v: null, page: null, slug: '', sel: null, past: [], future: [], bp: 'desktop', tab: 'style', place: { target: 'local', host: '', dataDir: '' }, dep: null, style: null, loaded: false, lastKey: '', lastAt: 0 };
  const put = (node, ...kids) => { node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const motion = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hm = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const proj = () => (st.v ? st.v.projects.find((p) => p.slug === W.slug(st.page.name)) : null);
  const latest = () => { const p = proj(); return p && p.versions.length ? p.versions[p.versions.length - 1] : null; };
  const selected = () => (st.sel ? W.find(st.page, st.sel) : null);
  const seg = (label, items, cur, pick, cls = '') => el('div', { class: `g-seg ${cls}`, role: 'group', 'aria-label': label },
    items.map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(cur === v), onclick: () => pick(v) }, cur === v ? Kit.icon('check', 14) : null, t)));
  const sw = (on, label, onChange) => {
    const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: !!on });
    input.addEventListener('change', () => onChange(input.checked));
    return el('span', { class: 'g-switch' }, input, el('span'));
  };
  const bump = (node) => { if (node && motion()) { node.classList.remove('is-bump'); void node.offsetWidth; node.classList.add('is-bump'); } };

  // ---------- Changes and history ----------
  let draftT = 0;
  // key groups typing in one field into one step of history.
  function change(page, sel = st.sel, key = '') {
    const now = Date.now();
    if (!(key && key === st.lastKey && now - st.lastAt < 1200)) { st.past.push(st.page); if (st.past.length > 200) st.past.shift(); }
    st.lastKey = key; st.lastAt = now;
    st.future = []; st.page = page; st.sel = sel;
    clearTimeout(draftT);
    draftT = setTimeout(() => { api.draft(st.page).then((r) => { if (r.ok) st.slug = r.slug; }); }, 600);
    if (key) { drawTop(); drawLayers(); drawPreview(); } else draw();
  }
  const undo = () => { if (!st.past.length) return; st.future.push(st.page); st.page = st.past.pop(); st.lastKey = ''; if (st.sel && !W.find(st.page, st.sel)) st.sel = null; draw(); bump(top.querySelector('.g-wa-undo')); };
  const redo = () => { if (!st.future.length) return; st.past.push(st.page); st.page = st.future.pop(); st.lastKey = ''; if (st.sel && !W.find(st.page, st.sel)) st.sel = null; draw(); };
  const add = (type) => {
    const r = W.add(st.page, type, st.sel);
    change(r.page, r.id);
    Kit.toast(`${W.EL[type].label} added`);
  };
  const act = (fn, msg) => {
    if (!st.sel) { Kit.toast('Pick an element first, in the preview or the layers.', { error: true }); return; }
    const at = selected();
    if (at && at.item.locked && fn !== 'unlock') { Kit.toast(`${W.label(at.item)} is locked. Unlock it first.`, { error: true }); return; }
    const r = fn === 'unlock' ? { page: W.flag(st.page, st.sel, 'locked', false), id: st.sel } : fn(st.page, st.sel);
    if (r.id === null && fn !== W.remove) { Kit.toast('That does not fit here.', { error: true }); return; }
    change(r.page, r.id === undefined ? st.sel : r.id);
    if (msg) Kit.toast(msg);
  };

  // ---------- Top ----------
  const top = el('section', { class: 'g-glass g-wa-top', dataset: { g: 'panel' } });
  function drawTop() {
    const v = latest();
    const cap = `${st.page.name}, a Docker-hosted site. ${v ? `Version ${v.n}, saved ${hm(v.at)}.` : 'No version saved yet.'}`;
    top.replaceChildren();
    put(top,
      el('div', { class: 'g-wa-title' }, el('h1', { text: 'Web app builder' }), el('p', { class: 'g-cap', text: cap, title: cap })),
      seg('Preview width', W.BREAKPOINTS.map((b) => [b.id, b.label]), st.bp, (id) => { st.bp = id; draw(); }, 'g-wa-bp'),
      el('button', { type: 'button', class: 'g-btn is-icon g-wa-undo', 'aria-label': 'Undo', title: 'Undo, Ctrl+Z', disabled: !st.past.length, onclick: undo }, Kit.icon('undo', 18)),
      el('span', { class: 'g-cap g-wa-hist', text: `${st.past.length} ${st.past.length === 1 ? 'step' : 'steps'} of history` }),
      el('button', { type: 'button', class: 'g-btn is-tonal g-wa-menu', onclick: (e) => elementMenu(e.currentTarget) }, Kit.icon('more', 18), 'Element menu'));
  }
  function elementMenu(btn) {
    const r = btn.getBoundingClientRect();
    const at = selected();
    const it = at ? at.item : null;
    const p = proj();
    Kit.menu(r.right - 300, r.bottom + 6, [
      { label: 'Duplicate', icon: 'copy', key: 'Ctrl+D', disabled: !it, run: () => act(W.duplicate, 'Duplicated') },
      { label: 'Wrap in a section', icon: 'box', disabled: !it || !!at.parent || it.type === 'section', run: () => act(W.wrap, 'Wrapped in a new section') },
      { label: 'Move up', icon: 'arrow', key: 'Alt+Up', disabled: !it, run: () => act((pg, id) => W.move(pg, id, -1)) },
      { label: 'Move down', icon: 'arrow', key: 'Alt+Down', disabled: !it, run: () => act((pg, id) => W.move(pg, id, 1)) },
      { label: 'Copy style', icon: 'palette', disabled: !it, run: () => { st.style = W.styleOf(it); Kit.toast(`Style of ${W.label(it)} copied`); } },
      { label: 'Paste style', icon: 'brush', disabled: !it || !st.style, run: () => act((pg, id) => ({ page: W.pasteStyle(pg, id, st.style), id }), 'Style pasted') },
      { label: it && it.hidden ? 'Show on the page' : 'Hide from the page', icon: 'eye', disabled: !it, run: () => act((pg, id) => ({ page: W.flag(pg, id, 'hidden', !it.hidden), id })) },
      { label: it && it.locked ? 'Unlock' : 'Lock', icon: 'lock', disabled: !it, run: () => (it.locked ? act('unlock') : act((pg, id) => ({ page: W.flag(pg, id, 'locked', true), id }))) },
      { label: 'Delete', icon: 'trash', key: 'Delete', danger: true, disabled: !it, run: () => act(W.remove, 'Deleted. Ctrl+Z brings it back.') },
      { sep: true },
      { label: 'Redo', icon: 'refresh', key: 'Ctrl+Y', disabled: !st.future.length, run: redo },
      { label: 'Open another project', icon: 'folder', disabled: !st.v || st.v.projects.length < 1, run: openOther },
      { label: 'Start a new project', icon: 'plus', run: () => { st.past.push(st.page); st.page = W.sample(); st.page.name = 'New web app'; st.sel = null; draw(); } },
      { label: 'Open the project folder', icon: 'folder', disabled: !p, run: async () => { const x = await api.openDir(p.slug); if (!x.ok) Kit.toast(x.error, { error: true }); } },
      { label: 'Stop the running site', icon: 'stop', danger: true, disabled: !p || !p.live, run: stopSite },
    ], { label: 'Element menu' });
  }
  function openOther() {
    const r = top.querySelector('.g-wa-menu').getBoundingClientRect();
    Kit.menu(r.right - 300, r.bottom + 6, st.v.projects.map((p) => ({ label: p.name, icon: 'folder', hint: p.versions.length ? `${p.versions.length} versions` : 'No versions', run: () => openProject(p.slug) })), { label: 'Projects' });
  }
  async function openProject(slug) {
    const r = await api.open(slug);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    st.page = r.page; st.slug = r.slug; st.sel = null; st.past = []; st.future = [];
    const p = st.v.projects.find((x) => x.slug === slug);
    if (p) st.place = { ...st.place, ...p.place };
    draw();
  }
  async function stopSite() {
    const p = proj();
    const go = await Kit.confirmTwoKey({ title: `Stop ${p.name}?`, body: 'docker compose takes the site\'s container down. The versions and the project folder stay, and Deploy starts it again.', confirmLabel: 'Stop the site' });
    if (!go) return;
    const r = await api.stop(p.slug);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    Kit.toast(`${p.name} stopped`);
    await refresh();
  }

  // ---------- Left: elements and layers ----------
  const left = el('section', { class: 'g-glass g-wa-left', dataset: { g: 'panel' } });
  const find = Kit.search({ label: 'Search the elements', placeholder: 'Search elements', onChange: () => drawTiles() });
  const tiles = el('div', { class: 'g-wa-tiles', role: 'list', 'aria-label': 'Elements' });
  const layers = el('div', { class: 'g-wa-layers', role: 'tree', 'aria-label': 'Layers' });
  left.append(el('h2', { text: 'Elements' }), find.el, tiles, el('h3', { class: 'g-wa-lab', text: 'Layers' }), layers);
  let dragging = null;
  function drawTiles() {
    const m = find.matcher();
    const list = W.ELEMENTS.filter((e) => m.test(e.label));
    tiles.replaceChildren(...list.map((e) => {
      const b = el('button', { type: 'button', class: 'g-wa-tile', role: 'listitem', draggable: 'true', title: `Add a ${e.label.toLowerCase()} after the selected element, or drag it in`, onclick: () => add(e.type) },
        el('span', { class: 'g-wa-tile-ic', 'aria-hidden': 'true' }, Kit.icon(ICON[e.type], 16)), el('span', { text: e.label }));
      b.addEventListener('dragstart', (ev) => { dragging = { add: e.type }; ev.dataTransfer.setData('text/plain', e.type); ev.dataTransfer.effectAllowed = 'copy'; });
      b.addEventListener('dragend', () => { dragging = null; clearDrop(); });
      return b;
    }));
    if (!list.length) tiles.append(el('p', { class: 'g-cap g-wa-none', text: 'No element matches.' }));
  }
  const whereIn = (node, e, id) => {
    const r = node.getBoundingClientRect();
    const y = (e.clientY - r.top) / Math.max(1, r.height);
    const it = W.find(st.page, id);
    if (it && it.item.type === 'section' && y > 0.25 && y < 0.75) return 'inside';
    return y < 0.5 ? 'before' : 'after';
  };
  const clearDrop = () => { for (const n of [...root.querySelectorAll('[data-drop]'), ...shadow.querySelectorAll('[data-drop]')]) n.removeAttribute('data-drop'); };
  function dropOn(targetId, where) {
    if (!dragging) return;
    if (dragging.add) {
      const r = W.add(st.page, dragging.add, null);
      const placed = W.place(r.page, r.id, targetId, where);
      change(placed.page, r.id);
      Kit.toast(`${W.EL[dragging.add].label} added`);
    } else if (dragging.move && dragging.move !== targetId) {
      const m = W.find(st.page, dragging.move);
      if (m && m.item.locked) Kit.toast(`${W.label(m.item)} is locked. Unlock it to move it.`, { error: true });
      else change(W.place(st.page, dragging.move, targetId, where).page, dragging.move);
    }
    dragging = null; clearDrop();
  }
  function dropZone(node, id) {
    node.addEventListener('dragover', (e) => { if (!dragging) return; e.preventDefault(); clearDrop(); node.dataset.drop = whereIn(node, e, id); });
    node.addEventListener('dragleave', () => node.removeAttribute('data-drop'));
    node.addEventListener('drop', (e) => { e.preventDefault(); dropOn(id, whereIn(node, e, id)); });
  }
  function drawLayers() {
    const rows = [el('button', { type: 'button', class: 'g-wa-layer', role: 'treeitem', 'aria-selected': String(!st.sel), onclick: () => { st.sel = null; draw(); } },
      Kit.icon('arrow', 14), el('span', { text: 'Page' }))];
    for (const r of W.flatten(st.page)) {
      const it = r.item;
      const b = el('button', { type: 'button', class: 'g-wa-layer' + (it.hidden ? ' is-hidden' : ''), role: 'treeitem', draggable: 'true', 'aria-selected': String(it.id === st.sel), 'aria-level': String(r.depth + 2), onclick: () => { st.sel = it.id; draw(); } },
        Kit.icon(ICON[it.type], 14), el('span', { text: W.label(it) }), it.locked ? Kit.icon('lock', 13) : null, it.hidden ? Kit.icon('eye', 13) : null);
      b.style.setProperty('--depth', String(r.depth + 1));
      b.addEventListener('dragstart', (e) => { dragging = { move: it.id }; e.dataTransfer.setData('text/plain', it.id); e.dataTransfer.effectAllowed = 'move'; });
      b.addEventListener('dragend', () => { dragging = null; clearDrop(); });
      dropZone(b, it.id);
      rows.push(b);
    }
    layers.replaceChildren(...rows);
  }

  // ---------- Middle: the preview and deploy ----------
  const mid = el('section', { class: 'g-glass g-wa-mid', dataset: { g: 'panel' } });
  const chips = el('div', { class: 'g-wa-chips' });
  const stage = el('div', { class: 'g-wa-stage' });
  const sizer = el('div', { class: 'g-wa-sizer' });
  const frame = el('div', { class: 'g-wa-frame' });
  const shadow = frame.attachShadow({ mode: 'open' });
  const bottom = el('div', { class: 'g-wa-bottom' });
  const dep = el('div', { class: 'g-wa-dep', hidden: true, role: 'status', 'aria-live': 'polite' });
  sizer.append(frame);
  stage.append(sizer);
  mid.append(chips, stage, bottom, dep);
  const BUILDER_CSS = '.wa-page{min-height:var(--h,100%)}[data-id]{cursor:pointer;transition:outline-color .2s}[data-id]:hover{outline:1px dashed rgba(31,168,79,.6);outline-offset:3px}[data-sel]{outline:2px dashed #5fd3c7!important;outline-offset:4px;animation:wa-pick .5s cubic-bezier(.3,1.5,.5,1)}[data-drop=before]{box-shadow:0 -4px 0 #1fa84f}[data-drop=after]{box-shadow:0 4px 0 #1fa84f}[data-drop=inside]{background:rgba(31,168,79,.12)!important}.wa-hidden{opacity:.32;filter:grayscale(1)}@keyframes wa-pick{0%{outline-offset:12px;outline-color:transparent}}@media (prefers-reduced-motion:reduce){[data-sel]{animation:none}}';
  const fit = () => {
    const w = W.BREAKPOINTS.find((b) => b.id === st.bp).width;
    const k = Math.min(1, (stage.clientWidth - 2) / w);
    frame.style.width = `${w}px`;
    frame.style.transform = `scale(${k})`;
    const h = Math.max(200, (stage.clientHeight - 2) / k);
    frame.style.setProperty('--h', `${h}px`);
    sizer.style.width = `${Math.floor(w * k)}px`;
    sizer.style.height = `${Math.ceil(frame.offsetHeight * k)}px`;
  };
  new ResizeObserver(fit).observe(stage);
  new ResizeObserver(fit).observe(frame);
  function drawPreview() {
    shadow.innerHTML = `<style>${W.CSS}${BUILDER_CSS}</style>${W.html(st.page, { ids: true })}`;
    const s = st.sel && shadow.querySelector(`[data-id="${CSS.escape(st.sel)}"]`);
    if (s) s.setAttribute('data-sel', '');
    for (const n of shadow.querySelectorAll('[data-id]')) dropZone(n, n.dataset.id);
    fit();
  }
  shadow.addEventListener('click', (e) => {
    e.preventDefault();
    const t = e.target.closest && e.target.closest('[data-id]');
    st.sel = t ? t.dataset.id : null;
    draw();
  });
  shadow.addEventListener('submit', (e) => e.preventDefault());
  stage.addEventListener('dragover', (e) => { if (dragging && dragging.add) e.preventDefault(); });
  stage.addEventListener('drop', (e) => { if (!dragging || !dragging.add || e.defaultPrevented) return; e.preventDefault(); const t = dragging.add; dragging = null; clearDrop(); const r = W.add(st.page, t, null); change(r.page, r.id); Kit.toast(`${W.EL[t].label} added at the end`); });

  function drawChips() {
    const b = W.BREAKPOINTS.find((x) => x.id === st.bp);
    chips.replaceChildren(el('span', { class: 'g-chip', text: `${b.label}, ${b.width} px` }), el('span', { class: 'g-chip g-wa-livechip' }, el('i', { class: 'g-wa-dot' }), 'Live preview'),
      el('span', { class: 'g-cap g-wa-hint', text: 'Drag on the canvas and the layers tree follows.' }));
  }
  function drawBottom() {
    const p = proj();
    const v = latest();
    const next = (v ? v.n : 0) + 1;
    const docker = st.v && st.v.docker;
    const runs = st.place.target === 'local' || st.place.target === 'ssh';
    const select = el('select', { 'aria-label': 'Where it runs' }, W.TARGETS.map((t) => el('option', { value: t.id, selected: t.id === st.place.target, text: t.label })));
    select.addEventListener('change', () => { st.place.target = select.value; drawBottom(); });
    const host = st.place.target === 'ssh' ? el('input', { class: 'g-field g-wa-host', 'aria-label': 'Docker host', placeholder: 'you@farm-pi', value: st.place.host }) : null;
    if (host) host.addEventListener('input', () => { st.place.host = host.value; });
    const live = p && p.live;
    bottom.replaceChildren();
    put(bottom,
      el('div', { class: 'g-wa-where' }, select, host),
      live ? el('button', { type: 'button', class: 'g-chip g-wa-ver is-live', title: `Open the running site, at ${st.place.target === 'ssh' ? st.place.host : 'localhost'}:${st.v.port}`, onclick: async () => { const r = await api.openSite(p.slug); if (!r.ok) Kit.toast(r.error, { error: true }); } }, el('i', { class: 'g-wa-dot' }), `v${live} live`)
        : el('span', { class: 'g-chip g-wa-ver', text: v ? `v${v.n} saved` : 'Not saved' }),
      el('span', { class: 'g-wa-gap' }),
      el('button', { type: 'button', class: 'g-btn is-text', disabled: !p || p.versions.length < 2 || !!st.dep, onclick: rollback }, Kit.icon('undo', 16), 'Roll back'),
      runs ? el('button', { type: 'button', class: 'g-btn is-icon g-wa-make', 'aria-label': `Make version ${next} without deploying`, title: `Make version ${next} without deploying`, disabled: !!st.dep, onclick: () => ship(false) }, Kit.icon('disk', 18)) : null,
      el('button', { type: 'button', class: 'g-btn is-filled g-wa-deploy', dataset: { g: 'cta' }, disabled: !!st.dep || (runs && docker && !docker.found), title: runs && docker && !docker.found ? docker.error : '', onclick: () => ship(true) }, Kit.icon('upload', 16), runs ? `Deploy v${next}` : `Make v${next} for the image`));
    Kit.enhance(bottom);
  }

  // The deploy card: four steps, the newest lines from Docker, and the result. The card is made once
  // a run and only its insides are drawn again, so its entrance plays once.
  let runN = 0;
  function drawDep() {
    const d = st.dep;
    dep.hidden = !d;
    if (!d) { dep.replaceChildren(); return; }
    const done = d.result || d.error;
    dep.className = `g-wa-dep${done ? (d.error ? ' is-bad' : ' is-done') : ''}`;
    let card = dep.querySelector('.g-wa-dep-card');
    if (!card || card.dataset.run !== String(d.run)) {
      card = el('div', { class: 'g-wa-dep-card', dataset: { run: String(d.run) } }, el('div', { class: 'g-wa-dep-in' }));
      dep.replaceChildren(card);
    }
    const inner = card.firstChild;
    const ic = el('span', { class: 'g-wa-dep-ic', 'aria-hidden': 'true' }, Kit.icon(d.error ? 'warn' : done ? 'check' : 'upload', 22));
    const old = inner.querySelector('.g-wa-dep-ic');
    const sameIc = old && old.dataset.k === (d.error ? 'e' : done ? 'd' : 'r');
    ic.dataset.k = d.error ? 'e' : done ? 'd' : 'r';
    inner.replaceChildren();
    put(inner,
      el('div', { class: 'g-wa-dep-head' }, sameIc ? old : ic,
        el('div', {}, el('h2', { text: d.error ? 'Deploy stopped' : done ? (d.result.deployed ? `Version ${d.result.version} is live` : `Version ${d.result.version} saved`) : d.title }),
          el('p', { class: 'g-cap', text: d.error || (done ? (d.result.deployed ? (d.result.healthy ? `It answers at ${d.result.url}.` : `Started, but ${d.result.url} has not answered yet. It may still be starting.`) : d.result.why || 'Saved as a Git commit. Nothing was started.') : 'Each step lands in the project\'s Git history.') }))),
      el('ol', { class: 'g-wa-steps' }, STEPS.filter(([id]) => !d.skip.has(id)).map(([id, label]) => {
        const s = d.steps[id] || 'wait';
        return el('li', { class: `is-${s}` }, el('span', { class: 'g-wa-sdot', 'aria-hidden': 'true' }, s === 'done' ? Kit.icon('check', 13) : s === 'fail' ? Kit.icon('x', 13) : s === 'warn' ? Kit.icon('warn', 13) : null),
          el('span', { text: label }), d.detail[id] ? el('span', { class: 'g-cap', text: d.detail[id] }) : null);
      })),
      d.lines.length ? el('div', { class: 'g-wa-log' }, d.lines.slice(-4).map((l) => el('div', { text: l, title: l }))) : null,
      done ? el('div', { class: 'g-wa-dep-foot' },
        d.result && d.result.deployed ? el('button', { type: 'button', class: 'g-btn is-tonal', onclick: async () => { const r = await api.openSite(d.result.slug); if (!r.ok) Kit.toast(r.error, { error: true }); } }, Kit.icon('globe', 16), 'Open the site') : null,
        el('button', { type: 'button', class: 'g-btn is-filled', onclick: () => { st.dep = null; drawDep(); drawBottom(); } }, Kit.icon('check', 16), 'Done')) : null);
  }
  api.onStep((s) => {
    if (!st.dep) return;
    if (s.line) st.dep.lines.push(s.line);
    if (s.state === 'skip') st.dep.skip.add(s.id); else st.dep.steps[s.id] = s.state;
    if (s.detail) st.dep.detail[s.id] = s.detail;
    drawDep();
  });
  async function finish(r) {
    if (!r.ok) { st.dep.error = r.error; drawDep(); drawBottom(); return; }
    st.dep.result = r;
    await refresh();
    drawDep();
    if (r.deployed && motion()) { const b = dep.querySelector('.g-wa-dep-ic'); if (b) { const q = b.getBoundingClientRect(); Kit.celebrate(q.left + q.width / 2, q.top + q.height / 2); } }
  }
  async function ship(deploy) {
    const runs = deploy && (st.place.target === 'local' || st.place.target === 'ssh');
    st.dep = { run: ++runN, title: runs ? 'Deploying' : 'Saving the version', steps: {}, detail: {}, lines: [], skip: new Set(runs ? [] : ['build', 'health']), result: null, error: '' };
    drawDep(); drawBottom();
    const place = { ...st.place };
    await finish(await (deploy ? api.deploy(st.page, place) : api.save(st.page, place)));
  }
  async function rollback() {
    const p = proj();
    const go = await Kit.confirmTwoKey({ title: `Roll ${p.name} back?`, body: 'The version before the live one is committed again as a new version and started. The newer version stays in the history.', confirmLabel: 'Roll back' });
    if (!go) return;
    st.dep = { run: ++runN, title: 'Rolling back', steps: {}, detail: {}, lines: [], skip: new Set(), result: null, error: '' };
    drawDep(); drawBottom();
    const r = await api.rollback(p.slug);
    if (r.ok) { const o = await api.open(p.slug); if (o.ok) { st.past.push(st.page); st.page = o.page; st.sel = null; } }
    await finish(r);
    drawTop(); drawLayers(); drawPreview(); drawRight();
  }

  // ---------- Right: the inspector ----------
  const right = el('section', { class: 'g-glass g-wa-right', dataset: { g: 'panel' } });
  const field = (label, value, onInput, { area = false, note = null } = {}) => {
    const input = el(area ? 'textarea' : 'input', { class: 'g-field', 'aria-label': label, value, rows: area ? 3 : undefined });
    if (area) input.value = value;
    input.addEventListener('input', () => onInput(input.value, input));
    return el('label', { class: 'g-wa-f' }, el('span', { class: 'g-wa-fl', text: label }), input, note);
  };
  const stepper = (label, sub, value, lo, hi, onSet) => el('div', { class: 'g-wa-row' },
    el('div', { class: 'g-wa-rl' }, el('strong', { text: label }), sub ? el('span', { class: 'g-cap', text: sub }) : null),
    el('div', { class: 'g-wa-step' },
      el('button', { type: 'button', class: 'g-btn is-icon', 'aria-label': `Less ${label.toLowerCase()}`, disabled: value <= lo, onclick: () => onSet(value - 1) }, Kit.icon('minus', 16)),
      el('output', { text: String(value) }),
      el('button', { type: 'button', class: 'g-btn is-icon', 'aria-label': `More ${label.toLowerCase()}`, disabled: value >= hi, onclick: () => onSet(value + 1) }, Kit.icon('plus', 16))));
  const set = (patch, key) => change(W.update(st.page, st.sel, patch), st.sel, key);
  function content(it) {
    if (!it) return [field('Page name', st.page.name, (v) => { if (v.trim()) change({ ...st.page, name: v.slice(0, 80) }, null, 'page-name'); })];
    const f = (label, k, opts) => field(label, it[k], (v) => set({ [k]: v.slice(0, 2000) }, `${it.id}-${k}`), opts);
    switch (it.type) {
      case 'section': return [f('Section title', 'title')];
      case 'heading': return [f('Heading', 'text'), el('div', { class: 'g-wa-row' }, el('strong', { text: 'Level' }), seg('Heading level', [[1, 'H1'], [2, 'H2'], [3, 'H3']], it.level, (n) => set({ level: n })))];
      case 'text': return [f('Text', 'text', { area: true })];
      case 'image': {
        const pick = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
        pick.addEventListener('change', () => {
          const file = pick.files[0];
          if (!file) return;
          if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 4 * 1024 * 1024) { Kit.toast(`${file.name} is not a PNG, JPEG, WebP or GIF of 4 MB or less.`, { error: true }); return; }
          const rd = new FileReader();
          rd.onload = () => set({ src: rd.result });
          rd.readAsDataURL(file);
        });
        return [f('Describe the picture', 'alt'), el('div', { class: 'g-wa-row' }, el('strong', { text: it.src ? 'Picture chosen' : 'No picture yet' }),
          el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => pick.click() }, Kit.icon('image', 16), it.src ? 'Change' : 'Pick a picture'), pick)];
      }
      case 'button': {
        const bad = String(it.href).trim() && W.safeHref(it.href) === '#';
        const note = el('span', { class: `g-cap g-wa-note${bad ? ' is-warn' : ''}`, text: bad ? 'Only web, mail and page links are kept. This one becomes #.' : 'A web, mail or page link, such as #printers.' });
        return [f('Button text', 'text'), field('Link', it.href, (v, input) => {
          const b = v.trim() && W.safeHref(v) === '#';
          note.classList.toggle('is-warn', !!b);
          note.textContent = b ? 'Only web, mail and page links are kept. This one becomes #.' : 'A web, mail or page link, such as #printers.';
          input.setAttribute('aria-invalid', String(!!b));
          set({ href: v.slice(0, 2000) }, `${it.id}-href`);
        }, { note })];
      }
      case 'cards': return [f('Name read by screen readers', 'aria')];
      case 'form': return [f('Form heading', 'text'), f('Fields, split by commas', 'fields', { area: true }), f('Send button', 'submit')];
      case 'table': return [f('Name read by screen readers', 'aria')];
      default: return [];
    }
  }
  function style(it) {
    if (!it) return [el('p', { class: 'g-cap', text: 'Pick an element in the preview or the layers to set its style.' })];
    const out = [];
    if ('radius' in it) out.push(el('div', { class: 'g-wa-row' }, el('strong', { text: it.type === 'cards' ? 'Card corner radius' : 'Corner radius' }), el('span', { class: 'g-wa-val', text: `${it.radius}px` })),
      (() => { const r = el('input', { type: 'range', min: 0, max: 28, step: 2, value: it.radius, 'aria-label': 'Corner radius', class: 'g-wa-range' }); r.addEventListener('input', () => { set({ radius: Number(r.value) }, `${it.id}-radius`); right.querySelector('.g-wa-val').textContent = `${r.value}px`; }); return r; })());
    if ('cols' in it) {
      const b = W.BREAKPOINTS.find((x) => x.id === st.bp);
      out.push(stepper(`Columns at ${b.label.toLowerCase()}`, 'Override for this breakpoint only.', it.cols[st.bp], 1, 4, (n) => set({ cols: { ...it.cols, [st.bp]: n } })));
    }
    if ('tone' in it) out.push(el('div', { class: 'g-wa-row' }, el('strong', { text: it.type === 'cards' ? 'Progress colour' : 'Colour' }),
      el('div', { class: 'g-wa-swatches', role: 'radiogroup', 'aria-label': 'Colour' }, W.TONES.map((t) => {
        const b = el('button', { type: 'button', role: 'radio', class: 'g-wa-sw', 'aria-checked': String(it.tone === t.id), 'aria-label': t.label, title: t.label, onclick: () => set({ tone: t.id }) });
        b.style.setProperty('--sw', t.hex);
        return b;
      }))));
    out.push(el('label', { class: 'g-wa-row' }, el('strong', { text: 'Hide on phones' }), sw(it.hidePhone, 'Hide on phones', (on) => set({ hidePhone: on }))));
    return out;
  }
  function data(it) {
    if (!it || !('bind' in it)) return [el('p', { class: 'g-cap', text: 'Card grids and data tables read data files. Pick one to bind it.' })];
    const sel = el('select', { 'aria-label': 'Data' }, W.BINDINGS.map((b) => el('option', { value: b.id, selected: b.id === it.bind, text: b.label })));
    sel.addEventListener('change', () => set({ bind: sel.value }));
    const b = W.BIND[it.bind];
    return [el('label', { class: 'g-wa-f' }, el('span', { class: 'g-wa-fl', text: 'Data' }), sel),
      el('div', { class: 'g-wa-row' }, el('strong', { text: 'Refresh every' }), seg('Refresh every', W.REFRESH.map((n) => [n, `${n} s`]), it.refresh, (n) => set({ refresh: n }))),
      el('p', { class: 'g-cap', text: b.file ? `Reads data/${b.file} again every ${it.refresh} seconds, so a printer bridge or a script can rewrite it on the server.` : 'Not bound to any data yet.' })];
  }
  function drawRight() {
    const at = selected();
    const it = at ? at.item : null;
    const b = W.BREAKPOINTS.find((x) => x.id === st.bp);
    const body = st.tab === 'content' ? content(it) : st.tab === 'data' ? data(it) : style(it);
    right.replaceChildren();
    put(right,
      el('div', { class: 'g-wa-ihead' }, el('h2', { text: 'Inspector' }), el('span', { class: 'g-cap', text: it ? `${W.label(it)}, at ${b.label.toLowerCase()} size` : `Page, ${st.page.name}` })),
      seg('Inspector', [['content', 'Content'], ['style', 'Style'], ['data', 'Data']], st.tab, (t) => { st.tab = t; drawRight(); }, 'g-wa-tabs'),
      el('div', { class: 'g-wa-ibody' }, body),
      el('p', { class: 'g-cap g-wa-foot', text: 'Every change lands in the generated project with its own Dockerfile and Compose file. Each project is a Git repository.' }));
    Kit.enhance(right);
  }

  function draw() { if (!st.page) return; drawTop(); drawTiles(); drawLayers(); drawChips(); drawPreview(); drawBottom(); drawRight(); drawDep(); }
  async function refresh() {
    const r = await api.state();
    if (r.ok) st.v = r;
    drawTop(); drawBottom();
  }
  async function load() {
    st.loaded = true;
    const r = await api.state();
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    st.v = r;
    const o = await api.open(r.current || '');
    const p = o.ok ? o : await api.open('');
    st.page = p.page; st.slug = p.slug || '';
    const pr = r.projects.find((x) => x.slug === st.slug);
    if (pr) st.place = { ...st.place, ...pr.place };
    draw();
  }
  root.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'd' && st.sel) { e.preventDefault(); act(W.duplicate, 'Duplicated'); }
    else if ((k === 'delete' || k === 'backspace') && st.sel) { e.preventDefault(); act(W.remove, 'Deleted. Ctrl+Z brings it back.'); }
    else if (e.altKey && (k === 'arrowup' || k === 'arrowdown') && st.sel) { e.preventDefault(); act((pg, id) => W.move(pg, id, k === 'arrowup' ? -1 : 1)); }
  });
  root.tabIndex = -1;
  root.append(top, el('div', { class: 'g-wa-cols' }, left, mid, right));
  new MutationObserver(() => { if (!root.hidden && !st.loaded) load(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  if (!root.hidden) load();

  ui.webapp = { state: () => st, load, refresh, add, undo, redo, ship, rollback, select: (id) => { st.sel = id; draw(); }, tab: (t) => { st.tab = t; drawRight(); }, bp: (b) => { st.bp = b; draw(); }, target: (t, host) => { st.place.target = t; if (host !== undefined) st.place.host = host; drawBottom(); }, closeDeploy: () => { st.dep = null; drawDep(); drawBottom(); } };
  ui.addCommand({ label: 'Web app builder', icon: 'grid', run: () => ui.showWorkspace('webapp') });
})();

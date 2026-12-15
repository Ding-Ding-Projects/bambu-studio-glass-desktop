// The Ink map: one page shows every Ink of this project, which Ink Dispenser tray feeds it and
// which objects on this plate print with it, drawn as coloured wires. Anything that stops the
// plate printing is named in plain words with the buttons that put it right. The Inks themselves
// live in preparepanel.js and the objects in plate.js; this page keeps no copy of its own.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const P = window.BsgPrepare;
  const el = Kit.el;
  const root = $('ws-inkmap');
  let focus = 0;           // the Ink whose wires stand out, or 0 for all
  let last = null;         // what the wires were last drawn from, to draw them again on a resize

  const btn = (props, iconName, label, cls = 'is-tonal') =>
    el('button', { type: 'button', class: `g-btn ${cls}`, ...props }, Kit.icon(iconName, 18), label);
  const badge = (k, size = '') => el('span', { class: `g-ink${size ? ` is-${size}` : ''}${k.dark ? ' is-dark' : ''}`, style: { '--c': k.colour || '#888' }, 'aria-hidden': 'true', text: String(k.slot) });
  const typeTag = (type) => (type ? el('span', { class: `g-itype is-${P.typeKind(type) || 'other'}`, text: type }) : null);

  // ---------- The page ----------
  const head = el('header', { class: 'g-card g-im-head', dataset: { g: 'card' } },
    el('span', { class: 'g-im-headic' }, Kit.icon('branch', 26)),
    el('div', { class: 'g-im-title' }, el('h1', { text: 'Ink map' }),
      el('p', { class: 'g-cap', text: 'Every Ink of this project: the tray that feeds it and the objects that print with it. Anything wrong is fixed right here.' })),
    el('span', { class: 'g-spacer' }),
    btn({ id: 'im-back', onclick: () => ui.showWorkspace('prepare') }, 'arrow', 'Back to Prepare', 'is-text'),
    btn({ id: 'im-sync', onclick: () => sync() }, 'refresh', 'Sync from Ink Dispenser'),
    btn({ id: 'im-slice', dataset: { g: 'cta' }, onclick: () => slice() }, 'layers', 'Slice this plate', 'is-filled'));
  const traysBox = el('div', { class: 'g-trays g-im-trays', id: 'im-trays' });
  const traysNote = el('p', { class: 'g-cap g-im-traynote', id: 'im-traynote' });
  const map = el('div', { class: 'g-im-map', id: 'im-map' });
  const wires = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  wires.setAttribute('class', 'g-im-wires');
  wires.setAttribute('aria-hidden', 'true');
  const cols = [el('div', { class: 'g-im-col', role: 'list', 'aria-label': 'Ink Dispenser trays' }),
    el('div', { class: 'g-im-col is-inks', role: 'list', 'aria-label': 'Inks of this project' }),
    el('div', { class: 'g-im-col', role: 'list', 'aria-label': 'Objects on this plate' })];
  map.append(wires, ...cols);
  const fixBox = el('div', { class: 'g-im-fixes', id: 'im-fixes' });
  const checkBox = el('div', { class: 'g-im-checks', id: 'im-checks' });
  const card = (iconName, title, sub, ...kids) => el('section', { class: 'g-card g-im-card', dataset: { g: 'card' } },
    el('div', { class: 'g-card-head' }, el('span', { class: 'g-im-cardic' }, Kit.icon(iconName, 20)), el('h2', { text: title }), sub ? el('small', { class: 'g-cap', text: sub }) : null), ...kids);
  const fixTitle = el('h2', { text: 'Things to fix' });
  const fixCard = el('section', { class: 'g-card g-im-card', dataset: { g: 'card' } },
    el('div', { class: 'g-card-head' }, el('span', { class: 'g-im-cardic' }, Kit.icon('warn', 20)), fixTitle), fixBox);
  root.append(head, el('div', { class: 'g-im-scroll' },
    card('printer', 'In the Ink Dispenser', '', traysNote, traysBox),
    card('branch', 'Where every Ink goes', 'Trays on the left, this project\'s Inks in the middle, objects on the right. Click an Ink to follow its wires.', map),
    el('div', { class: 'g-im-two' }, fixCard, card('check', 'Checked for you', '', checkBox))));

  // ---------- What it reads ----------
  function reportingPrinter() {
    return (ui.device?.connectedPrinters?.() || []).find((p) => Array.isArray(p.status?.trays) && p.status.trays.length) || null;
  }
  function read() {
    const pp = ui.preparePanel;
    const data = pp?.inkMap ? pp.inkMap() : { full: false, inks: [], picked: 0, printer: '' };
    const printer = reportingPrinter();
    const Send = window.BsgSend;
    const disp = printer && Send?.dispenser ? Send.dispenser(printer.status.trays) : null;
    const trays = disp ? disp.rows.map((t) => ({ ...t, label: P.trayLabel(t) })) : null;
    const objects = ui.plate?.objectInks ? ui.plate.objectInks() : [];
    return { ...data, printer, disp, trays, objects };
  }

  // ---------- Drawing ----------
  function render() {
    if (root.hidden) return;
    const d = read();
    const report = P.inkMapReport({ inks: d.inks, trays: d.trays, objects: d.objects, nozzles: d.nozzles });
    const warnSlots = new Set(report.fixes.filter((f) => f.tone === 'warn').map((f) => f.slot));
    if (focus > d.inks.length) focus = 0;

    // Trays, as the board draws them: Ink rising to how much is left.
    traysBox.textContent = '';
    if (d.trays) {
      traysNote.textContent = `${d.printer.name || 'The printer'}: ${d.disp.note}`;
      d.trays.forEach((t, i) => {
        const used = d.inks.find((k) => k.tray && k.tray === t.label);
        traysBox.append(el('div', { class: 'g-tray' + (t.empty ? ' is-empty' : '') + (used ? ' is-on' : ''), role: 'listitem',
          style: { '--c': t.colour || '#888', '--lvl': `${t.empty ? 0 : t.remain ?? 60}%`, '--i': String(i) } },
        ...(t.empty ? [] : [el('span', { class: 'g-liq', 'aria-hidden': 'true' })]),
        el('div', { class: 'g-tray-top' }, used ? badge(used) : el('span', { class: 'g-ink is-empty', 'aria-hidden': 'true', text: t.label }), t.empty ? el('span', { class: 'g-chip is-warn', text: 'Empty' }) : typeTag(t.type)),
        el('div', { class: 'g-tray-bot' }, el('b', { text: t.label === 'Ext' ? 'Outside spool' : `Ink Dispenser ${t.label}` }),
          el('small', { text: t.empty ? 'Load a spool or leave it' : [t.name, t.remain === null ? 'amount left not reported' : `${t.remain}% left`].join(', ') }))));
      });
    } else {
      traysNote.textContent = 'No printer has reported its Ink Dispenser yet. Sync reads it, or the Inks below come from the project and the printer preset.';
    }
    traysBox.append(el('button', { type: 'button', class: 'g-tray is-add', id: 'im-add', disabled: !d.full || d.inks.length >= 4,
      title: d.inks.length >= 4 ? 'This project already has four Inks' : 'Add an Ink to this project', onclick: () => addInk() },
    el('span', { class: 'g-im-addic' }, Kit.icon('plus', 22)), el('span', { text: 'Add an Ink to this project' })));

    // The map: three columns of nodes, joined by wires drawn once the nodes are laid out.
    for (const c of cols) c.textContent = '';
    const trayList = d.trays || [];
    trayList.forEach((t, i) => cols[0].append(el('div', { class: 'g-inode' + (t.empty ? ' is-empty' : ''), role: 'listitem', dataset: { tray: t.label }, style: { '--i': String(i) } },
      el('span', { class: 'g-im-swatch', style: { background: t.empty ? 'transparent' : t.colour || '#888' } }),
      el('span', { class: 'g-inode-k' }, el('b', { text: t.label === 'Ext' ? 'Outside spool' : `Ink Dispenser ${t.label}` }), el('small', { text: t.empty ? 'Empty slot' : t.title })))));
    if (!trayList.length) cols[0].append(el('div', { class: 'g-inode is-empty g-im-notray', role: 'listitem' }, Kit.icon('printer', 20),
      el('span', { class: 'g-inode-k' }, el('b', { text: 'Trays not read yet' }), el('small', { text: 'Sync from Ink Dispenser fills this column' }))));
    d.inks.forEach((k, i) => cols[1].append(el('button', { type: 'button', class: 'g-inode g-im-ink' + (warnSlots.has(k.slot) ? ' is-warn' : '') + (focus === k.slot ? ' is-focus' : ''),
      role: 'listitem', 'aria-pressed': String(focus === k.slot), dataset: { ink: String(k.slot), tray: k.tray || '' }, style: { '--i': String(i + 4) },
      title: `Ink ${k.slot}, ${k.name}. ${k.origin}.`, onclick: () => { focus = focus === k.slot ? 0 : k.slot; render(); } },
    badge(k), el('span', { class: 'g-inode-k' }, el('b', { text: `Ink ${k.slot} ${k.short}` }), el('small', { text: k.origin })), typeTag(k.type))));
    if (!d.objects.length) cols[2].append(el('div', { class: 'g-inode is-empty', role: 'listitem' }, Kit.icon('cube', 20),
      el('span', { class: 'g-inode-k' }, el('b', { text: 'No objects yet' }), el('small', { text: 'Add a model in Prepare to see its Ink here' }))));
    d.objects.forEach((o, i) => {
      const used = o.inks.map((n) => d.inks[n - 1]).filter(Boolean);
      const line = used.length ? (used.length === 1 ? `Prints with Ink ${used[0].slot}` : `Ink ${used[0].slot}, painted with Ink ${used.slice(1).map((k) => k.slot).join(' and ')}`) : 'Prints with Ink 1';
      cols[2].append(el('div', { class: 'g-inode g-im-obj' + (o.inks.some((n) => warnSlots.has(n)) ? ' is-warn' : ''), role: 'listitem', dataset: { inks: o.inks.join(',') }, style: { '--i': String(i + 8) } },
        Kit.icon('cube', 20), el('span', { class: 'g-inode-k' }, el('b', { text: o.name, title: o.name }), el('small', { text: line })),
        el('span', { class: 'g-im-objinks' }, ...used.map((k) => badge(k, 'sm')))));
    });
    map.classList.toggle('is-focus', focus > 0);
    for (const n of map.querySelectorAll('.g-inode')) {
      const inks = n.dataset.ink ? [Number(n.dataset.ink)] : n.dataset.inks ? n.dataset.inks.split(',').map(Number) : d.inks.filter((k) => k.tray && k.tray === n.dataset.tray).map((k) => k.slot);
      n.classList.toggle('is-lit', focus > 0 && inks.includes(focus));
    }
    last = { d, warnSlots };
    redraw();

    // Things to fix, each with the buttons that put it right.
    fixBox.textContent = '';
    const warns = report.fixes.filter((f) => f.tone === 'warn').length;
    fixTitle.textContent = !report.fixes.length ? 'Nothing to fix' : warns === 1 ? 'One thing to fix' : warns ? `${warns} things to fix` : 'Worth a look';
    if (!report.fixes.length) fixBox.append(el('div', { class: 'g-fix is-ok' }, el('span', { class: 'g-fix-tag', text: 'Ready' }),
      el('p', { text: d.objects.length ? 'Every Ink has a home and every object has an Ink. Slice this plate when you are ready.' : 'Add a model in Prepare, and its Ink shows up here.' })));
    for (const f of report.fixes) {
      const k = d.inks[f.slot - 1];
      const target = f.into ? d.inks[f.into - 1] : null;
      const acts = f.actions.map((a) => (a === 'use' && target ? btn({ title: `Moves what prints with Ink ${f.slot} onto Ink ${target.slot}, then takes Ink ${f.slot} out`, onclick: () => removeInk(f.slot, f.into) }, 'arrow', `Use Ink ${target.slot} instead`, 'is-tonal is-small')
        : a === 'sync' ? btn({ onclick: () => sync() }, 'refresh', 'Sync from Ink Dispenser', 'is-text is-small')
        : a === 'nozzle' ? btn({ onclick: () => { ui.showWorkspace('prepare'); requestAnimationFrame(() => $('nozzle-check')?.scrollIntoView({ block: 'center', behavior: 'smooth' })); } }, 'wrench', 'Choose in Prepare', 'is-tonal is-small')
        : a === 'remove' ? btn({ disabled: d.inks.length < 2, onclick: () => removeInk(f.slot, 0) }, 'trash', `Remove Ink ${f.slot}`, 'is-danger is-small') : null)).filter(Boolean);
      fixBox.append(el('div', { class: 'g-fix' + (f.tone === 'info' ? ' is-info' : ''), dataset: { slot: String(f.slot) } },
        k ? badge(k) : el('span', { class: 'g-fix-tag', text: 'Fix' }),
        el('div', { class: 'g-im-fixbody' }, el('p', { text: f.text }), el('span', { class: 'g-why' + (f.tone === 'warn' ? ' is-warn' : ''), text: k ? `${f.why}. ${k.origin}` : f.why }),
          el('div', { class: 'g-im-fixacts' }, ...acts))));
    }

    // Checked for you: what passed, what did not, and what could not be checked yet.
    checkBox.textContent = '';
    for (const c of report.checks) {
      checkBox.append(el('div', { class: 'g-im-check' }, Kit.icon(c.ok ? 'check' : c.ok === null ? 'info' : 'warn', 20),
        el('span', { class: 'g-inode-k' }, el('b', { text: c.label }), el('small', { text: c.detail })),
        el('span', { class: `g-chip ${c.ok ? 'is-ok' : c.ok === null ? '' : 'is-warn'}`, text: c.ok ? 'OK' : c.ok === null ? 'Nothing yet' : 'Check' })));
    }
    $('im-sync').disabled = !d.full;
  }

  // Wires: tray to the Ink it feeds, and Ink to each object that prints with it.
  function drawWires(d, warnSlots) {
    wires.textContent = '';
    const box = map.getBoundingClientRect();
    if (!box.width || getComputedStyle(wires).display === 'none') return;
    wires.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    const at = (n, side) => { const r = n.getBoundingClientRect(); return [side === 'r' ? r.right - box.left : r.left - box.left, r.top + r.height / 2 - box.top]; };
    // A dark Ink's wire is lifted toward white, so it still shows on the dark glass.
    const path = ([x1, y1], [x2, y2], ink, slot, bad) => {
      const colour = ink.dark ? `color-mix(in srgb, ${ink.colour || '#888'} 55%, #fff)` : ink.colour;
      const mid = (x1 + x2) / 2;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
      p.setAttribute('stroke', bad ? 'var(--warn)' : colour || 'var(--acc2)');
      p.style.color = bad ? 'var(--warn)' : colour || 'var(--acc2)';
      p.setAttribute('class', (bad ? 'is-bad' : '') + (focus && focus !== slot ? ' is-dim' : ''));
      wires.append(p);
    };
    for (const k of d.inks) {
      const node = cols[1].querySelector(`[data-ink="${k.slot}"]`);
      if (!node) continue;
      const tray = k.tray ? [...cols[0].querySelectorAll('[data-tray]')].find((n) => n.dataset.tray === k.tray) : null;
      if (tray) path(at(tray, 'r'), at(node, 'l'), k, k.slot, warnSlots.has(k.slot));
      for (const o of cols[2].querySelectorAll('[data-inks]')) {
        if (o.dataset.inks.split(',').map(Number).includes(k.slot)) path(at(node, 'r'), at(o, 'l'), k, k.slot, warnSlots.has(k.slot));
      }
    }
  }
  // Nodes fly in, so the wires are drawn again once they land, and on every resize.
  let frame = 0;
  function redraw() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { if (!root.hidden && last) drawWires(last.d, last.warnSlots); });
  }
  new ResizeObserver(redraw).observe(map);
  map.addEventListener('animationend', (e) => { if (e.target.classList.contains('g-inode')) redraw(); });

  // ---------- Actions: each one is Prepare's own, so nothing is done twice ----------
  function sync() {
    if (!ui.preparePanel?.syncInks) return;
    ui.preparePanel.syncInks();
    setTimeout(render, 600);
    setTimeout(render, 9000);
  }
  async function removeInk(n, into) {
    if (!ui.preparePanel?.removeInk) return;
    const ok = await ui.preparePanel.removeInk(n, into);
    if (ok && focus === n) focus = 0;
    render();
  }
  function addInk() {
    ui.showWorkspace('prepare');
    document.querySelector('#ink-slots .g-prep-slot.is-add')?.click();
  }
  function slice() {
    ui.showWorkspace('prepare');
    const b = $('btn-slice');
    if (b && !b.disabled) b.click();
    else Kit.toast('Add a model to the plate first, then slice it.', { tone: 'warn' });
  }

  // ---------- Wiring ----------
  ui.onShow('inkmap', () => { focus = 0; render(); });
  for (const ev of ['bsg:printers', 'bsg:inkcolours', 'bsg:presets']) document.addEventListener(ev, () => render());
  ui.ready.then(() => { ui.prepareSettings?.onChange(() => render()); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden && ![...document.querySelectorAll('.g-pop, .g-scrim, .g-alarm, dialog[open]')].some((n) => n.checkVisibility())) ui.showWorkspace('prepare'); });
  $('btn-ink-map')?.addEventListener('click', () => ui.showWorkspace('inkmap'));
  ui.addCommand({ label: 'Open the Ink map', run: () => ui.showWorkspace('inkmap') });
  ui.inkMap = { render, open: () => ui.showWorkspace('inkmap') };
})();

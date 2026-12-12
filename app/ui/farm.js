// Multi-device workspace: every printer on this network side by side, with bulk actions and the queue.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const F = window.BsgFarm;
  const api = window.bsg.printers;
  const el = Kit.el;

  const sel = new Set();
  let view = 'tiles';
  let shownRows = [];
  let busy = false;
  const seen = new Set();   // tiles already shown, so only new ones play the entrance

  const search = Kit.search({ label: 'printers', placeholder: 'Search printers and jobs', onChange: render });
  $('farm-search').append(search.el);

  function fillSelect(node, values, keep) {
    const was = keep && values.includes(node.value) ? node.value : values[0];
    node.textContent = '';
    for (const v of values) node.append(el('option', { value: v, text: v }));
    node.value = was;
  }
  fillSelect($('farm-state'), ['All states', ...F.STATES]);
  fillSelect($('farm-model'), ['All models']);
  Kit.enhance($('ws-farm'));
  $('farm-state').addEventListener('change', render);
  $('farm-model').addEventListener('change', render);

  function setView(v) {
    view = v;
    $('farm-tiles').setAttribute('aria-pressed', String(v === 'tiles'));
    $('farm-list').setAttribute('aria-pressed', String(v === 'list'));
    render();
  }
  $('farm-tiles').addEventListener('click', () => setView('tiles'));
  $('farm-list').addEventListener('click', () => setView('list'));

  function all() { const p = ui.printers ? ui.printers() : { list: [], connected: [] }; return F.rows(p.list, p.connected); }
  function picked() { return all().filter((r) => sel.has(r.id)); }
  const openDevice = (id) => { ui.showWorkspace('device'); if (ui.device) ui.device.select(id); };
  const flip = (id) => { if (sel.has(id)) sel.delete(id); else sel.add(id); render(); };

  function tile(r, i) {
    const on = sel.has(r.id);
    const fresh = !seen.has(r.id); seen.add(r.id);
    const t = el('article', { class: `g-card g-farm-tile is-${r.tone || 'plain'}${on ? ' is-sel' : ''}${r.connected ? '' : ' is-off'}${fresh ? ' is-new' : ''}`, role: 'listitem', 'data-g': 'card', 'aria-label': `${r.name}, ${r.state}` },
      el('div', { class: 'g-farm-tile-head' },
        el('button', { class: 'g-farm-check', type: 'button', role: 'checkbox', 'aria-checked': String(on), 'aria-label': `Select ${r.name}`, onclick: () => flip(r.id) }, on ? Kit.icon('check', 16) : null),
        el('div', { class: 'g-farm-name' }, el('b', { text: r.name }), el('span', { class: 'g-cap', text: `${r.model}, ${r.host}` })),
        el('span', { class: 'g-chip' + (r.tone ? ` is-${r.tone}` : ''), text: r.state })),
      el('div', { class: 'g-farm-job' },
        r.connected
          ? el('span', { class: 'g-farm-part', 'aria-hidden': 'true' }, el('i', { style: { height: `${r.state === 'Finished' ? 100 : r.pct || 0}%` } }))
          : el('span', { class: 'g-farm-part is-off', 'aria-hidden': 'true' }, Kit.icon('plug', 20)),
        el('div', { class: 'g-farm-jobtext' },
          el('b', { text: r.job || ' ' }),
          el('span', { class: 'g-cap', text: [r.pct !== null ? `${r.pct}%` : '', r.leftText].filter(Boolean).join(', ') || r.temps || ' ' }),
          r.pct !== null ? el('div', { class: 'g-progress' + (r.state === 'Printing' ? ' is-busy' : ''), 'aria-label': `${r.pct}% done` }, el('div', { style: { width: `${r.pct}%` } })) : null,
          r.pct !== null && r.temps ? el('span', { class: 'g-cap', text: r.temps }) : null)),
      el('div', { class: 'g-farm-tile-foot' },
        r.connected ? null : el('button', { class: 'g-btn is-tonal', type: 'button', onclick: async (e) => { e.currentTarget.disabled = true; await ui.device.connect(r.id); render(); } }, Kit.icon('plug', 18), 'Connect'),
        el('span', { class: 'g-spacer' }),
        el('button', { class: 'g-btn is-text', type: 'button', 'aria-label': `Open ${r.name} in Device`, onclick: () => openDevice(r.id) }, Kit.icon('printer', 18), 'Open in Device')));
    t.style.setProperty('--i', String(i));
    return t;
  }

  function line(r) {
    const on = sel.has(r.id);
    return el('tr', { class: on ? 'is-sel' : '' },
      el('td', {}, el('button', { class: 'g-farm-check', type: 'button', role: 'checkbox', 'aria-checked': String(on), 'aria-label': `Select ${r.name}`, onclick: () => flip(r.id) }, on ? Kit.icon('check', 16) : null)),
      el('td', {}, el('b', { text: r.name }), el('div', { class: 'g-cap', text: r.model })),
      el('td', {}, el('span', { class: 'g-chip' + (r.tone ? ` is-${r.tone}` : ''), text: r.state })),
      el('td', { text: r.job }),
      el('td', { text: r.pct === null ? '' : `${r.pct}%` }),
      el('td', { text: r.leftText }),
      el('td', {}, el('button', { class: 'g-btn is-text', type: 'button', 'aria-label': `Open ${r.name} in Device`, onclick: () => openDevice(r.id) }, Kit.icon('printer', 18), 'Open')));
  }

  function render() {
    const rows = all();
    for (const id of [...sel]) if (!rows.some((r) => r.id === id)) sel.delete(id);
    fillSelect($('farm-model'), F.modelsIn(rows), true);
    $('farm-summary').textContent = F.summary(rows);
    const m = search.matcher();
    shownRows = F.filter(rows, { state: $('farm-state').value, model: $('farm-model').value, test: (s) => m.test(s) });
    $('farm-count').textContent = rows.length ? `${shownRows.length} of ${rows.length} shown` : '';
    const grid = $('farm-grid'); grid.textContent = '';
    const body = $('farm-rows'); body.textContent = '';
    grid.hidden = view !== 'tiles' || !shownRows.length;
    $('farm-table').hidden = view !== 'list' || !shownRows.length;
    if (view === 'tiles') shownRows.forEach((r, i) => grid.append(tile(r, i)));
    else for (const r of shownRows) body.append(line(r));
    $('farm-none').hidden = shownRows.length > 0;
    $('farm-none-text').textContent = rows.length ? 'No printer matches this search and these filters.' : 'No printers yet. Printers you add on Device show here side by side.';
    $('farm-add').hidden = rows.length > 0;

    const chosen = picked();
    const b = F.bulk(chosen);
    $('farm-sel').textContent = `${chosen.length} selected`;
    const allOn = shownRows.length > 0 && shownRows.every((r) => sel.has(r.id));
    $('farm-all-label').textContent = allOn ? 'Clear the selection' : 'Select all shown';
    $('farm-all').disabled = !shownRows.length;
    $('farm-pause').disabled = busy || !b.pause.length;
    $('farm-resume').disabled = busy || !b.resume.length;
    const plate = ui.gcodePath ? ui.gcodePath() : null;
    $('farm-send').disabled = busy || !plate || !b.send.length;
    $('farm-send-label').textContent = b.send.length ? `Send plate to ${b.send.length}` : 'Send plate';
    $('farm-send').title = plate ? '' : 'Slice a plate in Prepare first.';
  }

  $('farm-all').addEventListener('click', () => {
    const allOn = shownRows.every((r) => sel.has(r.id));
    for (const r of shownRows) { if (allOn) sel.delete(r.id); else sel.add(r.id); }
    render();
  });

  async function each(list, kind) {
    let ok = 0;
    for (const r of list) { const res = await api.command(r.id, kind); if (res.ok) ok++; else ui.toast(`${r.name}: ${res.error}`, { error: true }); }
    return ok;
  }
  $('farm-pause').addEventListener('click', async () => {
    const list = F.bulk(picked()).pause;
    const yes = await Kit.confirm({ title: `Pause ${list.length} ${list.length === 1 ? 'printer' : 'printers'}?`, body: `${list.map((r) => r.name).join(', ')}. Each one parks its nozzle and waits until you resume it.`, confirmLabel: 'Pause selected' });
    if (!yes) return;
    busy = true; render();
    const ok = await each(list, 'pause');
    busy = false; render();
    if (ok) ui.toast(`Paused ${ok} ${ok === 1 ? 'printer' : 'printers'}.`);
  });
  $('farm-resume').addEventListener('click', async () => {
    const list = F.bulk(picked()).resume;
    busy = true; render();
    const ok = await each(list, 'resume');
    busy = false; render();
    if (ok) ui.toast(`Resumed ${ok} ${ok === 1 ? 'printer' : 'printers'}.`);
  });

  // Sends the sliced plate to each selected printer that is free, one at a time.
  $('farm-send').addEventListener('click', async () => {
    const path = ui.gcodePath(); if (!path) return;
    const { send, busy: skip } = F.bulk(picked());
    const name = window.BsgSend ? window.BsgSend.jobNameFrom(path) : 'plate';
    const walls = ui.gcodeFrom && ui.gcodeFrom() === 'walls-only';
    const yes = await Kit.confirm({
      title: `Send the plate to ${send.length} ${send.length === 1 ? 'printer' : 'printers'}?`,
      body: [`${name} goes to ${send.map((r) => r.name).join(', ')}, one printer at a time, and each starts printing when its upload finishes.`,
        skip.length ? `Skipped because they are busy: ${skip.map((r) => r.name).join(', ')}.` : '',
        walls ? 'This G-code comes from the built-in walls-only slicer and has no printer start sequence.' : ''].filter(Boolean).join(' '),
      confirmLabel: `Send to ${send.length}`,
    });
    if (!yes) return;
    busy = true; render();
    let done = 0;
    for (const r of send) {
      if (!(await ui.device.connect(r.id))) continue;
      await new Promise((res) => setTimeout(res, 1200));   // the first report after connecting says whether it is free
      const now = F.rows(ui.printers().list, ui.printers().connected).find((x) => x.id === r.id);
      if (now && !now.canSend) { ui.toast(`${r.name} is ${now.state.toLowerCase()}, so it was skipped.`, { tone: 'warn' }); continue; }
      ui.toast(`Sending to ${r.name}...`);
      const res = await api.send(r.id, path, { start: true, name });
      if (res.ok) { done++; ui.problems.resolve('send-failed', r.id); }
      else ui.problems.report('send-failed', { key: r.id, printerId: r.id, name: r.name, file: name, error: res.error });
    }
    busy = false; render();
    if (done) { ui.toast(`Sent ${name} to ${done} ${done === 1 ? 'printer' : 'printers'}.`); Kit.celebrate(); }
  });

  $('farm-add').addEventListener('click', () => { ui.showWorkspace('device'); const f = $('pf-name'); if (f) f.focus(); });
  $('farm-q-setup').addEventListener('click', () => { ui.showWorkspace('device'); const c = $('card-door-monitor'); if (c) c.scrollIntoView({ block: 'center' }); });
  $('farm-q-open').addEventListener('click', () => window.bsg.monitor.open());

  async function renderQueue() {
    const mon = window.bsg.monitor;
    let info = null; try { info = await mon.info(); } catch { info = null; }
    const configured = !!(info && info.configured);
    $('farm-q-open').hidden = !configured;
    $('farm-q-setup').hidden = configured;
    if (!configured) {
      $('farm-q-chip').textContent = 'Not set up'; $('farm-q-chip').className = 'g-chip';
      $('farm-q-line').textContent = 'The queue lives in the door monitor, which hands each job to the printer when the plate is clear. Set it up on Device to queue plates from here and from Send print.';
      return;
    }
    let st = null; try { st = await mon.state(); } catch { st = null; }
    if (!st || !st.ok) {
      $('farm-q-chip').textContent = 'Unknown'; $('farm-q-chip').className = 'g-chip is-warn';
      $('farm-q-line').textContent = 'The door monitor did not answer, so the queue cannot be shown.';
      return;
    }
    const q = st.state.queue || {};
    $('farm-q-chip').textContent = q.waiting ? `${q.waiting} ${q.waiting === 1 ? 'job' : 'jobs'}` : q.active ? 'Printing' : 'Empty';
    $('farm-q-chip').className = 'g-chip' + (q.waiting || q.active ? ' is-ok' : '');
    const parts = [];
    if (q.active) parts.push(`Printing ${q.active.name}, plate ${q.active.plate}.`);
    if (q.next) parts.push(`Next: ${q.next.name}, plate ${q.next.plate}.`);
    if (q.paused) parts.push('The queue is paused.');
    $('farm-q-line').textContent = parts.join(' ') || 'Nothing is waiting.';
  }

  document.addEventListener('bsg:printers', () => { if (!$('ws-farm').hidden) render(); });
  ui.onShow('farm', () => { render(); renderQueue(); });
  ui.addCommand({ label: 'Pause every printing printer', run: () => { ui.showWorkspace('farm'); sel.clear(); for (const r of all()) if (r.canPause) sel.add(r.id); render(); $('farm-pause').click(); } });
  render();
})();

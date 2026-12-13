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
  // Moments: a print that just finished plays a burst once; a printer that needs attention pulses red
  // and shakes once when it stops. preview holds a moment played by hand from Preview the moments.
  const lastState = new Map();
  const finishedAt = new Map();
  const shook = new Set();
  let preview = null;   // { id, kind: 'finish' | 'jam' }
  const FINISH_MS = 6000;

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

  // The little print volume on each tile: the part grows with the progress, tinted by the state.
  function scene(r) {
    const box = el('div', { class: 'g-farm-scene', 'aria-hidden': r.connected ? 'true' : undefined });
    if (!r.connected) box.append(el('span', { class: 'g-farm-scene-note' }, Kit.icon('plug', 22), el('b', { text: 'Not reachable' }),
      el('button', { class: 'g-btn is-tonal g-farm-connect', type: 'button', 'aria-label': `Connect ${r.name}`, onclick: async (e) => { e.currentTarget.disabled = true; await ui.device.connect(r.id); render(); } }, Kit.icon('plug', 16), 'Connect')));
    else if (r.pct === null) box.append(el('span', { class: 'g-farm-scene-note' }, Kit.icon('cube', 22), el('b', { text: r.state === 'Needs attention' ? 'Check the printer' : 'Plate clear' })));
    else {
      const h = Math.max(6, Math.round((r.state === 'Finished' ? 100 : r.pct) * 0.8));
      const part = el('i', { class: 'g-farm-block' }); part.style.setProperty('--h', `${h}%`);
      const head = el('i', { class: 'g-farm-head-nozzle' }); head.style.setProperty('--h', `${h}%`);
      box.append(part);
      if (r.state === 'Printing' || r.state === 'Preparing') box.append(head);
    }
    box.append(el('i', { class: 'g-farm-plate' }));
    return box;
  }

  function momentOf(r) {
    if (preview && preview.id === r.id) return preview.kind;
    const before = lastState.get(r.id);
    lastState.set(r.id, r.state);
    if (r.state === 'Finished' && before && before !== 'Finished') finishedAt.set(r.id, Date.now());
    if (r.state !== 'Finished') finishedAt.delete(r.id);
    if (r.state === 'Needs attention') return 'jam';
    shook.delete(r.id);
    return finishedAt.has(r.id) && Date.now() - finishedAt.get(r.id) < FINISH_MS ? 'finish' : null;
  }
  function momentLayer(kind) {
    if (kind === 'finish') return el('span', { class: 'g-farm-win', 'aria-hidden': 'true' },
      el('i', { class: 'g-farm-ring' }), el('i', { class: 'g-farm-ring is-b' }), el('i', { class: 'g-farm-ring is-c' }),
      el('span', { class: 'g-farm-winbadge' }, Kit.icon('check', 28)));
    return el('span', { class: 'g-farm-alarm', 'aria-hidden': 'true' }, el('span', { class: 'g-farm-alarmbadge' }, Kit.icon('warn', 18)));
  }

  // While a moment is previewed, its tile shows the state the moment belongs to.
  function asPreviewed(r) {
    if (!preview || preview.id !== r.id) return r;
    return preview.kind === 'finish'
      ? { ...r, state: 'Finished', tone: 'ok', pct: 100, leftText: 'Done' }
      : { ...r, state: 'Needs attention', tone: 'danger', pct: r.pct === null ? 40 : r.pct, leftText: 'Stopped' };
  }

  function tile(row, i) {
    const moment = momentOf(row);
    const r = asPreviewed(row);
    const shake = moment === 'jam' && !shook.has(r.id);
    if (shake) shook.add(r.id);
    const on = sel.has(r.id);
    const fresh = !seen.has(r.id); seen.add(r.id);
    const big = r.pct === null ? 0 : (r.state === 'Finished' ? 100 : r.pct);
    const after = r.leftText ? r.leftText.replace(' left', '') : !r.connected ? 'No contact' : r.state === 'Needs attention' ? 'Stopped' : r.state === 'Finished' ? 'Done' : r.state === 'Paused' ? 'Paused' : 'Free';
    const jobLine = r.pct !== null ? r.job : !r.connected ? 'Not reachable' : r.state === 'Needs attention' ? 'Needs a look before the next plate' : 'Ready for the next plate';
    const tone = moment === 'jam' ? 'danger' : moment === 'finish' ? 'ok' : r.tone || 'plain';
    const momentCls = moment ? ` is-m-${moment}${shake ? ' is-shake' : ''}` : '';
    const stage = scene(r);
    if (moment) stage.append(momentLayer(moment));
    const t = el('article', { class: `g-card g-farm-tile is-${tone}${on ? ' is-sel' : ''}${r.connected ? '' : ' is-off'}${fresh ? ' is-new' : ''}${momentCls}`, role: 'listitem', 'data-g': 'card', 'aria-label': `${r.name}, ${moment === 'jam' && preview ? 'jam preview' : moment === 'finish' && preview ? 'finish preview' : r.state}` },
      el('div', { class: 'g-farm-tile-head' },
        el('button', { class: 'g-farm-check', type: 'button', role: 'checkbox', 'aria-checked': String(on), 'aria-label': `Select ${r.name}`, onclick: () => flip(r.id) }, on ? Kit.icon('check', 20) : null),
        el('div', { class: 'g-farm-name', title: `${r.name}, ${r.model}${r.host ? `, ${r.host}` : ''}` }, el('b', { text: r.name }), el('small', { text: r.model }))),
      el('div', { class: 'g-farm-state' },
        el('span', { class: 'g-farm-statelabel' }, el('i', { class: 'g-farm-sdot' }), r.state),
        el('span', { class: 'g-farm-temps', title: r.temps || 'No reading', text: r.tempsShort })),
      stage,
      el('b', { class: 'g-farm-jobname', title: jobLine, text: jobLine }),
      el('div', { class: 'g-farm-pctrow' },
        el('span', { class: 'g-farm-pct', text: `${big}%` }),
        el('div', { class: 'g-progress' + (r.state === 'Printing' ? ' is-busy' : ''), 'aria-label': `${big}% done` }, el('div', { style: { width: `${big}%` } })),
        el('span', { class: 'g-farm-left', text: after })),
      el('div', { class: 'g-farm-tile-foot' },
        el('span', { class: 'g-farm-ink', title: r.ink ? `Ink: ${r.ink.name}` : 'No Ink reported' },
          (() => { const d = el('i', { class: 'g-farm-swatch' + (r.ink && r.ink.colour ? '' : ' is-none') }); if (r.ink && r.ink.colour) d.style.setProperty('--ink', r.ink.colour); return d; })(),
          el('span', { text: r.ink ? r.ink.name : 'No Ink reported' })),
        el('button', { class: 'g-ibtn g-farm-open', type: 'button', 'aria-label': `Open ${r.name} in Device`, title: 'Open in Device', onclick: () => openDevice(r.id) }, Kit.icon('arrow', 20))));
    t.style.setProperty('--i', String(i));
    return t;
  }

  // On small screens the visible labels repeat the semantic table headers.
  // Use the same English source strings so the wording service translates each only once.
  const field = (label, content) => el('td', {},
    el('span', { class: 'g-farm-field-label', 'aria-hidden': 'true', text: label }), content);

  function line(r) {
    const on = sel.has(r.id);
    return el('tr', { class: on ? 'is-sel' : '' },
      el('td', {}, el('button', { class: 'g-farm-check', type: 'button', role: 'checkbox', 'aria-checked': String(on), 'aria-label': `Select ${r.name}`, onclick: () => flip(r.id) }, on ? Kit.icon('check', 16) : null)),
      el('td', {}, el('b', { text: r.name }), el('div', { class: 'g-cap', text: r.model })),
      field('State', el('span', { class: 'g-chip' + (r.tone ? ` is-${r.tone}` : ''), text: r.state })),
      field('Job', el('span', { text: r.job })),
      field('Progress', el('span', { text: r.pct === null ? 'N/A' : `${r.pct}%` })),
      field('Time left', el('span', { text: r.leftText || 'N/A' })),
      el('td', {}, el('button', { class: 'g-btn is-text', type: 'button', 'aria-label': `Open ${r.name} in Device`, onclick: () => openDevice(r.id) }, Kit.icon('printer', 18), 'Open')));
  }

  function render() {
    const rows = all();
    for (const id of [...sel]) if (!rows.some((r) => r.id === id)) sel.delete(id);
    fillSelect($('farm-model'), F.modelsIn(rows), true);
    $('farm-summary').textContent = F.summary(rows);
    $('farm-dot').className = 'g-farm-dot' + (rows.some((r) => r.state === 'Needs attention') ? ' is-danger' : rows.some((r) => r.connected) ? ' is-ok' : '');
    const m = search.matcher();
    shownRows = F.filter(rows, { state: $('farm-state').value, model: $('farm-model').value, test: (s) => m.test(s) });
    // The count of tiles shown joins the summary only while a search or filter hides some.
    $('farm-count').textContent = rows.length && shownRows.length < rows.length ? ` ${shownRows.length} of ${rows.length} shown.` : '';
    const grid = $('farm-grid');
    const body = $('farm-rows');
    // Status arrives every second or so: rebuild only when what is shown changes, and let the
    // tiles rise in only on the first draw, so the page does not flash.
    const drawn = JSON.stringify([view, [...sel], shownRows.map((r) => { const { updatedAt, stateReportedAt, ...rest } = r; return rest; })]);
    const same = grid.dataset.drawn === drawn;
    if (grid.dataset.drawn) { grid.classList.add('is-live'); body.classList.add('is-live'); }
    grid.dataset.drawn = drawn;
    if (!same) { grid.textContent = ''; body.textContent = ''; }
    grid.hidden = view !== 'tiles' || !shownRows.length;
    $('farm-table').hidden = view !== 'list' || !shownRows.length;
    if (!same && view === 'tiles') shownRows.forEach((r, i) => grid.append(tile(r, i)));
    else if (!same) for (const r of shownRows) body.append(line(r));
    $('farm-none').hidden = shownRows.length > 0;
    $('farm-none-text').textContent = rows.length ? 'No printer matches this search and these filters.' : 'No printers yet. Printers you add on Device show here side by side.';
    $('farm-add').hidden = rows.length > 0;

    const chosen = picked();
    const b = F.bulk(chosen);
    $('farm-sel').textContent = `${chosen.length} selected`;
    const allOn = shownRows.length > 0 && shownRows.every((r) => sel.has(r.id));
    // The selection chip selects every printer shown, or clears the selection when all are picked.
    const allBtn = $('farm-all');
    allBtn.title = allOn ? 'Clear the selection' : 'Select all shown';
    allBtn.setAttribute('aria-label', `${chosen.length} selected. ${allBtn.title}`);
    allBtn.setAttribute('aria-pressed', String(allOn));
    allBtn.classList.toggle('is-some', chosen.length > 0);
    allBtn.disabled = !shownRows.length;
    $('farm-pause').disabled = busy || !b.pause.length;
    $('farm-resume').disabled = busy || !b.resume.length;
    const plate = ui.gcodePath ? ui.gcodePath() : null;
    $('farm-send').disabled = busy || !plate || !b.send.length;
    $('farm-send-label').textContent = b.send.length ? `Send plate to ${b.send.length}` : 'Send plate';
    $('farm-send').title = plate ? '' : 'Slice a plate in Prepare first.';
    renderMoments();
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
    const startupMode = ui.gcodeMode?.(path);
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
      const res = await api.send(r.id, path, { start: true, name, startupMode });
      if (res.ok) { done++; ui.problems.resolve('send-failed', r.id); }
      else ui.problems.report('send-failed', { key: r.id, printerId: r.id, name: r.name, file: name, error: res.error });
    }
    busy = false; render();
    if (done) { ui.toast(`Sent ${name} to ${done} ${done === 1 ? 'printer' : 'printers'}.`); Kit.celebrate(); }
  });

  $('farm-add').addEventListener('click', () => ui.device.openAdd());
  $('farm-q-setup').addEventListener('click', () => { ui.showWorkspace('device'); const c = $('card-door-monitor'); if (c) c.scrollIntoView({ block: 'center' }); });
  $('farm-q-open').addEventListener('click', () => window.bsg.monitor.open());

  let queueJobs = [];
  const qSearch = Kit.search({ label: 'queued jobs', placeholder: 'Search the queue', onChange: drawQueue });
  $('farm-q-search').append(qSearch.el);
  const STATE_WORD = { printing: 'Printing', sending: 'Sending', starting: 'Starting', waiting: 'Waiting', retrying: 'Trying again' };
  function drawQueue() {
    const list = $('farm-q-list'); list.textContent = '';
    const m = qSearch.matcher();
    const shown = queueJobs.filter((j) => m.test(`${j.name} plate ${j.plate} ${j.state}`));
    shown.forEach((j, i) => {
      const li = el('li', { class: 'g-farm-qrow' + (i === 0 && j.state !== 'waiting' && j.state !== 'retrying' ? ' is-active' : '') },
        el('span', { class: 'g-farm-qnum', text: String(queueJobs.indexOf(j) + 1) }),
        el('div', { class: 'g-farm-qtext' }, el('b', { text: `${j.name}, plate ${j.plate}` }), el('small', { text: STATE_WORD[j.state] || j.state })));
      li.style.setProperty('--i', String(i));
      list.append(li);
    });
    list.hidden = !shown.length;
    $('farm-q-search').hidden = queueJobs.length < 2;
    $('farm-q-empty').hidden = shown.length > 0;
    if (queueJobs.length && !shown.length) $('farm-q-line').textContent = 'No queued job matches this search.';
  }

  async function renderQueue() {
    const mon = window.bsg.monitor;
    let info = null; try { info = await mon.info(); } catch { info = null; }
    const configured = !!(info && info.configured);
    $('farm-q-open').hidden = !configured;
    $('farm-q-setup').hidden = configured;
    queueJobs = [];
    if (!configured) {
      $('farm-q-chip').textContent = 'Not set up'; $('farm-q-chip').className = 'g-chip';
      $('farm-q-line').textContent = 'The queue lives in the door monitor, which hands each job to the printer when the plate is clear. Set it up on Device to queue plates from here and from Send print.';
      drawQueue();
      return;
    }
    let st = null; try { st = await mon.state(); } catch { st = null; }
    if (!st || !st.ok) {
      $('farm-q-chip').textContent = 'Unknown'; $('farm-q-chip').className = 'g-chip is-warn';
      $('farm-q-line').textContent = 'The door monitor did not answer, so the queue cannot be shown.';
      drawQueue();
      return;
    }
    const q = st.state.queue || {};
    queueJobs = Array.isArray(q.list) ? q.list : [];
    const n = queueJobs.length;
    $('farm-q-chip').textContent = n ? `${n} ${n === 1 ? 'job' : 'jobs'}` : 'Empty';
    $('farm-q-chip').className = 'g-chip' + (n ? ' is-ok' : '');
    const parts = [];
    if (q.active) parts.push(`Printing ${q.active.name}, plate ${q.active.plate}.`);
    if (q.next) parts.push(`Next: ${q.next.name}, plate ${q.next.plate}.`);
    if (q.paused) parts.push('The queue is paused.');
    $('farm-q-line').textContent = parts.join(' ') || 'Nothing is waiting. Plates you queue from Send print show here.';
    drawQueue();
  }

  // ---------- Preview the moments ----------
  // Plays the finish or the jam on the first selected printer's tile, or the first one shown.
  function previewTarget() { return picked()[0] || shownRows[0] || null; }
  function play(kind) {
    const r = previewTarget();
    if (!r) return;
    preview = { id: r.id, kind };
    shook.delete(r.id);
    render();
  }
  function stopPreview() { if (!preview) return; preview = null; render(); }
  function renderMoments() {
    const r = previewTarget();
    $('farm-m-finish').disabled = !r;
    $('farm-m-jam').disabled = !r;
    $('farm-m-reset').disabled = !preview;
    const on = preview && all().find((x) => x.id === preview.id);
    $('farm-m-line').textContent = on
      ? `Showing ${preview.kind === 'finish' ? 'the finish' : 'a jam'} on ${on.name}'s tile. Nothing is sent to the printer.`
      : r
      ? `Plays the finish and the jam on ${r.name}'s tile here. Nothing is sent to the printer.`
      : 'Add a printer on Device to preview how a finish and a jam look here.';
  }
  $('farm-m-finish').addEventListener('click', () => play('finish'));
  $('farm-m-jam').addEventListener('click', () => play('jam'));
  $('farm-m-reset').addEventListener('click', stopPreview);

  document.addEventListener('bsg:printers', () => { if (!$('ws-farm').hidden) render(); });
  ui.onShow('farm', () => { render(); renderQueue(); });
  ui.addCommand({ label: 'Pause every printing printer', run: () => { ui.showWorkspace('farm'); sel.clear(); for (const r of all()) if (r.canPause) sel.add(r.id); render(); $('farm-pause').click(); } });
  render();
})();

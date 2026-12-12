// Device workspace: LAN printers (status, controls, send a file) and the Bambu account card.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const api = window.bsg.printers;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const Match = window.BsgMatch;
  let printers = [];
  let selected = null;
  const connected = new Set();
  const leaving = new Set();      // printers the person is disconnecting on purpose
  const lastState = new Map();    // the last state each printer reported, to spot a print that fails
  const ACTIVE = ['RUNNING', 'PREPARE', 'PAUSE'];
  const baseName = (p) => String(p).split(/[\\/]/).pop();
  const byId = (id) => printers.find((x) => x.id === id) || {};
  function clearProblems(id) { for (const k of ['printer-connect', 'printer-lost', 'printer-fault', 'send-failed']) ui.problems.resolve(k, id); }

  const STATE_TEXT = { OFFLINE: 'Offline', IDLE: 'Idle', PREPARE: 'Preparing', RUNNING: 'Printing', PAUSE: 'Paused', FINISH: 'Finished', FAILED: 'Failed', SLICING: 'Slicing' };
  const text = (s) => STATE_TEXT[s] || s || 'Unknown';
  const fmt = (v) => (v === undefined || Number.isNaN(v) ? '0' : Math.round(v));

  const search = Kit.search({ label: 'printers', placeholder: 'Search printers', onChange: renderList });
  $('printer-search').append(search.el);

  function changed() { document.dispatchEvent(new CustomEvent('bsg:printers')); }

  function renderList() {
    const ul = $('printer-list');
    ul.textContent = '';
    $('printer-empty').hidden = printers.length > 0;
    $('printer-search').hidden = printers.length === 0;
    const m = search.matcher();
    const shown = printers.filter((p) => m.test(`${p.name} ${p.host}`));
    $('printer-count').textContent = printers.length ? Match.countText(shown.length, printers.length) : '';
    for (const p of shown) {
      const on = connected.has(p.id);
      const dot = Kit.el('span', { class: 'g-dot' + (on ? ' is-on' : ''), title: on ? 'Connected' : 'Not connected' });
      const b = Kit.el('button', { type: 'button', 'aria-current': String(p.id === selected), onclick: () => { selected = p.id; renderList(); renderDetail(); } },
        Kit.el('span', { text: p.name }), dot);
      ul.append(Kit.el('li', {}, b));
    }
    if (printers.length && !shown.length) ul.append(Kit.el('li', { class: 'g-none', text: 'No printer matches this search.' }));
  }

  function renderDetail() {
    document.dispatchEvent(new CustomEvent('bsg:device-detail'));   // the door cards follow the chosen printer
    const p = printers.find((x) => x.id === selected);
    $('device-empty').hidden = !!p;
    $('device-detail').hidden = !p;
    if (!p) return;
    const s = p.status || {};
    const on = connected.has(p.id);
    $('d-name').textContent = `${p.name} (${p.host})`;
    const chip = $('d-state');
    chip.textContent = on ? text(s.state) : 'Offline';
    chip.className = 'g-chip' + (!on ? '' : s.state === 'FAILED' ? ' is-danger' : s.state === 'PAUSE' ? ' is-warn' : ' is-ok');
    $('d-connect-label').textContent = on ? 'Disconnect' : 'Connect';
    $('d-job').textContent = s.job || 'None';
    $('d-pct').textContent = `${fmt(s.percent)}%`;
    $('d-bar').style.width = `${Math.max(0, Math.min(100, s.percent || 0))}%`;
    $('d-layer').textContent = `${fmt(s.layer)} / ${fmt(s.totalLayers)}`;
    $('d-left').textContent = `${fmt(s.remainingMin)} min`;
    $('d-nozzle').textContent = `${fmt(s.nozzle)} / ${fmt(s.nozzleTarget)} °C`;
    $('d-bed').textContent = `${fmt(s.bed)} / ${fmt(s.bedTarget)} °C`;
    const printing = on && (s.state === 'RUNNING' || s.state === 'PREPARE');
    $('d-bar').parentElement.classList.toggle('is-busy', printing);
    $('d-pause').disabled = !printing;
    $('d-resume').disabled = !(on && s.state === 'PAUSE');
    $('d-stop').disabled = !(on && (printing || s.state === 'PAUSE'));
    $('d-light').disabled = !on;
    $('d-light').checked = !!s.light;
    $('d-send-plate').disabled = !on || !ui.gcodePath();
    $('d-send-file').disabled = !on;
  }

  async function refresh() {
    printers = await api.list();
    if (!printers.some((p) => p.id === selected)) selected = printers[0]?.id || null;
    renderList(); renderDetail(); changed();
  }

  $('printer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await api.add({ name: $('pf-name').value, host: $('pf-host').value, serial: $('pf-serial').value, accessCode: $('pf-code').value });
    if (!r.ok) { ui.toast(r.errors.join(' '), { error: true }); return; }
    $('printer-form').reset();
    selected = r.printer.id;
    await refresh();
    ui.toast(`${r.printer.name} added. Connect to see its status.`);
  });

  $('d-connect').addEventListener('click', async () => {
    const id = selected; if (!id) return;
    if (connected.has(id)) {
      leaving.add(id);
      await api.disconnect(id);
      connected.delete(id); leaving.delete(id); lastState.delete(id);
      renderList(); renderDetail(); changed(); return;
    }
    $('d-connect').disabled = true; $('d-state').textContent = 'Connecting';
    const r = await api.connect(id);
    $('d-connect').disabled = false;
    if (!r.ok) { ui.problems.report('printer-connect', { key: id, printerId: id, name: byId(id).name, host: byId(id).host, error: r.error }); renderDetail(); return; }
    ui.problems.resolve('printer-connect', id); ui.problems.resolve('printer-lost', id);
    connected.add(id); renderList(); renderDetail(); changed();
  });

  $('d-remove').addEventListener('click', async () => {
    const p = printers.find((x) => x.id === selected); if (!p) return;
    const yes = await Kit.confirmTwoKey({ title: `Remove ${p.name}?`, body: 'Its saved access code is deleted from this computer. The printer itself is not changed.', word: 'REMOVE', confirmLabel: 'Remove printer' });
    if (!yes) return;
    leaving.add(p.id);
    await api.remove(p.id); connected.delete(p.id); leaving.delete(p.id); lastState.delete(p.id); clearProblems(p.id);
    selected = null; await refresh();
    ui.toast(`${p.name} removed.`);
  });

  const command = async (kind, opts) => { const r = await api.command(selected, kind, opts); if (!r.ok) ui.toast(r.error, { error: true }); };
  $('d-pause').addEventListener('click', () => command('pause'));
  $('d-resume').addEventListener('click', () => command('resume'));
  $('d-stop').addEventListener('click', async () => {
    const yes = await Kit.confirmTwoKey({ title: 'Stop this print?', body: 'A stopped print cannot be resumed.', word: 'STOP', confirmLabel: 'Stop print' });
    if (yes) command('stop');
  });
  $('d-light').addEventListener('change', (e) => command('light', { on: e.target.checked }));

  async function send(path, { experimental }) {
    if (experimental) {
      const yes = await Kit.confirm({ title: 'Send this plate?', body: 'This G-code comes from the built-in walls-only slicer. It has no printer start sequence and may not print well.', confirmLabel: 'Send anyway' });
      if (!yes) return;
    }
    const start = $('d-start').checked;
    $('d-upload').textContent = 'Uploading';
    const id = selected;
    const r = await api.send(id, path, { start });
    $('d-upload').textContent = r.ok ? `${r.name} uploaded${start ? ' and started' : ''}.` : '';
    if (!r.ok) ui.problems.report('send-failed', { key: id, printerId: id, name: byId(id).name, file: baseName(path), error: r.error });
    else ui.problems.resolve('send-failed', id);
  }
  // Only G-code from the small walls-only engine gets the warning; the full engine and opened files do not.
  $('d-send-plate').addEventListener('click', () => send(ui.gcodePath(), { experimental: ui.gcodeFrom && ui.gcodeFrom() === 'walls-only' }));
  $('d-send-file').addEventListener('click', async () => { const p = await api.pickFile(); if (p) send(p, { experimental: false }); });

  api.onStatus(({ id, status }) => {
    const p = printers.find((x) => x.id === id); if (!p) return;
    p.status = status;
    const before = lastState.get(id);
    lastState.set(id, status.state);
    if (status.state === 'OFFLINE') {
      // A printer that drops off by itself is a problem; one the person disconnected is not.
      if (connected.has(id) && !leaving.has(id)) ui.problems.report('printer-lost', { key: id, printerId: id, name: p.name });
      connected.delete(id);
    } else if (status.state === 'FAILED') {
      // Only a print that was seen running and then failed raises the alarm, not an old failure the printer still shows.
      if (ACTIVE.includes(before)) ui.problems.report('printer-fault', { key: id, printerId: id, name: p.name, job: status.job, percent: status.percent, fault: status.error });
    } else if (before === 'FAILED') {
      ui.problems.resolve('printer-fault', id);
    }
    if (id === selected) renderDetail();
    renderList(); changed();
  });
  api.onError(({ error }) => ui.toast(error, { error: true }));
  api.onUpload(({ id, sent, total }) => { if (id === selected) $('d-upload').textContent = `Uploading ${Math.round((sent / total) * 100)}%`; });
  ui.onShow('device', renderDetail);

  // Shared with Home and Preferences.
  ui.printers = () => ({ list: printers, connected: [...connected] });
  ui.selectedPrinter = () => printers.find((x) => x.id === selected) || null;
  ui.selectPrinter = (id) => { selected = id; renderList(); renderDetail(); };
  ui.forgetPrinters = async () => {
    for (const p of [...printers]) { leaving.add(p.id); await api.remove(p.id); connected.delete(p.id); leaving.delete(p.id); lastState.delete(p.id); clearProblems(p.id); }
    selected = null;
    await refresh();
  };
  ui.addCommand({ label: 'Add a printer on your network', context: true, run: () => { ui.showWorkspace('device'); $('pf-name').focus(); } });

  refresh();
})();

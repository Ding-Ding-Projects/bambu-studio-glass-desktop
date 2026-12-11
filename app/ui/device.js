// Device workspace: LAN printers (status, controls, send a file) and the Bambu account card.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const api = window.bsg.printers;
  const ui = window.bsgUi;
  let printers = [];
  let selected = null;
  const connected = new Set();

  const STATE_TEXT = { OFFLINE: 'Offline', IDLE: 'Idle', PREPARE: 'Preparing', RUNNING: 'Printing', PAUSE: 'Paused', FINISH: 'Finished', FAILED: 'Failed', SLICING: 'Slicing' };
  const text = (s) => STATE_TEXT[s] || s || 'Unknown';
  const fmt = (v) => (v === undefined || Number.isNaN(v) ? '0' : Math.round(v));

  function renderList() {
    const ul = $('printer-list');
    ul.textContent = '';
    $('printer-empty').hidden = printers.length > 0;
    for (const p of printers) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-current', String(p.id === selected));
      const name = document.createElement('span'); name.textContent = p.name;
      const dot = document.createElement('span'); dot.className = 'bsg-dot' + (connected.has(p.id) ? ' is-on' : '');
      dot.title = connected.has(p.id) ? 'Connected' : 'Not connected';
      b.append(name, dot);
      b.addEventListener('click', () => { selected = p.id; renderList(); renderDetail(); });
      li.append(b); ul.append(li);
    }
  }

  function renderDetail() {
    const p = printers.find((x) => x.id === selected);
    $('device-empty').hidden = !!p;
    $('device-detail').hidden = !p;
    if (!p) return;
    const s = p.status || {};
    const on = connected.has(p.id);
    $('d-name').textContent = `${p.name} (${p.host})`;
    $('d-state').textContent = on ? text(s.state) : 'Offline';
    $('d-connect').textContent = on ? 'Disconnect' : 'Connect';
    $('d-job').textContent = s.job || 'None';
    $('d-pct').textContent = `${fmt(s.percent)}%`;
    $('d-bar').style.width = `${Math.max(0, Math.min(100, s.percent || 0))}%`;
    $('d-layer').textContent = `${fmt(s.layer)} / ${fmt(s.totalLayers)}`;
    $('d-left').textContent = `${fmt(s.remainingMin)} min`;
    $('d-nozzle').textContent = `${fmt(s.nozzle)} / ${fmt(s.nozzleTarget)} °C`;
    $('d-bed').textContent = `${fmt(s.bed)} / ${fmt(s.bedTarget)} °C`;
    const printing = on && (s.state === 'RUNNING' || s.state === 'PREPARE');
    $('d-pause').disabled = !printing;
    $('d-resume').disabled = !(on && s.state === 'PAUSE');
    $('d-stop').disabled = !(on && (printing || s.state === 'PAUSE'));
    $('d-light').disabled = !on;
    $('d-light').checked = !!s.light;
    $('d-send-plate').disabled = !on || !ui.gcodePath();
    $('d-send-file').disabled = !on;
  }

  async function refresh() { printers = await api.list(); if (!printers.some((p) => p.id === selected)) selected = printers[0]?.id || null; renderList(); renderDetail(); }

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
    if (connected.has(id)) { await api.disconnect(id); connected.delete(id); renderList(); renderDetail(); return; }
    $('d-connect').disabled = true; $('d-state').textContent = 'Connecting';
    const r = await api.connect(id);
    $('d-connect').disabled = false;
    if (!r.ok) { ui.toast(r.error, { error: true, ms: 9000 }); renderDetail(); return; }
    connected.add(id); renderList(); renderDetail();
  });

  $('d-remove').addEventListener('click', async () => {
    const p = printers.find((x) => x.id === selected); if (!p) return;
    if (!window.confirm(`Remove ${p.name}? Its saved access code is deleted from this computer.`)) return;
    await api.remove(p.id); connected.delete(p.id); selected = null; await refresh();
  });

  const command = async (kind, opts) => { const r = await api.command(selected, kind, opts); if (!r.ok) ui.toast(r.error, { error: true }); };
  $('d-pause').addEventListener('click', () => command('pause'));
  $('d-resume').addEventListener('click', () => command('resume'));
  $('d-stop').addEventListener('click', () => { if (window.confirm('Stop this print? It cannot be resumed.')) command('stop'); });
  $('d-light').addEventListener('change', (e) => command('light', { on: e.target.checked }));

  async function send(path, { experimental }) {
    if (experimental && !window.confirm('This G-code comes from the built-in walls-only slicer. It has no printer start sequence and may not print well. Send it anyway?')) return;
    const start = $('d-start').checked;
    $('d-upload').textContent = 'Uploading';
    const r = await api.send(selected, path, { start });
    $('d-upload').textContent = r.ok ? `${r.name} uploaded${start ? ' and started' : ''}.` : '';
    if (!r.ok) ui.toast(r.error, { error: true, ms: 9000 });
  }
  $('d-send-plate').addEventListener('click', () => send(ui.gcodePath(), { experimental: true }));
  $('d-send-file').addEventListener('click', async () => { const p = await api.pickFile(); if (p) send(p, { experimental: false }); });

  api.onStatus(({ id, status }) => {
    const p = printers.find((x) => x.id === id); if (!p) return;
    p.status = status;
    if (status.state === 'OFFLINE') connected.delete(id);
    if (id === selected) renderDetail();
    renderList();
  });
  api.onError(({ error }) => ui.toast(error, { error: true }));
  api.onUpload(({ id, sent, total }) => { if (id === selected) $('d-upload').textContent = `Uploading ${Math.round((sent / total) * 100)}%`; });
  document.getElementById('tab-device').addEventListener('click', renderDetail);

  refresh();
})();

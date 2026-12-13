// Device workspace: the Door chime card, the Door monitor card and the Queue button beside Send.
// The chime plays from the main process while the app is connected to the printer; the door
// monitor is the web app in door-monitor/, reached on the local network with its page password.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const door = window.bsg.door;
  const monitor = window.bsg.monitor;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const BUSY = ['RUNNING', 'PAUSE', 'PREPARE', 'SLICING'];
  let chime = { settings: { enabled: false, open: 'ding_dong', close: 'dong_ding' }, open: [], close: [] };
  let mon = { configured: false, url: null, state: null, error: null };

  // ---------- Door chime ----------
  function fill(select, list, value) {
    select.textContent = '';
    for (const c of list) select.append(Kit.el('option', { value: c.id, text: c.name }));
    select.value = value;
  }

  function renderChime() {
    const s = chime.settings;
    $('dc-on').checked = s.enabled;
    $('dc-open').value = s.open;
    $('dc-close').value = s.close;
    const p = ui.selectedPrinter && ui.selectedPrinter();
    const on = !!p && ui.printers().connected.includes(p.id);
    const status = (p && p.status) || {};
    const busy = BUSY.includes(String(status.state || '').toUpperCase());
    $('dc-preview-open').disabled = !on || busy || s.open === 'silent';
    $('dc-preview-close').disabled = !on || busy || s.close === 'silent';
    let note = 'A chime never plays during a print. Default: off, Ding-dong and Dong-ding.';
    if (on && status.doorsSupported === false) note = 'This printer does not report its doors, so the chime cannot ring here. ' + note;
    else if (!on) note = 'Connect to a printer to preview a chime. ' + note;
    else if (busy) note = 'The printer is printing, so Preview waits until it is done. ' + note;
    $('dc-note').textContent = note;
  }

  async function saveChime(patch) {
    const r = await door.setChime(patch);
    if (r && r.ok) chime.settings = r.settings;
    renderChime();
  }

  $('dc-on').addEventListener('change', (e) => {
    saveChime({ enabled: e.target.checked });
    ui.toast(e.target.checked ? 'The door chime is on for printers this app is connected to.' : 'The door chime is off.');
  });
  $('dc-open').addEventListener('change', (e) => saveChime({ open: e.target.value }));
  $('dc-close').addEventListener('change', (e) => saveChime({ close: e.target.value }));
  async function preview(open) {
    const p = ui.selectedPrinter && ui.selectedPrinter();
    if (!p) return;
    const r = await door.preview(p.id, open, open ? chime.settings.open : chime.settings.close);
    if (!r.ok) { ui.toast(r.error, { error: true }); return; }
    ring();
    ui.toast('Preview sent to the printer.');
  }
  $('dc-preview-open').addEventListener('click', () => preview(true));
  $('dc-preview-close').addEventListener('click', () => preview(false));

  // A door that moves makes the bell on the card swing, whether or not a chime plays.
  function ring() {
    const card = $('card-door-chime');
    card.classList.remove('is-ringing');
    void card.offsetWidth;
    card.classList.add('is-ringing');
  }
  window.bsg.printers.onDoor(({ id }) => { const p = ui.selectedPrinter && ui.selectedPrinter(); if (p && p.id === id) ring(); });

  // ---------- Door monitor ----------
  const STATE_TEXT = { connected: 'connected', connecting: 'connecting', 'not-configured': 'no printer handed over yet', offline: 'offline', error: 'cannot be reached' };

  function queueText(q) {
    if (!q) return { line: 'Nothing is waiting.', chip: 'Empty' };
    const parts = [];
    if (q.active) parts.push(`Printing ${q.active.name}, plate ${q.active.plate}.`);
    if (q.next) parts.push(`Next: ${q.next.name}, plate ${q.next.plate}.`);
    if (q.paused) parts.push('The queue is paused.');
    const chip = q.waiting ? `${q.waiting} ${q.waiting === 1 ? 'job' : 'jobs'}` : q.active ? 'Printing' : 'Empty';
    return { line: parts.length ? parts.join(' ') : 'Nothing is waiting.', chip };
  }

  function renderMonitor() {
    $('dm-off').hidden = mon.configured;
    $('dm-on').hidden = !mon.configured;
    const chip = $('dm-chip');
    const queueBtn = $('d-queue-plate');
    queueBtn.hidden = !mon.configured;
    const fast = ['express', 'super-express'].includes(ui.gcodeMode?.(ui.gcodePath()));
    queueBtn.disabled = !mon.configured || !ui.gcodePath() || fast;
    queueBtn.title = fast ? 'Quick preparation requires a direct connection to verify the printer and nozzle.' : '';
    if (!mon.configured) { chip.textContent = 'Not set up'; chip.className = 'g-chip'; return; }
    const st = mon.state;
    $('dm-banner').classList.toggle('is-down', !st);
    if (st) {
      chip.textContent = 'Running'; chip.className = 'g-chip is-ok';
      $('dm-url').textContent = `Running at ${mon.url}`;
      const how = STATE_TEXT[st.connection] || st.connection;
      const first = st.printerSerial ? `Printer ${st.printerSerial}, ${how}.` : `${how.charAt(0).toUpperCase()}${how.slice(1)}.`;
      $('dm-where').textContent = `${first}${st.version ? ` Version ${st.version}.` : ''}`;
      $('dm-cool').checked = st.cooldown;
      const q = queueText(st.queue);
      $('dm-queue-line').textContent = q.line;
      $('dm-queue-chip').textContent = q.chip;
    } else {
      chip.textContent = 'Not answering'; chip.className = 'g-chip is-warn';
      $('dm-url').textContent = `Saved at ${mon.url}`;
      $('dm-where').textContent = mon.error || 'The door monitor did not answer.';
      $('dm-queue-line').textContent = 'The queue shows here when the door monitor answers.';
      $('dm-queue-chip').textContent = 'Unknown';
    }
    for (const id of ['dm-cool', 'dm-password']) $(id).disabled = !st;
  }

  async function refreshMonitor() {
    const info = await monitor.info();
    mon = { configured: info.configured, url: info.url, state: null, error: null };
    if (info.configured) {
      const r = await monitor.state();
      if (r.ok) mon.state = r.state; else mon.error = r.error;
    }
    renderMonitor();
  }

  $('dm-setup').addEventListener('click', () => { monitor.guide(); ui.toast('The deployment assistant guide opened in your browser.'); });
  $('dm-guide').addEventListener('click', () => monitor.guide());
  const monitorField = window.BsgPasswordField($('dm-pw-in'), {
    label: 'Page password', show: 'Show page password', hide: 'Hide page password',
  });
  const storageNote = window.bsg.hosted
    ? 'The host stores the encrypted door monitor password. It is separate from your sign-in password.'
    : 'This computer protects the saved door monitor password with its operating system key store.';
  $('card-door-monitor').querySelector(':scope > .g-cap:last-child').textContent = storageNote;
  $('dm-form').addEventListener('invalid', monitorField.clear, true);
  $('dm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('dm-connect');
    btn.disabled = true;
    let r;
    try { r = await monitor.connect({ url: $('dm-url-in').value, password: monitorField.take() }); }
    catch { r = null; }
    finally { btn.disabled = false; }
    if (r?.ok !== true) {
      const message = window.bsg.hosted
        ? 'Check the HTTPS address in Approved devices, its certificate and the page password. Enter the password again to retry.'
        : 'Check the monitor address and page password. Enter the password again to retry.';
      ui.toast(message, { error: true });
      monitorField.input.focus();
      return;
    }
    $('dm-form').reset();
    mon = { configured: true, url: r.url, state: r.state, error: null };
    renderMonitor();
    const banner = $('dm-banner');
    const rect = banner.getBoundingClientRect();
    Kit.celebrate(rect.left + rect.width / 2, rect.top + rect.height / 2);
    ui.toast(`Connected to the door monitor at ${r.url}.`);
  });
  $('dm-open').addEventListener('click', () => monitor.open());
  $('dm-refresh').addEventListener('click', refreshMonitor);
  $('dm-copy').addEventListener('click', async () => {
    const r = await monitor.copyPassword();
    if (!r.ok) { ui.toast(r.error, { error: true }); return; }
    $('dm-copy-label').textContent = 'Password copied';
    setTimeout(() => { $('dm-copy-label').textContent = 'Copy the password'; }, 4000);
    ui.toast('Password copied. The clipboard is cleared in 30 seconds.');
  });
  $('dm-cool').addEventListener('change', async (e) => {
    const want = e.target.checked;
    const r = await monitor.cooldown(want);
    if (!r.ok) { e.target.checked = !want; ui.toast(r.error, { error: true }); return; }
    if (mon.state) mon.state.cooldown = r.cooldown;
    ui.toast(r.cooldown ? 'Cool down after each print is on.' : 'Cool down after each print is off.');
  });
  $('dm-password').addEventListener('click', async () => {
    let first, second;
    const ok = await Kit.dialog({
      title: 'Set a new page password',
      dismissValue: false,
      body: () => {
        first = window.BsgPasswordField(Kit.el('input', { id: 'dm-new-password', class: 'g-field', type: 'password',
          'data-autofocus': true }), { label: 'New page password', show: 'Show new page password', hide: 'Hide new page password' });
        second = window.BsgPasswordField(Kit.el('input', { id: 'dm-confirm-password', class: 'g-field', type: 'password' }),
          { label: 'Confirm page password', show: 'Show password confirmation', hide: 'Hide password confirmation' });
        return [storageNote, 'Use the same password in both fields. The monitor asks for it on every device.', first.row, second.row];
      },
      actions: [{ label: 'Cancel', value: false }, { label: 'Set password', value: true, kind: 'filled', icon: 'lock', cta: true }],
    });
    const matching = ok && first.input.value === second.input.value;
    const valid = matching && first.input.value.length >= 8 && first.input.value.length <= 200;
    const submit = valid ? first.take() : null;
    first.release();
    second.release();
    if (!ok) return;
    if (!matching) { ui.toast('The two passwords are not the same. Nothing was changed.', { error: true }); return; }
    if (!valid) { ui.toast('Use between 8 and 200 characters.', { error: true }); return; }
    let r;
    try { r = await monitor.setPassword(submit); } catch { r = null; }
    if (r?.ok !== true) { ui.toast('The door monitor did not confirm the password change.', { error: true }); return; }
    ui.toast('The door monitor has a new page password.');
  });
  $('dm-forget').addEventListener('click', async () => {
    const yes = await Kit.confirm({ title: 'Forget this door monitor?', body: 'The desktop app deletes its saved address and page password. The door monitor keeps running.', confirmLabel: 'Forget it', danger: true });
    if (!yes) return;
    await monitor.forget();
    await refreshMonitor();
    ui.toast('The desktop app forgot the door monitor.');
  });

  // ---------- Queue ----------
  $('d-queue-plate').addEventListener('click', async () => {
    const p = ui.gcodePath();
    if (!p) return;
    if (ui.gcodeFrom && ui.gcodeFrom() === 'walls-only') {
      const yes = await Kit.confirm({ title: 'Queue this plate?', body: 'This G-code comes from the built-in walls-only slicer. It has no printer start sequence and may not print well.', confirmLabel: 'Queue anyway' });
      if (!yes) return;
    }
    const btn = $('d-queue-plate');
    btn.disabled = true;
    const r = await monitor.queue(p, { plate: 1 });
    btn.disabled = false;
    if (!r.ok) { ui.toast(r.error, { error: true }); return; }
    ui.toast(`Plate 1 was handed to the door monitor queue.${r.position ? ` It is number ${r.position} in line.` : ''}`);
    refreshMonitor();
  });

  // Send print offers Queue beside Send when the door monitor is set up.
  ui.doorQueue = {
    available: () => !!mon.configured,
    queue: async (path, plate = 1) => {
      const r = await monitor.queue(path, { plate });
      if (r.ok) refreshMonitor();
      return r;
    },
  };

  document.addEventListener('bsg:device-detail', () => { renderChime(); renderMonitor(); });
  document.addEventListener('bsg:printers', renderChime);
  ui.onShow('device', refreshMonitor);

  (async () => {
    chime = await door.chime();
    fill($('dc-open'), chime.open, chime.settings.open);
    fill($('dc-close'), chime.close, chime.settings.close);
    renderChime();
    await refreshMonitor();
  })();
})();

// Device workspace: the chamber camera of the chosen printer.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const cam = window.bsg.printers.camera;

  let id = null;            // the printer the camera belongs to
  let running = false;
  let kind = null;          // 'jpeg', or 'rtsp' for printers that send video
  let address = '';
  let url = null;
  let shown = false;      // a picture arrived since the camera started
  let size = null;
  let times = [];
  let noteAt = 0;

  // The state sits on the picture as a chip; while live, the red Live chip says it on its own.
  function chip(text, tone) { const c = $('cam-chip'); c.textContent = text === 'Live' ? '' : `Camera ${text.toLowerCase()}`; c.hidden = text === 'Live'; c.className = 'g-hudchip' + (tone ? ` is-${tone}` : ''); }
  function toggle(label, iconName, disabled) {
    $('cam-toggle-label').textContent = label;
    $('cam-toggle-ic').replaceChildren(Kit.icon(iconName, 18));
    $('cam-toggle').disabled = !!disabled;
  }
  function overlay(text) { $('cam-empty').hidden = !text; $('cam-empty-text').textContent = text || ''; }
  function clearPicture() {
    if (url) URL.revokeObjectURL(url);
    url = null; size = null; times = []; shown = false;
    $('cam-img').hidden = true; $('cam-img').removeAttribute('src');
    $('cam-view').classList.remove('is-live', 'is-offline');
  }
  function idle(text) {
    running = false;
    $('cam-live').hidden = true;
    $('cam-toggle').hidden = false;
    $('cam-copy').hidden = true;
    toggle('Start camera', 'play');
    chip('Off');
    overlay(text || (url ? 'The camera is off. This is the last picture.' : 'The camera is off. Start it to watch the chamber.'));
    $('cam-view').classList.remove('is-live');
    $('cam-view').classList.toggle('is-offline', !!url);
    $('cam-note').textContent = 'Straight from the printer on your network.';
    $('cam-save').disabled = !url;
    $('cam-full').disabled = true;
  }

  async function stop() {
    if (!id) return;
    const was = id;
    running = false;
    await cam.stop(was);
  }

  async function start() {
    if (!id) return;
    clearPicture();
    running = true; kind = null; shown = false;
    chip('Starting', 'warn');
    toggle('Starting', 'play', true);
    overlay('Connecting to the camera...');
    const r = await cam.start(id);
    if (r.kind === 'rtsp') {
      kind = 'rtsp'; address = r.address; running = false;
      chip('Video stream');
      $('cam-toggle').hidden = true;
      $('cam-copy').hidden = false;
      overlay('This printer sends its camera as a video stream, which the desktop app cannot show yet. Turn on LAN Only Liveview on the printer, then open the stream address in a video player. The user name is bblp and the password is the access code.');
      $('cam-note').textContent = address;
      return;
    }
    if (!r.ok) { offline(r.error); return; }
    kind = 'jpeg';
    toggle('Stop camera', 'stop');
  }

  function offline(error) {
    running = false;
    $('cam-live').hidden = true;
    $('cam-view').classList.remove('is-live');
    $('cam-view').classList.add('is-offline');
    chip('Offline', 'danger');
    toggle('Try again', 'refresh');
    overlay(`Camera offline. ${error || ''}`.trim());
    $('cam-full').disabled = true;
    $('cam-save').disabled = !url;
  }

  // Follows the printer chosen on Device; the camera stops when that printer changes or disconnects.
  function follow() {
    const p = ui.selectedPrinter ? ui.selectedPrinter() : null;
    const on = !!p && !!ui.device && ui.device.isConnected(p.id);
    const next = on ? p.id : null;
    if (next !== id) {
      if (id && running) cam.stop(id);
      id = next; kind = null;
      clearPicture(); idle();
    }
    // The camera pane always shows, as on its board; without a connected printer it says why it is dark.
    if (!on && !running) {
      $('cam-toggle').disabled = true;
      overlay(p ? 'Connect the printer to watch its chamber camera.' : 'Add a printer to watch its chamber camera.');
    } else if (on && !running && kind !== 'rtsp' && $('cam-toggle').disabled) {
      idle();
    }
  }

  cam.onFrame((m) => {
    if (m.id !== id || !running) return;
    const first = !shown;
    shown = true;
    const next = URL.createObjectURL(new Blob([m.jpeg], { type: 'image/jpeg' }));
    const img = $('cam-img');
    // The old picture stays until the new one has loaded, so the view never flashes empty.
    img.onload = () => { if (url && url !== next) URL.revokeObjectURL(url); url = next; img.hidden = false; };
    img.onerror = () => URL.revokeObjectURL(next);
    img.src = next;
    if (m.size) size = m.size;
    const now = Date.now();
    times.push(now); times = times.filter((t) => now - t < 10000);
    if (first) {
      $('cam-view').classList.remove('is-offline');
      $('cam-view').classList.add('is-live');
      overlay('');
      chip('Live', 'ok');
      $('cam-live').hidden = false;
      $('cam-full').disabled = false;
      $('cam-save').disabled = false;
    }
    if (first || now - noteAt > 2000) {
      noteAt = now;
      const span = times.length > 1 ? (times[times.length - 1] - times[0]) / 1000 : 0;
      const rate = span > 0 ? (times.length - 1) / span : 0;
      const dims = size ? `${size.width} × ${size.height}` : 'size unknown';
      const pace = rate >= 1.5 ? `about ${Math.round(rate)} pictures a second` : rate > 0 ? 'about one picture a second or fewer' : 'waiting for the next picture';
      $('cam-note').textContent = `Chamber camera, ${dims}, ${pace}.`;
    }
  });
  cam.onState((m) => { if (m.id === id && m.state === 'offline' && kind !== 'rtsp') offline(m.error); });

  $('cam-toggle').addEventListener('click', async () => {
    if (running) { await stop(); idle(); return; }
    await start();
  });
  $('cam-full').addEventListener('click', () => { const v = $('cam-view'); if (v.requestFullscreen) v.requestFullscreen().catch(() => {}); });
  $('cam-save').addEventListener('click', async () => {
    const r = await cam.save(id);
    if (r.ok) ui.toast('Camera picture saved.');
    else if (!r.canceled) ui.toast(r.error, { error: true });
  });
  $('cam-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(address); ui.toast('Stream address copied.'); } catch { ui.toast('The address could not be copied.', { error: true }); }
  });

  document.addEventListener('bsg:device-detail', follow);
  document.addEventListener('bsg:printers', follow);
  ui.addCommand({ label: 'Start the printer camera', run: async () => { ui.showWorkspace('device'); follow(); if (id && !running && kind !== 'rtsp') await start(); $('card-camera').scrollIntoView({ block: 'nearest' }); } });
  ui.camera = { start, stop: async () => { await stop(); idle(); }, isRunning: () => running };
  idle();
})();

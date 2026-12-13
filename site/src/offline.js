// Settings: keep this website's articles for reading with no connection.
// The switch registers the website's own keeper (sw.js) and asks it to keep the files it lists;
// turning it off removes every kept file and the keeper. Nothing happens until the switch is used.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const B = window.BSG;
  const box = document.querySelector('[data-offline]');
  if (!B || !box) return;
  const sw = box.querySelector('[data-offline-switch]');
  const out = box.querySelector('[data-offline-state]');
  const bar = box.querySelector('[data-offline-bar]');
  const meter = bar && bar.querySelector('span');
  const root = document.documentElement.dataset.root || '';
  const can = 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext;
  const mb = (n) => (n / 1048576).toFixed(1);
  const KEY = 'bsg-offline';
  let busy = false;

  const set = (text, on, progress) => {
    out.textContent = text;
    sw.setAttribute('aria-checked', String(Boolean(on)));
    bar.hidden = progress == null;
    if (progress != null) { meter.style.width = `${Math.round(progress * 100)}%`; bar.setAttribute('aria-valuenow', String(Math.round(progress * 100))); }
  };

  if (!can) {
    sw.disabled = true;
    set('This browser cannot keep pages for reading offline here (it needs service workers on a secure address).', false);
    for (const el of document.querySelectorAll('[data-update-notify], [data-update-check]')) el.disabled = true;
    const us = document.querySelector('[data-update-state]');
    if (us) us.textContent = 'Every page you open is already the newest build.';
    return;
  }

  const worker = async () => {
    const reg = await navigator.serviceWorker.getRegistration(root || './');
    return reg && (reg.active || reg.waiting || reg.installing);
  };
  const ask = async (what) => {
    const w = await worker();
    if (!w) return null;
    if (w.state !== 'activated') await new Promise((ok) => { const f = () => { if (w.state === 'activated') { w.removeEventListener('statechange', f); ok(); } }; w.addEventListener('statechange', f); f(); });
    w.postMessage({ bsgOffline: what });
    return true;
  };

  const show = (m) => {
    if (m.state === 'version') return;
    if (m.state === 'updated') { ask('state'); return; }
    if (m.state === 'keeping') { set(`Keeping ${m.done} of ${m.of} files…`, true, m.done / m.of); return; }
    busy = false;
    if (m.state === 'kept') { localStorage.setItem(KEY, 'on'); if (m.version) say(m.version === B.buildNow ? 'It is the build kept in this browser.' : 'A newer build is kept in this browser; reload to use it.'); set(`Kept: ${m.files} files, about ${mb(m.bytes)} MB, from this build of the website. They are kept again by themselves when the website changes. Screen pages and pictures need a connection.`, true); return; }
    if (m.state === 'old') { set('Kept from an older build. The new files are kept the next time a page opens with a connection.', true); return; }
    if (m.state === 'failed') { localStorage.removeItem(KEY); set(`Could not keep the files: ${m.reason}. Nothing was kept. Try again with a connection.`, false); B.toast('The articles could not be kept for reading offline.', { kind: 'problem' }); return; }
    localStorage.removeItem(KEY);
    set('Off. Nothing is kept; every page needs a connection.', false);
  };
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.bsgOffline) show(e.data); });

  async function turnOn() {
    busy = true;
    set('Getting ready…', true, 0);
    try {
      await navigator.serviceWorker.register(`${root}sw.js`, { scope: root || './' });
      await navigator.serviceWorker.ready;
      if (!(await ask('keep'))) throw new Error('the keeper did not start');
    } catch (err) {
      show({ state: 'failed', reason: String(err && err.message || err) });
    }
  }
  async function turnOff() {
    busy = true;
    set('Removing the kept files…', false);
    await ask('drop');
    const reg = await navigator.serviceWorker.getRegistration(root || './');
    if (reg) await reg.unregister();
    show({ state: 'none' });
    B.toast('Removed the files kept for reading offline.', { kind: 'ok', actions: [{ label: 'Keep them again', icon: 'download', run: turnOn }] });
  }

  sw.addEventListener('click', () => {
    if (busy) return;
    if (sw.getAttribute('aria-checked') === 'true') turnOff(); else turnOn();
  });

  // Newer builds: the switch for the banner, and a check that asks the browser to look for a new keeper now.
  const nsw = document.querySelector('[data-update-notify]');
  const nchk = document.querySelector('[data-update-check]');
  const nout = document.querySelector('[data-update-state]');
  const mine = B.buildInfo?.(B.buildNow);
  const here = mine ? `This page is build ${mine.short} from ${B.when(mine.at)}.` : 'This page is the build it was loaded as.';
  const say = (t) => { if (nout) nout.textContent = `${here} ${t}`; };
  const notifyOn = () => localStorage.getItem('bsg-update-notify') !== 'off';
  if (nsw) {
    nsw.setAttribute('aria-checked', String(notifyOn()));
    nsw.addEventListener('click', () => {
      const on = !notifyOn();
      if (on) localStorage.removeItem('bsg-update-notify'); else localStorage.setItem('bsg-update-notify', 'off');
      nsw.setAttribute('aria-checked', String(on));
      B.toast(on ? 'A banner shows when a newer build is kept.' : 'No banner for newer builds. They are still kept, and open when a page is loaded.', { kind: 'ok' });
    });
  }
  navigator.serviceWorker.addEventListener('message', (e) => {
    const m = e.data;
    if (!m || !m.bsgOffline) return;
    if (m.state === 'updated') { checking = false; if (nchk) nchk.disabled = false; say('A newer build was kept just now.'); B.showUpdate(m.version, true); }
    if (m.state === 'version') say(m.version === B.buildNow ? 'It is the build kept in this browser.' : 'A newer build is kept in this browser; reload to use it.');
  });
  let checking = false;
  nchk?.addEventListener('click', async () => {
    if (checking) return;
    const reg = await navigator.serviceWorker.getRegistration(root || './');
    if (!reg) { say('Nothing is kept, so there is nothing to update: every page you open is already the newest build.'); return; }
    checking = true; nchk.disabled = true;
    say('Looking for a newer build…');
    try {
      await reg.update();
      const w = reg.installing || reg.waiting;
      if (!w) { checking = false; nchk.disabled = false; say('No newer build has been published.'); return; }
      say('A newer build was found and is being kept…');
    } catch (err) {
      checking = false; nchk.disabled = false;
      say(`Could not look just now (${String(err && err.message || err)}). Try again with a connection.`);
    }
  });
  if (!navigator.serviceWorker.controller) say('Nothing is kept, so every page you open is already the newest build.');
  else navigator.serviceWorker.controller.postMessage({ bsgOffline: 'version' });

  (async () => {
    if (localStorage.getItem(KEY) === 'on' && (await worker())) { set('Checking what is kept…', true); await ask('state'); }
    else set('Off. Nothing is kept; every page needs a connection.', false);
  })();
})();

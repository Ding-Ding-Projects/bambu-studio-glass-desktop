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
    if (m.state === 'keeping') { set(`Keeping ${m.done} of ${m.of} files…`, true, m.done / m.of); return; }
    busy = false;
    if (m.state === 'kept') { localStorage.setItem(KEY, 'on'); set(`Kept: ${m.files} files, about ${mb(m.bytes)} MB, from this build of the website. They are kept again by themselves when the website changes. Screen pages and pictures need a connection.`, true); return; }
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

  (async () => {
    if (localStorage.getItem(KEY) === 'on' && (await worker())) { set('Checking what is kept…', true); await ask('state'); }
    else set('Off. Nothing is kept; every page needs a connection.', false);
  })();
})();

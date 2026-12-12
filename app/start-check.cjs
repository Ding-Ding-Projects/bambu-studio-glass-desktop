'use strict';
// A start check for the release build. With BSG_START_CHECK set to a file path, the app opens as
// usual, waits for its window, writes what it saw to that file and quits. The release workflow
// runs the packaged app this way, so a build that cannot open its window is not published.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');

function watchStart(app, win, file, { settleMs = 4000, limitMs = 60000 } = {}) {
  const seen = { ok: false, loaded: false, ui: false, errors: [], version: app.getVersion(), argv: process.argv.slice(1) };
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    seen.ok = seen.loaded && seen.ui && seen.errors.length === 0;
    try { fs.writeFileSync(file, JSON.stringify(seen, null, 2)); } catch { /* the workflow reports the missing file */ }
    app.quit();
  };
  const wc = win.webContents;
  wc.on('console-message', (e, oldLevel, oldMessage) => {
    const level = e && typeof e.level === 'string' ? e.level : (oldLevel === 3 ? 'error' : '');
    if (level === 'error') seen.errors.push(String((e && e.message) || oldMessage).slice(0, 400));
  });
  wc.on('preload-error', (_e, p, err) => seen.errors.push(`preload ${p}: ${err && err.message}`));
  wc.on('render-process-gone', (_e, d) => { seen.errors.push(`page stopped: ${d && d.reason}`); finish(); });
  wc.on('did-fail-load', (_e, code, desc) => { seen.errors.push(`page did not load: ${code} ${desc}`); finish(); });
  wc.once('did-finish-load', () => {
    seen.loaded = true;
    setTimeout(async () => {
      try {
        seen.ui = await wc.executeJavaScript('!!(window.bsg && window.bsgUi && window.Kit && document.querySelector("#ws-home"))', true);
      } catch (err) { seen.errors.push(`page check failed: ${err.message}`); }
      finish();
    }, settleMs);
  });
  setTimeout(() => { seen.errors.push('the window did not finish loading in time'); finish(); }, limitMs).unref();
}

module.exports = { watchStart };

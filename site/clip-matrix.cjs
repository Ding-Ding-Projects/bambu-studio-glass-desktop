// Checks every main page of the built website for text that is cut off and for parts that spill
// past the screen, at every mix of width, theme and text size, and writes what it found.
//
//   node site/build.mjs
//   node site/serve.mjs 4173 &
//   xvfb-run -a app/node_modules/electron/dist/electron --no-sandbox site/clip-matrix.cjs http://127.0.0.1:4173 site/src/clipping.json
//
// The website build reads that file and shows it on the "Nothing cut off at any size" feature page;
// a test fails when a page of the website is missing from it or when it records a fault.
// SPDX-License-Identifier: AGPL-3.0-only
const { app, BrowserWindow } = require('electron');
const { writeFileSync } = require('node:fs');
const { resolve } = require('node:path');

const args = process.argv.slice(process.argv.findIndex((a) => /clip-matrix\.cjs$/.test(a)) + 1);
const origin = args[0] || 'http://127.0.0.1:4173';
const out = resolve(args[1] || 'site/src/clipping.json');
const BASE = '/bambu-studio-glass-desktop/';
const PAGES = ['index.html', 'screens.html', 'roadmap.html', 'board.html', 'features.html', 'tools.html', 'move-map.html', 'docs.html', 'mirror.html', 'records.html', 'minecraft.html', 'vdisk.html', 'testvm.html', 'extensions.html', 'owner.html', 'path.html', 'squirrel.html', 'signing.html', 'runners.html', 'sealed-builds.html', 'local-release.html', 'forge.html', 'bundled.html', 'private-app.html', 'readme-banner.html', 'project-memory.html', 'job-label.html', 'game-models.html', 'game-realism.html',
  'download.html', 'changes.html', 'settings.html', 'activity.html', 'workspace.html', 'status.html', 'recording.html', 'readme.html', 'api.html', '404.html',
  'features/exports.html', 'docs/building.html', 'docs/move-map.html', 'boards.html', 'boards/home.html'];
const WIDTHS = [{ w: 1440, h: 900 }, { w: 390, h: 844 }, { w: 320, h: 640 }];
const THEMES = ['dark', 'light'];
const TEXT = ['regular', 'large', 'larger'];

// Runs in the page. A label is cut off when its text is wider than its box and the page did not
// choose to end it with an ellipsis. A part spills when it reaches past either side of the window,
// except inside parts that scroll sideways on purpose (tables, code, the panel scrollers).
const MEASURE = `(() => {
  const own = (e) => !e.closest('.tablewrap, .tyscroll, pre, .aurora, .pvbox .o, [aria-hidden="true"]');
  // hidden on purpose: not laid out, invisible, faded out to nothing or folded to no width
  const visible = (e) => { if (e.offsetParent === null || e.clientWidth === 0) return false; for (let a = e; a; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.visibility === 'hidden' || cs.opacity === '0') return false; } return true; };
  // a part held inside a box that clips or scrolls it is not past the screen, as long as one such box around it is on the screen
  const held = (e, r) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.overflowX !== 'visible' || cs.overflow === 'clip') { const b = a.getBoundingClientRect(); if (b.right <= innerWidth + 1 && b.left >= -1) return true; } } return false; };
  const name = (e) => { const c = e.getAttribute('class') || ''; const t = (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30); return e.tagName.toLowerCase() + (c ? '.' + c.trim().split(/\\s+/).join('.') : '') + (t ? ' "' + t + '"' : ''); };
  // only labels that show words: an icon button's wider hit area and a label kept for screen readers alone are not cut off
  const LABELS = 'h1, h2, h3, .lbl, .chip, .tab, .tabbar a, .ttl, button, a.btn, label, .frow strong, th';
  const clipped = [...document.querySelectorAll(LABELS)].filter((e) => visible(e) && own(e) && !e.matches('.vh, .sr-only') && e.textContent.trim() !== '' && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis').map(name);
  const spill = [...document.querySelectorAll('main *, header *, nav *, aside *')].filter((e) => { if (!visible(e) || !own(e)) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.right > innerWidth + 1 || r.left < -1) && !held(e, r); }).map(name);
  return { overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth), clipped: [...new Set(clipped)].slice(0, 6), spill: [...new Set(spill)].slice(0, 6) };
})()`;

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-proxy-server');
app.on('window-all-closed', () => {});
process.on('unhandledRejection', (err) => { process.stderr.write('matrix failed: ' + (err && err.stack || err) + '\n'); app.exit(1); });
app.whenReady().then(async () => {
  const only = process.env.MATRIX_ONLY ? new RegExp(process.env.MATRIX_ONLY) : null;
  const pages = PAGES.filter((p) => !only || only.test(p));
  const rows = [];
  for (const size of WIDTHS) {
    const win = new BrowserWindow({ width: size.w, height: size.h, useContentSize: true, frame: false, show: true, webPreferences: { sandbox: true, contextIsolation: true } });
    win.setContentSize(size.w, size.h);
    for (const theme of THEMES) {
      for (const text of TEXT) {
        await win.loadURL(origin + BASE + 'build.json');
        // Reduced motion: nothing is still sliding in when the page is measured.
        await win.webContents.executeJavaScript(`localStorage.clear(); sessionStorage.clear();
          localStorage.setItem('bsg-site-settings', ${JSON.stringify(JSON.stringify({ theme, motion: 'reduced', text }))});
          sessionStorage.setItem('bsg-dimsum-drawn', 'true'); localStorage.setItem('bsg-mess', JSON.stringify({ last: Date.now() }));
          localStorage.setItem('bsg-setup', JSON.stringify({ state: 'done', step: 0, at: Date.now() }));`);
        for (const page of pages) {
          await win.loadURL(origin + BASE + page).catch(() => {});
          await wait(700);
          const facts = await win.webContents.executeJavaScript(MEASURE);
          const faults = facts.overflowX + facts.clipped.length + facts.spill.length;
          rows.push({ page, width: size.w, theme, text, faults, ...facts });
          process.stderr.write(`${faults ? 'FAULT' : 'ok   '} ${size.w} ${theme} ${text} ${page}${faults ? ' ' + JSON.stringify(facts) : ''}\n`);
        }
      }
    }
    win.destroy();
  }
  const result = { checkedAt: new Date().toISOString(), widths: WIDTHS.map((s) => s.w), themes: THEMES, text: TEXT, pages: PAGES, rows };
  if (!only || args[1]) writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
  console.log(JSON.stringify({ combinations: rows.length, faults: rows.filter((r) => r.faults).length }));
  app.quit();
});

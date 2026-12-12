// Takes real screen captures of the door monitor's page, and checks each screen for parts
// that overflow or are cut off. It drives a fresh monitor through first-run setup with the
// stand-in printer (dev/stand-in-printer.mjs), so every screen shows real data.
//
//   node dev/stand-in-printer.mjs &
//   PORT=8791 DATA_DIR=$(mktemp -d) node src/server.mjs &
//   xvfb-run -a -s "-screen 0 3200x2000x24" ../../app/node_modules/electron/dist/electron --no-sandbox \
//     dev/capture.cjs http://127.0.0.1:8791 ../../docs/screenshots/door-monitor
//
// The monitor must be fresh (no password set yet). The capture sets a random password that
// it never writes anywhere. On a machine with a screen, leave out xvfb-run.
// SPDX-License-Identifier: AGPL-3.0-only
const { app, BrowserWindow } = require('electron');
const { randomBytes } = require('node:crypto');
const { mkdirSync, writeFileSync } = require('node:fs');
const http = require('node:http');
const { join, resolve } = require('node:path');

const args = process.argv.slice(process.argv.findIndex((a) => /capture\.cjs$/.test(a)) + 1);
const origin = args[0] || 'http://127.0.0.1:8791';
const out = resolve(args[1] || 'screenshots');
const control = process.env.STAND_IN_CONTROL || 'http://127.0.0.1:8884';
const DESK = { w: 1440, h: 900 };
const PHONE = { w: 390, h: 844 };
const password = randomBytes(12).toString('base64url');

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const log = (t) => process.stderr.write(t + '\n');
const printer = (path) => new Promise((ok, bad) => { http.get(control + path, (res) => { res.resume(); res.on('end', ok); }).on('error', bad); });

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-proxy-server'); // everything is on this machine
process.on('unhandledRejection', (err) => { log('capture failed: ' + (err && err.stack || err)); app.exit(1); });
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: DESK.w, height: DESK.h, useContentSize: true, x: 0, y: 0, frame: false, show: true, webPreferences: { sandbox: true, contextIsolation: true } });
  const wc = win.webContents;
  wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); // keep the pointer off the cards
  const errors = [];
  wc.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const js = (code) => wc.executeJavaScript(code, true);
  const click = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.click(); })()`);
  const clickText = (sel, text) => js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((n) => n.textContent.trim() === ${JSON.stringify(text)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel + ' ' + text)}); e.click(); })()`);
  const type = (sel, text) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); if (!i) throw new Error('no ' + ${JSON.stringify(sel)}); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const size = async (s) => { win.setContentSize(s.w, s.h); await wait(500); };
  const report = [];
  const shot = async (name, pause = 1400) => {
    await wait(pause);
    const facts = await js(`(() => {
      const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const label = (e) => (e.id ? '#' + e.id : e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : e.tagName.toLowerCase()) + ' "' + e.textContent.trim().slice(0, 32) + '"';
      const stage = document.getElementById('stage');
      return {
        width: innerWidth, theme: document.body.dataset.theme, lang: document.documentElement.lang,
        overflowX: Math.max(document.documentElement.scrollWidth - innerWidth, stage ? stage.scrollWidth - stage.clientWidth : 0),
        fonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family).filter((v, i, a) => a.indexOf(v) === i),
        clipped: [...document.querySelectorAll('button, .tag, .chip, h1, h2, h3, .nav a, .qpill, .conn, label, th, .g-combo-val, .seg button')]
          .filter((e) => { if (!seen(e) || getComputedStyle(e).textOverflow === 'ellipsis') return false; const range = document.createRange(); range.selectNodeContents(e); const t = range.getBoundingClientRect(); const r = e.getBoundingClientRect(); return t.width > 0 && (t.right > r.right + 1 || t.left < r.left - 1 || t.bottom > r.bottom + 3 || t.top < r.top - 3); }).map(label).slice(0, 12),
        offscreen: [...document.querySelectorAll('.rail *, main *, .g-pop *, .toast')]
          .filter((e) => { if (!seen(e)) return false; const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; }).map(label).slice(0, 12),
        plainSelects: [...document.querySelectorAll('main select')].filter((s) => !s.dataset.gDone).length,
      };
    })()`);
    const image = await wc.capturePage();
    writeFileSync(join(out, name + '.png'), image.toPNG());
    report.push({ name, ...facts });
    log(`${name}: overflowX ${facts.overflowX}, clipped ${facts.clipped.length}, offscreen ${facts.offscreen.length}, plain selects ${facts.plainSelects}`);
  };
  const tab = async (name) => { await js(`location.hash = ${JSON.stringify(name)}`); await wait(900); };
  const prefs = (change) => js(`(() => { const p = JSON.parse(localStorage.getItem('door-monitor-prefs') || '{}'); Object.assign(p, ${JSON.stringify(change)}); localStorage.setItem('door-monitor-prefs', JSON.stringify(p)); })()`);

  await wc.loadURL(origin + '/healthz');
  await js(`localStorage.clear()`);
  await prefs({ theme: 'dark', lang: 'en' });
  await wc.loadURL(origin + '/');

  // First-run setup
  await shot('setup-1-password-dark', 2200);
  await type('#newpw', 'short');
  await click('form [type=submit]');
  await shot('setup-1-password-too-short-dark', 900);
  await type('#newpw', password);
  await click('form [type=submit]');
  await shot('setup-2-printer-dark');
  await type('#host', process.env.CAPTURE_PRINTER_HOST || '127.0.0.1');
  await type('#serial', '01P00A000000000');
  await type('#code', randomBytes(4).toString('hex'));
  await click('form [type=submit]');
  await shot('setup-2-printer-connected-dark', 3000);
  await clickText('.actions .btn.filled', 'Next');
  await shot('setup-3-chimes-dark');
  await click('main .g-combo-btn');
  await shot('setup-3-chimes-dropdown-dark', 900);
  await type('.g-pop input', 'door');
  await shot('setup-3-chimes-dropdown-filter-dark', 700);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await js(`window.Kit && window.Kit.closePop && window.Kit.closePop()`);
  await clickText('.actions .btn.filled', 'Next');
  await shot('setup-4-done-dark', 700);
  await clickText('.actions .btn.filled', 'Open the monitor');

  // Monitor
  await shot('monitor-dark', 6500); // long enough for the setup confetti to finish
  await printer('/door?id=front&open=1');
  await shot('monitor-door-opening-dark', 450);
  await shot('monitor-door-open-dark', 2400);
  await printer('/door?id=top&open=1');
  await wait(900);
  await printer('/door?id=front&open=0');
  await shot('monitor-two-events-dark', 2200);
  await click('#cmd');
  await shot('command-search-dark', 800);
  await type('.g-pop input', 'queue');
  await shot('command-search-filter-dark', 700);
  await js(`window.Kit.closePop()`);

  // Cool down: switched on, a print runs hot, then finishes and the fans cool the printer
  await click('#cool-on');
  await wait(900);
  await printer('/job?name=Hinge%20bracket&percent=64&layer=120&layers=188&left=42');
  await printer('/temp?bed=62&chamber=47&nozzle=220');
  await printer('/state?gcode=RUNNING');
  await shot('monitor-printing-dark', 2600);
  await printer('/state?gcode=FINISH');
  await shot('monitor-cooling-dark', 3200);
  await printer('/temp?bed=36&chamber=33&nozzle=60');
  await shot('monitor-cooled-dark', 2600);

  // Log
  await tab('log');
  await shot('log-dark');
  await click('#log-regex');
  await type('#log-search', 'front|top');
  await shot('log-regex-builder-dark', 900);
  await type('#log-search', '(');
  await shot('log-regex-invalid-dark', 900);
  await type('#log-search', '');
  await click('#log-regex');

  // Queue: paused, so the jobs stay in line for the capture
  await tab('queue');
  await shot('queue-empty-dark');
  await clickText('#queue-page .toolbar .btn', 'Pause queue');
  await wait(700);
  for (const [name, plate] of [['Hinge bracket', 1], ['Cable clip set of twelve with a long name to test wrapping', 2], ['Vase', 1]]) {
    await js(`fetch('/api/queue?name=' + encodeURIComponent(${JSON.stringify(name)}) + '&plate=${plate}', { method: 'POST', body: new Blob(['PK\\u0003\\u0004 stand-in file']) }).then((r) => r.status)`);
    await wait(300);
  }
  await shot('queue-paused-three-jobs-dark', 1600);

  // History
  await tab('history');
  await shot('history-dark', 1800);
  await click('#h-regex');
  await type('#h-search', 'door|queue');
  await shot('history-regex-dark', 1500);
  await click('#h-regex');
  await type('#h-search', '');

  // Settings, then the same screens in the light theme and the other languages
  await tab('settings');
  await shot('settings-dark');
  await clickText('.seg button', 'Light');
  await shot('settings-light', 1000);
  for (const name of ['monitor', 'log', 'queue', 'history']) { await tab(name); await shot(name + '-light', 1500); }
  await tab('monitor');
  await printer('/door?id=left&open=1');
  await shot('monitor-door-opening-light', 450);
  await tab('settings');
  await clickText('.seg button', 'Dark');
  await clickText('.seg button', '廣東話');
  await shot('settings-cantonese-dark', 1200);
  for (const name of ['monitor', 'queue']) { await tab(name); await shot(name + '-cantonese-dark', 1500); }
  await tab('settings');
  await js(`[...document.querySelectorAll('.seg')][0].querySelectorAll('button')[2].click()`);
  await shot('settings-both-languages-dark', 1200);
  for (const name of ['monitor', 'queue', 'history']) { await tab(name); await shot(name + '-both-languages-dark', 1500); }
  await tab('settings');
  await js(`[...document.querySelectorAll('.seg')][0].querySelectorAll('button')[0].click()`);
  await wait(600);

  // Phone
  await size(PHONE);
  for (const name of ['monitor', 'log', 'queue', 'history', 'settings']) { await tab(name); await shot('phone-' + name + '-dark', 1500); }
  await tab('monitor');
  await js(`document.getElementById('stage').scrollTo(0, 700)`);
  await shot('phone-monitor-lower-dark', 800);
  await size(DESK);

  // Sign in
  await tab('monitor');
  await click('#sign-out');
  await shot('sign-in-dark', 1500);
  await type('#pw', 'not the password');
  await click('form [type=submit]');
  await shot('sign-in-wrong-password-dark', 700);
  await size(PHONE);
  await shot('phone-sign-in-dark', 900);
  await size(DESK);
  await type('#pw', password);
  await click('form [type=submit]');
  await wait(1500);
  await printer('/door?id=top&open=0');
  await printer('/door?id=left&open=0');
  await printer('/state?gcode=IDLE');

  writeFileSync(join(out, 'report.json'), JSON.stringify({ errors, shots: report }, null, 2) + '\n');
  const bad = report.filter((r) => r.overflowX > 0 || r.clipped.length || r.offscreen.length || r.plainSelects);
  log(`${report.length} captures, ${bad.length} with something to look at, ${errors.length} console error(s)`);
  app.exit(0);
});

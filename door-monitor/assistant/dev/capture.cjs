// Runs the real deployment assistant against the Docker engine on this machine, takes a screen
// capture of every state and checks each one for parts that overflow or are cut off.
//
//   node ../server/dev/stand-in-printer.mjs &        (optional: a stand-in printer to hand over)
//   xvfb-run -a -s "-screen 0 2400x1800x24" node_modules/electron/dist/electron --no-sandbox \
//     dev/capture.cjs ../../docs/screenshots/door-monitor/assistant
//
// It deploys for real: the door monitor must not be installed yet, and port 8790 must be free.
// CAPTURE_BUSY_PORT names a port that something else already answers on (for the port problem),
// CAPTURE_PRINTER_HOST the stand-in printer as the container sees it. The password it sets is
// random and is never written anywhere. The page is never opened in a browser: the address the
// assistant would open is checked and, with CAPTURE_PAGE_SHOT=1, loaded here once.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { app, BrowserWindow } = require('electron');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const args = process.argv.slice(process.argv.findIndex((a) => /capture\.cjs$/.test(a)) + 1);
const out = path.resolve(args[0] || 'screenshots');
const busyPort = Number(process.env.CAPTURE_BUSY_PORT || 0);
const printerHost = process.env.CAPTURE_PRINTER_HOST || '';
const password = randomBytes(12).toString('base64url');
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const say = (t) => process.stderr.write(t + '\n');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'dm-assistant-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-proxy-server'); // everything is on this machine
process.on('unhandledRejection', (err) => { say('capture failed: ' + ((err && err.stack) || err)); app.exit(1); });

const { hooks } = require('../main.cjs');
const opened = [];
hooks.openExternal = async (url) => { opened.push(url); };

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  await wait(1500);
  const win = BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  const errors = [];
  wc.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(message.slice(0, 300)); });
  const js = (code) => wc.executeJavaScript(code, true);
  const click = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); e.click(); })()`);
  const type = (sel, text) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); if (!i) throw new Error('no ' + ${JSON.stringify(sel)}); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const text = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || { textContent: '' }).textContent.trim()`);
  const until = async (what, test, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(test)) return true; await wait(250); } throw new Error('timed out waiting for ' + what); };
  const pick = (value) => js(`(() => { const s = document.getElementById('source'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  // The theme button goes round system, dark, light. Press it until the page shows the one wanted.
  const theme = async (name) => { for (let i = 0; i < 3 && (await js(`localStorage.getItem('da-theme')`)) !== name; i += 1) { await click('#theme'); await wait(150); } await until('the ' + name + ' theme', `document.body.dataset.theme === ${JSON.stringify(name)}`); };
  const quiet = async () => { await js(`document.querySelectorAll('.g-toast').forEach((t) => t.remove())`); };
  const report = [];
  const shot = async (name, pause = 900) => {
    wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); // keep the pointer off the buttons
    await wait(pause);
    const facts = await js(`(() => {
      const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      const label = (e) => (e.id ? '#' + e.id : e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : e.tagName.toLowerCase()) + ' "' + e.textContent.trim().slice(0, 32) + '"';
      const inScroller = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (o === 'auto' || o === 'scroll') return true; } return false; };
      return {
        width: innerWidth, height: innerHeight, theme: document.body.dataset.theme,
        overflowX: Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('#cards, #scroll, .da-stage, .da-side')].map((e) => e.scrollWidth - e.clientWidth)),
        fonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family).filter((v, i, a) => a.indexOf(v) === i),
        clipped: [...document.querySelectorAll('button, .g-chip, h1, h2, h3, label > span, .g-lbl, .da-step-name, .da-url, .g-combo-btn span')]
          .filter((e) => { if (!seen(e) || getComputedStyle(e).textOverflow === 'ellipsis') return false; const range = document.createRange(); range.selectNodeContents(e); const t = range.getBoundingClientRect(); const r = e.getBoundingClientRect(); return t.width > 0 && (t.right > r.right + 1 || t.left < r.left - 1 || t.bottom > r.bottom + 3 || t.top < r.top - 3); }).map(label).slice(0, 12),
        offscreen: [...document.querySelectorAll('body *')]
          .filter((e) => { if (!seen(e) || e.closest('.g-confetti, .g-burst, .g-aurora')) return false; const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1 || (!inScroller(e) && (r.bottom > innerHeight + 1 || r.top < -1)); }).map(label).slice(0, 12),
        plainSelects: [...document.querySelectorAll('select')].filter((s) => !s.dataset.gDone).length,
        bareButtons: [...document.querySelectorAll('button')].filter((b) => seen(b) && !b.querySelector('svg') && !b.closest('.g-toast') && b.getAttribute('role') !== 'option').map(label).slice(0, 12),
      };
    })()`);
    fs.writeFileSync(path.join(out, name + '.png'), (await wc.capturePage()).toPNG());
    report.push({ name, ...facts });
    say(`${name}: overflowX ${facts.overflowX}, clipped ${facts.clipped.length}, offscreen ${facts.offscreen.length}, plain selects ${facts.plainSelects}, buttons without icon ${facts.bareButtons.length}`);
  };
  const facts = {};

  // A fresh start, in the dark theme.
  await theme('dark');
  await quiet();
  await shot('01-start-dark', 1500);

  await click('#check');
  await until('the Docker check', `document.getElementById('check-chip').textContent === 'Ready' || document.getElementById('check-chip').textContent === 'Not ready'`, 40000);
  facts.dockerCheck = await text('#check-chip');
  await shot('02-docker-checked-dark');

  // The image choices: the house dropdown with its filter, then a published image.
  await click('.g-combo-btn');
  await shot('03-image-dropdown-dark', 700);
  await wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  await wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await pick('pull');
  await type('#image', 'Not A Valid Name');
  await click('#deploy');
  await shot('04-image-name-refused-dark', 700);
  facts.imageRefused = await js(`document.getElementById('image').getAttribute('aria-invalid')`);

  // SSH: a target that is not user@host is refused before anything runs.
  await type('#image', '');
  await click('#target-ssh');
  await type('#ssh', 'not a target');
  await click('#check');
  await until('the SSH refusal', `document.getElementById('check-chip').textContent === 'Not ready'`);
  await quiet(); await shot('05-ssh-target-refused-dark', 500);
  facts.sshRefused = await js(`document.getElementById('ssh').getAttribute('aria-invalid')`);
  await click('#target-local');

  // A port that another program answers on: the problem card.
  if (busyPort) {
    await pick('present');
    await type('#port', String(busyPort));
    await click('#deploy');
    await until('the port problem', `!document.getElementById('problem').hidden`, 60000);
    facts.portProblem = await text('#problem-title');
    await quiet(); await shot('06-problem-port-dark');
    await click('#change');
  }

  // The real deployment: build, start, health check, printer handed over, page reached.
  await pick('build');
  await type('#port', '8790');
  if (printerHost) {
    await click('#hand-over');
    await type('#host', printerHost);
    await type('#serial', '01P00A000000000');
    await type('#code', randomBytes(4).toString('hex'));
    await quiet(); await shot('07-hand-over-filled-dark', 500);
  }
  await click('#deploy');
  await until('the first step', `document.querySelectorAll('#steps .is-done').length >= 1`, 60000);
  await shot('08-deploying-dark', 300);
  await until('the deployment', `['Running', 'Failed', 'Stopped'].includes(document.getElementById('status').textContent)`, 900000);
  facts.deployStatus = await text('#status');
  facts.steps = await js(`[...document.querySelectorAll('#steps li')].map((li) => li.className.replace('da-step ', '') + ' ' + li.querySelector('.da-step-name').textContent + ' [' + li.querySelector('em').textContent + ']')`);
  await shot('09-deployed-celebration-dark', 900);
  await quiet(); await shot('10-running-dark', 5500);
  facts.codeCleared = (await js(`document.getElementById('code').value`)) === '';
  facts.handOverOffAfter = (await js(`document.getElementById('hand-over').checked`)) === false;
  facts.runningCardInView = await js(`(() => { const r = document.getElementById('open').getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; })()`);
  facts.openedAfterDeploy = opened.map((u) => u.replace(/[a-f0-9]{16,}/, '<token>'));
  if (facts.deployStatus !== 'Running') {
    facts.problem = { title: await text('#problem-title'), why: await text('#problem-why'), detail: await text('#problem-detail') };
    fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ facts, report, errors }, null, 2));
    say('the deployment did not finish: ' + JSON.stringify(facts.problem));
    app.exit(2); return;
  }

  // Set a page password: typed twice, never shown.
  await click('#set-password');
  await wait(500);
  await js(`(() => { const [a, b] = document.querySelectorAll('.g-dialog input[type=password]'); for (const [i, v] of [[a, ${JSON.stringify(password)}], [b, ${JSON.stringify(password)}]]) { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } })()`);
  await shot('11-set-password-dark', 500);
  await click('#da-password-go');
  await until('the password toast', `[...document.querySelectorAll('.g-toast')].some((t) => /new password is set|not changed|did not take/.test(t.textContent))`, 30000);
  facts.passwordToast = await js(`[...document.querySelectorAll('.g-toast')].map((t) => t.textContent.replace('Dismiss', '').trim()).pop()`);

  // Open the page signed in: the assistant asks the container for a link that works once.
  opened.length = 0;
  await click('#open');
  await until('the page to be opened', `[...document.querySelectorAll('.g-toast')].some((t) => /Opened in your browser/.test(t.textContent))`, 30000);
  facts.openedSignedIn = opened.map((u) => u.replace(/[a-f0-9]{16,}/, '<token>'));
  await shot('12-opened-signed-in-toast-dark', 300);
  if (process.env.CAPTURE_PAGE_SHOT === '1' && opened[0]) {
    const page = new BrowserWindow({ width: 1440, height: 900, useContentSize: true, frame: false, show: true, webPreferences: { sandbox: true, contextIsolation: true } });
    await page.loadURL(opened[0]);
    await wait(6000);
    facts.pageAfterLink = { path: new URL(page.webContents.getURL()).pathname + new URL(page.webContents.getURL()).hash, title: page.webContents.getTitle() };
    fs.writeFileSync(path.join(out, '13-door-monitor-opened-signed-in.png'), (await page.webContents.capturePage()).toPNG());
    // The link works once: a second use must land on the sign-in page.
    const again = new BrowserWindow({ width: 1440, height: 900, useContentSize: true, frame: false, show: true, webPreferences: { sandbox: true, contextIsolation: true, partition: 'second-use' } });
    await again.loadURL(opened[0]).catch(() => {});
    await wait(3000);
    facts.linkSecondUse = await again.webContents.executeJavaScript(`({ path: location.pathname, signIn: Boolean(document.querySelector('input[type=password]')) })`, true).catch((e) => String(e));
    page.destroy(); again.destroy();
  }

  // The logs, followed live.
  await click('#show-logs');
  await until('log lines', `document.querySelectorAll('#log .da-line').length > 4`, 20000);
  await quiet(); await shot('14-logs-dark', 1200);
  await click('#show-logs');
  await js(`document.getElementById('scroll').scrollTop = 0`);

  // The light theme, the smallest window and a large one.
  await theme('light');
  await quiet();
  await shot('15-running-light', 1500);
  win.setMinimumSize(940, 660); win.setSize(940, 660);
  await shot('16-smallest-window-light', 1200);
  win.setSize(1600, 1000);
  await shot('17-large-window-light', 1200);
  win.setSize(1200, 840);
  await theme('dark');
  await quiet();

  // Remove: two turned keys and a full slide, nothing typed; the data is kept unless asked.
  // Here it is only shown and cancelled: once with nothing turned, once armed and half slid.
  const slideTo = (v) => js(`(() => { const r = document.querySelector('.g-dialog .g-2k-range'); r.value = '${v}'; r.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await click('#remove');
  await wait(500);
  facts.removeTyped = await js(`Boolean(document.querySelector('.g-dialog input[type=text], .g-dialog .g-twokey'))`);
  await quiet(); await shot('18-remove-two-keys-dark', 600);
  facts.removeDataDefault = await js(`document.getElementById('da-remove-data').checked`);
  facts.slideLockedFirst = await js(`document.querySelector('.g-dialog .g-2k-range').disabled`);
  await js(`document.querySelectorAll('.g-dialog .g-2k-key')[0].click()`);
  await shot('18b-remove-one-key-turned-dark', 700);
  await js(`document.querySelectorAll('.g-dialog .g-2k-key')[1].click()`);
  facts.slideArmed = await js(`!document.querySelector('.g-dialog .g-2k-range').disabled`);
  await shot('18c-remove-armed-dark', 900);
  await slideTo(70);
  await shot('18d-remove-sliding-dark', 400);
  await js(`[...document.querySelectorAll('.g-dialog button')].find((b) => b.textContent.trim() === 'Cancel').click()`);
  await wait(400);
  facts.cancelKeptIt = await js(`document.getElementById('status').textContent`);

  // Stop: asks first, keeps the data.
  await click('#stop-monitor');
  await shot('19-stop-asks-dark', 600);
  await js(`[...document.querySelectorAll('.g-dialog button')].find((b) => b.textContent.trim() === 'Stop').click()`);
  await until('the stop', `document.getElementById('running-title').textContent.startsWith('Stopped')`, 60000);
  await quiet(); await shot('20-stopped-dark', 1200);

  // Deploy again from the image that is already there: quick, and the data is still there.
  await pick('present');
  await click('#deploy');
  await until('the second deployment', `['Running', 'Failed', 'Not started'].includes(document.getElementById('status').textContent)`, 300000);
  facts.secondDeploy = await text('#status');
  facts.secondSteps = await js(`[...document.querySelectorAll('#steps li')].map((li) => li.className.replace('da-step ', '') + ' ' + li.querySelector('.da-step-name').textContent + ' [' + li.querySelector('em').textContent + ']')`);
  await quiet(); await shot('21-deployed-again-dark', 6000);

  // Remove for real: both keys, the full slide, data volume kept.
  await click('#remove');
  await wait(500);
  await js(`document.querySelectorAll('.g-dialog .g-2k-key')[0].click()`);
  await js(`document.querySelectorAll('.g-dialog .g-2k-key')[1].click()`);
  await wait(300);
  await slideTo(100);
  await shot('22-remove-slid-to-the-end-dark', 250);
  await until('the removal', `!document.querySelector('.g-dialog') && /Removed|could not be removed/.test([...document.querySelectorAll('.g-toast')].map((t) => t.textContent).join(' '))`, 120000);
  facts.removeToast = await js(`[...document.querySelectorAll('.g-toast')].map((t) => t.textContent.replace('Dismiss', '').trim()).pop()`);
  await quiet(); await shot('23-removed-dark', 1200);

  // Less motion: the same screen with the system setting on is still complete.
  facts.logHasSecret = await js(`document.getElementById('log').textContent.includes('01P00A000000000')`);
  facts.savedChoices = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'choices.json'), 'utf8'));

  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ facts, report, errors }, null, 2));
  const bad = report.filter((r) => r.overflowX > 0 || r.clipped.length || r.offscreen.length || r.plainSelects || r.bareButtons.length);
  say(`${report.length} captures, ${bad.length} with a finding, ${errors.length} console errors`);
  say(JSON.stringify(facts, null, 1));
  for (const b of bad) say(JSON.stringify(b));
  for (const e of errors) say('console: ' + e);
  app.exit(bad.length || errors.length ? 3 : 0);
});

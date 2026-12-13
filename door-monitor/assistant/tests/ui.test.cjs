'use strict';
// Guards the deployment assistant's window: every control is on the page and wired, every
// button has an icon, Deploy is the one button that shines, and the page uses the desktop
// app's interface kit rather than a second copy.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const here = path.join(__dirname, '..');
const ui = path.join(here, 'ui');
const kitDir = path.join(here, '..', '..', 'app', 'ui');
const read = (f) => fs.readFileSync(path.join(ui, f), 'utf8');
const html = read('index.html');
const js = read('app.js');
const css = read('app.css');
const main = fs.readFileSync(path.join(here, 'main.cjs'), 'utf8');
const preload = fs.readFileSync(path.join(here, 'preload.cjs'), 'utf8');
const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({ attrs: m[1], inner: m[2] }));

const CONTROLS = ['theme', 'win-min', 'win-close', 'target-local', 'target-ssh', 'ssh', 'check', 'check-chip', 'check-out', 'port', 'port-note',
  'source', 'image', 'tag', 'source-note', 'hand-over', 'host', 'serial', 'code', 'signed-in', 'volume', 'deploy', 'run-title', 'elapsed',
  'status', 'bar', 'running', 'url', 'open', 'copy-url', 'set-password', 'send-printer', 'show-logs', 'update', 'stop-monitor', 'remove',
  'problem', 'problem-title', 'problem-why', 'problem-fixes', 'problem-detail', 'change', 'copy-problem', 'retry', 'steps', 'log', 'copy', 'clear', 'cancel'];

test('every control of the assistant is on the page and used by its script', () => {
  for (const id of CONTROLS) {
    assert.match(html, new RegExp(`id="${id}"`), `#${id} is missing from the page`);
    assert.ok(js.includes(`'${id}'`), `app.js no longer uses #${id}`);
  }
  for (const value of ['build', 'pull', 'present']) assert.match(html, new RegExp(`<option value="${value}"`), `the "${value}" image choice is missing`);
  assert.match(html, /id="signed-in"[^>]*checked/, 'opening the page signed in stays on by default');
  assert.doesNotMatch(html, /id="hand-over"[^>]*checked/, 'handing over the printer stays off until asked');
  assert.match(html, /id="code"[^>]*type="password"|type="password"[^>]*id="code"/, 'the access code is never shown');
});

test('every action reaches the main process, and the main process answers every one', () => {
  for (const call of ['info', 'saveChoices', 'check', 'status', 'deploy', 'cancel', 'open', 'copy', 'setPassword', 'handOver', 'logs', 'stop', 'remove', 'window', 'onSteps', 'onStep', 'onLog', 'onLogsEnded']) {
    assert.ok(js.includes(`window.da.${call}(`), `app.js no longer calls ${call}`);
    assert.match(preload, new RegExp(`\\b${call}:`), `the bridge no longer offers ${call}`);
  }
  for (const m of preload.matchAll(/ipcRenderer\.(?:invoke|send)\('(da:[a-z-]+)'/g)) assert.ok(main.includes(`'${m[1]}'`), `main.cjs does not answer ${m[1]}`);
  for (const m of preload.matchAll(/ipcRenderer\.on\('(da:[a-z-]+)'/g)) assert.ok(main.includes(`'${m[1]}'`), `main.cjs never sends ${m[1]}`);
});

test('every button has an icon and a name', () => {
  assert.ok(buttons.length >= 20, `expected at least 20 buttons, found ${buttons.length}`);
  for (const b of buttons) {
    assert.ok(/data-icon="[a-z-]+"/.test(b.inner) || /id="theme"/.test(b.attrs), `a button has no icon: ${b.attrs}`);
    const text = b.inner.replace(/<[^>]+>/g, '').trim();
    assert.ok(text || /aria-label="[^"]+"/.test(b.attrs), `a button has no name: ${b.attrs}`);
  }
});

test('every icon on the page is one the kit draws', () => {
  const kit = fs.readFileSync(path.join(kitDir, 'kit.js'), 'utf8');
  const table = kit.slice(kit.indexOf('const ICONS = {'), kit.indexOf('};', kit.indexOf('const ICONS = {')));
  const names = new Set([...html.matchAll(/data-icon="([a-z-]+)"/g), ...js.matchAll(/icon\('([a-z-]+)'/g)].map((m) => m[1]));
  for (const m of js.matchAll(/THEME_ICON = \{([^}]*)\}/g)) for (const n of m[1].matchAll(/: '([a-z-]+)'/g)) names.add(n[1]);
  assert.ok(names.size >= 14, `only ${names.size} icons found`);
  for (const n of names) assert.match(table, new RegExp(`(^|[\\s,{])'?${n}'?:`), `the kit has no "${n}" icon`);
});

test('Deploy is the one filled button, so it is the one that shines; cancelling and removing never do', () => {
  const filled = buttons.filter((b) => /\bis-filled\b/.test(b.attrs));
  assert.equal(filled.length, 1);
  assert.match(filled[0].attrs, /id="deploy"/);
  for (const id of ['cancel', 'remove']) assert.match(buttons.find((b) => new RegExp(`id="${id}"`).test(b.attrs)).attrs, /\bis-danger\b/, `#${id} is a danger button`);
  const kitCss = fs.readFileSync(path.join(kitDir, 'kit.css'), 'utf8');
  assert.match(kitCss, /\.g-btn\.is-filled:not\(\.is-danger\):not\(\.is-calm\):not\(:disabled\)::after\s*\{[^}]*g-sheen/, 'filled buttons carry the sheen');
});

test('the dropdown is the house dropdown, not the plain system one', () => {
  assert.equal((html.match(/<select\b/g) || []).length, 1);
  assert.match(js, /window\.Kit\.enhance\(document\)/, 'every select becomes the kit dropdown with its filter');
});

test('removing takes two turned keys and a full slide, nothing typed, and keeps the data unless asked', () => {
  assert.match(js, /confirmTwoKey\(/);
  assert.doesNotMatch(js + html, /\bword\b|REMOVE|g-twokey|Unlock/, 'no word to type and no typed confirmation');
  assert.doesNotMatch(main + js, /[Tt]ype [A-Z]{3,}/, 'nothing asks for a word to be typed');
  assert.match(js, /removeData: keep\.checked/);
  assert.doesNotMatch(js, /id: 'da-remove-data'[^)]*checked/, 'deleting the data volume is off by default');
  assert.match(main, /ipcMain\.handle\('da:remove-ticket'/, 'the dialog asks the main process for a one-time ticket');
  assert.match(main, /ticket === removeTicket\.id && Date\.now\(\) < removeTicket\.until/, 'removing needs that ticket, once and in time');
  assert.match(main, /removeTicket = null;\r?\n  if \(!valid\)/, 'a ticket works once');
});

test('secrets stay out of the saved choices and the log', () => {
  const save = main.slice(main.indexOf("ipcMain.handle('da:save-choices'"), main.indexOf("ipcMain.handle('da:check'"));
  assert.doesNotMatch(save, /password|accessCode|serial|host\b/i, 'saved choices hold no printer details and no password');
  assert.doesNotMatch(js, /remember\([^)]*code/);
  assert.match(js, /\$\('code'\)\.value = ''/, 'the access code is cleared from the page once it is handed over');
  assert.match(js, /\$\('hand-over'\)\.checked = false/, 'after a hand-over the switch goes off, so deploying again does not ask for the access code');
  assert.match(main, /core\.redact\(/, 'docker output is redacted before it is shown');
  assert.doesNotMatch(main, /log\([^)]*(password|accessCode|request)\b/, 'the request to the container is never logged');
});

test('the page loads only its own files and the kit, under a strict policy', () => {
  assert.match(html, /content="default-src 'self'; script-src 'self'; style-src 'self'"/);
  assert.doesNotMatch(html, /\sstyle="/, 'no inline styles: the policy would drop them');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'no inline scripts');
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.doesNotMatch(m[1], /^(?:[a-z]+:)?\/\//, `${m[1]} is not a local file`);
    const file = m[1].startsWith('kit/') ? path.join(kitDir, m[1].slice(4)) : path.join(ui, m[1]);
    assert.ok(fs.existsSync(file), `${m[1]} does not exist`);
  }
  assert.ok(!fs.existsSync(path.join(ui, 'kit')), 'the kit is served from app/ui, not copied into the assistant');
  assert.match(main, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
  assert.match(main, /contextIsolation: true, sandbox: true, nodeIntegration: false/);
});

test('colours come from the kit, and motion stops when the system asks', () => {
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'app.css uses kit tokens, not its own colours');
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(js, /classList\.toggle\('bsg-anim', !lessMotion\.matches\)/);
  for (const m of css.matchAll(/animation:[^;]+;/g)) {
    const before = css.slice(0, m.index);
    const rule = before.slice(before.lastIndexOf('}') + 1);
    assert.match(rule, /\.bsg-anim/, `an animation runs outside .bsg-anim: ${rule.trim().slice(0, 60)}`);
  }
});

test('the wording is plain: no long dashes, and the printer parts keep the house names', () => {
  for (const [name, text] of [['index.html', html], ['app.js', js], ['app.css', css], ['main.cjs', main]]) {
    assert.doesNotMatch(text, /[—–]/, `${name} has a long dash`);
  }
  assert.doesNotMatch(html + js, /\bAMS\b|filament/i, 'the house names are Ink Dispenser and Ink');
});

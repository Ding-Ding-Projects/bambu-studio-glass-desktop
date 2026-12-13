// Support Tickets: opening tickets (one open ticket per lock), statuses, the CSV export (with
// spreadsheet formulas made harmless), where the app data folder sits on each system, and the
// page's wiring. The desk never deletes anything.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const T = require('../tickets.cjs');

const root = path.join(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const desk = () => T.createTickets({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-tickets-')), now: () => Date.UTC(2026, 11, 13, 14, 2) });

test('a ticket per locked element, numbered, and one open ticket per lock', () => {
  const d = desk();
  const a = d.open({ lock: 'ws-device', name: 'Tab: Device', route: 'prompt' });
  assert.strictEqual(a.ticket.label, '#0001');
  assert.strictEqual(a.ticket.title, 'Locked out of Tab: Device');
  assert.strictEqual(a.ticket.status, 'open');
  const again = d.open({ lock: 'ws-device', name: 'Tab: Device', route: 'setting' });
  assert.ok(again.again);
  assert.strictEqual(again.ticket.n, 1);
  assert.strictEqual(again.ticket.route, 'setting');
  const b = d.open({ route: 'nowhere', subject: 'Something else' });
  assert.strictEqual(b.ticket.label, '#0002');
  assert.strictEqual(b.ticket.route, 'help', 'an unknown route counts as Help');
  assert.deepStrictEqual(d.list().map((t) => t.n), [2, 1], 'newest first');
  const mode = fs.statSync(d.file).mode & 0o777;
  if (process.platform !== 'win32') assert.strictEqual(mode, 0o600);
});

test('statuses change in bulk, and a closed lock ticket lets a new one open', () => {
  const d = desk();
  d.open({ lock: 'ws-device', name: 'Tab: Device' });
  d.open({ subject: 'Test ticket' });
  assert.strictEqual(d.setStatus([1, 2], 'closed').changed, 2);
  assert.match(d.setStatus([1], 'gone').error, /no such status/);
  assert.ok(d.list().every((t) => t.status === 'closed'));
  const c = d.open({ lock: 'ws-device', name: 'Tab: Device' });
  assert.ok(!c.again);
  assert.strictEqual(c.ticket.n, 3);
});

test('the export is CSV with formulas made harmless', () => {
  const d = desk();
  d.open({ subject: '=HYPERLINK("x")', name: 'Card: "Printer", left' });
  d.open({ subject: 'Plain one' });
  const all = d.csv([]);
  assert.strictEqual(all.count, 2);
  const lines = all.text.trim().split('\r\n');
  assert.strictEqual(lines[0], 'Ticket,Subject,Element,Opened from,Opened,Status');
  assert.ok(lines.some((l) => l.startsWith('#0001,"\'=HYPERLINK(""x"")","Card: ""Printer"", left",Help,2026-12-13T14:02:00.000Z,open')), lines.join('\n'));
  assert.strictEqual(d.csv([2]).count, 1);
});

test('the folder path for each system', () => {
  assert.strictEqual(T.folderFor('win32', 'Bambu Studio Glass'), '%APPDATA%\\Bambu Studio Glass');
  assert.strictEqual(T.folderFor('darwin', 'Bambu Studio Glass'), '~/Library/Application Support/Bambu Studio Glass');
  assert.strictEqual(T.folderFor('linux', 'Bambu Studio Glass'), '~/.config/Bambu Studio Glass');
  assert.deepStrictEqual(['win32', 'darwin', 'linux'].map(T.managerFor), ['File Explorer', 'Finder', 'the file manager']);
});

test('the desk never deletes, and is wired into main, the preload, the page and the locks', () => {
  const src = read('app/tickets.cjs');
  assert.ok(!/\b(rmSync|rmdirSync|unlinkSync|trashItem)\b/.test(src), 'nothing is deleted');
  assert.match(src, /shell\.openPath\(dir\)/);
  assert.match(read('app/main.cjs'), /registerTicketsIpc\(\{ ipcMain, app, shell, clipboard, dialog, getWin: \(\) => win \}\)/);
  const pre = read('app/preload.cjs');
  for (const ch of ['tickets:list', 'tickets:open', 'tickets:status', 'tickets:copy-path', 'tickets:open-folder', 'tickets:export']) assert.ok(pre.includes(`'${ch}'`), ch);
  const html = read('app/ui/index.html');
  assert.match(html, /<section id="ws-tickets" class="g-ws" role="tabpanel" aria-label="Support tickets" hidden><\/section>/);
  assert.ok(html.includes('<script src="tickets.js"></script>'));
  assert.match(read('app/ui/shell.js'), /'tickets'[,\]]/);
  assert.match(read('app/ui/locks.js'), /ui\.showWorkspace\('tickets', \{ lock: lock\.id, name: lock\.name, route \}\)/);
  assert.match(read('app/ui/tickets.js'), /Nothing is sent anywhere and nobody is reading/);
});

// Support Tickets: a pretend help desk on this computer for getting back into a locked element.
// A ticket is opened from the unlock prompt, the Locks page or Help. The desk's answer is always
// the same: a lock cannot be reset from inside the app, and the way back in is to remove the app
// data folder, whose exact path it shows. The desk opens that folder in the file manager on
// request; it never deletes anything. Nothing is sent anywhere: tickets are kept in tickets.json.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const FILE = 'tickets.json';
const MAX = 500;
const ROUTES = ['prompt', 'setting', 'help'];
const STATUSES = ['open', 'resolved', 'closed'];

// Where the app data folder sits on each system, for a name like "Bambu Studio Glass".
function folderFor(platform, name) {
  if (platform === 'win32') return `%APPDATA%\\${name}`;
  if (platform === 'darwin') return `~/Library/Application Support/${name}`;
  return `~/.config/${name}`;
}
const managerFor = (platform) => (platform === 'win32' ? 'File Explorer' : platform === 'darwin' ? 'Finder' : 'the file manager');

const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function createTickets({ dir, now = () => Date.now() }) {
  const file = path.join(dir, FILE);
  const load = () => {
    try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(d.tickets) ? d : { next: 1, tickets: [] }; } catch { return { next: 1, tickets: [] }; }
  };
  const save = (d) => {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(d, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };
  const label = (t) => `#${String(t.n).padStart(4, '0')}`;
  const pub = (t) => ({ ...t, label: label(t) });

  function list() { return load().tickets.slice().sort((a, b) => b.n - a.n).map(pub); }

  // open({ lock, name, route, subject }): a new ticket, or the open one already kept for that lock.
  function open({ lock = '', name = '', route = 'help', subject = '' } = {}) {
    const d = load();
    const r = ROUTES.includes(route) ? route : 'help';
    const lockName = String(name || '').trim().slice(0, 80);
    const already = lock && d.tickets.find((t) => t.lock === lock && t.status === 'open');
    if (already) { already.route = r; save(d); return { ok: true, ticket: pub(already), again: true }; }
    const title = String(subject || '').trim().slice(0, 120) || (lockName ? `Locked out of ${lockName}` : 'Locked out of an element');
    const t = { n: d.next || 1, title, lock: String(lock || '').slice(0, 80), lockName, route: r, made: new Date(now()).toISOString(), status: 'open' };
    d.next = t.n + 1;
    d.tickets.push(t);
    if (d.tickets.length > MAX) d.tickets = d.tickets.slice(-MAX);
    save(d);
    return { ok: true, ticket: pub(t) };
  }
  function setStatus(ns, status) {
    if (!STATUSES.includes(status)) return { ok: false, error: 'There is no such status.' };
    const want = new Set((Array.isArray(ns) ? ns : [ns]).map(Number));
    const d = load();
    let changed = 0;
    for (const t of d.tickets) if (want.has(t.n) && t.status !== status) { t.status = status; changed += 1; }
    save(d);
    return { ok: true, changed };
  }
  function csv(ns) {
    const want = ns && ns.length ? new Set(ns.map(Number)) : null;
    const rows = list().filter((t) => !want || want.has(t.n));
    const head = ['Ticket', 'Subject', 'Element', 'Opened from', 'Opened', 'Status'];
    const from = { prompt: 'Unlock prompt', setting: 'Lock setting', help: 'Help' };
    return { count: rows.length, text: [head, ...rows.map((t) => [t.label, t.title, t.lockName, from[t.route], t.made, t.status])].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n' };
  }
  return { list, open, setStatus, csv, file };
}

function registerTicketsIpc({ ipcMain, app, shell, clipboard, dialog, getWin }) {
  const dir = app.getPath('userData');
  const desk = createTickets({ dir });
  const str = (v, max = 120) => (typeof v === 'string' ? v.slice(0, max) : '');
  const nums = (v) => (Array.isArray(v) ? v.slice(0, MAX).map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);
  const where = () => ({ path: dir, manager: managerFor(process.platform), platform: process.platform,
    others: ['win32', 'darwin', 'linux'].map((p) => ({ platform: p, path: p === process.platform ? dir : folderFor(p, path.basename(dir)), manager: managerFor(p) })) });
  ipcMain.handle('tickets:list', () => ({ ok: true, tickets: desk.list(), ...where() }));
  ipcMain.handle('tickets:open', (_e, o) => desk.open({ lock: str(o && o.lock, 80), name: str(o && o.name, 80), route: str(o && o.route, 10), subject: str(o && o.subject) }));
  ipcMain.handle('tickets:status', (_e, ns, status) => desk.setStatus(nums(ns), str(status, 10)));
  ipcMain.handle('tickets:copy-path', () => { clipboard.writeText(dir); return { ok: true, path: dir }; });
  // Opens the app data folder in the file manager; nothing in it is touched.
  ipcMain.handle('tickets:open-folder', async (_e, ns) => {
    const err = await shell.openPath(dir);
    if (err) return { ok: false, error: `The folder could not be opened: ${err}` };
    if (nums(ns).length) desk.setStatus(nums(ns), 'resolved');
    return { ok: true, manager: managerFor(process.platform) };
  });
  ipcMain.handle('tickets:export', async (_e, ns) => {
    const { count, text } = desk.csv(nums(ns));
    const r = await dialog.showSaveDialog(getWin(), { title: 'Export support tickets', defaultPath: 'Support tickets.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(r.filePath, text, { mode: 0o600 });
    return { ok: true, count, file: path.basename(r.filePath) };
  });
  return desk;
}

module.exports = { createTickets, registerTicketsIpc, folderFor, managerFor, ROUTES };

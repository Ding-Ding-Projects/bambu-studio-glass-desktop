'use strict';
// The desktop app's link to a door monitor on the local network (door-monitor/ in this
// repository): its address, its page password, its state, the cool down switch and the print
// queue. The page password is kept encrypted with the operating system's key store (Electron
// safeStorage) and never goes to the page.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { zip } = require('./zip.cjs');

const SOURCE = 'Bambu Studio Glass';
const QUEUE_LIMIT = 1024 * 1024 * 1024;   // the door monitor takes files up to 1 GB
// Where the deployment assistant and the door monitor's own guide are described.
const GUIDE_URL = 'https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/tree/main/door-monitor#readme';

// "192.168.1.20:8790" or "http://monitor.local:8790/" becomes "http://192.168.1.20:8790/".
// Only an address with nothing after the host and port is taken.
function normalizeUrl(input) {
  let text = String(input || '').trim();
  if (!text) throw new Error('Type the address of the door monitor, for example 192.168.1.20:8790.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = 'http://' + text;
  let u;
  try { u = new URL(text); } catch { throw new Error('That is not an address. Type it like 192.168.1.20:8790.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('The door monitor address starts with http:// or https://.');
  if (u.username || u.password) throw new Error('Leave the user name and password out of the address.');
  if ((u.pathname && u.pathname !== '/') || u.search || u.hash) throw new Error('Type only the address and port, with nothing after them.');
  return `${u.protocol}//${u.host}/`;
}

function validPassword(p) { return typeof p === 'string' && p.length >= 8 && p.length <= 200; }

// A plate's G-code wrapped the way Bambu Studio sends a LAN print: a 3MF with Metadata/plate_N.gcode
// and its MD5. The door monitor's queue takes only 3MF files.
function gcodeTo3mf(gcode, plate = 1) {
  const body = Buffer.isBuffer(gcode) ? gcode : Buffer.from(String(gcode), 'utf8');
  const n = Number.isInteger(plate) && plate > 0 ? plate : 1;
  const md5 = crypto.createHash('md5').update(body).digest('hex').toUpperCase();
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="gcode" ContentType="text/x.gcode"/></Types>\n'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n'],
    ['3D/3dmodel.model', `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">${SOURCE}</metadata><resources/><build/></model>\n`],
    [`Metadata/plate_${n}.gcode`, body],
    [`Metadata/plate_${n}.gcode.md5`, md5],
  ]);
}

// What the Door monitor card shows, from the monitor's /api/state answer.
function summarize(state) {
  const s = state && typeof state === 'object' ? state : {};
  const status = s.status || {};
  const jobs = Array.isArray(s.queue && s.queue.jobs) ? s.queue.jobs : [];
  const waiting = jobs.filter((j) => j.state === 'waiting' || j.state === 'retrying');
  const active = jobs.find((j) => ['sending', 'starting', 'printing'].includes(j.state));
  const printer = s.settings && s.settings.printer ? s.settings.printer : {};
  return {
    version: typeof s.version === 'string' ? s.version : '',
    connection: typeof status.connection === 'string' ? status.connection : 'unknown',
    printerSerial: typeof printer.serial === 'string' ? printer.serial : '',
    gcodeState: typeof status.gcodeState === 'string' ? status.gcodeState : null,
    cooldown: !!(s.settings && s.settings.cooldown && s.settings.cooldown.enabled),
    queue: {
      waiting: waiting.length,
      next: waiting[0] ? { name: String(waiting[0].name || ''), plate: Number(waiting[0].plate) || 1 } : null,
      active: active ? { name: String(active.name || ''), plate: Number(active.plate) || 1, state: active.state } : null,
      paused: !!(s.queue && s.queue.settings && s.queue.settings.paused),
      // The jobs still to print, the active one first, for the Queue column on Multi-device.
      list: [...(active ? [active] : []), ...waiting].slice(0, 30).map((j) => ({ name: String(j.name || ''), plate: Number(j.plate) || 1, state: String(j.state || '') })),
    },
  };
}

const ERRORS = {
  'sign-in': 'The door monitor did not take the saved password. Set it again here, or with the deployment assistant.',
  forbidden: 'The door monitor did not take the current password.',
  'password-length': 'Use between 8 and 200 characters.',
  'Not a 3MF file': 'The door monitor takes only 3MF files.',
  'File too large': 'The door monitor takes files up to 1 GB.',
};
const plain = (code, status) => ERRORS[code] || (status ? `The door monitor answered with an error (${status}${code ? `, ${code}` : ''}).` : 'The door monitor could not be reached.');

function createDoorMonitor({ userDataDir, safeStorage, fetchImpl = globalThis.fetch, timeoutMs = 8000 }) {
  const file = path.join(userDataDir, 'door-monitor.json');
  const load = () => { try { const r = JSON.parse(fs.readFileSync(file, 'utf8')); return r && typeof r.url === 'string' ? r : null; } catch { return null; } };
  let revision = 0;
  const save = (rec) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(rec, null, 2)); revision += 1; };
  const hasAsync = typeof safeStorage.isAsyncEncryptionAvailable === 'function';
  const canEncrypt = async () => (hasAsync ? safeStorage.isAsyncEncryptionAvailable() : safeStorage.isEncryptionAvailable());
  const encrypt = async (t) => Buffer.from(await (hasAsync ? safeStorage.encryptStringAsync(t) : safeStorage.encryptString(t))).toString('base64');
  const decrypt = async (b64) => {
    const buf = Buffer.from(b64, 'base64');
    if (!hasAsync) return safeStorage.decryptString(buf);
    const r = await safeStorage.decryptStringAsync(buf);
    return typeof r === 'string' ? r : r.result;
  };
  const password = async (rec) => { try { return (await canEncrypt()) ? await decrypt(rec.pw) : null; } catch { return null; } };

  async function call(url, pw, route, { method = 'GET', json, body, headers = {} } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const h = { 'x-monitor-password': pw, ...headers };
      let payload = body;
      if (json !== undefined) { payload = JSON.stringify(json); h['content-type'] = 'application/json'; }
      const res = await fetchImpl(new URL(route, url), { method, headers: h, body: payload, signal: ctrl.signal, redirect: 'error' });
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      if (!res.ok) return { ok: false, status: res.status, error: plain(data && data.error, res.status) };
      return { ok: true, data };
    } catch {
      return { ok: false, error: `The door monitor at ${url} did not answer. Check that it is running and that this computer can reach it.` };
    } finally { clearTimeout(timer); }
  }
  const changed = () => ({ ok: false, error: 'The door monitor configuration changed. Review the job and try again.' });
  function current(snapshot) {
    const now = load();
    return snapshot.revision === revision && now?.url === snapshot.rec.url && now?.pw === snapshot.rec.pw;
  }

  async function withSaved(fn, snapshot) {
    if (snapshot && !current(snapshot)) return changed();
    const rec = snapshot?.rec || load();
    if (!rec) return { ok: false, error: 'No door monitor is set up in this app yet.' };
    const pw = await password(rec);
    if (!pw) return { ok: false, error: 'The saved page password cannot be read on this computer. Connect to the door monitor again.' };
    if (snapshot && !current(snapshot)) return changed();
    return fn(rec, pw);
  }

  const state = (snapshot) => withSaved(async (rec, pw) => {
    const result = await call(rec.url, pw, 'api/state');
    if (snapshot && !current(snapshot)) return changed();
    return result.ok ? { ok: true, url: rec.url, state: summarize(result.data) } : { ...result, url: rec.url };
  }, snapshot);

    // Hands a sliced plate to the door monitor's queue. A .3mf goes as it is; G-code is wrapped first.
  function queue(localPath, { plate = 1 } = {}, snapshot) {
    return withSaved(async (rec, pw) => {
      const ext = path.extname(localPath).toLowerCase();
      if (ext !== '.gcode' && ext !== '.3mf') return { ok: false, error: 'Only .gcode and .3mf files can be queued.' };
      const size = fs.statSync(localPath).size;
      if (size > QUEUE_LIMIT) return { ok: false, error: ERRORS['File too large'] };
      const raw = fs.readFileSync(localPath);
      const body = ext === '.3mf' ? raw : gcodeTo3mf(raw, plate);
      if (body.subarray(0, 2).toString('latin1') !== 'PK') return { ok: false, error: ERRORS['Not a 3MF file'] };
      const base = path.basename(localPath).replace(/\.gcode\.3mf$|\.3mf$|\.gcode$/i, '');
      const name = `${base}.3mf`;
      const params = Buffer.from(JSON.stringify({ source: SOURCE, meta: {} }), 'utf8').toString('base64');
      const route = `api/queue?name=${encodeURIComponent(name)}&plate=${Number.isInteger(plate) && plate > 0 ? plate : 1}`;
      if (snapshot && !current(snapshot)) return changed();
      const r = await call(rec.url, pw, route, { method: 'POST', body, headers: { 'content-type': 'application/octet-stream', 'x-print-params': params } });
      return r.ok ? { ok: true, name, position: r.data && r.data.position } : r;
    }, snapshot);
  }

  return {
    info() { const rec = load(); return { configured: !!rec, url: rec ? rec.url : null, guide: GUIDE_URL }; },
    async connect({ url, password: pw } = {}) {
      let address;
      try { address = normalizeUrl(url); } catch (e) { return { ok: false, error: e.message }; }
      if (!validPassword(pw)) return { ok: false, error: 'The page password has between 8 and 200 characters.' };
      if (!(await canEncrypt())) return { ok: false, error: 'This computer has no secure key store, so the page password cannot be saved.' };
      const r = await call(address, pw, 'api/state');
      if (!r.ok) return r;
      save({ url: address, pw: await encrypt(pw) });
      return { ok: true, url: address, state: summarize(r.data) };
    },
    forget() { try { fs.rmSync(file, { force: true }); revision += 1; } catch { /* already gone */ } return { ok: true }; },
    state: () => state(),
    async password() { const rec = load(); return rec ? password(rec) : null; },
    setPassword(next) {
      return withSaved(async (rec, pw) => {
        if (!validPassword(next)) return { ok: false, error: 'Use between 8 and 200 characters.' };
        const r = await call(rec.url, pw, 'api/password', { method: 'POST', json: { password: next, current: pw } });
        if (!r.ok) return r;
        save({ url: rec.url, pw: await encrypt(next) });
        return { ok: true };
      });
    },
    cooldown(enabled) {
      if (typeof enabled !== 'boolean') return Promise.resolve({ ok: false, error: 'Cool down is on or off.' });
      return withSaved(async (rec, pw) => {
        const r = await call(rec.url, pw, 'api/cooldown', { method: 'POST', json: { enabled } });
        return r.ok ? { ok: true, cooldown: !!(r.data && r.data.settings && r.data.settings.cooldown && r.data.settings.cooldown.enabled) } : r;
      });
    },
    queue,
    operation() {
      const rec = load();
      if (!rec) return null;
      const snapshot = { rec, revision };
      return { url: rec.url, state: () => state(snapshot), queue: (localPath, options) => queue(localPath, options, snapshot) };
    },
  };
}

// The IPC side. The page asks; the address and password never leave the main process except the
// address, which the card shows.
function registerDoorMonitorIpc({ ipcMain, safeStorage, app, shell, clipboard, checked, printJobs }) {
  const monitor = createDoorMonitor({ userDataDir: app.getPath('userData'), safeStorage });
  let clearTimer = null;
  ipcMain.handle('monitor:info', () => monitor.info());
  ipcMain.handle('monitor:connect', (_e, input) => monitor.connect(input));
  ipcMain.handle('monitor:forget', () => monitor.forget());
  ipcMain.handle('monitor:state', () => monitor.state());
  ipcMain.handle('monitor:set-password', (_e, next) => monitor.setPassword(next));
  ipcMain.handle('monitor:cooldown', (_e, on) => monitor.cooldown(on));
  ipcMain.handle('monitor:queue', (_e, p, opts) => {
    let local; try { local = checked(p); } catch (e) { return { ok: false, error: e.message }; }
    if (printJobs && printJobs.mode(local) !== 'normal') {
      return { ok: false, error: 'Quick preparation requires a direct connection to verify the printer and nozzle.' };
    }
    return monitor.queue(local, { plate: Number(opts && opts.plate) || 1 });
  });
  ipcMain.handle('monitor:open', () => { const i = monitor.info(); if (i.url) shell.openExternal(i.url); return { ok: !!i.url }; });
  ipcMain.handle('monitor:guide', () => { shell.openExternal(GUIDE_URL); return { ok: true }; });
  // The password goes to the clipboard and is cleared after 30 seconds, if nothing else was copied since.
  ipcMain.handle('monitor:copy-password', async () => {
    const pw = await monitor.password();
    if (!pw) return { ok: false, error: 'No page password is saved in this app.' };
    clipboard.writeText(pw);
    clearTimeout(clearTimer);
    clearTimer = setTimeout(() => { if (clipboard.readText() === pw) clipboard.clear(); }, 30000);
    return { ok: true };
  });
}

module.exports = { createDoorMonitor, registerDoorMonitorIpc, normalizeUrl, gcodeTo3mf, summarize, GUIDE_URL };

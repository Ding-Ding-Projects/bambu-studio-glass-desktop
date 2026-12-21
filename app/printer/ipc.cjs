'use strict';
// Printer IPC for the main process. Access codes are kept encrypted with the
// operating system's key store (Electron safeStorage) and never sent to the page.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const net = require('node:net');
const { LanPrinter, validatePrinter, makePeerCheck } = require('./bambu-lan.cjs');
const { CameraStream, cameraKind, rtspAddress, jpegSize } = require('./camera.cjs');
const { createDiscovery } = require('./discovery.cjs');
const { createLocator } = require('./locate.cjs');
const { RtspCamera, findFfmpeg } = require('./rtsp-camera.cjs');
const { DoorTracker, mayPlay, OPEN_CHIMES, CLOSE_CHIMES, findChime, chimeGcode } = require('../door.cjs');
const Models = require('../ui/lib/printer-models.js');
const MelodyModel = require('../ui/lib/melody-model.js');

// The door chime picks, kept for every printer and every project. Off until the person turns it on.
const CHIME_DEFAULTS = { enabled: false, open: 'ding_dong', close: 'dong_ding' };
function cleanChime(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : CHIME_DEFAULTS.enabled,
    open: OPEN_CHIMES.some((c) => c.id === r.open) ? r.open : CHIME_DEFAULTS.open,
    close: CLOSE_CHIMES.some((c) => c.id === r.close) ? r.close : CHIME_DEFAULTS.close,
  };
}
// What a door change plays: the newest change wins when several doors move in one report.
function chimeForEdges(edges, settings, gcodeState) {
  if (!settings.enabled || !edges.length || !mayPlay(gcodeState)) return null;
  const last = edges[edges.length - 1];
  const chime = findChime(last.open ? OPEN_CHIMES : CLOSE_CHIMES, last.open ? settings.open : settings.close);
  return chime.notes.length ? chime : null;
}

// What the window may ask for when it sends a file; anything else is dropped.
function sendOptions(o) {
  const opts = o && typeof o === 'object' ? o : {};
  const plate = Math.trunc(Number(opts.plate));
  const map = Array.isArray(opts.amsMapping) && opts.amsMapping.length <= 32
    && opts.amsMapping.every((n) => Number.isInteger(n) && ((n >= -1 && n < 64) || n === 254)) ? opts.amsMapping.slice() : undefined;
  return {
    start: opts.start !== false,
    plate: plate >= 1 && plate <= 64 ? plate : 1,
    useAms: !!opts.useAms,
    name: typeof opts.name === 'string' ? opts.name.slice(0, 80) : undefined,
    levelling: opts.levelling !== false,
    flowCali: !!opts.flowCali,
    timelapse: !!opts.timelapse,
    amsMapping: map,
    // Which nozzle prints each Ink on a printer with a hotend rack, passed to the network plugin
    // as Bambu Studio's nozzle_mapping. Small whole numbers only.
    nozzleMapping: Array.isArray(opts.nozzleMapping) && opts.nozzleMapping.length <= 32
      && opts.nozzleMapping.every((n) => Number.isInteger(n) && n >= -1 && n < 64) ? opts.nozzleMapping.slice() : undefined,
  };
}

function registerPrinterIpc({ ipcMain, safeStorage, dialog, app, getWin, checked, allow, history, printJobs, beforePrint, beforeUpload, authorizeTarget, printerStore, discovery, locator, pluginSend, createPrinter = (options) => new LanPrinter(options) }) {
  const file = path.join(app.getPath('userData'), 'printers.json');
  const live = new Map();
  const PRINT_EXT = new Set(['.gcode', '.3mf']);
  const chimeFile = path.join(app.getPath('userData'), 'door-chime.json');
  const trackers = new Map();
  const lastChime = new Map();
  const readChime = () => { try { return cleanChime(JSON.parse(fs.readFileSync(chimeFile, 'utf8'))); } catch { return cleanChime(null); } };
  const writeChime = (v) => { fs.mkdirSync(path.dirname(chimeFile), { recursive: true }); fs.writeFileSync(chimeFile, JSON.stringify(v, null, 2)); };
  // Plays the door chime on a door change, while the app is connected and the printer is not printing.
  function onDoors(id, pr, status) {
    if (!trackers.has(id)) trackers.set(id, new DoorTracker());
    const edges = trackers.get(id).observe(status.doors || {});
    if (!edges.length) return;
    emit('printer:door', { id, edges });
    const chime = chimeForEdges(edges, readChime(), status.state);
    if (!chime) return;
    const now = Date.now();
    if (now - (lastChime.get(id) || 0) < 2000) return;   // a door that bounces rings once
    lastChime.set(id, now);
    try { pr.send('gcode-line', { gcode: chimeGcode(chime) }); } catch { /* the connection dropped; nothing to play on */ }
  }

  function readPrinters() {
    if (printerStore) return printerStore.read();
    try {
      if (!fs.lstatSync(file).isFile()) throw new Error('Invalid printer storage');
      const list = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(list) || list.some((record) => !record || typeof record.id !== 'string' ||
          typeof record.serial !== 'string' || typeof record.host !== 'string' || typeof record.code !== 'string')) {
        throw new Error('Invalid printer list');
      }
      return list;
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw new Error('Saved printers could not be read. Check secure storage and try again.');
    }
  }
  const load = () => { try { return readPrinters(); } catch { return []; } };
  function save(list) {
    if (printerStore) return printerStore.save(list);
    try { saveDesktopPrinters(list); }
    catch { throw new Error('The printer storage could not be updated safely.'); }
  }
  function saveDesktopPrinters(list) {
    const directory = path.dirname(file);
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const tmp = path.join(directory, '.printers-' + randomUUID() + '.tmp');
    const bytes = Buffer.from(JSON.stringify(list, null, 2));
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      if (!fs.readFileSync(tmp).equals(bytes)) throw new Error('Printer storage verification failed');
      fs.renameSync(tmp, file);
      if (process.platform !== 'win32') {
        const parent = fs.openSync(directory, 'r');
        try { fs.fsyncSync(parent); } finally { fs.closeSync(parent); }
      }
      if (!fs.readFileSync(file).equals(bytes)) throw new Error('Printer storage verification failed');
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  // A binding names one saved printer as the window last saw it. The address is left out on
  // purpose: a printer keeps its binding when it is found again at a new address.
  const bindings = new Map();
  function bindingFor(record) {
    const previous = bindings.get(record.id);
    if (previous && ['serial', 'code'].every(key => previous[key] === record[key])) return previous.binding;
    const { serial, code } = record;
    const binding = randomUUID();
    bindings.set(record.id, { serial, code, binding });
    return binding;
  }
  function publicView(record) {
    const session = sessions.get(record.id);
    const peer = session && sameDestination(record, session.record) ? live.get(record.id) : null;
    return {
      id: record.id, name: record.name, host: record.host, serial: record.serial,
      binding: bindingFor(record), connection: peer ? session.id : null,
      model: Models.modelOf(record.serial, peer?.status.model || record.model),
      trusted: !!record.fingerprint, status: peer?.status || { state: 'OFFLINE' },
    };
  }
  const nameOf = (id) => { try { const r = load().find((x) => x.id === id); return r ? r.name : ''; } catch { return ''; } };
  const emit = (ch, payload) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, payload); };
  const hasAsync = typeof safeStorage.isAsyncEncryptionAvailable === 'function';
  const canEncrypt = async () => {
    const available = await (hasAsync ? safeStorage.isAsyncEncryptionAvailable() : safeStorage.isEncryptionAvailable());
    return available && (printerStore || process.platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text');
  };
  const encrypt = async (t) => (hasAsync ? safeStorage.encryptStringAsync(t) : safeStorage.encryptString(t));
  const decrypt = async (buf) => {
    if (!hasAsync) return safeStorage.decryptString(buf);
    const r = await safeStorage.decryptStringAsync(buf);
    return typeof r === 'string' ? r : r.result;
  };
  const savedPrinter = id => readPrinters().find(record => record.id === id);
  const sameDestination = (saved, expected) => !!saved &&
    ['id', 'host', 'serial', 'code', 'fingerprint'].every(key => (saved[key] ?? null) === (expected[key] ?? null));
  const secret = async (p) => (await canEncrypt()) ? decrypt(Buffer.from(p.code, 'base64')) : null;

  // The chamber camera: one stream per printer while the Device page asks for it.
  const cams = new Map();
  const lastPicture = new Map();
  function stopCamera(id) {
    const camera = cams.get(id);
    cams.delete(id);
    camera?.stream?.stop();
  }

  // Network discovery: printers announce themselves; nothing is saved until the person adds one.
  let finder = null;
  const getFinder = () => (finder ||= discovery || createDiscovery());
  ipcMain.handle('printer:discover', async () => {
    const { printers: heard, errors } = await getFinder().scan();
    const saved = new Set(load().map((p) => String(p.serial).toUpperCase()));
    return { printers: heard.map((p) => ({ ...p, saved: saved.has(p.serial) })), errors };
  });
  app.on('before-quit', () => finder?.stop());

  // A printer whose address changed: found again by its serial, as Bambu Studio does, and saved
  // at the new address. The connection still checks the certificate against the serial and the
  // trusted fingerprint, so a printer can never be swapped by a false announcement.
  // Where addresses must be approved one by one (a hosted instance), only what printers announce
  // is followed and nothing is swept.
  const finderFor = locator === null ? null : (locator || createLocator({ discovery: { list: () => getFinder().list(), scan: (o) => getFinder().scan(o) },
    sweep: authorizeTarget ? null : undefined }));
  const stops = new Map();   // counts the person's disconnects, so a search never undoes one
  function rehome(id, to, how) {
    if (!net.isIPv4(String(to || ''))) return { ok: false };
    let list;
    try { list = readPrinters(); } catch { return { ok: false }; }
    const index = list.findIndex((record) => record.id === id);
    if (index < 0) return { ok: false };
    const from = list[index].host;
    if (from === to) return { ok: true, from, to, same: true };
    // A connection that still works is left alone: the notice may come from a second network.
    if (live.get(id)?.mqtt?.connected) return { ok: false };
    try { authorizeTarget?.(to); }
    catch { return { ok: false, error: `${list[index].name} now answers at ${to}. Approve that address before it can connect.`, to }; }
    list[index] = { ...list[index], host: to };
    try { save(list); } catch { return { ok: false }; }
    emit('printer:moved', { id, name: list[index].name, from, to, how });
    return { ok: true, from, to };
  }
  // Listening starts with the first saved printer and follows its announcements from then on.
  let watching = false;
  function watch() {
    if (watching || locator === null) return;
    let saved = [];
    try { saved = readPrinters(); } catch { return; }
    if (!saved.length) return;
    watching = true;
    try {
      const f = getFinder();
      f.onFound?.((p) => {
        const rec = load().find((x) => String(x.serial).toUpperCase() === p.serial);
        if (rec && rec.host !== p.host && !live.get(rec.id)?.mqtt?.connected) rehome(rec.id, p.host, 'announce');
      });
      f.start?.();
    } catch { watching = false; }
  }

  ipcMain.handle('printer:list', () => {
    watch();
    try { return readPrinters().map(publicView); }
    catch { throw new Error('Saved printers could not be read. Check secure storage and try again.'); }
  });

  ipcMain.handle('printer:add', async (_e, input) => {
    const p = { host: String(input?.host || '').trim(), serial: String(input?.serial || '').trim().toUpperCase(), accessCode: String(input?.accessCode || '').trim(), name: String(input?.name || '').trim().slice(0, 40) };
    const errors = validatePrinter(p);
    const model = Models.known(input?.model);
    if (input?.model && !model) errors.push('Choose a listed printer model or use automatic detection.');
    if (errors.length) return { ok: false, errors };
    try {
      if (!(await canEncrypt())) return { ok: false, errors: [printerStore ? 'Secure device storage is unavailable. Restore it before saving this printer.' : 'This computer has no secure key store, so the access code cannot be saved.'] };
      const encrypted = Buffer.from(await encrypt(p.accessCode));
      if (!printerStore && await decrypt(encrypted) !== p.accessCode) throw new Error('The access code could not be verified');
      const code = encrypted.toString('base64');
      // Keep this read, duplicate check and save together after all asynchronous work.
      const list = readPrinters();
      if (live.has(p.serial) || list.some((x) => String(x.serial).toUpperCase() === p.serial || x.id === p.serial)) {
        return { ok: false, errors: ['This serial is already saved. Choose the existing printer.'] };
      }
      const rec = { id: p.serial, name: p.name || p.serial, host: p.host, serial: p.serial, model, code, fingerprint: null };
      list.push(rec); save(list);
      return { ok: true, printer: publicView(rec) };
    } catch {
      return { ok: false, errors: ['The printer could not be saved. Check secure storage and try again.'] };
    }
  });

  // A disconnect, removal or newer connection invalidates every callback from the old peer.
  const sessions = new Map();
  function disconnect(id) {
    const session = sessions.get(id);
    sessions.delete(id);
    live.delete(id);
    stopCamera(id);
    session?.peer?.disconnect();
  }

  ipcMain.handle('printer:remove', (_e, id) => {
    try {
      const records = readPrinters();
      if (!records.some((record) => record.id === id)) return { ok: false, error: 'Unknown printer.' };
      save(records.filter((record) => record.id !== id));
    } catch { return { ok: false, error: 'The printer could not be removed from secure storage.' }; }
    lastPicture.delete(id);
    bindings.delete(id);
    disconnect(id);
    return { ok: true };
  });

  // Errors that mean nothing answered at the saved address, or something else did.
  const MAYBE_MOVED = /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EHOSTDOWN|ECONNRESET|did not answer in time|different device|closed the connection before/i;
  ipcMain.handle('printer:connect', async (_e, id, expectedBinding, authorize) => {
    watch();
    if (finderFor) {
      const rec = load().find((record) => record.id === id);
      const heard = rec && finderFor.heard?.(rec.serial);
      if (heard && heard.host !== rec.host) rehome(id, heard.host, 'announce');
    }
    const first = await connectNow(id, expectedBinding, authorize);
    if (first.ok || !finderFor || !MAYBE_MOVED.test(String(first.error || ''))) return first;
    const rec = load().find((record) => record.id === id);
    if (!rec) return first;
    const stopped = stops.get(id) || 0;
    emit('printer:searching', { id });
    let found = null;
    try { found = await finderFor.find({ serial: rec.serial, host: rec.host, fingerprint: rec.fingerprint }); } catch { found = null; }
    // The person may have disconnected or removed it while it was being looked for.
    if (!found || sessions.has(id) || (stops.get(id) || 0) !== stopped || !load().some((record) => record.id === id && record.host === rec.host)) return first;
    const moved = rehome(id, found.host, found.how);
    if (!moved.ok) return moved.error ? { ok: false, error: moved.error } : first;
    const again = await connectNow(id, expectedBinding, authorize);
    return again.ok ? { ...again, moved: { from: moved.from, to: moved.to } } : again;
  });

  async function connectNow(id, expectedBinding, authorize) {
    let rec;
    try { rec = readPrinters().find((record) => record.id === id); }
    catch { return { ok: false, error: 'Saved printers could not be read. Check secure storage and try again.' }; }
    if (!rec) return { ok: false, error: 'Unknown printer' };
    if (expectedBinding !== undefined && expectedBinding !== bindingFor(rec)) return { ok: false, error: 'The saved printer changed. Select it again.' };
    disconnect(id);
    const session = { id: randomUUID(), record: { ...rec } };
    sessions.set(id, session);
    const current = () => sessions.get(id) === session;
    const cancelled = { ok: false, error: 'The connection was cancelled.' };
    const assertRecord = () => {
      if (!current() || !sameDestination(savedPrinter(id), session.record)) throw new Error('The saved printer changed. Select it again.');
      authorize?.();
      authorizeTarget?.(session.record.host);
    };
    let code = null; try { code = await secret(rec); } catch { code = null; }
    if (!current()) return cancelled;
    if (!code) {
      disconnect(id);
      return { ok: false, error: printerStore ? 'The saved access code could not be read. Restore the instance’s secure device storage before connecting.' : 'The saved access code cannot be read on this computer. Remove the printer and add it again.' };
    }
    let pr;
    try {
      assertRecord();
      pr = createPrinter({ assertRecord, host: rec.host, serial: rec.serial, accessCode: code, fingerprint: rec.fingerprint });
    } catch {
      if (current()) disconnect(id);
      return cancelled;
    }
    session.peer = pr;
    pr.on('trusted', (fp) => {
      assertRecord();
      session.pendingFingerprint = fp;
    });
    function saveFingerprint(fp) {
      const list = readPrinters();
      const index = list.findIndex(x => sameDestination(x, session.record));
      if (index < 0) throw new Error('The saved printer changed. Select it again.');
      const updated = { ...list[index], fingerprint: fp };
      list[index] = updated;
      save(list);
      session.record = updated;
    }
    trackers.delete(id);
    pr.on('status', (s) => { if (!current()) return; emit('printer:status', { id, status: s }); if (live.get(id) === pr) onDoors(id, pr, s); if (history) history.observe(id, () => nameOf(id), s); });
    pr.on('error', (e) => current() && emit('printer:error', { id, error: e.message }));
    pr.on('close', () => { if (current()) { sessions.delete(id); live.delete(id); stopCamera(id); } });
    try {
      await pr.connect();
      assertRecord();
      if (session.pendingFingerprint) saveFingerprint(session.pendingFingerprint);
    } catch (e) {
      if (!current()) return cancelled;
      disconnect(id);
      return { ok: false, error: e.message };
    }
    if (!current()) { pr.disconnect(); return cancelled; }
    live.set(id, pr);
    return { ok: true, binding: bindingFor(session.record), connection: session.id };
  }

  ipcMain.handle('printer:disconnect', (_e, id) => { stops.set(id, (stops.get(id) || 0) + 1); disconnect(id); return { ok: true }; });

  ipcMain.handle('printer:command', (_e, id, kind, opts) => {
    if (!['pause', 'resume', 'stop', 'light', 'pushall', 'temp', 'speed', 'fan', 'nozzle-exchange'].includes(kind)) return { ok: false, error: 'Unknown command' };
    const pr = live.get(id); if (!pr) return { ok: false, error: 'Connect to the printer first' };
    // The rack moves the toolhead, so never during a print.
    if (kind === 'nozzle-exchange' && ['RUNNING', 'PAUSE', 'PREPARE', 'SLICING'].includes(pr.status?.state)) {
      return { ok: false, error: 'The printer is printing. Change the hotend when the print has finished or been stopped.' };
    }
    // Only plain values cross from the page: a switch, a part name and numbers, each checked again where the command is built.
    const o = { on: !!opts?.on, part: opts?.part === 'bed' ? 'bed' : 'nozzle', target: Number(opts?.target), level: Number(opts?.level), percent: Number(opts?.percent),
      from: Number(opts?.from), to: Number(opts?.to), extruder: opts?.extruder === 0 || opts?.extruder === 1 ? opts.extruder : null };
    try { pr.send(kind, o); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('door:chime-get', () => ({
    settings: readChime(),
    open: OPEN_CHIMES.map(({ id, name }) => ({ id, name })),
    close: CLOSE_CHIMES.map(({ id, name }) => ({ id, name })),
  }));
  ipcMain.handle('door:chime-set', (_e, patch) => {
    const next = cleanChime({ ...readChime(), ...(patch && typeof patch === 'object' ? patch : {}) });
    writeChime(next);
    return { ok: true, settings: next };
  });
  ipcMain.handle('door:chime-preview', (_e, id, open, chimeId) => {
    const pr = live.get(id); if (!pr) return { ok: false, error: 'Connect to the printer first.' };
    const chime = findChime(open ? OPEN_CHIMES : CLOSE_CHIMES, chimeId);
    if (!chime.notes.length) return { ok: false, error: 'Silent plays nothing.' };
    if (!mayPlay(pr.status.state)) return { ok: false, error: 'The printer is printing. A chime never plays during a print.' };
    try { pr.send('gcode-line', { gcode: chimeGcode(chime) }); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });

  // The Melody creator's Play on printer. The G-code is written here from the steps, never taken
  // from the window, and only an idle printer plays it.
  ipcMain.handle('printer:melody-play', (_e, id, raw) => {
    const pr = live.get(id); if (!pr) return { ok: false, error: 'The printer is not connected.' };
    const m = MelodyModel.clean(raw);
    if (!m) return { ok: false, error: 'This tune cannot be played.' };
    const problem = MelodyModel.problem(m, true);
    if (problem) return { ok: false, error: MelodyModel.problemText(problem) };
    if (!mayPlay(pr.status.state)) return { ok: false, error: 'The printer is printing. Play the melody when it is idle.' };
    try { pr.send('gcode-line', { gcode: MelodyModel.toPrinterGcode(m) }); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('printer:pick-file', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Choose a file to print', properties: ['openFile'], filters: [{ name: 'Print files', extensions: ['gcode', '3mf'] }] });
    return r.canceled ? null : allow(r.filePaths[0], PRINT_EXT);
  });

  ipcMain.handle('printer:send', async (_e, id, p, opts, authorize) => {
    const session = sessions.get(id);
    const pr = live.get(id); if (!pr) return { ok: false, error: 'Connect to the printer first' };
    if (session.sending) return { ok: false, error: 'Wait for the active upload to finish.' };
    let local; try { local = checked(p); } catch (e) { return { ok: false, error: e.message }; }
    session.sending = true;
    try {
      const o = sendOptions(opts);
      const assertDestination = () => {
        const rec = savedPrinter(id);
        if (sessions.get(id) !== session || live.get(id) !== pr || session?.peer !== pr ||
            !sameDestination(rec, session.record) || !rec.fingerprint ||
            (opts?.binding !== undefined && opts.binding !== bindingFor(rec)) ||
            (opts?.connection !== undefined && opts.connection !== session.id) ||
            pr.cfg?.host !== rec.host || pr.cfg?.serial !== rec.serial ||
            pr.cfg?.fingerprint !== rec.fingerprint || !pr.mqtt?.connected) {
          throw new Error('The saved printer or its verified connection changed. Review the job again.');
        }
        authorize?.();
        authorizeTarget?.(rec.host);
        return rec;
      };
      const verifyJob = async () => {
        const rec = assertDestination();
        if (!printJobs) return;
        const mode = await printJobs.check(local, publicView(rec), opts?.startupMode);
        if (mode !== 'normal') { o.levelling = false; o.flowCali = false; }
        assertDestination();
      };
      await verifyJob();
      // Bambu Studio starts every print through Bambu's network plugin; do the same when it runs.
      // BSG_PRINT_ROUTE=direct keeps the direct route for troubleshooting.
      let fallback = null;
      if (pluginSend && o.start && process.env.BSG_PRINT_ROUTE !== 'direct' && typeof pr.prepareFile === 'function') {
        const plugged = await sendWithPlugin({ id, pr, local, o, record: opts && opts.record, assertDestination, verifyJob });
        if (plugged.used) return plugged.result;
        fallback = plugged.reason;
      }
      const res = await pr.sendFile(local, { ...o, assertDestination, beforeUpload: () => beforeUpload?.(id, pr), beforePrint: async () => {
        await verifyJob();
        if (beforePrint) await beforePrint(id, pr);
      } },
        (sent, total) => emit('printer:upload', { id, sent, total }));
      if (history) history.noteSend({ printerId: id, printer: nameOf(id), file: local, remote: res && res.name, plate: o.plate, start: o.start, record: opts && opts.record });
      return { ok: true, ...res, route: 'direct', ...(fallback ? { fallback } : {}) };
    } catch (e) { return { ok: false, error: e.message, ...(['upload-uncertain', 'uploaded-not-started', 'start-uncertain'].includes(e.code) ? { code: e.code, retryable: false } : {}) }; }
    finally { session.sending = false; }
  });

  // The plugin route: the same PrintParams and calls as Bambu Studio's PrintJob. Returns
  // { used: false, reason } when nothing was sent and the direct route should be used.
  async function sendWithPlugin({ id, pr, local, o, record, assertDestination, verifyJob }) {
    const rec = assertDestination();
    let code = null; try { code = await secret(rec); } catch { code = null; }
    if (!code) return { used: false, reason: 'The saved access code could not be read for the Bambu network plugin.' };
    const prepared = pr.prepareFile(local, { name: o.name, plate: o.plate, project: true });
    try {
      const attempt = await pluginSend({
        serial: rec.serial, ip: rec.host, accessCode: code, model: pr.status?.model || rec.model,
        file: prepared.path, name: prepared.name, plate: prepared.plate, options: o, connectionType: 'lan',
        // The plugin uploads and starts in one call, so every check runs before it.
        ready: async () => {
          assertDestination();
          await beforeUpload?.(id, pr);
          await verifyJob();
          if (beforePrint) await beforePrint(id, pr);
          assertDestination();
        },
        onProgress: (sent, total) => emit('printer:upload', { id, sent, total }),
      });
      if (!attempt.used) return attempt;
      if (history) history.noteSend({ printerId: id, printer: nameOf(id), file: local, remote: prepared.name, plate: prepared.plate, start: true, record });
      return { used: true, result: { ok: true, name: prepared.name, route: attempt.route } };
    } finally { prepared.cleanup(); }
  }

  ipcMain.handle('printer:camera-start', async (_e, id) => {
    const rec = load().find((x) => x.id === id);
    if (!rec) return { ok: false, error: 'Unknown printer' };
    const printer = live.get(id);
    if (!printer) return { ok: false, error: 'Connect to the printer first.' };
    const video = publicView(rec).model === 'H2C' || cameraKind(rec.serial) === 'rtsp';
    const ffmpeg = video ? findFfmpeg(process.resourcesPath) : null;
    // Without the bundled video helper, X1 and H2 printers get the stream address instead.
    if (video && !ffmpeg) return { ok: false, kind: 'rtsp', address: rtspAddress(rec.host) };
    if (!rec.fingerprint || printer.cfg.fingerprint !== rec.fingerprint) {
      return { ok: false, error: 'Reconnect to verify the printer certificate before opening the camera.' };
    }
    stopCamera(id);
    const attempt = {};
    cams.set(id, attempt);
    const current = () => {
      if (cams.get(id) !== attempt || live.get(id) !== printer) return false;
      const saved = load().find((entry) => entry.id === id);
      return !!saved && ['host', 'serial', 'code', 'fingerprint'].every((key) => saved[key] === rec[key]);
    };
    const cancelled = 'The camera connection was cancelled.';
    let code = null; try { code = await secret(rec); } catch { code = null; }
    const active = current();
    if (!active || !code) {
      if (cams.get(id) === attempt) stopCamera(id);
      return { ok: false, error: active ? 'The saved access code cannot be read on this computer.' : cancelled };
    }

    const verifyPeer = makePeerCheck(rec.serial, rec.fingerprint);
    const check = (certificate) => {
      if (!current()) throw new Error(cancelled);
      verifyPeer(certificate);
    };
    const cam = video ? new RtspCamera({ host: rec.host, accessCode: code, verifyPeer: check, ffmpeg })
      : new CameraStream({ host: rec.host, accessCode: code, verifyPeer: check });
    attempt.stream = cam;
    let sentAt = 0;
    cam.on('frame', (pic) => {
      if (cams.get(id) !== attempt || live.get(id) !== printer) return;
      lastPicture.set(id, pic);
      const now = Date.now();
      if (now - sentAt < 200) return;   // at most five pictures a second go to the page
      sentAt = now;
      emit('printer:camera-frame', { id, jpeg: pic, size: jpegSize(pic) });
    });
    cam.on('error', (e) => {
      if (cams.get(id) !== attempt || live.get(id) !== printer) return;
      stopCamera(id);
      emit('printer:camera-state', { id, state: 'offline', error: e.message });
    });
    cam.start();
    return { ok: true, kind: 'jpeg' };
  });
  ipcMain.handle('printer:camera-stop', (_e, id) => { stopCamera(id); return { ok: true }; });
  ipcMain.handle('printer:camera-save', async (_e, id) => {
    const pic = lastPicture.get(id); if (!pic) return { ok: false, error: 'There is no camera picture yet.' };
    const rec = load().find((x) => x.id === id) || {};
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    const name = `${String(rec.name || 'printer').replace(/[^\w .-]+/g, '_')} camera ${stamp}.jpg`;
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save the camera picture', defaultPath: path.join(app.getPath('pictures'), name), filters: [{ name: 'JPEG picture', extensions: ['jpg'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    try { fs.writeFileSync(r.filePath, pic); return { ok: true, path: r.filePath }; } catch (e) { return { ok: false, error: e.message }; }
  });

  app.on('before-quit', () => { for (const id of cams.keys()) stopCamera(id); for (const id of sessions.keys()) disconnect(id); });
}

module.exports = { registerPrinterIpc, sendOptions, cleanChime, chimeForEdges, CHIME_DEFAULTS };

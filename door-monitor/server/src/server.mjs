// Printer Door Monitor: a small web app that watches the doors of a Bambu Lab printer over
// its LAN link, keeps a log of every opening and closing, and can ring a chime on the
// printer's buzzer when a door moves.

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLOSE_CHIMES, OPEN_CHIMES, chimeGcode, findChime } from './chimes.mjs';
import { CooldownSession, fansGcode } from './cooldown.mjs';
import { mayPlay } from './door.mjs';
import { uploadFile } from './ftps.mjs';
import { History, KINDS, entryFilter } from './history.mjs';
import { sweepFor } from './locate.mjs';
import { PrinterLink } from './printer.mjs';
import { MAX_ATTEMPTS, PrintQueue, START_TIMEOUT_MS, nextAction, printerBusy, printerFree, projectFileCommand, remoteName, retryDelay } from './queue.mjs';
import { KEY_HEADER, LoginLinks, applyProvision, fromLoopback, keyMatches, writeKey } from './provision.mjs';
import { COOKIE, issue, readCookie, valid } from './session.mjs';
import { checkPrinter, doorChimeId, mergeChime, validPassword } from './settings.mjs';
import { Store } from './store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, '..', 'public');
const PORT = Number(process.env.PORT || 8790);
const DATA = process.env.DATA_DIR || path.join(here, '..', 'data');
const VERSION = process.env.APP_VERSION || 'dev';

const store = new Store(DATA);
await store.load();
const provisionKey = await writeKey(DATA);
const loginLinks = new LoginLinks();
// A printer whose address changes is found again by its serial on the same network.
const printer = new PrinterLink({ locate: (o) => sweepFor({ ...o, interfaces: {} }) });
const queue = new PrintQueue(DATA);
await queue.load();
const history = new History(DATA);
await history.init();
history.record('system', 'start', `Monitor ${VERSION} started`);
const streams = new Set();
const openedAt = {};

function broadcast(type, data) {
  const line = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of streams) res.write(line);
}

printer.on('status', (status) => broadcast('status', status));
printer.on('moved', async ({ from, to }) => {
  if (store.config.printer.host !== from) return;
  store.config.printer = { ...store.config.printer, host: to };
  await store.save();
  history.record('system', 'printer', `Printer found again at ${to} (it was ${from}); reconnecting`);
  console.log(`Printer moved from ${from} to ${to}`);
  applyPrinterSettings();
});
printer.on('door', async ({ door, open }) => {
  const now = new Date();
  const gcodeState = printer.status.gcodeState;
  const { chime } = store.config;
  let outcome = 'off';
  if (chime.enabled && chime.doors.includes(door)) {
    const picked = findChime(open ? OPEN_CHIMES : CLOSE_CHIMES, doorChimeId(chime, door, open));
    if (picked.notes.length === 0) outcome = 'silent';
    else if (!mayPlay(gcodeState)) outcome = 'waited-printing';
    else outcome = printer.sendGcode(chimeGcode(picked)) ? `played:${picked.id}` : 'not-connected';
  }
  const event = { time: now.toISOString(), door, open, gcodeState, chime: outcome };
  if (open) openedAt[door] = now.getTime();
  else if (openedAt[door]) {
    event.openSeconds = Math.round((now.getTime() - openedAt[door]) / 1000);
    delete openedAt[door];
  }
  await store.addEvent(event);
  broadcast('door', event);
  history.record('door', door, `${DOOR_NAMES[door] || door} ${open ? 'opened' : 'closed'}${event.openSeconds !== undefined ? ` after ${event.openSeconds} s` : ''}, chime ${outcome}`, { gcodeState, chime: outcome });
  // Opening and closing a door after a finished print counts as taking the part off.
  if (!open && !plateClear) {
    plateClear = true;
    history.record('queue', 'plate', 'Plate taken as clear: a door opened and closed after the print');
    broadcastQueue();
  }
});

// ---- following the printer for the history and the queue ---------------------------

const DOOR_NAMES = { front: 'Front door', top: 'Top cover', left: 'Left door', right: 'Right door' };
let seen = { connection: null, gcodeState: null, printError: 0, hms: [], percentStep: null, tempSampleAt: 0 };
let freeSince = 0;
let plateClear = true;

function observePrinter(s) {
  const now = Date.now();
  if (s.connection !== seen.connection) {
    history.record('connection', s.connection, `Printer link ${s.connection}${s.error ? `: ${s.error}` : ''}`);
    seen.connection = s.connection;
  }
  if (s.gcodeState && s.gcodeState !== seen.gcodeState) {
    const prev = seen.gcodeState;
    history.record('printer', 'state', `${prev || 'unknown'} → ${s.gcodeState}${s.subtask ? `, ${s.subtask}` : ''}`, { from: prev, to: s.gcodeState, subtask: s.subtask });
    if (printerFree(s.gcodeState) && !printerFree(prev)) freeSince = now;
    if (String(s.gcodeState).toUpperCase() === 'FINISH' && printerBusy(prev)) plateClear = false;
    seen.gcodeState = s.gcodeState;
    followJob(s);
  }
  if (s.printError && s.printError !== seen.printError) {
    history.record('error', 'print_error', `Printer error ${s.printError.toString(16).toUpperCase().padStart(8, '0')}`, { code: s.printError });
  }
  seen.printError = s.printError || 0;
  const fresh = (s.hms || []).filter((c) => !seen.hms.includes(c));
  for (const code of fresh) history.record('error', 'hms', `HMS ${code}`, { code });
  seen.hms = s.hms || [];
  if (typeof s.percent === 'number' && printerBusy(s.gcodeState)) {
    const step = Math.floor(s.percent / 10);
    if (step !== seen.percentStep) {
      if (seen.percentStep !== null) history.record('printer', 'progress', `${s.percent}%${s.layer !== null ? `, layer ${s.layer} of ${s.totalLayers}` : ''}${s.remainingMinutes !== null ? `, ${s.remainingMinutes} min left` : ''}`);
      seen.percentStep = step;
    }
  }
  if (now - seen.tempSampleAt >= 5 * 60 * 1000 && s.connection === 'connected' && (s.bedTemp !== null || s.nozzleTemp !== null)) {
    seen.tempSampleAt = now;
    history.record('temperature', 'sample', `Bed ${s.bedTemp ?? '–'} °C, nozzle ${s.nozzleTemp ?? '–'} °C, chamber ${s.chamberTemp ?? '–'} °C`, { bed: s.bedTemp, nozzle: s.nozzleTemp, chamber: s.chamberTemp });
  }
}
printer.on('status', observePrinter);

// ---- the print queue -----------------------------------------------------------------

let queueWait = null;
let sending = false;

function queueSnapshot() {
  return { jobs: queue.publicJobs(), settings: queue.settings, wait: queueWait, plateClear };
}
function broadcastQueue() { broadcast('queue', queueSnapshot()); }

async function failAttempt(job, reason) {
  job.lastError = reason;
  if (job.attempts >= MAX_ATTEMPTS) {
    await queue.finish(job, 'failed', reason);
    history.record('queue', 'failed', `${job.name} failed after ${job.attempts} attempts: ${reason}`, { id: job.id });
  } else {
    job.state = 'retrying';
    job.nextTryAt = new Date(Date.now() + retryDelay(job.attempts)).toISOString();
    await queue.save();
    history.record('queue', 'retry', `${job.name} attempt ${job.attempts} failed: ${reason}. Next try ${job.nextTryAt}`, { id: job.id });
  }
  broadcastQueue();
}

async function followJob(s) {
  const state = String(s.gcodeState || '').toUpperCase();
  const starting = queue.jobs.find((j) => j.state === 'starting');
  if (starting && printerBusy(state)) {
    starting.state = 'printing';
    starting.startedAt = new Date().toISOString();
    await queue.save();
    history.record('queue', 'printing', `${starting.name} started printing (attempt ${starting.attempts})`, { id: starting.id });
    broadcastQueue();
    return;
  }
  const printing = queue.jobs.find((j) => j.state === 'printing');
  if (printing && state === 'FINISH') {
    await queue.finish(printing, 'done');
    history.record('queue', 'done', `${printing.name} finished printing`, { id: printing.id });
    broadcastQueue();
  } else if (printing && state === 'FAILED') {
    // A print that started and then failed is not started again on its own: that could waste
    // filament or print on top of a part. It can be tried again from the queue page.
    await queue.finish(printing, 'failed', 'The print failed or was stopped on the printer');
    history.record('queue', 'failed', `${printing.name} failed or was stopped on the printer`, { id: printing.id });
    broadcastQueue();
  }
}

printer.on('project-reply', async ({ result, reason }) => {
  const job = queue.jobs.find((j) => j.state === 'starting');
  if (!job) return;
  const ok = String(result || '').toLowerCase() === 'success';
  history.record('queue', 'reply', `Printer answered the start of ${job.name}: ${result || 'no result'}${reason ? ` (${reason})` : ''}`, { id: job.id });
  if (!ok && result) await failAttempt(job, `The printer refused the start: ${reason || result}`);
});

async function sendJob(job) {
  const { host, accessCode } = store.config.printer;
  job.state = 'sending';
  job.attempts = (job.attempts || 0) + 1;
  job.nextTryAt = null;
  await queue.save();
  broadcastQueue();
  history.record('queue', 'sending', `Sending ${job.name} to the printer, attempt ${job.attempts}`, { id: job.id });
  try {
    await uploadFile({ host, accessCode, file: queue.filePath(job.id), remoteName: job.remote, onProgress: (bytes) => { job.uploaded = bytes; } });
  } catch (err) {
    await failAttempt(job, `Upload failed: ${err.message}`);
    return;
  }
  const command = projectFileCommand(job, printer.nextSequence());
  if (!printer.request(command)) { await failAttempt(job, 'The printer link dropped before the start command'); return; }
  job.state = 'starting';
  job.sentAt = new Date().toISOString();
  job.startDeadline = new Date(Date.now() + START_TIMEOUT_MS).toISOString();
  await queue.save();
  history.record('queue', 'sent', `${job.name} uploaded and started, waiting for the printer`, { id: job.id });
  broadcastQueue();
}

async function runQueue() {
  if (sending) return;
  const s = printer.status;
  const starting = queue.jobs.find((j) => j.state === 'starting');
  if (starting && Date.parse(starting.startDeadline) < Date.now()) {
    await failAttempt(starting, 'The printer did not start the job within three minutes');
  }
  const action = nextAction(queue, { connected: s.connection === 'connected', gcodeState: s.gcodeState, freeSinceMs: freeSince, cooling: cooldown.phase === 'cooling', plateClear, now: Date.now() });
  const wait = action.wait || null;
  if (wait !== queueWait) { queueWait = wait; broadcastQueue(); }
  if (!action.send) return;
  sending = true;
  try { await sendJob(action.send); } catch (err) { console.error('Queue send failed:', err); } finally { sending = false; }
}
setInterval(() => { runQueue().catch((err) => console.error(err)); }, 2000).unref();

// Receives a print file from Bambu Studio and adds it to the queue. The body is the .3mf file;
// the name, plate and Studio's print options come in headers.
async function receiveJob(req, res, url) {
  const name = String(url.searchParams.get('name') || 'print').slice(0, 120);
  const plate = Number(url.searchParams.get('plate') || 1);
  let params = {};
  const encoded = req.headers['x-print-params'];
  if (encoded) {
    if (encoded.length > 32 * 1024) return send(res, 413, { error: 'params-too-large' });
    try { params = JSON.parse(Buffer.from(String(encoded), 'base64').toString('utf8')); } catch { return send(res, 400, { error: 'invalid-params' }); }
  }
  const id = queue.newId();
  const tmp = queue.filePath(id) + '.part';
  const hash = createHash('md5');
  let size = 0;
  let head = null;
  const limit = 1024 * 1024 * 1024;
  try {
    await new Promise((resolve, reject) => {
      const out = createWriteStream(tmp, { mode: 0o600 });
      req.on('data', (chunk) => {
        size += chunk.length;
        if (!head) head = chunk.subarray(0, 2);
        if (size > limit) { req.destroy(); reject(Object.assign(new Error('File too large'), { status: 413 })); return; }
        hash.update(chunk);
      });
      req.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      req.pipe(out);
    });
    if (size === 0 || !head || head.toString('latin1') !== 'PK') throw Object.assign(new Error('Not a 3MF file'), { status: 400 });
    await rename(tmp, queue.filePath(id));
  } catch (err) {
    await rm(tmp, { force: true });
    return send(res, err.status || 500, { error: err.status ? err.message : 'upload-failed' });
  }
  const job = {
    id, name, plate: Number.isInteger(plate) && plate > 0 ? plate : 1, remote: remoteName(id, name), md5: hash.digest('hex'), size,
    params, meta: params.meta && typeof params.meta === 'object' ? params.meta : {}, source: params.source || 'Bambu Studio Glass',
    state: 'waiting', attempts: 0, createdAt: new Date().toISOString(),
  };
  await queue.add(job);
  history.record('queue', 'queued', `${job.name} (plate ${job.plate}, ${Math.round(size / 1024)} KB) queued from ${job.source}`, { id });
  broadcastQueue();
  const position = queue.jobs.filter((j) => j.state === 'waiting' || j.state === 'retrying').indexOf(job) + 1;
  return send(res, 201, { ok: true, id, position });
}

// The cool down looks at the printer once a second. While the printer is out of reach the
// session keeps its state, and the timeout is checked as soon as it is back.
const cooldown = new CooldownSession();
function cooldownSnapshot() {
  const { bedTemp, chamberTemp } = printer.status;
  return { phase: cooldown.phase, remainingSeconds: Math.ceil(cooldown.remainingMs(Date.now()) / 1000), bed: bedTemp, chamber: chamberTemp };
}
function checkCooldown() {
  if (printer.status.connection !== 'connected') return;
  const { gcodeState, bedTemp, chamberTemp } = printer.status;
  const action = cooldown.observe({ gcodeState, bed: bedTemp, chamber: chamberTemp }, Date.now(), store.config.cooldown.enabled);
  if (action) {
    printer.sendGcode(fansGcode(action === 'on'));
    console.log(`Cool down after print: fans ${action}`);
    history.record('cooldown', 'fans', `Cool down fans ${action}`, { bed: bedTemp, chamber: chamberTemp });
  }
  broadcast('cooldown', cooldownSnapshot());
}
setInterval(checkCooldown, 1000).unref();

function applyPrinterSettings() {
  cooldown.reset();
  printer.configure(store.config.printer);
}
applyPrinterSettings();

function send(res, status, body, headers = {}) {
  const json = typeof body !== 'string';
  res.writeHead(status, {
    'content-type': json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(json ? JSON.stringify(body) : body);
}

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16 * 1024) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

function authed(req) {
  if (!store.hasPassword()) return false;
  if (valid(store.config.sessionKey, readCookie(req.headers.cookie))) return true;
  // Apps such as Bambu Studio sign each request with the monitor password instead of a cookie.
  const given = req.headers['x-monitor-password'];
  return typeof given === 'string' && given.length > 0 && given.length <= 200 && store.checkPassword(given);
}

function sessionCookie(token) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${30 * 24 * 3600}`;
}

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/i18n.js': ['i18n.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  // The glass look: the interface kit this repository's desktop app uses, and the layer over the page.
  '/glass.css': ['glass.css', 'text/css; charset=utf-8'],
  '/glass.js': ['glass.js', 'text/javascript; charset=utf-8'],
  '/kit/kit.css': ['kit/kit.css', 'text/css; charset=utf-8'],
  '/kit/kit.js': ['kit/kit.js', 'text/javascript; charset=utf-8'],
  '/kit/match.js': ['kit/match.js', 'text/javascript; charset=utf-8'],
  '/kit/fonts/inter-latin-wght-normal.woff2': ['kit/fonts/inter-latin-wght-normal.woff2', 'font/woff2'],
  '/kit/fonts/inter-latin-ext-wght-normal.woff2': ['kit/fonts/inter-latin-ext-wght-normal.woff2', 'font/woff2'],
  '/kit/fonts/manrope-latin-wght-normal.woff2': ['kit/fonts/manrope-latin-wght-normal.woff2', 'font/woff2'],
  '/kit/fonts/manrope-latin-ext-wght-normal.woff2': ['kit/fonts/manrope-latin-ext-wght-normal.woff2', 'font/woff2'],
};

// The interface kit is the desktop app's own. The container image carries a copy in
// public/kit (see the Dockerfile and dev/sync-kit.mjs); run from this repository without a
// copy, the files are read straight from app/ui, so there is one kit and no second version.
const KIT_COPY = existsSync(path.join(PUBLIC, 'kit', 'kit.css'));
const APP_UI = path.join(here, '..', '..', '..', 'app', 'ui');
function staticFile(file) {
  if (!file.startsWith('kit/') || KIT_COPY) return path.join(PUBLIC, file);
  const rest = file.slice('kit/'.length);
  return path.join(APP_UI, rest === 'match.js' ? 'lib/match.js' : rest);
}

function chimeLists() {
  const shape = (list) => list.map(({ id, name, yue, notes }) => ({ id, name, yue, silent: notes.length === 0 }));
  return { open: shape(OPEN_CHIMES), close: shape(CLOSE_CHIMES) };
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;

  if (req.method === 'GET' && STATIC[p]) {
    const [file, type] = STATIC[p];
    const full = staticFile(file);
    // Fonts are binary and never change, so they go out as bytes and may be cached.
    if (type === 'font/woff2') {
      res.writeHead(200, { 'content-type': type, 'cache-control': 'public, max-age=604800', 'x-content-type-options': 'nosniff' });
      return res.end(await readFile(full));
    }
    return send(res, 200, await readFile(full, 'utf8'), { 'content-type': type, 'cache-control': 'no-cache' });
  }
  if (req.method === 'GET' && p === '/healthz') return send(res, 200, { ok: true, version: VERSION, features: ['queue', 'history'] });

  // A one-time sign-in link from provisioning: signs this browser in and opens the monitor.
  // A used or expired link just lands on the sign-in screen.
  if (req.method === 'GET' && p.startsWith('/login/')) {
    const ok = store.hasPassword() && loginLinks.use(p.slice('/login/'.length));
    return send(res, 302, '', { location: '/', ...(ok ? { 'set-cookie': sessionCookie(issue(store.config.sessionKey)) } : {}) });
  }
  if (req.method === 'POST' && p === '/api/provision') {
    if (!fromLoopback(req.socket.remoteAddress) || !keyMatches(provisionKey, req.headers[KEY_HEADER])) return send(res, 403, { error: 'forbidden' });
    const result = await applyProvision(store, await body(req));
    if (result.error) return send(res, 400, result);
    if (result.printerChanged) applyPrinterSettings();
    broadcast('cooldown-setting', store.config.cooldown);
    return send(res, 200, {
      ok: true,
      passwordSet: result.passwordSet,
      hasPassword: store.hasPassword(),
      login: store.hasPassword() ? `/login/${loginLinks.issue()}` : null,
      settings: store.publicSettings(),
      version: VERSION,
    });
  }

  if (req.method === 'GET' && p === '/api/session') {
    return send(res, 200, { needsPassword: !store.hasPassword(), authed: authed(req), version: VERSION });
  }
  if (req.method === 'POST' && p === '/api/password') {
    // First run only: the first visitor sets the password. Afterwards it changes only when signed in.
    const { password, current } = await body(req);
    if (!validPassword(password)) return send(res, 400, { error: 'password-length' });
    if (store.hasPassword() && !(authed(req) && store.checkPassword(current))) return send(res, 403, { error: 'forbidden' });
    await store.setPassword(password);
    return send(res, 200, { ok: true }, { 'set-cookie': sessionCookie(issue(store.config.sessionKey)) });
  }
  if (req.method === 'POST' && p === '/api/login') {
    const { password } = await body(req);
    if (!store.checkPassword(password)) {
      await new Promise((r) => setTimeout(r, 600));
      return send(res, 401, { error: 'wrong-password' });
    }
    return send(res, 200, { ok: true }, { 'set-cookie': sessionCookie(issue(store.config.sessionKey)) });
  }
  if (req.method === 'POST' && p === '/api/logout') {
    return send(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` });
  }

  if (p.startsWith('/api/') && !authed(req)) {
    if (req.headers['x-monitor-password']) await new Promise((r) => setTimeout(r, 600));
    return send(res, 401, { error: 'sign-in' });
  }

  if (req.method === 'GET' && p === '/api/state') {
    return send(res, 200, {
      status: printer.snapshot(),
      settings: store.publicSettings(),
      chimes: chimeLists(),
      cooldown: cooldownSnapshot(),
      events: store.events.slice(-500),
      queue: queueSnapshot(),
      version: VERSION,
    });
  }
  if (req.method === 'POST' && p === '/api/queue') return receiveJob(req, res, url);
  if (req.method === 'GET' && p === '/api/queue') return send(res, 200, queueSnapshot());
  if (req.method === 'POST' && p === '/api/queue/settings') {
    const { paused, waitForClear } = await body(req);
    if (typeof paused === 'boolean') queue.settings.paused = paused;
    if (typeof waitForClear === 'boolean') queue.settings.waitForClear = waitForClear;
    await queue.save();
    history.record('queue', 'settings', `Queue ${queue.settings.paused ? 'paused' : 'running'}, wait for a clear plate ${queue.settings.waitForClear ? 'on' : 'off'}`);
    broadcastQueue();
    return send(res, 200, queueSnapshot());
  }
  if (req.method === 'POST' && p === '/api/queue/plate-clear') {
    plateClear = true;
    history.record('queue', 'plate', 'Plate marked clear from the queue page');
    broadcastQueue();
    return send(res, 200, queueSnapshot());
  }
  const jobAction = /^\/api\/queue\/([0-9a-f]{12})\/(cancel|retry|up|down)$/.exec(p);
  if (req.method === 'POST' && jobAction) {
    const job = queue.find(jobAction[1]);
    if (!job) return send(res, 404, { error: 'not-found' });
    const act = jobAction[2];
    if (act === 'cancel') {
      if (!['waiting', 'retrying', 'failed'].includes(job.state)) return send(res, 409, { error: 'job-' + job.state });
      await queue.finish(job, 'cancelled');
      history.record('queue', 'cancelled', `${job.name} cancelled from the queue page`, { id: job.id });
    } else if (act === 'retry') {
      if (!['retrying', 'failed'].includes(job.state)) return send(res, 409, { error: 'job-' + job.state });
      try { await stat(queue.filePath(job.id)); } catch { return send(res, 409, { error: 'file-missing' }); }
      job.state = 'waiting';
      job.nextTryAt = null;
      if (job.attempts >= MAX_ATTEMPTS) job.attempts = 0;
      await queue.save();
      history.record('queue', 'retry-now', `${job.name} set to try again now`, { id: job.id });
    } else if (!(await queue.move(job.id, act === 'up' ? -1 : 1))) {
      return send(res, 409, { error: 'cannot-move' });
    }
    broadcastQueue();
    return send(res, 200, queueSnapshot());
  }
  if (req.method === 'GET' && p === '/api/history/days') return send(res, 200, { days: await history.days(), kinds: KINDS });
  if (req.method === 'GET' && p === '/api/history/status') return send(res, 200, await history.status());
  if (req.method === 'GET' && (p === '/api/history' || p === '/api/history/export')) {
    let filter;
    try {
      const kinds = (url.searchParams.get('kinds') || '').split(',').filter((k) => KINDS.includes(k));
      filter = entryFilter({ q: url.searchParams.get('q') || '', regex: url.searchParams.get('regex') === '1', kinds });
    } catch {
      return send(res, 400, { error: 'bad-regex' });
    }
    if (p === '/api/history') {
      const day = url.searchParams.get('day') || new Date().toISOString().slice(0, 10);
      return send(res, 200, { day, ...(await history.readDay(day, filter)) });
    }
    const from = url.searchParams.get('from') || '0000-00-00';
    const to = url.searchParams.get('to') || '9999-99-99';
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'content-disposition': `attachment; filename="door-monitor-history-${from}-to-${to}.jsonl"`, 'cache-control': 'no-store' });
    for await (const line of history.range(from, to, filter)) res.write(line + '\n');
    return res.end();
  }
  if (req.method === 'GET' && p === '/api/history/bundle') {
    let file;
    try { file = await history.bundle(); } catch (err) { return send(res, 503, { error: 'git-unavailable' }); }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="door-monitor-history.bundle"', 'cache-control': 'no-store' });
    return createReadStream(file).pipe(res);
  }
  if (req.method === 'GET' && p === '/api/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(`event: status\ndata: ${JSON.stringify(printer.snapshot())}\n\n`);
    res.write(`event: cooldown-setting\ndata: ${JSON.stringify(store.config.cooldown)}\n\n`);
    streams.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(ping); streams.delete(res); });
    return;
  }
  if (req.method === 'POST' && p === '/api/printer') {
    const checked = checkPrinter(await body(req), store.config.printer);
    if (checked.error) return send(res, 400, { error: checked.error });
    store.config.printer = checked.printer;
    await store.save();
    history.record('system', 'printer', `Printer settings changed to ${checked.printer.host} (${checked.printer.serial})`);
    applyPrinterSettings();
    return send(res, 200, { ok: true, settings: store.publicSettings() });
  }
  if (req.method === 'POST' && p === '/api/chime') {
    const patch = await body(req);
    store.config.chime = mergeChime(store.config.chime, patch);
    await store.save();
    return send(res, 200, { ok: true, settings: store.publicSettings() });
  }
  if (req.method === 'POST' && p === '/api/cooldown') {
    const { enabled } = await body(req);
    if (typeof enabled !== 'boolean') return send(res, 400, { error: 'invalid-cooldown' });
    const previous = store.config.cooldown;
    const configured = store.config.cooldownConfigured;
    store.setCooldown(enabled);
    const updated = store.config.cooldown;
    try {
      await store.save();
    } catch (err) {
      if (store.config.cooldown === updated) {
        store.config.cooldown = previous;
        store.config.cooldownConfigured = configured;
      }
      throw err;
    }
    broadcast('cooldown-setting', store.config.cooldown);
    // Turning it off while the fans run stops them at once.
    checkCooldown();
    return send(res, 200, { ok: true, settings: store.publicSettings() });
  }
  if (req.method === 'POST' && p === '/api/setup-done') {
    store.config.setupDone = true;
    await store.save();
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/preview') {
    const { open, id } = await body(req);
    const picked = findChime(open ? OPEN_CHIMES : CLOSE_CHIMES, id);
    if (picked.notes.length === 0) return send(res, 400, { error: 'silent' });
    if (printer.status.connection !== 'connected') return send(res, 409, { error: 'not-connected' });
    if (!mayPlay(printer.status.gcodeState)) return send(res, 409, { error: 'printing' });
    if (!printer.sendGcode(chimeGcode(picked))) return send(res, 409, { error: 'not-connected' });
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'not-found' });
}

const server = createServer((req, res) => {
  route(req, res).catch((err) => {
    if (!res.headersSent) send(res, err.status || 500, { error: err.status ? err.message : 'server-error' });
    else res.end();
    if (!err.status) console.error(err);
  });
});
server.listen(PORT, '0.0.0.0', () => console.log(`Printer Door Monitor ${VERSION} listening on port ${PORT}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    printer.stop();
    history.commit().catch(() => {}).finally(() => history.stop());
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}

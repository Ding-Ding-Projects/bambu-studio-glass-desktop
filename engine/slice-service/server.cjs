// The slice service: a small web server around bsg-slicer, meant to run in a
// container on a network the person trusts. The desktop app sends a model to
// it, waits while it slices and downloads the sliced file back; a browser can
// do the same on the service's own web page. Every call but the health check
// and the page's own files needs the access key.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const packagedPlateModule = path.join(__dirname, 'plate-slice.cjs');
const { plateSliceArgs, requiresFullSlice, sliceProtocolMatches } =
  require(fs.existsSync(packagedPlateModule) ? packagedPlateModule : '../../app/plate-slice.cjs');

const API = 1;
const MODEL_EXT = ['.stl', '.obj', '.bsgp'];
const ID = /^[a-f0-9]{24}$/;
const DEFAULT_PRINTER = 'Bambu Lab A1 0.4 nozzle';
const DEFAULT_VENDOR = 'BBL';
const MAX_OVERRIDES = 64;
const MAX_WAITING = 64;

const cleanName = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 200 && !/[\r\n\0]/.test(v) ? v : null);

// The name a download is saved under: the model's own name with its folder and
// anything a file system or a header could trip on taken out.
function safeFileName(name, fallback = 'model') {
  const base = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
  // Letters and digits of any language stay; only what a file system or a header cannot take is replaced.
  const clean = [...base.normalize('NFC').replace(/[^\p{L}\p{N}\p{M}._ ()+-]/gu, '_')].slice(0, 120).join('').replace(/^\.+/, '').trim();
  return clean || fallback;
}

function gcodeName(modelName) {
  const safe = safeFileName(modelName);
  const ext = path.extname(safe);
  return `${ext ? safe.slice(0, -ext.length) : safe}.gcode`;
}

// The slicer's command, one argument per line, for its --args-file option.
// Names with spaces or quotes never touch a command line this way.
function jobArgs({ resources, model, out, dataDir, settings }) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const args = ['slice', model, '--out', out, '--resources', resources,
    '--vendor', cleanName(s.vendor) || DEFAULT_VENDOR,
    '--printer', cleanName(s.printer) || DEFAULT_PRINTER];
  if (cleanName(s.process)) args.push('--process', s.process);
  for (const ink of Array.isArray(s.inks) ? s.inks.slice(0, 32) : []) {
    if (cleanName(ink)) args.push('--filament', ink);
  }
  if (dataDir) args.push('--data-dir', dataDir);
  let count = 0;
  const overrides = s.overrides && typeof s.overrides === 'object' ? s.overrides : {};
  for (const [key, value] of Object.entries(overrides)) {
    if (count >= MAX_OVERRIDES) break;
    if (!/^[a-z][a-z0-9_]{0,80}$/.test(key)) continue;
    if (value === null || value === undefined || typeof value === 'object') continue;
    const text = String(value);
    if (text.length > 2000 || /[\r\n\0]/.test(text)) continue;
    args.push('--set', `${key}=${text}`);
    count += 1;
  }
  return args.concat(plateSliceArgs(s));
}

// A slice whose print time is not a real, believable number is not handed over
// as a sliced file. A year is far beyond any print this engine is used for.
const LONGEST_PRINT_SECONDS = 366 * 24 * 3600;
function saneResult(res) {
  if (!res || typeof res !== 'object') return false;
  if ('estimated_seconds' in res) {
    const s = res.estimated_seconds;
    if (typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s > LONGEST_PRINT_SECONDS) return false;
  }
  if (typeof res.estimated_time === 'string' && res.estimated_time.trim().startsWith('-')) return false;
  if ('filament_g' in res && !(Number.isFinite(res.filament_g) && res.filament_g >= 0)) return false;
  return true;
}

function lastJsonLine(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('The slicing engine printed nothing.');
  return JSON.parse(lines[lines.length - 1]);
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', (d) => hash.update(d)).on('end', () => resolve(hash.digest('hex')));
  });
}

function sameKey(given, key) {
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(String(key)).digest();
  return crypto.timingSafeEqual(a, b);
}

// The access key: taken from the environment, else read from the data folder,
// else made once and saved there. It is never written to the log.
function loadKey(dataDir, given) {
  if (given) return { key: String(given), made: false };
  const file = path.join(dataDir, 'access-key');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved.length >= 24) return { key: saved, made: false, file };
  } catch { /* made below */ }
  const key = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(file, `${key}\n`, { mode: 0o600 });
  return { key, made: true, file };
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
};
const PAGE_FILES = { '/': 'index.html', '/index.html': 'index.html', '/app.css': 'app.css', '/app.js': 'app.js', '/logic.js': 'logic.js' };
// The page is drawn with the desktop app's own interface kit, so both look the same.
const KIT_FILES = { '/kit.css': 'kit.css', '/kit.js': 'kit.js', '/lib/match.js': path.join('lib', 'match.js') };
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function createService(options = {}) {
  const dataDir = path.resolve(options.dataDir || process.env.BSG_SERVICE_DATA || path.join(process.cwd(), 'slice-service-data'));
  const jobsDir = path.join(dataDir, 'jobs');
  fs.mkdirSync(jobsDir, { recursive: true });
  const slicerCommand = options.slicerCommand || [options.slicer || process.env.BSG_SLICER || 'bsg-slicer'];
  const resources = options.resources || process.env.BSG_SLICER_RESOURCES || '';
  const parallel = Math.max(1, Math.min(16, Number(options.parallel || process.env.BSG_SERVICE_PARALLEL) || 2));
  const keepMs = Math.max(60000, (Number(options.keepHours || process.env.BSG_SERVICE_KEEP_HOURS) || 24) * 3600000);
  const maxBytes = Math.max(1024, (Number(options.maxMb || process.env.BSG_SERVICE_MAX_MB) || 256) * 1048576);
  const sliceTimeoutMs = Number(options.sliceTimeoutMs) || 1800000;
  const webDir = options.webDir || path.join(__dirname, 'web');
  // In the container the kit and the fonts are copied to web/kit; in the
  // repository they are read from the app's own folder.
  const kitDirs = [options.kitDir, path.join(webDir, 'kit'), path.join(__dirname, '..', '..', 'app', 'ui')].filter(Boolean);
  const fontDirs = kitDirs.map((d) => path.join(d, 'fonts'));
  const { key, made, file: keyFile } = loadKey(dataDir, options.key || process.env.BSG_SERVICE_KEY);
  const log = options.log || (() => {});

  const jobs = new Map();
  const waiting = [];
  const running = new Map();
  let engineInfo = null;
  const profileCache = new Map();

  const jobDir = (id) => path.join(jobsDir, id);
  const save = (job) => {
    try { fs.writeFileSync(path.join(jobDir(job.id), 'job.json'), JSON.stringify(job)); } catch { /* the folder may be gone */ }
  };
  const view = (job) => ({
    id: job.id, name: job.name, state: job.state, percent: job.percent, text: job.text,
    created: job.created, finished: job.finished || null, modelBytes: job.modelBytes,
    gcodeBytes: job.gcodeBytes || null, gcodeName: job.gcodeName, sha256: job.sha256 || null,
    // Presets the sender left to the engine are filled in from what the engine used.
    printer: job.settings.printer || (job.result && job.result.printer) || null,
    process: job.settings.process || (job.result && job.result.process) || null,
    inks: job.settings.inks && job.settings.inks.length ? job.settings.inks : ((job.result && job.result.filaments) || []),
    result: job.result || null, error: job.error || null, code: job.state === 'failed' ? job.code || 'engine' : null,
    expires: job.created + keepMs,
  });

  // Jobs left from an earlier start: finished ones are listed again, anything
  // that was still waiting or slicing is marked as failed.
  for (const id of fs.readdirSync(jobsDir)) {
    if (!ID.test(id)) continue;
    try {
      const job = JSON.parse(fs.readFileSync(path.join(jobDir(id), 'job.json'), 'utf8'));
      if (job.id !== id) continue;
      if (job.state === 'waiting' || job.state === 'slicing') {
        job.state = 'failed'; job.error = 'The service restarted before this slice finished.'; job.finished = Date.now();
        save(job);
      }
      jobs.set(id, job);
    } catch { /* a folder without a readable record is removed by the cleanup */ }
  }

  function remove(id) {
    const child = running.get(id);
    if (child) { try { child.kill(); } catch { /* already gone */ } }
    const at = waiting.indexOf(id);
    if (at >= 0) waiting.splice(at, 1);
    jobs.delete(id);
    fs.rmSync(jobDir(id), { recursive: true, force: true });
  }

  function cleanup(now = Date.now()) {
    for (const [id, job] of jobs) {
      if (job.created + keepMs <= now) remove(id);
    }
    for (const id of fs.readdirSync(jobsDir)) {
      if (!jobs.has(id)) fs.rmSync(path.join(jobsDir, id), { recursive: true, force: true });
    }
  }
  const cleanupTimer = setInterval(cleanup, Math.min(keepMs, 600000));
  cleanupTimer.unref();

  function runSlicerOnce(args, { onProgress, onChild, timeoutMs = sliceTimeoutMs } = {}) {
    return new Promise((resolve) => {
      let child;
      try {
        child = spawn(slicerCommand[0], slicerCommand.slice(1).concat(args), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        resolve({ ok: false, error: `The slicing engine could not start: ${err.message}` });
        return;
      }
      if (onChild) onChild(child);
      let out = ''; let errTail = ''; let pending = ''; let done = false;
      const finish = (res) => { if (!done) { done = true; clearTimeout(timer); resolve(res); } };
      const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } finish({ ok: false, code: 'timeout', error: 'The slicing engine took too long and was stopped.' }); }, timeoutMs);
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      child.stdout.on('data', (d) => { out = (out + d).slice(-4000000); });
      child.stderr.on('data', (d) => {
        pending += d;
        const lines = pending.split(/\r?\n/);
        pending = lines.pop();
        for (const line of lines) {
          const t = line.trim();
          if (!t) continue;
          if (t.startsWith('{')) {
            try {
              const j = JSON.parse(t);
              if (typeof j.percent === 'number' && onProgress) { onProgress({ percent: Math.max(0, Math.min(100, j.percent)), text: String(j.text || '').slice(0, 200) }); continue; }
            } catch { /* kept as a note */ }
          }
          errTail = (`${errTail}${t}\n`).slice(-2000);
        }
      });
      child.on('error', (err) => finish({ ok: false, error: `The slicing engine could not start: ${err.message}` }));
      child.on('close', (code, signal) => {
        try {
          const res = lastJsonLine(out);
          if (res && typeof res === 'object') { finish(res); return; }
        } catch { /* reported below */ }
        finish({ ok: false, code: signal ? 'stopped' : 'engine', error: signal ? 'The slicing engine was stopped.' : `The slicing engine stopped with code ${code}. ${errTail.trim().split('\n').pop() || ''}`.trim() });
      });
    });
  }

  async function runJob(id) {
    const job = jobs.get(id);
    if (!job) return;
    const dir = jobDir(id);
    job.state = 'slicing'; job.percent = 0; job.text = 'Starting'; job.started = Date.now();
    save(job);
    const argsFile = path.join(dir, 'job.args');
    const out = path.join(dir, 'out.gcode');
    // Each slice gets its own engine work folder. Two engines sharing one wrote over each other's temporary files.
    const engineData = path.join(dir, 'engine');
    fs.rmSync(engineData, { recursive: true, force: true });
    fs.mkdirSync(engineData, { recursive: true });
    fs.writeFileSync(argsFile, `${jobArgs({ resources, model: path.join(dir, job.modelFile), out, dataDir: engineData, settings: job.settings }).join('\n')}\n`);
    const res = await runSlicerOnce(['--args-file', argsFile], {
      onChild: (child) => running.set(id, child),
      onProgress: (p) => { job.percent = p.percent; job.text = p.text; },
    });
    running.delete(id);
    fs.rmSync(engineData, { recursive: true, force: true });
    if (!jobs.has(id)) return; // removed while it ran
    job.finished = Date.now();
    // A result whose print time is not a real number is not handed over as a sliced file.
    if (res.ok && !sliceProtocolMatches(res, job.settings)) {
      res.ok = false; res.code = 'plate-protocol'; res.error = 'The slicing engine did not confirm the applied plate settings.';
    }
    if (res.ok && !saneResult(res)) { res.ok = false; res.code = 'bad-result'; res.error = 'The slicing engine gave a result that cannot be right. Try again.'; }
    if (res.ok && fs.existsSync(out)) {
      job.sha256 = await sha256File(out);
      job.gcodeBytes = fs.statSync(out).size;
      const result = { ...res }; delete result.gcode;
      job.result = result; job.state = 'done'; job.percent = 100; job.text = 'Sliced';
    } else {
      job.state = 'failed';
      const why = String(res.error || 'The slicing engine did not write a sliced file.').slice(0, 600);
      job.error = why.charAt(0).toUpperCase() + why.slice(1);
      job.code = res.code || 'engine';
      fs.rmSync(out, { force: true });
    }
    save(job);
  }

  function pump() {
    while (pumping < parallel && waiting.length) {
      const id = waiting.shift();
      pumping += 1;
      runJob(id).catch((err) => {
        const job = jobs.get(id);
        if (job) { job.state = 'failed'; job.error = String(err.message || err).slice(0, 600); job.finished = Date.now(); save(job); }
      }).finally(() => { pumping -= 1; running.delete(id); pump(); });
    }
  }
  let pumping = 0;

  const send = (res, status, body, headers = {}) => {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(text);
  };
  const fail = (res, status, code, error) => send(res, status, { ok: false, code, error });

  function authorized(req) {
    const h = String(req.headers.authorization || '');
    return h.startsWith('Bearer ') && sameKey(h.slice(7).trim(), key);
  }

  function servePage(req, res, pathname) {
    let file = null;
    if (PAGE_FILES[pathname]) file = path.join(webDir, PAGE_FILES[pathname]);
    if (KIT_FILES[pathname]) file = kitDirs.map((d) => path.join(d, KIT_FILES[pathname])).find((f) => fs.existsSync(f)) || null;
    const font = /^\/fonts\/([A-Za-z0-9._-]+\.(?:woff2|txt))$/.exec(pathname);
    if (font) file = fontDirs.map((d) => path.join(d, font[1])).find((f) => fs.existsSync(f)) || null;
    if (!file || !fs.existsSync(file)) return false;
    const body = fs.readFileSync(file);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': body.length,
      'Cache-Control': font ? 'public, max-age=86400' : 'no-cache', 'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }

  async function engine() {
    if (!engineInfo) {
      const res = await runSlicerOnce(['version'], { timeoutMs: 30000 });
      if (res && res.ok) engineInfo = res;
      return res;
    }
    return engineInfo;
  }

  async function profiles(printer) {
    const name = cleanName(printer) || '';
    if (profileCache.has(name)) return profileCache.get(name);
    const args = ['profiles', '--resources', resources, '--vendor', DEFAULT_VENDOR];
    if (name) args.push('--printer', name);
    const res = await runSlicerOnce(args, { timeoutMs: 120000 });
    if (res && res.ok && profileCache.size < 200) profileCache.set(name, res);
    return res;
  }

  async function receiveModel(req, res) {
    let settings;
    try {
      settings = JSON.parse(Buffer.from(String(req.headers['x-bsg-job'] || ''), 'base64url').toString('utf8'));
    } catch { settings = null; }
    if (!settings || typeof settings !== 'object') { fail(res, 400, 'bad-job', 'The job settings could not be read.'); req.resume(); return; }
    try { plateSliceArgs(settings); } catch (err) {
      fail(res, 400, 'plate-settings', err.message); req.resume(); return;
    }
    const name = safeFileName(settings.name);
    const ext = path.extname(name).toLowerCase();
    if (!MODEL_EXT.includes(ext)) { fail(res, 415, 'bad-model', `Only ${MODEL_EXT.join(' and ')} models can be sliced.`); req.resume(); return; }
    if (ext === '.bsgp') settings.positionedPlate = true;
    if ((requiresFullSlice(settings) || plateSliceArgs(settings).length) && (await engine())?.plate_protocol !== 1) {
      fail(res, 409, 'plate-protocol', 'Update the slicing engine to accept positioned models or plate settings.');
      req.resume(); return;
    }
    if (settings.painted === true && (await engine())?.plate_paint !== 1) {
      fail(res, 409, 'plate-paint', 'Update the slicing engine to slice painted supports, seams or colours.');
      req.resume(); return;
    }
    if (settings.objectSettings === true && (await engine())?.plate_object_settings !== 1) {
      fail(res, 409, 'plate-object-settings', 'Update the slicing engine to slice the settings a project keeps on its objects.');
      req.resume(); return;
    }
    const length = Number(req.headers['content-length']);
    if (!Number.isFinite(length) || length <= 0) { fail(res, 411, 'no-length', 'The model is empty or its size was not given.'); req.resume(); return; }
    if (length > maxBytes) { fail(res, 413, 'too-large', `The model is larger than ${Math.round(maxBytes / 1048576)} MB.`); req.resume(); return; }
    if (waiting.length >= MAX_WAITING) { fail(res, 429, 'queue-full', 'Too many models are waiting. Try again in a moment.'); req.resume(); return; }

    const id = crypto.randomBytes(12).toString('hex');
    const dir = jobDir(id);
    fs.mkdirSync(dir, { recursive: true });
    const modelFile = `model${ext}`;
    const target = fs.createWriteStream(path.join(dir, modelFile), { mode: 0o600 });
    let got = 0; let failed = false;
    const abort = (status, code, error) => {
      if (failed) return;
      failed = true;
      target.destroy();
      fs.rmSync(dir, { recursive: true, force: true });
      if (!res.headersSent) fail(res, status, code, error);
      req.destroy();
    };
    req.on('data', (d) => { got += d.length; if (got > maxBytes || got > length) abort(413, 'too-large', 'The model is larger than its stated size.'); });
    req.on('error', () => abort(400, 'upload-broken', 'The upload stopped before the whole model arrived.'));
    req.on('aborted', () => abort(400, 'upload-broken', 'The upload stopped before the whole model arrived.'));
    req.pipe(target);
    target.on('error', () => abort(500, 'storage', 'The model could not be stored.'));
    target.on('finish', () => {
      if (failed) return;
      if (got !== length) { abort(400, 'upload-broken', 'The upload stopped before the whole model arrived.'); return; }
      const job = {
        id, name, modelFile, modelBytes: got, gcodeName: gcodeName(name), state: 'waiting', percent: 0, text: 'Waiting',
        created: Date.now(),
        settings: {
          vendor: cleanName(settings.vendor) || undefined,
          printer: cleanName(settings.printer) || undefined, process: cleanName(settings.process) || undefined,
          inks: Array.isArray(settings.inks) ? settings.inks.filter(cleanName).slice(0, 32) : [],
          overrides: settings.overrides && typeof settings.overrides === 'object' ? settings.overrides : {},
          plateSettings: settings.plateSettings,
          positionedPlate: settings.positionedPlate === true,
          painted: settings.painted === true,
          objectSettings: settings.objectSettings === true,
          startupMode: settings.startupMode,
        },
      };
      jobs.set(id, job); save(job); waiting.push(id);
      send(res, 201, { ok: true, job: view(job) });
      pump();
    });
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://service');
    const p = url.pathname;
    if ((req.method === 'GET' || req.method === 'HEAD') && !p.startsWith('/v1/')) {
      if (!servePage(req, res, p)) fail(res, 404, 'not-found', 'Nothing is here.');
      return;
    }
    if (p === '/v1/health' && req.method === 'GET') { send(res, 200, { ok: true, name: 'bsg-slice-service', api: API }); return; }
    if (!p.startsWith('/v1/')) { fail(res, 405, 'bad-method', 'That cannot be done here.'); return; }
    if (!authorized(req)) { fail(res, 401, 'bad-key', 'The access key is missing or wrong.'); return; }

    if (p === '/v1/info' && req.method === 'GET') {
      const e = await engine();
      send(res, 200, {
        ok: true, name: 'bsg-slice-service', api: API, engine: e && e.ok ? { version: e.engine_version, fork: e.fork_commit, mode: e.mode, plateProtocol: e.plate_protocol || 0 } : null,
        engineError: e && e.ok ? null : String((e && e.error) || 'The slicing engine did not answer.'),
        queue: { slicing: pumping, waiting: waiting.length, parallel }, keepHours: keepMs / 3600000,
        maxMb: Math.round(maxBytes / 1048576), models: e?.plate_protocol === 1 ? MODEL_EXT : MODEL_EXT.slice(0, 2),
      });
      return;
    }
    if (p === '/v1/profiles' && req.method === 'GET') {
      const r = await profiles(url.searchParams.get('printer'));
      send(res, r && r.ok ? 200 : 502, r && typeof r === 'object' ? r : { ok: false, error: 'The slicing engine did not answer.' });
      return;
    }
    if (p === '/v1/jobs' && req.method === 'POST') { await receiveModel(req, res); return; }
    if (p === '/v1/jobs' && req.method === 'GET') {
      const list = [...jobs.values()].sort((a, b) => b.created - a.created).map(view);
      send(res, 200, { ok: true, jobs: list, queue: { slicing: pumping, waiting: waiting.length, parallel } });
      return;
    }
    const m = /^\/v1\/jobs\/([a-f0-9]{24})(\/gcode|\/retry)?$/.exec(p);
    if (m) {
      const job = jobs.get(m[1]);
      if (!job) { fail(res, 404, 'no-job', 'That slice is not here. It may have been removed.'); return; }
      if (!m[2] && req.method === 'GET') { send(res, 200, { ok: true, job: view(job) }); return; }
      if (!m[2] && req.method === 'DELETE') { remove(job.id); send(res, 200, { ok: true }); pump(); return; }
      if (m[2] === '/retry' && req.method === 'POST') {
        if (job.state !== 'failed' || !fs.existsSync(path.join(jobDir(job.id), job.modelFile))) { fail(res, 409, 'not-failed', 'Only a failed slice can be tried again.'); return; }
        if (waiting.length >= MAX_WAITING) { fail(res, 429, 'queue-full', 'Too many models are waiting. Try again in a moment.'); return; }
        job.state = 'waiting'; job.percent = 0; job.text = 'Waiting'; job.error = null; job.code = null; job.finished = null;
        save(job); waiting.push(job.id);
        send(res, 200, { ok: true, job: view(job) });
        pump();
        return;
      }
      if (m[2] === '/gcode' && req.method === 'GET') {
        const file = path.join(jobDir(job.id), 'out.gcode');
        if (job.state !== 'done' || !fs.existsSync(file)) { fail(res, 409, 'not-sliced', 'That model is not sliced yet.'); return; }
        res.writeHead(200, {
          'Content-Type': 'text/x.gcode; charset=utf-8', 'Content-Length': job.gcodeBytes, 'X-Bsg-Sha256': job.sha256,
          'Content-Disposition': `attachment; filename="${job.gcodeName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(job.gcodeName)}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        });
        fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
        return;
      }
    }
    fail(res, 404, 'not-found', 'Nothing is here.');
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      log(`request failed: ${err.message}`);
      if (!res.headersSent) fail(res, 500, 'service', 'The service ran into a problem.'); else res.destroy();
    });
  });
  server.requestTimeout = 0; // large models on slow links

  return {
    server, key, keyMade: made, keyFile, dataDir, cleanup,
    listen: (port = Number(process.env.BSG_SERVICE_PORT) || 8791, host = process.env.BSG_SERVICE_HOST || '0.0.0.0') => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => resolve(server.address()));
    }),
    close: () => new Promise((resolve) => {
      clearInterval(cleanupTimer);
      for (const child of running.values()) { try { child.kill(); } catch { /* gone */ } }
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
  };
}

module.exports = { createService, jobArgs, safeFileName, gcodeName, lastJsonLine, saneResult, sha256File, API, MODEL_EXT };

if (require.main === module) {
  const service = createService({ log: (m) => console.log(m) });
  service.listen().then((addr) => {
    console.log(`Bambu Studio Glass slice service is listening on port ${addr.port}.`);
    console.log(service.keyFile
      ? `The access key is in ${service.keyFile}${service.keyMade ? ' (made just now)' : ''}. It is not written to this log.`
      : 'The access key was given in the environment.');
  }).catch((err) => { console.error(`The slice service could not start: ${err.message}`); process.exit(1); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => service.close().then(() => process.exit(0)));
}

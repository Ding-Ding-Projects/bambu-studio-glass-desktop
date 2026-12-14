// Local models: the AI models Ollama runs on this PC. It reads what this computer has (graphics
// memory, system memory, free disk where the models are kept), gives each model in the store a fit
// verdict from those numbers and the tag's published size, and pulls, lists and removes models
// through Ollama's own local API. Nothing is bought and no model is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

// The model store: common families from the Ollama library with each tag's download size in bytes
// for its default quantisation, as the library lists it (null where no size is listed). This list is
// written into the app and dated, not fetched; models already on this PC report their real size.
const GB = 1e9; const MB = 1e6;
const STORE = {
  refreshed: '2026-12-14',
  families: [
    { id: 'llava', about: 'Reads photos of failed prints', vision: true, tags: [['7b', 4.7 * GB], ['13b', 8.0 * GB], ['34b', 20 * GB]] },
    { id: 'llama3.2', about: 'Small general assistant', tags: [['1b', 1.3 * GB], ['3b', 2.0 * GB]] },
    { id: 'qwen2.5', about: 'Strong at settings and G-code questions', tags: [['0.5b', 398 * MB], ['1.5b', 986 * MB], ['3b', 1.9 * GB], ['7b', 4.7 * GB], ['14b', 9.0 * GB], ['32b', 20 * GB], ['72b', 47 * GB]] },
    { id: 'gemma2', about: 'Balanced answers, short replies', tags: [['2b', 1.6 * GB], ['9b', 5.4 * GB], ['27b', 16 * GB]] },
    { id: 'deepseek-r1', about: 'Reasons step by step, slower', tags: [['1.5b', 1.1 * GB], ['7b', 4.7 * GB], ['8b', 4.9 * GB], ['14b', 9.0 * GB], ['32b', 20 * GB], ['70b', 43 * GB]] },
    { id: 'granite3.1-moe', about: 'Light mixture of experts, quick replies', tags: [['1b', 1.4 * GB], ['3b', null]] },
  ],
};

// A model needs about a fifth more memory than its download while it runs (the context and the
// runtime's own buffers). Whole in graphics memory runs well; split with system memory runs with
// limits; anything bigger than both is unlikely.
const HEADROOM = 1.2;
function fit(size, machine) {
  if (!size) return { verdict: 'unknown', why: 'The library does not publish a size for this tag.' };
  const need = size * HEADROOM;
  const gpu = machine.gpu ? machine.gpu.free : 0;
  if (machine.disk && machine.disk.free != null && machine.disk.free < size) return { verdict: 'unlikely', why: `Needs ${gb(size)} of disk; ${gb(machine.disk.free)} is free.` };
  if (gpu >= need) return { verdict: 'runs', why: `Fits in graphics memory with room to spare (${gb(need)} of ${gb(gpu)}).` };
  if (gpu + machine.ram.free >= need) return { verdict: 'limits', why: machine.gpu ? `Part of it runs from system memory, so answers come slower (${gb(need)} needed, ${gb(gpu)} graphics free).` : `Runs from system memory only, so answers come slower (${gb(need)} of ${gb(machine.ram.free)} free).` };
  return { verdict: 'unlikely', why: `Needs about ${gb(need)} of memory; this PC has ${gb(gpu + machine.ram.free)} free in all.` };
}
const gb = (b) => (b >= GB ? `${(b / GB).toFixed(1).replace(/\.0$/, '')} GB` : `${Math.round(b / MB)} MB`);

// ---------- This computer ----------
function modelsDir(env = process.env) {
  return env.OLLAMA_MODELS || path.join(os.homedir(), '.ollama', 'models');
}
function diskFree(dir) {
  let d = dir;
  while (d && !fs.existsSync(d)) { const up = path.dirname(d); if (up === d) break; d = up; }
  try { const s = fs.statfsSync(d); return { path: dir, free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return { path: dir, free: null, total: null }; }
}
function findNvsmi(env = process.env) {
  if (env.BSG_NVSMI) return env.BSG_NVSMI;
  const names = process.platform === 'win32' ? ['nvidia-smi.exe'] : ['nvidia-smi'];
  for (const dir of (env.PATH || '').split(path.delimiter).filter(Boolean)) for (const n of names) { const p = path.join(dir, n); if (fs.existsSync(p)) return p; }
  if (process.platform === 'win32') { const p = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'nvidia-smi.exe'); if (fs.existsSync(p)) return p; }
  return null;
}
function run(cmd, args, ms = 5000) {
  return new Promise((resolve) => {
    const js = /\.c?js$/.test(cmd);
    const p = spawn(js ? process.execPath : cmd, js ? [cmd, ...args] : args, { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true });
    let out = '';
    const t = setTimeout(() => p.kill(), ms);
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => { clearTimeout(t); resolve(null); });
    p.on('close', (code) => { clearTimeout(t); resolve(code === 0 ? out : null); });
  });
}
// nvidia-smi reports in MiB: "NVIDIA GeForce RTX 4060, 8188, 7421".
async function gpuInfo(env = process.env) {
  const smi = findNvsmi(env);
  if (!smi) return null;
  const out = await run(smi, ['--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits']);
  if (!out) return null;
  const cards = out.trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim())).filter((c) => c.length >= 3 && Number.isFinite(+c[1]));
  if (!cards.length) return null;
  const best = cards.sort((a, b) => b[2] - a[2])[0];
  return { name: best[0].replace(/^NVIDIA /, ''), total: +best[1] * 1048576, free: +best[2] * 1048576, cards: cards.length };
}
// BSG_LLM_SAMPLE (JSON with ram and disk) stands in for this computer's memory and disk in screenshots.
async function machine(env = process.env) {
  const sample = env.BSG_LLM_SAMPLE ? JSON.parse(env.BSG_LLM_SAMPLE) : null;
  return { ram: sample ? sample.ram : { total: os.totalmem(), free: os.freemem() }, gpu: await gpuInfo(env), disk: sample ? { path: modelsDir(env), ...sample.disk } : diskFree(modelsDir(env)) };
}

// ---------- Ollama's local API ----------
// OLLAMA_HOST is read the way Ollama reads it: host, host:port or a full address. Only http is spoken.
function baseUrl(env = process.env) {
  let h = (env.BSG_OLLAMA_HOST || env.OLLAMA_HOST || '127.0.0.1:11434').trim();
  if (!/^https?:\/\//.test(h)) h = `http://${h}`;
  const u = new URL(h);
  if (u.protocol !== 'http:') throw new Error('Only a plain http Ollama address is supported.');
  if (u.hostname === '0.0.0.0') u.hostname = '127.0.0.1';
  if (!u.port) u.port = '11434';
  return u;
}
function request(base, method, p, body, { timeout = 4000, onLine, signal } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request({ hostname: base.hostname, port: base.port, path: p, method, headers: data ? { 'content-type': 'application/json', 'content-length': data.length } : {}, signal });
    req.setTimeout(timeout, () => req.destroy(new Error('Ollama did not answer in time.')));
    req.on('error', (e) => reject(e.name === 'AbortError' ? Object.assign(new Error('Stopped.'), { stopped: true }) : e.code === 'ECONNREFUSED' ? new Error('Ollama is not answering on this PC.') : e));
    req.on('response', (res) => {
      let buf = ''; let all = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        if (!onLine) { all += d; if (all.length > 8e6) req.destroy(new Error('Ollama sent too much.')); return; }
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) { try { onLine(JSON.parse(line)); } catch { /* a partial line waits for the rest */ } } }
      });
      res.on('end', () => {
        if (onLine && buf.trim()) { try { onLine(JSON.parse(buf)); } catch { /* ignore */ } }
        let json = null;
        try { json = all ? JSON.parse(all) : null; } catch { /* not JSON */ }
        if (res.statusCode >= 400) return reject(new Error((json && json.error) || `Ollama answered ${res.statusCode}.`));
        resolve(json);
      });
    });
    if (data) req.write(data);
    req.end();
  });
}
const validName = (n) => typeof n === 'string' && /^[a-z0-9][a-z0-9._\-/]{0,120}(:[a-z0-9][a-z0-9._-]{0,60})?$/i.test(n);
function makeClient(env = process.env) {
  const base = baseUrl(env);
  return {
    base,
    async version() { const r = await request(base, 'GET', '/api/version', null, { timeout: 1500 }); return r && r.version; },
    async tags() { const r = await request(base, 'GET', '/api/tags'); return (r && r.models || []).map((m) => ({ name: m.name || m.model, size: m.size, modified: m.modified_at, family: m.details && m.details.family, params: m.details && m.details.parameter_size, quant: m.details && m.details.quantization_level })); },
    async pull(name, onProgress, signal) {
      if (!validName(name)) throw new Error('That is not a model name Ollama accepts.');
      let err = null;
      await request(base, 'POST', '/api/pull', { model: name, stream: true }, { timeout: 120000, signal, onLine: (l) => {
        if (l.error) { err = l.error; return; }
        onProgress({ status: l.status || '', completed: l.completed || 0, total: l.total || 0 });
      } });
      if (err) throw new Error(err);
    },
    async remove(name) { if (!validName(name)) throw new Error('That is not a model name Ollama accepts.'); await request(base, 'DELETE', '/api/delete', { model: name }); },
  };
}

// ---------- The page's view ----------
function storeView(m, installed) {
  const have = new Map(installed.map((x) => [x.name.replace(/:latest$/, ''), x]));
  return STORE.families.map((f) => ({
    id: f.id, about: f.about, vision: !!f.vision,
    tags: f.tags.map(([tag, size]) => {
      const name = `${f.id}:${tag}`;
      const real = have.get(name);
      const s = real ? real.size : size;
      return { tag, name, size: s, published: size, installed: !!real, ...fit(s, m) };
    }),
  }));
}

function registerOllamaIpc({ ipcMain, shell, getWin, env = process.env }) {
  const send = (ch, v) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, v); };
  const handle = (ch, fn) => ipcMain.handle(ch, async (...a) => { try { const r = await fn(...a); return r && typeof r === 'object' ? { ok: true, ...r } : { ok: true, value: r }; } catch (e) { return { ok: false, error: e.message }; } });
  const client = makeClient(env);
  const queue = []; let running = null; let offline = false; let mach = null;
  const qview = () => ({ queue: queue.map(({ ctl, ...q }) => q), running: running ? running.name : null });
  const emit = () => send('llm:queue', qview());
  async function view(again) {
    if (!mach || again) mach = await machine(env);
    let version = null; let installed = []; let error = '';
    if (offline) error = 'Simulating offline: Ollama is treated as not answering.';
    else { try { version = await client.version(); installed = await client.tags(); } catch (e) { error = e.message; } }
    return { address: `${client.base.hostname}:${client.base.port}`, version, error, offline, machine: mach, refreshed: STORE.refreshed, store: storeView(mach, installed), installed, modelsDir: modelsDir(env), ...qview() };
  }
  async function next() {
    if (running) return;
    const q = queue.find((x) => x.state === 'waiting');
    if (!q) return;
    running = q; q.state = 'pulling'; q.ctl = new AbortController(); emit();
    try {
      await client.pull(q.name, (p) => { q.status = p.status; if (p.total) { q.total = p.total; q.completed = p.completed; } emit(); }, q.ctl.signal);
      q.state = 'done'; q.status = 'Pulled';
    } catch (e) { q.state = e.stopped ? 'stopped' : 'failed'; q.status = e.message; }
    delete q.ctl; running = null; emit(); send('llm:changed', {});
    next();
  }
  handle('llm:state', (_e, again) => view(again));
  handle('llm:offline', (_e, on) => { offline = !!on; return view(); });
  handle('llm:queue-add', (_e, name) => {
    if (!validName(name)) throw new Error('That is not a model name Ollama accepts.');
    if (!queue.some((q) => q.name === name && ['waiting', 'pulling'].includes(q.state))) queue.push({ name, state: 'waiting', status: 'Waiting', completed: 0, total: 0 });
    emit(); return qview();
  });
  handle('llm:queue-drop', (_e, name) => {
    const q = queue.find((x) => x.name === name && ['waiting', 'pulling'].includes(x.state));
    if (q && q.state === 'pulling' && q.ctl) q.ctl.abort();
    else if (q) queue.splice(queue.indexOf(q), 1);
    emit(); return qview();
  });
  handle('llm:queue-clear', () => { for (let i = queue.length - 1; i >= 0; i--) if (!['waiting', 'pulling'].includes(queue[i].state)) queue.splice(i, 1); emit(); return qview(); });
  handle('llm:pull', () => {
    if (offline) throw new Error('Ollama is not answering, so nothing can be pulled.');
    if (!queue.some((q) => q.state === 'waiting')) throw new Error('Add a model to the queue first.');
    next(); return qview();
  });
  handle('llm:remove', async (_e, name) => { if (offline) throw new Error('Ollama is not answering.'); await client.remove(name); return view(); });
  handle('llm:open-dir', async () => { const d = modelsDir(env); if (!fs.existsSync(d)) throw new Error('The models folder does not exist yet. It appears after the first pull.'); await shell.openPath(d); return { value: true }; });
}

module.exports = { STORE, HEADROOM, fit, gb, machine, gpuInfo, diskFree, modelsDir, baseUrl, makeClient, storeView, validName, registerOllamaIpc };

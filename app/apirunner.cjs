// The API runner page's main side: request collections kept as files, environments whose secret
// values are sealed with the system's key store, and sending a request from this PC, from a curl
// container in Docker, or with curl on another machine over SSH. Scripts run in apirun-script.cjs.
// The app's own collections (the door monitor's and the hosted app's) are read only; a copy can be edited.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const R = require('./ui/lib/requests-core.js');
const { asTool } = require('./testvm.cjs');
const { cleanHost } = require('./minecraft.cjs');
const { runScript } = require('./apirun-script.cjs');

const CURL_IMAGE = 'curlimages/curl:8.11.1';
const MARK = '\n__BSG_TIME__';
const MAX_BODY = 4 * 1024 * 1024;
const SECRET = /pass|secret|token|key|auth|cookie|session/i;

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'collection';
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f + '.tmp', f); };

// The app's own collections: in the source tree while developing, beside the app once installed.
function builtinFiles(resourcesPath) {
  const pick = (dev, name) => [path.join(__dirname, '..', dev, 'api', name), path.join(resourcesPath || '', 'api', name)].find((f) => fs.existsSync(f));
  return [
    { id: 'app-door-monitor', file: pick('door-monitor', 'door-monitor.postman_collection.json') },
    { id: 'app-hosted', file: pick('hosted', 'hosted-glass.postman_collection.json') },
  ].filter((b) => b.file);
}

// Postman keeps scripts in each item's "event" list. This walks the items the same way
// readCollection does, so the scripts land on the same requests.
const execText = (ev) => { const e = ev && ev.script && ev.script.exec; return Array.isArray(e) ? e.join('\n') : String(e || ''); };
function scriptsOf(item) {
  const evs = Array.isArray(item.event) ? item.event : [];
  return { pre: execText(evs.find((e) => e && e.listen === 'prerequest')), test: execText(evs.find((e) => e && e.listen === 'test')) };
}
function readWithScripts(raw) {
  const c = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const model = R.readCollection(c);
  const byFolder = new Map();
  const top = [];
  const walk = (items, pathParts) => {
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      if (Array.isArray(it.item)) {
        const name = [...pathParts, String(it.name || 'Folder')].join(' / ');
        byFolder.set(name, it.item.filter((s) => s && !Array.isArray(s.item) && s.request).map(scriptsOf));
        walk(it.item.filter((x) => x && Array.isArray(x.item)), [...pathParts, String(it.name || 'Folder')]);
      } else if (it.request) top.push(scriptsOf(it));
    }
  };
  walk(c.item || [], []);
  const scripts = {};
  model.folders.forEach((f, fi) => {
    const list = fi === 0 && top.length && f.name === model.name ? top : byFolder.get(f.name) || [];
    f.requests.forEach((r, i) => { const s = list[i]; if (s && (s.pre || s.test)) scripts[r.id] = s; });
  });
  if (Array.isArray(c.event) && c.event.length) model.notes.push('The collection\'s own scripts are not kept; each request keeps its own');
  return { model, scripts };
}
function writeWithScripts(model, scripts, opts) {
  const out = R.writeCollection(model, opts);
  model.folders.forEach((f, fi) => f.requests.forEach((r, i) => {
    const s = scripts && scripts[r.id];
    if (!s) return;
    const event = [];
    if (s.pre) event.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: s.pre.split('\n') } });
    if (s.test) event.push({ listen: 'test', script: { type: 'text/javascript', exec: s.test.split('\n') } });
    if (event.length) out.item[fi].item[i].event = event;
  }));
  return out;
}

// curl's -i output: the status line and headers of the last answer, then the body.
function parseCurl(raw) {
  let s = String(raw);
  let ms = 0;
  const at = s.lastIndexOf(MARK.trim());
  if (at >= 0) { ms = Math.round(parseFloat(s.slice(at + MARK.trim().length)) * 1000) || 0; s = s.slice(0, at).replace(/\r?\n$/, ''); }
  let code = 0;
  let status = '';
  let headers = [];
  for (;;) {
    const m = /^HTTP\/[\d.]+ (\d{3})([^\r\n]*)\r?\n/.exec(s);
    if (!m) break;
    const end = s.search(/\r?\n\r?\n/);
    const head = end < 0 ? s : s.slice(0, end);
    const rest = end < 0 ? '' : s.slice(end).replace(/^\r?\n\r?\n/, '');
    code = Number(m[1]);
    status = m[2].trim();
    headers = head.split(/\r?\n/).slice(1).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }).filter(([k]) => k);
    s = rest;
    if (!(code < 200 || (code === 200 && /connection established/i.test(status))) || !/^HTTP\//.test(s)) break;
  }
  if (!code) throw new Error('curl gave no answer it could read.');
  return { code, status, ms, headers, text: s, size: Buffer.byteLength(s) };
}

function curlArgs(r, timeoutMs) {
  const a = ['-sS', '-i', '--max-time', String(Math.max(1, Math.round(timeoutMs / 1000))), '-X', r.method];
  for (const h of r.headers) a.push('-H', `${h.key}: ${h.value}`);
  if (r.body.mode === 'raw' && r.body.text) a.push('--data-binary', r.body.text);
  a.push('-w', `${MARK}%{time_total}`, '--', r.url);
  return a;
}
const sq = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;

function runTool(tool, args, timeoutMs) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(tool.cmd, [...tool.pre, ...args], { windowsHide: true, env: { ...process.env, ...tool.env } }); } catch (e) { resolve({ code: -1, out: '', err: e.message }); return; }
    const outs = []; let n = 0; let err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeoutMs + 5000);
    child.stdout.on('data', (d) => { if (n < MAX_BODY + 65536) { outs.push(d); n += d.length; } });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: '', err: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out: Buffer.concat(outs).toString('utf8'), err }); });
  });
}

function makeApiRunner({ dir, env = process.env, resourcesPath, safeStorage, fetchImpl = globalThis.fetch, execPath = process.execPath, now = Date.now } = {}) {
  const colDir = path.join(dir, 'collections');
  const envFile = path.join(dir, 'environments.json');
  const canSeal = () => !!(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());
  const sealOne = (v) => (v === '' || /^\s*\{\{[\w.-]+\}\}\s*$/.test(v) ? { value: v } : canSeal() ? { enc: safeStorage.encryptString(String(v)).toString('base64') } : { value: '', dropped: true });
  const openOne = (x) => (x.enc && canSeal() ? (() => { try { return safeStorage.decryptString(Buffer.from(x.enc, 'base64')); } catch { return ''; } })() : x.value || '');
  const sealAuth = (a) => {
    if (!a) return a;
    const o = { ...a };
    for (const k of ['value', 'token', 'password']) if (o[k]) { const s = sealOne(o[k]); delete o[k]; o['sealed_' + k] = s; }
    return o;
  };
  const openAuth = (a) => {
    if (!a) return a;
    const o = { ...a };
    for (const k of ['value', 'token', 'password']) if (o['sealed_' + k]) { o[k] = openOne(o['sealed_' + k]); delete o['sealed_' + k]; }
    return o;
  };
  const sealModel = (m) => ({
    ...m,
    auth: sealAuth(m.auth),
    variables: m.variables.map((v) => (SECRET.test(v.key) ? { key: v.key, ...sealOne(v.value) } : { key: v.key, value: v.value })),
    folders: m.folders.map((f) => ({ ...f, requests: f.requests.map((r) => ({ ...r, auth: sealAuth(r.auth) })) })),
  });
  const openModel = (m) => ({
    ...m,
    auth: openAuth(m.auth),
    variables: m.variables.map((v) => ({ key: v.key, value: v.enc ? openOne(v) : v.value || '' })),
    folders: m.folders.map((f) => ({ ...f, requests: f.requests.map((r) => ({ ...r, auth: openAuth(r.auth) })) })),
  });

  function builtins() {
    return builtinFiles(resourcesPath).map((b) => {
      try { const { model, scripts } = readWithScripts(fs.readFileSync(b.file, 'utf8')); return { id: b.id, name: model.name, readOnly: true, model, scripts }; } catch { return null; }
    }).filter(Boolean);
  }
  function mine() {
    if (!fs.existsSync(colDir)) return [];
    return fs.readdirSync(colDir).filter((f) => f.endsWith('.json')).map((f) => {
      const d = readJson(path.join(colDir, f), null);
      if (!d || !d.model) return null;
      return { id: d.id, name: d.model.name, readOnly: false, model: openModel(d.model), scripts: d.scripts || {}, changed: d.changed || 0 };
    }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  }
  const find = (id) => [...builtins(), ...mine()].find((c) => c.id === id);
  function freeId(name) {
    const base = slug(name).replace(/^app-/, 'my-');
    let id = base; let n = 2;
    while (fs.existsSync(path.join(colDir, id + '.json'))) id = `${base}-${n++}`;
    return id;
  }
  function save(id, { model, scripts }) {
    if (!id || id.startsWith('app-')) throw new Error('The app\'s own collections are read only. Make a copy to change one.');
    if (!/^[a-z0-9-]{1,48}$/.test(id)) throw new Error('That collection name is not one this page made.');
    if (!model || !Array.isArray(model.folders) || !Array.isArray(model.variables)) throw new Error('That is not a collection.');
    writeJson(path.join(colDir, id + '.json'), { id, model: sealModel(model), scripts: scripts || {}, changed: now() });
    return { id, sealed: canSeal() };
  }
  function create(name) {
    const model = { name: String(name || 'My requests').slice(0, 80), variables: [], auth: null, folders: [{ name: String(name || 'My requests').slice(0, 80), requests: [R.blankRequest()] }], notes: [] };
    return save(freeId(model.name), { model, scripts: {} }).id;
  }
  function importText(text) {
    const t = String(text || '').trim();
    if (!t) throw new Error('There is nothing to read.');
    if (/^[[{]/.test(t)) {
      const { model, scripts } = readWithScripts(t);
      const id = save(freeId(model.name), { model, scripts }).id;
      return { id, notes: model.notes };
    }
    const { request, ignored } = R.fromCurl(t);
    const name = 'Pasted requests';
    let c = mine().find((x) => x.name === name);
    if (!c) { const model = { name, variables: [], auth: null, folders: [{ name, requests: [] }], notes: [] }; c = { id: freeId(name), model, scripts: {} }; }
    c.model.folders[0].requests.push(request);
    save(c.id, c);
    return { id: c.id, request: request.id, notes: ignored.length ? [`Left out: ${ignored.join(', ')}`] : [] };
  }
  function copy(id) {
    const c = find(id);
    if (!c) throw new Error('That collection is gone.');
    const fresh = JSON.parse(JSON.stringify(c.model));
    const scripts = {};
    for (const f of fresh.folders) for (const r of f.requests) { const old = r.id; r.id = 'r' + Math.random().toString(36).slice(2, 10); if (c.scripts[old]) scripts[r.id] = c.scripts[old]; }
    fresh.name = c.readOnly ? `${c.name} (my copy)` : `${c.name} (copy)`;
    return save(freeId(fresh.name), { model: fresh, scripts }).id;
  }
  function remove(id) {
    if (!id || id.startsWith('app-')) throw new Error('The app\'s own collections cannot be removed.');
    const f = path.join(colDir, path.basename(id) + '.json');
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  function exportText(id, { keepSecrets = false } = {}) {
    const c = find(id);
    if (!c) throw new Error('That collection is gone.');
    return JSON.stringify(writeWithScripts(c.model, c.scripts, { keepSecrets }), null, 2);
  }

  // Environments: [{ id, name, values: [{ key, value }] }], the one in use, and global values.
  function envs() {
    const d = readJson(envFile, { envs: [], current: '', globals: [] });
    const open = (list) => (list || []).map((v) => ({ key: v.key, value: v.enc ? openOne(v) : v.value || '', secret: SECRET.test(v.key) }));
    return { envs: (d.envs || []).map((e) => ({ id: e.id, name: e.name, values: open(e.values) })), current: d.current || '', globals: open(d.globals), sealed: canSeal() };
  }
  function saveEnvs({ envs: list = [], current = '', globals = [] } = {}) {
    const seal = (vals) => (vals || []).filter((v) => v && String(v.key || '').trim()).map((v) => (SECRET.test(v.key) ? { key: String(v.key), ...sealOne(String(v.value || '')) } : { key: String(v.key), value: String(v.value || '') }));
    writeJson(envFile, { envs: list.map((e) => ({ id: String(e.id || slug(e.name)), name: String(e.name || 'Environment').slice(0, 60), values: seal(e.values) })), current: String(current || ''), globals: seal(globals) });
    return envs();
  }

  async function send(r, { runOn = 'pc', host = '', timeoutMs = 30000 } = {}) {
    if (!r || !/^https?:\/\//i.test(r.url || '')) throw new Error('The address must start with http:// or https://.');
    if (r.body && r.body.mode === 'file') throw new Error('This page sends text bodies. Send a file body with the curl command on the right.');
    if (runOn === 'pc') {
      const t0 = now();
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      let res;
      try {
        res = await fetchImpl(r.url, { method: r.method, headers: r.headers.map((h) => [h.key, h.value]), body: r.body.mode === 'raw' && r.body.text && !/^(GET|HEAD)$/.test(r.method) ? r.body.text : undefined, signal: ac.signal, redirect: 'follow' });
      } catch (e) { clearTimeout(timer); throw new Error(e.name === 'AbortError' ? `No answer within ${Math.round(timeoutMs / 1000)} seconds.` : `The request did not reach the server: ${(e.cause && e.cause.message) || e.message}`); }
      const buf = Buffer.from(await res.arrayBuffer());
      clearTimeout(timer);
      return { code: res.status, status: res.statusText, ms: now() - t0, size: buf.length, headers: [...res.headers], text: buf.subarray(0, MAX_BODY).toString('utf8'), truncated: buf.length > MAX_BODY, place: 'This PC' };
    }
    const args = curlArgs(r, timeoutMs);
    let out;
    if (runOn === 'docker') {
      out = await runTool(asTool(env.BSG_DOCKER || 'docker'), ['run', '--rm', CURL_IMAGE, ...args], timeoutMs);
    } else if (runOn === 'ssh') {
      const h = cleanHost(host);
      const [name, port] = h.split(':');
      out = await runTool(asTool(env.BSG_SSH || 'ssh'), ['-o', 'BatchMode=yes', ...(port ? ['-p', port] : []), '--', name, ['curl', ...args].map(sq).join(' ')], timeoutMs);
    } else throw new Error('Pick where to run: This PC, Docker or SSH host.');
    if (out.code !== 0 && !/^HTTP\//.test(out.out)) throw new Error((out.err.trim().split('\n').pop() || `curl stopped with code ${out.code}`).slice(0, 300));
    const p = parseCurl(out.out);
    return { ...p, truncated: p.size > MAX_BODY, text: p.text.slice(0, MAX_BODY), place: runOn === 'docker' ? 'Docker' : `SSH ${host}` };
  }

  const script = (job) => runScript({ ...job, execPath });

  return { list: () => ({ collections: [...builtins(), ...mine()], ...envs() }), find, save, create, importText, copy, remove, exportText, envs, saveEnvs, send, script, canSeal };
}

function registerApiRunnerIpc({ ipcMain, dialog, app, safeStorage, getWin, env = process.env }) {
  const dir = env.BSG_API_DIR || path.join(app.getPath('userData'), 'api-runner');
  const api = makeApiRunner({ dir, env, resourcesPath: process.resourcesPath, safeStorage });
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  h('api:list', () => api.list());
  h('api:create', (name) => api.create(name));
  h('api:save', (id, doc) => api.save(id, doc));
  h('api:copy', (id) => api.copy(id));
  h('api:remove', (id) => api.remove(id));
  h('api:paste', (text) => api.importText(text));
  h('api:import', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Open a request collection', properties: ['openFile'], filters: [{ name: 'Request collections', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return api.importText(fs.readFileSync(r.filePaths[0], 'utf8'));
  });
  h('api:export', async (id) => {
    const c = api.find(id);
    if (!c) throw new Error('That collection is gone.');
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save the collection', defaultPath: slug(c.name) + '.postman_collection.json', filters: [{ name: 'Request collections', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, api.exportText(id));
    return path.basename(r.filePath);
  });
  h('api:envs', (d) => api.saveEnvs(d));
  h('api:send', (r, opts) => api.send(r, opts));
  h('api:script', (job) => api.script(job));
  return api;
}

module.exports = { makeApiRunner, registerApiRunnerIpc, readWithScripts, writeWithScripts, parseCurl, curlArgs, builtinFiles, CURL_IMAGE };

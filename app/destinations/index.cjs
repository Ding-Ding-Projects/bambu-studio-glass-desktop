'use strict';
// The list of places a slice can run, which one is chosen, and the hand-off
// to the right route. "This computer" is always there and cannot be removed.
// Secrets a person types (a slice service's access key) and secrets the app
// makes (the key that encrypts files for GitHub Actions) are kept encrypted
// with the system's key store and never go back to the window.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const path = require('node:path');
const { createStore } = require('../store.cjs');
const { KINDS, DEFAULT_WAIT_MS, failure, jobSettings } = require('./job.cjs');

const LOCAL = Object.freeze({ id: 'local', kind: 'local', label: KINDS.local.label, settings: {} });
const FALL_BACK = ['ask', 'always'];
// Settings that are secret, by kind. Everything else is shown in the window.
const SECRET_KEYS = { 'docker-service': ['key'] };
const MAX_DESTINATIONS = 20;

const okText = (v, max = 500) => typeof v === 'string' && v.length <= max && !/[\0\r\n]/.test(v);
const okValue = (v) => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean' || okText(v);

function cleanRecord(r) {
  if (!r || typeof r !== 'object' || !KINDS[r.kind] || r.kind === 'local') return null;
  if (typeof r.id !== 'string' || !/^[a-z0-9-]{4,40}$/.test(r.id)) return null;
  const settings = {};
  for (const [k, v] of Object.entries(r.settings && typeof r.settings === 'object' ? r.settings : {})) {
    if (/^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(k) && okValue(v)) settings[k] = v;
  }
  const secrets = {};
  for (const [k, v] of Object.entries(r.secrets && typeof r.secrets === 'object' ? r.secrets : {})) {
    if (/^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(k) && typeof v === 'string' && /^[A-Za-z0-9+/=]{1,8000}$/.test(v)) secrets[k] = v;
  }
  const label = okText(r.label, 60) && r.label.trim() ? r.label.trim() : KINDS[r.kind].label;
  return { id: r.id, kind: r.kind, label, settings, secrets };
}

function sanitize(v) {
  const list = (Array.isArray(v.list) ? v.list : []).map(cleanRecord).filter(Boolean).slice(0, MAX_DESTINATIONS);
  const ids = new Set(list.map((d) => d.id));
  const selected = typeof v.selected === 'string' && (v.selected === 'local' || ids.has(v.selected)) ? v.selected : 'local';
  const waitMinutes = Number.isInteger(v.waitMinutes) && v.waitMinutes >= 1 && v.waitMinutes <= 240 ? v.waitMinutes : DEFAULT_WAIT_MS / 60000;
  const fallBack = FALL_BACK.includes(v.fallBack) ? v.fallBack : 'ask';
  return { list, selected, waitMinutes, fallBack };
}
const defaults = () => ({ list: [], selected: 'local', waitMinutes: DEFAULT_WAIT_MS / 60000, fallBack: 'ask' });

function defaultTransports() {
  const http = require('./http.cjs');
  const ssh = require('./ssh.cjs');
  return {
    'docker-service': {
      slice: http.slice, check: http.check,
      validate: (d) => (http.baseUrl(d.settings.url) ? null : 'The address must start with http:// or https://.'),
    },
    'docker-ssh': { slice: ssh.slice, check: ssh.check, validate: (d) => { const s = ssh.settings(d); return s.ok ? null : s.error; } },
    'windows-vm': { slice: ssh.slice, check: ssh.check, validate: (d) => { const s = ssh.settings(d); return s.ok ? null : s.error; } },
  };
}

// keyStore: { canEncrypt(), encrypt(text) -> base64, decrypt(base64) -> text }
function createDestinations({ file, keyStore, transports = defaultTransports(), now = Date.now } = {}) {
  const store = createStore(file, { sanitize, defaults });
  const running = new Set();

  const all = () => store.get();
  const find = (id) => (id === 'local' ? LOCAL : all().list.find((d) => d.id === id) || null);
  const usable = (kind) => kind === 'local' || Boolean(transports[kind]);

  function publicView(d) {
    return {
      id: d.id, kind: d.kind, label: d.label, settings: { ...d.settings },
      secrets: Object.keys(d.secrets || {}), remote: d.kind !== 'local', ready: usable(d.kind),
    };
  }

  function list() {
    const v = all();
    return {
      ok: true, selected: v.selected, waitMinutes: v.waitMinutes, fallBack: v.fallBack,
      kinds: Object.entries(KINDS).map(([kind, k]) => ({ kind, label: k.label, remote: k.remote, ready: usable(kind) })),
      list: [LOCAL, ...v.list].map(publicView),
    };
  }

  // Adds a destination or changes one. Secret values that come in are encrypted
  // here; a secret left out keeps the one already saved.
  async function save(input) {
    const i = input && typeof input === 'object' ? input : {};
    if (!KINDS[i.kind] || i.kind === 'local') return { ok: false, error: 'Choose what kind of place this is.' };
    if (!usable(i.kind)) return { ok: false, error: 'This kind of place cannot be used yet.' };
    const v = all();
    const old = i.id ? v.list.find((d) => d.id === i.id) : null;
    if (i.id && !old) return { ok: false, error: 'That place is not in the list any more.' };
    if (!old && v.list.length >= MAX_DESTINATIONS) return { ok: false, error: `The list holds ${MAX_DESTINATIONS} places at most.` };
    const secretKeys = SECRET_KEYS[i.kind] || [];
    const settings = {};
    for (const [k, val] of Object.entries(i.settings && typeof i.settings === 'object' ? i.settings : {})) {
      if (secretKeys.includes(k)) continue;
      if (!okValue(val)) return { ok: false, error: `The setting ${k} is not valid.` };
      settings[k] = typeof val === 'string' ? val.trim() : val;
    }
    const secrets = { ...(old && old.kind === i.kind ? old.secrets : {}) };
    for (const k of secretKeys) {
      const val = i.settings && i.settings[k];
      if (val === undefined || val === null || val === '') continue;
      if (!okText(val, 2000)) return { ok: false, error: `The ${k} is not valid.` };
      if (!(await keyStore.canEncrypt())) return { ok: false, error: 'This computer has no secure key store, so the secret cannot be saved.' };
      secrets[k] = await keyStore.encrypt(String(val));
    }
    const rec = cleanRecord({
      id: old ? old.id : `d-${crypto.randomBytes(6).toString('hex')}`, kind: i.kind, label: i.label, settings, secrets,
    });
    const problem = transports[rec.kind].validate ? transports[rec.kind].validate(rec) : null;
    if (problem) return { ok: false, error: problem };
    const next = old ? v.list.map((d) => (d.id === rec.id ? rec : d)) : [...v.list, rec];
    store.set('list', next);
    return { ok: true, destination: publicView(rec) };
  }

  // Stores a secret the app made itself (not typed by the person), such as the
  // key for files sent to GitHub Actions.
  async function keepSecret(id, name, value) {
    const v = all();
    const d = v.list.find((x) => x.id === id);
    if (!d) return { ok: false, error: 'That place is not in the list any more.' };
    if (!(await keyStore.canEncrypt())) return { ok: false, error: 'This computer has no secure key store, so the secret cannot be saved.' };
    const rec = { ...d, secrets: { ...d.secrets, [name]: await keyStore.encrypt(String(value)) } };
    store.set('list', v.list.map((x) => (x.id === id ? rec : x)));
    return { ok: true };
  }

  async function withSecrets(d) {
    const settings = { ...d.settings };
    for (const [k, code] of Object.entries(d.secrets || {})) {
      let text = null;
      try { text = await keyStore.decrypt(code); } catch { text = null; }
      if (typeof text !== 'string') return { error: 'A saved secret cannot be read on this computer. Enter it again.' };
      settings[k] = text;
    }
    return { dest: { ...d, settings } };
  }

  function remove(id) {
    if (id === 'local') return { ok: false, error: 'This computer is always in the list.' };
    const v = all();
    if (!v.list.some((d) => d.id === id)) return { ok: true };
    store.set('list', v.list.filter((d) => d.id !== id));
    if (v.selected === id) store.set('selected', 'local');
    return { ok: true };
  }

  function select(id) {
    if (!find(id)) return { ok: false, error: 'That place is not in the list.' };
    store.set('selected', id);
    return { ok: true, selected: id };
  }

  function setOptions(o) {
    const v = all();
    const patch = {};
    if (o && o.waitMinutes !== undefined) patch.waitMinutes = Number(o.waitMinutes);
    if (o && o.fallBack !== undefined) patch.fallBack = o.fallBack;
    const next = sanitize({ ...v, ...patch });
    if (patch.waitMinutes !== undefined && next.waitMinutes !== patch.waitMinutes) return { ok: false, error: 'The wait must be from 1 to 240 minutes.' };
    if (patch.fallBack !== undefined && next.fallBack !== patch.fallBack) return { ok: false, error: 'That choice is not one of the choices.' };
    store.patch({ waitMinutes: next.waitMinutes, fallBack: next.fallBack });
    return { ok: true, waitMinutes: next.waitMinutes, fallBack: next.fallBack };
  }

  async function check(id) {
    const d = find(id);
    if (!d) return { ok: false, error: 'That place is not in the list.' };
    if (d.kind === 'local') return { ok: true };
    const s = await withSecrets(d);
    if (s.error) return { ok: false, code: 'secret-unreadable', error: s.error };
    return transports[d.kind].check(s.dest, {});
  }

  // Slices on the chosen place. Returns null when this computer is chosen, so
  // the caller slices here as before. opts.destination picks another place for
  // this one slice ("local" is "Slice on this computer").
  async function slice(modelPath, outPath, selection, opts = {}, onProgress) {
    const id = typeof opts.destination === 'string' ? opts.destination : all().selected;
    if (id === 'local') return null;
    const d = find(id);
    if (!d) return failure(null, 'send', 'no-destination', 'The chosen place is not in the list any more.', { canRetry: false });
    const t = transports[d.kind];
    if (!t) return failure(d, 'send', 'not-ready', 'This kind of place cannot be used yet.', { canRetry: false });
    const s = await withSecrets(d);
    if (s.error) return failure(d, 'send', 'secret-unreadable', s.error, { canRetry: false });
    const ctrl = new AbortController();
    running.add(ctrl);
    const started = now();
    try {
      const res = await t.slice(s.dest, modelPath, outPath, jobSettings(selection, opts), onProgress, {
        waitMs: all().waitMinutes * 60000, signal: ctrl.signal, keep: (name, value) => keepSecret(d.id, name, value),
      });
      return { ...res, elapsedSeconds: Math.round((now() - started) / 1000), fallBack: all().fallBack };
    } finally {
      running.delete(ctrl);
    }
  }

  function cancel() {
    for (const c of running) c.abort();
    return { ok: true, stopped: running.size };
  }

  return { list, save, remove, select, setOptions, check, slice, cancel, keepSecret, find: (id) => { const d = find(id); return d ? publicView(d) : null; }, file: store.file };
}

// The system key store, as Electron's safeStorage offers it.
function safeKeyStore(safeStorage) {
  const hasAsync = typeof safeStorage.isAsyncEncryptionAvailable === 'function';
  return {
    canEncrypt: async () => (hasAsync ? safeStorage.isAsyncEncryptionAvailable() : safeStorage.isEncryptionAvailable()),
    encrypt: async (t) => Buffer.from(await (hasAsync ? safeStorage.encryptStringAsync(t) : safeStorage.encryptString(t))).toString('base64'),
    decrypt: async (code) => {
      const buf = Buffer.from(code, 'base64');
      if (!hasAsync) return safeStorage.decryptString(buf);
      const r = await safeStorage.decryptStringAsync(buf);
      return typeof r === 'string' ? r : r.result;
    },
  };
}

function registerDestinationsIpc({ ipcMain, destinations }) {
  ipcMain.handle('destinations:list', () => destinations.list());
  ipcMain.handle('destinations:save', (_e, input) => destinations.save(input));
  ipcMain.handle('destinations:remove', (_e, id) => destinations.remove(String(id || '')));
  ipcMain.handle('destinations:select', (_e, id) => destinations.select(String(id || '')));
  ipcMain.handle('destinations:options', (_e, o) => destinations.setOptions(o && typeof o === 'object' ? o : {}));
  ipcMain.handle('destinations:check', (_e, id) => destinations.check(String(id || '')));
  ipcMain.handle('destinations:cancel', () => destinations.cancel());
}

module.exports = { createDestinations, safeKeyStore, registerDestinationsIpc, sanitize, LOCAL, file: (dir) => path.join(dir, 'destinations.json') };

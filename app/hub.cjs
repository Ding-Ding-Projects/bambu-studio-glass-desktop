// Status in Discord, the app's side. The Discord bridge runs inside the Status Hub, a separate
// project; this app never holds a Discord token. It writes its sessions to one session view file in
// a folder the Hub reads, and reads answers from that folder's inbox, which is where the Hub's
// replies route puts a reply made in Discord. A presence file the Hub may write is read for display
// only, and so is the alarm file, where the Hub lists its alarm destinations and the last dispatch it
// made. Nothing here opens a network connection.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VIEW = 'session-view.json';
const INBOX = 'inbox';
const SCHEMA = 'session-view.v1';
const STATES = ['working', 'question', 'idle', 'done', 'failed'];
const MAX_SESSIONS = 50;
const MAX_TEXT = 400;
const MAX_ANSWERS = 50;

const str = (v, n = MAX_TEXT) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
const safeId = (v) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(v || ''));

/** A session view the Hub can read: only known fields, trimmed, at most 50 sessions. */
function cleanView(view) {
  const v = view || {};
  const sessions = (Array.isArray(v.sessions) ? v.sessions : []).filter((s) => s && safeId(s.id)).slice(0, MAX_SESSIONS).map((s) => {
    const out = { id: s.id, name: str(s.name, 120), state: STATES.includes(s.state) ? s.state : 'idle', sub: str(s.sub) };
    if (Number.isFinite(s.stepsDone) && Number.isFinite(s.steps) && s.steps > 0) Object.assign(out, { stepsDone: Math.max(0, Math.min(s.steps, Math.round(s.stepsDone))), steps: Math.round(s.steps) });
    const q = s.question;
    if (q && safeId(q.id)) out.question = { id: q.id, text: str(q.text), options: (Array.isArray(q.options) ? q.options : []).slice(0, 5).map((o) => str(o, 40)) };
    return out;
  });
  return { schema: SCHEMA, app: 'bambu-studio-glass', project: str(v.project, 120), at: new Date(v.at || Date.now()).toISOString(), sessions };
}

/** An answer as it lands in the inbox; anything else in that folder is left alone. */
function cleanAnswer(a, file) {
  if (!a || typeof a !== 'object' || !safeId(a.session) || !safeId(a.question)) return null;
  const text = str(a.text).trim();
  if (!text) return null;
  const via = a.via === 'sample' ? 'sample' : a.via === 'discord' ? 'discord' : 'other';
  return { file, session: a.session, question: a.question, text, from: str(a.from, 80), via, at: str(a.at, 40) };
}

/** The Hub's presence file, read for display only: never a token, only what the Hub reports about it. */
function cleanPresence(p) {
  const b = p && p.bridge;
  if (!b || typeof b !== 'object') return null;
  return { present: b.present === true, readReplyOnly: b.permissions === 'read-reply', separate: b.separate === true, setAt: str(b.setAt, 40) };
}

const ALARM_KINDS = ['ha', 'discord', 'webhook'];
const ALARM_RESULTS = ['delivered', 'failed', 'refused', 'held'];
const ALARM_CONDITIONS = ['destroyed', 'intrusion_attempt', 'reset', 'unavailable', 'vocabulary_leak'];

/** The Hub's alarm file, read for display only: names, kinds and addresses, never a secret's value. */
function cleanAlarms(a) {
  if (!a || typeof a !== 'object') return null;
  const destinations = (Array.isArray(a.destinations) ? a.destinations : []).filter((d) => d && ALARM_KINDS.includes(d.kind)).slice(0, 20).map((d) => ({
    name: str(d.name, 80) || 'Destination', kind: d.kind, address: str(d.address, 300), secret: d.secret === true || d.secretPresent === true,
  }));
  const l = a.last;
  let last = null;
  if (l && typeof l === 'object' && ALARM_CONDITIONS.includes(l.condition)) {
    last = { condition: l.condition, verified: l.verified === true, at: str(l.at, 40),
      results: (Array.isArray(l.results) ? l.results : []).filter((r) => r && ALARM_RESULTS.includes(r.result)).slice(0, 20).map((r) => ({
        name: str(r.name, 80), result: r.result, attempts: Number.isFinite(r.attempts) ? Math.max(0, Math.min(10, Math.round(r.attempts))) : 0, note: str(r.note, 200) })) };
  }
  return { destinations, last, setAt: str(a.setAt, 40) };
}

/** The Hub's display list, read for display only: a name and an installation ID for each display. */
function cleanDisplays(d) {
  const list = Array.isArray(d && d.displays) ? d.displays : [];
  return list.filter((x) => x && typeof x === 'object').slice(0, 20).map((x) => ({ name: str(x.name, 80) || 'Display', installation: str(x.installation, 80), paused: x.paused !== false }));
}

/** A saved frame must be a GIF or a WebP of at most 64 KiB, checked by its first bytes. */
function frameKind(bytes) {
  const b = Buffer.from(bytes || []);
  if (b.length < 12 || b.length > 65536) return null;
  if (b.toString('latin1', 0, 6) === 'GIF89a') return 'gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function makeHub({ folder }) {
  let dir = folder;
  const inbox = () => path.join(dir, INBOX);
  const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 1)); fs.renameSync(file + '.tmp', file); };
  return {
    folder: () => dir,
    setFolder(next) { if (!next || !path.isAbsolute(next)) throw new Error('Pick a folder.'); dir = next; return dir; },
    publish(view) { const v = cleanView(view); write(path.join(dir, VIEW), v); return { at: v.at, sessions: v.sessions.length, bytes: Buffer.byteLength(JSON.stringify(v, null, 1)) }; },
    read() { try { return JSON.parse(fs.readFileSync(path.join(dir, VIEW), 'utf8')); } catch { return null; } },
    answers() {
      let names = [];
      try { names = fs.readdirSync(inbox()).filter((n) => /^[A-Za-z0-9._-]{1,120}\.json$/.test(n)).sort().slice(0, MAX_ANSWERS); } catch { return []; }
      const out = [];
      for (const n of names) {
        let a = null;
        try { const raw = fs.readFileSync(path.join(inbox(), n), 'utf8'); if (raw.length <= 8192) a = cleanAnswer(JSON.parse(raw), n); } catch { a = null; }
        if (a) out.push(a);
      }
      return out;
    },
    /** Moves a used answer out of the inbox, into inbox/read. */
    take(file) {
      if (!/^[A-Za-z0-9._-]{1,120}\.json$/.test(String(file || ''))) throw new Error('That is not an inbox answer.');
      const from = path.join(inbox(), file);
      if (!fs.existsSync(from)) return false;
      fs.mkdirSync(path.join(inbox(), 'read'), { recursive: true });
      fs.renameSync(from, path.join(inbox(), 'read', file));
      return true;
    },
    /** A sample reply, written into the inbox as the Hub's replies route would; marked as a sample. */
    sample({ session, question, text }) {
      const a = cleanAnswer({ session, question, text, via: 'sample', from: 'Sample reply', at: new Date().toISOString() }, '');
      if (!a) throw new Error('A sample reply needs a session, a question and some words.');
      const file = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}.json`;
      write(path.join(inbox(), file), { session: a.session, question: a.question, text: a.text, via: 'sample', from: a.from, at: a.at });
      return file;
    },
    presence() { try { return cleanPresence(JSON.parse(fs.readFileSync(path.join(dir, 'hub.json'), 'utf8'))); } catch { return null; } },
    displays() {
      try { const raw = fs.readFileSync(path.join(dir, 'displays.json'), 'utf8'); return raw.length <= 65536 ? cleanDisplays(JSON.parse(raw)) : null; } catch { return null; }
    },
    alarms() {
      try { const raw = fs.readFileSync(path.join(dir, 'alarms.json'), 'utf8'); return raw.length <= 65536 ? cleanAlarms(JSON.parse(raw)) : null; } catch { return null; }
    },
  };
}

function registerHubIpc({ ipcMain, app, dialog, shell, getWin, env = process.env }) {
  const fallback = env.BSG_HUB_DIR || path.join(app.getPath('userData'), 'status-hub');
  const hub = makeHub({ folder: fallback });
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  h('hub:folder', (f) => { if (f) { try { hub.setFolder(String(f)); } catch { hub.setFolder(fallback); } } return hub.folder(); });
  h('hub:pick', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Status Hub folder', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : hub.setFolder(r.filePaths[0]);
  });
  h('hub:reveal', () => { fs.mkdirSync(hub.folder(), { recursive: true }); return shell.openPath(hub.folder()); });
  h('hub:publish', (view) => hub.publish(view));
  h('hub:answers', () => hub.answers());
  h('hub:take', (file) => hub.take(file));
  h('hub:sample', (a) => hub.sample(a || {}));
  h('hub:presence', () => hub.presence());
  h('hub:alarms', () => hub.alarms());
  h('hub:displays', () => hub.displays());
  h('hub:saveFrame', async (bytes, base) => {
    const kind = frameKind(bytes);
    if (!kind) throw new Error('That is not a GIF or WebP frame file of at most 64 KiB.');
    const name = String(base || 'status-frame').replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 60) || 'status-frame';
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save the status frame', defaultPath: `${name}.${kind}`, filters: [{ name: kind === 'gif' ? 'GIF picture' : 'WebP picture', extensions: [kind] }] });
    if (r.canceled || !r.filePath) return { saved: false };
    fs.writeFileSync(r.filePath, Buffer.from(bytes));
    return { saved: true, name: path.basename(r.filePath), bytes: Buffer.from(bytes).length };
  });
  return hub;
}

module.exports = { makeHub, registerHubIpc, cleanView, cleanAnswer, cleanPresence, cleanAlarms, cleanDisplays, frameKind, SCHEMA, VIEW };

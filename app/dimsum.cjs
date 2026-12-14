// Dim sum surprise: at about one start in ten (never the very first), a small card on Home names
// one dish in English and Cantonese, with its picture. The dishes are the ones this app's own
// releases are named after: each release's notes carry a "Code name" line with a link to the
// dish's photo among the public dim sum catalogue's release assets. Pictures are fetched only
// from there, only when a surprise is about to show, and kept small in the app data folder. A
// picture is never made up: a dish with no reachable photo shows by name and says so.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fetchNotes } = require('./help.cjs');

// The same photo rule as the website (site/release.mjs): the catalogue's own release assets only.
const PHOTO = /\(\[photo\]\((https:\/\/github\.com\/Ding-Ding-Projects\/dim-sum-photos\/releases\/download\/catalog-v1[A-Za-z0-9._-]*\/[A-Za-z0-9._-]+\.(?:png|jpe?g|webp))\)/;
const CATALOG = 'https://raw.githubusercontent.com/Ding-Ding-Projects/dim-sum-photos/main/catalog/index.json';
const SOURCE = 'https://github.com/Ding-Ding-Projects/dim-sum-photos';
const CHANCE = 10; // shown when the roll, 1 to 100, is this or less: about one start in ten
const DAY = 24 * 60 * 60 * 1000;
const LIMIT = { photo: 12 * 1024 * 1024, catalog: 24 * 1024 * 1024, log: 60 };
const KINDS = ['none', 'shown', 'held', 'first'];

const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** The dishes named in release notes, newest first, each once. */
function dishesFromNotes(notes) {
  const out = [];
  const seen = new Set();
  for (const n of Array.isArray(notes) ? notes : []) {
    const m = /^Code name: (.+)$/m.exec(String(n && n.body || ''));
    if (!m) continue;
    const line = m[1];
    const photo = (PHOTO.exec(line) || [])[1] || null;
    const [en, zh] = line.replace(/\s*\(\[photo\].*$/, '').split(' · ').map((s) => clip(s, 120));
    if (!en || !zh || seen.has(en)) continue;
    seen.add(en);
    out.push({ en, zh, photo, release: clip(n.id, 80) });
  }
  return out;
}

const STAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d [A-Z]{2,5}$/;

/** What one release's notes say about it: its dish (code name and photo) and how long its build took. */
function releaseFacts(note) {
  const body = String(note && note.body || '');
  let dish = null;
  const m = /^Code name: (.+)$/m.exec(body);
  if (m) {
    const photo = (PHOTO.exec(m[1]) || [])[1] || null;
    const [en, zh] = m[1].replace(/\s*\(\[photo\].*$/, '').replace(/\.$/, '').split(' · ').map((s) => clip(s, 120));
    if (en && zh) dish = { en, zh, photo };
  }
  const line = (k) => { const x = new RegExp(`^Workflow ${k}: (.+)$`, 'm').exec(body); return x ? x[1].trim() : ''; };
  const started = STAMP.test(line('started')) ? line('started') : null;
  const completed = STAMP.test(line('completed')) ? line('completed') : null;
  const d = /^(\d{1,3}):([0-5]\d):([0-5]\d)$/.exec(line('duration'));
  const seconds = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null;
  return { id: clip(note && note.id, 80), dish, build: seconds !== null || started || completed ? { started, completed, seconds } : null };
}

/** The kept release whose tag is this version, such as v0.1.325-ci.325 for 0.1.325. */
function releaseFor(version, notes) {
  const v = String(version || '');
  if (!/^\d+\.\d+\.\d+$/.test(v)) return null;
  return (Array.isArray(notes) ? notes : []).find((n) => n && (n.id === `v${v}` || String(n.id).startsWith(`v${v}-`))) || null;
}

/** The catalogue's words for the wanted dishes only: jyutping, description and picture text. */
function catalogFor(catalog, wanted) {
  const out = {};
  const list = catalog && Array.isArray(catalog.dishes) ? catalog.dishes : [];
  for (const w of wanted) {
    const d = list.find((x) => x && x.name && x.name.en === w.en && x.name.zhHant === w.zh);
    if (!d) continue;
    out[w.en] = {
      jyutping: clip(d.jyutping, 120),
      desc: clip(d.description && d.description.en, 400),
      descYue: clip(d.description && d.description.yue, 300),
      alt: clip(d.image && d.image.alt && d.image.alt.en, 200),
      altYue: clip(d.image && d.image.alt && d.image.alt.yue, 200),
    };
  }
  return out;
}

/** What kind of picture the bytes are, from their first bytes, or null. */
function imageKind(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** One start's draw. The very first start only notes that it happened. */
function draw(count, roll) {
  const k = count + 1;
  const first = k === 1;
  return { k, roll, first, drawn: !first && roll <= CHANCE };
}

/** A log entry as the window reports it, cleaned, or null. */
function outcomeOk(o) {
  if (!o || typeof o !== 'object' || !Number.isInteger(o.k) || o.k < 1) return null;
  if (!KINDS.includes(o.kind)) return null;
  return { k: o.k, kind: o.kind, out: clip(o.out, 140), dish: o.dish ? clip(o.dish, 120) : null };
}

async function readBody(res, max) {
  const len = Number(res.headers && res.headers.get && res.headers.get('content-length'));
  if (len && len > max) throw new Error('The file is larger than expected.');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > max) throw new Error('The file is larger than expected.');
  return buf;
}

function createDimSum({ dir, notesFile, fetchFn, shrink = null, now = () => Date.now(), rand = () => crypto.randomInt(1, 101) }) {
  const file = (n) => path.join(dir, n);
  const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; } };
  const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v)); };
  let started = null;

  function launches() {
    const s = readJson(file('launches.json'), null);
    if (!s || !Number.isInteger(s.count) || !Array.isArray(s.log)) return { count: 0, log: [] };
    return { count: s.count, log: s.log.filter((l) => l && Number.isInteger(l.k)).slice(0, LIMIT.log) };
  }

  /** Called once per start: draws, and keeps the draw in the launch log. */
  function launch() {
    if (started) return started;
    const s = launches();
    const d = draw(s.count, rand());
    s.count = d.k;
    const kind = d.first ? 'first' : d.drawn ? 'held' : 'none';
    s.log.unshift({ k: d.k, roll: d.roll, at: new Date(now()).toISOString(), kind, out: d.first ? 'First start: never shown' : d.drawn ? 'Drawn' : 'No surprise this start', dish: null });
    s.log = s.log.slice(0, LIMIT.log);
    writeJson(file('launches.json'), s);
    started = d;
    return d;
  }

  function outcome(o) {
    const v = outcomeOk(o);
    if (!v) return { ok: false };
    const s = launches();
    const row = s.log.find((l) => l.k === v.k);
    if (!row) return { ok: false };
    Object.assign(row, { kind: v.kind, out: v.out, dish: v.dish });
    writeJson(file('launches.json'), s);
    return { ok: true };
  }

  async function notes() {
    const saved = readJson(notesFile, null);
    const fresh = saved && saved.at && now() - Date.parse(saved.at) < 7 * DAY;
    if (fresh && dishesFromNotes(saved.notes).length) return saved.notes;
    try {
      const list = await fetchNotes(fetchFn);
      writeJson(notesFile, { notes: list, at: new Date(now()).toISOString() });
      return list;
    } catch {
      return saved && Array.isArray(saved.notes) ? saved.notes : [];
    }
  }

  async function words(wanted) {
    const kept = readJson(file('catalogue.json'), null);
    const ok = kept && kept.dishes && typeof kept.dishes === 'object';
    if (ok && wanted.every((w) => kept.dishes[w.en])) return kept.dishes;
    if (ok && now() - (kept.at || 0) < DAY) return kept.dishes;
    try {
      const res = await fetchFn(CATALOG, { headers: { Accept: 'application/json', 'User-Agent': 'bambu-studio-glass' } });
      if (!res.ok) throw new Error(`The catalogue answered ${res.status}`);
      const cat = JSON.parse((await readBody(res, LIMIT.catalog)).toString('utf8'));
      const dishes = catalogFor(cat, wanted);
      writeJson(file('catalogue.json'), { at: now(), dishes });
      return dishes;
    } catch {
      return ok ? kept.dishes : {};
    }
  }

  async function picture(d) {
    if (!d.photo) return { data: null, why: 'This release names no photo for the dish.' };
    const name = d.photo.split('/').pop().replace(/\.[a-z]+$/, '');
    const keptPath = file(path.join('photos', name + '.jpg'));
    const rawPath = file(path.join('photos', name + '.img'));
    for (const p of [keptPath, rawPath]) {
      try { const b = fs.readFileSync(p); const k = imageKind(b); if (k) return { data: `data:image/${k};base64,${b.toString('base64')}` }; } catch { /* not kept yet */ }
    }
    try {
      const res = await fetchFn(d.photo, { headers: { Accept: 'image/*', 'User-Agent': 'bambu-studio-glass' } });
      if (!res.ok) throw new Error(`The catalogue answered ${res.status}`);
      const buf = await readBody(res, LIMIT.photo);
      const kind = imageKind(buf);
      if (!kind) throw new Error('The file was not a picture.');
      fs.mkdirSync(path.dirname(keptPath), { recursive: true });
      const small = shrink ? shrink(buf) : null;
      if (small && imageKind(small) === 'jpeg') { fs.writeFileSync(keptPath, small); return { data: `data:image/jpeg;base64,${small.toString('base64')}` }; }
      fs.writeFileSync(rawPath, buf);
      return { data: `data:image/${kind};base64,${buf.toString('base64')}` };
    } catch (e) {
      return { data: null, why: `The picture could not be fetched (${clip(e && e.message, 100)}).` };
    }
  }

  /** One dish for the surprise, with its words and picture, or { none, why }. */
  async function dish(pick = null) {
    const list = dishesFromNotes(await notes());
    if (!list.length) return { none: true, why: 'No release names a dish yet, or the release notes could not be read.' };
    const d = (pick && list.find((x) => x.en === pick)) || list[Math.floor(Math.random() * list.length)];
    const w = (await words(list))[d.en] || {};
    const pic = await picture(d);
    return { en: d.en, zh: d.zh, release: d.release, jyutping: w.jyutping || '', desc: w.desc || '', descYue: w.descYue || '',
      alt: w.alt || `Photograph of ${d.en}`, altYue: w.altYue || d.zh, photo: pic.data, why: pic.why || '', source: SOURCE, count: list.length };
  }

  /** Every dish the releases name, for the page's list. */
  async function list() {
    const all = dishesFromNotes(await notes());
    return all.map((d) => ({ en: d.en, zh: d.zh, release: d.release, hasPhoto: !!d.photo }));
  }

  /** One dish's picture for the page's tiles: kept or fetched, never made up. */
  async function thumb(en) {
    const d = dishesFromNotes(await notes()).find((x) => x.en === en);
    return d ? (await picture(d)).data : null;
  }

  // Release facts read only from the notes already kept on this computer: nothing new is fetched for the list.
  function releases() {
    const saved = readJson(notesFile, null);
    return (saved && Array.isArray(saved.notes) ? saved.notes : []).map(releaseFacts);
  }
  // One kept release with its dish photo (from the public catalogue, kept after the first time) and its jyutping when known.
  async function release(id) {
    const saved = readJson(notesFile, null);
    const n = saved && Array.isArray(saved.notes) ? saved.notes.find((x) => x && x.id === id) : null;
    if (!n) return null;
    const f = releaseFacts(n);
    if (f.dish) {
      const kept = readJson(file('catalogue.json'), null);
      const w = kept && kept.dishes && kept.dishes[f.dish.en];
      f.dish.jyutping = w && w.jyutping ? w.jyutping : null;
      const p = await picture(f.dish);
      f.dish.picture = p.data;
      f.dish.why = p.why || null;
    }
    return f;
  }
  function mine(version) {
    const saved = readJson(notesFile, null);
    const n = releaseFor(version, saved && saved.notes);
    return n ? releaseFacts(n) : null;
  }

  return { launch, outcome, launches, dish, list, thumb, notes, releases, release, mine };
}

function registerDimSumIpc({ ipcMain, app, net, nativeImage }) {
  const shrink = (buf) => {
    try {
      const img = nativeImage.createFromBuffer(buf);
      if (img.isEmpty()) return null;
      const { width } = img.getSize();
      return (width > 480 ? img.resize({ width: 480, quality: 'best' }) : img).toJPEG(82);
    } catch { return null; }
  };
  const ds = createDimSum({ dir: path.join(app.getPath('userData'), 'dimsum'), notesFile: path.join(app.getPath('userData'), 'release-notes.json'),
    fetchFn: net.fetch.bind(net), shrink });
  ipcMain.handle('dimsum:launch', () => ds.launch());
  ipcMain.handle('dimsum:outcome', (_e, o) => ds.outcome(o));
  ipcMain.handle('dimsum:log', () => ds.launches());
  ipcMain.handle('dimsum:list', () => ds.list());
  ipcMain.handle('dimsum:thumb', (_e, en) => (typeof en === 'string' && en.length <= 120 ? ds.thumb(en) : null));
  ipcMain.handle('dimsum:releases', () => ds.releases());
  ipcMain.handle('dimsum:release', (_e, id) => (typeof id === 'string' && id.length <= 80 ? ds.release(id) : null));
  ipcMain.handle('dimsum:mine', () => ds.mine(app.getVersion()));
  ipcMain.handle('dimsum:dish', (_e, q) => ds.dish(q && typeof q.pick === 'string' ? q.pick.slice(0, 120) : null));
  return ds;
}

module.exports = { PHOTO, CATALOG, SOURCE, CHANCE, dishesFromNotes, releaseFacts, releaseFor, catalogFor, imageKind, draw, outcomeOk, createDimSum, registerDimSumIpc };

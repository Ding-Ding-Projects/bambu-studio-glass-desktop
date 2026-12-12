// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Prefs = require('../app/ui/lib/prefs.js');
const Recents = require('../app/ui/lib/recents.js');
const Melody = require('../app/ui/lib/melody-model.js');
const Melodies = require('../app/ui/lib/melodies.js');
const { createStore } = require('../app/store.cjs');
const { createUserPresets } = require('../app/userpresets.cjs');
const { createCalibrationStore } = require('../app/calibration.cjs');
const { createMelodyStore, createDraftStore } = require('../app/melodies.cjs');
const { createNotes } = require('../app/notes.cjs');
const { listArticles, readArticle } = require('../app/help.cjs');
const { reference } = require('./files.cjs');
const base = path.resolve(__dirname, '..');
const version = require('../app/package.json').version;

function createPreferences({ dataDir, files, printerMelodies }) {
  const store = createStore(path.join(dataDir, 'prefs.json'), { sanitize: Prefs.sanitize, defaults: Prefs.defaults });
  const recentStore = createStore(path.join(dataDir, 'recents.json'), {
    sanitize: (src) => ({ entries: Recents.sanitize(src?.entries) }),
    defaults: () => ({ entries: [] }),
  });
  const presets = createUserPresets(path.join(dataDir, 'user-presets.json'));
  const calibration = createCalibrationStore(path.join(dataDir, 'calibration.json'));
  const melodyStore = createMelodyStore(path.join(dataDir, 'melody-picks.json'));
  const draft = createDraftStore(path.join(dataDir, 'melody-draft.json'));
  const notes = createNotes(path.join(dataDir, 'notes'));
  const docsDir = path.join(base, 'docs');
  const info = { version, userData: 'Hosted instance storage', platform: 'browser', hosted: true };
  const updates = { state: 'unavailable', installed: version, reason: 'Update this edition through its deployment tools.' };
  const snapshot = () => {
    const { damaged, hasBackup } = store.state();
    return { values: store.get(), state: { damaged, hasBackup } };
  };
  const recent = () => recentStore.get().entries;
  const persist = (entries) => recentStore.set('entries', entries);
  const showRecent = async () => Promise.all(recent().map(async (item) => {
    const file = await files.get(item.path).catch(() => null);
    return { ...item, name: Recents.baseName(item.path), folder: 'Hosted files', exists: Boolean(file) };
  }));
  const updateRecent = async (next) => { persist(next); return showRecent(); };
  const projectPath = async (ref) => ref ? (await files.get(ref, 'project')).path : '';
  return {
    'app:info': () => info,
    'prefs:get': snapshot,
    'prefs:set': (key, val) => {
      const r = Prefs.validate(String(key), val);
      if (!r.ok || (Prefs.rowFor(String(key))?.type === 'path' && val)) {
        return { ok: false, ...snapshot(), error: r.ok ? 'The browser cannot select a folder on the service host.' : r.error };
      }
      store.set(String(key), r.value, { keepBackup: !!Prefs.HIDDEN[key] });
      if (key === 'recentsKeep') persist(Recents.trim(recent(), r.value));
      return { ok: true, ...snapshot() };
    },
    'prefs:reset': (keys) => {
      store.reset(Array.isArray(keys) ? keys.map(String).filter((key) => Prefs.rowFor(key)) : null, ['firstStartDone']);
      return { ok: true, ...snapshot() };
    },
    'prefs:restore-backup': () => {
      const result = store.restoreBackup();
      return { ...snapshot(), ok: result.ok, error: result.error };
    },
    'prefs:acknowledge-damage': () => { store.acknowledgeDamage(); return { ok: true, ...snapshot() }; },
    'recents:list': showRecent,
    'recents:add': async (ref) => {
      const file = await files.get(ref);
      return updateRecent(Recents.add(recent(), reference(file), Date.now(), store.get().recentsKeep));
    },
    'recents:pin': (ref, on) => updateRecent(Recents.pin(recent(), ref, on)),
    'recents:remove': (ref) => updateRecent(Recents.remove(recent(), ref)),
    'recents:clear': () => updateRecent(Recents.clear(recent())),
    'recents:open': async (ref) => {
      const match = recent().find((entry) => entry.path === ref);
      const file = match && await files.get(ref).catch(() => null);
      return file ? { ok: true, kind: file.kind, path: reference(file) } : { ok: false, missing: true, error: 'That file is unavailable.' };
    },
    'wording:get': () => require('../app/ui/i18n/yue-HK.json'),
    'userPresets:list': presets.list,
    'userPresets:save': (q) => presets.save(q || {}),
    'userPresets:remove': (q) => presets.remove(q || {}),
    'userPresets:select': (q) => presets.select(q || {}),
    'calibration:list': calibration.list,
    'calibration:save': (q) => calibration.save({ ...q, now: undefined }),
    'calibration:forget': (q) => calibration.forget(q || {}),
    'melodies:get': melodyStore.get,
    'melodies:set': melodyStore.set,
    'melodies:random-get': melodyStore.getRandom,
    'melodies:random-set': melodyStore.setRandom,
    'melodies:import': (raw) => Melodies.importText(String(raw || '')),
    'melodies:export': (picks) => ({ ok: true, text: Melodies.exportText(picks), name: 'print-melodies.json' }),
    'melody:draft-get': draft.get,
    'melody:draft-set': draft.set,
    'melody:open': (text) => ({ ok: true, melody: Melody.fromJson(String(text || '')) }),
    'melody:save': (raw) => {
      const tune = Melody.clean(raw);
      if (!tune) return { ok: false, error: 'This tune cannot be saved.' };
      const problem = Melody.problem(tune);
      return problem ? { ok: false, error: Melody.problemText(problem) }
        : { ok: true, text: Melody.toJson(tune), name: 'print-melody.json' };
    },
    'printer-melodies:get': printerMelodies.all,
    'printer-melodies:set': printerMelodies.set,
    'notes:list': async (ref) => {
      const result = notes.list(await projectPath(ref));
      if (result.project) result.project.path = ref;
      return { ...result, ok: true };
    },
    'notes:get': async (ref, id) => ({ ok: true, note: notes.get(await projectPath(ref), String(id)) }),
    'notes:create': async (ref, doc) => ({ ok: true, note: notes.create(await projectPath(ref), doc) }),
    'notes:save': async (ref, id, doc) => notes.save(await projectPath(ref), String(id), doc),
    'notes:history': async (ref, id) => ({ ok: true, revisions: notes.history(await projectPath(ref), String(id)) }),
    'notes:restore': async (ref, id, at) => ({ ok: true, note: notes.restore(await projectPath(ref), String(id), at) }),
    'notes:remove': async (ref, id) => ({ ok: true, removed: notes.remove(await projectPath(ref), String(id)) }),
    'notes:label': async (ref, plate, label) => notes.label(await projectPath(ref), plate, label),
    'notes:settings': (over) => ({ ok: true, settings: notes.settings(over), languages: [] }),
    'help:list': () => listArticles(docsDir),
    'help:get': (id) => typeof id === 'string' && id.length < 300 ? readArticle(docsDir, id) : null,
    'help:changelog': () => {
      try { return JSON.parse(fs.readFileSync(path.join(base, 'app', 'resources', 'changelog.json'), 'utf8')); }
      catch { return { versions: [] }; }
    },
    'help:about': () => info,
    'help:notes': () => ({ notes: [], error: 'Release notes are available from the deployment release.' }),
    'updates:state': () => updates,
    'updates:check': () => updates,
    'paths:check': () => ({ ok: false, error: 'Host paths are set during deployment.' }),
    'paths:browse': () => ({ ok: false, error: 'Host paths are set during deployment.' }),
    'destinations:list': () => ({ ok: true, selected: 'local', waitMinutes: 20, fallBack: 'never', kinds: [], list: [{ id: 'local', kind: 'local', label: 'Hosted engine', settings: {}, secrets: [], remote: false, ready: true }] }),
  };
}

module.exports = { createPreferences };

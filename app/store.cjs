'use strict';
// A small settings file: read once, written whole, with a backup of the last good copy.
// A file that cannot be read is set aside, never deleted, and reported as damaged.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');

function createStore(file, { sanitize, defaults }) {
  const backup = `${file}.bak`;
  const aside = file.replace(/\.json$/, '') + '.damaged.json';
  let values = null;
  let damaged = false;

  function load() {
    if (values) return values;
    values = defaults();
    let raw = null;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { return values; }   // no file yet: first start
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      values = sanitize(parsed);
    } catch {
      damaged = true;
      try { fs.renameSync(file, aside); } catch { /* keep going with defaults */ }
    }
    return values;
  }

  function save({ keepBackup = false } = {}) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // The copy on disk is known good (it was read or written by this code), so keep it as the backup.
    if (!keepBackup) try { if (fs.existsSync(file)) fs.copyFileSync(file, backup); } catch { /* a backup is best effort */ }
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(values, null, 2));
    fs.renameSync(tmp, file);
  }

  return {
    file, backup, aside,
    get: () => ({ ...load() }),
    // keepBackup: true for bookkeeping values, so they do not replace the backup of real settings.
    set(key, value, opts) { load(); values = sanitize({ ...values, [key]: value }); save(opts); return { ...values }; },
    patch(obj) { load(); values = sanitize({ ...values, ...obj }); save(); return { ...values }; },
    // keys: the settings to reset, or null for all of them except the ones named in keep.
    reset(keys, keep = []) {
      load();
      const d = defaults();
      if (!keys) { for (const k of keep) if (k in values) d[k] = values[k]; values = d; }
      else for (const k of keys) if (k in d) values[k] = d[k];
      save();
      return { ...values };
    },
    state: () => { load(); return { damaged, hasBackup: fs.existsSync(backup), file, kept: damaged ? aside : null }; },
    restoreBackup() {
      let parsed;
      try { parsed = JSON.parse(fs.readFileSync(backup, 'utf8')); } catch { return { ok: false, error: 'There is no backup that can be read.' }; }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: 'There is no backup that can be read.' };
      load();
      values = sanitize(parsed);
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(values, null, 2));
      fs.renameSync(tmp, file);
      damaged = false;
      return { ok: true, values: { ...values } };
    },
    // The person chose to start over from defaults: the damaged copy stays on disk.
    acknowledgeDamage() { load(); damaged = false; save(); return { ...values }; },
  };
}

module.exports = { createStore };

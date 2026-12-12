// Keeps two records in this browser, for every page of the website:
//   history: every change a visitor makes to what this website saves (settings, language and modes,
//            School mode, the words file). Append-only: a restore is a new entry, nothing is edited in
//            place, and only the visitor's own prune takes entries away.
//   notices: every notification the website showed, so the Activity page can list, search and clear them.
// A problem writing either record never stops the visitor's own change.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const HKEY = 'bsg-history';
  const NKEY = 'bsg-notices';
  const LKEY = 'bsg-history-labels';
  const NOTICE_CAP = 500;
  const VALUE_CAP = 65536; // characters kept per value; a larger value is noted, not kept
  // What history follows, and what each one is called.
  const AREAS = { 'bsg-site-settings': 'Look', 'bsg-site-prefs': 'Language and modes', 'bsg-school': 'School mode', 'bsg-words': 'Your own words', 'bsg-notices': 'Notifications', 'bsg-looks': 'Restyled parts', 'bsg-folds': 'Folded panels', 'bsg-logo': 'Logo' };
  const FIELDS = {
    theme: 'Theme', accent: 'Accent colour', motion: 'Motion', glass: 'Glass', text: 'Text size', lang: 'Language', funEn: 'Playful level, English', funYue: 'Playful level, Cantonese',
    emoji: 'Emoji in messages', narr: 'Narrator', rules: 'Schedule rules', focus: 'Focus modes', dim: 'Dim sum surprise', mess: 'Clean-up reminder', on: 'School mode', name: 'School mode name',
    lock: 'PIN or password', entries: 'Words', schemaVersion: 'Words file version', own: 'Your own accent colour', rainbow: 'Rainbow', parts: 'Parts', kind: 'Logo', img: 'Logo picture',
  };
  const S = Storage.prototype;
  const set0 = S.setItem; const rem0 = S.removeItem; const get0 = S.getItem;
  let store = null;
  try { store = window.localStorage; } catch { /* storage is blocked: nothing is kept, nothing is recorded */ }
  const raw = (k) => { try { return store ? get0.call(store, k) : null; } catch { return null; } };
  const readList = (k) => { try { const v = JSON.parse(raw(k) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const ACTION_OK = { changed: 1, added: 1, removed: 1, restored: 1, imported: 1, 'cleared-notices': 1, 'restored-notices': 1, pruned: 1 };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const writeRaw = (k, v) => set0.call(store, k, v);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------------------------------------------------------------- describing a change
  const short = (v) => {
    if (v === undefined || v === null) return 'nothing';
    if (typeof v === 'boolean') return v ? 'on' : 'off';
    if (typeof v === 'object') return Array.isArray(v) ? `${v.length} item${v.length === 1 ? '' : 's'}` : 'changed';
    const s = String(v);
    return s.length > 28 ? s.slice(0, 27) + '…' : s;
  };
  const parse = (s) => { if (s === null || s === undefined) return undefined; try { return JSON.parse(s); } catch { return s; } };
  const label = (k) => FIELDS[k] || k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  /** The fields that differ between two saved values: [{ field, before, after }]. Secrets stay hidden. */
  function diff(key, before, after) {
    const a = parse(before); const b = parse(after);
    const secret = (f) => f === 'lock';
    const show = (f, v) => (secret(f) ? (v ? 'set' : 'not set') : v);
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
      const out = [];
      for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (JSON.stringify(a[f]) !== JSON.stringify(b[f])) out.push({ field: label(f), before: show(f, a[f]), after: show(f, b[f]), key: f });
      }
      return out;
    }
    return [{ field: AREAS[key] || key, before: a, after: b, key: '' }];
  }
  function summary(e) {
    const area = AREAS[e.key] || e.key;
    if (e.action === 'pruned') return `Removed ${e.count} older entr${e.count === 1 ? 'y' : 'ies'} from history`;
    if (e.action === 'cleared-notices') return `Cleared ${e.count} notification${e.count === 1 ? '' : 's'}`;
    if (e.action === 'restored-notices') return `Put back ${e.count} notification${e.count === 1 ? '' : 's'}`;
    if (e.before === null && e.after !== null && !e.omitted) return `${area}: first saved`;
    if (e.after === null) return `${area}: back to defaults`;
    if (e.omitted) return `${area}: changed (too large to keep a copy)`;
    const d = diff(e.key, e.before, e.after);
    const words = d.slice(0, 2).map((x) => (x.key === 'lock' ? `${x.field} ${x.after === 'set' ? 'set' : 'removed'}` : typeof x.before === 'object' || typeof x.after === 'object' ? `${x.field} changed` : `${x.field}: ${short(x.before)} to ${short(x.after)}`));
    const more = d.length > 2 ? ` and ${d.length - 2} more` : '';
    return `${e.action === 'restored' ? 'Restored. ' : e.action === 'imported' ? 'Imported. ' : ''}${area}: ${words.join(', ') || 'saved again'}${more}`;
  }

  // ---------------------------------------------------------------- writing history
  let mode = { action: 'changed', from: null };
  let warned = false;
  function append(entry) {
    try {
      const list = readList(HKEY);
      list.push(entry);
      writeRaw(HKEY, JSON.stringify(list));
      dispatchEvent(new CustomEvent('bsg:history', { detail: entry }));
      return true;
    } catch {
      if (!warned) { warned = true; setTimeout(() => window.BSG?.toast('Your change was saved, but its history entry was not: this browser\'s storage for the website is full. Prune old history on the Activity page.', { kind: 'warn' }), 0); }
      return false;
    }
  }
  function record(key, before, after) {
    const big = (before && before.length > VALUE_CAP) || (after && after.length > VALUE_CAP);
    const e = { id: newId(), at: Date.now(), key, area: AREAS[key], action: after === null ? 'removed' : before === null && mode.action === 'changed' ? 'added' : mode.action,
      before: big ? null : before, after: big ? null : after };
    if (big) e.omitted = Math.max(before?.length || 0, after?.length || 0);
    if (mode.from) e.from = mode.from;
    e.summary = summary(e);
    append(e);
  }
  S.setItem = function (k, v) {
    if (this !== store || !has(AREAS, k) || k === NKEY) return set0.call(this, k, v);
    const before = raw(k);
    set0.call(this, k, v); // the visitor's own change goes first; if it fails, nothing is recorded
    const after = String(v);
    if (before !== after) { try { record(k, before, after); } catch { /* history never fails a change */ } }
  };
  S.removeItem = function (k) {
    if (this !== store || !has(AREAS, k) || k === NKEY) return rem0.call(this, k);
    const before = raw(k);
    rem0.call(this, k);
    if (before !== null) { try { record(k, before, null); } catch { /* history never fails a change */ } }
  };

  // ---------------------------------------------------------------- notices
  function logNotice(n) {
    if (!store) return null;
    const item = { id: newId(), at: Date.now(), kind: n.kind || 'ok', text: String(n.text || '').slice(0, 600), page: String(n.page || document.title.split(' · ')[0]).slice(0, 80), read: false };
    try {
      const list = readList(NKEY);
      list.push(item);
      while (list.length > NOTICE_CAP) list.shift();
      writeRaw(NKEY, JSON.stringify(list));
      dispatchEvent(new CustomEvent('bsg:notices'));
    } catch { /* the toast still shows; it is only not kept */ }
    return item;
  }
  function saveNotices(list) { writeRaw(NKEY, JSON.stringify(list)); dispatchEvent(new CustomEvent('bsg:notices')); }
  const unread = () => readList(NKEY).filter((n) => !n.read).length;

  // ---------------------------------------------------------------- actions for the Activity page
  const reloadSoon = () => setTimeout(() => location.reload(), 500);
  function with_(action, from, fn) { const was = mode; mode = { action, from }; try { return fn(); } finally { mode = was; } }
  /** Puts back the value an entry replaced, as a new entry. Returns a sentence for the visitor. */
  function restore(id, which = 'before') {
    const e = readList(HKEY).find((x) => x.id === id);
    if (!e) return { ok: false, why: 'That entry is no longer in the history.' };
    if (e.action === 'pruned') return { ok: false, why: 'A prune cannot be undone: the removed entries were not kept.' };
    if (e.action === 'cleared-notices' || e.action === 'restored-notices') {
      const items = parse(e.action === 'cleared-notices' ? e.before : e.after) || [];
      const have = readList(NKEY);
      const ids = new Set(have.map((n) => n.id));
      const back = e.action === 'cleared-notices' ? items.filter((n) => !ids.has(n.id)) : [];
      if (e.action === 'restored-notices') return { ok: false, why: 'Clear those notifications again from the list instead.' };
      saveNotices([...have, ...back].sort((a, b) => a.at - b.at));
      append({ id: newId(), at: Date.now(), key: NKEY, area: AREAS[NKEY], action: 'restored-notices', count: back.length, from: id, before: null, after: JSON.stringify(back), summary: summary({ action: 'restored-notices', count: back.length }) });
      return { ok: true, said: `Put back ${back.length} notification${back.length === 1 ? '' : 's'}.`, skipped: items.length - back.length };
    }
    if (e.omitted) return { ok: false, why: 'That value was too large to keep a copy of, so it cannot be put back.' };
    const value = which === 'after' ? e.after : e.before;
    if (value === raw(e.key)) return { ok: false, why: 'That value is already the one in use.' };
    with_('restored', id, () => { if (value === null) localStorage.removeItem(e.key); else localStorage.setItem(e.key, value); });
    reloadSoon();
    return { ok: true, said: `${AREAS[e.key]} restored. The page reloads to show it.` };
  }
  function clearNotices(ids) {
    const want = new Set(ids);
    const have = readList(NKEY);
    const gone = have.filter((n) => want.has(n.id));
    if (!gone.length) return 0;
    saveNotices(have.filter((n) => !want.has(n.id)));
    append({ id: newId(), at: Date.now(), key: NKEY, area: AREAS[NKEY], action: 'cleared-notices', count: gone.length, before: JSON.stringify(gone), after: null, summary: summary({ action: 'cleared-notices', count: gone.length }) });
    return gone.length;
  }
  function markRead(ids, read = true) {
    const want = new Set(ids);
    saveNotices(readList(NKEY).map((n) => (want.has(n.id) ? Object.assign({}, n, { read }) : n)));
  }
  function prune(before) {
    const list = readList(HKEY);
    const keep = list.filter((e) => e.at >= before);
    const n = list.length - keep.length;
    if (!n) return 0;
    writeRaw(HKEY, JSON.stringify(keep));
    const labels = labelsAll();
    for (const id of Object.keys(labels)) if (!keep.some((e) => e.id === id)) delete labels[id];
    writeRaw(LKEY, JSON.stringify(labels));
    append({ id: newId(), at: Date.now(), key: HKEY, area: 'History', action: 'pruned', count: n, cutoff: before, before: null, after: null, summary: summary({ action: 'pruned', count: n }) });
    return n;
  }
  function labelsAll() { try { const v = JSON.parse(raw(LKEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
  function setLabel(id, text) {
    const l = labelsAll();
    const t = String(text || '').trim().slice(0, 80);
    if (t) l[id] = t; else delete l[id];
    writeRaw(LKEY, JSON.stringify(l));
    dispatchEvent(new CustomEvent('bsg:history'));
  }
  /** Imports settings rows ({ key, value }) as new entries marked imported. */
  function importSettings(rows) {
    let done = 0; const skipped = [];
    for (const r of rows) {
      if (!has(AREAS, r.key) || r.key === NKEY) { skipped.push(`${r.key}: not something this website saves`); continue; }
      const v = typeof r.value === 'string' ? r.value : JSON.stringify(r.value);
      if (v === raw(r.key)) { skipped.push(`${AREAS[r.key]}: already the same`); continue; }
      with_('imported', null, () => localStorage.setItem(r.key, v));
      done++;
    }
    if (done) reloadSoon();
    return { done, skipped };
  }
  function importNotices(items) {
    const have = readList(NKEY); const ids = new Set(have.map((n) => n.id));
    const add = items.filter((n) => n && n.id && !ids.has(n.id) && Number.isFinite(n.at)).map((n) => ({ id: String(n.id), at: n.at, kind: ['ok', 'info', 'warn', 'problem'].includes(n.kind) ? n.kind : 'info', text: String(n.text || '').slice(0, 600), page: String(n.page || '').slice(0, 80), read: !!n.read }));
    if (add.length) saveNotices([...have, ...add].sort((a, b) => a.at - b.at).slice(-NOTICE_CAP));
    return { done: add.length, skipped: items.length - add.length };
  }
  /** Adds exported history entries that are not here yet. History stays append-only: nothing here is replaced. */
  function importHistory(items) {
    const have = readList(HKEY); const ids = new Set(have.map((e) => e.id));
    const ok = (v) => v === null || v === undefined || typeof v === 'string';
    const add = items.filter((e) => e && e.id && !ids.has(e.id) && Number.isFinite(e.at) && has(ACTION_OK, e.action) && ok(e.before) && ok(e.after))
      .map((e) => ({ id: String(e.id), at: e.at, key: String(e.key || ''), area: String(e.area || ''), action: e.action, summary: String(e.summary || '').slice(0, 300), before: e.before ?? null, after: e.after ?? null,
        ...(e.from ? { from: String(e.from) } : {}), ...(Number.isFinite(e.count) ? { count: e.count } : {}), imported: true }));
    if (add.length) {
      try { writeRaw(HKEY, JSON.stringify([...have, ...add].sort((a, b) => a.at - b.at))); } catch { return { done: 0, skipped: items.length }; }
      const L = labelsAll(); for (const e of items) if (e && e.label && add.some((a) => a.id === e.id)) L[e.id] = String(e.label).slice(0, 80);
      writeRaw(LKEY, JSON.stringify(L));
      dispatchEvent(new CustomEvent('bsg:history'));
    }
    return { done: add.length, skipped: items.length - add.length };
  }
  /** What can be exported as settings: one row per saved area. The School mode check value is left out. */
  function settingsRows() {
    const rows = []; const omitted = [];
    for (const [key, area] of Object.entries(AREAS)) {
      if (key === NKEY) continue;
      const v = parse(raw(key));
      if (v === undefined) continue;
      if (key === 'bsg-school' && v && typeof v === 'object' && v.lock) { const c = Object.assign({}, v); delete c.lock; rows.push({ key, area, value: c }); omitted.push('the School mode PIN or password check value'); continue; }
      rows.push({ key, area, value: v });
    }
    return { rows, omitted };
  }

  window.BSG_REC = Object.freeze({
    AREAS, history: () => readList(HKEY), notices: () => readList(NKEY), labels: labelsAll, diff, summary, unread,
    logNotice, restore, clearNotices, markRead, prune, setLabel, importSettings, importNotices, importHistory, settingsRows,
  });
})();

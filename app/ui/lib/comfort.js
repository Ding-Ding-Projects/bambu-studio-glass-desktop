// Comfort and focus: playful levels, your own words file, School mode, settings on a schedule
// and the five focus modes. Nothing here touches the page; the window (ui/comfort.js), the
// settings check (lib/prefs.js) and the tests all load this same file.
// The words file reader and the schedule rules follow the website's site/src/prefs-core.js,
// so a words file made for the website works here too.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgComfort = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Your own words file ----------
  // Schema 1: {"schemaVersion": 1, "entries": {"the app's word": "your word", ...}}
  // At most 256 KiB of UTF-8, nesting depth 8, words up to 160 characters, replacements up to 1000.
  const LIMIT = { bytes: 262144, depth: 8, key: 160, value: 1000, entries: 5000 };
  const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
  const points = (s) => [...s].length;
  const utf8 = (s) => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : Buffer.byteLength(s, 'utf8'));

  // A JSON reader that refuses what JSON.parse lets through quietly: a key listed twice, and
  // nesting past the limit. Every refusal says why in words a person can read.
  function strictParse(text) {
    let i = 0;
    const line = () => text.slice(0, i).split('\n').length;
    const fail = (m) => { throw new Error(m); };
    const bad = () => fail(`line ${line()} is not valid JSON`);
    const ws = () => { while (i < text.length && ' \t\n\r'.includes(text[i])) i++; };
    const str = () => {
      let out = '';
      i++;
      while (i < text.length) {
        const c = text[i++];
        if (c === '"') return out;
        if (c === '\\') {
          const e = text[i++];
          if (e === 'u') { const h = text.slice(i, i + 4); if (!/^[0-9a-fA-F]{4}$/.test(h)) bad(); out += String.fromCharCode(parseInt(h, 16)); i += 4; }
          else if ('"\\/bfnrt'.includes(e)) out += { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[e];
          else bad();
        } else if (c < ' ') bad();
        else out += c;
      }
      return bad();
    };
    const val = (depth) => {
      if (depth > LIMIT.depth) fail(`it nests deeper than ${LIMIT.depth} levels`);
      ws();
      const c = text[i];
      if (c === '{') {
        i++; const o = Object.create(null); const seen = new Set(); ws();
        if (text[i] === '}') { i++; return o; }
        for (;;) {
          ws(); if (text[i] !== '"') bad();
          const k = str();
          if (seen.has(k)) fail(`line ${line()} repeats a word`);
          seen.add(k); ws();
          if (text[i++] !== ':') bad();
          o[k] = val(depth + 1); ws();
          if (text[i] === ',') { i++; continue; }
          if (text[i] === '}') { i++; return o; }
          bad();
        }
      }
      if (c === '[') {
        i++; const a = []; ws();
        if (text[i] === ']') { i++; return a; }
        for (;;) { a.push(val(depth + 1)); ws(); if (text[i] === ',') { i++; continue; } if (text[i] === ']') { i++; return a; } bad(); }
      }
      if (c === '"') return str();
      const m = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i));
      if (!m) bad();
      i += m[0].length;
      return JSON.parse(m[0]);
    };
    const v = val(1); ws();
    if (i !== text.length) bad();
    return v;
  }

  // Returns the entries, or throws with a reason. Nothing is applied before the whole file passes.
  function checkWords(text) {
    if (typeof text !== 'string') throw new Error('it is not text');
    if (utf8(text) > LIMIT.bytes) throw new Error('it is larger than 256 KiB');
    const v = strictParse(text.replace(/^﻿/, ''));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('it is not a JSON object');
    if (Object.keys(v).some((k) => k !== 'schemaVersion' && k !== 'entries')) throw new Error('it has fields other than schemaVersion and entries');
    if (v.schemaVersion !== 1) throw new Error('its schemaVersion is not 1');
    const e = v.entries;
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error('entries is not an object');
    const out = {};
    for (const k of Object.keys(e)) {
      if (!k.trim() || UNSAFE.has(k)) throw new Error('a word in it cannot be used');
      if (points(k) > LIMIT.key) throw new Error(`one word is ${points(k)} characters long; the limit is ${LIMIT.key}`);
      if (typeof e[k] !== 'string') throw new Error(`the replacement for "${k.slice(0, 40)}" is not text`);
      if (points(e[k]) > LIMIT.value) throw new Error(`a replacement is longer than ${LIMIT.value} characters`);
      out[k] = e[k];
    }
    const n = Object.keys(out).length;
    if (!n) throw new Error('it lists no words');
    if (n > LIMIT.entries) throw new Error(`it lists ${n} words; the limit is ${LIMIT.entries}`);
    return out;
  }

  // The same rules, for entries already saved in the settings file.
  function entriesOk(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
    const keys = Object.keys(e);
    return keys.length > 0 && keys.length <= LIMIT.entries && keys.every((k) => k.trim() && !UNSAFE.has(k) && points(k) <= LIMIT.key && typeof e[k] === 'string' && points(e[k]) <= LIMIT.value);
  }

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function makeWords(entries) {
    if (!entriesOk(entries)) return null;
    const lower = new Map();
    for (const [k, v] of Object.entries(entries)) if (!lower.has(k.toLowerCase())) lower.set(k.toLowerCase(), v);
    const keys = Object.keys(entries).sort((a, b) => b.length - a.length).map(esc);
    return { exact: entries, lower, count: keys.length, re: new RegExp(`(?<![\\p{L}\\p{N}_])(?:${keys.join('|')})(?![\\p{L}\\p{N}_])`, 'giu') };
  }
  // "Ink" found as "INK" gives "YOUR WORD"; "Ink" gives "Your word"; "ink" gives "your word".
  function fitCase(found, to) {
    if (found.length > 1 && found === found.toUpperCase() && found !== found.toLowerCase()) return to.toUpperCase();
    if (found[0] && found[0] !== found[0].toLowerCase()) return to.charAt(0).toUpperCase() + to.slice(1);
    return to;
  }
  function useWords(words, s) {
    if (!words || typeof s !== 'string') return s;
    words.re.lastIndex = 0;
    return s.replace(words.re, (m) => (Object.prototype.hasOwnProperty.call(words.exact, m) ? words.exact[m] : fitCase(m, words.lower.get(m.toLowerCase()) ?? m)));
  }

  // ---------- Playful levels ----------
  // Each notice, from 1 (fully serious, the text in the code) to 5 (most playful). The facts are
  // the same at every level; only the voice changes. A notice not listed here never changes.
  const VOICE = {
    'Settings restored from the backup.': {
      en: ['Settings restored from the backup.', 'Your settings are back from the backup.', 'Your settings are back from the backup!', 'Your settings are back from the backup, just as they were!', 'Your settings are back from the backup, like nothing ever happened!'],
      yue: ['設定已由備份還原。', '設定由備份攞返嚟喇。', '設定由備份攞返嚟喇！', '設定攞返嚟喇，同之前一模一樣！', '設定攞返嚟喇，當冇發生過咁！'] },
    'Every setting is back to its default.': {
      en: ['Every setting is back to its default.', 'Every setting is back to its default.', 'Every setting is back to its default!', 'A fresh start: every setting is back to its default!', 'A brand new start! Every setting is back to its default!'],
      yue: ['所有設定已還原為預設值。', '所有設定返晒預設。', '所有設定返晒預設喇！', '重新嚟過，所有設定返晒預設！', '全新開始！所有設定返晒預設！'] },
    'The recent files list was cleared.': {
      en: ['The recent files list was cleared.', 'The recent files list is cleared.', 'The recent files list is cleared!', 'The recent files list is cleared, nice and clean!', 'The recent files list is cleared, squeaky clean!'],
      yue: ['最近檔案清單已清除。', '最近檔案清單清咗。', '最近檔案清單清咗喇！', '最近檔案清單清咗，乾乾淨淨！', '最近檔案清單清咗，乾淨到發光！'] },
    'Camera picture saved.': {
      en: ['Camera picture saved.', 'Camera picture saved.', 'Camera picture saved!', 'Camera picture saved, nice shot!', 'Camera picture saved, what a shot!'],
      yue: ['相機相片已儲存。', '相機相片存咗。', '相機相片存咗喇！', '相機相片存咗，影得好！', '相機相片存咗，嘩，影得好靚！'] },
    'Melody picks kept for your next project.': {
      en: ['Melody picks kept for your next project.', 'Melody picks kept for your next project.', 'Melody picks kept for your next project!', 'Melody picks kept for your next project, ready to sing!', 'Melody picks kept for your next project, the printer sings again next time!'],
      yue: ['已為下個項目保留旋律選擇。', '旋律選擇留咗畀下個項目。', '旋律選擇留咗畀下個項目喇！', '旋律選擇留咗畀下個項目，準備好唱歌！', '旋律選擇留咗畀下個項目，下次部打印機又唱歌！'] },
    'Setup is finished. Every answer can be changed in Preferences.': {
      en: ['Setup is finished. Every answer can be changed in Preferences.', 'Setup is done. Every answer can be changed in Preferences.', 'Setup is done! Every answer can be changed in Preferences.', 'Setup is done, all set! Every answer can be changed in Preferences.', 'Setup is done, time to print! Every answer can be changed in Preferences.'],
      yue: ['設定完成。所有答案都可以喺偏好設定度改。', '設定搞掂。所有答案都可以喺偏好設定度改。', '設定搞掂喇！所有答案都可以喺偏好設定度改。', '設定搞掂，準備好晒！所有答案都可以喺偏好設定度改。', '設定搞掂，開工打印喇！所有答案都可以喺偏好設定度改。'] },
    'Preview sent to the printer.': {
      en: ['Preview sent to the printer.', 'Preview sent to the printer.', 'Preview sent to the printer!', 'Preview sent to the printer, off it goes!', 'Preview sent to the printer, whoosh!'],
      yue: ['預覽已傳送到打印機。', '預覽傳咗去打印機。', '預覽傳咗去打印機喇！', '預覽傳咗去打印機，出發！', '預覽傳咗去打印機，咻！'] },
    'Stream address copied.': {
      en: ['Stream address copied.', 'Stream address copied.', 'Stream address copied!', 'Stream address copied, ready to paste!', 'Stream address copied, paste away!'],
      yue: ['串流地址已複製。', '串流地址複製咗。', '串流地址複製咗喇！', '串流地址複製咗，可以貼喇！', '串流地址複製咗，隨便貼！'] },
    'Melody G-code copied.': {
      en: ['Melody G-code copied.', 'Melody G-code copied.', 'Melody G-code copied!', 'Melody G-code copied, ready to paste!', 'Melody G-code copied, the tune is on your clipboard!'],
      yue: ['旋律 G-code 已複製。', '旋律 G-code 複製咗。', '旋律 G-code 複製咗喇！', '旋律 G-code 複製咗，可以貼喇！', '旋律 G-code 複製咗，首歌喺剪貼簿度喇！'] },
    'Copied the problem report.': {
      en: ['Copied the problem report.', 'Problem report copied.', 'Problem report copied!', 'Problem report copied, ready to send!', 'Problem report copied, ready to hand over!'],
      yue: ['已複製問題報告。', '問題報告複製咗。', '問題報告複製咗喇！', '問題報告複製咗，可以傳出去！', '問題報告複製咗，交畀人睇啦！'] },
    'All saved printers were removed.': {
      en: ['All saved printers were removed.', 'All saved printers are removed.', 'All saved printers are removed!', 'All saved printers are removed, a clean slate!', 'All saved printers are removed, a totally clean slate!'],
      yue: ['已移除所有儲存咗嘅打印機。', '所有儲存咗嘅打印機移除咗。', '所有儲存咗嘅打印機移除咗喇！', '所有儲存咗嘅打印機移除咗，由零開始！', '所有儲存咗嘅打印機移除咗，完全由零開始！'] },
    'Your words file is in use.': {
      en: ['Your words file is in use.', 'Your words file is in use.', 'Your words file is in use!', 'Your words are in, looking good!', 'Your words are in, the app speaks your way now!'],
      yue: ['你嘅字詞檔已啟用。', '你嘅字詞檔用緊。', '你嘅字詞檔用緊喇！', '你啲字詞入咗，幾好睇！', '你啲字詞入咗，個程式而家講你嘅話！'] },
    'Schedule rule added.': {
      en: ['Schedule rule added.', 'Schedule rule added.', 'Schedule rule added!', 'Schedule rule added, all set!', 'Schedule rule added, the clock is the boss now!'],
      yue: ['已加入時間表規則。', '加咗時間表規則。', '加咗時間表規則喇！', '加咗時間表規則，搞掂！', '加咗時間表規則，而家個鐘話事！'] },
  };
  const LEVELS = 5;
  const lvl = (n) => Math.min(LEVELS, Math.max(1, Math.round(Number(n) || 1)));
  // The English (lang 'en') or Cantonese ('yue') for one notice at a level, or null when the notice
  // has no playful wording. Spaces around the text stay where they were.
  function voiced(text, level, lang = 'en') {
    if (typeof text !== 'string') return null;
    const core = text.trim();
    const v = VOICE[core];
    if (!v || !v[lang]) return null;
    const out = v[lang][lvl(level) - 1];
    return /^\s*/.exec(text)[0] + out + /\s*$/.exec(text)[0];
  }

  // ---------- Emoji beside titles and notices ----------
  // One face beside a dialog title or a notice, never in a button, a label or a screen-reader name.
  function faceFor(kind, level) {
    const l = lvl(level);
    if (kind === 'danger' || kind === 'alarm') return l >= 4 ? '😱' : '😟';
    if (kind === 'warn') return l >= 4 ? '🤔' : '😕';
    if (kind === 'confirm') return l >= 4 ? '😬' : '🙂';
    return l >= 4 ? '😄' : '🙂';
  }

  // ---------- Settings on a schedule ----------
  // What a rule may change. The values match the rows in lib/prefs.js; a test checks they still do.
  const SCHEDULE = {
    theme: { label: 'Theme', values: [['light', 'Light'], ['dark', 'Dark']] },
    accent: { label: 'Accent colour', values: [['green', 'Charge'], ['mint', 'Soft green'], ['violet', 'Violet'], ['teal', 'Teal'], ['red', 'Red']] },
    glass: { label: 'Glass strength', values: [['full', 'Full'], ['soft', 'Soft'], ['off', 'Solid, no blur']] },
    motion: { label: 'Motion', values: [['full', 'Full'], ['reduced', 'Reduced']] },
    language: { label: 'Language', values: [['en', 'English'], ['yue', 'Cantonese'], ['both', 'Bilingual']] },
  };
  const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const YMD = /^\d{4}-\d{2}-\d{2}$/;
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MAX_RULES = 50;

  function validRule(r) {
    return Boolean(r && typeof r === 'object' && !Array.isArray(r) && typeof r.id === 'string' && /^[a-z0-9-]{1,40}$/.test(r.id) &&
      Object.prototype.hasOwnProperty.call(SCHEDULE, r.setting) && SCHEDULE[r.setting].values.some(([v]) => v === r.value) &&
      HM.test(r.from) && HM.test(r.to) &&
      (r.days === 'every' || (Array.isArray(r.days) && r.days.length > 0 && r.days.length <= 7 && r.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6))) &&
      (r.start === undefined || r.start === '' || YMD.test(r.start)) && (r.end === undefined || r.end === '' || YMD.test(r.end)) &&
      typeof r.label === 'string' && r.label.length <= 60 && (r.enabled === undefined || typeof r.enabled === 'boolean'));
  }
  const rulesOk = (v) => Array.isArray(v) && v.length <= MAX_RULES && v.every(validRule);

  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const onDay = (r, d) => (r.days === 'every' || r.days.includes(d.getDay())) && (!r.start || ymd(d) >= r.start) && (!r.end || ymd(d) <= r.end);
  // A rule is on from its start time up to (not including) its end time. When the end is earlier
  // than the start, the window runs past midnight and belongs to the day it started. The same start
  // and end means the whole day. Times follow this computer's clock, so daylight saving moves with it.
  function ruleOn(r, now = new Date()) {
    if (r.enabled === false) return false;
    const t = hm(now);
    if (r.from === r.to) return onDay(r, now);
    if (r.from < r.to) return onDay(r, now) && t >= r.from && t < r.to;
    const y = new Date(now); y.setDate(y.getDate() - 1);
    return (onDay(r, now) && t >= r.from) || (onDay(r, y) && t < r.to);
  }
  function valueLabel(setting, value) {
    const s = SCHEDULE[setting];
    const v = s && s.values.find(([x]) => x === value);
    return v ? v[1] : String(value);
  }
  function daysText(days) {
    if (days === 'every') return 'Every day';
    const set = [...days].sort((a, b) => a - b);
    if (set.join() === '1,2,3,4,5') return 'Weekdays';
    if (set.join() === '0,6') return 'Weekends';
    return set.map((d) => DAYS[d]).join(', ');
  }
  function describeRule(r) {
    const when = r.from === r.to ? 'all day' : `${r.from} to ${r.to}`;
    return `${SCHEDULE[r.setting].label}: ${valueLabel(r.setting, r.value)}, ${daysText(r.days)}, ${when}`;
  }
  let idSeq = 0;
  const newRuleId = (now = Date.now()) => `r-${now.toString(36)}-${(idSeq++).toString(36)}`;

  // ---------- School mode ----------
  // The rows School mode leaves out while it is on: omitted, never only greyed out.
  const SCHOOL_HIDES = ['displayName', 'language', 'languageLayout', 'wordingCheck', 'playfulEn', 'playfulYue', 'wordsInfo', 'wordsFile', 'wordsList', 'wordsClear', 'dimSum', 'dimSumNow', 'dimSumPage'];
  const SHIPPED_SCHOOL = 'School mode';
  const schoolName = (prefs) => (prefs && typeof prefs.schoolName === 'string' && prefs.schoolName.trim()) || SHIPPED_SCHOOL;
  function schoolOk(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || typeof v.on !== 'boolean') return false;
    if (Object.keys(v).some((k) => k !== 'on' && k !== 'lock')) return false;
    if (v.lock === null || v.lock === undefined) return true;
    const l = v.lock;
    return typeof l === 'object' && !Array.isArray(l) && (l.kind === 'pin' || l.kind === 'password') &&
      typeof l.salt === 'string' && /^[A-Za-z0-9+/=]{8,64}$/.test(l.salt) && typeof l.hash === 'string' && /^[A-Za-z0-9+/=]{20,128}$/.test(l.hash) &&
      Object.keys(l).every((k) => ['kind', 'salt', 'hash'].includes(k));
  }
  // A PIN is 4 to 12 digits; a password is 6 to 64 characters. Returns '' when it is fine.
  function lockProblem(kind, secret) {
    if (typeof secret !== 'string') return 'Type a PIN or a password.';
    if (kind === 'pin') return /^\d{4,12}$/.test(secret) ? '' : 'A PIN is 4 to 12 digits.';
    if (secret.length < 6) return 'A password is at least 6 characters.';
    if (secret.length > 64) return 'A password is at most 64 characters.';
    return '';
  }

  // ---------- What is in force now ----------
  // The saved settings stay as they were; this works out what the window uses at this moment and
  // why: a schedule rule, Low stimulation, or School mode. Later rules win over earlier ones,
  // Low stimulation wins over rules, and School mode wins over both.
  const FOCUS = ['focusDim', 'focusLow', 'focusTime', 'focusOne', 'focusMomentum'];
  // opened: the entries of an open words lock, or null while it is locked.
  function effective(prefs, now = new Date(), opened = null) {
    const values = Object.assign({}, prefs);
    const because = {};
    const rules = rulesOk(prefs.rules) ? prefs.rules : [];
    const active = rules.filter((r) => ruleOn(r, now));
    for (const r of active) { values[r.setting] = r.value; because[r.setting] = `Schedule: ${r.label || describeRule(r)}`; }
    if (prefs.focusLow) {
      for (const [k, v] of [['motion', 'reduced'], ['sounds', false], ['messReminder', false]]) { values[k] = v; because[k] = 'Low stimulation'; }
    }
    if (prefs.wordsLock && typeof prefs.wordsLock === 'object') {
      values.wordsEntries = opened && entriesOk(opened) ? opened : null;
      if (!values.wordsEntries) because.wordsEntries = 'Words behind a lock';
    }
    const school = schoolOk(prefs.school) && prefs.school.on;
    if (school) {
      const name = schoolName(prefs);
      for (const [k, v] of [['language', 'en'], ['playfulEn', 1], ['playfulYue', 1], ['displayName', '']]) { values[k] = v; because[k] = name; }
      values.wordsEntries = null; because.wordsEntries = name;
    }
    return { values, because, active: active.map((r) => r.id), school, hiddenRows: school ? SCHOOL_HIDES.slice() : [] };
  }
  // The keys whose value in force differs between two results, to redraw only on a real change.
  const LOOK_KEYS = ['theme', 'accent', 'glass', 'motion', 'language', 'sounds', 'messReminder', 'playfulEn', 'playfulYue', 'displayName'];
  const lookKey = (e) => JSON.stringify([LOOK_KEYS.map((k) => e.values[k]), e.school, e.active]);

  // ---------- Momentum ----------
  // The next step named on the Momentum card, from where the work was left.
  function nextStep(state) {
    const s = state || {};
    if (!s.hasModel) return 'Open or drop a model to start a plate.';
    if (!s.sliced) return 'Slice the plate.';
    if (!s.printer) return 'Add a printer on Device, then send the sliced plate.';
    return 'Send the sliced plate to your printer.';
  }

  return { LIMIT, strictParse, checkWords, entriesOk, makeWords, fitCase, useWords, VOICE, LEVELS, voiced, faceFor,
    SCHEDULE, DAYS, MAX_RULES, validRule, rulesOk, ruleOn, describeRule, daysText, valueLabel, newRuleId,
    SCHOOL_HIDES, SHIPPED_SCHOOL, schoolName, schoolOk, lockProblem, FOCUS, effective, lookKey, nextStep };
});

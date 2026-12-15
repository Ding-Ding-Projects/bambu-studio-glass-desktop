// The parts of the website's language and schedule settings that need no page: the strict
// reader for a words file, and the schedule rules. prefs.js uses them in the browser, and the
// tests load this same file in Node, so what is tested is what visitors run.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  // What a schedule rule may change, and the time and date shapes it accepts.
  const SET_OPTS = {
    theme: { label: 'Theme', values: [['light', 'Light'], ['dark', 'Dark']] },
    accent: { label: 'Accent colour', values: [['charge', 'Charge'], ['green', 'Green'], ['violet', 'Violet'], ['teal', 'Teal'], ['red', 'Red'], ['rainbow', 'Rainbow']] },
    motion: { label: 'Motion', values: [['full', 'Full'], ['reduced', 'Reduced'], ['off', 'Off']] },
    glass: { label: 'Glass', values: [['regular', 'Regular'], ['soft', 'Soft'], ['strong', 'Strong']] },
    text: { label: 'Text size', values: [['regular', 'Regular'], ['large', 'Large'], ['larger', 'Larger']] },
    lang: { label: 'Language', values: [['en', 'English'], ['yue', 'Cantonese'], ['both', 'Both']] },
  };
  const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const YMD = /^\d{4}-\d{2}-\d{2}$/;

  const LIMIT = { bytes: 262144, depth: 8, key: 160, value: 1000 };
  const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
  function strictParse(text) {
    let i = 0;
    const fail = (m) => { throw new Error(m); };
    const ws = () => { while (i < text.length && ' \t\n\r'.includes(text[i])) i++; };
    const str = () => {
      let out = '';
      i++;
      while (i < text.length) {
        const c = text[i++];
        if (c === '"') return out;
        if (c === '\\') {
          const e = text[i++];
          if (e === 'u') { const h = text.slice(i, i + 4); if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('it is not valid JSON'); out += String.fromCharCode(parseInt(h, 16)); i += 4; }
          else if ('"\\/bfnrt'.includes(e)) out += { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[e];
          else fail('it is not valid JSON');
        } else if (c < ' ') fail('it is not valid JSON');
        else out += c;
      }
      return fail('it is not valid JSON');
    };
    const val = (depth) => {
      if (depth > LIMIT.depth) fail(`it nests deeper than ${LIMIT.depth} levels`);
      ws();
      const c = text[i];
      if (c === '{') {
        i++; const o = Object.create(null); const seen = new Set(); ws();
        if (text[i] === '}') { i++; return o; }
        for (;;) {
          ws(); if (text[i] !== '"') fail('it is not valid JSON');
          const k = str();
          if (seen.has(k)) fail('a word is listed twice');
          seen.add(k); ws();
          if (text[i++] !== ':') fail('it is not valid JSON');
          o[k] = val(depth + 1); ws();
          if (text[i] === ',') { i++; continue; }
          if (text[i] === '}') { i++; return o; }
          fail('it is not valid JSON');
        }
      }
      if (c === '[') {
        i++; const a = []; ws();
        if (text[i] === ']') { i++; return a; }
        for (;;) { a.push(val(depth + 1)); ws(); if (text[i] === ',') { i++; continue; } if (text[i] === ']') { i++; return a; } fail('it is not valid JSON'); }
      }
      if (c === '"') return str();
      const m = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i));
      if (!m) fail('it is not valid JSON');
      i += m[0].length;
      return JSON.parse(m[0]);
    };
    const v = val(1); ws();
    if (i !== text.length) fail('it is not valid JSON');
    return v;
  }
  const points = (s) => [...s].length;
  // Returns { entries } or throws with a reason a person can read. Nothing is applied before it passes.
  function checkWords(text) {
    if (typeof text !== 'string') throw new Error('it is not text');
    if (new TextEncoder().encode(text).length > LIMIT.bytes) throw new Error('it is larger than 256 KiB');
    const v = strictParse(text.replace(/^﻿/, ''));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('it is not a JSON object');
    const keys = Object.keys(v);
    if (keys.some((k) => k !== 'schemaVersion' && k !== 'entries')) throw new Error('it has fields other than schemaVersion and entries');
    if (v.schemaVersion !== 1) throw new Error('its schemaVersion is not 1');
    const e = v.entries;
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw new Error('entries is not an object');
    const out = {};
    for (const k of Object.keys(e)) {
      if (!k.trim() || UNSAFE.has(k)) throw new Error('a word in it cannot be used');
      if (points(k) > LIMIT.key) throw new Error(`a word in it is longer than ${LIMIT.key} characters`);
      if (typeof e[k] !== 'string') throw new Error('a replacement in it is not text');
      if (points(e[k]) > LIMIT.value) throw new Error(`a replacement in it is longer than ${LIMIT.value} characters`);
      out[k] = e[k];
    }
    if (!Object.keys(out).length) throw new Error('it lists no words');
    return out;
  }

  function validRule(r) {
    return Boolean(r && typeof r === 'object' && typeof r.id === 'string' && SET_OPTS[r.setting] && SET_OPTS[r.setting].values.some(([v]) => v === r.value) &&
      HM.test(r.from) && HM.test(r.to) && (r.days === 'every' || (Array.isArray(r.days) && r.days.length && r.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6))) &&
      (!r.start || YMD.test(r.start)) && (!r.end || YMD.test(r.end)) && typeof r.label === 'string' && r.label.length <= 60);
  }
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const onDay = (r, d) => (r.days === 'every' || r.days.includes(d.getDay())) && (!r.start || ymd(d) >= r.start) && (!r.end || ymd(d) <= r.end);
  // A rule is on from its start time up to (not including) its end time. When the end is earlier than
  // the start, the window runs past midnight and belongs to the day it started. The same start and end
  // means the whole day. Times follow this device's clock, so daylight saving moves with it.
  function ruleOn(r, now = new Date()) {
    if (r.enabled === false) return false;
    const t = hm(now);
    if (r.from === r.to) return onDay(r, now);
    if (r.from < r.to) return onDay(r, now) && t >= r.from && t < r.to;
    const y = new Date(now); y.setDate(y.getDate() - 1);
    return (onDay(r, now) && t >= r.from) || (onDay(r, y) && t < r.to);
  }

  // The week as seven lanes, Monday first. Each switched-on rule keeps its own band and colour number
  // (its place in the list), and a rule that runs past midnight finishes on the next day's lane.
  const WEEK = [1, 2, 3, 4, 5, 6, 0];
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  function weekBars(rules) {
    const shown = rules.map((r, i) => ({ r, i })).filter(({ r }) => r.enabled !== false);
    return WEEK.map((d) => {
      const bars = [];
      shown.forEach(({ r, i }, k) => {
        const on = (day) => r.days === 'every' || r.days.includes(day);
        const a = mins(r.from), b = mins(r.to);
        if (a === b) { if (on(d)) bars.push({ i, k, x: 0, y: 1440 }); }
        else if (a < b) { if (on(d)) bars.push({ i, k, x: a, y: b }); }
        else { if (on(d)) bars.push({ i, k, x: a, y: 1440 }); if (on((d + 6) % 7)) bars.push({ i, k, x: 0, y: b }); }
      });
      return { day: d, bars };
    });
  }
  // What the rules set right now, later rules winning, as "Setting: value" parts.
  function forceNow(rules, now = new Date(), opts = {}) {
    const o = {};
    for (const r of rules) if (ruleOn(r, now)) o[r.setting] = r.value;
    if (opts.school) delete o.lang;
    const parts = Object.keys(SET_OPTS).filter((k) => k in o).map((k) => `${SET_OPTS[k].label}: ${SET_OPTS[k].values.find(([v]) => v === o[k])[1]}`);
    return parts.length ? `In force now: ${parts.join(', ')}. Your saved settings stay as they are.` : 'No rule is in force now. Your saved settings are in use.';
  }

  (typeof window !== 'undefined' ? window : globalThis).BSG_CORE = Object.freeze({ SET_OPTS, HM, YMD, LIMIT, strictParse, checkWords, validRule, ruleOn, weekBars, forceNow });
})();

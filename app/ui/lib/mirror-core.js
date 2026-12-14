// The app's copy of the website's site/src/mirror-core.js, kept the same apart from this header.
// The instruction mirror: the checks behind the page "Instruction mirror" (mirror.html).
// Shared instructions can hold private details: a machine name, an account, a host, a folder, an
// address, a credential and a private word list. The public copy keeps every rule and generalizes
// each detail to a placeholder instead of deleting the line; a private word list is left out
// entirely. sanitize() makes that copy, scan() is the leak scan that runs before a push, and
// ruleSection() and sha256() check the wording rules lock in the browser. Nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const g = typeof window !== 'undefined' ? window : globalThis;

  // Detail kinds, in the order the page lists them. Each has the placeholder the mirror uses and the
  // patterns that find one. A line label ("Printer host: ...") also names the kind of its value.
  const KINDS = [
    { id: 'machines', label: 'Machines', place: 'build machine', labels: /\b(?:build )?(?:machine|computer|workstation|pc)\s*:/i,
      re: [/\b[a-z][a-z0-9]*(?:-[a-z0-9]+)*-(?:pc|laptop|desktop|mac|ws|vm)-?\d+\b/gi] },
    { id: 'accounts', label: 'Accounts', place: 'team account', labels: /\b(?:account|team|organi[sz]ation|org|user ?name)\s*:/i, re: [] },
    { id: 'hosts', label: 'Hosts', place: 'printer host', labels: /\bhost(?: ?name)?\s*:/i,
      re: [/\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.(?:local|lan|internal|home|corp|intranet)\b/gi,
        /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/g] },
    { id: 'paths', label: 'Paths', place: 'project folder', labels: /\b(?:folder|path|directory)\s*:/i,
      re: [/\b[A-Za-z]:\\(?:[^\s\\<>"'`|*?]+\\?)+/g, /(?:^|[\s(`'"])\/(?:home|Users)\/(?!user\b|<)[^\s/`'")]+(?:\/[^\s`'")]*)?/g] },
    { id: 'addresses', label: 'Addresses', place: 'maintainer address', labels: /\b(?:signed in as|e-?mail|address)\s*:/i,
      re: [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi] },
    { id: 'credentials', label: 'Credentials', place: 'credential in the secret store', labels: /\b(?:token|password|secret|api key|key)\s*:/i,
      re: [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{6,}\b/g, /\bgithub_pat_[A-Za-z0-9_]{6,}\b/g, /\bsk-[A-Za-z0-9_-]{8,}\b/g,
        /\btok_[A-Za-z0-9_]{4,}\b/g, /\bxox[baprs]-[A-Za-z0-9-]{6,}\b/g, /\bAKIA[0-9A-Z]{12,}\b/g] },
    { id: 'words', label: 'Private words', place: '', labels: null, re: [] },
  ];
  // Addresses that are meant to be public: the no-reply senders of commits.
  const PUBLIC_ADDRESS = /(?:^|[.@])noreply@|@users\.noreply\.github\.com$|^noreply@/i;
  const isPlaceholder = (v) => /^<[^<>]+>$/.test(v.trim()) || /^%[A-Z_]+%/.test(v.trim()) || /^\$\{?[A-Z_]+\}?/.test(v.trim());
  const PRIVATE_HEAD = /^#{1,6}\s+private word list\s*$/i;

  const words = (list) => [...new Set((Array.isArray(list) ? list : String(list || '').split(/[,\n]/)).map((w) => String(w).trim().toLowerCase()).filter((w) => w.length > 1))];
  const wordRe = (list) => {
    const w = words(list);
    if (!w.length) return null;
    const e = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${w.sort((a, b) => b.length - a.length).map(e).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  };

  // Every detail in one line: [{ kind, at, text }], left to right, without overlaps.
  function details(line, priv) {
    const found = [];
    const label = line.match(/^(\s*[-*]?\s*[A-Za-z][A-Za-z ]{1,30}:\s*)(\S+)\s*$/);
    if (label) {
      const k = KINDS.find((x) => x.labels && x.labels.test(label[1]));
      const v = label[2];
      if (k && !isPlaceholder(v) && !(k.id === 'addresses' && PUBLIC_ADDRESS.test(v))) found.push({ kind: k.id, at: label[1].length, text: v });
    }
    for (const k of KINDS) for (const re of k.re) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line))) {
        let t = m[0]; let at = m.index;
        const lead = t.match(/^[\s(`'"]/);
        if (lead) { t = t.slice(1); at += 1; }
        if (k.id === 'addresses' && PUBLIC_ADDRESS.test(t)) continue;
        found.push({ kind: k.id, at, text: t });
      }
    }
    const pr = wordRe(priv);
    if (pr) { let m; while ((m = pr.exec(line))) found.push({ kind: 'words', at: m.index, text: m[0] }); }
    found.sort((a, b) => a.at - b.at || b.text.length - a.text.length);
    const out = [];
    for (const f of found) { const last = out[out.length - 1]; if (!last || f.at >= last.at + last.text.length) out.push(f); }
    return out;
  }

  const lines = (text) => String(text || '').replace(/\r\n?/g, '\n').split('\n');

  // The public copy of private instructions. Answers { lines: [{ text, parts: [{ text, gen?, kind? }] }],
  // counts: { kind: n }, omitted: n }. A private word list section is left out entirely.
  function sanitize(text, priv) {
    const all = lines(text);
    const counts = Object.fromEntries(KINDS.map((k) => [k.id, 0]));
    const out = [];
    let skip = false; let omitted = 0;
    for (let i = 0; i < all.length; i++) {
      const l = all[i];
      if (/^#{1,6}\s/.test(l)) skip = PRIVATE_HEAD.test(l);
      if (skip) { if (l.trim()) omitted++; continue; }
      if (i === 0 && /^#\s/.test(l)) {
        out.push({ text: `${l.replace(/\s+$/, '')}, sanitized mirror`, parts: [{ text: `${l.replace(/\s+$/, '')}, sanitized mirror` }] });
        continue;
      }
      const d = details(l, priv);
      const parts = [];
      let pos = 0;
      for (const f of d) {
        if (f.at > pos) parts.push({ text: l.slice(pos, f.at) });
        counts[f.kind]++;
        if (f.kind === 'words') parts.push({ text: '<private word>', gen: true, kind: f.kind });
        else parts.push({ text: `<${KINDS.find((k) => k.id === f.kind).place}>`, gen: true, kind: f.kind });
        pos = f.at + f.text.length;
      }
      if (pos < l.length) parts.push({ text: l.slice(pos) });
      out.push({ text: parts.map((p) => p.text).join(''), parts });
    }
    while (out.length && !out[out.length - 1].text.trim()) out.pop();
    counts.words += omitted;
    return { lines: out, counts, omitted };
  }

  // Lines of a published file that generalize instead of quoting. Each rule says why.
  const GENERAL = [
    { id: 'source', label: 'Names the source without quoting it', re: /\b(?:canonical|not restated|deliberately)\b/i },
    { id: 'placeholder', label: 'A placeholder instead of a value', re: /<[a-z][a-z ]{2,40}>|%[A-Z_]{3,}%/ },
    { id: 'store', label: 'Points to the secret store', re: /\bsecret store\b|\brepository secrets?\b/i },
  ];
  const generalized = (line) => GENERAL.filter((r) => r.re.test(line)).map((r) => r.id);

  // The leak scan: [{ name, text }] surfaces in, findings out, at most 200.
  function scan(surfaces, priv) {
    const findings = [];
    for (const s of surfaces) {
      lines(s.text).forEach((l, i) => {
        for (const f of details(l, priv)) if (findings.length < 200) findings.push({ name: s.name, line: i + 1, kind: f.kind, text: f.text });
      });
    }
    const by = Object.fromEntries(KINDS.map((k) => [k.id, findings.filter((f) => f.kind === k.id).length]));
    return { state: findings.length ? 'blocked' : 'clear', findings, by };
  }

  // The wording rules section, as scripts/wording-lock.mjs cuts it, and its SHA-256 in the browser.
  function ruleSection(md, title) {
    const ls = lines(md);
    const start = ls.findIndex((l) => l.trim() === `## ${title}`);
    if (start < 0) return null;
    let end = ls.length;
    for (let i = start + 1; i < ls.length; i++) if (/^#{1,2} /.test(ls[i])) { end = i; break; }
    return ls.slice(start, end).map((l) => l.replace(/\s+$/, '')).join('\n').trim() + '\n';
  }
  async function sha256(text) {
    const c = g.crypto && g.crypto.subtle;
    if (!c) throw new Error('this browser cannot work out a SHA-256 here');
    const d = await c.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // One list of lines as HTML, shared by the build and the page. rows: [{ parts: [{ text, gen, kind,
  // det }], rules: [rule id] }]. A generalized placeholder is a <mark class="mrgen">, a private detail
  // in the source a <mark class="mrdet">, and a line that generalizes on its own carries its rule.
  const escH = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function linesHtml(rows) {
    return rows.map((r, i) => {
      const text = r.parts.map((p) => p.text).join('');
      const body = r.parts.map((p) => (p.gen ? `<mark class="mrgen k-${p.kind}">${escH(p.text)}</mark>` : p.det ? `<mark class="mrdet k-${p.kind}" title="${escH(KINDS.find((k) => k.id === p.kind).label)}">${escH(p.text)}</mark>` : escH(p.text))).join('');
      const rules = (r.rules || []).map((id) => GENERAL.find((x) => x.id === id).label);
      const kinds = r.parts.filter((p) => p.gen || p.det).map((p) => KINDS.find((k) => k.id === p.kind).label);
      return `<li data-item data-n="${i + 1}" data-text="${escH(`${text} ${rules.join(' ')} ${kinds.join(' ')}`)}"${r.parts.some((p) => p.gen) || rules.length ? ' data-gen' : ''}${r.bad ? ' data-bad' : ''}${/^#/.test(text) ? ' data-h' : ''}><span class="ln" aria-hidden="true">${i + 1}</span><span class="lt">${body || '&nbsp;'}</span>${rules.length ? `<span class="mrrule">${escH(rules[0])}</span>` : ''}</li>`;
    }).join('');
  }
  // Rows for each kind of list.
  const sourceRows = (text, priv) => lines(text).map((l) => {
    const parts = []; let pos = 0;
    for (const f of details(l, priv)) { if (f.at > pos) parts.push({ text: l.slice(pos, f.at) }); parts.push({ text: f.text, det: true, kind: f.kind }); pos = f.at + f.text.length; }
    if (pos < l.length || !parts.length) parts.push({ text: l.slice(pos) });
    return { parts };
  });
  const fileRows = (text) => lines(text).map((l) => ({ parts: [{ text: l }], rules: generalized(l) }));

  // The invented private source the page starts from. Every value is made up.
  const SAMPLE = [
    '# Shared instructions',
    'Build machine: workshop-pc-07',
    'Signed in as: maker.sample@example.com',
    'Project folder: D:\\work\\bsg',
    'Printer host: x1c-workshop.local',
    'Release token: tok_SAMPLE_NOT_REAL',
    'Team account: studio-team-sample',
    'Plain English in every file, no em dashes.',
    'Every dropdown is the house dropdown.',
    '## Private word list',
    '- lantern: the build console',
    '- pebble: a small fix',
    '- teapot: the release checklist',
  ].join('\n');
  const SAMPLE_WORDS = ['lantern', 'pebble', 'teapot'];
  const MISSED = 'x1c-workshop.local';

  g.BSG_MIRROR = Object.freeze({ KINDS, GENERAL, details, linesHtml, sourceRows, fileRows, lines, sanitize, generalized, scan, ruleSection, sha256, words, SAMPLE, SAMPLE_WORDS, MISSED });
})();

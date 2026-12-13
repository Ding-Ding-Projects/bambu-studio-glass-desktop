/* The release machinery, read from the repository's own workflow files when the site is built:
   which workflows and jobs an event starts, the machine each job asks for, its time limit,
   whether runs queue, and what each job installs. Includes the small YAML reader the build
   uses, so the site needs no package. SPDX-License-Identifier: AGPL-3.0-only */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_WORKFLOWS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ------------------------------------------------------------ YAML (the part workflows use)
  function stripComment(s) {
    let q = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === q) { if (q === "'" && s[i + 1] === "'") { i++; continue; } q = ''; } else if (q === '"' && c === '\\') i++; continue; }
      if ((c === "'" || c === '"') && (i === 0 || /[\s:[{,-]/.test(s[i - 1]))) { q = c; continue; }
      if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).replace(/\s+$/, '');
    }
    return s.replace(/\s+$/, '');
  }
  function plainScalar(s) {
    if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
    if (/^(true|True|TRUE)$/.test(s)) return true;
    if (/^(false|False|FALSE)$/.test(s)) return false;
    if (/^[-+]?(0|[1-9][0-9]*)$/.test(s)) return Number(s);
    if (/^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/.test(s)) return Number(s);
    return s;
  }
  function quoted(s, i) {
    const q = s[i];
    let out = '';
    for (let j = i + 1; j < s.length; j++) {
      const c = s[j];
      if (q === "'") {
        if (c === "'") { if (s[j + 1] === "'") { out += "'"; j++; continue; } return [out, j + 1]; }
        out += c;
      } else {
        if (c === '"') return [out, j + 1];
        if (c === '\\') { const n = s[++j]; out += n === 'n' ? '\n' : n === 't' ? '\t' : n === '0' ? '\0' : n; continue; }
        out += c;
      }
    }
    throw new Error('A quoted text is not closed: ' + s);
  }
  // Flow collections: [a, b] and { k: v, k2: [x] }.
  function flow(s) {
    let i = 0;
    const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
    function value(stop) {
      ws();
      if (s[i] === '[') {
        i++; const arr = [];
        for (;;) { ws(); if (s[i] === ']') { i++; return arr; } arr.push(value(',]')); ws(); if (s[i] === ',') i++; else if (s[i] !== ']') throw new Error('Bad list: ' + s); }
      }
      if (s[i] === '{') {
        i++; const obj = {};
        for (;;) {
          ws(); if (s[i] === '}') { i++; return obj; }
          const k = value(':,}'); ws();
          let v = null;
          if (s[i] === ':') { i++; v = value(',}'); }
          obj[String(k)] = v; ws();
          if (s[i] === ',') i++; else if (s[i] !== '}') throw new Error('Bad map: ' + s);
        }
      }
      if (s[i] === "'" || s[i] === '"') { const [v, j] = quoted(s, i); i = j; return v; }
      const st = i;
      while (i < s.length && !stop.includes(s[i]) && !(s[i] === ':' && /\s/.test(s[i + 1] || ' ') && stop.includes(':'))) i++;
      return plainScalar(s.slice(st, i).trim());
    }
    const v = value('');
    ws();
    if (i !== s.length) throw new Error('Text after a list or map: ' + s);
    return v;
  }
  function scalar(s) {
    s = s.trim();
    if (s[0] === '[' || s[0] === '{') return flow(s);
    if (s[0] === "'" || s[0] === '"') { const [v, j] = quoted(s, 0); if (s.slice(j).trim()) throw new Error('Text after a quoted text: ' + s); return v; }
    return plainScalar(s);
  }
  // Where "key: value" splits, outside quotes and brackets; -1 when the line is not a pair.
  function colon(s) {
    let q = '', depth = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === q) q = ''; else if (q === '"' && c === '\\') i++; continue; }
      if (c === "'" || c === '"') { if (i === 0) q = c; continue; }
      if (c === '[' || c === '{') { if (i === 0) depth++; else if (depth) depth++; continue; }
      if ((c === ']' || c === '}') && depth) { depth--; continue; }
      if (!depth && c === ':' && (i === s.length - 1 || /\s/.test(s[i + 1]))) return i;
    }
    return -1;
  }
  function parseYaml(text) {
    const raw = String(text).replace(/\r\n?/g, '\n').replace(/^﻿/, '').split('\n');
    const L = raw.map((r) => { const t = r.replace(/\t/g, '  '); const ind = t.length - t.trimStart().length; return { ind, text: t.trim() ? stripComment(t.slice(ind)) : '' }; });
    const skip = (i) => { while (i < L.length && (L[i].text === '' || L[i].text === '---')) i++; return i; };
    function block(i, ind, kind) {
      const lines = [];
      let j = i, min = Infinity;
      for (; j < raw.length; j++) {
        const t = raw[j].replace(/\t/g, '  ');
        if (t.trim() === '') { lines.push(''); continue; }
        const d = t.length - t.trimStart().length;
        if (d <= ind) break;
        if (min === Infinity) min = d;
        if (d < min) break;
        lines.push(t.slice(min));
      }
      while (lines.length && lines[lines.length - 1] === '') lines.pop();
      const chomp = kind.includes('-') ? '' : kind.includes('+') ? '\n' : '\n';
      let body;
      if (kind[0] === '>') body = lines.reduce((acc, l, n) => (n === 0 ? l : acc + (l === '' || lines[n - 1] === '' ? '\n' : ' ') + l), '').replace(/ \n/g, '\n');
      else body = lines.join('\n');
      return [lines.length ? body + chomp : '', j];
    }
    function node(i, ind) {
      i = skip(i);
      if (i >= L.length || L[i].ind < ind) return [null, i];
      const t = L[i].text;
      if (t === '-' || t.startsWith('- ')) return seq(i, L[i].ind);
      return map(i, L[i].ind);
    }
    function value(rest, i, ind) {
      if (/^[|>][-+]?$/.test(rest)) return block(i + 1, ind, rest);
      if (rest === '') {
        const n = skip(i + 1);
        if (n < L.length && (L[n].ind > ind || (L[n].ind === ind && (L[n].text === '-' || L[n].text.startsWith('- '))))) return node(n, L[n].ind);
        return [null, i + 1];
      }
      return [scalar(rest), i + 1];
    }
    function map(i, ind) {
      const obj = {};
      while ((i = skip(i)) < L.length && L[i].ind === ind) {
        const t = L[i].text;
        if (t.startsWith('- ') || t === '-') break;
        const c = colon(t);
        if (c < 0) throw new Error(`Line ${i + 1} is not a key and value: ${t}`);
        const k = scalar(t.slice(0, c));
        const [v, n] = value(t.slice(c + 1).trim(), i, ind);
        obj[String(k)] = v;
        i = n;
      }
      return [obj, i];
    }
    function seq(i, ind) {
      const arr = [];
      while ((i = skip(i)) < L.length && L[i].ind === ind && (L[i].text === '-' || L[i].text.startsWith('- '))) {
        const rest = L[i].text === '-' ? '' : L[i].text.slice(2).trimStart();
        if (rest === '') { const [v, n] = node(i + 1, ind + 1); arr.push(v); i = n; continue; }
        const off = L[i].text.length - rest.length;
        if (rest[0] !== '[' && rest[0] !== '{' && colon(rest) >= 0) {
          L[i] = { ind: ind + off, text: rest };
          const [v, n] = map(i, ind + off);
          arr.push(v); i = n; continue;
        }
        if (/^[|>][-+]?$/.test(rest)) { const [v, n] = block(i + 1, ind, rest); arr.push(v); i = n; continue; }
        arr.push(scalar(rest)); i++;
      }
      return [arr, i];
    }
    const [v] = node(0, 0);
    return v;
  }

  // ------------------------------------------------------------ Workflows
  const list = (v) => (v == null ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);
  /** What a machine label means, in words. */
  function machine(label) {
    const l = String(label);
    const arm = /-arm(64)?$/.test(l);
    let os = l;
    if (/^windows-latest$/.test(l)) os = 'Windows Server, newest image';
    else if (/^windows-(\d+)/.test(l)) os = `Windows Server ${l.match(/^windows-(\d+)/)[1]}`;
    else if (/^ubuntu-latest$/.test(l)) os = 'Ubuntu, newest image';
    else if (/^ubuntu-(\d+\.\d+)/.test(l)) os = `Ubuntu ${l.match(/^ubuntu-(\d+\.\d+)/)[1]}`;
    else if (/^macos-latest$/.test(l)) os = 'macOS, newest image';
    else if (/^macos-(\d+)/.test(l)) os = `macOS ${l.match(/^macos-(\d+)/)[1]}`;
    else return { label: l, os: l, arch: '', hosted: false, family: 'other' };
    return { label: l, os, arch: arm ? 'Arm64' : 'x64', hosted: true, family: /^windows/.test(l) ? 'windows' : /^macos/.test(l) ? 'macos' : 'linux' };
  }
  function triggers(on) {
    const t = {};
    if (typeof on === 'string') on = { [on]: null };
    if (Array.isArray(on)) on = Object.fromEntries(on.map((k) => [k, null]));
    on = on || {};
    if ('push' in on) { const p = on.push || {}; t.push = { branches: list(p.branches), paths: list(p.paths), tags: list(p.tags) }; }
    if ('workflow_dispatch' in on) {
      const inputs = (on.workflow_dispatch && on.workflow_dispatch.inputs) || {};
      t.dispatch = { inputs: Object.entries(inputs).map(([id, x]) => ({ id, description: String((x && x.description) || ''), type: String((x && x.type) || 'string'), required: !!(x && x.required), options: list(x && x.options), default: x && x.default != null ? String(x.default) : '' })) };
    }
    if ('workflow_run' in on) { const r = on.workflow_run || {}; t.after = { workflows: list(r.workflows), types: list(r.types), branches: list(r.branches) }; }
    if ('schedule' in on) t.schedule = (on.schedule || []).map((s) => String(s.cron));
    if ('pull_request' in on) t.pullRequest = true;
    return t;
  }
  function concurrencyOf(c) {
    if (!c) return null;
    if (typeof c === 'string') return { group: c, cancel: false };
    return { group: String(c.group || ''), cancel: c['cancel-in-progress'] === true };
  }
  /** One workflow file, reduced to what the page shows. */
  function fromWorkflow(file, wf) {
    const jobs = Object.entries((wf && wf.jobs) || {}).map(([id, j]) => {
      const include = (j.strategy && j.strategy.matrix && j.strategy.matrix.include) || [];
      const ro = j['runs-on'];
      const rawLabels = list(Array.isArray(ro) ? ro : ro);
      let runs = rawLabels;
      let matrix = [];
      if (rawLabels.length === 1 && /\$\{\{\s*matrix\.(\w+)\s*\}\}/.test(rawLabels[0])) {
        const key = rawLabels[0].match(/matrix\.(\w+)/)[1];
        matrix = include.map((m) => ({ ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, String(v)])) }));
        runs = matrix.map((m) => m[key]).filter(Boolean);
      }
      return {
        id,
        name: String(j.name || id),
        runsOn: runs,
        machines: runs.map(machine),
        matrix,
        needs: list(j.needs),
        timeout: j['timeout-minutes'] != null ? Number(j['timeout-minutes']) : null,
        when: j.if != null ? String(j.if).replace(/^\$\{\{\s*|\s*\}\}$/g, '') : '',
        environment: j.environment ? String(typeof j.environment === 'string' ? j.environment : j.environment.name || '') : '',
        steps: ((j.steps) || []).map((s) => String(s.name || s.uses || (s.run ? String(s.run).split('\n')[0] : 'A step'))),
      };
    });
    return {
      file,
      name: String((wf && wf.name) || file),
      on: triggers(wf && wf.on),
      permissions: Object.entries((wf && wf.permissions) || {}).map(([k, v]) => `${k}: ${v}`),
      concurrency: concurrencyOf(wf && wf.concurrency),
      jobs,
    };
  }
  /** The table in .github/workflows/DEPENDENCIES.md: what each job installs and where it comes from. */
  function dependencies(md) {
    const rows = [];
    for (const line of String(md || '').split('\n')) {
      if (!/^\|/.test(line) || /^\|\s*-/.test(line)) continue;
      const cells = line.split('|').slice(1, -1).map((c) => c.trim().replace(/`/g, ''));
      if (cells.length < 4 || cells[0] === 'Workflow') continue;
      rows.push({ workflow: cells[0], job: cells[1], needs: cells[2], from: cells[3] });
    }
    return rows;
  }

  // ------------------------------------------------------------ What an event starts
  function globRe(g) {
    let re = '';
    for (let i = 0; i < g.length; i++) {
      const c = g[i];
      if (c === '*') { if (g[i + 1] === '*') { re += '.*'; i++; if (g[i + 1] === '/') i++; } else re += '[^/]*'; }
      else if (c === '?') re += '[^/]';
      else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp('^' + re + '$');
  }
  const globMatch = (g, s) => globRe(g).test(s);
  function matchAny(patterns, value) {
    let hit = false;
    for (const p of patterns) { if (p.startsWith('!')) { if (globMatch(p.slice(1), value)) hit = false; } else if (globMatch(p, value)) hit = true; }
    return hit;
  }
  // Job conditions: the comparisons these workflows use, joined by &&. Anything else is decided when it runs.
  function condition(expr, ctx) {
    if (!expr) return { run: true, parts: [] };
    const parts = String(expr).split('&&').map((p) => p.trim());
    const out = [];
    let run = true;
    for (const p of parts) {
      const m = p.match(/^([\w.]+)\s*(==|!=)\s*'([^']*)'$/);
      if (!m) { out.push({ text: 'a condition decided when it runs', known: false }); continue; }
      const [, lhs, op, rhs] = m;
      let have;
      let words;
      if (lhs === 'github.ref') { have = ctx.ref; words = op === '==' ? `only on ${rhs.replace('refs/heads/', '')}` : `not on ${rhs.replace('refs/heads/', '')}`; }
      else if (lhs === 'github.repository') { have = ctx.repository === undefined ? rhs : ctx.repository; words = op === '==' ? 'only in this repository, not in a copy of it' : 'never in this repository'; }
      else if (lhs.startsWith('inputs.')) {
        const k = lhs.slice(7);
        have = (ctx.inputs || {})[k] == null ? '' : String(ctx.inputs[k]);
        words = rhs === '' ? (op === '!=' ? `only when ${k} is filled in` : `only when ${k} is blank`) : (op === '==' ? `only when ${k} is ${rhs}` : `not when ${k} is ${rhs}`);
      } else { out.push({ text: 'a condition decided when it runs', known: false }); continue; }
      const ok = op === '==' ? have === rhs : have !== rhs;
      if (!ok) run = false;
      out.push({ text: words, known: true, ok });
    }
    return { run, parts: out };
  }
  /** Jobs in the order they can run: each layer waits for the one before it. */
  function layers(jobs) {
    const done = new Set();
    const out = [];
    let left = jobs.slice();
    while (left.length) {
      const ready = left.filter((j) => j.needs.every((n) => done.has(n) || !jobs.some((x) => x.id === n)));
      if (!ready.length) { out.push(left); break; }
      out.push(ready);
      ready.forEach((j) => done.add(j.id));
      left = left.filter((j) => !ready.includes(j));
    }
    return out;
  }
  /**
   * What an event starts. event: { kind: 'push', branch, files: [] } | { kind: 'dispatch', workflow, branch, inputs }
   * | { kind: 'after', workflow, branch }. Gives every workflow with started true or false and why.
   */
  function plan(workflows, event) {
    const branch = event.branch || 'main';
    const ref = 'refs/heads/' + branch;
    return workflows.map((w) => {
      let started = false;
      let why = '';
      const on = w.on;
      if (event.kind === 'push') {
        if (!on.push) why = 'It does not start on a push.';
        else if (on.push.branches.length && !matchAny(on.push.branches, branch)) why = `It starts on pushes to ${on.push.branches.join(', ')} only.`;
        else if (on.push.paths.length && !(event.files || []).some((f) => matchAny(on.push.paths, f))) why = (event.files || []).length ? 'None of the changed files is one it watches.' : 'It starts only when a file it watches changes; add the changed files to see.';
        else { started = true; why = on.push.paths.length ? 'A changed file is one it watches.' : on.push.branches.includes('**') ? 'It starts on every push to any branch.' : `It starts on every push to ${branch}.`; }
      } else if (event.kind === 'dispatch') {
        if (w.name !== event.workflow) why = 'Only the workflow you run by hand starts.';
        else if (!on.dispatch) why = 'It cannot be run by hand.';
        else { started = true; why = 'You started it by hand.'; }
      } else if (event.kind === 'after') {
        if (!on.after) why = 'It does not wait for another workflow.';
        else if (!on.after.workflows.includes(event.workflow)) why = `It waits for ${on.after.workflows.join(', ')}, not ${event.workflow}.`;
        else if (on.after.branches.length && !matchAny(on.after.branches, branch)) why = `It follows ${event.workflow} on ${on.after.branches.join(', ')} only.`;
        else { started = true; why = `It starts again each time ${event.workflow} finishes.`; }
      }
      const ctx = { ref, inputs: event.kind === 'dispatch' && w.name === event.workflow ? event.inputs || {} : {} };
      const ran = new Set();
      const jobs = layers(w.jobs).map((layer) => layer.map((j) => {
        const c = condition(j.when, ctx);
        const blockedBy = j.needs.filter((n) => !ran.has(n));
        const runs = started && c.run && !blockedBy.length;
        if (runs) ran.add(j.id);
        return { ...j, runs, conditions: c.parts, blockedBy };
      }));
      return { workflow: w, started, why, layers: jobs };
    });
  }
  /** A run's queue, in words. */
  function queueText(c) {
    if (!c) return 'Runs side by side with any other run of it.';
    const per = /github\.ref/.test(c.group) ? ' per branch' : /github\.sha/.test(c.group) ? ' per commit' : '';
    return c.cancel ? `One run at a time${per}: a newer run cancels the one in progress.` : `One run at a time${per}: a newer run waits for the one in progress, which is never cancelled.`;
  }
  const DEFAULT_TIMEOUT = 360;

  return Object.freeze({ parseYaml, fromWorkflow, dependencies, machine, plan, layers, condition, globMatch, matchAny, queueText, DEFAULT_TIMEOUT });
});

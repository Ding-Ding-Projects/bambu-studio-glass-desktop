// The API runner's own logic, shared by its page and its tests: variables from three scopes
// (environment over collection over global), the query string as editable rows, and the
// collection runner that runs each request's scripts around the send, for a set number of rounds.
// Sending and scripts are passed in, so the page uses the app and the tests use stand-ins.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.BSG_APIRUN = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SCOPES = ['environment', 'collection', 'globals'];
  const SCOPE_NAME = { environment: 'Env', collection: 'Collection', globals: 'Global' };

  // { environment: {k: v}, collection: {...}, globals: {...} } into the one list resolve() reads.
  function merged(vars) {
    const out = new Map();
    for (const s of [...SCOPES].reverse()) for (const [k, v] of Object.entries((vars && vars[s]) || {})) out.set(k, { key: k, value: String(v), scope: s });
    return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
  }

  const usedNames = (text) => [...new Set([...String(text || '').matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1]))];

  function queryRows(url) {
    const s = String(url || '');
    const q = s.indexOf('?');
    if (q < 0) return [];
    return s.slice(q + 1).split('#')[0].split('&').filter(Boolean).map((p) => {
      const i = p.indexOf('=');
      const dec = (x) => { try { return decodeURIComponent(x.replace(/\+/g, ' ')); } catch { return x; } };
      return i < 0 ? { key: dec(p), value: '' } : { key: dec(p.slice(0, i)), value: dec(p.slice(i + 1)) };
    });
  }

  // Keeps {{names}} as they are, so a variable in the query stays a variable.
  function withQuery(url, rows) {
    const s = String(url || '');
    const base = s.split('?')[0];
    const enc = (x) => String(x).split(/(\{\{[\w.-]+\}\})/).map((part, i) => (i % 2 ? part : encodeURIComponent(part))).join('');
    const q = rows.filter((r) => r.key).map((r) => (r.value === '' ? enc(r.key) : `${enc(r.key)}=${enc(r.value)}`)).join('&');
    return q ? `${base}?${q}` : base;
  }

  function sizeText(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }

  function prettyBody(text, type) {
    if (/json/i.test(type || '') || /^\s*[[{]/.test(text || '')) {
      try { return JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON after all */ }
    }
    return String(text || '');
  }

  // Runs one request: its pre-request script, the send, then its test script. vars changes in place.
  async function runOne({ R, req, scripts, model, vars, send, script, iteration = 0 }) {
    const out = { name: req.name, method: req.method, iteration, tests: [], logs: [], code: 0, ms: 0, size: 0, error: '', response: null };
    const sc = scripts || {};
    const take = (r) => {
      if (!r) return true;
      Object.assign(vars, r.vars || {});
      out.tests.push(...(r.tests || []));
      out.logs.push(...(r.logs || []));
      if (r.error) { out.error = r.error; return false; }
      return true;
    };
    const view = () => ({ method: req.method, url: req.url, headers: req.headers.filter((h) => !h.disabled).map((h) => [h.key, h.value]) });
    if (sc.pre && !take(await script({ code: sc.pre, kind: 'prerequest', name: req.name, iteration, vars, request: view() }))) { out.error = 'Pre-request script: ' + out.error; return out; }
    const r = R.resolve(req, { ...model, variables: merged(vars) });
    if (r.problem) { out.error = r.problem; return out; }
    if (r.missing.length) { out.error = `No value for ${r.missing.map((m) => `{{${m}}}`).join(', ')}.`; return out; }
    let res;
    try { res = await send(r); } catch (e) { out.error = String(e && e.message || e); return out; }
    out.response = res;
    Object.assign(out, { code: res.code, ms: res.ms, size: res.size });
    if (sc.test && !take(await script({ code: sc.test, kind: 'test', name: req.name, iteration, vars, request: view(), response: res }))) out.error = 'Test script: ' + out.error;
    return out;
  }

  // Every request of the chosen folders, `iterations` times, one after another. stop() ends it early.
  async function runCollection({ R, requests, model, vars, send, script, iterations = 1, delayMs = 0, onStep, stop }) {
    const results = [];
    for (let i = 0; i < iterations; i++) {
      for (const item of requests) {
        if (stop && stop()) return summary(results, true);
        const one = await runOne({ R, req: item.req, scripts: item.scripts, model, vars, send, script, iteration: i + 1 });
        results.push(one);
        if (onStep) onStep(one, results.length, iterations * requests.length);
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      }
    }
    return summary(results, false);
  }

  function summary(results, stopped) {
    const tests = results.flatMap((r) => r.tests);
    return {
      results, stopped,
      requests: results.length,
      failedRequests: results.filter((r) => r.error || r.code >= 400).length,
      passed: tests.filter((t) => t.ok).length,
      failed: tests.filter((t) => !t.ok).length,
      ms: results.reduce((n, r) => n + (r.ms || 0), 0),
    };
  }

  return { SCOPES, SCOPE_NAME, merged, usedNames, queryRows, withQuery, sizeText, prettyBody, runOne, runCollection };
});

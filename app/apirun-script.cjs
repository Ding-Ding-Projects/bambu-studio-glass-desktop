// Runs a request's pre-request or test script in a child process that Node's permission model
// locks down: it cannot read or write files, start programs, load add-ons or open workers.
// The script only sees a small pm object (variables, the request, the response, pm.test and
// pm.expect) and console.log. It gets a time limit, and its output is capped.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { spawn } = require('child_process');

// The child's whole program. It is passed with -e, so the child needs no file read at all.
function child() {
  const vm = require('vm');
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { input += d; });
  process.stdin.on('end', () => {
    const job = JSON.parse(input);
    const vars = job.vars || {};
    for (const k of ['globals', 'collection', 'environment']) vars[k] = vars[k] || {};
    const tests = [];
    const logs = [];
    const say = (...a) => { if (logs.length < 200) logs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ').slice(0, 2000)); };
    const scope = (name) => ({
      get: (k) => vars[name][k],
      set: (k, v) => { vars[name][String(k)] = v === undefined ? '' : String(v); },
      unset: (k) => { delete vars[name][k]; },
      has: (k) => Object.prototype.hasOwnProperty.call(vars[name], k),
      toObject: () => ({ ...vars[name] }),
    });
    const show = (v) => { try { return JSON.stringify(v); } catch { return String(v); } };
    const same = (a, b) => show(a) === show(b);
    function expect(actual) {
      const fail = (what) => { throw new Error(`expected ${show(actual)} ${what}`); };
      const to = {
        equal: (v) => { if (actual !== v) fail(`to equal ${show(v)}`); return to; },
        eql: (v) => { if (!same(actual, v)) fail(`to deeply equal ${show(v)}`); return to; },
        include: (v) => { if (!(actual != null && actual.includes && actual.includes(v))) fail(`to include ${show(v)}`); return to; },
        property: (k, ...v) => { if (actual == null || !(k in Object(actual))) fail(`to have property ${show(k)}`); if (v.length && actual[k] !== v[0]) fail(`to have ${k} = ${show(v[0])}`); return to; },
        status: (code) => { const c = actual && actual.code; if (c !== code) throw new Error(`expected status ${code} but got ${c}`); return to; },
        above: (v) => { if (!(actual > v)) fail(`to be above ${v}`); return to; },
        below: (v) => { if (!(actual < v)) fail(`to be below ${v}`); return to; },
        a: (t) => { const k = Array.isArray(actual) ? 'array' : actual === null ? 'null' : typeof actual; if (k !== t) fail(`to be a ${t}`); return to; },
      };
      to.be = { ...to, ok: undefined, true: undefined };
      Object.defineProperty(to.be, 'ok', { get: () => { if (!actual) fail('to be truthy'); return to; } });
      Object.defineProperty(to.be, 'true', { get: () => { if (actual !== true) fail('to be true'); return to; } });
      to.have = to; to.an = to.a; to.deep = { equal: to.eql };
      return { to };
    }
    const res = job.response;
    const response = res ? {
      code: res.code, status: res.status, responseTime: res.ms, size: res.size,
      headers: { get: (k) => { const h = (res.headers || []).find(([n]) => n.toLowerCase() === String(k).toLowerCase()); return h ? h[1] : undefined; } },
      text: () => res.text,
      json: () => JSON.parse(res.text),
    } : undefined;
    if (response) response.to = { have: { status: (c) => { if (response.code !== c) throw new Error(`expected status ${c} but got ${response.code}`); } } };
    const pm = {
      globals: scope('globals'),
      collectionVariables: scope('collection'),
      environment: scope('environment'),
      variables: { get: (k) => [vars.environment, vars.collection, vars.globals].map((s) => s[k]).find((v) => v !== undefined) },
      request: job.request || {},
      response,
      info: { requestName: job.name || '', iteration: job.iteration || 0, eventName: job.kind || 'test' },
      test: (name, fn) => { try { fn(); tests.push({ name: String(name), ok: true }); } catch (e) { tests.push({ name: String(name), ok: false, error: String(e && e.message || e) }); } },
      expect,
    };
    let error = '';
    try {
      vm.runInNewContext(String(job.code || ''), { pm, console: { log: say, info: say, warn: say, error: say } }, { timeout: job.timeoutMs || 1000, filename: 'script.js' });
    } catch (e) { error = String(e && e.message || e).slice(0, 500); }
    process.stdout.write(JSON.stringify({ vars, tests, logs, error }));
  });
}

const SOURCE = `(${child.toString()})();`;

function runScript({ code, kind = 'test', name = '', iteration = 0, vars, request, response, timeoutMs = 1000, execPath = process.execPath } = {}) {
  if (!String(code || '').trim()) return Promise.resolve({ vars, tests: [], logs: [], error: '' });
  return new Promise((resolve) => {
    const p = spawn(execPath, ['--permission', '-e', SOURCE], { env: { ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    let done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(t); resolve(r); } };
    const t = setTimeout(() => { p.kill('SIGKILL'); finish({ vars, tests: [], logs: [], error: `The script ran for more than ${Math.round((timeoutMs + 2000) / 1000)} seconds and was stopped.` }); }, timeoutMs + 2000);
    p.stdout.on('data', (d) => { if (out.length < 1e6) out += d; });
    p.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    p.on('error', (e) => finish({ vars, tests: [], logs: [], error: 'The script could not start: ' + e.message }));
    p.on('close', () => {
      try { finish(JSON.parse(out)); } catch { finish({ vars, tests: [], logs: [], error: 'The script stopped: ' + (err.trim().split('\n').pop() || 'no output').slice(0, 300) }); }
    });
    p.stdin.end(JSON.stringify({ code, kind, name, iteration, vars, request, response, timeoutMs }));
  });
}

module.exports = { runScript, SOURCE };

// The request workbench behind the Requests tab on the Tools page. It reads request collections
// (Postman 2.1 and 2.0, which Insomnia, Bruno and Hoppscotch also export) and curl commands into
// one small model, fills in {{variables}} and the collection's sign-in, and writes each request
// as curl, PowerShell, HTTPie or a raw HTTP message. It never sends anything: this website makes
// no network calls by its own build rule. The tests load this same file in Node.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.BSG_REQUESTS = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
  const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
  // Variable names that hold a secret: their values are hidden on the screen and left out of exports.
  const SECRET = /pass|secret|token|key|auth|cookie|session/i;

  class RequestsError extends Error {
    constructor(message) { super(message); this.name = 'RequestsError'; }
  }

  let seq = 0;
  const newId = () => 'r' + (++seq).toString(36) + Math.random().toString(36).slice(2, 6);

  const str = (v) => (v === undefined || v === null ? '' : String(v));
  const pairs = (list) => (Array.isArray(list) ? list : []).filter((h) => h && typeof h === 'object' && str(h.key)).map((h) => ({ key: str(h.key), value: str(h.value), disabled: Boolean(h.disabled) }));

  function readAuth(a) {
    if (!a || typeof a !== 'object' || !a.type) return null;
    const type = String(a.type);
    if (type === 'noauth') return { type: 'none' };
    const list = Array.isArray(a[type]) ? a[type] : [];
    const get = (k) => str((list.find((x) => x && x.key === k) || {}).value);
    if (type === 'apikey') return { type: 'apikey', key: get('key'), value: get('value'), in: get('in') === 'query' ? 'query' : 'header' };
    if (type === 'bearer') return { type: 'bearer', token: get('token') };
    if (type === 'basic') return { type: 'basic', username: get('username'), password: get('password') };
    return { type: 'unsupported', name: type };
  }

  function writeAuth(a) {
    if (!a) return undefined;
    const kv = (o) => Object.entries(o).map(([key, value]) => ({ key, value, type: 'string' }));
    if (a.type === 'none') return { type: 'noauth' };
    if (a.type === 'apikey') return { type: 'apikey', apikey: kv({ key: a.key, value: a.value, in: a.in }) };
    if (a.type === 'bearer') return { type: 'bearer', bearer: kv({ token: a.token }) };
    if (a.type === 'basic') return { type: 'basic', basic: kv({ username: a.username, password: a.password }) };
    return undefined;
  }

  function readUrl(u) {
    if (typeof u === 'string') return u;
    if (!u || typeof u !== 'object') return '';
    if (u.raw) return str(u.raw);
    const host = Array.isArray(u.host) ? u.host.join('.') : str(u.host);
    const path = Array.isArray(u.path) ? u.path.join('/') : str(u.path);
    const q = pairs(u.query).filter((p) => !p.disabled).map((p) => `${p.key}=${p.value}`).join('&');
    return `${u.protocol ? u.protocol + '://' : ''}${host}${path ? '/' + path : ''}${q ? '?' + q : ''}`;
  }

  function readBody(b) {
    if (!b || typeof b !== 'object') return { mode: 'none', raw: '' };
    if (b.mode === 'raw') return { mode: 'raw', raw: str(b.raw) };
    if (b.mode === 'file') return { mode: 'file', raw: str(b.file && b.file.src) };
    if (b.mode === 'urlencoded') return { mode: 'raw', raw: pairs(b.urlencoded).filter((p) => !p.disabled).map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`).join('&'), form: true };
    if (b.mode === 'graphql' && b.graphql) return { mode: 'raw', raw: JSON.stringify({ query: str(b.graphql.query), variables: b.graphql.variables ? safeJson(b.graphql.variables) : undefined }) };
    return { mode: 'none', raw: '', dropped: String(b.mode || '') };
  }
  const safeJson = (s) => { try { return JSON.parse(s); } catch { return s; } };

  function readRequest(item, notes) {
    const r = item.request;
    const req = typeof r === 'string' ? { method: 'GET', url: r } : r || {};
    const method = str(req.method || 'GET').toUpperCase();
    const body = readBody(req.body);
    if (body.dropped) notes.push(`${str(item.name) || 'A request'}: its ${body.dropped} body is not kept`);
    return {
      id: newId(),
      name: str(item.name) || 'Request',
      method: METHODS.includes(method) ? method : 'GET',
      url: readUrl(req.url),
      headers: pairs(req.header),
      body,
      auth: readAuth(req.auth),
      doc: typeof req.description === 'string' ? req.description : str(req.description && req.description.content),
    };
  }

  // A collection in the Postman 2.1 or 2.0 format: { name, variables, auth, folders: [{ name, requests }] }.
  // Folders nested deeper are flattened into "Outer / Inner"; requests at the top level go in a
  // folder named after the collection.
  function readCollection(text) {
    let c;
    try { c = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { throw new RequestsError('This is not JSON: ' + e.message); }
    if (!c || typeof c !== 'object' || !c.info || !Array.isArray(c.item)) throw new RequestsError('This JSON is not a request collection: it needs "info" and "item".');
    const schema = str(c.info.schema);
    if (schema && !/collection\/v2\.[01]\.0/.test(schema)) throw new RequestsError('Only collections in the 2.0 and 2.1 formats can be read.');
    const notes = [];
    const name = str(c.info.name) || 'Collection';
    const folders = [];
    const top = { name, requests: [] };
    const walk = (items, path) => {
      for (const it of items) {
        if (!it || typeof it !== 'object') continue;
        if (Array.isArray(it.item)) {
          const f = { name: [...path, str(it.name) || 'Folder'].join(' / '), requests: [] };
          folders.push(f);
          if (it.auth) notes.push(`${f.name}: the folder's own sign-in is not kept`);
          for (const sub of it.item) if (sub && !Array.isArray(sub.item) && sub.request) f.requests.push(readRequest(sub, notes));
          walk(it.item.filter((x) => x && Array.isArray(x.item)), [...path, str(it.name) || 'Folder']);
        } else if (it.request) top.requests.push(readRequest(it, notes));
      }
    };
    walk(c.item, []);
    if (top.requests.length) folders.unshift(top);
    const auth = readAuth(c.auth);
    if (auth && auth.type === 'unsupported') notes.push(`The collection's ${auth.name} sign-in is not supported; requests go without it`);
    return {
      name,
      variables: pairs(c.variable).map((v) => ({ key: v.key, value: v.value })),
      auth,
      folders: folders.filter((f) => f.requests.length),
      notes,
    };
  }

  function hideAuth(a, keep) {
    if (keep || !a) return a;
    const out = { ...a };
    for (const k of ['value', 'token', 'password']) if (out[k] !== undefined && !/^\s*\{\{[\w.-]+\}\}\s*$/.test(out[k])) out[k] = '';
    return out;
  }

  // Back to a Postman 2.1 collection. Secret values are left empty unless keepSecrets is set.
  function writeCollection(model, { keepSecrets = false } = {}) {
    const hide = (k, v) => (!keepSecrets && SECRET.test(k) ? '' : v);
    const auth = model.auth && model.auth.type !== 'unsupported' ? model.auth : null;
    const item = (r) => {
      const request = { method: r.method, header: r.headers.map((h) => ({ key: h.key, value: h.value, ...(h.disabled ? { disabled: true } : {}) })), url: { raw: r.url } };
      if (r.body.mode === 'raw') request.body = { mode: 'raw', raw: r.body.raw };
      if (r.body.mode === 'file') request.body = { mode: 'file', file: { src: '' } };
      if (r.auth && r.auth.type !== 'unsupported') request.auth = writeAuth(r.auth);
      if (r.doc) request.description = r.doc;
      return { name: r.name, request, response: [] };
    };
    return {
      info: { name: model.name, schema: SCHEMA },
      // The sign-in's own value, token or password is always a secret, unless it only names a {{variable}}.
      ...(auth ? { auth: writeAuth(hideAuth(auth, keepSecrets)) } : {}),
      variable: model.variables.map((v) => ({ key: v.key, value: hide(v.key, v.value), type: 'string' })),
      item: model.folders.map((f) => ({ name: f.name, item: f.requests.map(item) })),
    };
  }

  // ---------- curl commands in
  // Splits a shell line into words the way sh does for quotes and backslashes; $NAME stays as
  // written and becomes {{NAME}} later. Lines ending in a backslash or a caret are joined.
  function shellWords(text) {
    const s = String(text).replace(/\\\r?\n|\^\r?\n|`\r?\n/g, ' ');
    const out = [];
    let cur = '', has = false, q = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q === "'") { if (c === "'") q = ''; else cur += c; continue; }
      if (q === '"') {
        if (c === '"') q = '';
        else if (c === '\\' && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) cur += s[++i];
        else cur += c;
        continue;
      }
      if (c === "'" || c === '"') { q = c; has = true; continue; }
      if (c === '\\' && i + 1 < s.length) { cur += s[++i]; has = true; continue; }
      if (/\s/.test(c)) { if (has || cur) out.push(cur); cur = ''; has = false; continue; }
      cur += c;
    }
    if (q) throw new RequestsError('A quote is never closed in this command.');
    if (has || cur) out.push(cur);
    return out;
  }

  const fromShellVars = (s) => s.replace(/\$\{(\w+)\}|\$(\w+)/g, (_, a, b) => `{{${a || b}}}`);

  function fromCurl(text) {
    const w = shellWords(text);
    if (w[0] !== 'curl') throw new RequestsError('A curl command starts with the word curl.');
    const req = { id: newId(), name: 'From curl', method: '', url: '', headers: [], body: { mode: 'none', raw: '' }, auth: null, doc: '' };
    const ignored = [];
    const takes = new Set(['-X', '--request', '-H', '--header', '-d', '--data', '--data-raw', '--data-binary', '--data-urlencode', '--json', '-u', '--user', '-o', '--output', '-A', '--user-agent', '-e', '--referer', '-b', '--cookie', '--url', '-F', '--form']);
    for (let i = 1; i < w.length; i++) {
      const a = w[i];
      const next = () => { if (i + 1 >= w.length) throw new RequestsError(`${a} needs a value after it.`); return w[++i]; };
      if (a === '-X' || a === '--request') req.method = next().toUpperCase();
      else if (a === '-H' || a === '--header') {
        const h = next();
        const at = h.indexOf(':');
        if (at > 0) req.headers.push({ key: h.slice(0, at).trim(), value: fromShellVars(h.slice(at + 1).trim()), disabled: false });
      } else if (['-d', '--data', '--data-raw', '--data-binary', '--data-urlencode'].includes(a)) {
        const v = next();
        if (v.startsWith('@') && a !== '--data-raw') req.body = { mode: 'file', raw: v.slice(1) };
        else req.body = { mode: 'raw', raw: (req.body.mode === 'raw' && req.body.raw ? req.body.raw + '&' : '') + fromShellVars(v) };
      } else if (a === '--json') {
        req.body = { mode: 'raw', raw: fromShellVars(next()) };
        if (!req.headers.some((h) => /^content-type$/i.test(h.key))) req.headers.push({ key: 'Content-Type', value: 'application/json', disabled: false });
      } else if (a === '-u' || a === '--user') {
        const v = fromShellVars(next());
        const at = v.indexOf(':');
        req.auth = { type: 'basic', username: at >= 0 ? v.slice(0, at) : v, password: at >= 0 ? v.slice(at + 1) : '' };
      } else if (a === '-A' || a === '--user-agent') req.headers.push({ key: 'User-Agent', value: next(), disabled: false });
      else if (a === '-e' || a === '--referer') req.headers.push({ key: 'Referer', value: next(), disabled: false });
      else if (a === '-b' || a === '--cookie') req.headers.push({ key: 'Cookie', value: fromShellVars(next()), disabled: false });
      else if (a === '--url') req.url = fromShellVars(next());
      else if (a === '-F' || a === '--form') { next(); ignored.push(a); }
      else if (a === '-o' || a === '--output') next();
      else if (a.startsWith('-')) { if (!['-N', '-s', '-S', '-L', '-k', '-i', '-v', '--compressed', '--silent', '--location', '--no-buffer', '--fail', '-f', '-sS', '-fsSL', '-G', '--get'].includes(a)) ignored.push(a); if (a === '-G' || a === '--get') req.method = 'GET'; }
      else if (!req.url) req.url = fromShellVars(a);
    }
    if (!req.url) throw new RequestsError('This curl command has no address.');
    if (!req.method) req.method = req.body.mode === 'none' ? 'GET' : 'POST';
    if (!METHODS.includes(req.method)) throw new RequestsError(`${req.method} is not a method this workbench knows.`);
    let host = '';
    try { host = new URL(req.url.replace(/\{\{\w+\}\}/g, 'x')).pathname; } catch { host = ''; }
    req.name = `${req.method} ${host || req.url}`.slice(0, 80);
    return { request: req, ignored: [...new Set(ignored)].filter((x) => !takes.has(x) || x === '-F' || x === '--form') };
  }

  // ---------- filling in
  const varsMap = (list) => new Map((list || []).filter((v) => v && v.key).map((v) => [v.key, str(v.value)]));
  function fill(text, vars, missing) {
    return str(text).replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (m, k) => {
      if (vars.has(k) && vars.get(k) !== '') return vars.get(k);
      missing.add(k);
      return m;
    });
  }
  const b64 = (s) => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64'));

  // The request as it would go out: variables filled in, the sign-in added (its own, or the
  // collection's when it has none). missing lists the variables that have no value.
  function resolve(req, model) {
    const vars = varsMap(model && model.variables);
    const missing = new Set();
    const auth = req.auth || (model && model.auth) || null;
    const headers = req.headers.filter((h) => !h.disabled).map((h) => ({ key: fill(h.key, vars, missing), value: fill(h.value, vars, missing) }));
    let url = fill(req.url, vars, missing).trim();
    const secret = [];
    if (auth && auth.type === 'apikey' && auth.key) {
      const v = fill(auth.value, vars, missing);
      if (auth.in === 'query') url += (url.includes('?') ? '&' : '?') + `${encodeURIComponent(auth.key)}=${encodeURIComponent(v)}`;
      else headers.push({ key: auth.key, value: v });
      secret.push(auth.key.toLowerCase());
    } else if (auth && auth.type === 'bearer') {
      headers.push({ key: 'Authorization', value: 'Bearer ' + fill(auth.token, vars, missing) });
      secret.push('authorization');
    } else if (auth && auth.type === 'basic') {
      headers.push({ key: 'Authorization', value: 'Basic ' + b64(fill(auth.username, vars, missing) + ':' + fill(auth.password, vars, missing)) });
      secret.push('authorization');
    }
    const body = req.body.mode === 'raw' ? { mode: 'raw', text: fill(req.body.raw, vars, missing) } : req.body.mode === 'file' ? { mode: 'file', file: req.body.raw || 'file' } : { mode: 'none' };
    let problem = '';
    try {
      const u = new URL(url.replace(/\{\{[\w.-]+\}\}/g, 'x'));
      if (!/^https?:$/.test(u.protocol)) problem = 'The address must start with http:// or https://.';
    } catch { problem = url ? 'The address is not a whole web address yet.' : 'The request has no address.'; }
    if (!problem && body.mode === 'raw' && headers.some((h) => /^content-type$/i.test(h.key) && /json/i.test(h.value)) && body.text.trim()) {
      try { JSON.parse(body.text.replace(/\{\{[\w.-]+\}\}/g, '0')); } catch (e) { problem = 'The body says it is JSON but does not read as JSON: ' + e.message; }
    }
    // Values to hide wherever they land (a password inside a JSON body too): secret-looking variables and the sign-in's own values.
    const hidden = new Set();
    for (const v of (model && model.variables) || []) if (SECRET.test(v.key) && str(v.value).length >= 4) hidden.add(str(v.value));
    if (auth) for (const k of ['value', 'token', 'password']) { const v = auth[k] !== undefined ? fill(auth[k], vars, new Set()) : ''; if (v.length >= 4) hidden.add(v); }
    return { method: req.method, url, headers, body, missing: [...missing], secret, hidden: [...hidden].sort((a, b) => b.length - a.length), problem };
  }

  // ---------- writing out
  const sq = (s) => `'${str(s).replace(/'/g, `'\\''`)}'`;
  const psq = (s) => `'${str(s).replace(/'/g, "''")}'`;
  const shown = (r, h, hide) => (hide && r.secret.includes(h.key.toLowerCase()) ? '********' : h.value);

  function toCurl(r, { hideSecrets = false } = {}) {
    const lines = [`curl${r.method === 'GET' && r.body.mode === 'none' ? '' : ' -X ' + r.method} ${sq(r.url)}`];
    for (const h of r.headers) lines.push(`  -H ${sq(`${h.key}: ${shown(r, h, hideSecrets)}`)}`);
    if (r.body.mode === 'raw' && r.body.text) lines.push(`  --data-raw ${sq(r.body.text)}`);
    if (r.body.mode === 'file') lines.push(`  --data-binary ${sq('@' + r.body.file)}`);
    return lines.join(' \\\n');
  }

  function toPowerShell(r, { hideSecrets = false } = {}) {
    const lines = [];
    if (r.headers.length) {
      lines.push('$headers = @{');
      for (const h of r.headers) lines.push(`  ${psq(h.key)} = ${psq(shown(r, h, hideSecrets))}`);
      lines.push('}');
    }
    const parts = [`Invoke-WebRequest -Method ${r.method} -Uri ${psq(r.url)}`];
    if (r.headers.length) parts.push('-Headers $headers');
    if (r.body.mode === 'raw' && r.body.text) parts.push(`-Body ${psq(r.body.text)}`);
    if (r.body.mode === 'file') parts.push(`-InFile ${psq(r.body.file)}`);
    lines.push(parts.join(' `\n  '));
    return lines.join('\n');
  }

  function toHttpie(r, { hideSecrets = false } = {}) {
    const parts = [`http ${r.method} ${sq(r.url)}`];
    for (const h of r.headers) parts.push(sq(`${h.key}:${shown(r, h, hideSecrets)}`));
    let line = parts.join(' ');
    if (r.body.mode === 'raw' && r.body.text) line = `printf '%s' ${sq(r.body.text)} | ${line}`;
    if (r.body.mode === 'file') line += ` < ${sq(r.body.file)}`;
    return line;
  }

  function toHttp(r, { hideSecrets = false } = {}) {
    let u;
    try { u = new URL(r.url); } catch { return `${r.method} ${r.url} HTTP/1.1`; }
    const lines = [`${r.method} ${u.pathname}${u.search} HTTP/1.1`, `Host: ${u.host}`];
    for (const h of r.headers) lines.push(`${h.key}: ${shown(r, h, hideSecrets)}`);
    if (r.body.mode === 'raw' && r.body.text) lines.push(`Content-Length: ${new TextEncoder().encode(r.body.text).length}`, '', r.body.text);
    if (r.body.mode === 'file') lines.push('', `(the bytes of ${r.body.file})`);
    return lines.join('\n');
  }

  // Every writer goes through this: with hideSecrets, secret headers show ******** and any secret value left in the text does too.
  const masked = (write) => (r, o = {}) => {
    let text = write(r, o);
    if (o.hideSecrets) for (const v of r.hidden || []) text = text.split(v).join('********');
    return text;
  };

  const FORMATS = [
    { id: 'curl', name: 'curl', write: masked(toCurl) },
    { id: 'powershell', name: 'PowerShell', write: masked(toPowerShell) },
    { id: 'httpie', name: 'HTTPie', write: masked(toHttpie) },
    { id: 'http', name: 'HTTP message', write: masked(toHttp) },
  ];

  const blankRequest = () => ({ id: newId(), name: 'New request', method: 'GET', url: 'https://', headers: [], body: { mode: 'none', raw: '' }, auth: null, doc: '' });
  const copyRequest = (r) => ({ ...JSON.parse(JSON.stringify(r)), id: newId(), name: r.name + ' (copy)' });
  const isSecret = (key) => SECRET.test(String(key));

  return { METHODS, SCHEMA, FORMATS, RequestsError, readCollection, writeCollection, fromCurl, shellWords, resolve, toCurl: masked(toCurl), toPowerShell: masked(toPowerShell), toHttpie: masked(toHttpie), toHttp: masked(toHttp), blankRequest, copyRequest, isSecret };
});

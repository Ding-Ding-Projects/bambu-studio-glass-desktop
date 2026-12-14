// API runner: a request workbench. Collections on the left (the app's own are read only, a copy
// can be edited), the request and its response in the middle, and on the right the environment's
// variables, where to run (this PC, Docker or an SSH host), the request as a command, and the
// collection runner. Scripts run in a locked-down process on the main side.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const R = window.BSG_REQUESTS;
  const A = window.BSG_APIRUN;
  // Children may come in nested lists here; Kit.el takes one level, so flatten them first.
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const api = window.bsg && window.bsg.apiRunner;
  const root = document.getElementById('ws-api');
  if (!root || !api || !R || !A) return;
  root.classList.add('g-ar');

  const st = {
    v: null, col: '', req: '', open: {}, tab: 'params', runOn: 'pc', host: '', format: 'curl', iterations: 3,
    res: null, run: null, running: false, stop: false, sending: false, loaded: false,
  };
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const ask = async (p, okText) => { try { const v = await call(p); if (okText) Kit.toast(okText); return v; } catch (e) { Kit.toast(e.message, { error: true }); return null; } };
  const seg = (label, items, now, pick, cls = '') => el('div', { class: `g-seg ${cls}`, role: 'group', 'aria-label': label },
    items.map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(now === v), onclick: () => pick(v) }, now === v ? Kit.icon('check', 14) : null, t)));
  const col = () => (st.v ? st.v.collections.find((c) => c.id === st.col) || st.v.collections[0] || null : null);
  const allReqs = (c) => (c ? c.model.folders.flatMap((f) => f.requests) : []);
  const req = () => { const c = col(); return allReqs(c).find((r) => r.id === st.req) || allReqs(c)[0] || null; };
  const env = () => (st.v ? st.v.envs.find((e) => e.id === st.v.current) || null : null);
  const editable = () => { const c = col(); return !!c && !c.readOnly; };
  const METHOD_TINT = { GET: 'is-get', POST: 'is-post', PUT: 'is-put', PATCH: 'is-put', DELETE: 'is-del' };

  // Variables in their three scopes, as the runner reads and writes them.
  function scopes() {
    const c = col();
    const e = env();
    return {
      environment: Object.fromEntries((e ? e.values : []).map((v) => [v.key, v.value])),
      collection: Object.fromEntries((c ? c.model.variables : []).map((v) => [v.key, v.value])),
      globals: Object.fromEntries((st.v ? st.v.globals : []).map((v) => [v.key, v.value])),
    };
  }
  const secretKeys = () => new Set([...(env() ? env().values : []), ...(st.v ? st.v.globals : []), ...(col() ? col().model.variables : [])].filter((v) => /pass|secret|token|key|auth|cookie|session/i.test(v.key)).map((v) => v.key));
  // Secret values show as their {{names}} wherever the page prints text it got back.
  function mask(text) {
    let t = String(text || '');
    const s = scopes();
    for (const k of secretKeys()) for (const scope of Object.values(s)) { const v = scope[k]; if (v && v.length >= 4) t = t.split(v).join(`{{${k}}}`); }
    return t;
  }

  // ---------- saving: a short wait after the last change ----------
  let saveTimer = 0;
  function changed() {
    const c = col();
    if (!c || c.readOnly) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => ask(api.save(c.id, { model: c.model, scripts: c.scripts })), 500);
  }
  async function saveVars(vars) {
    const c = col();
    const e = env();
    let envChanged = false;
    if (e) for (const [k, v] of Object.entries(vars.environment)) { const row = e.values.find((x) => x.key === k); if (!row) { e.values.push({ key: k, value: v }); envChanged = true; } else if (row.value !== v) { row.value = v; envChanged = true; } }
    for (const [k, v] of Object.entries(vars.globals)) { const row = st.v.globals.find((x) => x.key === k); if (!row) { st.v.globals.push({ key: k, value: v }); envChanged = true; } else if (row.value !== v) { row.value = v; envChanged = true; } }
    if (envChanged) await saveEnvs();
    if (c && !c.readOnly) {
      let colChanged = false;
      for (const [k, v] of Object.entries(vars.collection)) { const row = c.model.variables.find((x) => x.key === k); if (!row) { c.model.variables.push({ key: k, value: v }); colChanged = true; } else if (row.value !== v) { row.value = v; colChanged = true; } }
      if (colChanged) changed();
    }
  }
  const saveEnvs = async () => { const v = await ask(api.envs({ envs: st.v.envs, current: st.v.current, globals: st.v.globals })); if (v) Object.assign(st.v, v); };

  // ================= Collections =================
  const left = el('section', { class: 'g-glass g-ar-left', dataset: { g: 'panel' } });
  const reqBox = el('section', { class: 'g-glass g-ar-req', dataset: { g: 'panel' } });
  const resBox = el('section', { class: 'g-glass g-ar-res', dataset: { g: 'panel' } });
  const envBox = el('section', { class: 'g-glass g-ar-env', dataset: { g: 'panel' } });
  const runBox = el('section', { class: 'g-glass g-ar-run', dataset: { g: 'panel' } });
  root.append(el('div', { class: 'g-ar-cols' }, left, el('div', { class: 'g-ar-mid' }, reqBox, resBox), el('div', { class: 'g-ar-side' }, envBox, runBox)));

  const find = Kit.search({ label: 'Search the collections', placeholder: 'Search requests', onChange: () => drawTree() });
  const tree = el('div', { class: 'g-ar-tree', role: 'tree', 'aria-label': 'Collections' });
  const leftFoot = el('div', { class: 'g-ar-foot' });
  left.append(el('div', { class: 'g-ar-row' }, el('h2', { text: 'Collections' }),
    el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'More for collections', onclick: (e) => colMenu(e) }, Kit.icon('more', 18))), find.el, tree, leftFoot);

  function drawTree() {
    const m = find.matcher();
    const rows = [];
    for (const c of (st.v ? st.v.collections : [])) {
      const open = st.open[c.id] !== undefined ? st.open[c.id] : c.id === (col() && col().id);
      const hit = (r) => m.test(`${r.method} ${r.name} ${r.url}`);
      const any = c.model.folders.some((f) => f.requests.some(hit)) || m.test(c.name);
      if (!any) continue;
      rows.push(el('button', { type: 'button', role: 'treeitem', 'aria-expanded': String(open), class: 'g-ar-col' + (c.id === (col() && col().id) ? ' is-cur' : ''), onclick: () => { st.open[c.id] = !open; st.col = c.id; drawAll(); } },
        Kit.icon('chev', 14), c.readOnly ? Kit.icon('lock', 14) : Kit.icon('folder', 14), el('span', { text: c.name })));
      if (!open) continue;
      for (const f of c.model.folders) {
        const list = f.requests.filter((r) => m.test(c.name) || hit(r));
        if (!list.length) continue;
        const sub = f.name !== c.name;
        if (sub) rows.push(el('div', { class: 'g-ar-folder', role: 'presentation' }, Kit.icon('folder', 14), el('span', { text: f.name })));
        for (const r of list) {
          rows.push(el('button', { type: 'button', role: 'treeitem', class: `g-ar-item${sub ? ' is-sub' : ''}` + (c.id === (col() && col().id) && r.id === (req() && req().id) ? ' is-cur' : ''), 'aria-selected': String(r.id === st.req),
            onclick: () => { st.col = c.id; st.req = r.id; st.res = null; st.run = null; drawAll(); } },
          el('b', { class: `g-ar-m ${METHOD_TINT[r.method] || ''}`, text: r.method === 'DELETE' ? 'DEL' : r.method }), el('span', { text: r.name })));
        }
      }
    }
    put(tree, rows.length ? rows : el('p', { class: 'g-cap', text: st.v && st.v.collections.length ? 'Nothing matches that search.' : 'No collections yet. Use the menu to open one or paste a curl command.' }));
    const c = col();
    put(leftFoot, c && c.readOnly
      ? [el('p', { class: 'g-cap', text: 'The app\'s own collection is read only.' }), el('button', { type: 'button', class: 'g-btn is-tonal', onclick: copyCol }, Kit.icon('copy', 16), 'Make a copy')]
      : [el('p', { class: 'g-cap', text: st.v && st.v.sealed ? 'Saved on this PC. Secret values are sealed by the system\'s key store.' : 'Saved on this PC. This system has no key store, so secret values are not saved.' }),
        el('button', { type: 'button', class: 'g-btn is-tonal', disabled: !c, onclick: newRequest }, Kit.icon('plus', 16), 'New request')]);
  }

  async function copyCol() { const c = col(); if (!c) return; const id = await ask(api.copy(c.id), `Copied ${c.name}. The copy can be changed.`); if (id) { st.col = id; await refresh(); } }
  function newRequest() {
    const c = col(); if (!c || c.readOnly) return;
    const r = R.blankRequest();
    c.model.folders[c.model.folders.length - 1].requests.push(r);
    st.req = r.id; changed(); drawAll();
  }
  async function pasteCurl() {
    const text = await Kit.dialog({ title: 'Paste a curl command', body: (done) => {
      const t = el('textarea', { class: 'g-field g-ar-paste', rows: 6, 'aria-label': 'curl command', placeholder: "curl -X POST 'https://printer.local/api/jobs' -H 'Content-Type: application/json' -d '{\"file\":\"Hinge bracket\"}'", 'data-autofocus': '' });
      return [el('p', { class: 'g-cap', text: 'It becomes a request in Pasted requests. Form fields are named and left out.' }), t,
        el('div', { class: 'g-dialog-actions' }, el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(null) }, Kit.icon('x', 16), 'Cancel'),
          el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => done(t.value) }, Kit.icon('plus', 16), 'Add request'))];
    } });
    if (!text) return;
    const r = await ask(api.paste(text));
    if (r) { st.col = r.id; st.req = r.request; if (r.notes.length) Kit.toast(r.notes.join('. ')); await refresh(); }
  }
  function colMenu(e) {
    const c = col();
    Kit.menu(e.clientX, e.clientY, [
      { label: 'Open a collection file', icon: 'folder', run: async () => { const r = await ask(api.import()); if (r) { st.col = r.id; st.req = ''; if (r.notes.length) Kit.toast(`Opened. ${r.notes.join('. ')}.`); await refresh(); } } },
      { label: 'Paste a curl command', icon: 'terminal', run: pasteCurl },
      { label: 'New collection', icon: 'plus', run: async () => { const id = await ask(api.create('My requests')); if (id) { st.col = id; st.req = ''; await refresh(); } } },
      { sep: true },
      { label: 'Save as a collection file', icon: 'download', disabled: !c, run: async () => { const n = await ask(api.exportFile(c.id)); if (n) Kit.toast(`Saved ${n}. Secret values were left empty.`); } },
      { label: 'Make a copy', icon: 'copy', disabled: !c, run: copyCol },
      { label: 'Remove this collection', icon: 'trash', danger: true, disabled: !c || c.readOnly, run: async () => {
        const go = await Kit.confirmTwoKey({ title: `Remove ${c.name}?`, body: 'Its requests, scripts and collection variables go from this PC. Environments stay.', confirmLabel: 'Remove collection' });
        if (go) { await ask(api.remove(c.id), `Removed ${c.name}.`); st.col = ''; st.req = ''; refresh(); }
      } },
    ], { label: 'Collections' });
  }

  // ================= The request =================
  const TABS = [['params', 'Params'], ['auth', 'Auth'], ['headers', 'Headers'], ['body', 'Body'], ['scripts', 'Scripts']];
  function field(value, label, onInput, { mono = true, type = 'text', placeholder = '' } = {}) {
    const i = el('input', { class: 'g-field' + (mono ? ' g-ar-mono' : ''), 'aria-label': label, value: value || '', type, placeholder, disabled: !editable() });
    i.addEventListener('input', () => { onInput(i.value); changed(); });
    return i;
  }
  function pairRows(list, what, onDraw) {
    return [
      list.map((h, i) => el('div', { class: 'g-ar-pair' },
        what === 'header' ? (() => { const cb = el('input', { type: 'checkbox', role: 'switch', 'aria-label': `Send ${h.key || 'this header'}`, checked: !h.disabled, disabled: !editable() }); cb.addEventListener('change', () => { h.disabled = !cb.checked; changed(); }); return el('span', { class: 'g-switch is-small' }, cb, el('span')); })() : null,
        field(h.key, `${what} name`, (v) => { h.key = v; if (onDraw) onDraw(); }),
        field(h.value, `${what} value`, (v) => { h.value = v; if (onDraw) onDraw(); }),
        el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': `Remove ${h.key || what}`, disabled: !editable(), onclick: () => { list.splice(i, 1); if (onDraw) onDraw(); changed(); drawReq(); } }, Kit.icon('x', 15)))),
      editable() ? el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: () => { list.push({ key: '', value: '' }); if (onDraw) onDraw(); drawReq(); } }, Kit.icon('plus', 15), what === 'header' ? 'Add a header' : 'Add a parameter') : null,
    ];
  }
  function varRows(names) {
    const s = scopes();
    const sec = secretKeys();
    return names.map((n) => {
      const scope = A.SCOPES.find((k) => s[k][n] !== undefined);
      const v = scope ? s[scope][n] : undefined;
      return el('div', { class: 'g-ar-kv' + (scope ? '' : ' is-missing') }, el('code', { text: n }), el('span', { text: v === undefined ? 'No value yet' : sec.has(n) ? 'secret, hidden' : v || '(empty)' }), el('em', { text: scope ? A.SCOPE_NAME[scope] : 'Missing' }));
    });
  }
  function drawReq() {
    const r = req();
    const c = col();
    if (!r) { put(reqBox, el('div', { class: 'g-ar-empty' }, Kit.icon('globe', 34), el('h2', { text: 'Pick a request' }), el('p', { class: 'g-cap', text: 'Open a collection from the menu, or paste a curl command.' }))); return; }
    const method = el('select', { 'aria-label': 'Method', disabled: !editable() }, R.METHODS.map((m) => el('option', { value: m, selected: m === r.method, text: m })));
    method.addEventListener('change', () => { r.method = method.value; changed(); drawTree(); drawRun(); });
    const url = field(r.url, 'Address', (v) => { r.url = v; drawRun(); }, { placeholder: '{{base_url}}/printers/{{printer_id}}' });
    url.classList.add('g-ar-url');
    const send = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, disabled: st.sending || st.running, onclick: sendNow }, Kit.icon(st.sending ? 'refresh' : 'arrow', 16), st.sending ? 'Sending' : 'Send');
    let panel;
    if (st.tab === 'params') {
      const rows = A.queryRows(r.url);
      const sync = () => { r.url = A.withQuery(r.url, rows); url.value = r.url; drawRun(); };
      panel = [el('p', { class: 'g-ar-kick', text: 'Query' }), rows.length || editable() ? pairRows(rows, 'parameter', sync) : el('p', { class: 'g-cap', text: 'No query parameters.' }),
        el('p', { class: 'g-ar-kick', text: 'Variables in this request' }),
        (() => { const names = A.usedNames([r.url, ...r.headers.map((h) => h.key + h.value), r.body.raw, JSON.stringify(r.auth || c.model.auth || {})].join(' ')); return names.length ? varRows(names) : el('p', { class: 'g-cap', text: 'This request uses no {{variables}}.' }); })()];
    } else if (st.tab === 'auth') {
      const a = r.auth;
      const kind = a ? a.type : 'inherit';
      const pick = el('select', { 'aria-label': 'Sign-in', disabled: !editable() }, [['inherit', c.model.auth ? `The collection's (${c.model.auth.type})` : 'The collection\'s (none)'], ['none', 'None'], ['bearer', 'Bearer token'], ['apikey', 'API key'], ['basic', 'User name and password']]
        .map(([v, t]) => el('option', { value: v, selected: v === kind, text: t })));
      pick.addEventListener('change', () => {
        const v = pick.value;
        r.auth = v === 'inherit' ? null : v === 'none' ? { type: 'none' } : v === 'bearer' ? { type: 'bearer', token: '' } : v === 'apikey' ? { type: 'apikey', key: 'x-api-key', value: '', in: 'header' } : { type: 'basic', username: '', password: '' };
        changed(); drawReq();
      });
      const fields = !a ? [] : a.type === 'bearer' ? [el('label', { class: 'g-ar-lab' }, 'Token', field(a.token, 'Token', (v) => { a.token = v; }, { type: 'password', placeholder: '{{printer_token}}' }))]
        : a.type === 'apikey' ? [el('label', { class: 'g-ar-lab' }, 'Key name', field(a.key, 'Key name', (v) => { a.key = v; })), el('label', { class: 'g-ar-lab' }, 'Value', field(a.value, 'Key value', (v) => { a.value = v; }, { type: 'password' }))]
          : a.type === 'basic' ? [el('label', { class: 'g-ar-lab' }, 'User name', field(a.username, 'User name', (v) => { a.username = v; })), el('label', { class: 'g-ar-lab' }, 'Password', field(a.password, 'Password', (v) => { a.password = v; }, { type: 'password' }))] : [];
      panel = [pick, fields, el('p', { class: 'g-cap', text: 'Put a {{variable}} here instead of the secret itself, so the secret stays in the environment, sealed.' })];
    } else if (st.tab === 'headers') {
      panel = r.headers.length || editable() ? pairRows(r.headers, 'header', drawRun) : el('p', { class: 'g-cap', text: 'No headers of its own. The sign-in adds its own when it is sent.' });
    } else if (st.tab === 'body') {
      const mode = r.body.mode === 'raw' ? 'raw' : 'none';
      const ta = el('textarea', { class: 'g-field g-ar-mono g-ar-text', rows: 8, 'aria-label': 'Body', disabled: !editable() || mode === 'none' }, r.body.raw || '');
      ta.value = r.body.raw || '';
      ta.addEventListener('input', () => { r.body.raw = ta.value; changed(); drawRun(); });
      panel = [seg('Body', [['none', 'None'], ['raw', 'Text or JSON']], mode, (v) => { if (!editable()) return; r.body = { mode: v, raw: r.body.raw || '' }; changed(); drawReq(); }), ta];
    } else {
      const sc = c.scripts[r.id] || (c.scripts[r.id] = { pre: '', test: '' });
      const box = (k, label, ph) => { const t = el('textarea', { class: 'g-field g-ar-mono g-ar-text', rows: 5, 'aria-label': label, placeholder: ph, disabled: !editable() }); t.value = sc[k] || ''; t.addEventListener('input', () => { sc[k] = t.value; changed(); }); return el('label', { class: 'g-ar-lab is-col' }, label, t); };
      panel = [box('pre', 'Before it is sent', "pm.environment.set('stamp', String(Date.now()));"), box('test', 'After the answer', "pm.test('status is 200', () => pm.response.to.have.status(200));"),
        el('p', { class: 'g-cap', text: 'Scripts run in a locked-down process: no files, no programs, one second each.' })];
    }
    put(reqBox,
      el('div', { class: 'g-ar-line' }, method, url, send),
      el('div', { class: 'g-seg g-ar-tabs', role: 'tablist', 'aria-label': 'Request parts' }, TABS.map(([k, t]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(st.tab === k), 'aria-pressed': String(st.tab === k), onclick: () => { st.tab = k; drawReq(); } }, st.tab === k ? Kit.icon('check', 14) : null, t))),
      el('div', { class: 'g-ar-panel', role: 'tabpanel' }, panel));
    Kit.enhance(reqBox);
  }

  // ================= The response =================
  function drawRes() {
    const head = (kids) => el('div', { class: 'g-ar-row' }, el('h2', { text: st.run ? 'Run results' : 'Response' }), el('div', { class: 'g-ar-chips' }, kids));
    if (st.run) {
      const s = st.run;
      put(resBox, head([el('span', { class: 'g-chip ' + (s.failed || s.failedRequests ? 'is-bad' : 'is-ok') }, el('span', { class: 'g-ar-dot' }), `${s.passed} passed, ${s.failed} failed`), el('span', { class: 'g-chip', text: `${s.requests} sent` }), el('span', { class: 'g-chip', text: `${s.ms} ms` })]),
        st.running ? el('div', { class: 'g-ar-prog' }, el('i', { style: { width: `${Math.round((s.requests / Math.max(1, s.total)) * 100)}%` } })) : null,
        el('ol', { class: 'g-ar-results' }, s.results.map((r) => el('li', { class: r.error || r.code >= 400 || r.tests.some((t) => !t.ok) ? 'is-bad' : 'is-ok' },
          el('span', { class: 'g-ar-it', text: `#${r.iteration}` }), el('b', { class: `g-ar-m ${METHOD_TINT[r.method] || ''}`, text: r.method }), el('strong', { text: r.name }),
          el('span', { class: 'g-ar-code', text: r.error ? 'Not sent' : String(r.code) }), el('span', { class: 'g-cap', text: r.error ? mask(r.error) : `${r.ms} ms` }),
          r.tests.length ? el('ul', { class: 'g-ar-tests' }, r.tests.map((t) => el('li', { class: t.ok ? 'is-ok' : 'is-bad' }, Kit.icon(t.ok ? 'check' : 'x', 13), t.name, t.ok ? null : el('em', { text: mask(t.error) })))) : null))),
        el('p', { class: 'g-cap g-ar-note', text: s.stopped ? 'Stopped before the end.' : st.running ? 'Running.' : 'Variables the scripts set are kept in their scope.' }));
      return;
    }
    const r = st.res;
    if (!r) { put(resBox, head([]), el('div', { class: 'g-ar-body is-empty' }, el('p', { class: 'g-cap', text: 'Press Send to see the answer here.' })), el('p', { class: 'g-cap g-ar-note', text: 'Secret values show as their variable names here, in exports and in logs.' })); return; }
    const ctype = (r.headers || []).find(([k]) => /^content-type$/i.test(k));
    put(resBox,
      head(r.error ? [el('span', { class: 'g-chip is-bad' }, el('span', { class: 'g-ar-dot' }), 'Not sent')] : [
        el('span', { class: 'g-chip ' + (r.code < 400 ? 'is-ok' : 'is-bad') }, el('span', { class: 'g-ar-dot' }), `${r.code} ${r.status || ''}`.trim()),
        el('span', { class: 'g-chip', text: `${r.ms} ms` }), el('span', { class: 'g-chip', text: A.sizeText(r.size) }), el('span', { class: 'g-chip', text: r.place })]),
      r.error ? el('div', { class: 'g-ar-body is-empty' }, Kit.icon('warn', 22), el('p', { text: mask(r.error) }))
        : el('pre', { class: 'g-ar-body', tabindex: '0', 'aria-label': 'Response body', text: mask(A.prettyBody(r.text, ctype && ctype[1])) + (r.truncated ? '\n\n(cut at 4 MB)' : '') }),
      r.tests && r.tests.length ? el('ul', { class: 'g-ar-tests is-wide' }, r.tests.map((t) => el('li', { class: t.ok ? 'is-ok' : 'is-bad' }, Kit.icon(t.ok ? 'check' : 'x', 13), t.name, t.ok ? null : el('em', { text: mask(t.error) })))) : null,
      r.logs && r.logs.length ? el('pre', { class: 'g-ar-log', text: mask(r.logs.join('\n')) }) : null,
      el('p', { class: 'g-cap g-ar-note', text: 'Secret values show as their variable names here, in exports and in logs.' }));
  }

  const sendVia = (r) => call(api.send(r, { runOn: st.runOn, host: st.host }));
  const scriptVia = (j) => call(api.script(j));
  async function sendNow() {
    const r = req(); const c = col();
    if (!r || st.sending) return;
    st.sending = true; st.run = null; drawReq();
    const vars = scopes();
    try {
      const one = await A.runOne({ R, req: r, scripts: c.scripts[r.id], model: c.model, vars, send: sendVia, script: scriptVia });
      st.res = one.response ? { ...one.response, tests: one.tests, logs: one.logs, error: '' } : { error: one.error, tests: one.tests, logs: one.logs };
      if (one.response && one.error) Kit.toast(mask(one.error), { error: true });
      await saveVars(vars);
    } catch (e) { st.res = { error: e.message }; }
    st.sending = false;
    drawAll();
  }
  async function runAll() {
    const c = col();
    if (!c || st.running) return;
    if (st.running) return;
    const requests = allReqs(c).map((r) => ({ req: r, scripts: c.scripts[r.id] }));
    st.running = true; st.stop = false;
    st.run = { results: [], requests: 0, passed: 0, failed: 0, failedRequests: 0, ms: 0, total: requests.length * st.iterations };
    drawAll();
    const vars = scopes();
    const s = await A.runCollection({ R, requests, model: c.model, vars, send: sendVia, script: scriptVia, iterations: st.iterations, stop: () => st.stop,
      onStep: (one) => {
        const r = st.run; r.results.push(one); r.requests++; r.ms += one.ms || 0;
        r.passed += one.tests.filter((t) => t.ok).length; r.failed += one.tests.filter((t) => !t.ok).length; if (one.error || one.code >= 400) r.failedRequests++;
        drawRes();
      } }).catch((e) => ({ results: st.run.results, requests: st.run.requests, passed: st.run.passed, failed: st.run.failed, failedRequests: 1, ms: st.run.ms, stopped: true, error: e.message }));
    st.run = { ...s, total: st.run.total };
    st.running = false;
    await saveVars(vars);
    Kit.toast(`${s.requests} requests, ${s.passed} tests passed, ${s.failed} failed.`, { error: s.failed > 0 });
    drawAll();
  }

  // ================= Environment =================
  const envFind = Kit.search({ label: 'Search the variables', placeholder: 'Search variables', onChange: () => drawEnv() });
  function drawEnv() {
    const e = env();
    const pick = el('select', { 'aria-label': 'Environment' }, [el('option', { value: '', selected: !e, text: 'No environment' }), ...(st.v ? st.v.envs : []).map((x) => el('option', { value: x.id, selected: e && x.id === e.id, text: x.name }))]);
    pick.addEventListener('change', async () => { st.v.current = pick.value; await saveEnvs(); drawAll(); });
    const m = envFind.matcher();
    const c = col();
    const sec = secretKeys();
    const rows = [
      ...(e ? e.values.map((v) => ['environment', v]) : []),
      ...(c ? c.model.variables.map((v) => ['collection', v]) : []),
      ...(st.v ? st.v.globals.map((v) => ['globals', v]) : []),
    ].filter(([, v]) => m.test(`${v.key} ${sec.has(v.key) ? '' : v.value}`));
    const canEdit = (scope) => scope !== 'collection' || editable();
    put(envBox,
      el('div', { class: 'g-ar-row' }, el('h2', { text: 'Environment' }), el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'More for environments', onclick: envMenu }, Kit.icon('more', 18))),
      pick, envFind.el,
      el('div', { class: 'g-ar-vars' }, rows.length ? rows.map(([scope, v]) => {
        const input = el('input', { class: 'g-ar-vin g-ar-mono', 'aria-label': `Value of ${v.key}`, type: sec.has(v.key) ? 'password' : 'text', value: v.value, placeholder: sec.has(v.key) ? 'secret, hidden' : '(empty)', disabled: !canEdit(scope) });
        input.addEventListener('change', async () => { v.value = input.value; if (scope === 'collection') changed(); else await saveEnvs(); drawReq(); drawRun(); });
        return el('div', { class: 'g-ar-kv' }, el('code', { text: v.key }), input, el('em', { text: A.SCOPE_NAME[scope] }));
      }) : el('p', { class: 'g-cap', text: 'No variables yet.' })),
      el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: addVar }, Kit.icon('plus', 15), e ? `Add a variable to ${e.name}` : 'Add a global variable'));
    Kit.enhance(envBox);
  }
  async function addVar() {
    const key = await Kit.dialog({ title: 'New variable', body: (done) => {
      const i = el('input', { class: 'g-field g-ar-mono', 'aria-label': 'Variable name', placeholder: 'printer_id', 'data-autofocus': '' });
      i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') done(i.value); });
      return [el('p', { class: 'g-cap', text: 'Letters, digits, dots, dashes and underscores. Names with token, key, password or secret in them are sealed.' }), i,
        el('div', { class: 'g-dialog-actions' }, el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(null) }, Kit.icon('x', 16), 'Cancel'), el('button', { type: 'button', class: 'g-btn is-filled', onclick: () => done(i.value) }, Kit.icon('plus', 16), 'Add'))];
    } });
    const k = String(key || '').trim();
    if (!k) return;
    if (!/^[\w.-]{1,64}$/.test(k)) { Kit.toast('Use letters, digits, dots, dashes and underscores only.', { error: true }); return; }
    const e = env();
    (e ? e.values : st.v.globals).push({ key: k, value: '' });
    await saveEnvs(); drawAll();
  }
  function envMenu(ev) {
    const e = env();
    Kit.menu(ev.clientX, ev.clientY, [
      { label: 'New environment', icon: 'plus', run: async () => {
        const name = await Kit.dialog({ title: 'New environment', body: (done) => { const i = el('input', { class: 'g-field', 'aria-label': 'Environment name', placeholder: 'Workshop LAN', 'data-autofocus': '' }); i.addEventListener('keydown', (k) => { if (k.key === 'Enter') done(i.value); }); return [i, el('div', { class: 'g-dialog-actions' }, el('button', { type: 'button', class: 'g-btn is-filled', onclick: () => done(i.value) }, Kit.icon('plus', 16), 'Make it'))]; } });
        if (!String(name || '').trim()) return;
        const id = 'env-' + Date.now().toString(36);
        st.v.envs.push({ id, name: String(name).trim().slice(0, 60), values: [] }); st.v.current = id; await saveEnvs(); drawAll();
      } },
      { label: 'Remove this environment', icon: 'trash', danger: true, disabled: !e, run: async () => {
        const go = await Kit.confirmTwoKey({ title: `Remove ${e.name}?`, body: 'Its variables go, sealed secrets too. Collections stay.', confirmLabel: 'Remove environment' });
        if (go) { st.v.envs = st.v.envs.filter((x) => x.id !== e.id); st.v.current = ''; await saveEnvs(); drawAll(); }
      } },
    ], { label: 'Environments' });
  }

  // ================= Run on, the command, the runner =================
  const PLACES = { pc: 'Runs here, from this app. Scripts run locked down and cannot touch files.', docker: 'Runs curl in a small throwaway container on this PC\'s Docker.', ssh: 'Runs curl on another machine over SSH, with your SSH keys. Good for printers only that network can reach.' };
  function drawRun() {
    const r = req(); const c = col();
    let cmd = '';
    if (r && c) {
      const fmt = R.FORMATS.find((f) => f.id === st.format) || R.FORMATS[0];
      const res = R.resolve(r, { ...c.model, variables: A.merged(scopes()) });
      cmd = fmt.write({ ...res, method: res.method }, { hideSecrets: true });
    }
    const fmtPick = el('select', { 'aria-label': 'Command format' }, R.FORMATS.map((f) => el('option', { value: f.id, selected: f.id === st.format, text: f.id === 'curl' ? 'cURL' : f.name })));
    fmtPick.addEventListener('change', () => { st.format = fmtPick.value; drawRun(); });
    const host = st.runOn === 'ssh' ? (() => { const i = el('input', { class: 'g-field g-ar-mono', 'aria-label': 'SSH machine', placeholder: 'pi@workshop.local', value: st.host }); i.addEventListener('input', () => { st.host = i.value.trim(); }); return i; })() : null;
    const n = allReqs(c).length;
    put(runBox,
      el('h2', { text: 'Run on' }),
      seg('Run on', [['pc', 'This PC'], ['docker', 'Docker'], ['ssh', 'SSH host']], st.runOn, (v) => { st.runOn = v; drawRun(); }, 'g-ar-on'),
      el('p', { class: 'g-cap', text: PLACES[st.runOn] }), host,
      el('div', { class: 'g-ar-fmt' }, fmtPick,
        el('div', { class: 'g-ar-step', role: 'group', 'aria-label': 'Rounds' }, el('button', { type: 'button', class: 'g-btn is-icon', 'aria-label': 'Fewer rounds', disabled: st.iterations <= 1 || st.running, onclick: () => { st.iterations--; drawRun(); } }, Kit.icon('minus', 15)),
          el('output', { text: `${st.iterations}x` }), el('button', { type: 'button', class: 'g-btn is-icon', 'aria-label': 'More rounds', disabled: st.iterations >= 50 || st.running, onclick: () => { st.iterations++; drawRun(); } }, Kit.icon('plus', 15)))),
      el('div', { class: 'g-ar-cmd' }, el('pre', { tabindex: '0', 'aria-label': 'The request as a command', text: cmd || 'Pick a request.' }),
        el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'Copy the command', disabled: !cmd, onclick: () => { navigator.clipboard.writeText(cmd); Kit.toast('Copied. Secret values were hidden.'); } }, Kit.icon('copy', 16))),
      el('div', { class: 'g-ar-runrow' },
        st.running
          ? el('button', { type: 'button', class: 'g-btn is-tonal g-ar-go', onclick: () => { st.stop = true; } }, Kit.icon('stop', 16), 'Stop the run')
          : el('button', { type: 'button', class: 'g-btn is-filled g-ar-go', dataset: { g: 'cta' }, disabled: !n || st.sending, onclick: runAll }, Kit.icon('play', 16), `Run collection, ${st.iterations} ${st.iterations === 1 ? 'iteration' : 'iterations'}`)));
    Kit.enhance(runBox);
  }

  function drawAll() { drawTree(); drawReq(); drawRes(); drawEnv(); drawRun(); }
  async function refresh() {
    const v = await ask(api.list());
    if (!v) return;
    st.v = v; st.loaded = true;
    if (!col()) st.col = v.collections[0] ? v.collections[0].id : '';
    if (!st.col && v.collections[0]) st.col = v.collections[0].id;
    const c = col();
    if (c && !allReqs(c).some((r) => r.id === st.req)) st.req = allReqs(c)[0] ? allReqs(c)[0].id : '';
    drawAll();
  }
  new MutationObserver(() => { if (!root.hidden && !st.loaded) refresh(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] });

  ui.apiRunner = {
    state: () => st, refresh, send: sendNow, run: runAll,
    pick: (colName, reqName) => { const c = st.v.collections.find((x) => x.name === colName); if (!c) return false; st.col = c.id; const r = allReqs(c).find((x) => x.name === reqName); st.req = r ? r.id : ''; st.res = null; st.run = null; drawAll(); return !!r; },
    tab: (t) => { st.tab = t; drawReq(); },
    place: (p, host) => { st.runOn = p; if (host !== undefined) st.host = host; drawRun(); },
    iterations: (n) => { st.iterations = n; drawRun(); },
  };
  ui.addCommand && ui.addCommand({ label: 'API runner', icon: 'globe', run: () => ui.showWorkspace('api') });
})();

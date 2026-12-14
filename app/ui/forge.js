// Publish to a forge: share this project's printer, process and Ink profiles as a repository on
// GitHub, GitLab, Codeberg or a Forgejo server. Accounts on the left (several can be signed in, one is
// active), the publish on the right: account, owner, name, visibility and the route, Fork or Copy and
// push. Tokens never reach this page; the main side reads them from the key store.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const forge = window.bsg && window.bsg.forge;
  const root = document.getElementById('ws-forge');
  if (!root || !forge) return;
  root.classList.add('g-fg');

  const st = { v: null, sel: '', account: '', owner: '', name: 'bsg-printer-profiles', vis: 'private', route: 'copy', upstream: '',
    files: { count: 0, bytes: 0 }, check: null, busy: false, steps: [], result: null, error: '', spin: false, typed: false };
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const kb = (n) => (n < 1024 ? `${n} bytes` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const accs = () => (st.v ? st.v.accounts : []);
  const acc = () => accs().find((a) => a.id === st.account) || accs().find((a) => a.active) || accs()[0] || null;
  const picked = () => accs().find((a) => a.id === st.sel) || null;
  const TINTS = ['#0b7a3e', '#6a3fd1', '#c2410c', '#0e7490', '#b4236b', '#4d7c0f'];
  const tint = (a) => TINTS[[...a.host + a.user].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length];
  const ini = (a) => a.user.split(/[-_.]/).map((p) => p[0] || '').join('').slice(0, 2).toUpperCase() || '?';
  const projectName = () => { const t = (document.getElementById('project-name')?.textContent || '').trim(); return t && t !== 'No model open' ? t : 'This project'; };
  const profiles = () => ({ project: projectName(), ...((ui.preparePanel && ui.preparePanel.profiles && ui.preparePanel.profiles()) || {}) });

  // ================= Accounts =================
  const left = el('section', { class: 'g-glass g-fg-card g-fg-left', dataset: { g: 'card' } });
  const right = el('section', { class: 'g-glass g-fg-card g-fg-right', dataset: { g: 'card' } });
  root.append(el('div', { class: 'g-fg-cols' }, left, right));

  const refreshBtn = el('button', { type: 'button', class: 'g-btn is-icon is-text g-fg-refresh', 'aria-label': 'Refresh accounts', title: 'Read each account\'s groups again', onclick: () => refresh() }, Kit.icon('refresh', 20));
  const find = Kit.search({ label: 'Search accounts', placeholder: 'Search accounts', onChange: () => drawList() });
  const list = el('div', { class: 'g-fg-list', role: 'listbox', 'aria-label': 'Signed-in accounts' });
  const setBtn = el('button', { type: 'button', class: 'g-btn is-tonal g-fg-set', onclick: () => setActive() }, Kit.icon('check', 16), 'Set active');
  const outBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => signOut() }, Kit.icon('user', 16), 'Sign out');
  const keyLine = el('div', { class: 'g-fg-mono' });
  const keyHead = el('strong');
  left.append(
    el('div', { class: 'g-fg-head' }, el('div', { class: 'g-fg-titles' }, el('h2', { text: 'Accounts' }), el('div', { class: 'g-cap', text: 'Several can be signed in at once' })), refreshBtn),
    find.el, list,
    el('div', { class: 'g-fg-row' }, setBtn, outBtn, el('span', { class: 'g-spacer' }),
      el('button', { type: 'button', class: 'g-btn is-text', onclick: () => addAccount() }, Kit.icon('plus', 16), 'Add account')),
    el('div', { class: 'g-fg-info' }, el('span', { class: 'g-fg-info-ic' }, Kit.icon('key', 20)),
      el('div', { class: 'g-fg-info-text' }, keyHead, keyLine, el('div', { class: 'g-cap', text: 'Never in settings, a database or an export.' }))));

  function drawList() {
    const m = find.matcher();
    const rows = accs().filter((a) => m.test(`${a.user} ${a.host} ${a.label}`));
    put(list, rows.length ? rows.map((a, i) => el('button', { type: 'button', role: 'option', class: 'g-fg-acc' + (a.id === st.sel ? ' is-sel' : ''), 'aria-selected': String(a.id === st.sel),
      style: { animationDelay: `${i * 60}ms` }, onclick: () => { st.sel = a.id; drawAccounts(); } },
    el('span', { class: 'g-fg-av', style: { background: tint(a) }, text: ini(a) }),
    el('span', { class: 'g-fg-acc-text' }, el('span', { class: 'g-fg-user', text: a.user }), el('span', { class: 'g-cap', text: a.host === 'github.com' || a.host === 'gitlab.com' || a.host === 'codeberg.org' ? a.host : `${a.host}, ${a.label}` })),
    el('span', { class: 'g-fg-badge' + (a.active ? ' is-active' : ''), text: a.active ? 'Active' : 'Signed in' })))
      : el('p', { class: 'g-cap g-fg-empty', text: accs().length ? 'No account matches this search.' : 'No accounts yet. Add one with a personal access token from GitHub, GitLab, Codeberg or your own Forgejo server.' }));
  }
  function drawAccounts() {
    if (!picked()) st.sel = (accs().find((a) => a.active) || accs()[0] || {}).id || '';
    drawList();
    const p = picked();
    setBtn.disabled = !p || p.active;
    outBtn.disabled = !p;
    keyHead.textContent = st.v && !st.v.sealed ? 'This PC has no key store, so no token can be kept' : 'Tokens live only in the Windows key store';
    keyLine.textContent = p ? p.key : 'bambu-studio-glass/forge/<host>/<user>';
    keyLine.title = keyLine.textContent;
  }

  async function load() {
    try { st.v = await call(forge.list()); } catch (e) { Kit.toast(e.message, { error: true }); st.v = { accounts: [], sealed: false, history: [] }; }
    if (!acc() || !accs().some((a) => a.id === st.account)) st.account = (accs().find((a) => a.active) || accs()[0] || {}).id || '';
    drawAll();
  }
  async function refresh() {
    if (st.spin) return;
    st.spin = true; refreshBtn.classList.add('is-spin');
    try {
      const v = await call(forge.refresh());
      st.v = v;
      Kit.toast(v.failed && v.failed.length ? `Some accounts could not be read: ${v.failed.join('; ')}` : 'Accounts read again.', { error: !!(v.failed && v.failed.length) });
    } catch (e) { Kit.toast(e.message, { error: true }); }
    st.spin = false; refreshBtn.classList.remove('is-spin');
    drawAll();
  }
  async function setActive() {
    const p = picked();
    if (!p) return;
    try { st.v = await call(forge.setActive(p.id)); st.account = p.id; st.owner = ''; Kit.toast(`${p.user} on ${p.host} is now the active account.`); } catch (e) { Kit.toast(e.message, { error: true }); }
    drawAll();
  }
  async function signOut() {
    const p = picked();
    if (!p) return;
    try { st.v = await call(forge.signOut(p.id)); st.sel = ''; if (st.account === p.id) { st.account = ''; st.owner = ''; } Kit.toast('Signed out. Its token was removed from the key store.'); } catch (e) { Kit.toast(e.message, { error: true }); }
    if (!accs().some((a) => a.id === st.account)) st.account = (accs().find((a) => a.active) || accs()[0] || {}).id || '';
    drawAll();
  }

  // Sign in with a personal access token. The token goes straight to the main side, which checks it
  // with the forge, seals it and keeps only the account's name and groups.
  const HELP = {
    github: 'Make a token at github.com under Settings, Developer settings. A classic token needs the repo scope; a fine-grained one needs Administration and Contents set to write.',
    gitlab: 'Make a token under Preferences, Access tokens with the api scope.',
    forgejo: 'Make a token under Settings, Applications with write access to repositories and read access to the user and organisations.',
  };
  async function addAccount(draft = { kind: 'github', host: '', error: '' }) {
    let kind = draft.kind;
    const host = el('input', { type: 'text', value: draft.host || '', placeholder: 'gitlab.com', spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Server' });
    const token = el('input', { type: 'password', placeholder: 'Paste the token', autocomplete: 'off', 'aria-label': 'Personal access token', dataset: { autofocus: '1' } });
    const hostRow = el('label', { class: 'g-fg-field' }, el('span', { class: 'g-fg-lab', text: 'Server' }), host);
    const help = el('p', { class: 'g-cap' });
    const kinds = el('div', { class: 'g-seg g-fg-seg', role: 'group', 'aria-label': 'Forge' });
    const drawKind = () => {
      put(kinds, [['github', 'GitHub'], ['gitlab', 'GitLab'], ['forgejo', 'Codeberg or Forgejo']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(kind === v), onclick: () => { kind = v; drawKind(); } }, kind === v ? Kit.icon('check', 14) : null, t)));
      hostRow.hidden = kind === 'github';
      host.placeholder = kind === 'gitlab' ? 'gitlab.com' : 'codeberg.org';
      help.textContent = HELP[kind];
    };
    drawKind();
    const go = await Kit.dialog({ title: 'Add a forge account', body: [kinds, hostRow,
      el('label', { class: 'g-fg-field' }, el('span', { class: 'g-fg-lab', text: 'Personal access token' }), token), help,
      draft.error ? el('p', { class: 'g-fg-err', role: 'alert', text: draft.error }) : null,
      el('p', { class: 'g-cap', text: 'The token is checked with the forge, then sealed in the Windows key store. It is never shown again.' })].filter(Boolean),
    actions: [{ label: 'Cancel', value: false }, { label: 'Sign in', value: true, kind: 'filled', cta: true, icon: 'key' }] });
    if (!go) return;
    const h = kind === 'github' ? 'github.com' : host.value.trim() || (kind === 'gitlab' ? 'gitlab.com' : 'codeberg.org');
    try {
      const v = await call(forge.add({ kind, host: h, token: token.value }));
      st.v = v; st.sel = v.added.id;
      if (!st.account) st.account = v.added.id;
      Kit.toast(`Signed in as ${v.added.user} on ${v.added.host}.`);
      drawAll();
    } catch (e) { addAccount({ kind, host: kind === 'github' ? '' : host.value, error: e.message }); }
  }

  // ================= Publish =================
  const acctSel = el('select', { 'aria-label': 'Account' });
  const ownerSel = el('select', { 'aria-label': 'Owner' });
  const nameIn = el('input', { type: 'text', value: st.name, spellcheck: 'false', autocomplete: 'off', 'aria-label': 'Repository name' });
  const nameNote = el('div', { class: 'g-fg-note', 'aria-live': 'polite' });
  const visBox = el('div', { class: 'g-seg g-fg-vis', role: 'group', 'aria-label': 'Visibility' });
  const forkBtn = el('button', { type: 'button', class: 'g-fg-route', onclick: () => pickRoute('fork') });
  const copyBtn = el('button', { type: 'button', class: 'g-fg-route', onclick: () => pickRoute('copy') });
  const upIn = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: 'owner/name', 'aria-label': 'Repository to fork' });
  const upRow = el('label', { class: 'g-fg-field g-fg-up' }, el('span', { class: 'g-fg-lab', text: 'Repository to fork' }), upIn);
  const stepsBox = el('div', { class: 'g-fg-steps', 'aria-live': 'polite' });
  const resultBox = el('div', { class: 'g-fg-resultslot' });
  const footNote = el('span', { class: 'g-cap' });
  const pubBtn = el('button', { type: 'button', class: 'g-btn is-filled g-fg-pub', dataset: { g: 'cta' }, onclick: () => publish() }, Kit.icon('upload', 18), el('span', { text: 'Publish' }));
  const field = (labelText, control, cls = '') => el('div', { class: `g-fg-field ${cls}` }, el('span', { class: 'g-fg-lab', text: labelText }), control);
  right.append(
    el('div', { class: 'g-fg-hero' }, el('span', { class: 'g-fg-tile' }, Kit.icon('branch', 26)),
      el('div', { class: 'g-fg-titles' }, el('h2', { text: 'Publish to a forge' }), el('div', { class: 'g-cap', text: 'Share this project\'s printer and Ink profiles as a repository' }))),
    el('div', { class: 'g-fg-pair' }, field('Account', acctSel), field('Owner', ownerSel)),
    el('div', { class: 'g-fg-pair' }, el('div', { class: 'g-fg-field g-fg-grow' }, el('span', { class: 'g-fg-lab', text: 'Repository name' }), nameIn, nameNote), field('Visibility', visBox, 'g-fg-visfield')),
    el('div', { class: 'g-fg-lab', text: 'Route' }),
    el('div', { class: 'g-fg-routes' }, forkBtn, copyBtn),
    upRow, stepsBox, el('div', { class: 'g-spacer-v' }), resultBox,
    el('div', { class: 'g-fg-foot' }, footNote, el('span', { class: 'g-spacer' }), pubBtn));
  Kit.dropdown(acctSel);
  Kit.dropdown(ownerSel);
  acctSel.addEventListener('change', () => { st.account = acctSel.value; st.owner = ''; reset(); drawPublish(); checkSoon(); });
  ownerSel.addEventListener('change', () => { st.owner = ownerSel.value; reset(); checkSoon(); });
  nameIn.addEventListener('input', () => { st.name = nameIn.value.trim(); reset(); checkSoon(); });
  upIn.addEventListener('input', () => { st.upstream = upIn.value.trim(); reset(); drawRoutes(); });

  function reset() { if (!st.busy && (st.result || st.steps.length)) { st.result = null; st.steps = []; st.error = ''; drawProgress(); drawFoot(); } }
  function pickRoute(r) { if (st.busy) return; st.route = r; reset(); drawRoutes(); drawFoot(); if (r === 'fork') upIn.focus(); }
  function drawRoutes() {
    const a = acc();
    const own = st.owner || (a && a.user) || 'the owner';
    const up = st.upstream || 'a repository';
    for (const [b, r, title, cap] of [
      [forkBtn, 'fork', 'Fork', a ? `Forks ${up} into ${own}, then pushes the profiles on top.` : 'Sign in to an account first.'],
      [copyBtn, 'copy', 'Copy and push', 'Creates a new repository and pushes a copy. Works on every provider.']]) {
      b.setAttribute('aria-pressed', String(st.route === r));
      b.disabled = !a || st.busy;
      put(b, el('span', { class: 'g-fg-route-top' }, Kit.icon(r === 'fork' ? 'branch' : 'upload', 18), el('strong', { text: title }), st.route === r ? el('span', { class: 'g-fg-route-ck' }, Kit.icon('check', 14)) : null),
        el('span', { class: 'g-cap', text: cap }));
    }
    upRow.hidden = st.route !== 'fork';
    upIn.placeholder = a ? `owner/name on ${a.host}` : 'owner/name';
  }
  function drawVis() {
    put(visBox, [['private', 'Private', 'lock'], ['public', 'Public', 'globe']].map(([v, t, ic]) => el('button', { type: 'button', 'aria-pressed': String(st.vis === v), disabled: st.busy,
      onclick: () => { st.vis = v; reset(); drawVis(); } }, Kit.icon(st.vis === v ? 'check' : ic, 14), t)));
  }
  function drawPublish() {
    const a = acc();
    put(acctSel, accs().length ? accs().map((x) => el('option', { value: x.id, text: `${x.user} on ${x.host}`, selected: a && x.id === a.id })) : el('option', { value: '', text: 'No account signed in' }));
    acctSel.disabled = !accs().length || st.busy;
    const owners = a ? a.owners : [];
    if (!owners.some((o) => o.name === st.owner)) st.owner = owners[0] ? owners[0].name : '';
    put(ownerSel, owners.length ? owners.map((o) => el('option', { value: o.name, text: o.kind === 'org' ? `${o.name} (group)` : o.name, selected: o.name === st.owner })) : el('option', { value: '', text: 'Pick an account first' }));
    ownerSel.disabled = !owners.length || st.busy;
    nameIn.disabled = st.busy;
    drawVis(); drawRoutes(); drawNameNote(); drawProgress(); drawFoot();
  }

  // Whether the name can be used, checked a moment after the last key.
  let checkTimer = 0;
  let checkSeq = 0;
  function checkSoon() {
    clearTimeout(checkTimer);
    st.check = null; drawNameNote();
    const a = acc();
    if (!a || !st.owner) return;
    checkTimer = setTimeout(async () => {
      const seq = ++checkSeq;
      try { const r = await call(forge.check({ account: a.id, owner: st.owner, name: st.name })); if (seq === checkSeq) st.check = r; }
      catch (e) { if (seq === checkSeq) st.check = { bad: '', taken: false, error: e.message }; }
      drawNameNote(); drawFoot();
    }, 450);
  }
  function drawNameNote() {
    const c = st.check;
    nameNote.className = 'g-fg-note' + (c && (c.bad || c.taken || c.error) ? ' is-bad' : c ? ' is-ok' : '');
    nameNote.textContent = !acc() ? '' : !c ? 'Checking the name...' : c.bad || (c.taken ? `${st.owner}/${st.name} already exists. Nothing is overwritten, so pick another name.` : c.error || `${st.owner}/${st.name} is free on ${acc().host}.`);
  }
  function drawFoot() {
    const n = st.files.count;
    footNote.textContent = n ? `${n} file${n === 1 ? '' : 's'}, ${kb(st.files.bytes)}. The route taken is always reported.` : 'Pick a printer on the Prepare page to have profiles to share.';
    const c = st.check;
    pubBtn.disabled = st.busy || !acc() || !st.owner || !n || !c || !!(c.bad || c.taken) || (st.route === 'fork' && !/^[^/\s]+(\/[^/\s]+)+$/.test(st.upstream));
    pubBtn.lastChild.textContent = st.busy ? 'Publishing' : st.result ? 'Published' : 'Publish';
    pubBtn.classList.toggle('is-busy', st.busy);
  }
  function drawProgress() {
    const total = 4;
    const labels = ['Token read from the key store', st.route === 'fork' ? `Fork created on ${acc() ? acc().host : 'the forge'}` : `Repository created on ${acc() ? acc().host : 'the forge'}`, `${st.files.count} files pushed`, 'Route recorded in the publish history'];
    stepsBox.hidden = !st.busy && !st.steps.length && !st.error;
    stepsBox.classList.toggle('is-over', !!st.result);
    put(stepsBox, labels.map((t, i) => {
      const done = st.steps.find((s) => s.i === i);
      const now = st.busy && !done && st.steps.length === i;
      const failed = st.error && !done && st.steps.length === i;
      return el('div', { class: 'g-fg-step' + (done ? ' is-done' : now ? ' is-now' : failed ? ' is-failed' : '') },
        el('span', { class: 'g-fg-step-ic' }, done ? Kit.icon('check', 18) : failed ? Kit.icon('x', 18) : now ? el('span', { class: 'g-fg-dot' }) : el('span', { class: 'g-fg-ring' })),
        el('span', { text: done && done.text ? done.text : t }));
    }).slice(0, total), st.error ? el('p', { class: 'g-fg-err', role: 'alert', text: st.error }) : null);
    const r = st.result;
    put(resultBox, r ? el('div', { class: 'g-fg-result' },
      el('div', { class: 'g-fg-burst' }, el('span', { class: 'g-fg-b1' }), el('span', { class: 'g-fg-b2' }), el('span', { class: 'g-fg-b0' }, Kit.icon('check', 24))),
      el('div', { class: 'g-fg-result-text' }, el('strong', { text: `Published by ${r.route === 'fork' ? 'fork' : 'copy and push'}` }),
        el('div', { class: 'g-fg-mono', text: `${r.host}/${r.owner}/${r.name}`, title: r.reason }), el('div', { class: 'g-cap', text: r.reason })),
      el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => call(forge.open(r.url)).catch((e) => Kit.toast(e.message, { error: true })) }, Kit.icon('globe', 16), 'Open')) : null);
  }

  forge.onStep((s) => { if (!st.busy) return; st.steps = st.steps.filter((x) => x.i !== s.i).concat([s]); drawProgress(); });
  async function publish() {
    const a = acc();
    if (!a || st.busy) return;
    if (st.vis === 'public') {
      const ok = await Kit.confirm({ title: `Publish ${st.owner}/${st.name} for everyone?`, body: [`Anyone on ${a.host} and the web can see these ${st.files.count} profile files once they are published.`], confirmLabel: 'Publish publicly' });
      if (!ok) return;
    }
    st.busy = true; st.steps = []; st.result = null; st.error = '';
    drawPublish();
    try {
      st.result = await call(forge.publish({ account: a.id, owner: st.owner, name: st.name, visibility: st.vis, route: st.route, upstream: st.upstream, profiles: profiles() }));
      const b = pubBtn.getBoundingClientRect();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) Kit.celebrate(b.left + b.width / 2, b.top + b.height / 2);
    } catch (e) { st.error = e.message; }
    // The last step can arrive after the answer, so a finished publish ticks every step.
    if (st.result) st.steps = [0, 1, 2, 3].map((i) => st.steps.find((x) => x.i === i) || { i });
    st.busy = false;
    st.check = st.result ? { bad: '', taken: true } : st.check;
    try { st.v = await call(forge.list()); } catch { /* the list stays as it was */ }
    drawAll();
    if (st.result) { nameNote.className = 'g-fg-note is-ok'; nameNote.textContent = `${st.owner}/${st.name} is on ${a.host} now.`; }
  }

  async function readFiles() {
    try { st.files = await call(forge.files(profiles())); } catch { st.files = { count: 0, bytes: 0 }; }
    drawFoot(); drawProgress();
  }
  function drawAll() { drawAccounts(); drawPublish(); }

  // For the screenshots and the command palette.
  ui.forge = {
    load, readFiles, publish, addAccount, pickRoute, state: () => ({ ...st }),
    pick(id) { st.sel = id; drawAccounts(); },
    use(id) { st.account = id; st.owner = ''; drawPublish(); checkSoon(); },
    setVis(v) { st.vis = v; drawVis(); },
    setUpstream(v) { upIn.value = v; st.upstream = v; drawRoutes(); drawFoot(); },
    setName(v) { nameIn.value = v; st.name = v; reset(); checkSoon(); },
  };
  ui.onShow && ui.onShow('forge', () => { load().then(() => { readFiles(); checkSoon(); }); });
  ui.addCommand && ui.addCommand({ label: 'Publish to a forge', icon: 'branch', run: () => ui.showWorkspace('forge') });
  drawAll();
})();

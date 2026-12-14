// The page "Publishing to a forge": sample accounts signed in at once, the publish form with the
// forge's name and visibility rules, the route taken and why, the exact calls and git lines, and the
// real repository files to save as a zip (rules in forge-core.js). Nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-fg]');
  const B = window.BSG;
  const F = window.BSG_FORGE;
  const X = window.BSG_EXPORT;
  if (!root || !B || !F) return;
  const { $, $$, icon, esc, toast } = B;
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const kb = (n) => (n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`);
  const files = F.files('Hinge bracket set');

  let signed = F.ACCOUNTS.map((a) => a.id);
  let active = signed[0];
  const owner = {};
  for (const a of F.ACCOUNTS) owner[a.id] = a.user;
  let vis = 'public';
  let route = 'fork';
  let last = null;
  const acct = () => F.ACCOUNTS.find((a) => a.id === active);

  // Segmented buttons
  const wireSeg = (el, pick) => {
    for (const b of $$('button', el)) b.addEventListener('click', () => {
      if (b.disabled) return;
      for (const x of $$('button', el)) x.setAttribute('aria-pressed', String(x === b));
      pick(b.dataset.value);
    });
  };
  const pressSeg = (el, value) => { for (const x of $$('button', el)) x.setAttribute('aria-pressed', String(x.dataset.value === value)); };

  // Accounts
  const acctCombo = $('[data-fg-acct] .combo', root);
  const acctOpts = $$('[role=option]', acctCombo);
  const pickAcctOption = (id) => {
    const o = acctOpts.find((x) => x.dataset.value === id);
    for (const x of acctOpts) x.setAttribute('aria-selected', String(x === o));
    if (o) $('.combo-btn span', acctCombo).textContent = o.dataset.label;
  };
  const drawList = () => {
    $('[data-fg-list]', root).innerHTML = signed.map((id) => {
      const a = F.ACCOUNTS.find((x) => x.id === id);
      const on = id === active;
      return `<li data-item data-text="${esc(`${a.user} ${F.PROVIDERS[a.provider].label} ${F.PROVIDERS[a.provider].host}`)}" data-state="${on ? 'on' : 'off'}"><span class="fgav" aria-hidden="true">${esc(F.ini(a))}</span><span class="w"><strong>${esc(a.user)}</strong><span class="cap">${esc(F.PROVIDERS[a.provider].host)}</span></span>${on ? `<span class="chip ok">${icon('check', 's')}<span>Active</span></span>` : `<button type="button" class="btn text" data-fg-set="${id}">${icon('okcircle', 's')}<span>Set active</span></button>`}<button type="button" class="btn text" data-fg-out="${id}">${icon('x', 's')}<span>Sign out</span></button></li>`;
    }).join('');
    document.dispatchEvent(new Event('bsg:lists'));
    $('[data-fg-restore]', root).hidden = signed.length === F.ACCOUNTS.length;
    const a = acct();
    $('[data-fg-key]', root).textContent = a ? F.keyName(a) : 'nothing, no account is signed in';
    for (const o of acctOpts) {
      const keep = signed.includes(o.dataset.value);
      if (!keep && o.isConnected) o.remove();
      if (keep && !o.isConnected) $('.opts', acctCombo).append(o);
    }
    for (const o of acctOpts) if (o.isConnected) $('.opts', acctCombo).append(o);
  };
  const setActive = (id) => {
    active = id;
    pickAcctOption(id);
    for (const w of $$('[data-fg-owner]', root)) w.hidden = w.dataset.fgOwner !== id;
    drawList();
    drawForm();
  };
  $('[data-fg-list]', root).addEventListener('click', (e) => {
    const set = e.target.closest('[data-fg-set]');
    const out = e.target.closest('[data-fg-out]');
    if (set) setActive(set.dataset.fgSet);
    if (out) {
      const id = out.dataset.fgOut;
      const a = F.ACCOUNTS.find((x) => x.id === id);
      signed = signed.filter((x) => x !== id);
      say($('[data-fg-ares]', root), `${a.user} on ${F.PROVIDERS[a.provider].label} signed out. Its token was removed from the credential store.`, 'ok');
      if (active === id) setActive(signed[0] || null); else drawList();
    }
  });
  $('[data-fg-restore]', root).addEventListener('click', () => {
    signed = F.ACCOUNTS.map((a) => a.id);
    $('[data-fg-ares]', root).hidden = true;
    setActive(active || signed[0]);
  });
  B.wireCombo(acctCombo, (id) => setActive(id));
  for (const w of $$('[data-fg-owner]', root)) B.wireCombo($('.combo', w), (v) => { owner[w.dataset.fgOwner] = v; drawForm(); });

  // Add account: how the app signs in on each forge. The website cannot sign in.
  const SIGN = {
    github: ['The app asks GitHub for a device code (POST https://github.com/login/device/code).', 'Your browser opens github.com/login/device, and you type the code shown in the app.', 'The app polls for the token and keeps it in Windows Credential Manager only.'],
    gitlab: ['The app opens gitlab.com in your browser with a sign-in link (OAuth with PKCE).', 'You approve the read_api and write_repository scopes.', 'GitLab sends the app back a token, kept in Windows Credential Manager only.'],
    forgejo: ['You make an access token on codeberg.org under Settings, Applications, with repository write access.', 'You paste it into the app, which checks it with GET /api/v1/user.', 'The token is kept in Windows Credential Manager only, and the paste box is cleared.'],
  };
  const drawSign = (p) => {
    $('[data-fg-sign]', root).innerHTML = SIGN[p].map((t, i) => `<li data-state="${i === SIGN[p].length - 1 ? 'ok' : 'acc'}"><span class="mcdot" aria-hidden="true">${i + 1}</span><span class="w">${esc(t)}</span></li>`).join('') + `<li data-state="bad"><span class="mcdot" aria-hidden="true">${icon('info', 's')}</span><span class="w">Signing in needs the app and your own account, so the website stops here.</span></li>`;
  };
  $('[data-fg-add]', root).addEventListener('click', () => {
    const p = $('[data-fg-addp]', root);
    p.hidden = !p.hidden;
    $('[data-fg-add]', root).setAttribute('aria-expanded', String(!p.hidden));
  });
  wireSeg($('[data-fg-addprov]', root), drawSign);
  drawSign('github');

  // The form
  const visSeg = $('[data-fg-vis]', root);
  const routeSeg = $('[data-fg-route]', root);
  wireSeg(visSeg, (v) => { vis = v; drawForm(); });
  wireSeg(routeSeg, (v) => { route = v; drawForm(); });
  const nameBox = $('[data-fg-name]', root);
  nameBox.addEventListener('input', () => drawForm());
  const req = () => ({ owner: owner[active], name: nameBox.value.trim(), visibility: vis, route });
  function drawForm() {
    const a = acct();
    const go = $('[data-fg-go]', root);
    if (!a) { go.disabled = true; $('[data-fg-routecap]', root).textContent = 'Sign in with an account first.'; return; }
    const offered = F.visibilities(a, owner[active]);
    for (const b of $$('button', visSeg)) { b.disabled = !offered.includes(b.dataset.value); b.title = b.disabled ? `${F.PROVIDERS[a.provider].label} does not offer this for ${owner[active]}` : ''; }
    if (!offered.includes(vis)) { vis = offered[0]; pressSeg(visSeg, vis); }
    const r = req();
    const bad = F.checkName(a.provider, r.name) || (F.taken(a, r.owner, r.name) ? `${r.owner}/${r.name} already exists. Nothing is overwritten.` : '');
    const cap = $('[data-fg-namecap]', root);
    cap.textContent = bad || `Will be ${F.PROVIDERS[a.provider].host}/${r.owner}/${r.name}`;
    cap.dataset.state = bad ? 'bad' : 'ok';
    nameBox.setAttribute('aria-invalid', String(!!bad));
    const d = F.decide(a, r);
    $('[data-fg-routecap]', root).textContent = d.ok ? `${d.route === 'fork' ? 'Fork' : 'Copy and push'}: ${d.reason}` : d.reason;
    go.disabled = !d.ok;
  }

  // Publish, played through
  $('[data-fg-go]', root).addEventListener('click', () => {
    const a = acct();
    if (!a) return;
    const out = F.publish(a, req(), files);
    const rep = $('[data-fg-rep]', root);
    rep.dataset.state = out.ok ? out.route : 'bad';
    $('[data-fg-repi]', root).innerHTML = icon(out.ok ? (out.route === 'fork' ? 'branch' : 'upload') : 'error', 's');
    if (!out.ok) {
      $('[data-fg-rept]', root).textContent = out.title;
      $('[data-fg-repc]', root).textContent = out.reason;
      return;
    }
    last = out;
    $('[data-fg-rept]', root).textContent = `${out.route === 'fork' ? 'Forked' : 'Copied and pushed'} to ${req().owner}/${req().name} (sample)`;
    $('[data-fg-repc]', root).textContent = `${out.reason} ${out.count} files, ${kb(out.bytes)}. In the app it would be at ${out.url}.`;
    const lines = [`# ${F.PROVIDERS[a.provider].label} as ${a.user}, token from Windows Credential Manager (${F.keyName(a)})`];
    for (const c of out.calls) lines.push(`${c.method} ${c.url}`, ...(c.body ? [JSON.stringify(c.body, null, 2)] : []), '');
    lines.push('# then, in the project folder', ...out.git);
    $('[data-fg-code]', root).textContent = lines.join('\n');
    $('[data-fg-copy]', root).disabled = false;
    toast(out.route === 'fork' ? 'Fork route taken' : 'Copy and push route taken');
  });
  $('[data-fg-copy]', root).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('[data-fg-code]', root).textContent); toast('Calls copied'); } catch { toast('Could not copy the calls', { kind: 'warn' }); }
  });

  // The repository's files
  $('[data-fg-size]', root).textContent = `${files.length} files, ${kb(F.size(files))}`;
  $('[data-fg-files]', root).innerHTML = files.map((f) => `<li data-item data-text="${esc(f.name)}"><span class="lrfi" aria-hidden="true">${icon(f.name.endsWith('.json') ? 'file' : 'article', 's')}</span><span class="w"><code>${esc(f.name)}</code></span><span class="chip">${kb(new TextEncoder().encode(f.data).length)}</span></li>`).join('');
  document.dispatchEvent(new Event('bsg:lists'));
  $('[data-fg-zip]', root).addEventListener('click', () => {
    if (!X || !X.zip) return;
    const name = (nameBox.value.trim() && !F.checkName('github', nameBox.value.trim())) ? nameBox.value.trim() : 'profiles';
    const bytes = X.zip(files.map((f) => ({ name: `${name}/${f.name}`, data: f.data })));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
    a.download = `${name}.zip`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    toast(`${name}.zip saved`);
  });

  setActive(active);
})();

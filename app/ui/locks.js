// Locks: any workspace tab, card or panel can be locked with one of six mixes of a PIN, a
// password and a code from an authenticator app. A locked element stays visible but does nothing:
// its content is inert, so clicks, the keyboard, shortcuts and the command palette all land on
// its unlock prompt instead. Opening it lasts until the app closes or it is locked again. The
// main process keeps the credentials (PINs and passwords only as salted hashes) and counts wrong
// tries. Just for fun, never security: the recovery is deleting the app's data folder.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const api = window.bsg;
  const Kit = window.Kit;
  const el = Kit.el;
  const root = document.getElementById('ws-locks');
  const QR = window.BSG_QR;

  const MIXES = [
    { kinds: ['pin'], label: 'PIN', cap: 'One factor' },
    { kinds: ['password'], label: 'Password', cap: 'One factor' },
    { kinds: ['pin', 'password'], label: 'PIN plus password', cap: 'Two factors' },
    { kinds: ['password', 'otp'], label: 'Password plus code', cap: 'Password and authenticator' },
    { kinds: ['pin', 'otp'], label: 'PIN plus code', cap: 'PIN and authenticator' },
    { kinds: ['pin', 'password', 'otp'], label: 'Password, PIN and code', cap: 'Three factors' },
  ];
  const KIND_NAMES = { pin: 'PIN', password: 'Password', otp: 'Authenticator code' };
  const PADLOCK = '<svg viewBox="0 0 120 130" aria-hidden="true"><g class="g-lk-shackle"><path d="M34 62 V40 a26 26 0 0 1 52 0 V62" fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round"></path></g>'
    + '<rect x="16" y="58" width="88" height="66" rx="18" fill="currentColor"></rect><circle cx="60" cy="86" r="9" fill="var(--dialog)"></circle><rect x="56" y="90" width="8" height="18" rx="4" fill="var(--dialog)"></rect></svg>';
  const padlock = (cls) => { const s = el('span', { class: `g-lk-padlock ${cls || ''}` }); s.innerHTML = PADLOCK; return s; };

  let locks = new Map();
  let folder = '';
  let ready = false;

  // ---------- What can be locked ----------
  // Every workspace tab but this page itself, and every card or panel marked as lockable.
  function targets() {
    const out = [];
    for (const s of document.querySelectorAll('section[id^="ws-"][role="tabpanel"]')) {
      if (s.id === 'ws-locks') continue;
      const by = s.getAttribute('aria-labelledby');
      const label = s.getAttribute('aria-label') || (by && document.getElementById(by)?.textContent.trim()) || s.id.slice(3);
      out.push({ id: s.id, name: `Tab: ${label}`, kind: 'Workspace tab', glyph: 'T', node: s });
    }
    for (const n of document.querySelectorAll('[data-lockable][id]')) {
      const panel = n.tagName === 'ASIDE';
      out.push({ id: n.id, name: `${panel ? 'Panel' : 'Card'}: ${n.dataset.lockable.replace(/ (card|panel)$/i, '')}`, kind: panel ? 'Panel' : 'Card', glyph: panel ? 'P' : 'C', node: n });
    }
    return out;
  }
  const targetFor = (id) => targets().find((t) => t.id === id);

  // ---------- The unlock prompt on a locked element ----------
  function unlockForm(lock, { compact = false, onOpen } = {}) {
    const fields = lock.kinds.map((k) => {
      const input = el('input', {
        class: 'g-field g-lk-in', type: k === 'otp' ? 'text' : 'password', inputmode: k === 'password' ? 'text' : 'numeric', autocomplete: 'off', spellcheck: 'false',
        'aria-label': `${KIND_NAMES[k]} for ${lock.name}`, placeholder: k === 'pin' ? 'PIN' : k === 'password' ? 'Password' : 'Code from your app', maxlength: k === 'password' ? '200' : '8',
      });
      input.dataset.kind = k;
      return input;
    });
    const msg = el('div', { class: 'g-lk-err', role: 'alert' });
    const go = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' } }, Kit.icon('key', 18), 'Unlock');
    // While the lock waits after five wrong tries, the unlock ladder can end the wait early.
    const play = el('button', { type: 'button', class: 'g-btn is-tonal g-lk-play', hidden: !(lock.waitMs > 0) }, Kit.icon('arrow', 16), compact ? 'Play' : 'Play to shorten the wait');
    play.addEventListener('click', async () => { const l = (await api.locks.list()).locks.find((x) => x.id === lock.id) || lock; ui.ladder && ui.ladder.open(l); });
    if (lock.waitMs > 0) msg.textContent = `Too many wrong tries. Wait ${Math.ceil(lock.waitMs / 1000)} seconds, or play to shorten it.`;
    const form = el('form', { class: `g-lk-form${compact ? ' is-compact' : ''}`, novalidate: true }, ...fields, el('div', { class: 'g-lk-formrow' }, go, play), msg);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const a = {};
      for (const f of fields) a[f.dataset.kind === 'otp' ? 'code' : f.dataset.kind] = f.value;
      go.disabled = true;
      const r = await api.locks.open(lock.id, a);
      go.disabled = false;
      if (r.ok) { play.hidden = true; for (const f of fields) f.value = ''; await refresh(); Kit.toast(`${lock.name} unlocked until the app closes.`, { tone: 'ok' }); onOpen && onOpen(); return; }
      msg.textContent = r.error;
      play.hidden = !(r.waitMs > 0);
      form.classList.remove('is-wrong'); void form.offsetWidth; form.classList.add('is-wrong');
      for (const f of fields) f.value = '';
      fields[0].focus();
    });
    go.addEventListener('click', () => form.requestSubmit());
    return form;
  }
  // Locked out: Support Tickets shows the way back in.
  const ticketBtn = (lock, route) => el('button', { type: 'button', class: 'g-btn is-text is-small g-lk-ticket',
    onclick: () => ui.showWorkspace('tickets', { lock: lock.id, name: lock.name, route }) }, Kit.icon('book', 16), 'Open a support ticket');
  function cover(lock, node) {
    const small = node.tagName !== 'SECTION';
    const box = el('div', { class: `g-lk-cover${small ? ' is-small' : ''}`, role: 'group', 'aria-label': `${lock.name} is locked` },
      el('div', { class: 'g-lk-coverbox g-glass' },
        padlock(small ? '' : 'g-halo'),
        el('h2', { text: small ? 'Locked' : `${lock.name} is locked` }),
        small ? null : el('p', { class: 'g-cap', text: `${lock.kinds.map((k) => KIND_NAMES[k]).join(' plus ')}. Just for fun, never security.` }),
        unlockForm(lock, { compact: small }),
        small ? null : el('p', { class: 'g-cap g-lk-out', text: `Locked out? Deleting the app data folder (${folder}) removes every lock, and every other setting with it.` }),
        small ? null : ticketBtn(lock, 'prompt')));
    return box;
  }
  // Marks every element: a locked one gets its prompt and inert content; an open one is cleared.
  function apply() {
    for (const t of targets()) {
      const lock = locks.get(t.id);
      const n = t.node;
      const shut = !!lock && !lock.open;
      const had = n.querySelector(':scope > .g-lk-cover');
      if (shut && !had) {
        n.dataset.lockCred = '';
        for (const c of n.children) c.inert = true;
        n.append(cover(lock, n));
      } else if (!shut && had) {
        had.remove();
        delete n.dataset.lockCred;
        for (const c of n.children) c.inert = false;
      }
    }
  }
  async function refresh() {
    const r = await api.locks.list();
    folder = r.folder || '';
    locks = new Map((r.locks || []).map((l) => [l.id, l]));
    ready = true;
    apply();
    if (!root.hidden) draw();
  }

  // ---------- The Locks page ----------
  const state = { target: null, mix: 3, pin: '', password: '', pairing: null, paired: false, menu: false };
  const search = Kit.search({ label: 'Search lockable elements', placeholder: 'Search elements', onChange: () => drawList() });
  const list = el('div', { class: 'g-lk-list', role: 'listbox', 'aria-label': 'Lockable elements' });
  const empty = el('p', { class: 'g-lk-empty', text: 'No element matches this search.', hidden: true });
  const menuBtn = el('button', { type: 'button', class: 'g-btn is-tonal g-lk-menubtn' }, Kit.icon('more', 18), 'Show the right-click menu');
  const left = el('section', { class: 'g-card g-lk-left', dataset: { g: 'card' } },
    el('div', { class: 'g-lk-head' }, el('span', { class: 'g-lk-badge' }, Kit.icon('lock', 24)),
      el('div', { class: 'g-lk-titles' }, el('h2', { text: 'Lockable elements' }), el('div', { class: 'g-cap', text: 'Workspace tabs, cards and panels' }))),
    search.el, list, empty,
    el('div', { class: 'g-cap g-lk-hint', text: 'Every element gets its own Lock this element command in its right-click menu. Locks never pass down from a tab to the cards inside it.' }),
    menuBtn);

  const wizTitle = el('h1');
  const stepChip = el('span', { class: 'g-chip' });
  const mixes = el('div', { class: 'g-lk-mixes', role: 'radiogroup', 'aria-label': 'Credential mix' });
  const pinIn = el('input', { class: 'g-field', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', 'aria-label': 'New PIN for this lock', placeholder: '4 to 8 digits', maxlength: '8' });
  const pwIn = el('input', { class: 'g-field', type: 'password', autocomplete: 'new-password', 'aria-label': 'New password for this lock', placeholder: 'At least 8 characters', maxlength: '200' });
  const pairBtn = el('button', { type: 'button', class: 'g-btn is-tonal g-lk-pairbtn' }, Kit.icon('qr', 18), 'Pair an authenticator');
  const pairedChip = el('span', { class: 'g-chip g-lk-paired', hidden: true }, Kit.icon('check', 14), 'Paired');
  const boxPin = el('div', { class: 'g-lk-fbox' }, el('div', { class: 'g-lbl', text: 'New PIN for this lock' }), pinIn);
  const boxPw = el('div', { class: 'g-lk-fbox' }, el('div', { class: 'g-lbl', text: 'New password for this lock' }), pwIn);
  const boxOtp = el('div', { class: 'g-lk-fbox' }, el('div', { class: 'g-lk-fhead' }, el('div', { class: 'g-lbl', text: 'Authenticator code' }), pairedChip), pairBtn);
  const fieldsRow = el('div', { class: 'g-lk-fields' }, boxPin, boxPw, boxOtp);
  const warnPath = el('span', { class: 'g-lk-mono' });
  const status = el('span', { class: 'g-cap g-lk-status', 'aria-live': 'polite' });
  const lockBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'lk-lock', dataset: { g: 'cta' } }, Kit.icon('lock', 18), 'Lock this element');
  const cancelBtn = el('button', { type: 'button', class: 'g-btn is-text' }, Kit.icon('x', 18), 'Cancel');
  const wizard = el('section', { class: 'g-card g-lk-wiz', dataset: { g: 'card' }, 'aria-label': 'Lock wizard' },
    el('div', { class: 'g-lk-wizhead' }, el('div', { class: 'g-lk-titles' }, wizTitle,
      el('div', { class: 'g-cap', text: 'Not modal: the rest of the window keeps working. Pick exactly one mix.' })), stepChip),
    mixes, fieldsRow,
    el('div', { class: 'g-lk-warn' }, Kit.icon('info', 20), el('div', {}, el('strong', { text: 'Just for fun, never security. ' }),
      'This lock keeps out curious clicks, not a determined person. Forgot it? Delete the local app data folder ', warnPath, ', which also removes every other lock and setting.')),
    el('div', { class: 'g-cap g-lk-kept', text: 'Kept in its own locks file as salted hashes, the authenticator secret sealed by the system. No master PIN. The profile history leaves it out.' }),
    el('div', { class: 'g-lk-foot' }, status, cancelBtn, lockBtn));

  const pvSkel = el('div', { class: 'g-lk-skel', 'aria-hidden': 'true' }, el('i'), el('b'), el('b'), el('b'), el('i'));
  const pvArt = el('div', { class: 'g-lk-pvart', 'aria-hidden': 'true' }, pvSkel);
  const pvTitle = el('strong', { class: 'g-lk-pvtitle' });
  const pvBody = el('div', { class: 'g-lk-pvbody' });
  const preview = el('section', { class: 'g-card g-lk-pv', dataset: { g: 'card' } }, pvArt, el('div', { class: 'g-lk-pvside' }, pvTitle, pvBody));
  const GUARDS = [['Its keyboard shortcut', 'Refused'], ['Command palette jump', 'Refused'], ['Tab key and screen readers', 'Refused'], ['History keeps no PIN or password', 'Never']];
  const guards = el('section', { class: 'g-card g-lk-guards', dataset: { g: 'card' } }, el('strong', { text: 'Nothing walks around a lock' }),
    ...GUARDS.map(([t, s]) => el('div', { class: 'g-lk-guard' }, Kit.icon('shield', 18), el('span', { text: t }), el('span', { class: 'g-cap', text: s }))));
  root.replaceChildren(el('div', { class: 'g-lk-page' }, left, el('div', { class: 'g-lk-right' }, wizard, el('div', { class: 'g-lk-bottom' }, preview, guards))));

  function drawList() {
    const ts = targets();
    if (!state.target || !ts.some((t) => t.id === state.target)) state.target = (ts.find((t) => t.id === 'card-printer') || ts[0] || {}).id || null;
    const match = search.matcher();
    const shown = ts.filter((t) => match.test(`${t.name} ${t.kind}`));
    list.replaceChildren(...shown.map((t) => {
      const lock = locks.get(t.id);
      const on = t.id === state.target;
      return el('button', { type: 'button', role: 'option', class: 'g-lk-row', 'aria-selected': String(on), dataset: { id: t.id, state: lock ? (lock.open ? 'open' : 'locked') : 'none' },
        onclick: () => { state.target = t.id; state.menu = false; draw(); } },
      el('span', { class: 'g-lk-glyph', text: t.glyph }),
      el('span', { class: 'g-lk-rowtext' }, el('b', { text: t.name }), el('span', { class: 'g-cap', text: t.kind })),
      el('span', { class: 'g-chip g-lk-chip', text: lock ? (lock.open ? 'Unlocked' : 'Locked') : 'Open' }));
    }));
    empty.hidden = shown.length > 0;
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }
  const mix = () => MIXES[state.mix];
  function drawWizard() {
    const t = targetFor(state.target);
    const lock = t && locks.get(t.id);
    wizTitle.textContent = t ? `Lock this element: ${t.name}` : 'Lock this element';
    const typed = !!(state.pin || state.password || state.paired);
    stepChip.textContent = `Step ${typed ? 2 : 1} of 2`;
    mixes.replaceChildren(...MIXES.map((m, i) => el('button', { type: 'button', role: 'radio', class: 'g-lk-mix', 'aria-checked': String(i === state.mix),
      onclick: () => { state.mix = i; drawWizard(); } }, el('b', { text: m.label }), el('span', { class: 'g-cap', text: m.cap }))));
    boxPin.hidden = !mix().kinds.includes('pin');
    boxPw.hidden = !mix().kinds.includes('password');
    boxOtp.hidden = !mix().kinds.includes('otp');
    pairedChip.hidden = !state.paired;
    pairBtn.lastChild.textContent = state.paired ? 'Pair again' : 'Pair an authenticator';
    warnPath.textContent = folder;
    const self = t && t.node.contains(root);
    status.textContent = !t ? 'Pick an element on the left.' : self ? 'This page cannot lock itself.' : lock ? `${t.name} is already locked. Locking again replaces its credentials.` : 'Nothing is locked until you press Lock this element.';
    lockBtn.disabled = !t || self;
  }
  function drawPreview() {
    const t = targetFor(state.target);
    const lock = t && locks.get(t.id);
    pvArt.querySelector('.g-lk-padlock')?.remove();
    pvArt.classList.toggle('is-locked', !!lock && !lock.open);
    pvBody.replaceChildren();
    if (!t) { pvTitle.textContent = 'Nothing picked'; return; }
    if (lock && !lock.open) {
      pvArt.append(padlock('g-halo'));
      pvTitle.textContent = `${t.name}, locked`;
      pvBody.append(unlockForm(lock, { compact: true }), ticketBtn(lock, 'setting'));
    } else if (lock) {
      pvTitle.textContent = `${t.name}, unlocked`;
      pvBody.append(el('div', { class: 'g-cap', text: 'Unlocked until the app closes.' }),
        el('div', { class: 'g-lk-pvacts' },
          el('button', { type: 'button', class: 'g-btn is-tonal', onclick: async () => { await api.locks.relock(t.id); await refresh(); } }, Kit.icon('lock', 16), 'Lock again'),
          el('button', { type: 'button', class: 'g-btn is-text is-danger', onclick: async () => { const r = await api.locks.remove(t.id); if (!r.ok) Kit.toast(r.error, { error: true }); else Kit.toast(`${t.name}: lock removed.`); await refresh(); } }, Kit.icon('trash', 16), 'Remove the lock')));
    } else {
      pvTitle.textContent = `${t.name}, not locked`;
      pvBody.append(el('div', { class: 'g-cap', text: 'It opens as usual. A lock made here shows its unlock prompt in this spot.' }));
    }
  }
  function draw() { if (!ready) return; drawList(); drawWizard(); drawPreview(); }

  pinIn.addEventListener('input', () => { pinIn.value = pinIn.value.replace(/\D/g, ''); state.pin = pinIn.value; drawWizard(); });
  pwIn.addEventListener('input', () => { state.password = pwIn.value; drawWizard(); });
  cancelBtn.addEventListener('click', () => {
    const t = targetFor(state.target);
    clearWizard();
    Kit.toast(`Cancelled. ${t ? t.name : 'Nothing'} was not locked.`);
  });
  function clearWizard() {
    pinIn.value = ''; pwIn.value = ''; state.pin = ''; state.password = '';
    if (state.pairing) api.locks.pairCancel(state.pairing);
    state.pairing = null; state.paired = false;
    drawWizard();
  }
  lockBtn.addEventListener('click', async () => {
    const t = targetFor(state.target);
    if (!t) return;
    const r = await api.locks.make(t.id, t.name, { kinds: mix().kinds, pin: state.pin, password: state.password, pairing: state.pairing });
    if (!r.ok) {
      status.textContent = r.error;
      const box = { pin: boxPin, password: boxPw, otp: boxOtp }[r.field];
      if (box) { box.classList.remove('is-wrong'); void box.offsetWidth; box.classList.add('is-wrong'); }
      return;
    }
    state.pairing = null;
    clearWizard();
    await refresh();
    lockedDialog(t.name, mix());
  });
  function lockedDialog(name, m) {
    const done = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' } }, Kit.icon('check', 18), 'Done');
    const box = el('div', { class: 'g-dialog g-lk-done', role: 'dialog', 'aria-modal': 'true', 'aria-label': `${name} is locked` },
      el('div', { class: 'g-lk-hero' }, el('span', { class: 'g-lk-burst' }), el('span', { class: 'g-lk-burst is-2' }), padlock('g-lk-zoom')),
      el('h2', { text: `${name} is locked` }),
      el('p', { class: 'g-cap', text: `${m.label}. It stays visible but does nothing until its own unlock prompt is passed.` }),
      el('div', { class: 'g-lk-pill', text: 'Just for fun, never security. Recovery: delete the app data folder.' }), done);
    const scrim = el('div', { class: 'g-scrim g-lk-scrim' }, box);
    const close = () => { scrim.remove(); document.removeEventListener('keydown', key, true); Kit.toast(`${name} locked. Just for fun, not security.`); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    done.addEventListener('click', close);
    document.addEventListener('keydown', key, true);
    document.body.append(scrim);
    done.focus();
  }
  menuBtn.addEventListener('click', () => {
    const t = targetFor(state.target);
    const r = menuBtn.getBoundingClientRect();
    const lock = t && locks.get(t.id);
    Kit.menu(r.right + 8, r.top - 120, [
      { label: 'Search or run a command', key: 'Ctrl+Shift+F', run: () => ui.openPalette && ui.openPalette() },
      { label: 'Open Preferences', key: 'Ctrl+,', run: () => ui.showWorkspace('preferences') },
      { sep: true },
      lock && !lock.open ? { label: 'Unlock this element', run: () => drawPreview() } : { label: 'Lock this element', run: () => lockBtn.focus() },
    ], { label: `${t ? t.name : 'Element'} right-click menu` });
  });

  // ---------- Pairing an authenticator ----------
  function grouped(secret) { return secret.replace(/(.{4})/g, '$1 ').trim(); }
  async function pairDialog() {
    const t = targetFor(state.target);
    if (state.pairing) api.locks.pairCancel(state.pairing);
    state.pairing = null; state.paired = false;
    const p = await api.locks.pairStart(t ? t.name : 'Lock');
    if (!p.ok) { Kit.toast(p.error || 'Pairing could not start.', { error: true }); return; }
    let shown = false;
    const qr = QR.make(p.uri, { level: 'M' });
    const art = el('div', { class: 'g-lk-qrart' });
    art.innerHTML = QR.svg(qr, { border: 4, dark: '#111318', light: '#ffffff', label: `QR code for ${t ? t.name : 'this lock'}. It holds the secret shown beside it.` });
    const beam = el('span', { class: 'g-lk-beam', 'aria-hidden': 'true' });
    const reveal = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' } }, Kit.icon('eye', 18), 'Reveal the secret');
    const hidden = el('div', { class: 'g-lk-qrhide' }, Kit.icon('eye', 36), el('strong', { text: 'The secret stays hidden until you ask' }), reveal);
    const plate = el('div', { class: 'g-lk-plate is-hidden' }, art, beam, hidden);
    const hideAgain = el('button', { type: 'button', class: 'g-btn is-text', hidden: true }, Kit.icon('eye', 16), 'Hide the secret again');
    const steps = [['Reveal', 'Only when you ask'], ['Scan or copy', 'In any authenticator app'], ['Type back a code', 'Arms the factor']]
      .map(([a, b], i) => el('div', { class: 'g-lk-step' }, el('span', { class: 'g-lk-stepn', text: String(i + 1) }), el('div', { class: 'g-lk-steptext' }, el('b', { text: a }), el('span', { class: 'g-cap', text: b }))));
    const secretText = el('span', { class: 'g-lk-secret', text: '•••• •••• •••• ••••' });
    const copy = el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'Copy the secret' }, Kit.icon('copy', 18));
    const code = el('input', { class: 'g-field g-lk-code', inputmode: 'numeric', autocomplete: 'one-time-code', 'aria-label': 'Current code from your authenticator app', placeholder: '000 000', maxlength: '7' });
    const arm = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' } }, Kit.icon('check', 18), 'Arm this factor');
    const note = el('div', { class: 'g-cap', text: 'The factor only arms after one current code is typed back.' });
    const confirm = el('div', { class: 'g-lk-pcard' }, el('strong', { text: 'Type back the code your app shows now' }), el('div', { class: 'g-lk-coderow' }, code, arm), note);
    const close = el('button', { type: 'button', class: 'g-btn is-text' }, Kit.icon('x', 18), 'Cancel');
    const NEVER = ['Log files', 'Profile history', 'Exports', 'Notes and reports', 'This screen, once armed', 'The clipboard after 30 s'];
    const body = el('div', { class: 'g-lk-pairbody' },
      el('div', { class: 'g-lk-pairleft' },
        el('div', { class: 'g-lk-head' }, el('span', { class: 'g-lk-badge' }, Kit.icon('qr', 24)),
          el('div', { class: 'g-lk-titles' }, el('h2', { text: 'Scan with any authenticator app' }), el('div', { class: 'g-cap', text: `Lock on ${t ? t.name : 'this element'}, ${mix().label.toLowerCase()}` }))),
        plate,
        el('div', { class: 'g-lk-chips' }, el('span', { class: 'g-chip', text: 'Drawn on this computer' }), el('span', { class: 'g-chip', text: 'Quiet zone kept, dark on light' }), el('span', { class: 'g-chip', text: `Version ${qr.version}, level M` })),
        el('div', { class: 'g-cap g-lk-center', text: 'No online QR service is used. The white plate stays white in both themes so any camera can read it.' }),
        hideAgain),
      el('div', { class: 'g-lk-pairright' },
        el('div', { class: 'g-lk-pcard g-lk-steps' }, ...steps),
        el('div', { class: 'g-lk-pcard' }, el('strong', { text: 'What the QR holds' }),
          el('div', { class: 'g-lk-secretrow' }, el('span', { class: 'g-lbl', text: 'Secret' }), secretText, copy),
          el('div', { class: 'g-lk-params' }, ...[['Algorithm', p.algorithm], ['Digits', String(p.digits)], ['Period', `${p.period} s`], ['Type', 'Time based']]
            .map(([k, v]) => el('div', { class: 'g-lk-param' }, el('div', { class: 'g-lbl', text: k }), el('b', { text: v })))),
          el('div', { class: 'g-cap', text: 'A standard otpauth link with issuer Bambu Studio Glass. Every value shown here is what the pattern carries.' })),
        confirm,
        el('div', { class: 'g-lk-pcard' }, el('strong', { text: 'The secret is never written to' }),
          el('div', { class: 'g-lk-never' }, ...NEVER.map((x, i) => { const n = el('div', { class: 'g-lk-neverit' }, Kit.icon('shield', 16), el('span', { text: x })); n.style.animationDelay = `${(0.3 + i * 0.06).toFixed(2)}s`; return n; })))));
    const box = el('div', { class: 'g-dialog g-lk-pair', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Pair an authenticator' }, body, el('div', { class: 'g-dialog-actions' }, close));
    const scrim = el('div', { class: 'g-scrim g-lk-scrim' }, box);
    const setStep = (n) => steps.forEach((s, i) => { s.dataset.state = i < n ? 'done' : i === n ? 'now' : ''; });
    setStep(0);
    const show = (on) => {
      shown = on;
      plate.classList.toggle('is-hidden', !on);
      hideAgain.hidden = !on;
      secretText.textContent = on ? grouped(p.secret) : '•••• •••• •••• ••••';
      setStep(on ? (code.value ? 2 : 1) : 0);
    };
    const finish = (ok) => {
      scrim.remove();
      document.removeEventListener('keydown', key, true);
      if (!ok) { api.locks.pairCancel(p.pairing); return; }
      state.pairing = p.pairing; state.paired = true;
      drawWizard();
    };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
    reveal.addEventListener('click', () => { show(true); code.focus(); });
    hideAgain.addEventListener('click', () => show(false));
    copy.addEventListener('click', async () => {
      if (!shown) { Kit.toast('Reveal the secret first.'); return; }
      const r = await api.locks.copySecret(p.secret);
      Kit.toast(r.ok ? 'Secret copied. The clipboard clears in 30 seconds.' : 'The secret could not be copied.', { error: !r.ok });
    });
    code.addEventListener('input', () => { code.value = code.value.replace(/[^\d ]/g, ''); confirm.classList.remove('is-wrong'); note.textContent = 'The factor only arms after one current code is typed back.'; note.classList.remove('is-bad'); if (shown) setStep(code.value ? 2 : 1); });
    const tryArm = async () => {
      if (!shown) { Kit.toast('Reveal the secret and scan it first.'); return; }
      const r = await api.locks.pairConfirm(p.pairing, code.value);
      if (!r.ok) {
        note.textContent = r.error; note.classList.add('is-bad');
        confirm.classList.remove('is-wrong'); void confirm.offsetWidth; confirm.classList.add('is-wrong');
        code.value = ''; code.focus();
        return;
      }
      setStep(3);
      const doneBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' } }, Kit.icon('check', 18), 'Done');
      box.replaceChildren(el('div', { class: 'g-lk-armed' },
        el('div', { class: 'g-lk-hero' }, el('span', { class: 'g-lk-burst' }), el('span', { class: 'g-lk-burst is-2' }), el('span', { class: 'g-lk-check g-lk-zoom' }, Kit.icon('check', 64))),
        el('h2', { text: 'Authenticator paired' }),
        el('p', { class: 'g-cap', text: `The code matched. Press Lock this element to finish: ${t ? t.name : 'the element'} will then ask for its ${mix().kinds.map((k) => KIND_NAMES[k].toLowerCase()).join(' and ')}. The secret was cleared from this screen.` }),
        doneBtn));
      doneBtn.addEventListener('click', () => finish(true));
      doneBtn.focus();
    };
    arm.addEventListener('click', tryArm);
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryArm(); });
    close.addEventListener('click', () => finish(false));
    document.addEventListener('keydown', key, true);
    document.body.append(scrim);
    reveal.focus();
    return { reveal: () => show(true), code, arm: tryArm, secret: () => p.secret };
  }
  pairBtn.addEventListener('click', () => pairDialog());

  ui.onShow('locks', (detail) => { if (detail && detail.target) state.target = detail.target; refresh(); });
  // Workspace tabs and cards change as the window is built, so marks are applied after start-up too.
  window.addEventListener('load', () => setTimeout(refresh, 0));
  refresh();
  ui.locks = {
    refresh, apply, targets, pairDialog, isLocked: (id) => { const l = locks.get(id); return !!l && !l.open; },
    lockFlow: (id) => ui.showWorkspace('locks', { target: id }),
    focusPrompt: (id) => { const n = document.getElementById(id); const f = n && n.querySelector(':scope > .g-lk-cover input'); f && f.focus(); },
    state: () => ({ state, locks: [...locks.values()], folder }),
  };
})();

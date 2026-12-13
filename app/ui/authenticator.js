// The Authenticator page: codes for any account, kept on this computer. A searchable list with
// groups and move up, the chosen entry's code in large flipping digits with a countdown ring, copy
// (the clipboard clears after 30 seconds), a peek at the next code, a clock check, two ways to add
// an entry, and exports that leave secrets out unless the two-key confirmation is passed. The window
// never holds a secret: the main process sends names, settings and codes only.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const api = window.bsg;
  const Kit = window.Kit;
  const el = Kit.el;
  const root = document.getElementById('ws-authenticator');
  if (!root || !api || !api.authenticator) return;
  const A = api.authenticator;

  const state = { pick: null, entries: [], sealed: false, peek: false, add: 0, editing: false, skew: null, lastCode: '', timer: 0 };
  const initial = (s) => (String(s || '?').trim()[0] || '?').toUpperCase();
  const tone = (id) => ['a', 'b', 'c'][parseInt(String(id).slice(-2), 16) % 3];
  const ring = (node, left, period) => node.style.setProperty('--au-deg', `${Math.round((left / period) * 360)}deg`);

  // ---------- Left: the list ----------
  const search = Kit.search({ label: 'Search authenticator entries', placeholder: 'Search accounts', onChange: () => drawList() });
  const groupSel = el('select', { class: 'g-field', 'aria-label': 'Group' });
  groupSel.addEventListener('change', () => drawList());
  const list = el('div', { class: 'g-au-list', role: 'listbox', 'aria-label': 'Authenticator entries' });
  const none = el('p', { class: 'g-au-none', hidden: true });
  const left = el('section', { class: 'g-card g-au-left', dataset: { g: 'card' } },
    el('div', { class: 'g-au-head' }, el('span', { class: 'g-au-badge' }, Kit.icon('key', 22)),
      el('div', { class: 'g-au-titles' }, el('h2', { text: 'Authenticator' }), el('div', { class: 'g-cap', text: 'Codes for any account, kept on this computer' }))),
    search.el,
    el('label', { class: 'g-au-grouprow' }, el('span', { class: 'g-cap', text: 'Group' }), groupSel),
    list, none,
    el('div', { class: 'g-cap g-au-foot', text: 'Also reachable from the command palette: Ctrl+Shift+F, then type authenticator.' }));

  // ---------- Middle: the chosen code ----------
  const selAv = el('span', { class: 'g-au-av is-big' });
  const selName = el('h1');
  const selAcct = el('div', { class: 'g-cap' });
  const editBtn = el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'Rename this entry', title: 'Rename' }, Kit.icon('edit', 18));
  const delBtn = el('button', { type: 'button', class: 'g-ibtn g-au-del', 'aria-label': 'Remove this entry', title: 'Remove' }, Kit.icon('trash', 18));
  const facts = el('div', { class: 'g-au-facts' });
  const digits = el('div', { class: 'g-au-digits', 'aria-live': 'polite' });
  const bigRing = el('div', { class: 'g-au-bigring', 'aria-hidden': 'true' }, el('span', { class: 'g-au-burst' }), el('span', { class: 'g-au-burst is-2' }));
  const secs = el('strong');
  const ringBox = el('div', { class: 'g-au-ringbox' }, bigRing, el('div', { class: 'g-au-ringface' }, secs, el('span', { class: 'g-cap', text: 'seconds' })));
  const secText = el('div', { class: 'g-au-sectext' });
  const perText = el('div', { class: 'g-cap' });
  const copyBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' } }, Kit.icon('copy', 18), 'Copy');
  const peekIn = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Peek at the next code' });
  const peekText = el('div', { class: 'g-au-peektext' });
  const skewBox = el('div', { class: 'g-au-skew', role: 'alert', hidden: true });
  const clockBtn = el('button', { type: 'button', class: 'g-btn is-tonal' }, Kit.icon('clock', 18), 'Check this computer\'s clock');
  const clockNote = el('span', { class: 'g-cap g-au-clocknote', 'aria-live': 'polite' });
  const nameIn = el('input', { class: 'g-field', 'aria-label': 'Entry name', maxlength: '80' });
  const acctIn = el('input', { class: 'g-field', 'aria-label': 'Account', maxlength: '120', placeholder: 'Account' });
  const grpIn = el('input', { class: 'g-field', 'aria-label': 'Group', maxlength: '40', placeholder: 'Group' });
  const editRow = el('form', { class: 'g-au-edit', hidden: true },
    nameIn, acctIn, grpIn,
    el('button', { type: 'submit', class: 'g-btn is-filled is-small' }, Kit.icon('check', 16), 'Save'),
    el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: () => { state.editing = false; drawMiddle(); } }, 'Cancel'));
  const card = el('div', { class: 'g-au-main' },
    el('div', { class: 'g-au-selhead' }, selAv, el('div', { class: 'g-au-titles' }, selName, selAcct), editBtn, delBtn),
    editRow, facts, digits,
    el('div', { class: 'g-au-timer' }, ringBox, el('div', { class: 'g-au-timertext' }, secText, perText), copyBtn),
    el('label', { class: 'g-au-peek' }, el('div', { class: 'g-au-peekcol' }, peekText, el('div', { class: 'g-cap', text: 'Peek at the next code so a slow sign-in still works.' })),
      el('span', { class: 'g-switch' }, peekIn, el('span'))),
    skewBox,
    el('div', { class: 'g-au-clock' }, clockBtn, clockNote));
  const emptyMid = el('div', { class: 'g-au-empty' },
    el('span', { class: 'g-au-emptybadge g-halo' }, Kit.icon('key', 44)),
    el('h1', { text: 'No entries yet' }),
    el('p', { class: 'g-cap', text: 'Add one on the right: paste the otpauth link a site gives you when you turn on two-step sign-in, or type the text secret it shows.' }));
  const middle = el('section', { class: 'g-card g-au-mid', dataset: { g: 'card' }, 'aria-label': 'Current code' }, card, emptyMid);

  // ---------- Right: add, export, where it stays ----------
  const WAYS = [
    { glyph: 'L', label: 'Paste an otpauth link', note: 'Paste the link a site gives you. Its name, digits and period are read from it.' },
    { glyph: 'T', label: 'Type a base32 secret', note: 'For sites that only show a text secret. Groups of four are fine.' },
  ];
  const ways = el('div', { class: 'g-au-ways', role: 'radiogroup', 'aria-label': 'Way to add an entry' });
  const linkIn = el('textarea', { class: 'g-field g-au-link', rows: '3', 'aria-label': 'otpauth link', placeholder: 'otpauth://totp/...', spellcheck: 'false' });
  const tName = el('input', { class: 'g-field', 'aria-label': 'Name', placeholder: 'Name, such as the site', maxlength: '80' });
  const tAcct = el('input', { class: 'g-field', 'aria-label': 'Account', placeholder: 'Account (optional)', maxlength: '120' });
  const tSecret = el('input', { class: 'g-field g-au-mono', 'aria-label': 'Secret', placeholder: 'Base32 secret', autocomplete: 'off', spellcheck: 'false', maxlength: '200' });
  const tAlg = el('select', { class: 'g-field', 'aria-label': 'Algorithm' }, ...['SHA-1', 'SHA-256', 'SHA-512'].map((a) => el('option', { value: a, text: a })));
  const tDig = el('select', { class: 'g-field', 'aria-label': 'Digits' }, ...[6, 7, 8].map((d) => el('option', { value: String(d), text: `${d} digits` })));
  const tPer = el('input', { class: 'g-field', type: 'number', min: '10', max: '300', step: '1', value: '30', 'aria-label': 'Period in seconds' });
  const addGroup = el('input', { class: 'g-field', 'aria-label': 'Group for the new entry', placeholder: 'Group (optional)', maxlength: '40' });
  const linkBox = el('div', { class: 'g-au-addbox' }, linkIn);
  const typeBox = el('div', { class: 'g-au-addbox', hidden: true }, tName, tAcct, tSecret, el('div', { class: 'g-au-addrow' }, tAlg, tDig, tPer));
  const addNote = el('div', { class: 'g-cap g-au-addnote', 'aria-live': 'polite' });
  const addBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' } }, Kit.icon('plus', 18), 'Add entry');
  const addCard = el('section', { class: 'g-card g-au-add', dataset: { g: 'card' } }, el('strong', { text: 'Add an entry' }), ways, linkBox, typeBox, addGroup, addNote, addBtn,
    el('div', { class: 'g-cap', text: 'Reading a QR picture or the camera is not built yet. Sites that show a QR also offer its link or text secret.' }));
  const expList = el('button', { type: 'button', class: 'g-btn is-tonal' }, Kit.icon('download', 18), 'Export the list, secrets left out');
  const expAll = el('button', { type: 'button', class: 'g-btn is-text is-danger g-au-expall' }, Kit.icon('key', 18), 'Export with secrets');
  const expCard = el('section', { class: 'g-card g-au-exp', dataset: { g: 'card' } }, el('strong', { text: 'Export' }), expList, expAll,
    el('div', { class: 'g-cap', text: 'Exporting secrets asks for the two-key confirmation first.' }));
  const sealNote = el('div', { class: 'g-cap g-au-sealnote' });
  const stayCard = el('section', { class: 'g-card g-au-stay', dataset: { g: 'card' } },
    el('div', { class: 'g-au-stayhead' }, Kit.icon('shield', 20), el('strong', { text: 'Stays on this computer' })), sealNote);
  const right = el('div', { class: 'g-au-right' }, addCard, expCard, stayCard);
  root.replaceChildren(el('div', { class: 'g-au-page' }, left, middle, right));
  Kit.dropdown(groupSel);
  Kit.dropdown(tAlg);
  Kit.dropdown(tDig);

  // ---------- Drawing ----------
  const current = () => state.entries.find((e) => e.id === state.pick) || null;
  function groups() { return [...new Set(state.entries.map((e) => e.group).filter(Boolean))].sort((a, b) => a.localeCompare(b)); }
  function drawGroups() {
    const want = ['', ...groups()];
    const have = [...groupSel.options].map((o) => o.value);
    if (want.join('\n') === have.join('\n')) return;
    const keep = groupSel.value;
    groupSel.replaceChildren(...want.map((g) => el('option', { value: g, text: g || 'All groups' })));
    groupSel.value = want.includes(keep) ? keep : '';
  }
  function shown() {
    const m = search.matcher();
    const g = groupSel.value;
    return state.entries.filter((e) => (!g || e.group === g) && m.test(`${e.name} ${e.account} ${e.group}`));
  }
  function drawList() {
    drawGroups();
    const rows = shown();
    list.replaceChildren(...rows.map((e, i) => {
      const on = e.id === state.pick;
      const code = el('span', { class: 'g-au-code', text: e.code });
      const dot = el('span', { class: 'g-au-dot', 'aria-hidden': 'true' });
      ring(dot, e.left, e.period);
      const up = el('button', { type: 'button', class: 'g-ibtn g-au-up', 'aria-label': `Move ${e.name} up`, disabled: i === 0 && state.entries[0] === e,
        onclick: async () => { await A.move(e.id, -1); await refresh(); } }, Kit.icon('arrow', 16));
      return el('div', { class: 'g-au-row', dataset: { id: e.id }, 'aria-selected': String(on) },
        el('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: 'g-au-pick', onclick: () => { state.pick = e.id; state.editing = false; drawList(); drawMiddle(true); } },
          el('span', { class: `g-au-av is-${tone(e.id)}`, text: initial(e.name) }),
          el('span', { class: 'g-au-rowtext' }, el('b', { text: e.name }), el('span', { class: 'g-cap', text: [e.account, e.group].filter(Boolean).join(', ') || 'No account name' })),
          code, dot), up);
    }));
    none.hidden = rows.length > 0;
    none.textContent = state.entries.length ? 'No entry matches this search and group.' : 'Nothing here yet.';
  }
  function flip(code) {
    digits.classList.toggle('is-eight', code.replace(/\s/g, '').length > 6);
    digits.replaceChildren(...code.split('').map((ch, k) => (ch === ' '
      ? el('span', { class: 'g-au-gap' })
      : el('span', { class: 'g-au-digit', text: ch, style: { animationDelay: `${(k * 0.06).toFixed(2)}s` } }))));
  }
  function drawMiddle(fresh = false) {
    const e = current();
    card.hidden = !e;
    emptyMid.hidden = !!e;
    if (!e) return;
    selAv.className = `g-au-av is-big is-${tone(e.id)}`;
    selAv.textContent = initial(e.name);
    selName.textContent = e.name;
    selAcct.textContent = [e.account, e.group && `group ${e.group}`].filter(Boolean).join(', ') || 'No account name';
    editRow.hidden = !state.editing;
    if (state.editing && fresh) { nameIn.value = e.name; acctIn.value = e.account; grpIn.value = e.group; }
    facts.replaceChildren(...[e.algorithm, `${e.digits} digits`, `${e.period} second period`].map((t) => el('span', { class: 'g-chip', text: t })));
    if (fresh || e.code !== state.lastCode) {
      const rolled = !fresh && state.lastCode;
      flip(e.code);
      if (rolled) { ringBox.classList.remove('is-rolled'); void ringBox.offsetWidth; ringBox.classList.add('is-rolled'); }
      state.lastCode = e.code;
    }
    drawTimer(e);
  }
  function drawTimer(e) {
    ring(bigRing, e.left, e.period);
    secs.textContent = String(e.left);
    secText.textContent = `${e.left} ${e.left === 1 ? 'second' : 'seconds'} left on this code`;
    perText.textContent = `A new code every ${e.period} seconds.`;
    ringBox.classList.toggle('is-low', e.left <= 5);
    peekText.textContent = state.peek ? `Next code: ${e.next}` : 'Next code hidden';
  }
  function tickRows() {
    for (const row of list.children) {
      const e = state.entries.find((x) => x.id === row.dataset.id);
      if (!e) continue;
      const c = row.querySelector('.g-au-code');
      if (c && c.textContent !== e.code) { c.textContent = e.code; c.classList.remove('is-new'); void c.offsetWidth; c.classList.add('is-new'); }
      const d = row.querySelector('.g-au-dot');
      if (d) ring(d, e.left, e.period);
    }
  }
  function drawWays() {
    ways.replaceChildren(...WAYS.map((w, i) => el('button', { type: 'button', role: 'radio', class: 'g-au-way', 'aria-checked': String(i === state.add),
      onclick: () => { state.add = i; drawWays(); } }, el('span', { class: 'g-au-wayglyph', text: w.glyph }), el('span', { text: w.label }))));
    linkBox.hidden = state.add !== 0;
    typeBox.hidden = state.add !== 1;
    addNote.textContent = WAYS[state.add].note;
    addNote.classList.remove('is-error');
  }
  async function refresh({ structural = true } = {}) {
    const r = await A.list();
    const before = state.entries.map((e) => `${e.id}|${e.name}|${e.account}|${e.group}`).join('\n');
    state.entries = r.entries || [];
    state.sealed = !!r.sealed;
    if (!state.entries.some((e) => e.id === state.pick)) { state.pick = state.entries[0] ? state.entries[0].id : null; structural = true; }
    const after = state.entries.map((e) => `${e.id}|${e.name}|${e.account}|${e.group}`).join('\n');
    if (structural || before !== after) { drawList(); drawMiddle(true); } else { tickRows(); drawMiddle(false); }
    sealNote.textContent = state.sealed
      ? 'Secrets are sealed with this computer\'s own encryption, survive a restart and never leave the device unless you export them with secrets. The profile history leaves them out. SHA-1, SHA-256 and SHA-512, 6 to 8 digits, any period from 10 to 300 seconds.'
      : 'This computer has no system encryption store, so secrets are kept in the app data folder without it. They never leave the device unless you export them with secrets. SHA-1, SHA-256 and SHA-512, 6 to 8 digits, any period from 10 to 300 seconds.';
  }

  // ---------- Actions ----------
  copyBtn.addEventListener('click', async () => {
    const e = current();
    if (!e) return;
    const r = await A.copy(e.id);
    if (r.ok) Kit.toast(`Copied the ${e.name} code. The clipboard clears in 30 seconds.`);
  });
  peekIn.addEventListener('change', () => { state.peek = peekIn.checked; const e = current(); if (e) drawTimer(e); });
  editBtn.addEventListener('click', () => { state.editing = !state.editing; drawMiddle(true); if (state.editing) nameIn.focus(); });
  editRow.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const e = current();
    if (!e) return;
    const r = await A.update(e.id, { name: nameIn.value, account: acctIn.value, group: grpIn.value });
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    state.editing = false;
    await refresh();
  });
  delBtn.addEventListener('click', async () => {
    const e = current();
    if (!e) return;
    const yes = await Kit.confirmTwoKey({ title: `Remove ${e.name}?`, body: `Its secret is deleted from this computer. If two-step sign-in is still on at ${e.name}, you will need another way to sign in there.`, confirmLabel: 'Remove entry' });
    if (!yes) return;
    await A.remove(e.id);
    Kit.toast(`${e.name} removed.`);
    await refresh();
  });
  clockBtn.addEventListener('click', async () => {
    clockBtn.disabled = true;
    clockNote.textContent = 'Checking…';
    const r = await A.checkClock();
    clockBtn.disabled = false;
    if (!r.ok) { clockNote.textContent = r.error; return; }
    state.skew = r.skew;
    clockNote.textContent = r.skew === 0 ? 'This computer\'s clock is right.' : '';
    drawSkew();
  });
  function drawSkew() {
    const s = state.skew;
    skewBox.hidden = !s || Math.abs(s) < 15;
    if (skewBox.hidden) return;
    skewBox.replaceChildren(Kit.icon('clock', 20), el('span', {}, el('strong', { text: `This computer's clock is ${Math.abs(s)} seconds ${s > 0 ? 'ahead' : 'behind'}. ` }),
      'Sites may refuse these codes. Set the time automatically in Windows Settings, Time and language.'));
    skewBox.classList.remove('is-in'); void skewBox.offsetWidth; skewBox.classList.add('is-in');
  }
  addBtn.addEventListener('click', async () => {
    const raw = state.add === 0 ? { link: linkIn.value, group: addGroup.value }
      : { name: tName.value, account: tAcct.value, secret: tSecret.value, algorithm: tAlg.value, digits: Number(tDig.value), period: Number(tPer.value), group: addGroup.value };
    const r = await A.add(raw);
    if (!r.ok) {
      addNote.textContent = r.error;
      addNote.classList.add('is-error');
      addCard.classList.remove('is-wrong'); void addCard.offsetWidth; addCard.classList.add('is-wrong');
      return;
    }
    for (const f of [linkIn, tName, tAcct, tSecret, addGroup]) f.value = '';
    state.pick = r.entry.id;
    await refresh();
    addNote.textContent = `${r.entry.name} added. Its code is on the left.`;
    Kit.toast(`${r.entry.name} added to the authenticator.`);
  });
  expList.addEventListener('click', async () => {
    const r = await A.exportList({ secrets: false });
    if (r.ok) Kit.toast(`Exported ${r.count} ${r.count === 1 ? 'entry' : 'entries'} to ${r.name}. Secrets were left out, and the file says so.`);
  });
  expAll.addEventListener('click', async () => {
    const yes = await Kit.confirmTwoKey({ title: 'Export with secrets?', body: 'The file holds every secret in plain text. Anyone with the file can make your codes. Keep it somewhere safe and delete it when you are done.', confirmLabel: 'Export with secrets' });
    if (!yes) return;
    const r = await A.exportList({ secrets: true });
    if (r.ok) Kit.toast(`Exported ${r.count} ${r.count === 1 ? 'entry' : 'entries'} with secrets to ${r.name}.`, { tone: 'warn' });
  });

  // Codes refresh every second while the page is open, and stop when it is hidden.
  function startTick() {
    if (state.timer) return;
    state.timer = setInterval(() => { if (root.hidden) { clearInterval(state.timer); state.timer = 0; return; } refresh({ structural: false }); }, 1000);
  }
  drawWays();
  ui.onShow('authenticator', async () => { await refresh(); startTick(); });
  if (ui.addCommand) ui.addCommand({ label: 'Open the authenticator', run: () => ui.showWorkspace('authenticator') });
  ui.authenticator = { refresh, state: () => state, skew: (s) => { state.skew = s; drawSkew(); } };
})();

// Words behind a lock: your own words file, sealed with a PIN or a password. Who is looking on the
// left (locked or open), with the word list and the lock itself; on the right a preview of a page
// as it shows now, and the leak scan of every place your words must not reach while locked.
// The words of an open lock live only in this window's memory (bsgUi.setOpenWords) and close
// again on Lock now, when the computer locks or sleeps, and at every start.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const L = window.BsgWordLock;
  const C = window.BsgComfort;
  const root = document.getElementById('ws-wordlock');
  if (!root || !L || !api.wordlock) return;

  let key = null;                       // the AES key of the open lock, only while it is open
  const st = { scan: null, scanning: false, at: 0 };
  const prefs = () => ui.prefs();
  const lock = () => prefs().wordsLock || null;
  const isOpen = () => !!(lock() && key && ui.openWords());
  // The words in use: the open lock's, or the plain file's when no lock is set.
  const entries = () => (lock() ? (isOpen() ? ui.openWords() : null) : prefs().wordsEntries || null);
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const put = (box, kids) => { box.replaceChildren(...[].concat(kids).flat().filter(Boolean)); };
  const word = (l) => (l && l.kind === 'password' ? 'password' : 'PIN');

  // ---------- The two columns ----------
  const left = el('section', { class: 'g-wl-card g-wl-left', 'aria-label': 'Your words and the lock' });
  const right = el('section', { class: 'g-wl-card g-wl-right', 'aria-label': 'Preview and leak scan' });
  root.classList.add('g-wl');
  root.append(el('div', { class: 'g-wl-cols' }, left, right));

  const whoSeg = el('div', { class: 'g-seg g-wl-who', role: 'group', 'aria-label': 'Who is looking' });
  const whoNote = el('p', { class: 'g-cap g-wl-whonote', 'aria-live': 'polite' });
  const listSearch = Kit.search({ label: 'your words', placeholder: 'Search your words', onChange: () => drawList() });
  const listBox = el('div', { class: 'g-wl-list', role: 'list', 'aria-label': 'Your words', dataset: { noWords: '' } });
  const listNote = el('p', { class: 'g-cap g-wl-listnote', dataset: { noWords: '' } });
  const listCap = el('p', { class: 'g-cap', dataset: { noWords: '' } });
  const lockBox = el('div', { class: 'g-wl-lock', dataset: { noWords: '' } });
  left.append(
    el('div', { class: 'g-wl-head' }, el('span', { class: 'g-wl-tile' }, Kit.icon('lock', 24)),
      el('div', {}, el('h2', { text: 'Who is looking' }), el('p', { class: 'g-cap', text: 'Your own words show only after the lock opens.' }))),
    whoSeg, whoNote,
    el('div', { class: 'g-wl-sub' },
      el('div', { class: 'g-wl-subhead' }, el('h3', { text: 'Your own word list' }), listCap),
      listSearch.el, listBox, listNote),
    lockBox);

  // Preview: ordinary app text; with the lock open, your words file swaps it like everywhere else.
  const ctaLabel = el('span', { text: 'Start the print job' });
  const cta = el('button', { type: 'button', class: 'g-btn is-filled g-wl-cta', 'aria-label': 'Start the print job', tabindex: '-1' }, Kit.icon('play', 18), ctaLabel);
  const a11y = el('code', { class: 'g-wl-a11y' });
  const step = (n, a, b) => el('li', { class: 'g-wl-step' }, el('span', { class: 'g-wl-stepn', text: `Step ${n}` }), el('span', { text: a }), el('b', { text: b }));
  const frame = el('div', { class: 'g-wl-frame' },
    el('div', { class: 'g-wl-framebar' }, el('span', { class: 'g-wl-dot' }), el('span', { class: 'g-wl-dot' }), el('span', { class: 'g-wl-dot' }),
      el('span', { class: 'g-wl-frametitle', text: 'Preview: Sending a print' }), el('span', { class: 'g-wl-state' })),
    el('div', { class: 'g-wl-page' },
      el('h3', { text: 'Sending a print to your printer' }),
      el('p', { text: 'Before you send, check that the build plate is clean and the right Ink is loaded. The app reads the Ink Dispenser slots and warns you when a colour on the plate has no matching spool.' }),
      el('ol', { class: 'g-wl-steps' }, step(1, 'Pick the printer', 'X1 Carbon, workshop'), step(2, 'Check the build plate', 'Textured PEI'), step(3, 'Confirm the Ink', 'PLA Basic, 4 slots'), step(4, 'Start the print job', '2 h 14 min, 38 g')),
      el('div', { class: 'g-wl-ctarow' }, cta, el('span', { class: 'g-cap' }, 'Accessible name: ', a11y))));
  const plainLine = el('p', { class: 'g-cap g-wl-plain', dataset: { noWords: '' } }, Kit.icon('shield', 16), el('span', { text: 'The lock and unlock dialogs always use the app\'s own words.' }));

  const scanSearch = Kit.search({ label: 'places', placeholder: 'Search the places checked', onChange: () => drawScan() });
  const scanList = el('div', { class: 'g-wl-surfaces', role: 'list', 'aria-label': 'Places checked', dataset: { noWords: '' } });
  const scanSum = el('p', { class: 'g-wl-sum', 'aria-live': 'polite', dataset: { noWords: '' } });
  const scanBar = el('div', { class: 'g-wl-bar' }, el('span'));
  const scanBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => scan() }, Kit.icon('search', 18), el('span', { text: 'Run leak scan' }));
  const fixBox = el('div', { class: 'g-wl-fix', dataset: { noWords: '' } });
  const scanCard = el('div', { class: 'g-wl-scan' },
    el('div', { class: 'g-wl-subhead' }, el('h3', { text: 'Places checked before your words show', dataset: { noWords: '' } }), el('span', { class: 'g-spacer' }), scanBtn),
    el('p', { class: 'g-cap', text: 'Every place someone else can see without the lock is read for a word only you use. Nothing is sent anywhere.', dataset: { noWords: '' } }),
    scanBar, scanSum, scanSearch.el, scanList, fixBox);
  right.append(frame, plainLine, scanCard);

  // ---------- Drawing ----------
  function drawWho() {
    const l = lock();
    const open = isOpen();
    put(whoSeg, [['locked', 'Locked', 'lock'], ['open', 'Open', 'key']].map(([v, t, ic]) => {
      const on = l ? (v === 'open') === open : v === 'open';
      return el('button', { type: 'button', 'aria-pressed': String(on), disabled: !l, dataset: { noWords: '' },
        onclick: () => (v === 'open' ? unlock() : lockNow()) }, Kit.icon(on ? 'check' : ic, 16), t);
    }));
    whoNote.textContent = !l ? (prefs().wordsEntries ? 'No lock is set, so your words show to anyone who looks at this window.' : 'Choose a words file in Preferences, Comfort and focus, then set a lock here.')
      : open ? `Open. Your words show until you lock them${l.relock ? ', this computer locks or sleeps,' : ''} or the app closes.`
        : 'Locked. The app\'s own words show everywhere until the lock opens.';
    whoNote.className = `g-cap g-wl-whonote ${!l && prefs().wordsEntries ? 'is-warn' : open ? 'is-open' : ''}`;
    root.dataset.wl = !l ? 'none' : open ? 'open' : 'locked';
    frame.querySelector('.g-wl-state').replaceChildren(Kit.icon(open || !l ? 'eye' : 'lock', 14), el('span', { text: !l ? 'No lock' : open ? 'Your words on' : 'Locked, the app\'s words', dataset: { noWords: '' } }));
  }
  function drawList() {
    const e = entries();
    const l = lock();
    const rows = e ? L.classify(e, appText()) : l ? Array.from({ length: Math.min(l.count, 6) }, (_, i) => ({ plain: '', mine: '', onlyYours: true, hidden: i })) : [];
    listCap.textContent = l ? `${l.name || 'A words file'}, ${count(l.count, 'word', 'words')}. ${e ? 'Open now.' : 'Each stays hidden while locked.'}` : e ? `${prefs().wordsFileName || 'A words file'}, ${count(rows.length, 'word', 'words')}, with no lock.` : 'No words file yet.';
    const m = listSearch.matcher();
    const shown = e ? rows.filter((r) => m.test(`${r.plain} ${r.mine}`)) : rows;
    put(listBox, shown.slice(0, 200).map((r, i) => el('div', { class: 'g-wl-row' + (r.hidden !== undefined ? ' is-hidden' : ''), role: 'listitem', style: { animationDelay: `${Math.min(i, 12) * 0.03}s` } },
      el('span', { class: 'g-wl-plainw', text: r.hidden !== undefined ? 'Hidden' : r.plain }),
      Kit.icon('arrow', 14),
      el('span', { class: 'g-wl-mine', text: r.hidden !== undefined || (l && !e) ? '•••••' : r.mine }),
      el('span', { class: 'g-spacer' }),
      e && !r.onlyYours ? el('span', { class: 'g-wl-chip is-app', text: 'App word' }) : null,
      el('span', { class: `g-wl-chip ${l ? (e ? 'is-open' : 'is-locked') : 'is-warn'}` }, Kit.icon(l ? (e ? 'key' : 'lock') : 'eye', 12), l ? (e ? 'Open' : 'Locked') : 'Shown'))));
    listNote.textContent = !rows.length ? '' : !e ? (l.count > 6 ? `${count(l.count - 6, 'more word stays', 'more words stay')} hidden too.` : `${count(l.count, 'word stays', 'words stay')} hidden until the lock opens.`) : !shown.length ? 'No word matches this search.' : shown.length > 200 ? `Showing 200 of ${shown.length}.` : `${count(shown.length, 'word', 'words')} shown of ${rows.length}.`;
  }
  function drawLock() {
    const l = lock();
    const btn = (label, icon, run, extra = {}) => el('button', { type: 'button', class: `g-btn ${extra.cls || 'is-tonal'}`, dataset: extra.cta ? { g: 'cta' } : {}, disabled: !!extra.off, onclick: run }, Kit.icon(icon, 18), label);
    const sw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Lock again when this computer locks or sleeps', checked: !l || l.relock, disabled: !l });
    sw.addEventListener('change', async () => { await ui.setPref('wordsLock', { ...lock(), relock: sw.checked }); draw(); });
    put(lockBox, [
      el('div', { class: 'g-wl-subhead' }, el('h3', { text: 'The lock' }), el('span', { class: 'g-spacer' }),
        el('span', { class: `g-wl-gate ${l ? (isOpen() ? 'is-open' : 'is-locked') : 'is-none'}` }, Kit.icon(l ? 'lock' : 'warn', 14), l ? `${word(l) === 'PIN' ? 'PIN' : 'Password'} set` : 'No lock')),
      el('p', { class: 'g-cap', text: l ? `Your words are sealed in the settings file with AES-GCM; the ${word(l)} itself is never kept. A forgotten ${word(l)} cannot be recovered, only cleared with the words.` : 'Set a PIN or a password to seal your words in the settings file and hide them until it is entered.' }),
      el('div', { class: 'g-wl-lockbtns' },
        l ? null : btn('Set a lock', 'lock', () => setLock(), { cls: 'is-filled', cta: true, off: !prefs().wordsEntries }),
        l && !isOpen() ? btn('Open', 'key', () => unlock(), { cls: 'is-filled', cta: true }) : null,
        l && isOpen() ? btn('Lock now', 'lock', () => lockNow(), { cls: 'is-filled', cta: true }) : null,
        l ? btn(`Change ${word(l)}`, 'edit', () => changeLock()) : null,
        l ? btn('Take the lock off', 'x', () => removeLock(), { cls: 'is-text' }) : null),
      el('label', { class: 'g-wl-swrow' }, el('span', { class: 'g-switch' }, sw, el('span')), el('span', { text: 'Lock again when this computer locks or sleeps' })),
    ]);
  }
  function drawA11y() { a11y.textContent = cta.getAttribute('aria-label') || ''; }
  function drawScan() {
    const r = st.scan;
    const m = scanSearch.matcher();
    const items = L.SURFACES.filter((s) => m.test(`${s.name} ${s.help}`));
    scanBtn.disabled = st.scanning || !(lock() || prefs().wordsEntries);
    scanBtn.lastChild.textContent = st.scanning ? 'Scanning' : lock() && !isOpen() ? 'Open and scan' : r ? 'Scan again' : 'Run leak scan';
    put(scanList, items.length ? items.map((s, i) => {
      const got = r && r.results[s.id];
      const tone = !got ? 'wait' : got.state;
      return el('div', { class: `g-wl-surface is-${tone}`, role: 'listitem', style: { animationDelay: `${i * 0.06}s` } },
        el('span', { class: 'g-wl-sdot' }, tone === 'ok' ? Kit.icon('check', 14) : tone === 'leak' ? Kit.icon('warn', 14) : tone === 'none' ? Kit.icon('minus', 14) : null),
        el('div', { class: 'g-wl-stext' }, el('strong', { text: s.name }), el('span', { class: 'g-cap', text: got ? got.note : s.help })));
    }) : el('p', { class: 'g-cap', text: 'No place matches this search.' }));
    const leaks = r ? Object.values(r.results).filter((x) => x.state === 'leak').length : 0;
    const looked = r ? Object.values(r.results).filter((x) => x.state !== 'none').length : 0;
    scanSum.textContent = !r ? 'Not scanned yet. The scan needs your words, so a lock has to be open.'
      : leaks ? `${count(leaks, 'place shows', 'places show')} a word only you use. Scanned at ${Kit.time ? Kit.time(r.at) : new Date(r.at).toTimeString().slice(0, 5)}.`
        : `${looked} of ${L.SURFACES.length} places checked, ordinary words only. ${r.phrases ? count(r.phrases, 'word is', 'words are') : 'No word is'} only yours.`;
    scanSum.className = `g-wl-sum ${!r ? '' : leaks ? 'is-leak' : 'is-ok'}`;
    scanCard.classList.toggle('is-alarm', !!leaks);
    scanBar.classList.toggle('is-run', st.scanning);
    scanBar.firstChild.style.width = r || st.scanning ? '100%' : '0%';
    const fixes = [];
    if (r && r.results.settings && r.results.settings.state === 'leak' && !lock()) fixes.push(el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => setLock() }, Kit.icon('lock', 16), 'Set a lock to seal them'));
    if (r && ['backup', 'settings'].some((k) => r.results[k] && r.results[k].state === 'leak') && lock()) fixes.push(el('button', { type: 'button', class: 'g-btn is-tonal', onclick: async () => { const x = await api.wordlock.freshBackup(); if (!x.ok) Kit.toast(x.error, { error: true }); else { Kit.toast('The settings backup is a fresh copy now.'); scan(); } } }, Kit.icon('refresh', 16), 'Refresh the backup'));
    if (r && r.results.window && r.results.window.state === 'leak' && !lock()) fixes.push(el('span', { class: 'g-cap', text: 'With no lock, your words are meant to show; set one to hide them.' }));
    put(fixBox, fixes);
  }
  function draw() { drawWho(); drawList(); drawLock(); drawScan(); requestAnimationFrame(drawA11y); }

  // The app's own English: the wording file's texts and what the window shows with your words off.
  let wordingText = '';
  api.wording && api.wording().then((d) => { const out = []; const walk = (v, k) => { if (typeof k === 'string' && /[a-z]/i.test(k)) out.push(k); if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) walk(vv, kk); }; walk(d); wordingText = out.join('\n'); }).catch(() => {});
  let shownText = '';
  const appText = () => `${wordingText}\n${shownText}`;

  // ---------- The dialogs. They carry data-no-words, so your words never show in them. ----------
  const DIALOG_TEXT = ['Seal your words behind a lock?', 'Open your words', 'Change the lock', 'Take the lock off your words?', 'Clear your words and the lock?'];
  function lockDialog({ title, intro, needNew, needOld, oldKind, confirm, icon }) {
    let kind = 'pin';
    let fOld, fNew, fRep;
    return Kit.dialog({ title, dismissValue: null, body: (done, box) => {
      box.dataset.noWords = '';
      box.classList.add('g-wl-dialog');
      const err = el('p', { class: 'g-perr', role: 'alert', hidden: true });
      const say = (t) => { err.textContent = t; err.hidden = false; };
      const o = el('input', { id: 'wl-old', class: 'g-field', type: 'password', 'data-autofocus': '', inputmode: oldKind === 'pin' ? 'numeric' : 'text', placeholder: `The ${oldKind === 'password' ? 'password' : 'PIN'}` });
      const a = el('input', { id: 'wl-new', class: 'g-field', type: 'password', inputmode: 'numeric', ...(needOld ? {} : { 'data-autofocus': '' }) });
      const b = el('input', { id: 'wl-repeat', class: 'g-field', type: 'password', inputmode: 'numeric', placeholder: 'The same again' });
      if (needOld) fOld = window.BsgPasswordField(o, oldKind === 'password' ? { label: 'Password', show: 'Show password', hide: 'Hide password' } : { label: 'PIN', show: 'Show PIN', hide: 'Hide PIN' });
      if (needNew) { fNew = window.BsgPasswordField(a, { label: 'New PIN', show: 'Show the new lock', hide: 'Hide the new lock' }); fRep = window.BsgPasswordField(b, { label: 'Confirm', show: 'Show the confirmation', hide: 'Hide the confirmation' }); }
      const seg = el('div', { class: 'g-seg', role: 'radiogroup', 'aria-label': 'Kind of lock' });
      const pick = (k) => {
        if (kind !== k) { fNew?.clear(); fRep?.clear(); }
        kind = k;
        fNew?.describe(k === 'pin' ? { label: 'New PIN', show: 'Show the new PIN', hide: 'Hide the new PIN' } : { label: 'New password', show: 'Show the new password', hide: 'Hide the new password' });
        for (const x of seg.children) { const on = x.dataset.v === k; x.setAttribute('aria-checked', String(on)); x.setAttribute('aria-pressed', String(on)); }
        a.placeholder = k === 'pin' ? '4 to 12 digits' : '6 to 64 characters';
        a.inputMode = b.inputMode = k === 'pin' ? 'numeric' : 'text';
      };
      for (const [k, label] of [['pin', 'PIN'], ['password', 'Password']]) seg.append(el('button', { type: 'button', role: 'radio', dataset: { v: k }, onclick: () => pick(k) }, Kit.icon('check', 16), label));
      if (needNew) pick('pin');
      const go = async () => {
        fOld?.mask(); fNew?.mask(); fRep?.mask();
        if (needNew) {
          const p = C.lockProblem(kind, a.value);
          if (p) return say(p);
          if (a.value !== b.value) return say('The two are not the same.');
        }
        const res = await confirm({ old: needOld ? fOld.take() : '', secret: needNew ? fNew.take() : '', kind, say });
        fRep?.clear();
        if (res) done(res); else o.select();
      };
      for (const i of [o, a, b]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      return [el('p', { text: intro }),
        needOld ? fOld.row : null,
        needNew ? el('div', { class: 'g-school-form' }, el('span', { class: 'g-lbl', text: 'Kind of lock' }), seg, fNew.row, fRep.row) : null,
        err,
        el('div', { class: 'g-dialog-actions' },
          el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(null) }, Kit.icon('x', 18), 'Cancel'),
          el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: go }, Kit.icon(icon, 18), title.startsWith('Open') ? 'Open' : title.startsWith('Change') ? 'Change' : title.startsWith('Take') ? 'Take it off' : 'Seal them'))].filter(Boolean);
    }, actions: [] }).finally(() => { fOld?.release(); fNew?.release(); fRep?.release(); });
  }

  async function writeLock(next, words) {
    let r = await ui.setPref('wordsLock', next);
    if (!r.ok) return false;
    r = await ui.setPref('wordsEntries', null);
    await ui.setPref('wordsFileName', '');
    await ui.setPref('wordsBytes', 0);
    const fresh = await api.wordlock.freshBackup();
    if (!fresh.ok) Kit.toast(fresh.error, { error: true });
    ui.setOpenWords(words);
    return r.ok;
  }
  async function setLock(words = prefs().wordsEntries, meta = { name: prefs().wordsFileName, bytes: prefs().wordsBytes }) {
    if (!words) { Kit.toast('Choose a words file first, in Preferences, Comfort and focus.', { tone: 'warn' }); return false; }
    const relock = lock() ? lock().relock : true;
    const res = await lockDialog({ title: 'Seal your words behind a lock?', needNew: true, icon: 'lock',
      intro: `${count(Object.keys(words).length, 'word', 'words')} will be sealed in the settings file, and the backup is replaced with a fresh copy. They show only after the lock opens.`,
      confirm: async ({ secret, kind }) => { const s = await L.seal(words, secret, kind, { ...meta, relock }); return s; } });
    if (!res) return false;
    key = res.key;
    if (!(await writeLock(res.lock, words))) { key = null; return false; }
    Kit.toast('Your words are sealed behind the lock and open now. Lock now hides them.', { ms: 8000 });
    st.scan = null; draw();
    return true;
  }
  async function unlock() {
    const l = lock();
    if (!l || isOpen()) return isOpen();
    const res = await lockDialog({ title: 'Open your words', needOld: true, oldKind: l.kind, icon: 'key',
      intro: `Enter the ${word(l)} for your words file. They show in this window until you lock them again.`,
      confirm: async ({ old, say }) => {
        try { const o = await L.open(l, old); if (!o) say(`That ${word(l)} is not the one set for your words.`); return o; }
        catch { say('The sealed words could not be read. Clear them and choose the file again.'); return null; }
      } });
    if (!res) return false;
    key = res.key;
    ui.setOpenWords(res.entries);
    Kit.toast('Your words are open in this window.');
    draw();
    return true;
  }
  function lockNow(why) {
    if (!lock()) return;
    const was = isOpen();
    key = null;
    ui.setOpenWords(null);
    if (was) Kit.toast(why ? `Your words locked themselves because this computer ${why === 'suspend' ? 'went to sleep' : 'locked its screen'}.` : 'Your words are locked. The app\'s own words show everywhere.');
    draw();
  }
  async function changeLock() {
    const l = lock();
    if (!l) return;
    let words = isOpen() ? ui.openWords() : null;
    const res = await lockDialog({ title: 'Change the lock', needOld: true, needNew: true, oldKind: l.kind, icon: 'edit',
      intro: `Enter the ${word(l)} set now, then the new one. Your words are sealed again with the new lock.`,
      confirm: async ({ old, secret, kind, say }) => {
        const o = await L.open(l, old).catch(() => null);
        if (!o) { say(`That ${word(l)} is not the one set for your words.`); return null; }
        words = o.entries;
        return L.seal(words, secret, kind, { name: l.name, bytes: l.bytes, relock: l.relock });
      } });
    if (!res) return;
    key = res.key;
    await writeLock(res.lock, words);
    Kit.toast('The lock is changed, and your words are open.');
    draw();
  }
  async function removeLock() {
    const l = lock();
    if (!l) return;
    const res = await lockDialog({ title: 'Take the lock off your words?', needOld: true, oldKind: l.kind, icon: 'x',
      intro: `Your words go back into the settings file as plain text and show to anyone who looks at this window. Enter the ${word(l)} to confirm.`,
      confirm: async ({ old, say }) => { const o = await L.open(l, old).catch(() => null); if (!o) say(`That ${word(l)} is not the one set for your words.`); return o; } });
    if (!res) return;
    await ui.setPref('wordsEntries', res.entries);
    await ui.setPref('wordsFileName', l.name);
    await ui.setPref('wordsBytes', l.bytes);
    await ui.setPref('wordsLock', null);
    key = null;
    ui.setOpenWords(null);
    Kit.toast('The lock is off. Your words show without it now.');
    st.scan = null; draw();
  }
  // A new words file while the lock is open: sealed with the same lock.
  async function replace(words, meta) {
    if (!isOpen()) return false;
    const next = await L.reseal(lock(), key, words, meta);
    if (!(await writeLock(next, words))) return false;
    Kit.toast('Your new words file is sealed behind the lock and open now.');
    draw();
    return true;
  }
  async function clearAll() {
    const l = lock();
    if (!l) return;
    const yes = await Kit.confirmTwoKey({ title: 'Clear your words and the lock?', body: `${count(l.count, 'sealed word leaves', 'sealed words leave')} this computer's settings with the lock. The app's own wording comes back everywhere.`, confirmLabel: 'Clear words' });
    if (!yes) return;
    await ui.setPref('wordsLock', null);
    await ui.setPref('wordsEntries', null);
    await api.wordlock.freshBackup();
    key = null;
    ui.setOpenWords(null);
    Kit.toast('Your words and their lock are cleared.');
    st.scan = null; draw();
  }

  // ---------- The leak scan ----------
  const ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
  function windowText() {
    const out = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) out.push(n.data);
    for (const e of document.body.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) for (const a of ATTRS) if (e.hasAttribute(a)) out.push(e.getAttribute(a));
    return out.join('\n');
  }
  // The settings file with the sealed box taken out, so its letters are not read as words.
  function settingsText(raw) {
    if (raw == null) return null;
    try { const o = JSON.parse(raw); if (o && o.wordsLock) o.wordsLock = { ...o.wordsLock, salt: '', check: '', iv: '', data: '' }; return JSON.stringify(o); } catch { return raw; }
  }
  async function scan() {
    if (st.scanning) return;
    if (lock() && !isOpen() && !(await unlock())) return;
    const words = entries();
    if (!words) return;
    st.scanning = true; drawScan();
    const results = {};
    const say = (id, state, note) => { results[id] = { state, note }; };
    // The window with your words off: with a lock, it is closed for one synchronous look and opened again.
    let locked = '';
    if (lock()) {
      ui.setOpenWords(null); draw();
      locked = windowText();
      ui.setOpenWords(words); draw();
    } else locked = null;
    shownText = locked || '';
    const phrases = L.classify(words, appText()).filter((r) => r.onlyYours).map((r) => r.mine);
    const check = (id, text, ok, none) => {
      if (text == null) return say(id, 'none', none);
      const hit = L.findIn(text, phrases);
      say(id, hit.length ? 'leak' : 'ok', hit.length ? `${count(hit.length, 'word only you use was', 'words only you use were')} found here.` : ok);
    };
    if (locked == null) say('window', prefs().wordsEntries ? 'leak' : 'ok', 'No lock is set, so your words show in the window to anyone looking.');
    else check('window', locked, 'With the lock closed, every text and accessible name uses ordinary words.');
    check('title', document.title, `The title is ${document.title}.`);
    const files = await api.wordlock.files().catch(() => ({}));
    check('settings', settingsText(files.settings), lock() ? 'Your words are sealed; only the box is in the file.' : 'Ordinary words only.', 'There is no settings file yet.');
    check('backup', settingsText(files.backup), 'The backup holds ordinary words only.', 'There is no backup yet.');
    check('aside', settingsText(files.aside), 'The set-aside copy holds ordinary words only.', 'No damaged settings were set aside.');
    const probs = ui.problems ? ui.problems.list() : [];
    check('problems', probs.map((p) => `${p.code}  ${p.title}\n${p.happened}\n${p.kept}\n${p.recover}`).join('\n'), `${count(probs.length, 'report reads', 'reports read')} ordinary words only.`);
    check('dialogs', DIALOG_TEXT.join('\n'), 'They are drawn outside your words file.');
    st.scan = { at: Date.now(), results, phrases: phrases.length };
    st.scanning = false;
    draw();
  }

  // ---------- Hooks ----------
  api.wordlock.onSystemLock((why) => { if (isOpen() && lock().relock) lockNow(why); });
  ui.onPrefs(() => { if (!lock()) key = null; if (!root.hidden) draw(); });
  ui.wordLock = { isSet: () => !!lock(), isOpen, replace, clearAll, unlock, lockNow, setLock, scan, state: () => ({ ...st, open: isOpen() }) };
  ui.onShow && ui.onShow('wordlock', () => draw());
  ui.addCommand && ui.addCommand({ label: 'Words behind a lock', icon: 'lock', run: () => ui.showWorkspace('wordlock') });
  ui.addCommand && ui.addCommand({ label: 'Lock your words now', icon: 'lock', when: () => isOpen(), run: () => lockNow() });
  ui.addCommand && ui.addCommand({ label: 'Open your words', icon: 'key', when: () => !!lock() && !isOpen(), run: () => unlock() });
  draw();
})();

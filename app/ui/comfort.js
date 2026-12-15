// Comfort and focus in the window: the emoji beside titles and notices, your own words file
// (chosen or dropped on the window), School mode with its lock, the schedule editor, and the
// five focus modes. The rules themselves are in lib/comfort.js; what is drawn in place of the
// app's wording is done by wording.js.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const C = window.BsgComfort;
  const $ = (id) => document.getElementById(id);
  const prefs = () => ui.prefs();
  const look = () => ui.look();
  const kib = (n) => (n >= 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${n} bytes`);
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // ---------- One face beside dialog titles and notices ----------
  const level = () => (look().language === 'yue' ? look().playfulYue : look().playfulEn);
  function face(node) {
    if (!look().emoji || node.querySelector(':scope > .g-face, :scope > h2 > .g-face, :scope > span > .g-face')) return;
    const span = (kind) => el('span', { class: 'g-face', 'aria-hidden': 'true', dataset: { noWords: '' }, text: C.faceFor(kind, level()) });
    if (node.classList.contains('g-toast')) {
      const kind = node.classList.contains('is-danger') ? 'danger' : node.classList.contains('is-warn') ? 'warn' : 'ok';
      const text = node.children[1];
      if (text) text.prepend(span(kind));
    } else if (node.classList.contains('g-dialog')) {
      const h = node.querySelector(':scope > h2');
      if (!h) return;
      const kind = node.getAttribute('role') === 'alertdialog' ? 'alarm' : node.querySelector('.g-2k-key, .g-btn.is-danger') ? 'confirm' : 'ok';
      h.prepend(span(kind));
    }
  }
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches('.g-toast, .g-dialog')) face(n);
      for (const k of n.querySelectorAll ? n.querySelectorAll('.g-toast, .g-dialog') : []) face(k);
    }
  }).observe(document.body, { childList: true, subtree: true });
  let emojiWas = null;
  function emojiFollow() {
    const on = !!look().emoji;
    if (on === emojiWas) return;
    emojiWas = on;
    if (!on) for (const f of document.querySelectorAll('.g-face')) f.remove();
  }

  // ---------- Your own words file ----------
  async function useWordsText(text, name, bytes) {
    let entries;
    try { entries = C.checkWords(text); }
    catch (err) { Kit.toast(`${name} was refused: ${err.message}. Nothing changed.`, { error: true, ms: 9000 }); return false; }
    if (ui.inForce().school) { Kit.toast(`${C.schoolName(prefs())} is on, and it leaves your words file out. The file was not used.`, { tone: 'warn' }); return false; }
    // Behind a lock, a new file is sealed with the open lock; a closed lock has to be opened first.
    if (prefs().wordsLock) {
      if (!ui.wordLock || !ui.wordLock.isOpen()) { Kit.toast('Your words are behind a lock. Open it on Words behind a lock first; the new file was not used.', { tone: 'warn', ms: 9000 }); return false; }
      return ui.wordLock.replace(entries, { name: String(name).slice(0, 200).replace(/[\u0000-\u001f<>]/g, ' '), bytes });
    }
    const before = { entries: prefs().wordsEntries, name: prefs().wordsFileName, bytes: prefs().wordsBytes };
    const r = await ui.setPref('wordsEntries', entries);
    if (!r.ok) return false;
    await ui.setPref('wordsFileName', String(name).slice(0, 200).replace(/[\u0000-\u001f<>]/g, ' '));
    await ui.setPref('wordsBytes', bytes);
    const undo = async () => {
      await ui.setPref('wordsEntries', before.entries);
      await ui.setPref('wordsFileName', before.name || '');
      await ui.setPref('wordsBytes', before.bytes || 0);
      Kit.toast(before.entries ? 'Your earlier words file is back.' : 'Your words file is no longer used. The app\'s own wording is back.');
    };
    Kit.toast('Your words file is in use.', { ms: 9000, action: { label: 'Undo', icon: 'undo', run: undo } });
    return true;
  }
  function wordsFile() {
    const input = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    input.addEventListener('change', async () => {
      const f = input.files[0];
      input.remove();
      if (!f) return;
      if (f.size > C.LIMIT.bytes) { Kit.toast(`${f.name} was refused: it is larger than 256 KiB. Nothing changed.`, { error: true }); return; }
      await useWordsText(await f.text(), f.name, f.size);
    });
    document.body.append(input);
    input.click();
  }
  // A .json file dropped anywhere on the window is read as a words file; every other file goes on
  // to the screen it was dropped on.
  const isJson = (e) => [...(e.dataTransfer && e.dataTransfer.items ? e.dataTransfer.items : [])].some((i) => i.kind === 'file' && /json/.test(i.type));
  let dropCard = null;
  // A path box's drop helper takes its own drops, words files included.
  const onPathDrop = (e) => !!(e.target && e.target.closest && e.target.closest('[data-path-drop], .g-pathbox'));
  window.addEventListener('dragover', (e) => {
    if (!isJson(e) || onPathDrop(e)) return;
    e.preventDefault(); e.stopPropagation();
    if (!dropCard) {
      dropCard = el('div', { class: 'g-wdrop', 'aria-hidden': 'true' }, el('div', { class: 'g-glass g-wdrop-card', dataset: { g: 'dialog' } },
        el('span', { class: 'g-wdrop-ic' }, Kit.icon('text', 34)), el('b', { text: 'Drop a words file anywhere on this window' }),
        el('span', { class: 'g-cap', text: 'It is checked with the same rules as Preferences. A refused file changes nothing.' })));
      document.body.append(dropCard);
      requestAnimationFrame(() => dropCard && dropCard.classList.add('is-in'));
    }
  }, true);
  const dropEnd = () => { if (dropCard) { dropCard.remove(); dropCard = null; } };
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) dropEnd(); }, true);
  window.addEventListener('drop', async (e) => {
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (!f || !/\.json$/i.test(f.name) || onPathDrop(e)) { dropEnd(); return; }
    e.preventDefault(); e.stopPropagation();
    dropEnd();
    if (f.size > C.LIMIT.bytes) { Kit.toast(`${f.name} was refused: it is larger than 256 KiB. Nothing changed.`, { error: true }); return; }
    await useWordsText(await f.text(), f.name, f.size);
  }, true);

  async function wordsClear() {
    if (prefs().wordsLock) { if (ui.wordLock) await ui.wordLock.clearAll(); return; }
    const e = prefs().wordsEntries;
    if (!e) { Kit.toast('There is no words file to clear.', { tone: 'warn' }); return; }
    const n = Object.keys(e).length;
    const yes = await Kit.confirmTwoKey({ title: 'Clear your words file?', body: `${count(n, 'personal word leaves', 'personal words leave')} this computer's settings. The app's own wording comes back everywhere.`, confirmLabel: 'Clear words' });
    if (!yes) return;
    await ui.setPref('wordsEntries', null);
    await ui.setPref('wordsFileName', '');
    await ui.setPref('wordsBytes', 0);
    Kit.toast('Your words file is cleared. The app\'s own wording is back.');
  }

  function wordsList() {
    if (prefs().wordsLock) { ui.showWorkspace('wordlock'); return; }
    const e = prefs().wordsEntries;
    if (!e) { Kit.toast('There is no words file yet. Choose one, or drop it on the window.', { tone: 'warn' }); return; }
    const pairs = Object.entries(e);
    const body = el('tbody');
    const note = el('p', { class: 'g-cap' });
    const search = Kit.search({ label: 'words in the file', placeholder: 'Search your words', onChange: () => draw() });
    function draw() {
      const m = search.matcher();
      const hits = pairs.filter(([k, v]) => m.test(`${k} ${v}`));
      body.textContent = '';
      for (const [k, v] of hits.slice(0, 300)) body.append(el('tr', {}, el('td', { text: k }), el('td', {}, Kit.icon('arrow', 14)), el('td', { text: v })));
      note.textContent = hits.length ? (hits.length > 300 ? `Showing 300 of ${hits.length} matches.` : `${count(hits.length, 'word', 'words')} shown of ${pairs.length}.`) : 'No word matches this search.';
    }
    draw();
    Kit.dialog({ title: 'Words in your file', wide: true, dismissValue: true,
      body: [el('div', { class: 'g-words-head', dataset: { noWords: '' } }, search.el), el('div', { class: 'g-words-table', dataset: { noWords: '' } },
        el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'The app\'s word' }), el('th', { 'aria-label': 'becomes' }), el('th', { text: 'Your word' }))), body)), note],
      actions: [{ label: 'Close', value: true, kind: 'tonal', icon: 'check' }] });
  }

  // ---------- School mode ----------
  const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  async function digest(secret, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)), iterations: 150000 }, key, 256);
    return b64(bits);
  }
  function lockLabels(kind) {
    return kind === 'pin'
      ? { label: 'PIN', show: 'Show PIN', hide: 'Hide PIN' }
      : { label: 'Password', show: 'Show password', hide: 'Hide password' };
  }
  async function school() {
    const s = prefs().school || { on: false, lock: null };
    const name = C.schoolName(prefs());
    if (!s.on) {
      const need = !s.lock;
      let kind = 'pin';
      let first, repeat;
      const yes = await Kit.dialog({ title: `Turn on ${name}?`, dismissValue: false, body: (done, box) => {
        box.classList.add('g-school-box');
        const err = el('p', { class: 'g-perr', role: 'alert', hidden: true });
        const a = el('input', { id: 'school-lock', class: 'g-field', type: 'password', inputmode: 'numeric', 'data-autofocus': '' });
        const b = el('input', { id: 'school-repeat', class: 'g-field', type: 'password', inputmode: 'numeric', placeholder: 'The same again' });
        if (need) {
          first = window.BsgPasswordField(a, lockLabels(kind));
          repeat = window.BsgPasswordField(b, { label: 'Confirm lock', show: 'Show lock confirmation', hide: 'Hide lock confirmation' });
        }
        const seg = el('div', { class: 'g-seg', role: 'radiogroup', 'aria-label': 'How turning it off is confirmed' });
        const pick = (k) => {
          if (kind !== k) { first?.clear(); repeat?.clear(); }
          kind = k;
          first?.describe(lockLabels(kind));
          for (const x of seg.children) { const on = x.dataset.v === k; x.setAttribute('aria-checked', String(on)); x.setAttribute('aria-pressed', String(on)); }
          a.placeholder = k === 'pin' ? '4 to 12 digits' : '6 to 64 characters';
          a.setAttribute('aria-label', k === 'pin' ? 'PIN' : 'Password');
          a.inputMode = b.inputMode = k === 'pin' ? 'numeric' : 'text';
        };
        for (const [k, label] of [['pin', 'PIN'], ['password', 'Password']]) seg.append(el('button', { type: 'button', role: 'radio', dataset: { v: k }, onclick: () => pick(k) }, Kit.icon('check', 16), label));
        pick('pin');
        const go = async () => {
          if (need) {
            first.mask(); repeat.mask();
            const p = C.lockProblem(kind, a.value);
            if (p) { err.textContent = p; err.hidden = false; return; }
            if (a.value !== b.value) { err.textContent = 'The two are not the same.'; err.hidden = false; return; }
            const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
            repeat.clear();
            const hash = await digest(first.take(), salt);
            await ui.setPref('school', { on: true, lock: { kind, salt, hash } });
          } else await ui.setPref('school', { on: true, lock: s.lock });
          done(true);
        };
        for (const i of [a, b]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
        return [
          el('p', { text: `English only, serious wording, no words file and the shipped name, until it is turned off. The rows it leaves out are hidden in Preferences.` }),
          need ? el('div', { class: 'g-school-form' },
            el('span', { class: 'g-lbl', text: 'How turning it off is confirmed' }), seg, first.row, repeat.row, err,
            el('p', { class: 'g-cap', text: 'This optional lock controls School mode only. It is separate from signing in to a hosted workspace.' }))
            : el('p', { class: 'g-cap', text: 'It turns on with the lock you set before.' }),
          el('div', { class: 'g-dialog-actions' },
            el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(false) }, Kit.icon('x', 18), 'Keep it off'),
            el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: go }, Kit.icon('lock', 18), `Turn on ${name}`)),
        ];
      }, actions: [] }).finally(() => { first?.release(); repeat?.release(); });
      if (yes) Kit.toast(`${name} is on.`);
      return;
    }
    let unlock;
    const yes = await Kit.dialog({ title: `Turn off ${name}?`, dismissValue: false, body: (done) => {
      const err = el('p', { class: 'g-perr', role: 'alert', hidden: true });
      const word = s.lock && s.lock.kind === 'password' ? 'password' : 'PIN';
      const a = el('input', { id: 'school-unlock', class: 'g-field', type: 'password', placeholder: `The ${word}`, 'data-autofocus': '', inputmode: word === 'PIN' ? 'numeric' : 'text' });
      if (s.lock) unlock = window.BsgPasswordField(a, lockLabels(s.lock.kind));
      const go = async () => {
        if (s.lock && (await digest(unlock.take(), s.lock.salt)) !== s.lock.hash) { err.textContent = `That ${word} is not the one set for ${name}.`; err.hidden = false; a.select(); return; }
        await ui.setPref('school', { on: false, lock: s.lock });
        done(true);
      };
      a.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      return [el('p', { text: s.lock ? 'Enter the optional School mode lock. This does not sign you in to a hosted workspace.' : 'No lock was set, so it turns off at once.' }),
        s.lock ? unlock.row : null, err,
        el('div', { class: 'g-dialog-actions' },
          el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(false) }, Kit.icon('x', 18), 'Keep it on'),
          el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: go }, Kit.icon('key', 18), 'Turn off'))];
    }, actions: [] }).finally(() => unlock?.release());
    if (yes) Kit.toast(`${name} is off. The rows it left out are back.`);
  }

  // ---------- Settings on a schedule ----------
  const pad = (n) => String(n).padStart(2, '0');
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  // The week as seven lanes, Monday first, with a bar for each hour range a rule is on.
  function weekChart(rules, now = new Date()) {
    const order = [1, 2, 3, 4, 5, 6, 0];
    const grid = el('div', { class: 'g-sched-week', role: 'img', 'aria-label': `The week with ${count(rules.length, 'rule', 'rules')}` });
    grid.append(el('span'), el('div', { class: 'g-sched-hours' }, ['00:00', '06:00', '12:00', '18:00', '24:00'].map((h) => el('span', { text: h }))));
    // Each switched-on rule gets its own thin band and colour in every day's lane, matching its number in the list.
    const shown = rules.map((r, i) => ({ r, i })).filter(({ r }) => r.enabled !== false);
    const band = shown.length > 4 ? 3 : shown.length > 2 ? 4 : 6;
    for (const d of order) {
      const lane = el('div', { class: 'g-sched-lane' });
      lane.style.height = `${Math.max(14, 4 + shown.length * (band + 1))}px`;
      for (const [k, { r, i }] of shown.entries()) {
        const bars = [];
        const on = (day) => r.days === 'every' || r.days.includes(day);
        const a = mins(r.from), b = mins(r.to);
        if (a === b) { if (on(d)) bars.push([0, 1440]); }
        else if (a < b) { if (on(d)) bars.push([a, b]); }
        else { if (on(d)) bars.push([a, 1440]); if (on((d + 6) % 7)) bars.push([0, b]); }
        for (const [x, y] of bars) {
          const bar = el('i', { class: `g-sched-bar is-c${i % 6}`, title: C.describeRule(r) });
          bar.style.left = `${(x / 1440) * 100}%`; bar.style.width = `${Math.max(0.6, ((y - x) / 1440) * 100)}%`;
          bar.style.top = `${2 + k * (band + 1)}px`; bar.style.height = `${band}px`;
          lane.append(bar);
        }
      }
      if (d === now.getDay()) {
        const nowLine = el('i', { class: 'g-sched-now' });
        nowLine.style.left = `${((now.getHours() * 60 + now.getMinutes()) / 1440) * 100}%`;
        lane.append(nowLine);
      }
      grid.append(el('b', { text: C.DAYS[d] }), lane);
    }
    return grid;
  }
  function scheduleEdit() {
    let rules = (prefs().rules || []).map((r) => ({ ...r }));
    const list = el('div', { class: 'g-sched-list', role: 'list' });
    const chartBox = el('div');
    const inForce = el('p', { class: 'g-cap g-sched-force' });
    const err = el('p', { class: 'g-perr', role: 'alert', hidden: true });
    const save = async () => { const r = await ui.setPref('rules', rules); if (!r.ok) { err.textContent = r.error; err.hidden = false; } };
    function draw() {
      list.textContent = '';
      const active = new Set(ui.inForce().active);
      if (!rules.length) list.append(el('p', { class: 'g-cap', text: 'No rules yet. Add one below.' }));
      rules.forEach((r, i) => {
        const sw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': `Rule ${r.label || C.describeRule(r)} on` });
        sw.checked = r.enabled !== false;
        sw.addEventListener('change', async () => { rules[i] = { ...r, enabled: sw.checked }; await save(); draw(); });
        list.append(el('div', { class: `g-sched-row${active.has(r.id) ? ' is-on' : ''}`, role: 'listitem' },
          el('span', { class: `g-sched-k is-c${i % 6}`, text: String(i + 1) }),
          el('div', { class: 'g-grow' }, el('b', { text: r.label || C.describeRule(r) }), el('span', { class: 'g-cap', text: r.label ? C.describeRule(r) : (active.has(r.id) ? 'In force now' : 'Not in force now') })),
          active.has(r.id) ? el('span', { class: 'g-chip is-ok', text: 'Now' }) : null,
          el('label', { class: 'g-switch' }, sw, el('span')),
          el('button', { type: 'button', class: 'g-ibtn', 'aria-label': `Remove rule ${i + 1}`, title: 'Remove', onclick: async () => { rules.splice(i, 1); await save(); draw(); } }, Kit.icon('trash', 18))));
      });
      chartBox.textContent = '';
      chartBox.append(weekChart(rules));
      const now = ui.inForce();
      const parts = Object.entries(now.because).filter(([, why]) => /^Schedule/.test(why)).map(([k]) => `${C.SCHEDULE[k] ? C.SCHEDULE[k].label : k}: ${C.valueLabel(k, now.values[k])}`);
      inForce.textContent = parts.length ? `In force now: ${parts.join(', ')}. Your saved settings stay as they are.` : 'No rule is in force now. Your saved settings are in use.';
    }
    // The form for a new rule.
    const setting = el('select', { 'aria-label': 'Setting' }, Object.entries(C.SCHEDULE).map(([k, s]) => el('option', { value: k, text: s.label })));
    const value = el('select', { 'aria-label': 'Value' });
    const fillValues = () => { value.textContent = ''; for (const [v, label] of C.SCHEDULE[setting.value].values) value.append(el('option', { value: v, text: label })); };
    fillValues();
    setting.addEventListener('change', fillValues);
    const days = el('select', { 'aria-label': 'Days' }, [['every', 'Every day'], ['week', 'Weekdays'], ['end', 'Weekends']].map(([v, t]) => el('option', { value: v, text: t })));
    const from = el('input', { class: 'g-field', type: 'text', value: '21:00', 'aria-label': 'From, 24-hour clock', placeholder: '21:00', maxlength: '5' });
    const to = el('input', { class: 'g-field', type: 'text', value: '07:00', 'aria-label': 'To, 24-hour clock', placeholder: '07:00', maxlength: '5' });
    const label = el('input', { class: 'g-field', type: 'text', 'aria-label': 'Name, optional', placeholder: 'Name, optional', maxlength: '60' });
    const add = async () => {
      const r = { id: C.newRuleId(), setting: setting.value, value: value.value, days: days.value === 'every' ? 'every' : days.value === 'week' ? [1, 2, 3, 4, 5] : [0, 6],
        from: from.value.trim(), to: to.value.trim(), label: label.value.replace(/\s+/g, ' ').trim(), enabled: true };
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.from) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.to)) { err.textContent = 'Times are on the 24-hour clock, like 07:00 or 21:30.'; err.hidden = false; return; }
      if (!C.validRule(r)) { err.textContent = 'That rule cannot be saved.'; err.hidden = false; return; }
      if (rules.length >= C.MAX_RULES) { err.textContent = `At most ${C.MAX_RULES} rules.`; err.hidden = false; return; }
      err.hidden = true;
      rules.push(r);
      await save();
      label.value = '';
      draw();
      Kit.toast('Schedule rule added.');
    };
    const form = el('div', { class: 'g-sched-form' }, setting, value, days, from, to, label,
      el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: add }, Kit.icon('plus', 18), 'Add rule'));
    draw();
    for (const s of [setting, value, days]) Kit.dropdown(s);
    Kit.dialog({ title: 'Settings on a schedule', wide: true, dismissValue: true,
      body: [el('p', { class: 'g-cap', text: 'Later rules win over earlier ones. Low stimulation wins over rules, and School mode wins over both. Times follow this computer\'s clock and the 24-hour clock.' }),
        list, chartBox, inForce, el('span', { class: 'g-lbl', text: 'New rule' }), form, err],
      actions: [{ label: 'Done', value: true, kind: 'tonal', icon: 'check' }] });
  }

  // ---------- Live lines for Preferences ----------
  function liveText(kind) {
    const p = prefs();
    if (kind === 'words') {
      if (ui.inForce().school) return `Kept, left out while ${C.schoolName(p)} is on`;
      if (p.wordsLock) return `${p.wordsLock.name || 'A words file'}: ${count(p.wordsLock.count, 'word', 'words')} behind a lock, ${ui.openWords() ? 'open' : 'locked'}`;
      return p.wordsEntries ? `${p.wordsFileName || 'A words file'}: ${count(Object.keys(p.wordsEntries).length, 'word', 'words')}, ${kib(p.wordsBytes || 0)}` : 'No file yet';
    }
    if (kind === 'school') return ui.inForce().school ? `${C.schoolName(p)} is on` : `${C.schoolName(p)} is off`;
    if (kind === 'schedule') {
      const n = (p.rules || []).length;
      const on = ui.inForce().active.length;
      return n ? `${count(n, 'rule', 'rules')}, ${on} in force now` : 'No rules';
    }
    return null;
  }

  // ---------- Focus modes ----------
  // Time awareness: a clock in the title bar and how long the app has been open.
  const opened = Date.now();
  const clock = el('span', { class: 'g-chip g-fclock', role: 'timer', 'aria-live': 'off', hidden: true }, Kit.icon('clock', 16), el('b'), el('span', { class: 'g-cap' }));
  $('project-name').after(clock);
  function tick() {
    clock.hidden = !prefs().focusTime;
    if (clock.hidden) return;
    const d = new Date();
    const m = Math.floor((Date.now() - opened) / 60000);
    clock.children[1].textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    clock.children[2].textContent = m < 1 ? 'Open under a minute' : m < 60 ? `Open ${count(m, 'minute', 'minutes')}` : `Open ${Math.floor(m / 60)} h ${m % 60} min`;
  }
  setInterval(tick, 15000);

  // One thing at a time: Prepare shows one step of the job, with the next step named.
  const STEPS = [
    { title: 'Open a model', then: 'Then: check the printer and Ink.', button: 'Open a model', icon: 'folder', run: () => ui.pickModel && ui.pickModel() },
    { title: 'Check the printer and Ink', then: 'Then: slice the plate.', button: 'These are right', icon: 'check', run: () => { checked = true; drawOne(); } },
    { title: 'Slice the plate', then: 'Then: send it to a printer.', button: 'Slice this plate', icon: 'layers', run: () => $('btn-slice').click() },
    { title: 'Send the plate to a printer', then: 'Then: watch it print on Device.', button: 'Print plate', icon: 'printer', run: () => $('btn-prep-print').click() },
  ];
  let checked = false;
  const oneCard = el('div', { class: 'g-glass g-one', role: 'region', 'aria-label': 'One thing at a time', dataset: { g: 'card' }, hidden: true });
  $('prepare-stage').append(oneCard);
  function stepNow() {
    const hasModel = !!(ui.plate && ui.plate.count && ui.plate.count());
    if (!hasModel) { checked = false; return 0; }
    if (!$('btn-prep-print').disabled) return 3;
    return checked ? 2 : 1;
  }
  function drawOne() {
    const on = !!prefs().focusOne;
    oneCard.hidden = !on;
    const ws = $('ws-prepare');
    if (!on) { delete ws.dataset.oneStep; return; }
    const i = stepNow();
    ws.dataset.oneStep = String(i + 1);
    const s = STEPS[i];
    const busy = i === 2 && $('btn-slice').disabled;
    oneCard.textContent = '';
    oneCard.append(
      el('div', { class: 'g-one-dots', 'aria-hidden': 'true' }, STEPS.map((_, n) => el('i', { class: n < i ? 'is-done' : n === i ? 'is-now' : '' }))),
      el('span', { class: 'g-eyebrow', text: `Step ${i + 1} of ${STEPS.length}` }),
      el('h2', { text: s.title }),
      el('p', { class: 'g-cap', text: s.then }),
      el('div', { class: 'g-one-acts' },
        el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, disabled: busy, onclick: s.run }, Kit.icon(s.icon, 18), s.button),
        el('button', { type: 'button', class: 'g-btn is-text', onclick: async () => { const r = await ui.setPref('focusOne', false); if (r && r.ok) ui.settingToast('One thing at a time is off. The side panels are back.', 'focusOne'); } }, Kit.icon('eye', 18), 'Show everything')),
      el('p', { class: 'g-cap g-one-note', text: 'Other panels come back when this mode is off.' }));
  }
  for (const id of ['btn-slice', 'btn-prep-print']) new MutationObserver(drawOne).observe($(id), { attributes: true, attributeFilter: ['disabled'] });
  new MutationObserver(drawOne).observe($('ws-prepare'), { attributes: true, attributeFilter: ['class'] });

  // Momentum: names the next step when the app opens and when Home shows.
  let lastMomentum = 0;
  function momentum() {
    if (!prefs().focusMomentum || Date.now() - lastMomentum < 60000) return;
    lastMomentum = Date.now();
    const state = { hasModel: !!(ui.plate && ui.plate.count && ui.plate.count()), sliced: !$('btn-prep-print').disabled, printer: !!(ui.printers && ui.printers().list.length) };
    const next = C.nextStep(state);
    const go = !state.hasModel ? { label: 'Open a model', icon: 'folder', run: () => { ui.showWorkspace('prepare'); ui.pickModel && ui.pickModel(); } }
      : !state.printer && state.sliced ? { label: 'Go to Device', icon: 'printer', run: () => ui.showWorkspace('device') }
        : { label: 'Go to Prepare', icon: 'cube', run: () => ui.showWorkspace('prepare') };
    Kit.toast(`Next step: ${next}`, { ms: 12000, action: go });
  }
  ui.onShow('home', () => setTimeout(momentum, 400));

  function follow() {
    emojiFollow();
    tick();
    drawOne();
  }
  ui.onPrefs(follow);
  ui.ready.then(() => { follow(); setTimeout(momentum, 1200); });

  ui.comfort = { actions: { wordsFile, wordsList, wordsClear, school, scheduleEdit }, liveText, useWordsText, stepNow };
  ui.addCommand({ label: 'Choose a words file', run: wordsFile });
  ui.addCommand({ label: 'Edit the settings schedule', run: scheduleEdit });
  ui.addCommand({ label: () => (ui.inForce().school ? `Turn off ${C.schoolName(prefs())}` : `Turn on ${C.schoolName(prefs())}`), run: school });
})();

// The window shell: title bar, left rail, workspace switching, saved preferences,
// the command palette, the right-click menu, the accessibility menu and the notices list.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const api = window.bsg;
  const Kit = window.Kit;
  const Prefs = window.BsgPrefs;

  for (const n of document.querySelectorAll('[data-icon]')) n.append(Kit.icon(n.dataset.icon, Number(n.dataset.size) || 20));

  // ---------- Saved preferences ----------
  let prefs = Prefs.defaults();
  let prefState = { damaged: false, hasBackup: false };
  const prefListeners = [];
  const media = window.matchMedia('(prefers-color-scheme: dark)');

  // What is in force now: the saved settings, changed by schedule rules, Low stimulation or
  // School mode (lib/comfort.js). The saved settings themselves never change.
  const Comfort = window.BsgComfort;
  let opened = null;   // the words of an open words lock, kept only in this window's memory
  let now = Comfort.effective(prefs);
  let nowKey = Comfort.lookKey(now);

  function applyPrefs() {
    const b = document.body;
    now = Comfort.effective(prefs, new Date(), opened);
    nowKey = Comfort.lookKey(now);
    const look = now.values;
    b.dataset.theme = look.theme === 'system' ? (media.matches ? 'dark' : 'light') : look.theme;
    if (look.accent === 'green') delete b.dataset.accent; else b.dataset.accent = look.accent;
    if (look.glass === 'off') b.dataset.glass = 'off'; else delete b.dataset.glass;
    b.style.setProperty('--g-blur', Prefs.GLASS_BLUR[look.glass] || Prefs.GLASS_BLUR.full);
    b.classList.toggle('bsg-anim', look.motion === 'full');
    for (const [k, attr] of [['focusDim', 'fFocus'], ['focusLow', 'fLow'], ['focusTime', 'fTime'], ['focusOne', 'fOne'], ['focusMomentum', 'fMomentum']]) {
      if (prefs[k]) b.dataset[attr] = ''; else delete b.dataset[attr];
    }
    if (now.school) b.dataset.school = ''; else delete b.dataset.school;
    b.dataset.density = prefs.compact ? 'compact' : 'comfortable';
    api.setZoom(Number(prefs.scale) / 100);
    for (const n of document.querySelectorAll('[data-lockable][id]')) {
      if (prefs.locked.includes(n.id)) n.dataset.locked = ''; else delete n.dataset.locked;
    }
    for (const fn of prefListeners) fn(prefs, prefState);
  }
  media.addEventListener('change', applyPrefs);
  // A schedule rule starts or ends on the minute; the window looks every 20 seconds and redraws
  // only when something in force changed.
  setInterval(() => { if (Comfort.lookKey(Comfort.effective(prefs, new Date(), opened)) !== nowKey) applyPrefs(); }, 20000);

  function take(r) {
    if (r && r.values) { prefs = r.values; prefState = r.state || prefState; applyPrefs(); }
    return r;
  }
  async function setPref(key, value) {
    const r = take(await api.prefs.set(key, value));
    if (!r.ok) Kit.toast(r.error, { error: true });
    return r;
  }

  // ---------- Window controls ----------
  $('win-min').addEventListener('click', () => api.minimize());
  $('win-max').addEventListener('click', () => api.toggleMaximize());
  $('win-close').addEventListener('click', () => api.close());
  $('titlebar').addEventListener('dblclick', (e) => { if (!e.target.closest('button')) api.toggleMaximize(); });

  // ---------- Workspaces ----------
  const RAIL = ['home', 'prepare', 'preview', 'device', 'farm', 'project', 'calib'];
  if (document.getElementById('ws-' + 'discover')) {
    RAIL.splice(1, 0, 'discover');
    if (!document.getElementById('tab-' + 'discover')) {
      $('tab-home').after(Kit.el('button', { type: 'button', class: 'g-tab', id: 'tab-discover', role: 'tab',
        'aria-selected': 'false', 'aria-controls': 'ws-discover' }, Kit.icon('globe', 22), Kit.el('span', { text: 'Discover' })));
    }
  }
  const ALL = [...RAIL, 'melody', 'melodies', 'process', 'inkmap', 'preferences', 'problems', 'help', 'tools', 'types', 'convert', 'notes', 'colour', 'gcode', 'prints', 'editor', 'logo', 'storage', 'locks', 'authenticator', 'tickets', 'draw', 'dimsum', 'vdisks', 'extensions', 'testvm', 'installer', 'llm', 'webapp', 'mc', 'mcvisitor', 'mcworld', 'api', 'forge', 'wordlock', 'hub', 'alarms', 'tidbyt', 'signing', 'runners', 'sealed', 'mirror', 'records', 'board', 'notices'];
  const showHooks = {};
  let tabs;
  let current = 'prepare';
  function showWorkspace(name, detail) {
    if (!ALL.includes(name)) name = 'prepare';
    Kit.closePop();
    tabs?.activate(name);
    current = name;
    for (const key of ALL) {
      const on = key === name;
      const tab = $(`tab-${key}`);
      // Process settings and Melodies belong to Prepare, so Prepare's tab stays lit there.
      const lit = on || (key === 'prepare' && (name === 'process' || name === 'melodies' || name === 'inkmap'));
      if (tab) { tab.setAttribute('aria-selected', String(lit)); tab.tabIndex = lit ? 0 : -1; if (lit) tab.dataset.g = 'tabon'; else delete tab.dataset.g; }
      if (!tabs) $(`ws-${key}`).hidden = !on;
    }
    $('btn-settings').setAttribute('aria-pressed', String(name === 'preferences'));
    $('btn-problems').setAttribute('aria-pressed', String(name === 'problems'));
    document.body.dataset.ws = name;
    if (name === 'preview') document.body.dataset.scheme = 'preview'; else delete document.body.dataset.scheme;
    for (const fn of showHooks[name] || []) fn(detail);
    // Momentum reopens where you left off too, so it keeps the last screen as Open on: last does.
    if ((prefs.startOn === 'last' || prefs.focusMomentum) && RAIL.includes(name) && prefs.lastWorkspace !== name) api.prefs.set('lastWorkspace', name).then(take);
  }
  for (const key of RAIL) $(`tab-${key}`).addEventListener('click', () => showWorkspace(key));
  document.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = Math.max(0, RAIL.indexOf(current));
    const next = RAIL[(at + step + RAIL.length) % RAIL.length];
    showWorkspace(next); $(`tab-${next}`).focus();
  });
  $('btn-settings').addEventListener('click', () => showWorkspace('preferences'));

  // ---------- Commands and the palette ----------
  const commands = [];
  function addCommand(c) { commands.push(c); }
  async function openPalette() {
    Kit.closePop();
    if (document.querySelector('.g-palette-box')) return;
    const items = commands.filter((c) => !c.when || c.when()).map((c) => ({ label: typeof c.label === 'function' ? c.label() : c.label, key: c.key, run: c.run }));
    const picked = await Kit.dialog({ title: 'Search or run a command', dismissValue: null, body: (done, box) => {
      box.classList.add('g-palette-box');
      const list = Kit.choiceList({ label: 'commands', role: 'menu', items, onPick: (it) => done(it) });
      list.search.input.setAttribute('data-autofocus', '');
      list.search.input.placeholder = 'Type to filter the commands';
      return list.el;
    }, actions: [] });
    if (picked && picked.run) picked.run();
  }
  $('btn-palette').addEventListener('click', openPalette);

  // ---------- Keyboard shortcuts: every key in one searchable sheet (Ctrl+/) ----------
  async function openShortcuts() {
    Kit.closePop();
    if (document.querySelector('.g-keys-box')) return;
    const S = window.BsgShortcuts;
    const el = Kit.el;
    const chip = (combo) => el('kbd', { class: 'g-kbd', text: combo });
    await Kit.dialog({ title: 'Keyboard shortcuts', dismissValue: null, body: (done, box) => {
      box.classList.add('g-keys-box');
      const groups = el('div', { class: 'g-keys-groups' });
      const none = el('p', { class: 'g-keys-none', text: 'No shortcut matches. Try fewer words.', hidden: true });
      const draw = (m) => {
        const found = S.filter(m && !m.error ? m.test : null);
        groups.replaceChildren(...found.map((g) => el('section', { class: 'g-keys-group', 'aria-label': g.label },
          el('h3', { text: g.label }),
          el('ul', {}, g.rows.map((r) => el('li', { class: 'g-keys-row' },
            el('span', { class: 'g-keys-does', text: r.does }),
            el('span', { class: 'g-keys-keys' }, r.keys.flatMap((k, i) => [i ? el('span', { class: 'g-keys-or', text: 'or' }) : null, chip(k)]))))))));
        none.hidden = found.length > 0;
      };
      const search = Kit.search({ label: 'shortcuts', placeholder: 'Search the shortcuts, by what they do or by key', onChange: draw });
      search.input.setAttribute('data-autofocus', '');
      draw(null);
      return [search.el, groups, none];
    }, actions: [{ label: 'Close', value: null, icon: 'x' }] });
  }
  addCommand({ label: 'Keyboard shortcuts', key: 'Ctrl+/', run: openShortcuts });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); openShortcuts(); }
    else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openPalette(); }
    else if (e.ctrlKey && !e.shiftKey && e.key === ',') { e.preventDefault(); showWorkspace('preferences'); }
  });

  for (const [key, label] of [['home', 'Home'], ['prepare', 'Prepare'], ['preview', 'Preview'], ['device', 'Device'], ['farm', 'Multi-device'], ['project', 'Project'], ['calib', 'Calibration']]) {
    addCommand({ label: `Go to ${label}`, run: () => showWorkspace(key) });
  }
  addCommand({ label: 'Open Preferences', key: 'Ctrl+,', run: () => showWorkspace('preferences') });
  for (const c of Prefs.CATEGORIES) addCommand({ label: `Preferences: ${c.label}`, run: () => showWorkspace('preferences', { category: c.id }) });
  for (const row of [Prefs.rowFor('theme'), Prefs.rowFor('accent'), Prefs.rowFor('glass'), Prefs.rowFor('motion'), Prefs.rowFor('scale')]) {
    for (const o of row.options) addCommand({ label: `${row.label}: ${o.label}`, when: () => prefs[row.key] !== o.value, run: () => setPref(row.key, o.value) });
  }
  for (const key of Comfort.FOCUS) {
    const row = Prefs.rowFor(key);
    addCommand({ label: () => `${prefs[key] ? 'Turn off' : 'Turn on'} the ${row.label} mode`, run: () => setPref(key, !prefs[key]) });
  }
  addCommand({ label: 'Minimize the window', run: () => api.minimize() });
  addCommand({ label: 'Maximize or restore the window', run: () => api.toggleMaximize() });

  // ---------- The rail's plus: the pages that have no tab of their own ----------
  const pages = [
    { label: 'Process settings', icon: 'tune', run: () => showWorkspace('process') },
    { label: 'Ink map', icon: 'branch', run: () => showWorkspace('inkmap') },
    { label: 'Melodies', icon: 'music', run: () => showWorkspace('melodies') },
    { label: 'Melody creator', icon: 'edit', run: () => showWorkspace('melody') },
    { label: 'Problems', icon: 'warn', run: () => showWorkspace('problems') },
    { label: 'Preferences', icon: 'gear', run: () => showWorkspace('preferences') },
    { label: 'Help and what is new', icon: 'info', run: () => showWorkspace('help') },
    { label: 'Keyboard shortcuts', icon: 'keyboard', run: () => openShortcuts() },
    { label: 'Base64 toolkit', icon: 'code', run: () => showWorkspace('tools') },
    { label: 'Type generator and JSON editor', icon: 'file', run: () => showWorkspace('types') },
    { label: 'File converter', icon: 'refresh', run: () => showWorkspace('convert') },
    { label: 'Project notes', icon: 'edit', run: () => showWorkspace('notes') },
    { label: 'Colour picker and translator', icon: 'palette', run: () => showWorkspace('colour') },
    { label: 'Machine G-code', icon: 'code', run: () => showWorkspace('gcode') },
    { label: 'Print history', icon: 'history', run: () => showWorkspace('prints') },
    { label: 'Open in your editor', icon: 'code', run: () => showWorkspace('editor') },
    { label: 'Change logo', icon: 'image', run: () => showWorkspace('logo') },
    { label: 'Where your data lives', icon: 'disk', run: () => showWorkspace('storage') },
    { label: 'Locks', icon: 'lock', run: () => showWorkspace('locks') },
    { label: 'Authenticator', icon: 'key', run: () => showWorkspace('authenticator') },
    { label: 'Support tickets', icon: 'book', run: () => showWorkspace('tickets', { route: 'help' }) },
    { label: 'Draw on pictures', icon: 'brush', run: () => showWorkspace('draw') },
    { label: 'Dim sum surprise', icon: 'spark', run: () => showWorkspace('dimsum') },
    { label: 'Virtual disks', icon: 'disk', run: () => showWorkspace('vdisks') },
    { label: 'Extensions', icon: 'spark', run: () => showWorkspace('extensions') },
    { label: 'Test machines', icon: 'box', run: () => showWorkspace('testvm') },
    { label: 'Installer studio', icon: 'download', run: () => showWorkspace('installer') },
    { label: 'Local models', icon: 'cube', run: () => showWorkspace('llm') },
    { label: 'Web app builder', icon: 'grid', run: () => showWorkspace('webapp') },
    { label: 'Game servers', icon: 'globe', run: () => showWorkspace('mc') },
    { label: 'Visitor approval', icon: 'shield', run: () => showWorkspace('mcvisitor') },
    { label: 'World generator', icon: 'grid', run: () => showWorkspace('mcworld') },
    { label: 'API runner', icon: 'code', run: () => showWorkspace('api') },
    { label: 'Publish to a forge', icon: 'branch', run: () => showWorkspace('forge') },
    { label: 'Words behind a lock', icon: 'lock', run: () => showWorkspace('wordlock') },
    { label: 'Status in Discord', icon: 'globe', run: () => showWorkspace('hub') },
    { label: 'Alarm messages', icon: 'bell', run: () => showWorkspace('alarms') },
    { label: 'Tidbyt status frames', icon: 'grid', run: () => showWorkspace('tidbyt') },
    { label: 'Signing only where it is required', icon: 'key', run: () => showWorkspace('signing') },
    { label: 'Choosing a build machine', icon: 'branch', run: () => showWorkspace('runners') },
    { label: 'Sealed builds on a public builder', icon: 'lock', run: () => showWorkspace('sealed') },
    { label: 'Sanitized instruction mirror', icon: 'copy', run: () => showWorkspace('mirror') },
    { label: 'Discussion records', icon: 'file', run: () => showWorkspace('records') },
    { label: 'Project board', icon: 'branch', run: () => showWorkspace('board') },
    { label: 'Notices', icon: 'bell', run: () => showWorkspace('notices') },
  ];
  $('tab-plus').addEventListener('click', () => tabs?.catalogue());

  // Compact navigation delegates to the same controls as the wide layout, so
  // closing a tab, changing languages or signing out has a single owner.
  const compact = matchMedia('(max-width: 820px)');
  function compactMenu(opener, controls, title) {
    const items = controls.filter(Boolean).map(control => ({
      label: control.getAttribute('aria-label') || control.title || control.textContent.trim(),
      icon: control.querySelector('[data-icon]')?.dataset.icon || (control.id === 'btn-sign-out' ? 'x' : 'grid'),
      disabled: control.disabled,
      run: () => control.click(),
    }));
    const choices = Kit.choiceList({ label: title, role: 'menu', items, onPick(item) {
      Kit.closePop();
      item.run();
    } });
    Kit.showPop(choices.el, {
      rect: opener.getBoundingClientRect(), width: 340, owner: opener,
      onClose() { opener.setAttribute('aria-expanded', 'false'); opener.focus({ preventScroll: true }); },
    });
    opener.setAttribute('aria-expanded', 'true');
    choices.search.focus();
  }
  $('btn-workspaces').addEventListener('click', (event) => {
    compactMenu(event.currentTarget, [...document.querySelectorAll('.g-rail button:not(.g-rail-x)')], event.currentTarget.getAttribute('aria-label'));
  });
  $('btn-window-actions').addEventListener('click', (event) => {
    const buttons = ['btn-a11y', 'btn-problems', 'btn-settings', 'btn-sign-out'];
    if (!api.hosted) buttons.push('win-min', 'win-max', 'win-close');
    compactMenu(event.currentTarget, buttons.map($), event.currentTarget.getAttribute('aria-label'));
  });
  compact.addEventListener('change', () => Kit.closePop());

  // ---------- Accessibility menu ----------
  const SCALES = Prefs.rowFor('scale').options.map((o) => o.value);
  function popAt(button, label, items) {
    const list = Kit.choiceList({ label, role: 'menu', items, onPick: (it) => { Kit.closePop(); it.run && it.run(); } });
    const owner = compact.matches && !button.offsetWidth ? $('btn-window-actions') : button;
    const rect = owner.getBoundingClientRect();
    Kit.showPop(list.el, { rect, width: 340, owner });
    list.search.focus();
  }
  $('btn-a11y').addEventListener('click', () => {
    const at = SCALES.indexOf(prefs.scale);
    popAt($('btn-a11y'), 'accessibility choices', [
      { label: prefs.motion === 'full' ? 'Reduce motion' : 'Turn motion back on', run: () => setPref('motion', prefs.motion === 'full' ? 'reduced' : 'full') },
      { label: 'Make the interface larger', disabled: at >= SCALES.length - 1, run: () => setPref('scale', SCALES[at + 1]) },
      { label: 'Make the interface smaller', disabled: at <= 0, run: () => setPref('scale', SCALES[at - 1]) },
      { label: prefs.glass === 'off' ? 'Turn glass back on' : 'Use solid panels, no blur', run: () => setPref('glass', prefs.glass === 'off' ? 'full' : 'off') },
      { label: document.body.dataset.theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme', run: () => switchTheme() },
      { sep: true },
      { label: 'Open appearance preferences', run: () => showWorkspace('preferences', { category: 'appearance' }) },
    ]);
  });

  // ---------- Notices: every toast is kept in a list behind the bell ----------
  // The Notices page keeps them on this computer; the bell counts problems not seen yet and lists the newest.
  const clock = (t) => window.BsgTime.clock(t);
  let unseen = 0;
  Kit.onToast((n) => {
    if (n.tone === 'danger') { unseen += 1; $('notice-count').textContent = String(Math.min(unseen, 99)); $('notice-count').hidden = false; }
  });
  $('btn-notices').addEventListener('click', () => {
    unseen = 0; $('notice-count').hidden = true;
    const open = ui.problems ? ui.problems.counts().all : 0;
    const kept = ui.notices ? ui.notices.recent(12) : [];
    const c = ui.notices ? ui.notices.counts() : { all: 0, unread: 0 };
    const items = [
      { label: `All notices, ${c.all} kept${c.unread ? `, ${c.unread} not read` : ''}`, icon: 'bell', run: () => ui.showWorkspace('notices') },
      { label: open ? `Open Problems, ${open} open` : 'Open Problems', run: () => ui.problems.open(null) }, { sep: true }].concat(kept.length
      ? kept.map((n) => ({ label: `${clock(n.at)}  ${n.text}`, danger: n.tone === 'danger', run: () => { ui.notices.markRead(n.id); if (n.hasAction) ui.notices.run(n.id); else ui.showWorkspace('notices'); } }))
      : [{ label: 'No notices yet.', disabled: true }]);
    popAt($('btn-notices'), 'notices', items);
  });

  // The theme switched from a menu: the notice carries the Theme setting to change it back or pick another.
  async function switchTheme() {
    const r = await setPref('theme', document.body.dataset.theme === 'dark' ? 'light' : 'dark');
    if (r && r.ok) settingToast(`The theme is ${Prefs.rowFor('theme').options.find((o) => o.value === prefs.theme)?.label.toLowerCase() || prefs.theme} now.`, 'theme');
  }

  // ---------- Right-click menu ----------
  async function toggleLock(node) {
    const set = new Set(prefs.locked);
    if (set.has(node.id)) set.delete(node.id); else set.add(node.id);
    await setPref('locked', [...set]);
    Kit.toast(set.has(node.id) ? `${node.dataset.lockable} locked. Right-click it to unlock.` : `${node.dataset.lockable} unlocked.`);
  }
  document.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented || e.target.closest('canvas, .g-pop, .g-dialog, .dv-tabs-and-actions-container, .dv-context-menu, .g-project-tabs')) return;   // the 3D view pans with the right button
    e.preventDefault();
    // A rail tab locks its workspace; a card or panel locks itself.
    const tabBtn = e.target.closest('.g-tab[id^="tab-"]');
    const lockable = tabBtn ? document.getElementById(`ws-${tabBtn.id.slice(4)}`) : e.target.closest('[data-lock-cred][id], [data-lockable][id]');
    const items = [{ label: 'Search or run a command', key: 'Ctrl+Shift+F', run: openPalette }];
    for (const c of commands) if (c.context && (!c.when || c.when())) items.push({ label: typeof c.label === 'function' ? c.label() : c.label, key: c.key, run: c.run });
    items.push({ label: 'Open Preferences', key: 'Ctrl+,', run: () => showWorkspace('preferences') });
    items.push({ label: document.body.dataset.theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme', run: () => switchTheme() });
    items.push({ sep: true });
    // Edit appearance restyles the part under the pointer (restyle.js); the app-wide look stays in Preferences.
    const R = ui.restyle;
    items.push({ label: 'Edit appearance', run: () => (R ? R.open(e.target) : showWorkspace('preferences', { category: 'appearance' })) });
    if (R && R.canPaste()) items.push({ label: 'Paste style', run: () => R.pasteOn(e.target) });
    if (R && R.restyledAt(e.target)) items.push({ label: 'Put this part\'s look back', run: () => R.putBackAt(e.target) });
    items.push({ label: 'Appearance settings', run: () => showWorkspace('preferences', { category: 'appearance' }) });
    // A lock with a PIN, password or code is made and opened through its own prompt; an old
    // lock without one still toggles here.
    const L = ui.locks;
    if (!lockable) items.push({ label: 'Lock this element', disabled: true });
    else if (L && L.isLocked(lockable.id)) items.push({ label: 'Unlock this element', run: () => { if (lockable.tagName === 'SECTION') showWorkspace(lockable.id.slice(3)); L.focusPrompt(lockable.id); } });
    else if (lockable.hasAttribute('data-locked')) items.push({ label: 'Unlock this element', run: () => toggleLock(lockable) });
    else items.push({ label: 'Lock this element', run: () => (L ? L.lockFlow(lockable.id) : toggleLock(lockable)) });
    Kit.menu(e.clientX, e.clientY, items, { label: 'actions' });
  });

  // ---------- Shared with the other scripts ----------
  // ---------- Quick add: a message that names a setting carries that setting's control ----------
  // The control writes the same key the Preferences row does, through the same checks.
  function settingToast(text, key, { tone = 'ok', ms = 15000 } = {}) {
    const row = Prefs.rowFor(key);
    if (!row || !['switch', 'choice', 'text'].includes(row.type)) return Kit.toast(text, { tone, ms });
    const id = 'qa-' + key.replace(/[^a-z0-9]/gi, '-');
    let input;
    if (row.type === 'switch') {
      input = Kit.el('input', { type: 'checkbox', role: 'switch', id, 'aria-label': row.label });
      input.checked = !!prefs[key];
    } else if (row.type === 'choice') {
      input = Kit.el('select', { id, 'aria-label': row.label }, ...row.options.map((o) => Kit.el('option', { value: o.value, text: o.label })));
      input.value = String(prefs[key]);
    } else {
      input = Kit.el('input', { class: 'g-field', id, 'aria-label': row.label, maxlength: String(row.max || 80) });
      input.value = String(prefs[key] ?? '');
    }
    const note = Kit.el('span', { class: 'g-cap g-qa-note', 'aria-live': 'polite', text: 'Saving writes the same setting Preferences shows.' });
    const save = Kit.el('button', { type: 'button', class: 'g-btn is-filled g-qa-save', dataset: { g: 'cta' } }, Kit.icon('check', 16), 'Save');
    const all = Kit.el('button', { type: 'button', class: 'g-btn is-text' }, Kit.icon('gear', 16), 'All settings');
    const control = row.type === 'switch' ? Kit.el('label', { class: 'g-switch' }, input, Kit.el('span')) : input;
    const box = Kit.el('div', { class: 'g-qa' },
      Kit.el('div', { class: 'g-qa-row' }, Kit.el('label', { class: 'g-qa-label', for: id, text: row.label }), control, save, all), note);
    const t = Kit.toast(text, { tone, ms, extra: box });
    if (row.type === 'choice') Kit.dropdown(input);
    save.addEventListener('click', async () => {
      const value = row.type === 'switch' ? input.checked : input.value;
      save.disabled = true;
      const r = await api.prefs.set(key, value);
      take(r);
      save.disabled = false;
      if (r && r.ok) {
        note.textContent = 'Saved. Preferences shows the same value.';
        box.classList.add('is-saved');
        setTimeout(() => t.remove(), 1800);
      } else {
        note.textContent = (r && r.error) || 'Not saved.';
        box.classList.remove('is-shake'); void box.offsetWidth; box.classList.add('is-shake');
      }
    });
    all.addEventListener('click', () => { t.remove(); showWorkspace('preferences', { category: row.category }); });
    return t;
  }

  const ui = window.bsgUi = {
    toast: Kit.toast,
    showWorkspace,
    current: () => current,
    onShow: (name, fn) => { (showHooks[name] = showHooks[name] || []).push(fn); },
    prefs: () => prefs,
    look: () => now.values,
    // Words behind a lock: the window's memory of an open lock. null locks it again.
    setOpenWords: (entries) => { opened = entries || null; applyPrefs(); },
    openWords: () => opened,
    inForce: () => now,
    prefState: () => prefState,
    setPref,
    settingToast,
    takePrefs: take,
    onPrefs: (fn) => prefListeners.push(fn),
    addCommand,
    openPalette,
    gcodePath: () => null,
  };

  ui.ready = api.prefs.get().then((r) => {
    take(r);
    const start = prefs.focusMomentum ? 'last' : prefs.startOn;
    tabs = ui.workspaceTabs = window.BsgWorkspaceTabs({ ui, ids: ALL, pages, commands, showWorkspace });
    showWorkspace(tabs.start(start));
    document.body.classList.add('is-ready');
    return prefs;
  });

  // A settings file that could not be read is reported by problems.js, as a blocking problem.

  Kit.enhance(document);
})();

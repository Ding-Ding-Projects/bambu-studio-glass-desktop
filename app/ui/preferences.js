// Preferences: every row comes from lib/prefs.js, shows where its value comes from,
// and takes effect as soon as it changes.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const Prefs = window.BsgPrefs;
  const Match = window.BsgMatch;
  const root = document.getElementById('ws-preferences');

  let category = 'general';
  let info = null;
  let live = [];   // update functions for the rows on screen

  const valueOf = (row) => {
    if (row.store === 'cloud') { const st = ui.cloud && ui.cloud.state(); return st ? st[row.key.slice(6)] : row.default; }
    return ui.prefs()[row.key];
  };
  const liveText = (row) => {
    if (row.live === 'plugin') return ui.cloud ? ui.cloud.pluginText() : 'Checking.';
    if (row.live === 'engine') return ui.engine ? (ui.engine.ok ? `Version ${ui.engine.version}` : 'Not found') : 'Checking.';
    if (row.live === 'folder') return info ? info.userData : '';
    if (row.live === 'version') return info ? info.version : '';
    const c = ui.comfort && ui.comfort.liveText(row.live);
    if (c != null) return c;
    return row.value || '';
  };
  const liveHelp = (row) => {
    const base = row.live === 'engine' && ui.engine && ui.engine.path ? `${row.help} It is at ${ui.engine.path}` : row.help;
    // A schedule rule, Low stimulation or School mode can change what is in force without changing the saved value.
    const why = row.default !== undefined && ui.inForce().because[row.key];
    return why && ui.look()[row.key] !== valueOf(row) ? `${base} In force now: ${Prefs.show(row, ui.look()[row.key])}, set by ${why}.` : base;
  };

  async function save(row, value) {
    if (row.store === 'cloud') {
      if (row.key === 'cloud.region') await ui.cloud.setRegion(value); else await ui.cloud.setAuto(value);
      return { ok: true };
    }
    return ui.setPref(row.key, value);
  }

  // The icon each action row's button carries.
  const ACTION_ICON = { wordsFile: 'upload', wordsList: 'search', wordsClear: 'trash', school: 'lock', scheduleEdit: 'clock', wordingCheck: 'globe', soundCheck: 'music', narrateTest: 'play', messNow: 'bell', dimSumNow: 'spark', dimSumPage: 'arrow', restyledParts: 'brush', commandLine: 'code', runFirstStart: 'play', restoreBackup: 'history', resetAll: 'undo', clearRecents: 'trash', reviewTerms: 'file', forgetPrinters: 'trash' };
  const ACTIONS = {
    async restoreBackup() {
      if (!ui.prefState().hasBackup) { ui.toast('There is no backup yet. One is made the first time a setting is saved.', { tone: 'warn' }); return; }
      const yes = await Kit.confirm({ title: 'Restore settings from the backup?', body: 'The settings go back to how they were before the last change was saved.', confirmLabel: 'Restore' });
      if (!yes) return;
      const r = ui.takePrefs(await api.prefs.restoreBackup());
      ui.toast(r.ok ? 'Settings restored from the backup.' : r.error, { error: !r.ok });
    },
    async resetAll() {
      const yes = await Kit.confirmTwoKey({ title: 'Reset every setting?', body: 'Every row in Preferences goes back to its default. Printers, recent files and the Bambu account are not touched. The current settings stay in the backup.', confirmLabel: 'Reset settings' });
      if (!yes) return;
      ui.takePrefs(await api.prefs.reset(null));
      ui.toast('Every setting is back to its default.', { action: { label: 'Undo', run: () => ACTIONS.undoReset() } });
    },
    async undoReset() {
      const r = ui.takePrefs(await api.prefs.restoreBackup());
      ui.toast(r.ok ? 'The reset was undone.' : r.error, { error: !r.ok });
    },
    async clearRecents() {
      const yes = await Kit.confirm({ title: 'Clear the recent files list?', body: 'Pinned files stay in the list. No file on this computer is deleted.', confirmLabel: 'Clear list' });
      if (!yes) return;
      await api.recents.clear();
      document.dispatchEvent(new CustomEvent('bsg:recents'));
      ui.toast('The recent files list was cleared.');
    },
    reviewTerms() { ui.cloud.showTerms(); },
    soundCheck() { ui.voice.cueCheck(); },
    narrateTest() { ui.voice.sayTest(); },
    messNow() { ui.voice.showMess(true); },
    dimSumNow() { ui.dimsum.show(true); },
    dimSumPage() { ui.showWorkspace('dimsum'); },
    restyledParts() { if (ui.restyle) ui.restyle.manage(); },
    commandLine() { if (ui.commandLine) ui.commandLine.open(); },
    wordingCheck() { ui.wording.wordingCheck(); },
    runFirstStart() { ui.firstStart.open(); },
    async forgetPrinters() {
      const snapshot = ui.printers?.();
      if (!snapshot || snapshot.available === false) {
        ui.toast('Cannot read saved printers. Check secure storage and try again.', { error: true });
        return;
      }
      const list = snapshot.list.slice();
      const n = list.length;
      if (!n) { ui.toast('There are no saved printers.', { tone: 'warn' }); return; }
      const yes = api.hosted
        ? await Kit.confirmTwoKey({
          title: 'Remove these saved printers?',
          body: [
            'This removes the listed printers and their encrypted access codes from the host for all browsers. This cannot be undone.',
            el('ul', { class: 'g-pf-removal', 'data-no-words': true }, list.map((p) => el('li', { text: p.name }))),
          ], confirmLabel: 'Remove printers',
        })
        : await Kit.confirmTwoKey({ title: 'Remove all saved printers?', body: `${n === 1 ? 'The saved printer and its access code are' : `All ${n} saved printers and their access codes are`} deleted from this computer. This cannot be undone.`, confirmLabel: 'Remove printers' });
      if (!yes) return;
      if (!(await ui.forgetPrinters(list))) {
        ui.toast(api.hosted ? 'The host did not confirm every removal. Check the remaining printers on Device.' :
          'Could not confirm every removal. Check the remaining printers on Device.', { error: true });
        return;
      }
      ui.toast(api.hosted ? 'The host removed the listed printers and their encrypted access codes.' : 'All saved printers were removed.');
    },
  };

  function control(row, perr) {
    const fail = (msg) => { perr.textContent = msg || ''; perr.hidden = !msg; };
    if (row.type === 'choice' && row.options.length === 2) {
      const seg = el('div', { class: 'g-seg g-pseg', role: 'radiogroup', 'aria-label': row.label });
      const btns = row.options.map((o) => el('button', { type: 'button', role: 'radio', dataset: { v: o.value }, onclick: () => save(row, o.value) }, Kit.icon('check', 16), o.label));
      seg.append(...btns);
      const set = (v) => { for (const b of btns) { const on = b.dataset.v === String(v); b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-checked', String(on)); } };
      set(valueOf(row));
      return { node: seg, set };
    }
    if (row.type === 'choice') {
      const select = el('select', { 'aria-label': row.label }, row.options.map((o) => el('option', { value: o.value, text: o.label })));
      select.value = String(valueOf(row));
      select.addEventListener('change', () => save(row, select.value));
      const wrap = el('div', {}, select);
      Kit.dropdown(select);
      return { node: wrap, set: (v) => { if (select.value !== String(v)) select.value = String(v); } };
    }
    if (row.spring) {
      // The dim sum switch: it slides back on, because the surprise cannot be turned off.
      const s = ui.dimsum.springSwitch();
      return { node: el('div', { class: 'g-pswitch g-ds-pspring' }, el('span', { class: 'g-pswitch-word', 'aria-hidden': 'true', text: 'On' }), s.node, s.note), set() {} };
    }
    if (row.type === 'switch') {
      const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': row.label });
      input.checked = !!valueOf(row);
      const word = el('span', { class: 'g-pswitch-word', 'aria-hidden': 'true' });
      input.addEventListener('change', () => save(row, input.checked));
      const set = (v) => { input.checked = !!v; word.textContent = v ? 'On' : 'Off'; };
      set(valueOf(row));
      return { node: el('div', { class: 'g-pswitch' }, word, el('label', { class: 'g-switch' }, input, el('span'))), set };
    }
    if (row.type === 'number') {
      const input = el('input', { class: 'g-field', type: 'number', min: row.min, max: row.max, step: row.step, 'aria-label': row.label });
      input.value = String(valueOf(row));
      input.addEventListener('change', async () => {
        const r = Prefs.validate(row.key, input.value);
        if (!r.ok) { fail(r.error); return; }
        fail('');
        await save(row, r.value);
      });
      return { node: input, set: (v) => { if (document.activeElement !== input) input.value = String(v); } };
    }
    if (row.type === 'text') {
      const input = el('input', { class: 'g-field g-ptextin', type: 'text', maxlength: String(row.max), placeholder: row.placeholder || '', spellcheck: 'false', 'aria-label': row.label });
      input.value = String(valueOf(row) || '');
      const commit = async () => {
        const r = Prefs.validate(row.key, input.value);
        if (!r.ok) { fail(r.error); return; }
        fail('');
        if (r.value !== valueOf(row)) await save(row, r.value);
      };
      input.addEventListener('change', commit);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
      input.addEventListener('input', () => { const r = Prefs.validate(row.key, input.value); fail(r.ok ? '' : r.error); });
      return { node: input, set: (v) => { if (document.activeElement !== input) input.value = String(v || ''); } };
    }
    if (row.type === 'path') {
      const f = window.BsgPathField.create({ label: row.label, kind: row.kind, ext: row.ext || [], value: valueOf(row),
        commit: async (v) => { const r = Prefs.validate(row.key, v); if (!r.ok) return r; const s = await save(row, r.value); return s && s.ok === false ? s : { ok: true }; } });
      return { node: f.el, set: (v) => f.set(v), wide: true };
    }
    if (row.type === 'action') {
      const b = el('button', { type: 'button', class: `g-btn is-tonal${row.danger ? ' is-danger' : ''}`, onclick: () => (ACTIONS[row.action] || ui.comfort.actions[row.action])() }, Kit.icon(ACTION_ICON[row.action] || 'arrow', 18), row.button);
      return { node: b, set() {} };
    }
    if (row.live === 'messToday' && ui.voice && ui.voice.todayPanel) return ui.voice.todayPanel();
    const out = el('span', { class: 'g-pval', text: liveText(row) });
    return { node: out, set: () => { out.textContent = liveText(row); } };
  }

  // The icon beside each row.
  const ROW_ICON = { playfulEn: 'spark', playfulYue: 'spark', emoji: 'user', wordsInfo: 'text', wordsFile: 'upload', wordsList: 'search', wordsClear: 'trash', schoolInfo: 'lock', school: 'key', schoolName: 'edit',
    scheduleInfo: 'clock', scheduleEdit: 'history', focusDim: 'eye', focusLow: 'moon', focusTime: 'clock', focusOne: 'target', focusMomentum: 'arrow', languageLayout: 'grid', wordingCheck: 'search', displayName: 'user', sounds: 'music', soundVolume: 'tune', quietSound: 'mute', soundCheck: 'play', narrate: 'a11y', narrateRate: 'clock', narratePitch: 'tune',
    narrateTest: 'play', quietStart: 'moon', quietEnd: 'sun', messReminder: 'bell', messEvery: 'clock', messNow: 'bell', messToday: 'history', dimSum: 'spark', dimSumNow: 'spark', dimSumPage: 'history', restyledParts: 'brush', commandLine: 'code', startOn: 'home', runFirstStart: 'play', restoreBackup: 'history', resetAll: 'undo', theme: 'palette', accent: 'brush', glass: 'eye', motion: 'spark',
    scale: 'a11y', compact: 'grid', language: 'globe', 'cloud.region': 'pin', recentsKeep: 'clock', projectFolder: 'folder', gcodeFolder: 'download', previewAfterSlice: 'layers', clearRecents: 'trash',
    previewColour: 'palette', travelDefault: 'move', invertZoom: 'scale', bed: 'grid', nozzle: 'tune', layerHeight: 'layers', firstLayer: 'layers', speed: 'play',
    nozzleTemp: 'sun', bedTemp: 'sun', 'cloud.autoPlugin': 'download', pluginInfo: 'plug', reviewTerms: 'file', forgetPrinters: 'printer', privacyNote: 'shield',
    engineInfo: 'cube', dataFolder: 'folder', appVersion: 'info' };
  const fromKind = (text) => (/^Changed by you|^Chosen by you/.test(text) ? 'you' : /printer profile/.test(text) ? 'printer' : 'installer');

  function rowCard(row, i) {
    const perr = el('div', { class: 'g-perr', role: 'alert', hidden: true });
    const from = el('span');
    const dot = el('i', { class: 'g-pdot', 'aria-hidden': 'true' });
    const reset = el('button', { type: 'button', class: 'g-btn is-text is-small', hidden: true, onclick: () => save(row, row.default) }, Kit.icon('undo', 16), 'Use the default');
    const help = el('p', { class: 'g-phelp', text: liveHelp(row) });
    const c = control(row, perr);
    const card = el('div', { class: `g-prow${row.danger ? ' is-danger' : ''}${c.wide ? ' is-wide' : ''}`, dataset: { key: row.key } },
      el('span', { class: 'g-pic' }, Kit.icon(ROW_ICON[row.key] || 'tune', 20)),
      el('div', { class: 'g-ptext' }, el('h3', { text: row.label }), help, row.default !== undefined ? el('p', { class: 'g-pfrom' }, dot, from, reset) : null),
      el('div', { class: 'g-pctl' }, c.node), perr);
    card.style.setProperty('--i', String(i || 0));
    const update = () => {
      const v = valueOf(row);
      c.set(v);
      help.textContent = liveHelp(row);
      if (row.default === undefined) return;
      const text = Prefs.provenance(row, v, ui.prefs().chosenAtFirstStart);
      from.textContent = text;
      dot.dataset.from = fromKind(text);
      const changed = /Default was/.test(text);
      card.classList.toggle('is-changed', changed);
      reset.hidden = !changed;
    };
    update();
    live.push(update);
    return card;
  }

  // ---------- Layout ----------
  const BLURB = { general: 'The app\'s name, the start screen, first start and the settings backup.',
    sound: 'Action sounds and the spoken narrator. Every sound also has something you can see.', reminders: 'Quiet hours, the clean-up reminder and the dim sum surprise.', appearance: 'Theme, colour, glass, motion and size.', comfort: 'Playful wording, your own words, School mode, settings on a schedule and five focus modes. Each focus mode is separate and off at first; none is a medical tool.', region: 'Language and the Bambu Lab servers.',
    files: 'Recent files, where projects and G-code are saved, and what happens after slicing.', view: 'How Preview and the 3D view behave.', printing: 'What a new plate starts with.',
    network: 'The Bambu network plug-in, its terms and saved printers.', privacy: 'What this app sends, and what it does not.', developer: 'The engine, the settings folder and the version.' };
  function displayedRow(row) {
    if (!api.hosted) return row;
    if (row.key === 'forgetPrinters') return { ...row, label: 'Remove listed printers and access codes',
      help: 'Remove the printers listed on Device and their encrypted access codes from the host for all browsers.' };
    if (row.key === 'dataFolder') return { ...row, help: 'The host stores settings, printer details and encrypted access codes.' };
    return row;
  }
  const all = Prefs.CATEGORIES.flatMap((c) => c.rows.map((r) => ({ row: displayedRow(r), cat: c })));
  const count = el('div', { class: 'g-count', 'aria-live': 'polite' });
  const cats = el('div', { class: 'g-col g-pcatlist', role: 'list' });
  const head = el('div', { class: 'g-card g-phead', dataset: { g: 'card' } });
  const rows = el('div', { class: 'g-prows' });
  const about = el('div', { class: 'g-pabout' });
  const search = Kit.search({ label: 'settings', placeholder: 'Search settings', onChange: render });

  // The live preview follows the page's own theme, accent, glass and motion.
  const pvRows = el('div', { class: 'g-pvrows' });
  const pvMotion = el('small', {});
  const pvName = el('b', { text: 'Bambu Studio Glass' });
  const preview = el('aside', { class: 'g-card g-ppreview', dataset: { g: 'card' }, 'aria-label': 'Live preview' },
    el('div', { class: 'g-pvhead' }, el('span', { class: 'g-eyebrow', text: 'Live preview' }), el('span', { class: 'g-cap', text: 'Follows the name, theme, colour, glass, motion and size as you change them.' })),
    el('div', { class: 'g-pvstage', 'aria-hidden': 'true' },
      el('i', { class: 'g-pvorb is-a' }), el('i', { class: 'g-pvorb is-b' }), el('i', { class: 'g-pvorb is-c' }),
      el('div', { class: 'g-pvwin' },
        el('div', { class: 'g-pvbrand' }, el('i', { class: 'g-pvlogo' }), pvName),
        el('div', { class: 'g-pvbtns' }, el('span', { class: 'g-pvcta', text: 'Prepare' }), Kit.icon('spark', 16)),
        pvMotion)),
    pvRows,
    el('div', { class: 'g-pvlegend' }, el('span', { class: 'g-eyebrow', text: 'Where values come from' }),
      el('p', {}, el('i', { class: 'g-pdot', dataset: { from: 'installer' } }), 'The installer, for app-wide defaults'),
      el('p', {}, el('i', { class: 'g-pdot', dataset: { from: 'printer' } }), 'The printer profile, for printing defaults'),
      el('p', {}, el('i', { class: 'g-pdot', dataset: { from: 'you' } }), 'You, here or during first start')));
  function drawPreview() {
    const p = ui.prefs();
    const show = (key) => { const r = Prefs.rowFor ? Prefs.rowFor(key) : null; return r ? Prefs.show(r, p[key]) : String(p[key]); };
    pvName.textContent = window.BsgVoice ? window.BsgVoice.nameOf(p.displayName) : 'Bambu Studio Glass';
    pvMotion.textContent = p.motion === 'reduced' ? 'Reduced motion: fades only.' : 'Full motion: entrances, glows and drama.';
    pvRows.textContent = '';
    for (const [label, key] of [['Theme', 'theme'], ['Accent colour', 'accent'], ['Glass', 'glass'], ['Motion', 'motion'], ['Interface size', 'scale']]) {
      pvRows.append(el('div', { class: 'g-row' }, el('span', { text: label }), el('span', { class: 'g-fact', text: show(key) })));
    }
    pvRows.append(el('div', { class: 'g-row' }, el('span', { text: 'Language' }), el('span', { class: 'g-fact', text: show('language') })));
  }

  const pfoot = el('p', { class: 'g-pfoot' }, Kit.icon('history', 16), 'Every row says where its value came from. A changed row shows its old default, so you can always go back.');
  // The change history sits after the categories, as a place of its own (prefhistory.js).
  const History = ui.prefHistory;
  const histCount = el('span', { class: 'g-pcount', text: '0' });
  const histBtn = History ? el('button', { type: 'button', class: 'g-pcat g-pcat-hist', role: 'listitem',
    onclick: () => { category = 'history'; if (search.matcher().empty) render(); else search.clear(); } },
  Kit.icon('history', 20), el('span', { text: 'Change history' }), histCount) : null;
  if (History) History.onChange((l) => { histCount.textContent = String(l.length); if (onHistory()) drawHead(); });
  const onHistory = () => !!History && category === 'history';

  root.append(
    el('aside', { class: 'g-glass g-panel g-pcats', dataset: { g: 'panel-l' }, 'aria-label': 'Preference categories' },
      el('div', { class: 'g-ptitle' }, el('h2', { text: 'Preferences' }), el('p', { class: 'g-cap', text: api.hosted ? 'Settings are saved on the host.' : 'Saved on this computer as you change them.' })),
      search.el, count, cats, el('span', { class: 'g-grow' }), about),
    el('div', { class: 'g-pmain', id: 'prefs-rows' }, head, el('div', { class: 'g-pbody' }, el('div', { class: 'g-card g-prowcard', dataset: { g: 'card' } }, rows,
      pfoot), preview)));

  function drawAbout() {
    const changed = Prefs.allRows ? Prefs.allRows().filter((r) => r.default !== undefined && /Default was/.test(Prefs.provenance(r, valueOf(r), ui.prefs().chosenAtFirstStart))).length : 0;
    about.textContent = '';
    about.append(el('p', { class: 'g-pabout-v' }, Kit.icon('info', 16), info ? `Version ${info.version}` : 'Version'),
      el('p', { class: 'g-cap', text: changed ? `${changed} ${changed === 1 ? 'setting differs' : 'settings differ'} from the default.` : 'Every setting is at its default.' }),
      el('p', { class: 'g-cap', text: 'Printing defaults come from the Bambu Studio printer profiles.' }));
  }

  // School mode leaves some rows out while it is on: they are not drawn, not only greyed out.
  const shown = (row) => !ui.inForce().hiddenRows.includes(row.key);
  let hiddenWas = '';
  function render() {
    hiddenWas = ui.inForce().hiddenRows.join();
    const m = search.matcher();
    const hits = all.filter(({ row, cat }) => shown(row) && m.test(`${row.label} ${row.help} ${cat.label}`));
    count.textContent = Match.countText(hits.length, all.length);
    count.hidden = m.empty;
    cats.textContent = '';
    for (const c of Prefs.CATEGORIES) {
      const n = m.empty ? c.rows.filter(shown).length : hits.filter((h) => h.cat === c).length;
      cats.append(el('button', { type: 'button', class: 'g-pcat', role: 'listitem', 'aria-current': String(m.empty && c.id === category), disabled: !m.empty && n === 0,
        onclick: () => { category = c.id; search.clear(); } },
        Kit.icon(c.icon, 20), el('span', { text: c.label }), el('span', { class: 'g-pcount', text: String(n) })));
    }
    if (histBtn) {
      histBtn.setAttribute('aria-current', String(m.empty && onHistory()));
      cats.append(el('span', { class: 'g-pcat-sep', 'aria-hidden': 'true' }), histBtn);
    }
    live = [];
    rows.textContent = '';
    drawHead = () => drawHeadFor(m, hits);
    drawHead();
    pfoot.hidden = m.empty && onHistory();
    if (m.empty && onHistory()) {
      rows.append(History.el);
      History.load();
    } else if (m.empty) {
      const c = Prefs.CATEGORIES.find((x) => x.id === category) || Prefs.CATEGORIES[0];
      c.rows.filter(shown).forEach((r, i) => rows.append(rowCard(displayedRow(r), i)));
    } else {
      if (!hits.length) rows.append(el('div', { class: 'g-empty' }, Kit.icon('search', 36), el('p', { text: 'No setting matches this search.' })));
      hits.forEach((h, i) => rows.append(rowCard({ ...h.row, label: `${h.cat.label}: ${h.row.label}` }, i)));
    }
    drawPreview(); drawAbout();
  }

  let drawHead = () => {};
  function drawHeadFor(m, hits) {
    head.textContent = '';
    if (m.empty && onHistory()) {
      const n = History.count();
      head.append(el('span', { class: 'g-phead-ic' }, Kit.icon('history', 30)),
        el('div', { class: 'g-phead-text' },
          el('div', { class: 'g-phead-line' }, el('span', { class: 'g-eyebrow', text: 'Kept on this computer' }), el('h1', { class: 'g-hero', text: 'Change history' })),
          el('p', { class: 'g-cap', text: 'Every settings change with what it was and when. Put one back, or go back to any point in one press.' })),
        el('span', { class: 'g-spacer' }),
        el('span', { class: 'g-chip' + (n ? ' is-ok' : '') }, Kit.icon('history', 16), n ? `${n} ${n === 1 ? 'change' : 'changes'} kept` : 'No changes yet'));
    } else if (m.empty) {
      const idx = Math.max(0, Prefs.CATEGORIES.findIndex((x) => x.id === category));
      const c = Prefs.CATEGORIES[idx];
      const changed = c.rows.filter((r) => r.default !== undefined && /Default was/.test(Prefs.provenance(r, valueOf(r), ui.prefs().chosenAtFirstStart))).length;
      head.append(el('span', { class: 'g-phead-ic' }, Kit.icon(c.icon, 30)),
        el('div', { class: 'g-phead-text' },
          el('div', { class: 'g-phead-line' }, el('span', { class: 'g-eyebrow', text: `Category ${idx + 1} of ${Prefs.CATEGORIES.length}` }), el('h1', { class: 'g-hero', text: c.label })),
          el('p', { class: 'g-cap', text: BLURB[c.id] || '' })),
        el('span', { class: 'g-spacer' }),
        el('span', { class: 'g-chip' + (changed ? ' is-ok' : '') }, el('i', { class: 'g-pdot', dataset: { from: changed ? 'you' : 'installer' } }), changed ? `${changed} changed by you` : 'All defaults'));
    } else {
      head.append(el('span', { class: 'g-phead-ic' }, Kit.icon('search', 30)),
        el('div', { class: 'g-phead-text' }, el('div', { class: 'g-phead-line' }, el('span', { class: 'g-eyebrow', text: 'Search' }), el('h1', { class: 'g-hero', text: 'Search results' })),
          el('p', { class: 'g-cap', text: `${Match.countText(hits.length, all.length)} across every category.` })));
    }
  }

  const refresh = () => { if (ui.inForce().hiddenRows.join() !== hiddenWas) { render(); return; } for (const fn of live) fn(); drawHead(); drawPreview(); drawAbout(); };
  ui.onPrefs(refresh);
  if (ui.cloud) ui.cloud.onChange(refresh);
  document.addEventListener('bsg:engine', refresh);
  ui.onShow('preferences', (detail) => {
    if (detail && detail.category) category = detail.category;
    if (detail && detail.category && !search.matcher().empty) search.clear(); else render();
    document.getElementById('prefs-rows').scrollTop = 0;
  });
  api.appInfo().then((i) => { info = i; refresh(); });
  render();
})();

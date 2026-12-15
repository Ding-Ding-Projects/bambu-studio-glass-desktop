// Process settings: every process setting Prepare can change, by section, with what
// each does, where its value comes from and a reset to the preset value; the Ink heat
// of the picked slot; the printer preset's facts; and a comparison with another
// process preset. The values themselves live in preparepanel.js (ui.prepareSettings).
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const P = window.BsgPrepare;
  const el = Kit.el;
  const root = $('ws-process');
  const S = () => ui.prepareSettings;

  const GROUPS = [...new Set(P.PROCESS_ROWS.map((d) => d.group))];
  let tab = 'process';            // process, ink or printer
  let group = GROUPS[0];
  let compareName = '';
  let compareSet = null;          // the other preset's settings, once read
  let est = { key: '', yours: null, preset: null, running: '', pct: 0, error: '' };   // the two estimate slices
  const estRows = {};
  let estNote; let estBtn;

  const btn = (props, iconName, label, cls = 'is-tonal') =>
    el('button', { type: 'button', class: `g-btn ${cls}`, ...props }, Kit.icon(iconName, 18), label);
  const roundBtn = (props, iconName, label) =>
    el('button', { type: 'button', class: 'g-ibtn g-ps-round', 'aria-label': label, title: label, ...props }, Kit.icon(iconName, 18));

  // ---------- The page ----------
  const subLine = el('p', { class: 'g-cap', id: 'ps-sub' });
  const presetSel = el('select', { id: 'ps-preset', 'aria-label': 'Process preset' });
  const find = Kit.search({ label: 'Search every setting', placeholder: 'Search every setting', onChange: () => render() });
  const head = el('header', { class: 'g-card g-ps-head', dataset: { g: 'card' } },
    el('span', { class: 'g-ps-headic' }, Kit.icon('gear', 26)),
    el('div', { class: 'g-ps-title' }, el('h1', { text: 'Process settings' }), subLine),
    el('div', { class: 'g-ps-presetf' }, presetSel),
    el('div', { class: 'g-ps-find' }, find.el),
    btn({ id: 'ps-saveas', onclick: () => saveAs() }, 'download', 'Save as'));

  const tabs = el('div', { class: 'g-seg g-ps-tabs', role: 'tablist', 'aria-label': 'Settings for' },
    ...[['process', 'Process'], ['ink', 'Ink'], ['printer', 'Printer']].map(([v, label]) =>
      el('button', { type: 'button', role: 'tab', id: `ps-tab-${v}`, dataset: { tab: v }, 'aria-pressed': String(v === tab), 'aria-selected': String(v === tab) }, label)));
  const listFind = Kit.search({ label: 'Search sections', placeholder: 'Search sections', onChange: () => renderSections() });
  const sections = el('nav', { class: 'g-ps-sections', id: 'ps-sections', 'aria-label': 'Sections' });
  const leftNote = el('p', { class: 'g-cap g-ps-note', text: 'Values come from the slicing engine\'s presets, so they always match what the slicer does. Only the values you change go to the engine.' });
  const left = el('aside', { class: 'g-card g-ps-left', dataset: { g: 'card' } },
    tabs,
    el('div', { class: 'g-ps-listfind' }, listFind.el),
    el('span', { class: 'g-ps-eyebrow', text: 'Sections' }),
    sections,
    el('span', { class: 'g-spacer' }),
    leftNote,
    btn({ id: 'ps-back' }, 'arrow', 'Back to Prepare', 'is-tonal g-ps-back g-mc-flip'));

  const mainTitle = el('h2', { id: 'ps-title' });
  const mainCount = el('span', { class: 'g-chip', id: 'ps-count' });
  const grid = el('div', { class: 'g-ps-grid', id: 'ps-grid' });
  const none = el('p', { class: 'g-cap g-ps-none', id: 'ps-none', hidden: true });
  const mainCard = el('section', { class: 'g-card g-ps-main', 'aria-labelledby': 'ps-title', dataset: { g: 'card' } },
    el('div', { class: 'g-ps-mainhead', id: 'ps-mainhead' }, mainTitle, mainCount, el('span', { class: 'g-spacer' }),
      el('span', { class: 'g-ps-legend' }, el('i', { class: 'g-pdot', dataset: { from: 'you' } }), 'Changed from the preset'),
      el('span', { class: 'g-ps-legend' }, Kit.icon('undo', 16), 'Reset to the preset value')),
    el('div', { class: 'g-ps-scroll' }, grid, none));

  const compareSel = el('select', { id: 'ps-compare', 'aria-label': 'Compare with the preset' });
  const differ = el('span', { class: 'g-chip g-ps-differ', id: 'ps-differ' });
  const chips = el('div', { class: 'g-ps-chips', id: 'ps-diffs' });
  const compareCard = el('section', { class: 'g-card g-ps-compare', 'aria-label': 'Compare to preset', dataset: { g: 'card' } },
    el('div', { class: 'g-ps-comparehead' }, Kit.icon('layers', 20), el('h3', { text: 'Compare to preset' }), el('div', { class: 'g-ps-comparef' }, compareSel), differ),
    el('div', { class: 'g-ps-comparebody' }, chips, estBox()));

  root.append(head, el('div', { class: 'g-ps-body' }, left, el('div', { class: 'g-ps-right' }, mainCard, compareCard)));
  Kit.enhance(root);

  // ---------- Reading what Prepare holds ----------
  const info = () => (S() ? S().info() : { full: false, values: {}, preset: {} });
  const changedIn = (g, inf = info()) => P.PROCESS_ROWS.filter((d) => d.group === g && P.provenance(d, inf.values[d.key], inf.preset[d.key]).changed).length;
  const changedAll = (inf = info()) => Object.keys(P.overrides(inf.values, inf.preset)).length
    + Number(inf.values.startupMode !== inf.preset.startupMode);
  const presetName = (inf) => inf.processLabel || inf.process || 'the process preset';

  // ---------- Sections on the left ----------
  function sectionList() {
    if (tab === 'ink') return [{ id: 'inks', label: 'Inks' }, { id: 'heat', label: 'Heat' }];
    if (tab === 'printer') return [{ id: 'machine', label: 'Machine' }];
    return GROUPS.map((g) => ({ id: g, label: g }));
  }
  function renderSections() {
    const inf = info();
    const m = listFind.matcher();
    sections.textContent = '';
    for (const s of sectionList()) {
      if (!m.test(s.label)) continue;
      const total = tab === 'process' ? P.PROCESS_ROWS.filter((d) => d.group === s.id).length : tab === 'ink' ? (s.id === 'inks' ? inkList().length : 2) : machineRows(inf).length;
      const ch = tab === 'process' ? changedIn(s.id, inf) : tab === 'ink' && s.id === 'heat' ? inkChanged() : 0;
      const on = s.id === group;
      sections.append(el('button', { type: 'button', class: `g-ps-sec${on ? ' is-on' : ''}`, 'aria-current': on ? 'true' : 'false', dataset: { g: on ? 'cta' : '' },
        onclick: () => { group = s.id; render(); } },
      el('span', { class: 'g-ps-secname', text: s.label }),
      ch ? el('span', { class: 'g-ps-badge is-changed', title: `${ch} changed`, text: String(ch) }) : null,
      el('span', { class: 'g-ps-badge', title: `${total} ${s.id === 'inks' ? 'Inks' : 'settings'}`, text: String(total) })));
    }
  }

  // ---------- One setting card ----------
  function control(def, value) {
    if (def.kind === 'choice') {
      const preparation = def === P.STARTUP ? info() : null;
      const sel = el('select', { 'aria-label': def.label, disabled: preparation && (preparation.slicing || preparation.startupModes.length === 1) },
        ...def.choices.map((c) => el('option', { value: c.value, text: c.label, disabled: preparation && !preparation.startupModes.includes(c.value) })));
      sel.value = P.normal(def, value) || def.choices[0].value;
      sel.addEventListener('change', () => S().change(def.key, sel.value));
      const box = el('div', { class: 'g-ps-ctl is-choice' }, sel);
      Kit.dropdown(sel);
      return box;
    }
    if (def.kind === 'switch') {
      const on = P.normal(def, value) === '1';
      const box = el('input', { type: 'checkbox', role: 'switch', 'aria-label': def.label });
      box.checked = on;
      box.addEventListener('change', () => S().change(def.key, box.checked ? '1' : '0'));
      return el('label', { class: 'g-ps-ctl is-switch' }, el('span', { class: 'g-ps-onoff', text: on ? 'On' : 'Off' }), el('span', { class: 'g-switch' }, box, el('span')));
    }
    const n = parseFloat(P.normal(def, value) || '0') || 0;
    const input = el('input', { class: 'g-field g-ps-num', type: 'number', min: String(def.min), max: String(def.max), step: String(def.step), value: String(n), 'aria-label': def.unit ? `${def.label} in ${def.unit}` : def.label });
    input.addEventListener('change', () => S().change(def.key, input.value));
    const by = (d) => S().change(def.key, String(Number((n + d * def.step).toFixed(4))));
    return el('div', { class: 'g-ps-ctl is-num' },
      roundBtn({ disabled: n <= def.min, onclick: () => by(-1) }, 'minus', `Lower ${def.label.toLowerCase()}`),
      el('label', { class: 'g-ps-val' }, input, def.unit ? el('span', { class: 'g-ps-unit', text: def.unit }) : ''),
      roundBtn({ disabled: n >= def.max, onclick: () => by(1) }, 'plus', `Raise ${def.label.toLowerCase()}`));
  }

  function settingCard(def, inf, i) {
    const value = inf.values[def.key];
    const preset = inf.preset[def.key];
    const p = P.provenance(def, value, preset, presetName(inf));
    const hasPreset = P.normal(def, preset) !== '';
    const from = p.changed ? `Changed by you. Preset value: ${P.display(def, preset)}` : hasPreset ? `Default from ${presetName(inf)}` : 'The preset does not set this, so the engine uses its own default.';
    const card = el('article', { class: `g-ps-set${p.changed ? ' is-changed' : ''}`, dataset: { key: def.key } },
      el('div', { class: 'g-ps-sethead' },
        el('h3', {}, p.changed ? el('i', { class: 'g-pdot', dataset: { from: 'you' }, 'aria-hidden': 'true' }) : null, def.label, ui.processInfo ? ui.processInfo.button(def) : null),
        control(def, value),
        roundBtn({ class: 'g-ibtn g-ps-round g-ps-reset', disabled: !p.changed, onclick: () => S().reset(def.key) }, 'undo', `Reset ${def.label.toLowerCase()} to the preset value`)),
      el('p', { class: 'g-ps-help', text: def === P.STARTUP ? P.startupHelp(value, inf.startupModes) : P.HELP[def.key] || '' }),
      el('p', { class: 'g-ps-from' },
        el('span', { class: `g-ps-tag is-${p.changed ? 'you' : hasPreset ? 'preset' : 'engine'}`, text: p.changed ? 'Yours' : hasPreset ? 'Preset' : 'Engine default' }),
        el('span', { text: from })));
    card.style.setProperty('--i', String(i));
    return card;
  }

  // ---------- The project's Inks: edit, remove or merge each one from here too ----------
  // The same actions as the Ink card on Prepare, through the same code: Remove asks with two keys
  // and a slide and says where the Ink's objects go; Merge with moves them to the Ink picked.
  const panel = () => ui.preparePanel;
  const inkList = () => (panel()?.inkMap ? panel().inkMap().inks : []);
  function inkCards(inf) {
    const inks = inkList();
    const one = inks.length < 2;
    return inks.map((k, i) => {
      const n = k.slot;
      const picked = i === inf.picked;
      const more = roundBtn({ class: 'g-ibtn g-ps-round g-ps-inkmore', 'aria-haspopup': 'menu', onclick: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        panel().inkMenu(i, r.left - 220, r.bottom + 6);
      } }, 'more', `More for Ink ${n}`);
      const remove = btn({ class: 'g-btn is-tonal is-danger g-ps-inkremove', disabled: one,
        title: one ? 'A project always keeps one Ink' : `Remove Ink ${n}. It says first which objects use it, then you turn two keys and slide.`,
        onclick: () => panel().removeInk(n) }, 'trash', `Remove Ink ${n}`);
      const card = el('article', { class: `g-ps-set g-ps-ink${picked ? ' is-picked' : ''}`, dataset: { key: `ink-${n}` } },
        el('div', { class: 'g-ps-sethead' },
          el('span', { class: `g-ps-inkbadge${k.dark ? ' is-dark' : ''}`, style: { '--c': k.colour || '#888' }, 'aria-hidden': 'true', text: String(n) }),
          el('h3', { class: 'g-ps-inkname' }, el('span', { text: `Ink ${n}: ${k.name}` }), k.type ? el('span', { class: 'g-chip g-ps-inktype', text: k.type }) : null),
          roundBtn({ onclick: () => panel().editInk(i) }, 'edit', `Edit Ink ${n}: colour, heat, remove`),
          more),
        el('p', { class: 'g-ps-help', text: k.origin || '' }),
        el('div', { class: 'g-ps-inkacts' },
          btn({ onclick: () => { panel().pickInk(i); group = 'heat'; render(); animateIn(); } }, 'sun', `Heat for Ink ${n}`, picked ? 'is-tonal is-on' : 'is-tonal'),
          remove,
          one ? el('span', { class: 'g-cap', text: 'A project always keeps one Ink' }) : null));
      card.style.setProperty('--i', String(i));
      return card;
    });
  }

  // ---------- Ink heat and printer facts ----------
  function inkChanged() {
    if (!S()) return 0;
    const t = S().inkTemps();
    let n = 0;
    if (t.preset.nozzle !== undefined && Number(t.nozzle) !== Number(t.preset.nozzle)) n++;
    if (t.preset.bed !== undefined && Number(t.bed) !== Number(t.preset.bed)) n++;
    return n;
  }
  function heatCards(inf) {
    const t = S().inkTemps();
    const slot = inf.slots[inf.picked] || 'the Ink preset';
    const rows = [
      { field: 'nozzle', label: 'Nozzle temperature', help: 'How hot the nozzle is while it prints this Ink.', now: t.nozzle, preset: t.preset.nozzle, max: 350 },
      { field: 'bed', label: 'Bed temperature', help: 'How hot the plate is under this Ink, for the plate type chosen in Prepare.', now: t.bed, preset: t.preset.bed, max: 130 },
    ];
    return rows.map((r, i) => {
      const changed = r.preset !== undefined && Number(r.now) !== Number(r.preset);
      const n = Number(r.now) || 0;
      const input = el('input', { class: 'g-field g-ps-num', type: 'number', min: '0', max: String(r.max), step: '1', value: String(n), 'aria-label': `${r.label} in °C` });
      input.addEventListener('change', () => S().setInkTemp(r.field, input.value));
      const card = el('article', { class: `g-ps-set${changed ? ' is-changed' : ''}`, dataset: { key: r.field } },
        el('div', { class: 'g-ps-sethead' },
          el('h3', {}, changed ? el('i', { class: 'g-pdot', dataset: { from: 'you' }, 'aria-hidden': 'true' }) : null, r.label),
          el('div', { class: 'g-ps-ctl is-num' },
            roundBtn({ disabled: n <= 0, onclick: () => S().setInkTemp(r.field, n - 5) }, 'minus', `Lower ${r.label.toLowerCase()}`),
            el('label', { class: 'g-ps-val' }, input, el('span', { class: 'g-ps-unit', text: '°C' })),
            roundBtn({ disabled: n >= r.max, onclick: () => S().setInkTemp(r.field, n + 5) }, 'plus', `Raise ${r.label.toLowerCase()}`)),
          roundBtn({ class: 'g-ibtn g-ps-round g-ps-reset', disabled: !changed, onclick: () => S().setInkTemp(r.field, r.preset) }, 'undo', `Reset ${r.label.toLowerCase()} to the preset value`)),
        el('p', { class: 'g-ps-help', text: r.help }),
        el('p', { class: 'g-ps-from', text: changed ? `Changed by you. Preset value: ${r.preset}°C` : `Default from ${slot}` }));
      card.style.setProperty('--i', String(i));
      return card;
    });
  }
  function machineRows(inf) {
    const set = inf.printerSet || {};
    const rows = [['Printer preset', inf.printer || 'None chosen', 'The printer the slice is made for.']];
    if (inf.bed) rows.push(['Bed size', `${Math.round(inf.bed.x)} x ${Math.round(inf.bed.y)} mm`, 'The printable area of the plate.']);
    const nozzle = P.first(set.nozzle_diameter);
    if (nozzle) rows.push(['Nozzle', `${Number(nozzle)} mm`, 'The nozzle the printer preset is made for.']);
    const height = P.first(set.printable_height);
    if (height) rows.push(['Printable height', `${Number(height)} mm`, 'The tallest part the printer can make.']);
    rows.push(['Plate type', P.plate(inf.plate).label, 'Chosen in Prepare. It sets the bed heat of each Ink.']);
    return rows;
  }
  function machineCards(inf) {
    return machineRows(inf).map(([label, value, help], i) => {
      const card = el('article', { class: 'g-ps-set is-fact' },
        el('div', { class: 'g-ps-sethead' }, el('h3', { text: label }), el('span', { class: 'g-ps-fact', text: value })),
        el('p', { class: 'g-ps-help', text: help }),
        el('p', { class: 'g-ps-from', text: 'From the printer preset. Change the printer in Prepare.' }));
      card.style.setProperty('--i', String(i));
      return card;
    });
  }

  // ---------- The main card ----------
  function render() {
    const inf = info();
    root.classList.toggle('is-walls', !inf.full);
    const file = ($('project-name') || {}).textContent || '';
    const plateNo = ui.plate && ui.plate.number ? ui.plate.number() : 1;
    const ch = changedAll(inf);
    subLine.textContent = inf.full
      ? `Plate ${plateNo}${file && file !== 'No model open' ? ` of ${file}` : ''}. ${ch ? `${ch} ${ch === 1 ? 'value' : 'values'} changed.` : 'Every value is the preset\'s.'}`
      : 'Install the full slicing engine on Home to change every process setting. The walls-only engine uses the Process card on Prepare.';
    if (S()) {
      const opts = S().processOptions();
      presetSel.textContent = '';
      for (const o of opts) presetSel.append(el('option', { value: o.value, text: o.label }));
      presetSel.value = inf.process || '';
      compareSel.textContent = '';
      for (const o of opts) compareSel.append(el('option', { value: o.value, text: o.label }));
      if (!compareName || !opts.some((o) => o.value === compareName)) compareName = inf.process || '';
      compareSel.value = compareName;
    }
    presetSel.disabled = compareSel.disabled = !inf.full;
    $('ps-saveas').disabled = !inf.full;
    for (const b of tabs.querySelectorAll('button')) { const on = b.dataset.tab === tab; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-selected', String(on)); }
    if (!sectionList().some((s) => s.id === group)) group = sectionList()[0].id;
    renderSections();

    const m = find.matcher();
    const searching = find.el.querySelector('input') && find.el.querySelector('input').value.trim() !== '';
    grid.textContent = '';
    let cards = [];
    if (!inf.full) cards = [];
    else if (tab === 'ink' && group === 'inks') { mainTitle.textContent = 'Inks in this project'; cards = inkCards(inf); }
    else if (tab === 'ink') { mainTitle.textContent = `Heat for Ink ${inf.picked + 1}`; cards = heatCards(inf); }
    else if (tab === 'printer') { mainTitle.textContent = 'Machine'; cards = machineCards(inf); }
    else {
      const defs = P.PROCESS_ROWS.filter((d) => (searching ? m.test(`${d.label} ${d.group} ${d.help || P.HELP[d.key] || ''}`) : d.group === group));
      mainTitle.textContent = searching ? 'Search results' : group;
      cards = defs.map((d, i) => settingCard(d, inf, i));
    }
    grid.append(...cards);
    mainCard.classList.toggle('is-inks', tab === 'ink' && group === 'inks');
    mainCount.textContent = tab === 'ink' && group === 'inks' ? `${cards.length} ${cards.length === 1 ? 'Ink' : 'Inks'}` : `${cards.length} ${cards.length === 1 ? 'setting' : 'settings'}`;
    none.hidden = !!cards.length;
    none.textContent = inf.full ? 'No setting matches this search.' : 'Process settings open once the full slicing engine is installed.';
    if (!inf.full) { mainTitle.textContent = 'Full engine needed'; mainCount.textContent = '0 settings'; }
    renderCompare(inf);
  }

  // ---------- Save as: your values become a preset of your own ----------
  async function saveAs() {
    const inf = info();
    if (!inf.full || !S() || !S().saveAs) return;
    const input = el('input', { type: 'text', class: 'g-field g-ps-namein', id: 'ps-saveas-name', maxlength: '80', value: S().suggestName(), 'aria-label': 'Name of the new preset', 'data-autofocus': true });
    const err = el('p', { class: 'g-cap g-ps-nameerr', role: 'alert' });
    const n = changedAll(inf);
    const name = await Kit.dialog({
      title: 'Save as a new preset',
      dismissValue: null,
      body: (done) => {
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done('__save'); } });
        return [
          el('p', { text: `Keeps ${n === 1 ? 'the 1 value' : `the ${n} values`} you changed on top of ${inf.base || 'this preset'}, for this printer. It shows in the process list as yours.` }),
          el('p', { class: 'g-cap' }, el('strong', { text: P.STARTUP.label }), ' · ', el('span', { text: P.display(P.STARTUP, inf.values.startupMode) })),
          el('label', { class: 'g-ps-namef' }, el('span', { class: 'g-ps-eyebrow', text: 'Preset name' }), input),
          err];
      },
      actions: [{ label: 'Cancel', value: null }, { label: 'Save preset', value: '__save', kind: 'filled', cta: true, icon: 'download', id: 'ps-saveas-go' }],
    });
    if (name == null) return;
    const r = await S().saveAs(input.value);
    if (!r || !r.ok) { Kit.toast((r && r.error) || 'The preset was not saved.', { error: true }); return; }
    compareName = '';
    render(); readCompare();
    Kit.toast(`${r.replaced ? 'Saved over your preset' : 'Saved as a new preset'}: ${r.preset.name}`);
  }

  // ---------- Time and Ink beside each other: two estimate slices of this plate ----------
  // The board draws a bar for your values and one for the compared preset. They come from real
  // slices on this computer, made when Estimate both is pressed, never from a guess.
  function estBox() {
    const row = (who, label) => {
      const fill = el('i', { class: 'g-ps-estfill' });
      const txt = el('span', { class: 'g-ps-esttxt', text: 'Not sliced' });
      estRows[who] = { fill, txt, row: el('div', { class: `g-ps-estrow is-${who}` }, el('b', { text: label }), el('span', { class: 'g-ps-esttrack' }, fill), txt) };
      return estRows[who].row;
    };
    estNote = el('p', { class: 'g-cap g-ps-estnote' });
    estBtn = btn({ id: 'ps-estimate', onclick: () => est.running ? ui.jobs.open() : estimateBoth() }, 'clock', 'Estimate both');
    return el('div', { class: 'g-ps-est', id: 'ps-est', 'aria-live': 'polite' }, row('yours', 'Yours'), row('preset', 'Preset'),
      el('div', { class: 'g-ps-estfoot' }, estNote, estBtn));
  }
  const estKey = (inf) => JSON.stringify([inf.values, inf.process, compareName, inf.plate, ui.plate ? ui.plate.count() : 0, inf.slots]);
  const hm = (sec) => { const m = Math.max(1, Math.round(sec / 60)); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`; };
  function renderEst(inf = info()) {
    const box = $('ps-est');
    if (!box) return;
    box.classList.toggle('is-off', !inf.full || tab !== 'process');
    const stale = est.key && est.key !== estKey(inf);
    const max = Math.max(1, ...['yours', 'preset'].map((w) => (est[w] ? est[w].seconds : 0)));
    for (const w of ['yours', 'preset']) {
      const r = estRows[w];
      const v = est[w];
      const running = est.running === w;
      r.row.classList.toggle('is-run', running);
      r.row.classList.toggle('is-stale', !!stale && !!v);
      r.fill.style.width = running ? `${Math.max(6, est.pct)}%` : v ? `${Math.max(4, Math.round(v.seconds / max * 100))}%` : '0%';
      r.txt.textContent = running ? `Slicing, ${Math.round(est.pct)}%` : v ? `${hm(v.seconds)}, ${Math.round(v.grams)} g` : 'Not sliced';
    }
    estBtn.disabled = !inf.full || tab !== 'process';
    const q = ui.sliceQueue?.queue;
    const position = q?.waiting.findIndex((job) => job.kind === 'estimate' && job.owner.id === ui.sessions.current()) ?? -1;
    const wording = window.BsgTabText;
    estBtn.lastChild.textContent = est.running ? wording('Job queue', '工作佇列')
      : q?.blocker ? wording('Queue estimates', '預算排隊') : 'Estimate both';
    estBtn.title = q?.blocker ? wording('Runs after ', '排喺呢份工作之後 ') + q.blocker.label : '';
    estNote.classList.toggle('is-bad', !!est.error);
    estNote.textContent = !inf.full ? 'Estimates need the full slicing engine.'
      : tab !== 'process' ? 'Time and weight estimates follow the process settings. Switch to Process to compare them.'
        : position >= 0 ? '#' + (position + 1) + ' · ' + wording('Runs after ', '排喺呢份工作之後 ') + (q.jobs[position]?.label || '')
        : est.error ? est.error
          : est.running ? `Slicing this plate with ${est.running === 'yours' ? 'your values' : compareLabel()} on this computer.`
            : stale ? 'These were sliced before a change. Estimate again to see the new ones.'
              : est.yours ? `Both slices of this plate, made on this computer. ${diffLine()}`
                : 'Slices this plate twice on this computer, with your values and with the compared preset.';
  }
  function diffLine() {
    if (!est.yours || !est.preset) return '';
    const d = est.yours.seconds - est.preset.seconds;
    const g = est.yours.grams - est.preset.grams;
    if (Math.abs(d) < 60 && Math.abs(g) < 1) return 'They are about the same.';
    return `Yours is ${hm(Math.abs(d))} ${d > 0 ? 'slower' : 'faster'} and uses ${Math.abs(Math.round(g))} g ${g > 0 ? 'more' : 'less'} Ink.`;
  }
  const comparisons = new Map();
  document.addEventListener('bsg:job-queue', () => { if (estNote) renderEst(); });
  document.addEventListener('bsg:project-switch', () => {
    est = comparisons.get(ui.sessions.current()) || { key: '', yours: null, preset: null, running: '', pct: 0, error: '' };
    if (estNote) renderEst();
  });
  document.addEventListener('bsg:project-close', (e) => comparisons.delete(e.detail));
  async function estimateBoth() {
    if (!ui.compareEstimates || est.running) return;
    const owner = ui.sessions.owner();
    const inf = info();
    const session = est = { key: estKey(inf), yours: null, preset: null, running: 'yours', pct: 0, error: '' };
    comparisons.set(owner.id, session);
    renderEst(inf);
    const r = await ui.compareEstimates(compareName || inf.process, (part, result) => {
      if (result) { session[part] = result; if (part === 'preset') session.running = ''; }
      else { session.running = part; session.pct = 0; session.error = ''; }
      if (est === session) renderEst();
    });
    session.running = '';
    if (!r.ok) session.error = r.error || 'Comparison cancelled. Estimate again to use the current plate.';
    if (est === session) renderEst();
  }
  if (window.bsg && window.bsg.slicer && window.bsg.slicer.onEstimate) {
    window.bsg.slicer.onEstimate((m) => { if (est.running && ui.sliceQueue?.isEstimating()) { est.pct = Math.max(est.pct, Math.min(99, Number(m.percent) || 0)); renderEst(); } });
  }

  // ---------- Compare to preset ----------
  async function readCompare() {
    const inf = info();
    if (!inf.full || !S()) { compareSet = null; return; }
    compareSet = compareName === inf.process ? inf.preset : await S().presetSettings(compareName);
    renderCompare(info());
  }
  const compareLabel = () => { const o = [...compareSel.options].find((x) => x.value === compareName); return o ? o.textContent : compareName; };
  function renderCompare(inf) {
    renderEst(inf);
    chips.textContent = '';
    if (!inf.full) { differ.textContent = '0 differ'; return; }
    const base = compareSet || inf.preset;
    const diffs = P.PROCESS_ROWS.filter((d) => {
      const mine = P.normal(d, inf.values[d.key]);
      const theirs = P.normal(d, base[d.key]);
      return mine !== '' && theirs !== '' && mine !== theirs;
    });
    differ.textContent = `${diffs.length} differ`;
    differ.classList.toggle('is-same', !diffs.length);
    if (!diffs.length) chips.append(el('p', { class: 'g-cap', text: `Your values match ${compareLabel() || 'the preset'}.` }));
    diffs.forEach((d, i) => {
      const chip = el('button', { type: 'button', class: 'g-ps-diff', title: `Open ${d.label}`, onclick: () => { tab = 'process'; group = d.group; find.clear(); render(); flash(d.key); } },
        el('span', { class: 'g-ps-difflabel', text: d.label }),
        el('span', { class: 'g-ps-old', text: P.display(d, base[d.key]) }),
        Kit.icon('arrow', 14),
        el('strong', { text: P.display(d, inf.values[d.key]) }));
      chip.style.setProperty('--i', String(i));
      chips.append(chip);
    });
  }
  function flash(key) {
    const card = grid.querySelector(`[data-key="${key}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    card.classList.remove('is-flash'); void card.offsetWidth; card.classList.add('is-flash');
  }

  // ---------- Wiring ----------
  // Cards fly in when a section opens, not each time a value changes.
  function animateIn() {
    grid.classList.remove('is-in'); void grid.offsetWidth; grid.classList.add('is-in');
    clearTimeout(grid.inTimer); grid.inTimer = setTimeout(() => grid.classList.remove('is-in'), 1400);
  }
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    tab = b.dataset.tab; group = sectionList()[0].id;
    render(); animateIn();
  });
  sections.addEventListener('click', animateIn);
  presetSel.addEventListener('change', async () => { if (S() && presetSel.value) { await S().chooseProcess(presetSel.value); readCompare(); } });
  compareSel.addEventListener('change', () => { compareName = compareSel.value; readCompare(); });
  $('ps-back').addEventListener('click', () => ui.showWorkspace('prepare'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden && ![...document.querySelectorAll('.g-pop, .g-scrim, .g-alarm, dialog[open]')].some((n) => n.checkVisibility())) ui.showWorkspace('prepare'); });

  ui.onShow('process', () => { render(); animateIn(); readCompare(); });
  // An Ink removed, merged or recoloured anywhere redraws the list here.
  document.addEventListener('bsg:inkcolours', () => { if (!root.hidden) render(); });
  ui.ready.then(() => { if (S()) S().onChange(() => { if (!root.hidden) render(); }); });
  ui.addCommand({ label: 'Open every process setting', run: () => ui.showWorkspace('process') });

  // Prepare's dock shows these same setting cards beside the 3D view (processdock.js), and its
  // Open the full page button lands here on the section and search it had.
  ui.processCards = {
    groups: () => GROUPS.slice(),
    info,
    card: (def, i) => settingCard(def, info(), i),
    changedIn: (g) => changedIn(g),
    changedAll: () => changedAll(),
    presetName: () => presetName(info()),
    openPage: (g, query) => {
      tab = 'process';
      if (g && GROUPS.includes(g)) group = g;
      else if (!GROUPS.includes(group)) group = GROUPS[0];
      find.input.value = query || '';
      ui.showWorkspace('process');
    },
  };
  render();
})();

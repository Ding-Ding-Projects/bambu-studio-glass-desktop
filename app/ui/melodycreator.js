// Melody creator: write a tune of up to three voices that the printer plays through M1006 lines,
// hear it on this computer, play it on an idle printer, copy its G-code, or save and open it as
// a file the source fork's creator reads too, or add it to the chosen printer's start or end
// G-code so every slice for that printer plays it. Rules: ui/lib/melody-model.js and
// ui/lib/printer-melodies.js.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const MM = window.BsgMelodyModel;
  const MS = window.BsgMelody;
  const api = window.bsg.melodies;
  const printers = window.bsg.printers;
  const el = Kit.el;
  const root = $('ws-melody');

  let tune = MM.fromPreset('c_major_scale');
  let selected = 0;
  let voiceOn = 0;          // the voice the step editor changes
  let removed = null;       // { index, step } for Undo remove
  let playing = null;       // { ctx, stopAt, raf }
  let saveTimer = 0;

  // ---------- Building the page ----------
  // Every text button carries its icon first.
  const btn = (props, iconName, label, cls = 'is-tonal') =>
    el('button', { type: 'button', class: `g-btn ${cls}`, ...props }, Kit.icon(iconName, 18), label);
  const iconBtn = (props, iconName, label) =>
    el('button', { type: 'button', class: 'g-ibtn g-mc-ib', 'aria-label': label, title: label, ...props }, Kit.icon(iconName, 18));

  const presetSel = el('select', { id: 'mc-preset', 'aria-label': 'Start from' },
    el('option', { value: '', text: 'Empty melody' }), ...MM.PRESETS.map((p) => el('option', { value: p.id, text: p.name })));
  presetSel.value = 'c_major_scale';
  const nameIn = el('input', { class: 'g-field', id: 'mc-name', type: 'text', maxlength: String(MM.MAX_NAME), placeholder: 'Name this tune', 'aria-label': 'Name', spellcheck: 'false' });
  const tickIn = el('input', { class: 'g-field g-mc-numin', id: 'mc-tick', type: 'number', min: String(MM.MIN_TICK_MS), max: String(MM.MAX_TICK_MS), step: '1', 'aria-label': 'Tick length in milliseconds, preview only' });
  const stepFind = Kit.search({ label: 'steps', placeholder: 'Search notes, such as C4 or F#', onChange: renderSteps });
  const rows = el('tbody', { id: 'mc-rows' });
  const table = el('table', { class: 'g-mc-table', 'aria-label': 'Melody steps' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col', text: 'Step' }),
      ...[1, 2, 3].flatMap((n) => [el('th', { scope: 'col', class: `g-mc-v${n}`, text: `Voice ${n}` }), el('th', { scope: 'col', text: 'Ticks' }), el('th', { scope: 'col', text: 'Vol', title: 'Volume', 'aria-label': 'Volume' })]))),
    rows);
  const none = el('p', { class: 'g-cap g-mc-none', id: 'mc-none', text: 'No step matches this search.', hidden: true });
  const lenText = el('span', { class: 'g-cap g-mc-len', id: 'mc-length' });
  const undoBtn = btn({ id: 'mc-undo', hidden: true }, 'undo', 'Undo remove', 'is-text');

  // The title card: name, starting tune and Load, as on the board.
  const head = el('div', { class: 'g-card g-mc-head', dataset: { g: 'card' } },
    el('div', { class: 'g-mc-title' }, el('h2', {}, 'Melody creator', el('span', { class: 'g-mc-sub', text: ' Compose a tune of up to three voices.' }))),
    el('label', { class: 'g-mc-namef' }, el('span', { class: 'g-sr', text: 'Name' }), nameIn),
    el('label', { class: 'g-mc-fromf' }, el('span', { class: 'g-sr', text: 'Start from' }), presetSel),
    btn({ id: 'mc-load' }, 'download', 'Load'));

  // The melody at a glance: one column per step, one bar per voice, higher notes higher up.
  const roll = el('div', { class: 'g-mc-roll', id: 'mc-roll', role: 'listbox', 'aria-label': 'Steps drawn as a melody' });
  const rollCard = el('section', { class: 'g-card g-mc-rollcard', 'aria-label': 'Melody', dataset: { g: 'card' } },
    el('div', { class: 'g-mc-rollhead' },
      ...[1, 2, 3].map((n) => el('span', { class: 'g-mc-vchip' }, el('span', { class: `g-mc-dot g-mc-v${n}` }), `Voice ${n}`)),
      el('span', { class: 'g-spacer' }),
      el('span', { class: 'g-mc-ticklabel', title: 'Only the preview here uses the tick length. The printer plays each note for its own length.' }, 'Tick length', el('span', { class: 'g-sr', text: ', preview only' })),
      iconBtn({ id: 'mc-tick-down' }, 'minus', 'Shorter tick'),
      el('label', { class: 'g-mc-stepval' }, tickIn, el('span', { text: 'ms' })),
      iconBtn({ id: 'mc-tick-up' }, 'plus', 'Longer tick')),
    roll);

  const backBtn = btn({ id: 'mc-back' }, 'arrow', 'Back to Melodies', 'is-text g-mc-flip');
  const tuneCard = el('section', { class: 'g-card g-mc-tune', 'aria-label': 'The steps', dataset: { g: 'card' } },
    el('div', { class: 'g-mc-tools' },
      el('div', { class: 'g-mc-find' }, stepFind.el),
      el('span', { class: 'g-spacer' }),
      // The five step actions as one icon toolbar, each named for screen readers and on hover.
      el('div', { class: 'g-mc-tb', role: 'toolbar', 'aria-label': 'Step actions' },
        iconBtn({ id: 'mc-add' }, 'plus', 'Add step'),
        iconBtn({ id: 'mc-dup' }, 'copy', 'Duplicate step'),
        iconBtn({ id: 'mc-up', class: 'g-ibtn g-mc-ib g-mc-flip' }, 'chev', 'Move step up'),
        iconBtn({ id: 'mc-down' }, 'chev', 'Move step down'),
        iconBtn({ id: 'mc-remove', class: 'g-ibtn g-mc-ib is-danger' }, 'trash', 'Remove step'))),
    el('div', { class: 'g-mc-scroll' }, table, none),
    el('div', { class: 'g-mc-foot' }, lenText, undoBtn, el('span', { class: 'g-spacer' }), backBtn));

  // The selected step's editor, the tools and the printer, in one tall card.
  const voiceSeg = el('div', { class: 'g-seg g-mc-voices', role: 'group', 'aria-label': 'Voice' },
    ...[0, 1, 2].map((v) => el('button', { type: 'button', id: `mc-voice-${v + 1}`, 'aria-pressed': String(v === 0) }, el('span', { class: `g-mc-dot g-mc-v${v + 1}` }), `Voice ${v + 1}`)));
  const noteIn = el('input', { class: 'g-field g-mc-bigin', id: 'mc-note', type: 'text', 'aria-label': 'Note', placeholder: 'rest', spellcheck: 'false', autocomplete: 'off' });
  const ticksIn = el('input', { class: 'g-field g-mc-bigin g-mc-numin', id: 'mc-ticks', type: 'number', min: '0', max: String(MM.MAX_TICKS), 'aria-label': 'Length in ticks' });
  const volIn = el('input', { class: 'g-range', id: 'mc-vol', type: 'range', min: '0', max: '100', 'aria-label': 'Volume' });
  const volOut = el('span', { class: 'g-mc-volout', id: 'mc-vol-out' });
  const selTitle = el('h3', { class: 'g-mc-eyebrow', id: 'mc-sel-title' });
  const quickIn = el('input', { class: 'g-field', id: 'mc-quick', type: 'text', placeholder: 'c4 e4/5 g4/20 r c5', 'aria-label': 'Quick notation', spellcheck: 'false', autocomplete: 'off' });
  const codeBox = el('pre', { class: 'g-mc-code', id: 'mc-code', tabindex: '0', 'aria-label': 'The G-code' });
  const previewLabel = el('span', { id: 'mc-preview-label', text: 'Preview' });
  const previewBtn = btn({ id: 'mc-preview' }, 'play', previewLabel);
  const printerSel = el('select', { id: 'mc-printer', 'aria-label': 'Printer to play on' });
  const sideLen = el('p', { class: 'g-cap g-mc-sidelen', id: 'mc-side-length' });
  const side = el('aside', { class: 'g-card g-mc-side', 'aria-label': 'Selected step', dataset: { g: 'card' } },
    selTitle,
    voiceSeg,
    el('div', { class: 'g-mc-row' }, el('span', { class: 'g-mc-rowlabel', text: 'Note' }),
      iconBtn({ id: 'mc-lower' }, 'minus', 'One note lower'), noteIn, iconBtn({ id: 'mc-higher' }, 'plus', 'One note higher')),
    el('div', { class: 'g-mc-row' }, el('span', { class: 'g-mc-rowlabel', text: 'Duration' }),
      iconBtn({ id: 'mc-shorter' }, 'minus', 'One tick shorter'),
      el('label', { class: 'g-mc-stepval is-big' }, ticksIn, el('span', { text: 'ticks' })),
      iconBtn({ id: 'mc-longer' }, 'plus', 'One tick longer')),
    el('div', { class: 'g-mc-row g-mc-volrow' }, el('span', { class: 'g-mc-rowlabel', text: 'Volume' }), volIn, volOut),
    el('p', { class: 'g-cap', id: 'mc-edit-note' }),
    el('span', { class: 'g-mc-eyebrow', text: 'Quick notation' }),
    el('div', { class: 'g-mc-inline' }, quickIn, btn({ id: 'mc-quick-go' }, 'refresh', 'Replace steps')),
    el('p', { class: 'g-cap g-mc-hint', text: 'Notes with an optional /ticks, and r for a rest. They go to voice 1 at full volume.' }),
    el('span', { class: 'g-mc-eyebrow', text: 'G-code' }),
    codeBox,
    el('span', { class: 'g-mc-eyebrow', text: 'Printer' }),
    printerSel,
    el('div', { class: 'g-mc-pair' }, previewBtn, btn({ id: 'mc-play-printer', dataset: { g: 'cta' } }, 'printer', 'Play on printer', 'is-filled')),
    el('div', { class: 'g-mc-trio' }, btn({ id: 'mc-copy' }, 'copy', 'Copy G-code'), btn({ id: 'mc-save' }, 'download', 'Save'), btn({ id: 'mc-open' }, 'folder', 'Open')),
    el('div', { class: 'g-mc-pair g-mc-addgc' },
      btn({ id: 'mc-add-start', title: 'Put the melody into the printer preset\'s start G-code (an earlier melody block is replaced)' }, 'plus', 'Add to start G-code'),
      btn({ id: 'mc-add-end', title: 'Put the melody into the printer preset\'s end G-code (an earlier melody block is replaced)' }, 'plus', 'Add to end G-code')),
    el('div', { class: 'g-mc-kept', id: 'mc-kept', hidden: true }),
    el('p', { class: 'g-cap g-mc-status', id: 'mc-status', role: 'status', 'aria-live': 'polite' }),
    sideLen);

  // Stage melodies: every print stage, whether it plays a tune and which, with a quick Set a melody
  // and Random, which gives the stage a different tune from its own list at every slice.
  const stFind = Kit.search({ label: 'stages', placeholder: 'Search stages and tunes', onChange: () => renderStages() });
  const stCount = el('span', { class: 'g-chip g-mc-stcount', id: 'mc-st-count' });
  const stFill = el('span', { class: 'g-mc-stfill', id: 'mc-st-fill' });
  const stBar = el('div', { class: 'g-mc-stbar', role: 'progressbar', 'aria-label': 'Stages with a melody', 'aria-valuemin': '0' }, stFill);
  const stList = el('div', { class: 'g-mc-stlist', id: 'mc-st-list', role: 'list', 'aria-label': 'Print stages' });
  const stNone = el('p', { class: 'g-cap g-mc-none', id: 'mc-st-none', text: 'No stage matches this search.', hidden: true });
  const stDie = Kit.icon('dice', 18);
  // Fill silent stages: every stage that plays nothing gets a tune from the chosen default theme.
  const fillTheme = el('select', { id: 'mc-fill-theme', 'aria-label': 'Default theme for silent stages' },
    ...(MS ? MS.catalog.seasons : []).map((s) => el('option', { value: s.id, text: s.name })));
  const fillText = el('span', { id: 'mc-st-filltext', text: 'Fill silent' });
  const fillBtn = el('button', { type: 'button', class: 'g-btn is-filled g-mc-stfillbtn', id: 'mc-st-fillsilent', dataset: { g: 'cta' } }, Kit.icon('music', 16), fillText);
  const stageCard = el('section', { class: 'g-card g-mc-stages', id: 'mc-stages', 'aria-label': 'Stage melodies', dataset: { g: 'card' } },
    el('div', { class: 'g-mc-sthead' }, el('h2', { text: 'Stage melodies' }), stCount),
    stBar,
    el('p', { class: 'g-cap g-mc-stcap', text: 'The same picks as the Melodies page, which has every tune for every stage. Tick a stage to give it a melody, untick it for silence. Random gives every slice a new tune.' }),
    el('div', { class: 'g-mc-stfillrow' },
      el('label', { class: 'g-mc-filltheme' }, el('span', { class: 'g-sr', text: 'Default theme for silent stages' }), fillTheme), fillBtn),
    stFind.el,
    el('div', { class: 'g-mc-stscroll' }, stList, stNone),
    el('div', { class: 'g-mc-stfoot' },
      el('button', { type: 'button', class: 'g-btn is-filled g-mc-stroll', id: 'mc-st-roll', dataset: { g: 'cta' } }, stDie, 'Preview next slice'),
      btn({ id: 'mc-st-melodies' }, 'music', 'All tunes on Melodies', 'is-text')));

  root.append(el('div', { class: 'g-mc-main' }, head,
    el('div', { class: 'g-mc-body' }, el('div', { class: 'g-mc-left' }, rollCard, tuneCard), stageCard)), side);
  Kit.enhance(root);

  // ---------- Showing the tune ----------
  const step = () => tune.steps[selected];
  const noteCell = (v) => (v.pitch ? MM.noteName(v.pitch) : '');
  function setStatus(text, bad = false) {
    const s = $('mc-status');
    s.textContent = text || '';
    s.classList.toggle('is-bad', !!bad);
  }

  function renderSteps() {
    const m = stepFind.matcher();
    rows.textContent = '';
    let shown = 0;
    tune.steps.forEach((s, i) => {
      const text = `${i + 1} ${s.voices.map(noteCell).join(' ')}`;
      if (!m.test(text)) return;
      shown++;
      const tr = el('tr', { class: i === selected ? 'is-on' : '', dataset: { i: String(i) }, tabindex: i === selected ? '0' : '-1', 'aria-selected': String(i === selected) },
        el('th', { scope: 'row', text: String(i + 1) }),
        ...s.voices.flatMap((v, n) => [
          el('td', { class: `g-mc-note g-mc-v${n + 1}${v.pitch ? '' : ' is-rest'}`, text: v.pitch ? MM.noteName(v.pitch) : 'rest' }),
          el('td', { class: 'g-mc-num', text: String(v.ticks) }),
          el('td', { class: 'g-mc-num', text: `${v.volume}%` })]));
      tr.addEventListener('click', () => select(i));
      rows.append(tr);
    });
    none.hidden = !(tune.steps.length && !shown);
    if (!tune.steps.length) rows.append(el('tr', {}, el('td', { colspan: '10', class: 'g-mc-empty', text: 'No steps yet. Add a step, load a starting tune or type notes in Quick notation.' })));
    const ms = MM.totalMs(tune);
    lenText.textContent = `${tune.steps.length} ${tune.steps.length === 1 ? 'step' : 'steps'}, ${MM.lengthText(ms)} at ${tune.tickMs} ms per tick.`;
    sideLen.textContent = lenText.textContent;
    renderRoll();
  }

  // One column per step, as wide as its longest voice; each voice is a bar at its pitch.
  function renderRoll() {
    roll.textContent = '';
    const pitches = tune.steps.flatMap((s) => s.voices.map((v) => v.pitch).filter(Boolean));
    const lo = pitches.length ? Math.min(...pitches) : 60;
    const hi = pitches.length ? Math.max(...pitches) : 72;
    const span = Math.max(1, hi - lo);
    if (!tune.steps.length) { roll.append(el('p', { class: 'g-cap g-mc-rollnone', text: 'The melody shows here once it has steps.' })); return; }
    tune.steps.forEach((s, i) => {
      const most = Math.max(1, ...s.voices.map((v) => v.ticks));
      const col = el('button', { type: 'button', class: `g-mc-col${i === selected ? ' is-on' : ''}`, role: 'option', 'aria-selected': String(i === selected), tabindex: '-1', dataset: { i: String(i) }, 'aria-label': `Step ${i + 1}` },
        el('span', { class: 'g-mc-colno', text: String(i + 1) }));
      col.style.flexGrow = String(most);
      s.voices.forEach((v, n) => {
        if (!v.pitch || !v.ticks) return;
        const bar = el('span', { class: `g-mc-bar g-mc-v${n + 1}` });
        bar.style.setProperty('--y', `${8 + (1 - (v.pitch - lo) / span) * 64}%`);
        bar.style.setProperty('--w', `${Math.max(12, (v.ticks / most) * 100)}%`);
        bar.style.setProperty('--o', String(0.45 + (v.volume / 100) * 0.55));
        bar.style.setProperty('--d', String(i * 45 + n * 60));
        col.append(bar);
      });
      col.addEventListener('click', () => select(i, false));
      roll.append(col);
    });
  }

  function renderEditor() {
    const s = step();
    const has = !!s;
    for (const id of ['mc-dup', 'mc-remove']) $(id).disabled = !has;
    $('mc-up').disabled = !has || selected === 0;
    $('mc-down').disabled = !has || selected >= tune.steps.length - 1;
    $('mc-add').disabled = tune.steps.length >= MM.MAX_STEPS;
    [0, 1, 2].forEach((v) => $(`mc-voice-${v + 1}`).setAttribute('aria-pressed', String(v === voiceOn)));
    for (const n of [noteIn, ticksIn, volIn, $('mc-lower'), $('mc-higher'), $('mc-shorter'), $('mc-longer')]) n.disabled = !has;
    if (!has) { selTitle.textContent = 'No step selected'; noteIn.value = ''; ticksIn.value = ''; volOut.textContent = ''; $('mc-edit-note').textContent = ''; return; }
    const v = s.voices[voiceOn];
    selTitle.textContent = `Step ${selected + 1} of ${tune.steps.length}`;
    if (document.activeElement !== noteIn) noteIn.value = noteCell(v);
    if (document.activeElement !== ticksIn) ticksIn.value = String(v.ticks);
    volIn.value = String(v.volume);
    volOut.textContent = `${v.volume}%`;
    $('mc-edit-note').textContent = `This step lasts ${MM.lengthText(MM.stepMs(s, tune.tickMs))}. ${v.pitch ? `${MM.noteName(v.pitch)} sounds at ${Math.round(MM.frequency(v.pitch))} Hz.` : 'This voice is silent here.'}`;
  }

  function renderCode() {
    const p = MM.problem(tune, true);
    $('mc-copy').disabled = !!p;
    $('mc-play-printer').disabled = !!p || !printerSel.value;
    $('mc-save').disabled = !!MM.problem(tune);
    $('mc-preview').disabled = !tune.steps.length && !playing;
    if (p) { codeBox.textContent = MM.problemText(p); codeBox.classList.add('is-bad'); return; }
    codeBox.classList.remove('is-bad');
    const lines = MM.toGcode(tune).trimEnd().split('\n');
    codeBox.textContent = lines.length > 14 ? [...lines.slice(0, 11), `; ... ${lines.length - 13} more lines`, ...lines.slice(-2)].join('\n') : lines.join('\n');
  }

  function renderAll() {
    if (document.activeElement !== nameIn) nameIn.value = tune.name;
    if (document.activeElement !== tickIn) tickIn.value = String(tune.tickMs);
    renderSteps(); renderEditor(); renderCode();
    // A new tune draws its bars in, one step after another.
    roll.classList.remove('is-fresh'); void roll.offsetWidth; roll.classList.add('is-fresh');
    clearTimeout(roll.freshTimer); roll.freshTimer = setTimeout(() => roll.classList.remove('is-fresh'), 3000);
  }

  // Every change is kept as a draft, so leaving the page or the app loses nothing.
  function changed({ steps = true } = {}) {
    if (steps) renderSteps();
    renderEditor(); renderCode();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { api.draftSet(tune).catch(() => {}); }, 400);
  }

  function select(i, focus = true) {
    selected = Math.max(0, Math.min(tune.steps.length - 1, i));
    renderSteps(); renderEditor();
    const tr = rows.querySelector(`tr[data-i="${selected}"]`);
    if (tr) { tr.scrollIntoView({ block: 'nearest' }); if (focus) tr.focus(); }
  }

  // ---------- Steps ----------
  rows.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); select(selected + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select(selected - 1); }
    else if (e.key === 'Delete') { e.preventDefault(); removeStep(); }
  });
  $('mc-add').addEventListener('click', () => {
    if (tune.steps.length >= MM.MAX_STEPS) return;
    const at = tune.steps.length ? selected + 1 : 0;
    tune.steps.splice(at, 0, MM.silentStep(step() ? Math.max(...step().voices.map((v) => v.ticks)) || 10 : 10));
    selected = at; changed(); select(at);
    setStatus(`Added a silent step ${at + 1}. Give it a note on the right.`);
  });
  $('mc-dup').addEventListener('click', () => {
    if (!step() || tune.steps.length >= MM.MAX_STEPS) return;
    tune.steps.splice(selected + 1, 0, MM.copyStep(step()));
    changed(); select(selected + 1);
  });
  function move(d) {
    const j = selected + d;
    if (!step() || j < 0 || j >= tune.steps.length) return;
    [tune.steps[selected], tune.steps[j]] = [tune.steps[j], tune.steps[selected]];
    selected = j; changed(); select(j);
  }
  $('mc-up').addEventListener('click', () => move(-1));
  $('mc-down').addEventListener('click', () => move(1));
  function removeStep() {
    if (!step()) return;
    removed = { index: selected, step: tune.steps.splice(selected, 1)[0] };
    undoBtn.hidden = false;
    selected = Math.min(selected, tune.steps.length - 1);
    changed();
    setStatus(`Removed step ${removed.index + 1}.`);
  }
  $('mc-remove').addEventListener('click', removeStep);
  undoBtn.addEventListener('click', () => {
    if (!removed || tune.steps.length >= MM.MAX_STEPS) return;
    tune.steps.splice(removed.index, 0, removed.step);
    selected = removed.index; removed = null; undoBtn.hidden = true;
    changed(); select(selected);
    setStatus('The step is back.');
  });

  // ---------- The step editor ----------
  [0, 1, 2].forEach((v) => $(`mc-voice-${v + 1}`).addEventListener('click', () => { voiceOn = v; renderEditor(); }));
  function setVoice(patch) {
    const s = step(); if (!s) return;
    Object.assign(s.voices[voiceOn], patch);
    changed();
  }
  noteIn.addEventListener('input', () => {
    const p = MM.noteNumber(noteIn.value);
    noteIn.classList.toggle('is-bad', p < 0);
    if (p < 0) { setStatus(`"${noteIn.value.trim()}" is not a note. Write a letter, an optional # or b and an octave, such as C4 or F#3.`, true); return; }
    const v = step().voices[voiceOn];
    // A note brought in from silence gets full volume, as a rest has none.
    setVoice({ pitch: p, volume: p && !v.pitch && !v.volume ? 100 : v.volume });
    setStatus('');
  });
  noteIn.addEventListener('blur', () => { noteIn.classList.remove('is-bad'); renderEditor(); });
  function shift(d) {
    const v = step() && step().voices[voiceOn]; if (!v) return;
    const from = v.pitch || 60;
    const p = Math.max(1, Math.min(MM.MAX_PITCH, from + d));
    setVoice({ pitch: p, volume: v.pitch ? v.volume : (v.volume || 100) });
    noteIn.value = MM.noteName(p);
  }
  $('mc-lower').addEventListener('click', () => shift(-1));
  $('mc-higher').addEventListener('click', () => shift(1));
  ticksIn.addEventListener('input', () => {
    const t = Number(ticksIn.value);
    if (!Number.isInteger(t) || t < 0 || t > MM.MAX_TICKS) { setStatus(`A length is a whole number of ticks from 0 to ${MM.MAX_TICKS}.`, true); return; }
    setVoice({ ticks: t }); setStatus('');
  });
  ticksIn.addEventListener('blur', renderEditor);
  function lengthen(d) {
    const v = step() && step().voices[voiceOn]; if (!v) return;
    setVoice({ ticks: Math.max(0, Math.min(MM.MAX_TICKS, v.ticks + d)) });
    ticksIn.value = String(step().voices[voiceOn].ticks);
  }
  $('mc-shorter').addEventListener('click', () => lengthen(-1));
  $('mc-longer').addEventListener('click', () => lengthen(1));
  volIn.addEventListener('input', () => { setVoice({ volume: Number(volIn.value) }); });

  nameIn.addEventListener('input', () => { tune.name = nameIn.value.slice(0, MM.MAX_NAME); changed({ steps: false }); });
  tickIn.addEventListener('input', () => {
    const t = Number(tickIn.value);
    if (!Number.isInteger(t) || t < MM.MIN_TICK_MS || t > MM.MAX_TICK_MS) { setStatus(MM.problemText('tick-length'), true); return; }
    tune.tickMs = t; setStatus(''); changed();
  });
  tickIn.addEventListener('blur', () => { tickIn.value = String(tune.tickMs); });
  function tickBy(d) {
    tune.tickMs = Math.max(MM.MIN_TICK_MS, Math.min(MM.MAX_TICK_MS, tune.tickMs + d));
    tickIn.value = String(tune.tickMs); setStatus(''); changed();
  }
  $('mc-tick-down').addEventListener('click', () => tickBy(-1));
  $('mc-tick-up').addEventListener('click', () => tickBy(1));

  // ---------- Replacing the whole tune ----------
  // Replacing asks first when the current tune has steps, since there is no undo for it.
  async function replace(next, what) {
    if (tune.steps.length && !(await Kit.confirm({ title: 'Replace the steps?', body: `${what} replaces the ${tune.steps.length} ${tune.steps.length === 1 ? 'step' : 'steps'} of this tune. Save it first if you want to keep it.`, confirmLabel: 'Replace steps' }))) return false;
    stopPreview();
    tune = next; selected = 0; removed = null; undoBtn.hidden = true;
    renderAll(); changed();
    return true;
  }
  $('mc-load').addEventListener('click', async () => {
    const id = presetSel.value;
    const next = id ? MM.fromPreset(id) : MM.blank();
    if (!id) next.name = '';
    if (await replace(next, id ? `Loading ${next.name}` : 'Starting an empty melody')) setStatus(id ? `Loaded ${next.name}: ${next.steps.length} steps.` : 'Started an empty melody.');
  });
  $('mc-quick-go').addEventListener('click', async () => {
    const r = MM.parseNotation(quickIn.value);
    if (r.bad) { setStatus(`Word ${r.bad} of the quick notation could not be read. Use notes such as c4, f#3/8 or r/5.`, true); quickIn.focus(); return; }
    if (!r.steps.length) { setStatus('Type some notes first, for example c4 e4 g4 c5/20.', true); quickIn.focus(); return; }
    if (r.steps.length > MM.MAX_STEPS) { setStatus(MM.problemText('too-many-steps'), true); return; }
    if (await replace({ name: tune.name, tickMs: tune.tickMs, steps: r.steps }, 'Quick notation')) setStatus(`Replaced the tune with ${r.steps.length} notes.`);
  });
  quickIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('mc-quick-go').click(); } });

  // ---------- Preview on this computer ----------
  function stopPreview() {
    if (!playing) return;
    cancelAnimationFrame(playing.raf);
    try { playing.ctx.close(); } catch { /* already closed */ }
    playing = null;
    root.querySelectorAll('.is-playing').forEach((r) => r.classList.remove('is-playing'));
    $('mc-preview-label').textContent = 'Preview';
    $('mc-preview').replaceChild(Kit.icon('play', 18), $('mc-preview').firstChild);
    renderCode();
  }
  function preview() {
    if (playing) { stopPreview(); return; }
    const p = MM.problem(tune);
    if (p) { setStatus(MM.problemText(p), true); return; }
    let ctx;
    try { ctx = new AudioContext(); } catch { setStatus('The preview cannot play on this computer. Play on printer still works.', true); return; }
    const t0 = ctx.currentTime + 0.05;
    for (const n of MM.schedule(tune)) {
      const osc = ctx.createOscillator(); const g = ctx.createGain();
      osc.type = 'square'; osc.frequency.value = n.hz;
      const a = t0 + n.at / 1000, b = a + n.ms / 1000;
      g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.05 * n.gain, a + 0.004);
      g.gain.setValueAtTime(0.05 * n.gain, Math.max(a + 0.004, b - 0.006)); g.gain.linearRampToValueAtTime(0, b);
      osc.connect(g).connect(ctx.destination); osc.start(a); osc.stop(b + 0.01);
    }
    const total = MM.totalMs(tune);
    const starts = MM.stepStarts(tune);
    playing = { ctx, raf: 0 };
    $('mc-preview-label').textContent = 'Stop';
    $('mc-preview').replaceChild(Kit.icon('stop', 18), $('mc-preview').firstChild);
    setStatus(`Playing the preview: ${tune.steps.length} steps, about ${MM.lengthText(total)}. The printer's own sound differs.`);
    const tick = () => {
      if (!playing) return;
      if (root.hidden) { stopPreview(); return; }
      const ms = (ctx.currentTime - t0) * 1000;
      if (ms > total + 80) { stopPreview(); return; }
      let at = 0; while (at + 1 < starts.length && starts[at + 1] <= ms) at++;
      rows.querySelectorAll('tr.is-playing').forEach((r) => { if (r.dataset.i !== String(at)) r.classList.remove('is-playing'); });
      const tr = rows.querySelector(`tr[data-i="${at}"]`);
      if (tr && ms >= 0) tr.classList.add('is-playing');
      roll.querySelectorAll('.g-mc-col').forEach((c) => c.classList.toggle('is-playing', ms >= 0 && c.dataset.i === String(at)));
      playing.raf = requestAnimationFrame(tick);
    };
    playing.raf = requestAnimationFrame(tick);
    renderCode();
  }
  $('mc-preview').addEventListener('click', preview);

  // ---------- The printer ----------
  function fillPrinters() {
    const p = ui.printers ? ui.printers() : { list: [], connected: [] };
    const was = printerSel.value;
    printerSel.textContent = '';
    if (!p.list.length) printerSel.append(el('option', { value: '', text: 'No printers added' }));
    for (const r of p.list) printerSel.append(el('option', { value: r.id, text: `${r.name}${p.connected.includes(r.id) ? '' : ' (not connected)'}` }));
    if (p.list.some((r) => r.id === was)) printerSel.value = was;
    printerSel.disabled = !p.list.length;
    renderCode();
  }
  printerSel.addEventListener('change', renderCode);
  document.addEventListener('bsg:printers', fillPrinters);
  $('mc-play-printer').addEventListener('click', async () => {
    const id = printerSel.value;
    const p = ui.printers ? ui.printers() : { list: [], connected: [] };
    const rec = p.list.find((r) => r.id === id);
    if (!rec) { setStatus('Choose a printer in the Printer list first.', true); return; }
    if (!p.connected.includes(id)) { setStatus(`${rec.name} is not connected. Connect it on Device first.`, true); return; }
    const r = await printers.playMelody(id, tune);
    if (r.ok) { setStatus(`Melody sent to ${rec.name}.`); ui.toast(`Playing on ${rec.name}.`); }
    else setStatus(r.error || 'The printer did not take the melody.', true);
  });

  // ---------- Copy, save and open ----------
  $('mc-copy').addEventListener('click', async () => {
    const code = MM.toGcode(tune);
    if (!code) return;
    try { await navigator.clipboard.writeText(code); setStatus('The melody G-code is on the clipboard.'); ui.toast('Melody G-code copied.'); }
    catch { setStatus('The clipboard is not available right now.', true); }
  });
  $('mc-save').addEventListener('click', async () => {
    const r = await api.saveTune(tune);
    if (r.ok) setStatus(`Saved ${r.name}.`);
    else if (!r.canceled) setStatus(r.error || 'The tune could not be saved.', true);
  });
  $('mc-open').addEventListener('click', async () => {
    const r = await api.openTune();
    if (r.canceled) return;
    if (!r.ok) { setStatus(r.error, true); ui.toast(r.error, { error: true }); return; }
    if (await replace(r.melody, `Opening ${r.name}`)) setStatus(`Opened ${r.name}: ${r.melody.steps.length} steps.`);
  });

  // ---------- Start and end G-code ----------
  // The fork writes the block into the printer preset's start or end G-code; here it is kept for
  // the printer preset chosen in Prepare and put into every slice for that printer.
  let kept = {};
  const SIDE_WORD = { start: 'start G-code', end: 'end G-code' };
  const prepPrinter = () => (ui.preparePanel && ui.preparePanel.state ? ui.preparePanel.state().printer || '' : '');
  const shortPrinter = (name) => String(name).replace(/^Bambu Lab /, '');
  function renderKept() {
    const box = $('mc-kept');
    const printer = prepPrinter();
    const mine = (printer && kept[printer]) || {};
    const sides = ['start', 'end'].filter((s) => mine[s]);
    box.textContent = '';
    box.hidden = !sides.length;
    if (!sides.length) return;
    box.append(el('p', { class: 'g-cap', id: 'mc-kept-text', text: `${shortPrinter(printer)}: ${sides.map((s) => `"${mine[s].name || 'Untitled tune'}" in the ${SIDE_WORD[s]}`).join(', ')}. Every slice for this printer plays it.` }));
    box.append(el('div', { class: 'g-mc-keptbtns' }, ...sides.map((s) => btn({ id: `mc-takeout-${s}`, onclick: () => takeOut(s) }, 'x', `Take out of ${s}`, 'is-text'))));
  }
  async function loadKept() {
    try { kept = (await api.printerGet()) || {}; } catch { kept = {}; }
    renderKept();
    renderStages();
  }
  async function addTo(side, origin) {
    const printer = prepPrinter();
    if (!printer) { setStatus('Choose a printer preset in Prepare first; the melody goes into that printer\'s G-code.', true); return false; }
    const p = MM.problem(tune, true);
    if (p) { setStatus(MM.problemText(p), true); return false; }
    const r = await api.printerSet(printer, side, tune);
    if (!r || !r.ok) { setStatus((r && r.error) || 'The melody could not be added.', true); return false; }
    kept = r.printers || kept;
    renderKept();
    renderStages();
    const where = `the ${shortPrinter(printer)} ${SIDE_WORD[side]}`;
    setStatus(r.replaced
      ? `The melody replaced the earlier one in ${where}. Every slice for this printer plays it; slice again to hear it.`
      : `Added to ${where} between its melody markers. Every slice for this printer plays it; slice again to hear it.`);
    ui.toast(`Melody added to the ${SIDE_WORD[side]}.`);
    if (origin && Kit.celebrate) {
      const b = origin.getBoundingClientRect();
      Kit.celebrate(b.left + b.width / 2, b.top + b.height / 2);
    }
    return true;
  }
  async function takeOut(side) {
    const printer = prepPrinter();
    if (!printer) return;
    const r = await api.printerSet(printer, side, null);
    if (!r || !r.ok) { setStatus((r && r.error) || 'The melody could not be taken out.', true); return; }
    kept = r.printers || {};
    renderKept();
    renderStages();
    setStatus(`The melody is out of the ${shortPrinter(printer)} ${SIDE_WORD[side]}. Slices play the usual tune again.`);
  }
  // The Melodies page names these tunes beside the Print start and Print finished stages.
  ui.printerTunes = () => { const printer = prepPrinter(); return (printer && kept[printer]) || {}; };
  $('mc-add-start').addEventListener('click', (e) => addTo('start', e.currentTarget));
  $('mc-add-end').addEventListener('click', (e) => addTo('end', e.currentTarget));

  // ---------- Stage melodies ----------
  const STAGE_SIDE = { start: 'start', print_finish: 'end' };
  let stFlash = '';         // the stage row to flash once after a change
  const stFlashMany = new Set(); // the rows Fill silent just gave a tune, flashed together
  let stSlot = false;       // drop the tune lines in after Preview next slice
  function stageRows() {
    if (!ui.melodies || !MS) return [];
    return MS.checklist(ui.melodies.picks(), ui.melodies.random(), ui.melodies.ctx(), ui.printerTunes ? ui.printerTunes() : {});
  }
  function renderStages() {
    const all = stageRows();
    const on = all.filter((r) => r.on).length;
    stCount.textContent = `${on} of ${all.length} set`;
    stFill.style.width = all.length ? `${Math.round((on / all.length) * 100)}%` : '0%';
    stBar.setAttribute('aria-valuemax', String(all.length));
    stBar.setAttribute('aria-valuenow', String(on));
    const m = stFind.matcher();
    const shown = all.filter((r) => m.test(`${r.name} ${r.tune}`));
    stNone.hidden = shown.length > 0;
    stList.textContent = '';
    for (const r of shown) {
      const row = el('div', { class: 'g-mc-st' + (r.on ? ' is-on' : '') + (r.random ? ' is-rnd' : '') + (stFlash === r.id || stFlashMany.has(r.id) ? ' is-hit' : ''), role: 'listitem', dataset: { stage: r.id } },
        el('button', { type: 'button', class: 'g-mc-sttick', role: 'checkbox', 'aria-checked': String(r.on), 'aria-label': r.on ? `Make ${r.name} silent` : `Give ${r.name} a melody`, onclick: () => toggleStage(r) },
          el('span', { class: 'g-mc-badge' }, Kit.icon('check', 14))),
        el('div', { class: 'g-mc-sttxt' }, el('b', { text: r.name }),
          el('span', { class: 'g-cap g-mc-sttune' + (stSlot && r.random ? ' is-slot' : '') }, r.random ? Kit.icon('dice', 14) : null, el('span', { text: r.tune }))),
        el('div', { class: 'g-mc-stbtns' },
          el('button', { type: 'button', class: 'g-btn is-tonal g-mc-stset', 'aria-label': `Set a melody for ${r.name}`, onclick: (e) => setMelody(r, e.currentTarget) }, Kit.icon('music', 16), 'Set a melody'),
          el('button', { type: 'button', class: 'g-btn is-text g-mc-strnd', 'aria-pressed': String(r.random), disabled: !r.canRandom,
            'aria-label': `Random tune for ${r.name}, a new one at every slice`, title: r.canRandom ? 'A different tune from this stage\'s list at every slice' : 'This stage has only one tune',
            onclick: () => randomStage(r) }, el('span', { class: 'g-mc-spin' }, Kit.icon('shuffle', 16)), 'Random')));
      stList.append(row);
    }
    stFlash = '';
    stFlashMany.clear();
    stSlot = false;
    const silent = all.filter((r) => !r.on).length;
    const themeName = MS ? MS.seasonName(fillTheme.value) || 'Year-round' : '';
    fillText.textContent = silent ? `Fill ${silent} silent` : 'All set';
    fillBtn.disabled = !silent;
    fillBtn.title = silent ? `Give ${silent} silent stage${silent === 1 ? '' : 's'} a ${themeName} tune. Stages with a melody keep theirs.` : 'Every stage has a melody. Untick one to make it silent.';
    fillBtn.setAttribute('aria-label', silent ? `Fill ${silent} silent stage${silent === 1 ? '' : 's'} with ${themeName} tunes` : 'Every stage has a melody');
    const any = all.some((r) => r.random);
    $('mc-st-roll').disabled = !any;
    $('mc-st-roll').title = any ? 'Each Random stage picks again, never its last tune' : 'Turn on Random for a stage first';
  }
  async function toggleStage(r) {
    if (!ui.melodies) return;
    stFlash = r.id;
    if (r.on) {
      if (r.random) await ui.melodies.setRandom(r.id, false);
      await ui.melodies.setPick(r.id, 'silent');
      if (r.own && STAGE_SIDE[r.id]) await takeOut(STAGE_SIDE[r.id]);
      setStatus(`${r.name} is silent now. Set a melody brings one back.`);
    } else {
      const usual = MS.effective({}, r.id, ui.melodies.ctx());
      const def = (MS.catalog.stages.find((s) => s.id === r.id) || {}).defaultTune;
      await ui.melodies.setPick(r.id, usual !== 'silent' ? null : def || MS.tunesOf(r.id)[0] || null);
      const now = MS.effective(ui.melodies.picks(), r.id, ui.melodies.ctx());
      setStatus(`${r.name} plays ${MS.tuneName(now)} from the next slice.`);
    }
    renderStages();
  }
  // Set a melody: a quick list of the stage's own tunes. Print start and Print finished can also
  // take the tune on this page, added to the printer's start or end G-code.
  function setMelody(r, origin) {
    if (!ui.melodies) return;
    const box = origin.getBoundingClientRect();
    const items = [];
    if (STAGE_SIDE[r.id]) {
      const name = tune.name || 'Untitled tune';
      items.push({ label: `Your melody: ${name}`, run: async () => { stFlash = r.id; if (!(await addTo(STAGE_SIDE[r.id], origin))) return; await ui.melodies.setPick(r.id, 'silent'); setStatus(`${name} set for ${r.name}. It plays from the next slice.`); renderStages(); } });
      items.push({ sep: true });
    }
    for (const id of MS.tunesOf(r.id)) {
      items.push({ label: MS.tuneName(id) + (id === r.now && !r.random && !r.own ? ' (playing now)' : ''), run: async () => {
        stFlash = r.id;
        if (r.own && STAGE_SIDE[r.id]) await takeOut(STAGE_SIDE[r.id]);
        await ui.melodies.setPick(r.id, id);
        setStatus(`${MS.tuneName(id)} set for ${r.name}. It plays from the next slice.`);
        renderStages();
      } });
    }
    items.push({ sep: true }, { label: 'More tunes on the Melodies page', run: () => openMelodies() });
    Kit.menu(box.left, box.bottom + 6, items, { label: `Melodies for ${r.name}` });
  }
  async function randomStage(r) {
    if (!ui.melodies || !r.canRandom) return;
    stFlash = r.id;
    const on = !r.random;
    if (on && r.own && STAGE_SIDE[r.id]) await takeOut(STAGE_SIDE[r.id]);
    await ui.melodies.setRandom(r.id, on);
    setStatus(on ? `${r.name} picks a new tune from ${MS.tunesOf(r.id).length} at every slice.` : `Random off. ${r.name} keeps one tune again.`);
    renderStages();
  }
  async function previewNextSlice() {
    if (!ui.melodies) return;
    const r0 = ui.melodies.random();
    if (!r0.stages.length) { setStatus('No stage is on Random yet. Turn on Random for a stage first.', true); return; }
    stDie.classList.remove('is-rolling');
    void stDie.getBoundingClientRect();
    stDie.classList.add('is-rolling');
    const r = await ui.melodies.reroll();
    stSlot = true;
    renderStages();
    const first = r.stages[0];
    setStatus(`Next slice: ${MS.stageName(first)} plays ${MS.tuneName(r.next[first])}${r.stages.length > 1 ? `, and ${r.stages.length - 1} more stage${r.stages.length > 2 ? 's' : ''} pick again` : ''}. Every slice picks again.`);
  }
  async function fillSilentStages() {
    if (!ui.melodies || !MS) return;
    const season = fillTheme.value || 'classic';
    const map = MS.fillSilent(ui.melodies.picks(), ui.melodies.random(), ui.melodies.ctx(), ui.printerTunes ? ui.printerTunes() : {}, season);
    const ids = Object.keys(map);
    if (!ids.length) { setStatus('Every stage already has a melody. Untick one to make it silent.', true); return; }
    fillBtn.classList.remove('is-wave');
    void fillBtn.getBoundingClientRect();
    fillBtn.classList.add('is-wave');
    for (const id of ids) stFlashMany.add(id);
    await ui.melodies.setPicks(map);
    if (stFlashMany.size) renderStages();
    setStatus(`Filled ${ids.length} silent stage${ids.length === 1 ? '' : 's'} with ${MS.seasonName(season) || 'Year-round'} tunes from the next slice. Stages that had a melody kept it.`);
  }
  fillBtn.addEventListener('click', fillSilentStages);
  fillBtn.addEventListener('animationend', () => fillBtn.classList.remove('is-wave'));
  fillTheme.addEventListener('change', async () => { if (ui.setPref) await ui.setPref('melodyFillTheme', fillTheme.value); renderStages(); });
  function openMelodies() { stopPreview(); ui.showWorkspace('prepare'); if (ui.melodies) ui.melodies.open(); }
  $('mc-st-roll').addEventListener('click', previewNextSlice);
  $('mc-st-melodies').addEventListener('click', openMelodies);
  if (ui.melodies) ui.melodies.onChange(() => renderStages());

  $('mc-back').addEventListener('click', () => { stopPreview(); ui.showWorkspace('prepare'); if (ui.melodies) ui.melodies.open(); });

  // ---------- Start ----------
  const keepTheme = () => { const t = ui.prefs ? ui.prefs().melodyFillTheme : ''; if (t && [...fillTheme.options].some((o) => o.value === t)) fillTheme.value = t; };
  ui.onShow('melody', () => { keepTheme(); fillPrinters(); renderAll(); loadKept(); renderStages(); });
  ui.melodyCreator = { open: () => ui.showWorkspace('melody') };
  ui.addCommand({ label: 'Open the Melody creator', run: () => ui.showWorkspace('melody') });
  ui.addCommand({ label: 'Melody creator: add the melody to the start G-code', run: () => { ui.showWorkspace('melody'); addTo('start'); } });
  ui.addCommand({ label: 'Melody creator: add the melody to the end G-code', run: () => { ui.showWorkspace('melody'); addTo('end'); } });
  ui.addCommand({ label: 'Melody creator: take the melody out of the start G-code', run: () => { ui.showWorkspace('melody'); takeOut('start'); } });
  ui.addCommand({ label: 'Melody creator: take the melody out of the end G-code', run: () => { ui.showWorkspace('melody'); takeOut('end'); } });
  ui.addCommand({ label: 'Melody creator: preview the next slice\'s random tunes', run: () => { ui.showWorkspace('melody'); previewNextSlice(); } });
  ui.addCommand({ label: 'Melody creator: fill every silent stage from the default theme', run: () => { ui.showWorkspace('melody'); fillSilentStages(); } });
  ui.addCommand({ label: 'Melody creator: show the stage melodies', run: () => { ui.showWorkspace('melody'); stFind.focus(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPreview(); });
  ui.ready.then(async () => {
    try { const d = await api.draftGet(); if (d) tune = d; } catch { /* keep the scale */ }
    renderAll();
    fillPrinters();
    loadKept();
  });
  renderAll();
})();

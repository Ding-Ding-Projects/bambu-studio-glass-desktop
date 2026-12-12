// Melody creator: write a tune of up to three voices that the printer plays through M1006 lines,
// hear it on this computer, play it on an idle printer, copy its G-code, or save and open it as
// a file the source fork's creator reads too. Rules: ui/lib/melody-model.js.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const MM = window.BsgMelodyModel;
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
  const nameIn = el('input', { class: 'g-field', id: 'mc-name', type: 'text', maxlength: String(MM.MAX_NAME), placeholder: 'My tune', 'aria-label': 'Name', spellcheck: 'false' });
  const tickIn = el('input', { class: 'g-field', id: 'mc-tick', type: 'number', min: String(MM.MIN_TICK_MS), max: String(MM.MAX_TICK_MS), step: '1', 'aria-label': 'Tick length in milliseconds, preview only' });
  const stepFind = Kit.search({ label: 'steps', placeholder: 'Search notes, such as C4 or F#', onChange: renderSteps });
  const rows = el('tbody', { id: 'mc-rows' });
  const table = el('table', { class: 'g-mc-table', 'aria-label': 'Melody steps' },
    el('thead', {}, el('tr', {},
      el('th', { scope: 'col', text: 'Step' }),
      ...[1, 2, 3].flatMap((n) => [el('th', { scope: 'col', class: `g-mc-v${n}`, text: `Voice ${n}` }), el('th', { scope: 'col', text: 'Ticks' }), el('th', { scope: 'col', text: 'Vol' })]))),
    rows);
  const none = el('p', { class: 'g-cap g-mc-none', id: 'mc-none', text: 'No step matches this search.', hidden: true });
  const lenText = el('span', { class: 'g-chip', id: 'mc-length' });
  const undoBtn = btn({ id: 'mc-undo', hidden: true }, 'undo', 'Undo remove', 'is-text');

  const head = el('div', { class: 'g-card g-mc-head', dataset: { g: 'card' } },
    el('div', { class: 'g-card-head' },
      el('span', { class: 'g-door-ic' }, Kit.icon('music', 20)),
      el('div', { class: 'g-farm-title' }, el('h2', { text: 'Melody creator' }),
        el('p', { class: 'g-cap', text: 'Write a tune of up to three voices for the printer. Each step gives every voice a note, a length in ticks and a volume.' })),
      el('span', { class: 'g-spacer' }),
      btn({ id: 'mc-back' }, 'arrow', 'Back to Melodies', 'is-text g-mc-flip')));

  const tuneCard = el('section', { class: 'g-card g-mc-tune', 'aria-label': 'The tune', dataset: { g: 'card' } },
    el('div', { class: 'g-mc-fields' },
      el('label', { class: 'g-mc-field g-mc-from' }, el('span', { class: 'g-cap', text: 'Start from' }),
        el('div', { class: 'g-mc-inline' }, presetSel, btn({ id: 'mc-load' }, 'arrow', 'Load'))),
      el('label', { class: 'g-mc-field' }, el('span', { class: 'g-cap', text: 'Name' }), nameIn),
      el('label', { class: 'g-mc-field g-mc-tickf' }, el('span', { class: 'g-cap', text: 'Tick length, preview only (ms)' }), tickIn)),
    el('div', { class: 'g-mc-tools' },
      btn({ id: 'mc-add' }, 'plus', 'Add step'),
      btn({ id: 'mc-dup' }, 'copy', 'Duplicate', 'is-text'),
      btn({ id: 'mc-up' }, 'chev', 'Move up', 'is-text g-mc-flip'),
      btn({ id: 'mc-down' }, 'chev', 'Move down', 'is-text'),
      btn({ id: 'mc-remove' }, 'trash', 'Remove step', 'is-text is-danger'),
      el('span', { class: 'g-spacer' }),
      el('div', { class: 'g-mc-find' }, stepFind.el)),
    el('div', { class: 'g-mc-scroll' }, table, none),
    el('div', { class: 'g-mc-foot' }, lenText, undoBtn));

  // The selected step's editor.
  const voiceSeg = el('div', { class: 'g-seg g-mc-voices', role: 'group', 'aria-label': 'Voice' },
    ...[0, 1, 2].map((v) => el('button', { type: 'button', id: `mc-voice-${v + 1}`, 'aria-pressed': String(v === 0) }, el('span', { class: `g-mc-dot g-mc-v${v + 1}` }), `Voice ${v + 1}`)));
  const noteIn = el('input', { class: 'g-field', id: 'mc-note', type: 'text', 'aria-label': 'Note', placeholder: 'Silent', spellcheck: 'false', autocomplete: 'off' });
  const ticksIn = el('input', { class: 'g-field', id: 'mc-ticks', type: 'number', min: '0', max: String(MM.MAX_TICKS), 'aria-label': 'Length in ticks' });
  const volIn = el('input', { class: 'g-range', id: 'mc-vol', type: 'range', min: '0', max: '100', 'aria-label': 'Volume' });
  const volOut = el('span', { class: 'g-mc-volout', id: 'mc-vol-out' });
  const selTitle = el('h3', { id: 'mc-sel-title' });
  const editCard = el('section', { class: 'g-card g-mc-edit', 'aria-label': 'Selected step', dataset: { g: 'card' } },
    el('div', { class: 'g-sp-cardhead' }, Kit.icon('edit', 20), selTitle),
    voiceSeg,
    el('div', { class: 'g-mc-editgrid' },
      el('label', { class: 'g-mc-field' }, el('span', { class: 'g-cap', text: 'Note' }),
        el('div', { class: 'g-mc-inline' }, iconBtn({ id: 'mc-lower' }, 'minus', 'One note lower'), noteIn, iconBtn({ id: 'mc-higher' }, 'plus', 'One note higher'))),
      el('label', { class: 'g-mc-field' }, el('span', { class: 'g-cap', text: 'Length (ticks)' }), ticksIn),
      el('label', { class: 'g-mc-field g-mc-volf' }, el('span', { class: 'g-cap', text: 'Volume' }), el('div', { class: 'g-mc-inline' }, volIn, volOut))),
    el('p', { class: 'g-cap', id: 'mc-edit-note' }));

  const quickIn = el('input', { class: 'g-field', id: 'mc-quick', type: 'text', placeholder: 'c4 e4/5 g4/20 r c5', 'aria-label': 'Quick notation', spellcheck: 'false', autocomplete: 'off' });
  const quickCard = el('section', { class: 'g-card g-mc-quick', 'aria-label': 'Quick notation', dataset: { g: 'card' } },
    el('div', { class: 'g-sp-cardhead' }, Kit.icon('spark', 20), el('h3', { text: 'Quick notation' })),
    el('div', { class: 'g-mc-inline' }, quickIn, btn({ id: 'mc-quick-go' }, 'refresh', 'Replace steps')),
    el('p', { class: 'g-cap', text: 'Notes with an optional /ticks, and r for a rest. They go to voice 1 at full volume.' }));

  const codeBox = el('pre', { class: 'g-mc-code', id: 'mc-code', tabindex: '0', 'aria-label': 'The G-code' });
  const codeCard = el('section', { class: 'g-card g-mc-gcode', 'aria-label': 'G-code', dataset: { g: 'card' } },
    el('div', { class: 'g-sp-cardhead' }, Kit.icon('code', 20), el('h3', { text: 'G-code' }), el('span', { class: 'g-spacer' }), btn({ id: 'mc-copy' }, 'copy', 'Copy G-code', 'is-text')),
    codeBox);

  const previewLabel = el('span', { id: 'mc-preview-label', text: 'Preview' });
  const previewBtn = btn({ id: 'mc-preview', dataset: { g: 'cta' } }, 'play', previewLabel, 'is-filled');
  const printerSel = el('select', { id: 'mc-printer', 'aria-label': 'Printer to play on' });
  const playCard = el('section', { class: 'g-card g-mc-play', 'aria-label': 'Play', dataset: { g: 'card' } },
    el('div', { class: 'g-mc-playrow' },
      previewBtn,
      el('label', { class: 'g-mc-field g-mc-printerf' }, el('span', { class: 'g-cap', text: 'Printer' }), printerSel),
      btn({ id: 'mc-play-printer' }, 'printer', 'Play on printer')),
    el('div', { class: 'g-mc-files' }, btn({ id: 'mc-save' }, 'download', 'Save', 'is-text'), btn({ id: 'mc-open' }, 'folder', 'Open', 'is-text')),
    el('p', { class: 'g-cap g-mc-status', id: 'mc-status', role: 'status', 'aria-live': 'polite' }));

  root.append(head, el('div', { class: 'g-mc-split' },
    tuneCard,
    el('div', { class: 'g-mc-side' }, editCard, playCard, quickCard, codeCard)));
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
          el('td', { class: `g-mc-note g-mc-v${n + 1}${v.pitch ? '' : ' is-rest'}`, text: v.pitch ? MM.noteName(v.pitch) : 'Rest' }),
          el('td', { class: 'g-mc-num', text: String(v.ticks) }),
          el('td', { class: 'g-mc-num', text: String(v.volume) })]));
      tr.addEventListener('click', () => select(i));
      rows.append(tr);
    });
    none.hidden = !(tune.steps.length && !shown);
    if (!tune.steps.length) rows.append(el('tr', {}, el('td', { colspan: '10', class: 'g-mc-empty', text: 'No steps yet. Add a step, load a starting tune or type notes in Quick notation.' })));
    const ms = MM.totalMs(tune);
    lenText.textContent = `${tune.steps.length} ${tune.steps.length === 1 ? 'step' : 'steps'}, ${MM.lengthText(ms)}`;
  }

  function renderEditor() {
    const s = step();
    const has = !!s;
    for (const id of ['mc-dup', 'mc-remove']) $(id).disabled = !has;
    $('mc-up').disabled = !has || selected === 0;
    $('mc-down').disabled = !has || selected >= tune.steps.length - 1;
    $('mc-add').disabled = tune.steps.length >= MM.MAX_STEPS;
    [0, 1, 2].forEach((v) => $(`mc-voice-${v + 1}`).setAttribute('aria-pressed', String(v === voiceOn)));
    for (const n of [noteIn, ticksIn, volIn, $('mc-lower'), $('mc-higher')]) n.disabled = !has;
    if (!has) { selTitle.textContent = 'No step selected'; noteIn.value = ''; ticksIn.value = ''; volOut.textContent = ''; $('mc-edit-note').textContent = ''; return; }
    const v = s.voices[voiceOn];
    selTitle.textContent = `Step ${selected + 1}, voice ${voiceOn + 1}`;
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
  volIn.addEventListener('input', () => { setVoice({ volume: Number(volIn.value) }); });

  nameIn.addEventListener('input', () => { tune.name = nameIn.value.slice(0, MM.MAX_NAME); changed({ steps: false }); });
  tickIn.addEventListener('input', () => {
    const t = Number(tickIn.value);
    if (!Number.isInteger(t) || t < MM.MIN_TICK_MS || t > MM.MAX_TICK_MS) { setStatus(MM.problemText('tick-length'), true); return; }
    tune.tickMs = t; setStatus(''); changed();
  });
  tickIn.addEventListener('blur', () => { tickIn.value = String(tune.tickMs); });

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
    rows.querySelectorAll('tr.is-playing').forEach((r) => r.classList.remove('is-playing'));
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

  $('mc-back').addEventListener('click', () => { stopPreview(); ui.showWorkspace('prepare'); if (ui.melodies) ui.melodies.open(); });

  // ---------- Start ----------
  ui.onShow('melody', () => { fillPrinters(); renderAll(); });
  ui.melodyCreator = { open: () => ui.showWorkspace('melody') };
  ui.addCommand({ label: 'Open the Melody creator', run: () => ui.showWorkspace('melody') });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPreview(); });
  ui.ready.then(async () => {
    try { const d = await api.draftGet(); if (d) tune = d; } catch { /* keep the scale */ }
    renderAll();
    fillPrinters();
  });
  renderAll();
})();

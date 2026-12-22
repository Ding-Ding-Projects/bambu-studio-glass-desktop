// Print melodies: pick the tune the printer plays at each print stage. The picks are kept
// with the app's settings, so every new project starts with them; they can be saved to a
// file and read back. The full slicing engine writes them into the G-code when the plate
// is sliced, so a change needs a new slice. Rules: ui/lib/melodies.js. Tunes: the source fork.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const M = window.BsgMelody;
  const api = window.bsg.melodies;
  const el = Kit.el;
  const C = M.catalog;

  let kept = {};
  let random = M.cleanRandom(null); // the stages on Random, with the tune each plays next and last
  let slicedWith = null;   // the picks in the newest slice, to tell when a new slice is needed
  const changeFns = [];
  const changed = () => { renderCard(); for (const fn of changeFns) fn(); };
  // Random stages roll at every slice, so a new roll alone never asks for a new slice.
  const sliceKey = () => `${M.serialize(kept)}|${random.stages.join(',')}`;

  // ---------- Preview on this computer ----------
  let actx = null;
  let playing = null;      // { id, stop }
  function stopPreview() { if (playing) { const p = playing; playing = null; p.stop(); } }
  function preview(id, onChange) {
    const tune = C.tunes.find((t) => t.id === id);
    if (!tune) return;
    const again = playing && playing.id === id;
    stopPreview();
    if (again) { onChange(); return; }
    try { actx = actx || new AudioContext(); } catch { ui.toast('This computer cannot play sound here.', { error: true }); return; }
    const master = actx.createGain();
    master.gain.value = 0.06;
    master.connect(actx.destination);
    let at = actx.currentTime + 0.05;
    const oscs = [];
    for (const [pitch, cs] of M.played(tune.notes)) {
      const d = cs / 100;
      if (pitch) {
        const o = actx.createOscillator();
        const env = actx.createGain();
        o.type = 'square';
        o.frequency.value = M.hz(pitch);
        env.gain.setValueAtTime(0, at);
        env.gain.linearRampToValueAtTime(1, at + 0.006);
        env.gain.setValueAtTime(1, at + d * 0.85);
        env.gain.linearRampToValueAtTime(0, at + d * 0.97);
        o.connect(env).connect(master);
        o.start(at); o.stop(at + d);
        oscs.push(o);
      }
      at += d;
    }
    const timer = setTimeout(() => { if (playing && playing.id === id) { playing = null; onChange(); } }, (at - actx.currentTime) * 1000 + 80);
    playing = { id, stop: () => { clearTimeout(timer); for (const o of oscs) { try { o.stop(); } catch { /* already stopped */ } } master.disconnect(); onChange(); } };
    onChange();
  }

  // ---------- Prepare's Melodies card ----------
  const full = () => !!(ui.preparePanel && ui.preparePanel.mode() === 'full');
  function ctx() {
    const v = (ui.preparePanel && ui.preparePanel.state().values) || {};
    const on = (x) => x === true || x === 1 || x === '1' || x === 'true';
    return { lubricateMode: 'lubricate_mode' in v ? on(v.lubricate_mode) : undefined, lubricateMelody: typeof v.lubricate_melody === 'string' ? v.lubricate_melody : undefined };
  }
  function summary(picks) {
    const ids = C.stages.map((s) => s.id).filter((id) => picks[id] && !random.stages.includes(id));
    const rnd = random.stages.length ? ` ${random.stages.length === 1 ? `${M.stageName(random.stages[0])} plays` : `${random.stages.length} stages play`} a new tune at every slice.` : '';
    if (!ids.length) return (random.stages.length ? 'The other stages play their usual tunes.' : 'Every stage plays its usual tune.') + rnd;
    const parts = ids.slice(0, 2).map((id) => `${M.stageName(id)}: ${M.tuneName(picks[id])}`);
    return parts.join('; ') + (ids.length > 2 ? `; and ${ids.length - 2} more.` : '.') + rnd;
  }
  function renderCard() {
    const n = new Set([...Object.keys(kept), ...random.stages]).size;
    const stale = slicedWith !== null && slicedWith !== sliceKey() && !!ui.gcodePath();
    $('mel-chip').textContent = stale ? 'Slice again' : n ? `${n} ${n === 1 ? 'stage' : 'stages'} picked` : 'Usual tunes';
    $('mel-chip').className = 'g-chip' + (stale ? ' is-warn' : n ? ' is-ok' : '');
    $('mel-line').textContent = full()
      ? `${summary(kept)} Kept for your next project.`
      : 'The walls-only engine leaves melodies out. Picks are kept for when the full slicing engine is installed.';
  }

  // ---------- The Melodies page ----------
  // A page of its own that belongs to Prepare: Cancel, Escape and slicing go back there.
  // An open list closes first: the kit stops that Escape before it reaches this listener.
  // A window that is open on screen keeps its own Escape; a hidden one, such as the terms, does not count.
  const root = $('ws-melodies');
  let back = 'prepare';
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && root && !root.hidden && ![...document.querySelectorAll('.g-scrim, .g-alarm')].some((n) => n.checkVisibility())) { stopPreview(); ui.showWorkspace(back); }
  });
  function open({ stage = '' } = {}) {
    let draft = { ...kept };
    let undo = null;          // the picks before an import
    const f = { stage, season: '', children: false };
    let status = '';
    const cur = document.body.dataset.ws;
    back = cur && cur !== 'melodies' ? cur : back;
    {
      {
        const box = root;
        const close = () => { stopPreview(); ui.showWorkspace(back === 'melodies' ? 'prepare' : back); };

        // Find a tune
        const stageSel = el('select', { id: 'mel-stage', 'aria-label': 'Stage' }, el('option', { value: '', text: 'All stages' }),
          ...C.stages.map((s) => el('option', { value: s.id, text: M.stageName(s.id) })));
        const seasonSel = el('select', { id: 'mel-season', 'aria-label': 'Collection' }, el('option', { value: '', text: 'All collections' }),
          ...C.seasons.map((s) => el('option', { value: s.id, text: s.name })));
        stageSel.value = f.stage;
        const kids = el('input', { type: 'checkbox', id: 'mel-kids', role: 'switch' });
        const search = Kit.search({ label: 'melodies', placeholder: 'Search tunes, other titles and stages', onChange: () => renderList() });
        const count = el('span', { class: 'g-chip', id: 'mel-count' });
        const list = el('div', { class: 'g-mel-list', id: 'mel-list', role: 'list' });
        const none = el('p', { class: 'g-cap g-mel-none', id: 'mel-none', hidden: true, text: 'No melody matches. Clear the search, or pick All stages and All collections.' });
        const listNote = el('p', { class: 'g-cap g-mel-note', id: 'mel-list-note', 'aria-live': 'polite' });
        stageSel.addEventListener('change', () => { f.stage = stageSel.value; renderList(); renderStages(); renderFoot(); });
        seasonSel.addEventListener('change', () => { f.season = seasonSel.value; renderList(); });
        kids.addEventListener('change', () => { f.children = kids.checked; renderList(); });
        // Unused stages: those still on their usual tune, with no pick waiting or kept.
        const unused = el('input', { type: 'checkbox', id: 'mel-unused', role: 'switch' });
        unused.checked = !!f.unused;
        unused.addEventListener('change', () => { f.unused = unused.checked; renderList(); });
        // One click: every stage takes the first tune the current filters show for it, and is kept.
        const applyAllBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'mel-apply-all', dataset: { g: 'cta' },
          title: 'Each stage takes the first tune shown for it, and the picks are kept' }, Kit.icon('check', 18), 'Use for every stage');
        const headCard = el('header', { class: 'g-card g-mel-head', dataset: { g: 'card' } },
          el('div', { class: 'g-mel-title' }, el('h1', { text: 'Melodies' }),
            el('p', { class: 'g-cap', text: 'Choose the tune the printer plays at each print stage. Pick a stage, then a tune for it.' })),
          el('div', { class: 'g-mel-headfind' }, search.el));
        const filterCard = el('section', { class: 'g-card g-mel-filters', 'aria-label': 'Filters', dataset: { g: 'card' } },
          el('div', { class: 'g-mel-filter' }, stageSel),
          el('div', { class: 'g-mel-filter' }, seasonSel),
          count,
          applyAllBtn,
          el('label', { class: 'g-mel-kids' }, el('span', { text: "Children's songs only" }), el('span', { class: 'g-switch' }, kids, el('span'))),
          el('label', { class: 'g-mel-kids' }, el('span', { text: 'Unused stages only' }), el('span', { class: 'g-switch' }, unused, el('span'))));
        const stepNum = (n) => el('span', { class: 'g-mel-stepnum', 'aria-hidden': 'true', text: String(n) });
        const tuneHeadTitle = el('h2', { id: 'mel-tune-head' });
        const tuneHeadCap = el('span', { class: 'g-cap', id: 'mel-tune-cap' });
        const tuneHead = el('div', { class: 'g-mel-side-head g-mel-tunehead' }, stepNum(2), el('div', { class: 'g-mel-steptxt' }, tuneHeadTitle, tuneHeadCap));
        const finder = el('section', { class: 'g-card g-mel-find', 'aria-label': 'Find a tune', dataset: { g: 'card' } },
          tuneHead, list, none);

        // Stage tunes
        const pend = el('span', { class: 'g-chip', id: 'mel-pending' });
        const stageSearch = Kit.search({ label: 'stages', placeholder: 'Search stages and tunes', onChange: () => renderStages() });
        const stageList = el('div', { class: 'g-mel-stages', id: 'mel-stages', role: 'list' });
        const stageNone = el('p', { class: 'g-cap', hidden: true, text: 'No stage matches this search.' });

        // Kept picks, files and themes
        const importBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'mel-import' }, Kit.icon('download', 18), 'Import');
        const exportBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'mel-export' }, Kit.icon('upload', 18), 'Export');
        const undoBtn = el('button', { type: 'button', class: 'g-btn is-text', id: 'mel-undo', hidden: true }, Kit.icon('undo', 18), 'Undo import');
        const themeSel = el('select', { id: 'mel-theme', 'aria-label': 'Seasonal theme' }, ...C.seasons.filter((s) => s.id !== 'classic').map((s) => el('option', { value: s.id, text: s.name })));
        const themeLabel = el('span', { id: 'mel-theme-label' });
        const themeBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'mel-theme-apply' }, Kit.icon('palette', 18), themeLabel);
        const resetBtn = el('button', { type: 'button', class: 'g-btn is-text', id: 'mel-reset' }, Kit.icon('refresh', 18), 'Usual tunes everywhere');
        const keptBox = el('div', { class: 'g-mel-kept' },
          el('div', { class: 'g-mel-kept-head' }, el('span', { class: 'g-mel-kept-ic' }, Kit.icon('check', 18)), el('div', {}, el('b', { text: 'Kept for your next project' }), el('span', { class: 'g-cap', text: 'New projects start with these picks.' })),
            el('div', { class: 'g-mel-row-btns' }, importBtn, exportBtn)),
          undoBtn);
        const themeBox = el('div', { class: 'g-mel-theme' }, el('div', { class: 'g-mel-themesel' }, themeSel), themeBtn);
        const stagesHead = el('div', { class: 'g-mel-side-head' }, stepNum(1), el('div', { class: 'g-mel-steptxt' }, el('h2', { text: 'Pick a stage' }), el('span', { class: 'g-cap', text: 'Every stage the printer can play a tune at' })), el('span', { class: 'g-spacer' }), pend);
        // Every stage at once: the jobs that used to live only on the Melody creator page, here too.
        const fillBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'mel-fill-silent', title: 'Each stage that plays nothing takes a tune from the theme picked below' }, Kit.icon('music', 18), 'Fill silent stages');
        const rollBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'mel-roll', title: 'Each Random stage picks its next tune again' }, Kit.icon('shuffle', 18), 'Roll Random stages');
        const ownBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'mel-own', title: 'Write a tune of your own in the Melody creator. Back to Melodies brings you here.' }, Kit.icon('edit', 18), 'Make your own tune');
        const allBox = el('div', { class: 'g-mel-all' }, el('div', { class: 'g-mel-all-head' }, Kit.icon('spark', 18), el('div', { class: 'g-mel-steptxt' }, el('b', { text: 'Every stage at once' }), el('span', { class: 'g-cap', text: 'Fill the silent ones, roll Random, or write your own' }))),
          el('div', { class: 'g-mel-all-btns' }, fillBtn, rollBtn, ownBtn));

        // Footer
        const statusEl = el('p', { class: 'g-cap g-mel-status', id: 'mel-status', role: 'status', 'aria-live': 'polite' });
        const engineNote = el('p', { class: 'g-cap g-mel-engine', id: 'mel-engine' });
        const cancelBtn = el('button', { type: 'button', class: 'g-btn is-text', id: 'mel-cancel', onclick: () => close(null) }, Kit.icon('x', 18), 'Cancel');
        const saveBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'mel-save' }, Kit.icon('check', 18), 'Keep picks');
        const sliceLabel = el('span', { id: 'mel-slice-label' });
        const sliceBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'mel-slice', 'data-g': 'cta' }, Kit.icon('layers', 18), sliceLabel);
        // The Melody creator is its own page; picks still waiting would be lost on the way.
        const creatorBtn = el('button', { type: 'button', class: 'g-btn is-text', id: 'mel-creator', title: 'Write a tune of your own and play it on a printer' }, Kit.icon('edit', 18), 'Melody creator');
        creatorBtn.lastChild.textContent = 'Open the Melody creator';
        creatorBtn.className = 'g-btn is-tonal';
        creatorBtn.replaceChild(Kit.icon('arrow', 18), creatorBtn.firstChild);
        finder.append(el('div', { class: 'g-mel-listfoot' }, el('div', { class: 'g-mel-foot-txt' }, listNote, statusEl,
          el('span', { class: 'g-cap g-mel-static', text: 'Previews play on this computer. The printer will sound different.' })), creatorBtn));
        const stagesPane = el('aside', { class: 'g-card g-mel-side', 'aria-label': 'Stage tunes', dataset: { g: 'card' } },
          stagesHead, stageSearch.el, stageList, stageNone, keptBox,
          el('div', { class: 'g-mel-sidefoot' }, themeBox, resetBtn, engineNote,
            el('div', { class: 'g-mel-keeprow' }, cancelBtn, saveBtn), sliceBtn));

        const setStatus = (t) => { status = t; statusEl.textContent = t; };
        const changeCount = () => M.diff(kept, draft, ctx());

        const usual = (stageId) => M.effective({}, stageId, ctx());
        const defaultOf = (stageId) => C.stages.find((s) => s.id === stageId).defaultTune;
        // A pick that matches what the stage plays anyway is not stored.
        function use(stageId, id) {
          if (id === usual(stageId)) delete draft[stageId]; else draft[stageId] = id;
          setStatus(`${M.stageName(stageId)} will play ${M.tuneName(id)}.`);
          renderAll();
        }

        function shownTunes() {
          const m = search.matcher();
          const hits = M.filter({ stage: f.stage, season: f.season, children: f.children, test: (s) => m.test(s) });
          return f.unused ? hits.filter((t) => !draft[t.stage] && !kept[t.stage]) : hits;
        }
        function renderList() {
          const hits = shownTunes();
          count.textContent = `${hits.length} of ${C.tunes.length} shown`;
          none.hidden = hits.length > 0;
          list.textContent = '';
          hits.forEach((t, i) => {
            const on = M.effective(draft, t.stage, ctx()) === t.id;
            const isPlaying = playing && playing.id === t.id;
            const row = el('div', { class: 'g-mel-tune' + (on ? ' is-on' : '') + (isPlaying ? ' is-playing' : ''), role: 'listitem' },
              el('button', { type: 'button', class: 'g-ibtn g-mel-play', 'aria-label': `${isPlaying ? 'Stop' : 'Preview'} ${M.tuneName(t.id)}`, 'aria-pressed': String(!!isPlaying),
                onclick: () => preview(t.id, () => { renderList(); renderStages(); listNote.textContent = playing ? `Previewing ${M.tuneName(playing.id)} on this computer. The printer will sound different.` : ''; }) },
              Kit.icon(isPlaying ? 'stop' : 'play', 18)),
              el('div', { class: 'g-mel-tune-txt' },
                el('b', { text: M.tuneName(t.id) }), ' ',
                el('span', { class: 'g-cap', text: [M.stageName(t.stage), M.seasonName(t.season), M.lengthText(t.id)].join(', ') + (t.aliases.length ? `. Also known as ${t.aliases.join(', ')}` : '') })),
              t.children ? el('span', { class: 'g-chip g-mel-kid', text: "Children's song" }) : null,
              t.recommended ? el('span', { class: 'g-chip g-mel-pick', text: `${M.seasonName(t.season)} pick` }) : null,
              el('button', { type: 'button', class: 'g-btn ' + (on ? 'is-filled' : 'is-tonal') + ' g-mel-use', 'aria-pressed': String(on), disabled: on,
                onclick: () => use(t.stage, t.id) }, Kit.icon(on ? 'check' : 'arrow', 18), `${on ? 'In use for' : 'Use for'} ${M.stageName(t.stage)}`));
            if (i < 24) row.style.setProperty('--i', String(i));
            list.append(row);
          });
        }

        function renderStages() {
          const m = stageSearch.matcher();
          const rows = M.stages(kept, draft, ctx()).map((r) => ({ ...r, next: M.effective(draft, r.id, ctx()) }))
            .map((r) => ({ ...r, tune: M.tuneName(r.next), changed: r.next !== r.now }));
          const shown = rows.filter((r) => m.test(`${r.name} ${r.tune}`));
          stageNone.hidden = shown.length > 0;
          stageList.textContent = '';
          // A tune added to the printer's start or end G-code in the Melody creator plays in place of these two.
          const own = ui.printerTunes ? ui.printerTunes() : {};
          for (const r of shown) {
            const picked = !!draft[r.id];
            const mine = r.id === 'start' ? own.start : r.id === 'print_finish' ? own.end : null;
            const silent = r.next === 'silent';
            // A stage on Random (set in the Melody creator) plays its shown next tune, then rolls again.
            const rnd = random.stages.includes(r.id);
            const rndText = rnd ? `. Random: a new tune at every slice, next ${M.tuneName(random.next[r.id] || '')}` : '';
            const row = el('div', { class: 'g-mel-stage' + (f.stage === r.id ? ' is-focus' : '') + (r.changed ? ' is-changed' : '') + (rnd ? ' is-rnd' : ''), role: 'listitem' },
              el('button', { type: 'button', class: 'g-mel-stage-main', 'aria-label': `Show the tunes for ${r.name}`, onclick: () => { f.stage = r.id; stageSel.value = r.id; renderList(); renderStages(); renderFoot(); } },
                Kit.icon(rnd ? 'dice' : silent ? 'mute' : 'music', 18),
                el('span', { class: 'g-mel-stage-txt' }, el('b', { text: r.name }), ' ',
                  el('span', { class: 'g-cap', text: `${r.tune}${picked ? '' : ', the usual tune'}${r.changed ? ', waiting to be kept' : ''}${rndText}${mine ? `. "${mine.name || 'Untitled tune'}" from the Melody creator plays in its place on this printer` : ''}` }))),
              el('button', { type: 'button', class: 'g-ibtn', 'aria-label': `Preview the tune for ${r.name}`, disabled: silent, onclick: () => preview(r.next, () => { renderList(); renderStages(); }) }, Kit.icon(playing && playing.id === r.next ? 'stop' : 'play', 18)),
              el('button', { type: 'button', class: 'g-ibtn', 'aria-label': `Make ${r.name} silent`, 'aria-pressed': String(silent), onclick: () => use(r.id, !silent ? 'silent' : usual(r.id) !== 'silent' ? usual(r.id) : defaultOf(r.id)) }, Kit.icon('mute', 18)),
              el('button', { type: 'button', class: 'g-ibtn', 'aria-label': `Random tune for ${r.name}, a new one at every slice`, 'aria-pressed': String(rnd), disabled: !M.canRandom(r.id),
                onclick: async () => { random = await api.randomSet(M.setRandom(random, r.id, !rnd)); setStatus(rnd ? `Random off for ${r.name}.` : `${r.name} picks a new tune at every slice.`); changed(); renderAll(); } }, Kit.icon('shuffle', 18)),
              el('button', { type: 'button', class: 'g-ibtn', 'aria-label': `Use the usual tune for ${r.name}`, disabled: !picked, onclick: () => { delete draft[r.id]; setStatus(`${r.name} goes back to its usual tune.`); renderAll(); } }, Kit.icon('undo', 18)));
            stageList.append(row);
          }
          // The stage picker marks stages that already have a tune picked, with that tune beside them.
          for (const o of stageSel.options) {
            if (!o.value) continue;
            const pick = draft[o.value] || kept[o.value];
            if (pick) { o.dataset.mark = '1'; o.dataset.icon = 'music'; o.dataset.hint = M.tuneName(pick); }
            else { delete o.dataset.mark; delete o.dataset.icon; delete o.dataset.hint; }
          }
          const n = changeCount();
          pend.textContent = n ? `${n} waiting` : 'Nothing waiting';
          pend.className = 'g-chip' + (n ? ' is-warn' : '');
        }

        function renderFoot() {
          const n = changeCount();
          const canSlice = ui.canSlice ? ui.canSlice() : false;
          sliceLabel.textContent = n ? 'Keep and slice again' : 'Slice again';
          sliceBtn.disabled = !canSlice || !full();
          sliceBtn.title = !full() ? 'The walls-only engine leaves melodies out.' : canSlice ? '' : 'Open a model in Prepare to slice it.';
          saveBtn.disabled = n === 0 && M.serialize(draft) === M.serialize(kept);
          engineNote.textContent = full()
            ? (ui.gcodePath() ? 'The tunes go into the G-code when the plate is sliced, so the plate already sliced keeps its old tunes until it is sliced again.' : 'The tunes go into the G-code when the plate is sliced.')
            : 'The walls-only engine leaves melodies out. The picks are kept for when the full slicing engine is installed.';
          themeLabel.textContent = `Apply ${M.seasonName(themeSel.value)} theme`;
          fillBtn.lastChild.textContent = `Fill silent stages with ${M.seasonName(themeSel.value)}`;
          rollBtn.disabled = !random.stages.length;
          rollBtn.title = random.stages.length ? 'Each Random stage picks its next tune again' : 'Turn on Random (the shuffle button) for a stage first';
          tuneHeadTitle.textContent = f.stage ? `Pick a tune for ${M.stageName(f.stage)}` : 'Pick a tune';
          tuneHeadCap.textContent = f.stage ? 'Each Use for button puts that tune on the stage at once. Pick another stage on the left any time.' : 'Pick a stage on the left, or put a tune on every stage from this list.';
          undoBtn.hidden = !undo;
          statusEl.textContent = status;
        }
        // A pick takes effect at once: the next slice plays what is shown, with no separate
        // Keep step to forget (a picked tune used to wait, unused, until Keep picks was pressed).
        let keeping = null;
        const renderAll = () => {
          renderList(); renderStages(); renderFoot();
          if (!keeping && M.serialize(draft) !== M.serialize(kept)) {
            keeping = keep().catch(() => setStatus('The picks could not be kept. Try again.')).finally(() => { keeping = null; renderStages(); renderFoot(); });
          }
        };

        themeSel.addEventListener('change', renderFoot);
        themeBtn.addEventListener('click', () => {
          const t = M.theme(themeSel.value);
          Object.assign(draft, t);
          setStatus(`${M.seasonName(themeSel.value)} theme: ${Object.keys(t).length} stages changed. Change any of them before you keep them.`);
          renderAll();
        });
        fillBtn.addEventListener('click', () => {
          const own = ui.printerTunes ? ui.printerTunes() : {};
          const map = M.fillSilent(draft, random, ctx(), own, themeSel.value || 'classic');
          const ids = Object.keys(map);
          if (!ids.length) { setStatus('Every stage already plays a tune. Use the mute button on a stage to make it silent.'); return; }
          Object.assign(draft, map);
          fillBtn.classList.remove('is-wave'); void fillBtn.getBoundingClientRect(); fillBtn.classList.add('is-wave');
          setStatus(`Filled ${ids.length} silent ${ids.length === 1 ? 'stage' : 'stages'} with ${M.seasonName(themeSel.value)} tunes. Stages that had a tune kept it.`);
          renderAll();
        });
        rollBtn.addEventListener('click', async () => {
          if (!random.stages.length) return;
          random = await api.randomSet(M.rerollRandom(random));
          const first = random.stages[0];
          setStatus(`Next slice: ${M.stageName(first)} plays ${M.tuneName(random.next[first])}${random.stages.length > 1 ? `, and ${random.stages.length - 1} more Random ${random.stages.length > 2 ? 'stages' : 'stage'} picked again` : ''}.`);
          changed(); renderAll();
        });
        ownBtn.addEventListener('click', () => { creatorBtn.click(); });
        creatorBtn.addEventListener('click', () => {
          if (changeCount()) { setStatus('Keep or cancel the picks that are waiting first, then open the Melody creator.'); return; }
          close(null);
          if (ui.melodyCreator) ui.melodyCreator.open();
        });
        resetBtn.addEventListener('click', () => { draft = {}; setStatus('Every stage goes back to its usual tune.'); renderAll(); });
        exportBtn.addEventListener('click', async () => {
          const r = await api.exportFile(draft);
          if (r.ok) setStatus(`Saved the picks to ${r.name}.`);
          else if (!r.canceled) setStatus(r.error || 'The picks could not be saved.');
        });
        importBtn.addEventListener('click', async () => {
          const r = await api.importFile();
          if (r.canceled) return;
          if (!r.ok) { setStatus(r.error); ui.toast(r.error, { error: true }); return; }
          undo = { ...draft };
          draft = { ...r.picks };
          setStatus(`Read ${r.count} ${r.count === 1 ? 'pick' : 'picks'} from ${r.name}.` + (r.dropped ? ` ${r.dropped} unknown ${r.dropped === 1 ? 'pick was' : 'picks were'} left out.` : ''));
          renderAll();
        });
        undoBtn.addEventListener('click', () => { if (!undo) return; draft = undo; undo = null; setStatus('The import was undone.'); renderAll(); });

        async function keep() {
          // A stage given a tune here stops playing a random one.
          const moved = random.stages.filter((id) => (draft[id] || '') !== (kept[id] || ''));
          kept = await api.set(draft);
          if (moved.length) random = await api.randomSet(moved.reduce((r, id) => M.setRandom(r, id, false), random));
          for (const fn of changeFns) fn();
          draft = { ...kept };
          renderCard();
        }
        applyAllBtn.addEventListener('click', async () => {
          const hits = shownTunes();
          const first = {};
          for (const t of hits) if (!(t.stage in first)) first[t.stage] = t.id;
          const stages = Object.keys(first);
          if (!stages.length) { setStatus('No tune is shown. Change the filters, then try again.'); return; }
          for (const s of stages) { if (first[s] === usual(s)) delete draft[s]; else draft[s] = first[s]; }
          await keep(); undo = null;
          setStatus(`${stages.length === 1 ? 'One stage' : `${stages.length} stages`} now use the tunes shown, and the picks are kept.`);
          ui.toast(`Melodies applied to ${stages.length === 1 ? 'one stage' : `${stages.length} stages`} and kept.`);
          renderAll();
        });
        saveBtn.addEventListener('click', async () => { await keep(); undo = null; setStatus('Kept. New projects start with these picks.'); ui.toast('Melody picks kept for your next project.'); renderAll(); });
        sliceBtn.addEventListener('click', async () => {
          const n = changeCount();
          await keep();
          close();
          ui.toast(n ? `Slicing again with ${n} ${n === 1 ? 'stage tune' : 'stage tunes'} changed.` : 'Slicing again.');
          ui.showWorkspace('prepare');
          ui.slicePlate();
        });

        stopPreview();
        headCard.append(allBox);
        root.replaceChildren(el('div', { class: 'g-mel-page' }, el('div', { class: 'g-mel-main' }, headCard, filterCard, finder), stagesPane));
        renderAll();
        Kit.enhance(root);
        ui.showWorkspace('melodies');
        root.querySelector('.g-mel-page').classList.add('is-in');
        setTimeout(() => { const pg = root.querySelector('.g-mel-page'); if (pg) pg.classList.remove('is-in'); }, 1400);
      }
    }
  }

  // ---------- Start ----------
  ui.melodies = {
    open,
    picks: () => ({ ...kept }),
    // The picks a slice sends: random stages send the tune shown as their next one.
    serialized: () => { slicedWith = sliceKey(); queueMicrotask(renderCard); return M.serialize(M.slicePicks(kept, random)); },
    random: () => M.cleanRandom(random),
    ctx: () => ctx(),
    // One stage's pick: a tune id, 'silent', or null for its usual tune. A pick ends Random there.
    async setPick(stage, id) {
      const next = { ...kept };
      if (id) next[stage] = id; else delete next[stage];
      kept = await api.set(next);
      if (random.stages.includes(stage)) random = await api.randomSet(M.setRandom(random, stage, false));
      changed();
    },
    // Several picks at once, saved together: { stage: tune id }.
    async setPicks(map) {
      const next = { ...kept, ...map };
      kept = await api.set(next);
      changed();
    },
    async setRandom(stage, on) { random = await api.randomSet(M.setRandom(random, stage, on)); changed(); return random; },
    // Preview next slice: each random stage picks again, unlike the tune shown and the last one.
    async reroll() { random = await api.randomSet(M.rerollRandom(random)); changed(); return random; },
    // After a slice: what it played becomes the last tune, and each random stage rolls again.
    async afterSlice() { if (!random.stages.length) return; random = await api.randomSet(M.afterSlice(random)); changed(); },
    onChange(fn) { changeFns.push(fn); },
    reload() { changed(); },
  };
  $('btn-melodies').addEventListener('click', () => open());
  ui.addCommand({ label: 'Choose print melodies', run: () => open() });
  ui.ready.then(async () => {
    try { kept = await api.get(); } catch { kept = {}; }
    try { random = M.readyRandom(await api.randomGet()); } catch { random = M.cleanRandom(null); }
    changed();
  });
  document.addEventListener('bsg:engine', renderCard);
  document.addEventListener('bsg:presets', renderCard);
  setTimeout(renderCard, 1500);
})();

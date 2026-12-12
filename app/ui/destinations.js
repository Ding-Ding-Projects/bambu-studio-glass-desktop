// Prepare: where a slice runs. The "Where to slice" chip beside the Slice button, the
// picker, the Slice places window (add, change, test, sign in to GitHub, set up, remove),
// and what the slice card shows when a place fails, with the drumroll for a GitHub account
// that has Actions turned off. The routes themselves live in app/destinations (main process).
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const api = window.bsg.destinations;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const D = window.BsgDest;
  const el = Kit.el;
  let view = { selected: 'local', list: [{ id: 'local', kind: 'local', label: 'This computer', settings: {}, secrets: [] }], kinds: [], waitMinutes: 20, fallBack: 'ask' };

  // The main process sends the sign-in code and the set-up steps; one listener each, pointed at the open window.
  let onCode = null;
  let onStep = null;
  if (api) {
    api.onSignInCode((c) => onCode && onCode(c));
    api.onSetUpStep((st) => onStep && onStep(st));
  }
  const motionOn = () => document.body.classList.contains('bsg-anim') && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const current = () => view.list.find((d) => d.id === view.selected) || view.list[0];
  const findDest = (id) => view.list.find((d) => d.id === id) || null;

  async function refresh() {
    if (!api) return view;
    try {
      const r = await api.list();
      if (r && r.ok) view = r;
    } catch { /* keep what was shown */ }
    renderChip();
    return view;
  }

  function renderChip() {
    const d = current();
    const chip = $('btn-slice-where');
    if (!chip) return;
    chip.hidden = !api;
    $('slice-where-icon').replaceChildren(Kit.icon(D.kindOf(d.kind).icon, 18));
    $('slice-where-label').textContent = d.label;
    chip.title = `Where to slice: ${d.label}`;
    chip.setAttribute('aria-label', `Where to slice: ${d.label}`);
    chip.classList.toggle('is-remote', d.kind !== 'local');
    const label = $('btn-slice-label');
    if (label && !document.body.classList.contains('g-busy')) label.textContent = D.sliceLabel(d);
    ui.sliceQueue?.updateButton();
  }

  // ---------- The picker ----------
  async function openPicker() {
    await refresh();
    const pick = await Kit.dialog({
      title: 'Where to slice',
      wide: true,
      dismissValue: null,
      body: (done) => {
        const rows = el('div', { class: 'g-dest-rows', role: 'listbox', 'aria-label': 'Places to slice' });
        const empty = el('p', { class: 'g-cap', text: 'No place matches this search.', hidden: true });
        const s = Kit.search({ label: 'Search places', placeholder: 'Search places', onChange: draw });
        function draw() {
          const m = s.matcher();
          rows.textContent = '';
          let n = 0;
          for (const d of view.list) {
            const line = D.describe(d);
            if (!m.error && !m.test(`${d.label} ${line}`)) continue;
            n += 1;
            const ready = D.filledIn(d);
            const on = d.id === view.selected;
            rows.append(el('button', {
              type: 'button', class: `g-dest-row${on ? ' is-on' : ''}`, role: 'option', 'aria-selected': String(on),
              onclick: () => done(d.id),
            },
            el('span', { class: 'g-dest-ic' }, Kit.icon(D.kindOf(d.kind).icon, 20)),
            el('span', { class: 'g-dest-txt' }, el('strong', { text: d.label }), el('span', { text: line })),
            el('span', { class: `g-chip ${ready ? 'is-ok' : 'is-warn'}`, text: ready ? (on ? 'Chosen' : 'Ready') : 'Not set up' })));
          }
          empty.hidden = n > 0;
        }
        draw();
        return [
          el('p', { class: 'g-cap', text: 'The result is the same sliced file either way: the model is sent, sliced there with the same engine, and the sliced file comes back.' }),
          s.el, rows, empty,
        ];
      },
      actions: [
        { label: 'Slice places', value: '__places', icon: 'gear' },
        { label: 'Close', value: null },
      ],
    });
    if (pick === '__places') { openPlaces(); return; }
    if (!pick) return;
    const d = findDest(pick);
    if (d && d.kind !== 'local' && !D.filledIn(d)) { openPlaces(d.id); return; }
    const r = await api.select(pick);
    if (!r.ok) { ui.toast(r.error, { error: true }); return; }
    view.selected = pick;
    renderChip();
    ui.toast(pick === 'local' ? 'Slices run on this computer.' : `Slices go to ${d ? d.label : 'that place'}.`);
  }

  // ---------- Slice places ----------
  function field(f, value, saved) {
    const id = `dest-f-${f.key}`;
    const input = el('input', {
      class: 'g-field', id, type: f.secret ? 'password' : f.number ? 'number' : 'text', autocomplete: 'off', spellcheck: 'false',
      placeholder: f.secret && saved ? 'Saved. Type a new one to change it' : f.placeholder || '', value: f.secret ? '' : value ?? '',
    });
    input.dataset.key = f.key;
    return el('div', { class: 'g-dest-field' },
      el('label', { for: id, text: `${f.label}${f.optional ? ' (optional)' : ''}` }), input,
      f.hint ? el('span', { class: 'g-cap', text: f.hint }) : null);
  }

  async function openPlaces(focusId) {
    await refresh();
    let chosen = focusId || (view.selected !== 'local' ? view.selected : (view.list[1] && view.list[1].id) || 'new');
    let newKind = 'github-actions';
    await Kit.dialog({
      title: 'Slice places',
      wide: true,
      dismissValue: null,
      body: (done, box) => {
        box.classList.add('g-dest-dialog');
        const side = el('div', { class: 'g-dest-side' });
        const pane = el('div', { class: 'g-dest-pane', 'aria-live': 'polite' });
        const opts = el('div', { class: 'g-dest-opts' });

        function drawSide() {
          side.textContent = '';
          const s = Kit.search({ label: 'Search slice places', placeholder: 'Search places', onChange: list });
          const holder = el('div', { class: 'g-dest-sidelist' });
          function list() {
            const m = s.matcher();
            holder.textContent = '';
            for (const d of view.list.filter((x) => x.kind !== 'local')) {
              if (!m.error && !m.test(`${d.label} ${D.describe(d)}`)) continue;
              holder.append(el('button', { type: 'button', class: `g-dest-tab${chosen === d.id ? ' is-on' : ''}`, 'aria-pressed': String(chosen === d.id), onclick: () => { chosen = d.id; drawSide(); drawPane(); } },
                Kit.icon(D.kindOf(d.kind).icon, 18), el('span', { text: d.label }),
                el('span', { class: `g-dot ${D.filledIn(d) ? 'is-ok' : 'is-warn'}`, 'aria-label': D.filledIn(d) ? 'Ready' : 'Not set up' })));
            }
            if (!holder.childElementCount) holder.append(el('p', { class: 'g-cap', text: view.list.length > 1 ? 'No place matches this search.' : 'No places yet. This computer is always there.' }));
          }
          list();
          side.append(s.el, holder,
            el('button', { type: 'button', class: `g-btn is-tonal g-dest-add${chosen === 'new' ? ' is-on' : ''}`, onclick: () => { chosen = 'new'; drawSide(); drawPane(); } }, Kit.icon('plus', 18), 'Add a place'));
        }

        function kindSelect(value, onPick) {
          const sel = el('select', { 'aria-label': 'Kind of place' });
          for (const k of D.ORDER.filter((x) => x !== 'local')) sel.append(el('option', { value: k, text: D.KINDS[k].label }));
          sel.value = value;
          sel.addEventListener('change', () => onPick(sel.value));
          return sel;
        }

        function drawPane() {
          pane.textContent = '';
          const d = chosen === 'new' ? null : findDest(chosen);
          const kind = d ? d.kind : newKind;
          const k = D.kindOf(kind);
          const head = el('div', { class: 'g-dest-head' },
            el('span', { class: 'g-dest-ic' }, Kit.icon(k.icon, 22)),
            el('div', {}, el('strong', { text: d ? d.label : 'Add a place' }), el('span', { class: 'g-cap', text: d ? D.describe(d) : 'Pick what kind of place it is.' })));
          pane.append(head);
          if (!d) {
            const sel = kindSelect(newKind, (v) => { newKind = v; drawPane(); });
            pane.append(el('div', { class: 'g-dest-field' }, el('label', { text: 'Kind of place' }), sel));
            Kit.enhance(pane);
          }
          pane.append(el('p', { class: 'g-dest-needs' }, Kit.icon('info', 18), el('span', { text: D.NEEDS[kind] || '' })));
          const name = field({ key: 'label', label: 'Name in the list', placeholder: k.label, optional: true }, d ? d.label : '');
          const form = el('div', { class: 'g-dest-form' }, name, ...k.fields.map((f) => field(f, d ? d.settings[f.key] : '', d && (d.secrets || []).includes(f.key))));
          pane.append(form);
          const status = el('div', { class: 'g-dest-status', role: 'status' });
          const save = el('button', { type: 'button', class: 'g-btn is-filled', 'data-g': 'cta' }, Kit.icon('disk', 18), d ? 'Save changes' : 'Add this place');
          save.addEventListener('click', async () => {
            const values = {};
            for (const inp of form.querySelectorAll('input')) values[inp.dataset.key] = inp.value;
            const label = String(values.label || '').trim();
            const r = await api.save({ id: d ? d.id : undefined, kind, label: label || undefined, settings: D.settingsFrom(kind, values) });
            if (!r.ok) { status.textContent = r.error; status.className = 'g-dest-status is-bad'; return; }
            await refresh();
            chosen = r.destination.id;
            drawSide(); drawPane();
            ui.toast(d ? `${r.destination.label} is saved.` : `${r.destination.label} was added to the slice places.`);
          });
          const row = el('div', { class: 'g-dest-actions' }, save);
          if (d) {
            if (kind === 'github-actions') {
              row.append(
                el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => githubSignIn(status) }, Kit.icon('user', 18), 'Sign in to GitHub'),
                el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => githubSetUp(d, status) }, Kit.icon('wrench', 18), 'Set up the repository'));
            }
            row.append(el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => test(d, status) }, Kit.icon('play', 18), 'Test this place'));
            row.append(el('button', { type: 'button', class: 'g-btn is-text is-danger', onclick: async () => {
              const ok = await Kit.confirmTwoKey({ title: `Remove ${d.label}?`, body: 'It leaves the slice places. Slices that were going there run on this computer. Nothing is deleted on the place itself.', confirmLabel: 'Remove' });
              if (!ok) return;
              const r = await api.remove(d.id);
              if (!r.ok) { status.textContent = r.error; status.className = 'g-dest-status is-bad'; return; }
              await refresh();
              chosen = (view.list[1] && view.list[1].id) || 'new';
              drawSide(); drawPane();
              ui.toast(`${d.label} was removed from the slice places.`);
            } }, Kit.icon('trash', 18), 'Remove'));
          }
          pane.append(row, status);
        }

        function drawOpts() {
          opts.textContent = '';
          const wait = el('input', { class: 'g-field', id: 'dest-wait', type: 'number', min: 1, max: 240, step: 1, value: view.waitMinutes });
          const fb = el('select', { id: 'dest-fallback', 'aria-label': 'When a place cannot slice' });
          for (const o of D.FALL_BACK) fb.append(el('option', { value: o.value, text: o.label }));
          fb.value = view.fallBack;
          const note = el('span', { class: 'g-cap', role: 'status' });
          const set = async (patch) => {
            const r = await api.options(patch);
            note.textContent = r.ok ? 'Saved.' : r.error;
            if (r.ok) { view.waitMinutes = r.waitMinutes; view.fallBack = r.fallBack; }
          };
          wait.addEventListener('change', () => set({ waitMinutes: Number(wait.value) }));
          fb.addEventListener('change', () => set({ fallBack: fb.value }));
          opts.append(
            el('div', { class: 'g-dest-field' }, el('label', { for: 'dest-wait', text: 'Longest wait for a slice (minutes)' }), wait),
            el('div', { class: 'g-dest-field' }, el('label', { text: 'When a place cannot slice' }), fb), note);
          Kit.enhance(opts);
        }

        drawSide(); drawPane(); drawOpts();
        return [
          el('p', { class: 'g-cap', text: 'Places a slice can be sent to, sliced with the same engine and fetched back from. No password, token or key is ever shown here.' }),
          el('div', { class: 'g-dest-split' }, side, pane), opts,
        ];
      },
      actions: [{ label: 'Done', value: null, kind: 'filled', icon: 'check' }],
    });
    await refresh();
  }

  async function test(d, status) {
    status.className = 'g-dest-status is-busy';
    status.textContent = `Testing ${d.label}...`;
    const r = await api.check(d.id);
    status.className = `g-dest-status ${r.ok ? 'is-good' : 'is-bad'}`;
    status.textContent = r.ok ? `${d.label} answered and is ready to slice.` : `${d.label}: ${r.error || 'it did not answer.'}`;
    if (r.ok) Kit.celebrate();
  }

  // The guided sign-in: GitHub CLI shows a one-time code, GitHub's own page opens, the person finishes there.
  async function githubSignIn(status) {
    const st = await api.signInState('github-actions');
    if (st.ok && st.signedIn && st.canWriteWorkflows) {
      status.className = 'g-dest-status is-good';
      status.textContent = `Signed in to GitHub as ${st.login}, with permission to run workflows.`;
      return;
    }
    if (st.ok && !st.installed) {
      status.className = 'g-dest-status is-bad';
      status.textContent = 'The GitHub CLI (gh) is not installed on this computer. Install it from cli.github.com, then sign in here.';
      return;
    }
    let codeBox = null;
    let finish = null;
    const dlg = Kit.dialog({
      title: 'Sign in to GitHub',
      dismissValue: 'cancel',
      body: (done) => {
        finish = done;
        codeBox = el('div', { class: 'g-dest-code', 'aria-live': 'polite' }, el('span', { class: 'g-cap', text: 'Waiting for GitHub CLI to give a one-time code...' }));
        return [
          el('ol', { class: 'g-dest-signsteps' },
            el('li', { text: 'GitHub CLI starts on this computer.' }),
            el('li', { text: 'Copy the one-time code below.' }),
            el('li', { text: 'GitHub\'s own device page opens in your browser. Paste the code there and allow the workflow permission.' }),
            el('li', { text: 'Come back here. This window closes by itself when GitHub says yes.' })),
          codeBox,
          el('p', { class: 'g-cap', text: 'You sign in on GitHub. This app never sees a password or a token.' }),
        ];
      },
      actions: [{ label: 'Stop the sign-in', value: 'cancel', icon: 'stop' }],
    });
    onCode = (c) => {
      if (!codeBox || !c || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c.code)) return;
      codeBox.replaceChildren(
        el('strong', { class: 'g-dest-codetext', text: c.code }),
        el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => { navigator.clipboard.writeText(c.code); ui.toast('The one-time code was copied.'); } }, Kit.icon('copy', 18), 'Copy the code'));
    };
    const run = api.signIn('github-actions');
    const outcome = await Promise.race([dlg.then((v) => ({ closed: v })), run.then((r) => ({ result: r }))]);
    if (outcome.closed !== undefined) {
      if (ui.sliceQueue) ui.sliceQueue.cancelActive();
      else await api.cancel();
      status.className = 'g-dest-status is-bad';
      status.textContent = 'The sign-in was stopped.';
      return;
    }
    if (finish) finish('done');
    const r = outcome.result;
    status.className = `g-dest-status ${r.ok ? 'is-good' : 'is-bad'}`;
    status.textContent = r.ok ? `Signed in to GitHub as ${r.login}.` : r.error;
    if (r.ok) Kit.celebrate();
  }

  async function githubSetUp(d, status) {
    const ok = await Kit.confirm({
      title: 'Set up the slicing repository?',
      body: [
        `This makes a public repository on your GitHub account (${(d.settings && d.settings.repo) || 'bsg-slicing'}) with the slicing workflow, and a key that stays on this computer and in the repository's secrets.`,
        'Anyone can see that slices ran there, when and how big the sealed files were. The model and the G-code are encrypted on this computer before they leave; GitHub\'s runner sees them while it slices.',
      ],
      confirmLabel: 'Set up',
    });
    if (!ok) return;
    status.className = 'g-dest-status is-busy';
    status.textContent = 'Setting up...';
    onStep = (st) => {
      if (st && st.text) status.textContent = `Step ${st.step} of ${st.of}: ${st.text}`;
    };
    const r = await api.setUp(d.id);
    await refresh();
    if (r.ok) {
      status.className = 'g-dest-status is-good';
      status.textContent = r.nothingToDo ? 'Nothing needed setting up.' : 'The slicing repository is ready.';
      Kit.celebrate();
      return;
    }
    status.className = 'g-dest-status is-bad';
    status.textContent = r.error || 'The set up did not finish.';
    if (r.code === 'actions-disabled' && r.disabled) await drumrollDialog(r.disabled);
  }

  // ---------- The drumroll: GitHub turned Actions off for an account ----------
  function drumrollNode(disabled) {
    const w = D.disabledWords(disabled);
    const stage = el('div', { class: 'g-drum-stage', 'aria-hidden': 'true' },
      el('span', { class: 'g-drum' }, el('span', { class: 'g-drum-skin' })),
      el('span', { class: 'g-stick is-l' }), el('span', { class: 'g-stick is-r' }),
      el('span', { class: 'g-drum-q', text: '?' }), el('span', { class: 'g-drum-q is-2', text: '?' }), el('span', { class: 'g-drum-q is-3', text: '?' }));
    const name = el('strong', { class: 'g-drum-name', text: w.name });
    const rest = el('div', { class: 'g-drum-rest' }, el('p', { text: w.line }));
    const root = el('div', { class: 'g-drum-box' }, stage, el('div', { class: 'g-drum-reveal' }, el('span', { class: 'g-cap', text: w.title }), name), rest);
    return { root, w };
  }
  function playDrumroll(root) {
    if (!motionOn()) { root.classList.add('is-revealed'); return Promise.resolve(); }
    root.classList.add('is-rolling');
    return new Promise((resolve) => setTimeout(() => {
      root.classList.remove('is-rolling');
      root.classList.add('is-revealed');
      const r = root.querySelector('.g-drum-name').getBoundingClientRect();
      Kit.celebrate(r.left + r.width / 2, r.top + r.height / 2);
      resolve();
    }, 2500));
  }
  async function drumrollDialog(disabled) {
    let root = null;
    const dlg = Kit.dialog({
      title: 'GitHub answered',
      body: () => { const n = drumrollNode(disabled); root = n.root; return [root]; },
      actions: [{ label: 'Close', value: null }],
    });
    playDrumroll(root);
    return dlg;
  }

  // ---------- What the slice card shows when a place fails ----------
  // Resolves with 'retry', 'local', 'places' or 'back'.
  function showFailure(res) {
    const v = D.failureView(res);
    const card = $('slice-card');
    card.hidden = false;
    card.classList.remove('is-done');
    card.classList.add('is-failed');
    $('slice-badge-icon').replaceChildren(Kit.icon('warn', 26));
    $('slice-title').textContent = v.title;
    $('slice-sub').textContent = v.drumroll ? 'GitHub answered HTTP 422' : (res.stepLabel || '');
    $('slice-result').hidden = true;
    $('slice-actions').hidden = true;
    $('slice-cancel-row').hidden = true;
    const box = $('slice-fail');
    box.hidden = false;
    box.textContent = '';
    let drum = null;
    if (v.drumroll) { drum = drumrollNode(res.disabled); box.append(drum.root); }
    else box.append(el('p', { class: 'g-prep-failtext', text: v.text }));
    box.append(el('p', { class: 'g-cap', text: v.note }));
    const row = el('div', { class: 'g-prep-later' });
    box.append(row);
    return new Promise((resolve) => {
      const end = (choice) => {
        box.hidden = true; box.textContent = '';
        card.classList.remove('is-failed');
        $('slice-badge-icon').replaceChildren(Kit.icon('layers', 26));
        resolve(choice);
      };
      const buttons = [];
      if (v.fallBack) buttons.push(el('button', { type: 'button', class: 'g-btn is-filled', 'data-g': 'cta', onclick: () => end('local') }, Kit.icon('cube', 18), 'Slice on this computer'));
      if (v.retry) buttons.push(el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => end('retry') }, Kit.icon('refresh', 18), 'Try again'));
      buttons.push(el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => end('places') }, Kit.icon(v.setUp ? 'wrench' : 'gear', 18), v.drumroll ? 'Pick another place' : v.setUp ? 'Open Slice places' : 'Pick another place'));
      buttons.push(el('button', { type: 'button', class: 'g-btn is-text', onclick: () => end('back') }, Kit.icon('undo', 18), 'Back'));
      row.append(...buttons);
      const go = () => { if (buttons[0]) buttons[0].focus(); };
      if (drum) playDrumroll(drum.root).then(go); else go();
    });
  }

  // ---------- Start ----------
  if ($('btn-slice-where')) {
    $('btn-slice-where').addEventListener('click', openPicker);
    $('btn-slice-cancel').addEventListener('click', async () => {
      if (!api) return;
      $('btn-slice-cancel').disabled = true;
      await api.cancel();
    });
  }
  ui.addCommand({ label: 'Choose where to slice', run: () => { ui.showWorkspace('prepare'); openPicker(); } });
  ui.addCommand({ label: 'Open slice places', run: () => { ui.showWorkspace('prepare'); openPlaces(); } });
  ui.destinations = {
    available: () => Boolean(api),
    current, refresh, openPicker, openPlaces, showFailure, renderChip,
    // The place a slice goes to: the chosen one, or the one picked for this slice only.
    target: (override) => (override === 'local' ? findDest('local') || view.list[0] : current()),
  };
  ui.ready.then(refresh);
})();

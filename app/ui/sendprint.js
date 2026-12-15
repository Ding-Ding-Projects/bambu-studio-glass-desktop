// The Send print window: the job (file, plate, job name, time, Ink), the printer, the route,
// which Ink goes to which Ink Dispenser slot, what runs before the print, then Send or Queue.
// It opens from Print plate in Prepare and Preview and from Send on the Device page.
// The printer side is app/printer (main process); the rules are in ui/lib/sendprint.js.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg.printers;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const S = window.BsgSend;
  const el = Kit.el;
  const text = (en, yue) => window.BsgTabText?.(en, yue) ?? en;
  const unavailable = () => text('Cannot read saved printers. Check secure storage and try again.', '讀唔到已儲存嘅打印機。請檢查安全儲存空間再試。');
  async function readList() {
    try { return await api.list(); } catch { return null; }
  }
  let onUpload = null;
  if (api && api.onUpload) api.onUpload((m) => onUpload && onUpload(m));
  let lastPrinter = null;

  const swRow = (id, title, note, checked) => {
    const input = el('input', { type: 'checkbox', id, role: 'switch' });
    input.checked = checked;
    const row = el('label', { class: 'g-sp-opt' },
      el('span', { class: 'g-sp-opt-txt' }, el('b', { text: title }), el('span', { class: 'g-cap', text: note, title: note }), el('span', { class: 'g-sp-from', text: 'Default from the printer profile' })),
      el('span', { class: 'g-switch' }, input, el('span')));
    return { row, input };
  };
  const fact = (label, value, id) => el('div', { class: 'g-sp-fact' }, el('span', { text: label }), el('b', { id, text: value || 'Unknown' }));

  // A drawn plate seen from above at an angle, with one block for each Ink, for jobs that carry no picture.
  function isoPlate(colours) {
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, style) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (style) Object.assign(n.style, style); return n; };
    const T = [140, 46], R = [262, 106], L = [18, 106];
    const at = (u, v, z = 0) => [T[0] + u * (R[0] - T[0]) + v * (L[0] - T[0]), T[1] + u * (R[1] - T[1]) + v * (L[1] - T[1]) - z];
    const pts = (...p) => p.map((q) => q.join(',')).join(' ');
    const svg = mk('svg', { viewBox: '0 0 280 200', class: 'g-sp-isosvg' });
    svg.append(mk('polygon', { points: pts(at(0, 0), at(1, 0), at(1, 1), at(0, 1)), class: 'g-sp-isoplate' }));
    for (let i = 1; i < 8; i += 1) {
      const f = i / 8;
      svg.append(mk('line', { x1: at(f, 0)[0], y1: at(f, 0)[1], x2: at(f, 1)[0], y2: at(f, 1)[1], class: 'g-sp-isogrid' }));
      svg.append(mk('line', { x1: at(0, f)[0], y1: at(0, f)[1], x2: at(1, f)[0], y2: at(1, f)[1], class: 'g-sp-isogrid' }));
    }
    const step = 0.62 / colours.length;
    colours.forEach((c, n) => {
      const u0 = 0.2 + n * step, u1 = u0 + step * 0.78, v0 = 0.3, v1 = 0.66, h = 34 + ((n * 17) % 22);
      const g = mk('g', { class: 'g-sp-isoblock' }, { '--n': String(n) });
      g.append(mk('polygon', { points: pts(at(u1, v0), at(u1, v1), at(u1, v1, h), at(u1, v0, h)) }, { fill: `color-mix(in srgb, ${c} 62%, #000)` }));
      g.append(mk('polygon', { points: pts(at(u0, v1), at(u1, v1), at(u1, v1, h), at(u0, v1, h)) }, { fill: `color-mix(in srgb, ${c} 80%, #000)` }));
      g.append(mk('polygon', { points: pts(at(u0, v0, h), at(u1, v0, h), at(u1, v1, h), at(u0, v1, h)) }, { fill: `color-mix(in srgb, ${c} 78%, #fff)` }));
      svg.append(g);
    });
    return svg;
  }

  async function jobFacts(path, plate) {
    const kind = S.kindOf(path);
    if (kind === '3mf') {
      try {
        const r = await window.bsg.project.read(path);
        const plates = r && Array.isArray(r.plates) ? r.plates.filter((p) => p.sliced) : [];
        return { kind, plates, plateType: (r && r.plateType) || '', plate: plates.some((p) => p.index === plate) ? plate : (plates[0] ? plates[0].index : 1) };
      } catch { return { kind, plates: [], plate: plate || 1 }; }
    }
    const sum = path === ui.gcodePath() && ui.previewPage && ui.previewPage.summary ? ui.previewPage.summary() : null;
    return { kind, plates: [], plate: 1, sum };
  }

  async function open({ path, from = 'file', startupMode, printerId = null, requested = null, plate = 1 } = {}) {
    if (!api) return null;
    if (!path) { ui.toast('Slice a plate first, or choose a .gcode or .3mf file on Device.'); return null; }
    const blocked = ui.printBlock ? ui.printBlock(path) : '';
    if (blocked) { ui.toast(blocked, { tone: 'warn' }); return null; }
    const dev = ui.device;
    const preparation = S.preparation(from, startupMode);
    const slicedFor = from === 'full' ? ui.gcodePrinter?.(path) : null;
    const monitorLimit = 'Quick preparation requires a direct connection to verify the printer and nozzle.';
    const isOn = (id) => {
      const row = printers.find(p => p.id === id);
      return row?.binding ? !!row.connection : !!(dev && dev.isConnected(id));
    };
    const expected = printerId ? requested || ui.printers?.().list.find(p => p.id === printerId) : lastPrinter;
    const wanted = printerId || expected?.id;
    const job = await jobFacts(path, plate);
    const initial = await readList();
    let offline = S.savedPrinters(initial) !== 'ok';
    let printers = offline ? [] : initial;
    let reselect = !!wanted && (!printers.some(p => p.id === wanted) ||
      (expected && S.savedPrinters(printers, expected) !== 'ok'));
    const first = wanted ? (reselect ? null : wanted) : (printers.find(p => isOn(p.id)) || printers[0])?.id;
    let uncertain = '';
    let generation = 0;
    let remembered = [];
    const st = {
      printerId: first || null, plate: job.plate, job: S.jobNameFrom(path),
      start: true, levelling: !preparation.fast, flowCali: false, timelapse: false, useAms: true, picks: null, mapQ: '',
    };
    const printer = () => printers.find((p) => p.id === st.printerId) || null;
    const plateFacts = () => (job.kind === '3mf' ? job.plates.find((p) => p.index === st.plate) || null : null);
    // A G-code file sent to a newer printer starts as a project (see printer/bambu-lan.cjs), so
    // its Inks, Ink Dispenser slots and start options apply just as for a .3mf.
    const asProject = () => {
      if (job.kind === '3mf') return true;
      const p = printer();
      const Models = window.BsgPrinterModels;
      return job.kind === 'gcode' && !!p && !!Models && !Models.usesSdcard(p.serial, p.status && p.status.model);
    };
    const inks = () => (job.kind === '3mf' ? ((plateFacts() || {}).inks || [])
      : asProject() ? ((job.sum && job.sum.inks) || []).filter((i) => i && i.slot >= 1) : []);
    const trays = () => ((printer() || {}).status || {}).trays || [];

    let cleanupAdd = () => {};
    return Kit.dialog({
      title: 'Send print job',
      wide: true,
      dismissValue: null,
      actions: [],
      body: (done, box) => {
        box.classList.add('g-sp-dialog');
        const jobLine = el('p', { class: 'g-sp-jobline' });
        // ---------- Head: the icon, the title and the job line, with a way out ----------
        const titleEl = box.querySelector(':scope > h2');
        const closeBtn = el('button', { type: 'button', class: 'g-btn is-text g-sp-close', 'aria-label': 'Close', title: 'Close', onclick: () => done(null) }, Kit.icon('x', 20));
        const head = el('div', { class: 'g-sp-head' }, el('span', { class: 'g-sp-headic', 'aria-hidden': 'true' }, Kit.icon('upload', 26)),
          el('div', { class: 'g-sp-headtxt' }, titleEl, jobLine), closeBtn);
        const eyebrow = (text, attrs = {}) => el('span', { class: 'g-sp-eyebrow', text, ...attrs });

        // ---------- Left: the plate, the job name and its facts ----------
        const stage = el('div', { class: 'g-sp-stage', 'aria-hidden': 'true' });
        const stageTag = el('span', { class: 'g-sp-stagetag' });
        const plateRow = el('div', { class: 'g-seg g-sp-plates', role: 'group', 'aria-label': 'Plate' });
        const plateHead = eyebrow('Plate');
        const nameIn = el('input', { class: 'g-field', id: 'sp-job', value: st.job, maxlength: '60', spellcheck: 'false', 'aria-describedby': 'sp-job-note', title: 'The file gets this name on the printer.' });
        nameIn.addEventListener('input', () => { st.job = nameIn.value; });
        const facts = el('div', { class: 'g-sp-facts' });
        const jobCard = el('section', { class: 'g-sp-col g-sp-jobcol', 'aria-label': 'The job' },
          el('div', { class: 'g-sp-stagewrap' }, stage, stageTag),
          plateHead, plateRow,
          el('label', { class: 'g-sp-eyebrow', for: 'sp-job', text: 'Job name' }), nameIn,
          el('span', { class: 'g-sr', id: 'sp-job-note', text: 'The file gets this name on the printer.' }),
          facts);

        // ---------- Right: the printer, the route, the slots and the options ----------
        const printerSel = el('select', { id: 'sp-printer', 'aria-label': text('Printer', '打印機') });
        const retryList = el('button', { type: 'button', id: 'sp-refresh', class: 'g-btn is-tonal',
          onclick: () => syncList(true) }, Kit.icon('refresh', 18), text('Refresh printers', '重新整理打印機'));
        const printerNote = el('span', { class: 'g-chip g-sp-note', id: 'sp-printer-note' });
        const addBtn = el('button', { type: 'button', id: 'sp-add-printer', class: 'g-btn is-tonal',
          'aria-controls': 'sp-add-panel', 'aria-expanded': 'false' }, Kit.icon('plus', 20),
          el('span', { text: text('Quick add printer', '快速加入打印機') }));
        const cancelAdd = el('button', { type: 'button', id: 'sp-add-cancel', class: 'g-btn is-text' }, Kit.icon('x', 18), 'Cancel');
        const addPanel = el('section', { id: 'sp-add-panel', hidden: true, 'aria-label': 'Quick add printer' },
          el('div', { class: 'g-sp-addhead' }, el('strong', { text: 'Quick add printer' }), cancelAdd),
          el('p', { class: 'g-cap', text: 'Saving selects this printer. Nothing is sent until you choose Send.' }));
        let editor = null;
        let busy = false;
        const tick = () => el('span', { class: 'g-sp-segtick', 'aria-hidden': 'true' }, Kit.icon('check', 14));
        const routeNode = (icon, cls = '') => el('span', { class: `g-sp-node ${cls}` }, Kit.icon(icon, 18));
        const route = el('div', { class: 'g-sp-routerow' },
          el('div', { class: 'g-seg g-sp-routes', role: 'group', 'aria-label': 'Connection route' },
            el('button', { type: 'button', 'aria-pressed': 'true' }, tick(), 'LAN direct'),
            el('button', { type: 'button', 'aria-pressed': 'false', disabled: true, title: 'Cloud printers come in a later stage' }, tick(), 'Cloud relay')),
          el('div', { class: 'g-sp-path', 'aria-hidden': 'true' },
            routeNode('disk'), el('i', { class: 'g-sp-dash' }), routeNode('plug'), el('i', { class: 'g-sp-dash' }), routeNode('printer', 'is-end')));
        const routeNote = el('p', { class: 'g-cap g-sp-routenote', text: 'Straight to the printer on this network. The file stays on your network.' });
        const mapList = el('div', { class: 'g-sp-maps', role: 'list', 'aria-label': 'Ink to Ink Dispenser slot' });
        const mapFind = Kit.search({ label: 'Inks on this plate', placeholder: 'Search Inks', onChange: () => renderMaps() });
        const mapNote = el('p', { class: 'g-cap g-sp-mapnote' });
        const mapCard = el('section', { class: 'g-sp-block', 'aria-label': 'Ink to Ink Dispenser slot' },
          el('div', { class: 'g-sp-blockhead' }, eyebrow('Ink to Ink Dispenser slot'), el('div', { class: 'g-sp-mapfind' }, mapFind.el)),
          mapList, mapNote);
        const DEFAULTS = { ...st };
        const sw = {
          levelling: swRow('sp-level', 'Bed levelling', 'Adds a few minutes. Probes the plate for an even first layer.', st.levelling),
          flowCali: swRow('sp-flow', 'Flow calibration', 'Adds a few minutes. Measures how this Ink flows first.', st.flowCali),
          timelapse: swRow('sp-lapse', 'Timelapse', 'Adds a little time per layer. One camera picture each layer.', st.timelapse),
          useAms: swRow('sp-ams', 'Use the Ink Dispenser', 'Adds no time. Off prints from the spool on the back.', st.useAms),
          start: swRow('sp-start', 'Start printing after upload', 'Adds no time. Off waits on the printer until you start it there.', st.start),
        };
        const swNote = el('p', { class: 'g-cap', id: 'sp-sw-note' });
        // The melodies are in the G-code already; changing them means slicing again.
        const melodyRow = () => {
          if (!ui.melodies) return null;
          const n = Object.keys(ui.melodies.picks()).length;
          const why = 'The tunes go into the G-code when the plate is sliced, so changing them means slicing again.';
          return el('div', { class: 'g-sp-opt g-sp-mel', title: why },
            el('span', { class: 'g-sp-opt-txt' }, el('b', {}, Kit.icon('music', 16), 'Melodies'),
              el('span', { class: 'g-cap', text: n ? `${n} ${n === 1 ? 'stage tune' : 'stage tunes'} picked` : 'Usual tunes' }),
              el('span', { class: 'g-sp-from', text: 'Set when sliced' })),
            el('button', { type: 'button', class: 'g-btn is-tonal', id: 'sp-melodies', 'aria-label': 'Change melodies', title: why, onclick: () => { done(null); ui.melodies.open(); } }, Kit.icon('edit', 18), 'Change'));
        };
        for (const [k, s] of Object.entries(sw)) s.input.addEventListener('change', () => { st[k] = s.input.checked; render(); });
        const P = window.BsgPrepare;
        const preparationNote = preparation.startupMode ? el('div', { class: 'g-preparation', id: 'sp-preparation' },
          el('div', {}, el('strong', { text: P.STARTUP.label }), ' · ', el('span', { text: P.display(P.STARTUP, preparation.startupMode) })),
          el('p', { class: 'g-cap', text: P.startupHelp(preparation.startupMode, P.STARTUP.choices) }),
          el('p', { class: 'g-cap', text: 'Set when sliced. To change preparation, return to Prepare and export the plate again.' })) : null;
        const optsCard = el('section', { class: 'g-sp-block', 'aria-label': 'Before the print starts' },
          eyebrow('Before the print starts'), preparationNote,
          el('div', { class: 'g-sp-opts' }, ...Object.values(sw).map((s) => s.row), melodyRow()), swNote);
        const printerCard = el('section', { class: 'g-sp-block', 'aria-label': 'Printer' },
          eyebrow('Printer'), el('div', { class: 'g-sp-printerrow' }, el('div', { class: 'g-sp-printersel' }, printerSel), addBtn, retryList), printerNote, addPanel,
          eyebrow('Connection route'), route, routeNote);

        // ---------- Banner and actions ----------
        const bannerText = el('span');
        const plan = el('span', { class: 'g-cap g-sp-plan' });
        const bannerEl = el('div', { class: 'g-sp-banner', role: 'status', 'aria-live': 'polite' }, el('span', { class: 'g-sp-banner-ic' }), el('span', { class: 'g-sp-banner-txt' }, bannerText, plan));
        const cancelBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(null) }, Kit.icon('x', 18), 'Cancel');
        const queueBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'sp-queue', hidden: true,
          title: 'Hands the plate to the door monitor, which prints it when the printer is free' }, Kit.icon('clock', 18), 'Queue');
        const sendBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'sp-send', 'data-g': 'cta' }, Kit.icon('upload', 18), 'Send');
        const actions = el('div', { class: 'g-sp-foot' }, bannerEl, el('div', { class: 'g-sp-actions' }, cancelBtn, queueBtn, sendBtn));

        const form = el('div', { class: 'g-sp-form' },
          el('div', { class: 'g-sp-split' },
            jobCard,
            el('div', { class: 'g-sp-col' }, printerCard, mapCard, optsCard)),
          actions);

        // ---------- Sending and sent ----------
        const bar = el('div');
        const sendingTitle = el('h3', {});
        const sendingNote = el('p', { class: 'g-cap' });
        const sending = el('div', { class: 'g-sp-sending', hidden: true, role: 'status', 'aria-live': 'polite' },
          el('span', { class: 'g-sp-orbit', 'aria-hidden': 'true' }, Kit.icon('upload', 28)),
          sendingTitle, el('div', { class: 'g-progress' }, bar), sendingNote);
        const sentTitle = el('h3', {});
        const sentNote = el('p', {});
        const sent = el('div', { class: 'g-sp-sent', hidden: true, role: 'status' },
          el('span', { class: 'g-sp-done', 'aria-hidden': 'true' }, Kit.icon('check', 34)), sentTitle, sentNote,
          el('div', { class: 'g-dialog-actions' },
            el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => { done('back'); ui.showWorkspace('prepare'); } }, Kit.icon('undo', 18), 'Back to Prepare'),
            el('button', { type: 'button', class: 'g-btn is-filled', 'data-g': 'cta', onclick: () => {
              done('device'); ui.showWorkspace('device'); if (dev && st.printerId) dev.select(st.printerId);
            } }, Kit.icon('play', 18), 'Watch on Device')));

        function fillPrinters() {
          printerSel.textContent = '';
          if (!st.printerId) printerSel.append(el('option', { value: '', selected: true, disabled: true,
            text: offline ? text('Printers unavailable', '未能讀取打印機') : printers.length
              ? text('Choose a printer', '請揀打印機') : text('No printer added yet', '未加入打印機') }));
          for (const p of printers) {
            const line = S.printerLine(p, isOn(p.id));
            printerSel.append(el('option', { value: p.id, text: line.label, selected: p.id === st.printerId }));
          }
          printerSel.disabled = !printers.length;
        }
        function rememberSlots() {
          const slots = trays();
          if (!st.picks || !slots.length) return;
          remembered = st.picks.map(index => slots.find(t => !t.empty && t.index === index) || null);
        }
        function restoreSlots() {
          const available = trays();
          st.picks = remembered.length && available.length ? remembered.map(old => {
            const same = old && available.find(t => !t.empty && t.index === old.index &&
              t.type === old.type && t.colour === old.colour);
            return same ? same.index : null;
          }) : null;
        }
        function choose(id, list) {
          ++generation;
          rememberSlots();
          printers = list;
          offline = reselect = false;
          st.printerId = id;
          lastPrinter = printer();
          restoreSlots();
          fillPrinters();
          render();
        }
        printerSel.addEventListener('change', () => {
          if (!busy && !editor && !offline && printers.some(p => p.id === printerSel.value)) choose(printerSel.value, printers);
        });

        function closeAdd() {
          if (!editor || editor.saving) return;
          editor.release();
          editor = null;
          addPanel.hidden = true;
          addBtn.setAttribute('aria-expanded', 'false');
          render();
          addBtn.focus();
        }
        function savingPrinter(saving) {
          const melody = box.querySelector('#sp-melodies');
          for (const button of [cancelAdd, cancelBtn, closeBtn, addBtn, melody]) {
            if (button) button.disabled = saving;
          }
        }
        function openAdd() {
          if (busy || offline) return;
          ++generation;
          if (editor) { closeAdd(); return; }
          editor = dev.useForm((added, list) => {
            choose(added.id, list);
            // Allow the submit handler to finish before releasing the shared form.
            queueMicrotask(() => {
              if (!box.isConnected) return;
              closeAdd();
              if (!review().stop) bannerText.textContent = 'Printer saved and selected. Review the job before sending.';
            });
          }, savingPrinter);
          addPanel.append(editor.form);
          addPanel.hidden = false;
          addBtn.setAttribute('aria-expanded', 'true');
          render();
          editor.form.querySelector('#pf-name').focus();
        }
        addBtn.addEventListener('click', openAdd);
        cancelAdd.addEventListener('click', closeAdd);
        // Registered before the parent dialog's listener. The kit handles open dropdowns first.
        function escapeAdd(e) {
          if (editor && e.key === 'Escape' && box.isConnected) {
            e.preventDefault();
            e.stopImmediatePropagation();
            closeAdd();
          }
        }
        document.addEventListener('keydown', escapeAdd, true);
        let reading = false;
        async function syncList(force = false) {
          if (reading || busy || editor || !box.isConnected || form.hidden) return;
          const version = generation;
          reading = true;
          const list = await readList();
          reading = false;
          if (version !== generation || busy || editor || !box.isConnected || form.hidden) return;
          const p = printer();
          if (!force && !offline && S.savedPrinters(list, p) === 'ok' &&
            list.length === printers.length && printers.every(old => S.savedPrinters(list, old) === 'ok' &&
              list.find(row => row.id === old.id)?.connection === old.connection)) return;
          reconcile(list, p);
        }
        const checkList = () => syncList();
        const timer = setInterval(checkList, 5000);
        window.addEventListener('focus', checkList);
        cleanupAdd = () => {
          clearInterval(timer);
          window.removeEventListener('focus', checkList);
          document.removeEventListener('keydown', escapeAdd, true);
          editor?.release();
          editor = null;
        };

        function renderJob() {
          const pf = plateFacts();
          const sum = job.sum;
          const seconds = pf ? pf.seconds : sum && sum.seconds;
          const grams = pf ? pf.grams : sum && sum.grams;
          const inkCount = pf ? pf.inks.length : sum && sum.inks ? sum.inks.length : 0;
          jobLine.textContent = [S.baseName(path) + (job.kind === '3mf' ? `, plate ${st.plate}` : ''), [S.fmtTime(seconds), S.fmtGrams(grams)].filter(Boolean).join(', ')].filter(Boolean).join(': ');
          plateRow.textContent = '';
          plateRow.hidden = plateHead.hidden = job.kind !== '3mf' || job.plates.length < 2;
          for (const p of job.plates) {
            plateRow.append(el('button', { type: 'button', 'aria-pressed': String(p.index === st.plate),
              onclick: () => { if (st.plate !== p.index) { remembered = []; st.plate = p.index; st.picks = null; render(); } } }, tick(), `Plate ${p.index}`));
          }
          renderStage(pf, sum);
          const rows = [
            fact('Print time', S.fmtTime(seconds)),
            fact('Ink', [S.fmtGrams(grams), inkCount ? `${inkCount} ${inkCount === 1 ? 'colour' : 'colours'}` : ''].filter(Boolean).join(', ')),
            fact('File', job.kind === '3mf' ? 'Print project (.3mf)' : 'G-code (.gcode)'),
          ];
          if (job.plateType) rows.push(fact('Build plate', job.plateType.replace(/ Plate$/i, '')));
          if (pf && pf.name) rows.push(fact('Plate', pf.name));
          else if (slicedFor) rows.push(fact('Sliced for', slicedFor.replace(/^Bambu Lab /, '')));
          else if (sum && sum.nozzle) rows.push(fact('Sliced for', `${sum.nozzle} mm nozzle`));
          const need = neededHotends();
          if (need.length && window.BsgPrinterModels) rows.push(fact(need.length > 1 ? 'Hotends' : 'Hotend', need.map((h) => `${need.length > 1 || h.extruder === 1 ? (h.extruder === 1 ? 'Left ' : 'Right ') : ''}${window.BsgPrinterModels.wanted(h)}`).join(', ')));
          facts.replaceChildren(...rows);
        }

        // The plate's own picture when the project carries one, else a drawn plate with a block for each Ink.
        function renderStage(pf, sum) {
          stage.textContent = '';
          const parts = pf ? pf.objects.reduce((a, o) => a + (o.count || 1), 0) : 0;
          stageTag.textContent = job.kind === '3mf' ? `Plate ${st.plate}${parts ? `: ${parts} ${parts === 1 ? 'part' : 'parts'}` : ''}` : 'G-code';
          if (pf && pf.thumb) { stage.append(el('img', { src: pf.thumb, alt: '' })); return; }
          const colours = (pf ? pf.inks : (sum && sum.inks) || []).map((i) => i.colour).filter(Boolean).slice(0, 4);
          stage.append(isoPlate(colours.length ? colours : ['var(--acc)']));
        }

        function renderMaps() {
          const list = inks();
          const tr = trays();
          mapCard.hidden = !asProject();
          if (!asProject()) return;
          if (!st.picks || st.picks.length !== list.length) st.picks = S.autoMap(list, tr);
          mapList.textContent = '';
          const m = mapFind.matcher();
          let shown = 0;
          list.forEach((ink, n) => {
            const what = [ink.type, S.colourName(ink.colour)].filter(Boolean).join(', ') || `Ink ${ink.slot}`;
            if (!m.test(`${what} ${ink.slot}`)) return;
            shown += 1;
            const sel = el('select', { 'aria-label': `Slot for Ink ${ink.slot}`, disabled: !st.useAms || !tr.length });
            sel.append(el('option', { value: '', text: tr.length ? 'Pick a slot' : 'No slots read yet' }));
            for (const t of tr) sel.append(el('option', { value: String(t.index), text: S.trayLabel(t), disabled: t.empty, selected: st.picks[n] === t.index }));
            sel.addEventListener('change', () => { st.picks[n] = sel.value === '' ? null : Number(sel.value); render(); });
            const ok = st.useAms && st.picks[n] !== null && st.picks[n] !== undefined;
            mapList.append(el('div', { class: 'g-sp-map', role: 'listitem' },
              el('span', { class: 'g-sp-swatch', style: { background: ink.colour || 'var(--field)' } }),
              el('span', { class: 'g-sp-mapname' }, el('b', { text: what }), el('span', { class: 'g-cap', text: `Ink ${ink.slot}${ink.grams ? `, uses ${S.fmtGrams(ink.grams)} on this plate` : ''}` })),
              el('span', { class: 'g-sp-arrow', 'aria-hidden': 'true' }, Kit.icon('arrow', 18)),
              sel,
              el('span', { class: `g-sp-ok${ok ? ' is-on' : ''}`, 'aria-hidden': 'true' }, Kit.icon(ok ? 'check' : 'minus', 18))));
          });
          if (list.length && !shown) mapList.append(el('p', { class: 'g-none', text: 'No Ink on this plate matches the search.' }));
          Kit.enhance(mapList);
          mapNote.textContent = !list.length ? 'This plate names no Ink.'
            : !st.useAms ? 'Use the Ink Dispenser is off, so the outside spool feeds the print.'
            : !tr.length ? (isOn(st.printerId) ? 'This printer reports no Ink Dispenser slots.' : 'Slots show here once the printer is connected.')
            : 'Guessed by Ink type and colour. Change any slot before you send.';
        }

        function neededHotends() {
          const pf = plateFacts();
          return (pf ? pf.hotends : job.sum && job.sum.hotends) || [];
        }

        function review() {
          const stop = message => ({ tone: 'danger', stop: true, text: message });
          if (uncertain) return stop(uncertain);
          if (offline) return stop(unavailable());
          if (reselect || (!printer() && printers.length)) return stop(text('The saved printer changed or was removed. Choose a printer again or use Quick add.', '已儲存嘅打印機有變或已移除。請重新選擇，或者快速加入打印機。'));
          return S.banner({ printer: printer(), connected: isOn(st.printerId), kind: asProject() ? '3mf' : job.kind, useAms: asProject() && st.useAms,
            inks: inks(), picks: st.picks, trays: trays(), nozzleFile: job.sum && job.sum.nozzle, hotends: neededHotends(), from, fast: preparation.fast, slicedFor });
        }

        function updateActions(stop = review().stop) {
          form.querySelector('.g-sp-split').inert = busy;
          sendBtn.disabled = busy || !!editor || stop;
          retryList.hidden = !offline && !reselect;
          retryList.disabled = busy || !!editor;
          addBtn.disabled = busy || offline || !!editor?.saving;
          printerSel.disabled = busy || !!editor || offline || !printers.length;
          queueBtn.disabled = busy || !!editor || uncertain || job.kind !== 'gcode' || preparation.fast;
        }

        function render() {
          const p = printer();
          const on = p && isOn(p.id);
          renderJob();
          const line = p ? S.printerLine(p, on) : null;
          const noz = p && p.status && p.status.nozzleDiameter;
          const fit = p && on && window.BsgPrinterModels ? window.BsgPrinterModels.hotendCheck(p, neededHotends()) : null;
          printerNote.hidden = !p;
          printerNote.textContent = !p ? ''
            : !on ? 'Not connected. Send connects first.'
            : `${line.label.replace(/^.*\(/, '').replace(/\)$/, '').replace(/^./, (c) => c.toUpperCase())}${noz ? `, ${noz} mm nozzle` : ''}${fit ? (fit.ok ? (fit.rack ? `, ${fit.rack.label} matches` : ', matches') : ', does not match') : ''}`;
          printerNote.className = `g-chip g-sp-note${!p ? '' : on && (!fit || fit.ok) ? ' is-ok' : ' is-warn'}`;
          const three = asProject();
          for (const k of ['levelling', 'flowCali', 'timelapse', 'useAms']) {
            const locked = preparation.fast && (k === 'levelling' || k === 'flowCali');
            if (locked) sw[k].input.checked = st[k] = false;
            sw[k].input.disabled = !three || !st.start || locked;
          }
          for (const [k, s2] of Object.entries(sw)) {
            const locked = preparation.fast && (k === 'levelling' || k === 'flowCali');
            s2.row.querySelector('.g-sp-from').textContent = locked ? 'Off for this preparation mode' : st[k] === DEFAULTS[k] ? 'Default from the printer profile' : 'Changed for this print';
            s2.row.classList.toggle('is-changed', st[k] !== DEFAULTS[k]);
          }
          swNote.hidden = three && st.start;
          swNote.textContent = three ? (st.start ? 'Defaults come from the printer profile. Change them for this print only.' : 'These run only when the print starts.')
            : 'A G-code file runs as it is, so these do not apply. Send a .3mf print project to choose them.';
          renderMaps();
          const b = review();
          bannerEl.className = `g-sp-banner is-${b.tone}`;
          bannerEl.querySelector('.g-sp-banner-ic').replaceChildren(Kit.icon(b.tone === 'ok' ? 'check' : 'warn', 18));
          bannerText.textContent = b.text;
          plan.textContent = S.plan({ kind: asProject() ? '3mf' : job.kind, ...st });
          updateActions(b.stop);
          queueBtn.hidden = !(ui.doorQueue && ui.doorQueue.available());
          queueBtn.title = preparation.fast ? monitorLimit : job.kind === 'gcode' ? 'Hands the plate to the door monitor, which prints it when the printer is free' : 'The door monitor queue takes G-code files';
        }

        function warn(message) {
          bannerEl.className = 'g-sp-banner is-danger';
          bannerEl.querySelector('.g-sp-banner-ic').replaceChildren(Kit.icon('warn', 18));
          bannerText.textContent = message;
        }

        async function refreshTarget(p) {
          const list = await readList();
          if (!box.isConnected || st.printerId !== p.id) return false;
          return reconcile(list, p);
        }
        function reconcile(list, p) {
          let result = S.savedPrinters(list, p);
          if (result === 'ok' && p?.connection && list.find(row => row.id === p.id)?.connection !== p.connection) {
            result = 'changed';
          }
          offline = result === 'unavailable';
          if (!offline) {
            rememberSlots();
            printers = list;
            if (!p && printers.length && !st.printerId) reselect = true;
            if (result === 'changed') {
              reselect = true;
              st.printerId = null;
              Kit.closePop?.();
            }
            restoreSlots();
          }
          fillPrinters();
          render();
          return result === 'ok';
        }

        async function send() {
          const p = printer();
          if (!p || review().stop) return;
          sendBtn.disabled = true;
          if (!await refreshTarget(p) || review().stop) return;
          if (!isOn(p.id)) {
            bannerText.textContent = `Connecting to ${p.name}`;
            let ok = false;
            let connection;
            try { ok = !!dev && await dev.connect(p.id, p.binding, value => { connection = value; }); } catch { /* Show a generic failure below. */ }
            if (!await refreshTarget(connection ? { ...p, connection } : p)) return;
            if (!ok || (p.binding && !connection)) { warn(`Could not connect to ${p.name}. Problems has the details.`); return; }
            // Give the printer a moment to report its Ink Dispenser before checking the slots again.
            await new Promise((r) => setTimeout(r, 1200));
            if (!box.isConnected || !await refreshTarget(printer())) return;
          }
          if (!isOn(p.id) || review().stop) return;
          const three = asProject();
          const opts = {
            binding: printer().binding, connection: printer().connection,
            start: st.start, plate: st.plate, name: st.job,
            ...S.setupOptions(preparation, three, st), timelapse: three && st.timelapse,
            useAms: three && st.useAms, amsMapping: three && st.useAms ? S.mappingArray(inks(), st.picks) : undefined,
            // For Print history: the plate's Ink, weight and time as the file says.
            record: { inks: inks().map((i) => ({ name: i.name || i.type || 'Ink', colour: i.colour })), grams: (plateFacts() || job.sum || {}).grams, seconds: (plateFacts() || job.sum || {}).seconds },
          };
          form.hidden = true; sending.hidden = false;
          sendingTitle.textContent = `Sending to ${p.name}`;
          sendingNote.textContent = 'Over the local network';
          bar.style.width = '0%';
          onUpload = ({ id, sent: n, total }) => {
            if (id !== p.id || !total) return;
            bar.style.width = `${Math.round((n / total) * 100)}%`;
            sendingNote.textContent = `${S.fmtBytes(n)} of ${S.fmtBytes(total)} over the local network`;
          };
          let r;
          try { r = await api.send(p.id, path, opts); }
          catch { /* The host may already have accepted the job. Never retry automatically. */ }
          finally { onUpload = null; }
          if (!r || typeof r.ok !== 'boolean' || r.uncertain || r.unknown || (!r.ok && r.retryable === false)) {
            uncertain = r?.code === 'uploaded-not-started'
              ? text('Uploaded but not started. Check the file on the printer before sending again.', '已上載，但未開始打印。請先檢查打印機上嘅檔案。')
              : r?.code === 'start-uncertain'
                ? text('Uploaded. Print start is unconfirmed. Check the printer before sending again.', '已上載，未能確認有冇開始打印。請先檢查打印機。')
                : text('Upload status unknown. Check the printer before opening Send again.', '上載結果未明。請先檢查打印機，再開啟傳送視窗。');
            sending.hidden = true; form.hidden = false;
            render();
            cancelBtn.focus();
            return;
          }
          if (!r.ok) {
            ui.problems.report('send-failed', { key: p.id, printerId: p.id, name: p.name, file: S.baseName(path), error: r.error });
            sending.hidden = true; form.hidden = false;
            render();
            bannerEl.className = 'g-sp-banner is-danger';
            bannerText.textContent = `${p.name} did not take the file: ${r.error}`;
            return;
          }
          ui.problems.resolve('send-failed', p.id);
          lastPrinter = p;
          bar.style.width = '100%';
          sending.hidden = true; sent.hidden = false;
          sentTitle.textContent = `Sent to ${p.name}`;
          sentNote.textContent = `${r.name} is on the printer. ${S.sentNote({ kind: job.kind, ...opts })}`;
          if (st.start) Kit.celebrate();
          sent.querySelector('[data-g="cta"]').focus({ preventScroll: true });
        }
        sendBtn.addEventListener('click', async () => {
          if (busy || editor || sendBtn.disabled) return;
          const reviewed = printer();
          if (from === 'walls-only') {
            const yes = await Kit.confirm({ title: 'Send this plate?', body: 'This G-code comes from the built-in walls-only slicer. It has no printer start sequence and may not print well.', confirmLabel: 'Send anyway' });
            if (!yes) return;
          }
          if (!box.isConnected || busy || editor || sendBtn.disabled || reviewed !== printer()) return;
          ++generation;
          busy = true;
          render();
          try { await send(); } finally {
            busy = false;
            if (box.isConnected && !form.hidden) updateActions();
          }
        });
        queueBtn.addEventListener('click', async () => {
          if (busy || editor || queueBtn.disabled || preparation.fast) return;
          ++generation;
          busy = true;
          render();
          let r;
          try { r = await ui.doorQueue.queue(path, st.plate); }
          finally { busy = false; updateActions(); }
          if (!r.ok) { bannerEl.className = 'g-sp-banner is-danger'; bannerText.textContent = r.error; return; }
          form.hidden = true; sent.hidden = false;
          sentTitle.textContent = 'Queued on the door monitor';
          sentNote.textContent = `The door monitor prints it when the printer is free.${r.position ? ` It is number ${r.position} in line.` : ''} You can keep working in Prepare.`;
        });

        fillPrinters();
        render();
        Kit.enhance(printerCard.querySelector('.g-sp-printersel'));
        setTimeout(() => { (offline ? retryList : !printers.length ? addBtn : reselect ? printerCard.querySelector('.g-combo-btn') : sendBtn.disabled ? cancelBtn : sendBtn).focus({ preventScroll: true }); box.scrollTop = 0; }, 0);
        return [head, form, sending, sent];
      },
    }).finally(() => { cleanupAdd(); onUpload = null; });
  }

  ui.sendPrint = { open };
  if (ui.addCommand) ui.addCommand({ label: 'Send print job', run: () => open({ path: ui.gcodePath(), startupMode: ui.gcodeMode?.(ui.gcodePath()), from: ui.gcodeFrom ? ui.gcodeFrom() : 'file' }) });
})();

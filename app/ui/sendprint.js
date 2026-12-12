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
  let onUpload = null;
  if (api && api.onUpload) api.onUpload((m) => onUpload && onUpload(m));
  let lastPrinter = null;

  const swRow = (id, title, note, checked) => {
    const input = el('input', { type: 'checkbox', id, role: 'switch' });
    input.checked = checked;
    const row = el('label', { class: 'g-sp-opt' },
      el('span', { class: 'g-sp-opt-txt' }, el('b', { text: title }), el('span', { class: 'g-cap', text: note })),
      el('span', { class: 'g-switch' }, input, el('span')));
    return { row, input };
  };
  const fact = (label, value, id) => el('div', { class: 'g-sp-fact' }, el('span', { class: 'g-cap', text: label }), el('b', { id, text: value || 'Unknown' }));

  async function jobFacts(path, plate) {
    const kind = S.kindOf(path);
    if (kind === '3mf') {
      try {
        const r = await window.bsg.project.read(path);
        const plates = r && Array.isArray(r.plates) ? r.plates.filter((p) => p.sliced) : [];
        return { kind, plates, plate: plates.some((p) => p.index === plate) ? plate : (plates[0] ? plates[0].index : 1) };
      } catch { return { kind, plates: [], plate: plate || 1 }; }
    }
    const sum = path === ui.gcodePath() && ui.previewPage && ui.previewPage.summary ? ui.previewPage.summary() : null;
    return { kind, plates: [], plate: 1, sum };
  }

  async function open({ path, from = 'file', printerId = null, plate = 1 } = {}) {
    if (!api) return null;
    if (!path) { ui.toast('Slice a plate first, or choose a .gcode or .3mf file on Device.'); return null; }
    const dev = ui.device;
    const isOn = (id) => !!(dev && dev.isConnected(id));
    let printers = await api.list();
    const job = await jobFacts(path, plate);
    const pickFirst = () => [printerId, lastPrinter].find((id) => id && printers.some((p) => p.id === id))
      || (printers.find((p) => isOn(p.id)) || printers[0] || {}).id || null;
    const st = {
      printerId: pickFirst(), plate: job.plate, job: S.jobNameFrom(path),
      start: true, levelling: true, flowCali: false, timelapse: false, useAms: true, picks: null, mapQ: '',
    };
    const printer = () => printers.find((p) => p.id === st.printerId) || null;
    const plateFacts = () => (job.kind === '3mf' ? job.plates.find((p) => p.index === st.plate) || null : null);
    const inks = () => (job.kind === '3mf' ? ((plateFacts() || {}).inks || []) : []);
    const trays = () => ((printer() || {}).status || {}).trays || [];

    return Kit.dialog({
      title: 'Send print job',
      wide: true,
      dismissValue: null,
      actions: [],
      body: (done, box) => {
        box.classList.add('g-sp-dialog');
        const jobLine = el('p', { class: 'g-sp-jobline' });
        // ---------- Left: the job ----------
        const plateRow = el('div', { class: 'g-seg g-sp-plates', role: 'group', 'aria-label': 'Plate' });
        const nameIn = el('input', { class: 'g-field', id: 'sp-job', value: st.job, maxlength: '60', spellcheck: 'false', 'aria-describedby': 'sp-job-note', title: 'The file gets this name on the printer.' });
        nameIn.addEventListener('input', () => { st.job = nameIn.value; });
        const facts = el('div', { class: 'g-sp-facts' });
        const jobCard = el('section', { class: 'g-sp-card', 'aria-label': 'The job' },
          el('div', { class: 'g-sp-cardhead' }, Kit.icon('layers', 20), el('h3', { text: 'The job' })),
          plateRow,
          el('div', { class: 'g-dest-field' }, el('label', { for: 'sp-job', text: 'Job name' }), nameIn,
            el('span', { class: 'g-sr', id: 'sp-job-note', text: 'The file gets this name on the printer.' })),
          facts);

        // ---------- Right: the printer and the options ----------
        const printerSel = el('select', { id: 'sp-printer', 'aria-label': 'Printer' });
        const printerNote = el('p', { class: 'g-sp-note', id: 'sp-printer-note' });
        const route = el('div', { class: 'g-sp-route' }, Kit.icon('globe', 18),
          el('span', {}, el('b', { text: 'LAN direct. ' }), 'Straight to the printer on this network. The file stays on your network.'));
        const mapList = el('div', { class: 'g-sp-maps', role: 'list', 'aria-label': 'Ink to Ink Dispenser slot' });
        const mapFind = Kit.search({ label: 'Inks on this plate', placeholder: 'Search Inks', onChange: () => renderMaps() });
        const mapNote = el('p', { class: 'g-cap g-sp-mapnote' });
        const mapCard = el('section', { class: 'g-sp-card', 'aria-label': 'Ink to Ink Dispenser slot' },
          el('div', { class: 'g-sp-cardhead' }, Kit.icon('box', 20), el('h3', { text: 'Ink to Ink Dispenser slot' })),
          mapFind.el, mapList, mapNote);
        const sw = {
          levelling: swRow('sp-level', 'Bed levelling', 'Probes the plate before printing.', st.levelling),
          flowCali: swRow('sp-flow', 'Flow calibration', 'Tunes the flow for this Ink first.', st.flowCali),
          timelapse: swRow('sp-lapse', 'Timelapse', 'Records the chamber camera.', st.timelapse),
          useAms: swRow('sp-ams', 'Use the Ink Dispenser', 'Feeds from the Ink Dispenser slots.', st.useAms),
          start: swRow('sp-start', 'Start printing after upload', 'Off uploads the file and leaves it on the printer.', st.start),
        };
        const swNote = el('p', { class: 'g-cap', id: 'sp-sw-note' });
        // The melodies are in the G-code already; changing them means slicing again.
        // Sits at the left of the action row so it adds no height to the dialog.
        const melodyRow = () => {
          if (!ui.melodies) return null;
          const n = Object.keys(ui.melodies.picks()).length;
          const why = 'The tunes go into the G-code when the plate is sliced, so changing them means slicing again.';
          return el('div', { class: 'g-sp-mel', title: why }, Kit.icon('music', 18),
            el('span', { class: 'g-sp-mel-txt' }, el('b', { text: 'Melodies' }),
              el('span', { class: 'g-cap', text: n ? `${n} ${n === 1 ? 'stage tune' : 'stage tunes'} picked` : 'Usual tunes' })),
            el('button', { type: 'button', class: 'g-btn is-text', id: 'sp-melodies', 'aria-label': 'Change melodies', title: why, onclick: () => { done(null); ui.melodies.open(); } }, Kit.icon('edit', 18), 'Change'));
        };
        for (const [k, s] of Object.entries(sw)) s.input.addEventListener('change', () => { st[k] = s.input.checked; render(); });
        const optsCard = el('section', { class: 'g-sp-card', 'aria-label': 'Before the print starts' },
          el('div', { class: 'g-sp-cardhead' }, Kit.icon('gear', 20), el('h3', { text: 'Before the print starts' })),
          el('div', { class: 'g-sp-opts' }, ...Object.values(sw).map((s) => s.row)), swNote);
        const printerCard = el('section', { class: 'g-sp-card', 'aria-label': 'Printer' },
          el('div', { class: 'g-sp-cardhead' }, Kit.icon('printer', 20), el('h3', { text: 'Printer' })),
          printerSel, printerNote, el('span', { class: 'g-cap', text: 'Connection route' }), route);

        // ---------- Banner and actions ----------
        const bannerText = el('span');
        const plan = el('span', { class: 'g-cap g-sp-plan' });
        const bannerEl = el('div', { class: 'g-sp-banner', role: 'status', 'aria-live': 'polite' }, el('span', { class: 'g-sp-banner-ic' }), el('span', { class: 'g-sp-banner-txt' }, bannerText, plan));
        const cancelBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => done(null) }, Kit.icon('x', 18), 'Cancel');
        const queueBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'sp-queue', hidden: true,
          title: 'Hands the plate to the door monitor, which prints it when the printer is free' }, Kit.icon('clock', 18), 'Queue');
        const sendBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'sp-send', 'data-g': 'cta' }, Kit.icon('upload', 18), 'Send');
        const actions = el('div', { class: 'g-dialog-actions g-sp-actions' }, melodyRow(), cancelBtn, queueBtn, sendBtn);

        const form = el('div', { class: 'g-sp-form' },
          el('div', { class: 'g-sp-split' },
            el('div', { class: 'g-sp-col' }, jobCard, mapCard),
            el('div', { class: 'g-sp-col' }, printerCard, optsCard)),
          bannerEl, actions);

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
          if (!printers.length) printerSel.append(el('option', { value: '', text: 'No printer added yet' }));
          for (const p of printers) {
            const line = S.printerLine(p, isOn(p.id));
            printerSel.append(el('option', { value: p.id, text: line.label, selected: p.id === st.printerId }));
          }
          printerSel.disabled = !printers.length;
        }
        printerSel.addEventListener('change', () => { st.printerId = printerSel.value || null; st.picks = null; lastPrinter = st.printerId; render(); });

        function renderJob() {
          const pf = plateFacts();
          const sum = job.sum;
          const seconds = pf ? pf.seconds : sum && sum.seconds;
          const grams = pf ? pf.grams : sum && sum.grams;
          const inkCount = pf ? pf.inks.length : sum && sum.inks ? sum.inks.length : 0;
          jobLine.textContent = [S.baseName(path) + (job.kind === '3mf' ? `, plate ${st.plate}` : ''), [S.fmtTime(seconds), S.fmtGrams(grams)].filter(Boolean).join(', ')].filter(Boolean).join(': ');
          plateRow.textContent = '';
          plateRow.hidden = job.kind !== '3mf' || job.plates.length < 2;
          for (const p of job.plates) {
            plateRow.append(el('button', { type: 'button', 'aria-pressed': String(p.index === st.plate),
              onclick: () => { st.plate = p.index; st.picks = null; render(); } }, `Plate ${p.index}`));
          }
          const four = [
            fact('Print time', S.fmtTime(seconds)),
            fact('Ink', [S.fmtGrams(grams), inkCount ? `${inkCount} ${inkCount === 1 ? 'colour' : 'colours'}` : ''].filter(Boolean).join(', ')),
            fact('File', job.kind === '3mf' ? 'Print project (.3mf)' : 'G-code (.gcode)'),
          ];
          if (pf) four.push(fact('Plate', pf.name || `Plate ${pf.index}`));
          else if (sum && sum.nozzle) four.push(fact('Sliced for', `${sum.nozzle} mm nozzle`));
          facts.replaceChildren(...four);
        }

        function renderMaps() {
          const list = inks();
          const tr = trays();
          mapCard.hidden = job.kind !== '3mf';
          if (job.kind !== '3mf') return;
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
            mapList.append(el('div', { class: 'g-sp-map', role: 'listitem' },
              el('span', { class: 'g-sp-swatch', style: { background: ink.colour || 'var(--field)' } }),
              el('span', { class: 'g-sp-mapname' }, el('b', { text: `Ink ${ink.slot}` }), el('span', { class: 'g-cap', text: [what, S.fmtGrams(ink.grams)].filter(Boolean).join(', ') })),
              sel));
          });
          if (list.length && !shown) mapList.append(el('p', { class: 'g-none', text: 'No Ink on this plate matches the search.' }));
          Kit.enhance(mapList);
          mapNote.textContent = !list.length ? 'This plate names no Ink.'
            : !st.useAms ? 'Use the Ink Dispenser is off, so the outside spool feeds the print.'
            : !tr.length ? (isOn(st.printerId) ? 'This printer reports no Ink Dispenser slots.' : 'Slots show here once the printer is connected.')
            : 'Guessed by Ink type and colour. Change any slot before you send.';
        }

        function render() {
          const p = printer();
          const on = p && isOn(p.id);
          renderJob();
          const line = p ? S.printerLine(p, on) : null;
          const noz = p && p.status && p.status.nozzleDiameter;
          printerNote.textContent = !p ? 'Add a printer on Device first.'
            : !on ? 'Not connected. Send connects first.'
            : `${line.label.replace(/^.*\(/, '').replace(/\)$/, '').replace(/^./, (c) => c.toUpperCase())}${noz ? `, ${noz} mm nozzle` : ''}.`;
          const three = job.kind === '3mf';
          for (const k of ['levelling', 'flowCali', 'timelapse', 'useAms']) sw[k].input.disabled = !three || !st.start;
          swNote.textContent = three ? (st.start ? 'Defaults come from the printer profile. Change them for this print only.' : 'These run only when the print starts.')
            : 'A G-code file runs as it is, so these do not apply. Send a .3mf print project to choose them.';
          renderMaps();
          const b = S.banner({ printer: p, connected: on, kind: job.kind, useAms: three && st.useAms, inks: inks(), picks: st.picks, trays: trays(), nozzleFile: job.sum && job.sum.nozzle, from });
          bannerEl.className = `g-sp-banner is-${b.tone}`;
          bannerEl.querySelector('.g-sp-banner-ic').replaceChildren(Kit.icon(b.tone === 'ok' ? 'check' : 'warn', 18));
          bannerText.textContent = b.text;
          plan.textContent = S.plan({ kind: job.kind, ...st });
          sendBtn.disabled = b.stop;
          queueBtn.hidden = !(ui.doorQueue && ui.doorQueue.available());
          queueBtn.disabled = job.kind !== 'gcode';
          queueBtn.title = job.kind === 'gcode' ? 'Hands the plate to the door monitor, which prints it when the printer is free' : 'The door monitor queue takes G-code files';
        }

        async function send() {
          const p = printer();
          if (!p) return;
          sendBtn.disabled = true;
          if (!isOn(p.id)) {
            bannerText.textContent = `Connecting to ${p.name}`;
            const ok = dev ? await dev.connect(p.id) : false;
            printers = await api.list();
            fillPrinters(); Kit.enhance(printerCard);
            if (!ok) { render(); bannerEl.className = 'g-sp-banner is-danger'; bannerText.textContent = `Could not connect to ${p.name}. Problems has the details.`; return; }
            // Give the printer a moment to report its Ink Dispenser before checking the slots again.
            await new Promise((r) => setTimeout(r, 1200));
            printers = await api.list();
            st.picks = null;
            render();
            if (sendBtn.disabled) return;
          }
          const three = job.kind === '3mf';
          const opts = {
            start: st.start, plate: st.plate, name: st.job,
            levelling: three ? st.levelling : true, flowCali: three && st.flowCali, timelapse: three && st.timelapse,
            useAms: three && st.useAms, amsMapping: three && st.useAms ? S.mappingArray(inks(), st.picks) : undefined,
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
          const r = await api.send(p.id, path, opts);
          onUpload = null;
          if (!r.ok) {
            ui.problems.report('send-failed', { key: p.id, printerId: p.id, name: p.name, file: S.baseName(path), error: r.error });
            sending.hidden = true; form.hidden = false;
            render();
            bannerEl.className = 'g-sp-banner is-danger';
            bannerText.textContent = `${p.name} did not take the file: ${r.error}`;
            return;
          }
          ui.problems.resolve('send-failed', p.id);
          lastPrinter = p.id;
          bar.style.width = '100%';
          sending.hidden = true; sent.hidden = false;
          sentTitle.textContent = `Sent to ${p.name}`;
          sentNote.textContent = `${r.name} is on the printer. ${S.sentNote({ kind: job.kind, ...opts })}`;
          if (st.start) Kit.celebrate();
          sent.querySelector('[data-g="cta"]').focus({ preventScroll: true });
        }
        sendBtn.addEventListener('click', async () => {
          if (from === 'walls-only') {
            const yes = await Kit.confirm({ title: 'Send this plate?', body: 'This G-code comes from the built-in walls-only slicer. It has no printer start sequence and may not print well.', confirmLabel: 'Send anyway' });
            if (!yes) return;
          }
          send();
        });
        queueBtn.addEventListener('click', async () => {
          queueBtn.disabled = true;
          const r = await ui.doorQueue.queue(path, st.plate);
          queueBtn.disabled = false;
          if (!r.ok) { bannerEl.className = 'g-sp-banner is-danger'; bannerText.textContent = r.error; return; }
          form.hidden = true; sent.hidden = false;
          sentTitle.textContent = 'Queued on the door monitor';
          sentNote.textContent = `The door monitor prints it when the printer is free.${r.position ? ` It is number ${r.position} in line.` : ''} You can keep working in Prepare.`;
        });

        fillPrinters();
        render();
        Kit.enhance(printerCard);
        setTimeout(() => { (sendBtn.disabled ? cancelBtn : sendBtn).focus({ preventScroll: true }); box.scrollTop = 0; }, 0);
        return [jobLine, form, sending, sent];
      },
    }).finally(() => { onUpload = null; });
  }

  ui.sendPrint = { open };
  if (ui.addCommand) ui.addCommand({ label: 'Send print job', run: () => open({ path: ui.gcodePath(), from: ui.gcodeFrom ? ui.gcodeFrom() : 'file' }) });
})();

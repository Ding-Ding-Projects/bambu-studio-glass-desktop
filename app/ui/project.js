// Project: what a 3MF project file holds. Cover, description, print profile, plates, the parts list,
// and the files and pictures stored in it. Everything is read from the file; nothing here changes it.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const Match = window.BsgMatch;
  const P = window.BsgProject;
  const root = document.getElementById('ws-project');

  let project = null;
  let cover = null;       // { label, url } of the picture shown large
  let sets = 1;
  let tab = 'plates';   // which panel shows on the right: plates, parts, files or versions
  let pictures = new Map();   // entry name -> data address, loaded when first shown

  const baseName = (p) => String(p).split(/[\\/]/).pop();
  const chip = (text, cls = '') => el('span', { class: `g-chip ${cls}`.trim(), text });
  const dot = (colour) => el('i', { class: 'g-inkdot', style: colour ? { background: colour } : {}, 'aria-hidden': 'true' });
  const fact = (label, ...value) => el('div', { class: 'g-row' }, el('span', { text: label }), el('span', { class: 'g-fact' }, ...value));

  // ---------- Opening ----------
  function load(path) {
    return ui.sessions.open('project', path, () => readProject(path));
  }
  async function readProject(path, { recent = true } = {}) {
    const r = await api.project.read(path);
    if (!r.ok) {
      ui.problems.report('file-unreadable', { key: 'project', name: baseName(path), error: r.error, fileKind: 'project' });
      return false;
    }
    ui.problems.resolve('file-unreadable', 'project', 'Fixed');
    project = r; sets = 1; tab = 'plates'; pictures = new Map(); shapes = null;
    cover = firstCover();
    if (recent) { try { await api.recents.add(path); document.dispatchEvent(new CustomEvent('bsg:recents')); } catch { /* the list is a convenience */ } }
    render();
    return true;
  }
  async function pick() {
    const p = await api.project.pick();
    if (!p) return;
    ui.showWorkspace('project');
    await load(p);
  }

  // ---------- Cover ----------
  function coverChoices() {
    const out = [];
    for (const p of project.plates) if (p.thumb) out.push({ label: P.plateName(p), url: p.thumb });
    for (const f of project.files) if (f.picture) out.push({ label: f.name, entry: f.entry });
    return out;
  }
  function firstCover() { const c = coverChoices()[0]; return c ? { ...c } : null; }
  async function urlOf(choice) {
    if (choice.url) return choice.url;
    if (pictures.has(choice.entry)) return pictures.get(choice.entry);
    const cache = pictures;
    const r = await api.project.picture(project.path, choice.entry);
    if (cache !== pictures) return null;
    if (!r.ok) return null;
    pictures.set(choice.entry, r.url);
    return r.url;
  }
  function coverCard() {
    const big = el('div', { class: 'g-cover' });
    const strip = el('div', { class: 'g-cover-strip', role: 'group', 'aria-label': 'Which picture to show large' });
    const choices = coverChoices();
    const tag = el('span', { class: 'g-cover-tag' }, Kit.icon('spark', 14), el('span', { text: 'Cover' }));
    async function show(c) {
      cover = c;
      const url = await urlOf(c);
      big.textContent = '';
      if (url) big.append(el('img', { src: url, alt: `Picture: ${c.label}` }));
      else big.append(el('div', { class: 'g-cover-none' }, Kit.icon('warn', 28), el('span', { text: 'This picture could not be read.' })));
      big.append(tag);
      tag.lastChild.textContent = c.label;
      for (const b of strip.children) b.setAttribute('aria-pressed', String(b.dataset.label === c.label));
    }
    if (!choices.length) {
      big.append(el('div', { class: 'g-cover-none' }, Kit.icon('cube', 34), el('span', { text: 'No pictures are stored in this project.' })));
      return el('div', { class: 'g-card g-cover-wrap', dataset: { g: 'card' } }, big);
    }
    for (const c of choices) {
      const b = el('button', { type: 'button', class: 'g-cover-pick', title: c.label, 'aria-label': `Show ${c.label}`, 'aria-pressed': 'false', dataset: { label: c.label }, onclick: () => show(c) });
      urlOf(c).then((url) => { if (url) b.prepend(el('img', { src: url, alt: '' })); else b.prepend(Kit.icon('warn', 16)); });
      b.append(el('span', { text: c.label }));
      strip.append(b);
    }
    show(choices.find((c) => cover && c.label === cover.label) || choices[0]);
    return el('div', { class: 'g-card g-cover-wrap', dataset: { g: 'card' } }, big, strip);
  }

  // ---------- Plates ----------
  // A plate with no saved picture is drawn from its own models (main process: plateShapes),
  // read once per project file and kept while the page is open.
  let shapes = null;
  function shapesFor() {
    if (!shapes) shapes = (api.project?.plateShapes ? api.project.plateShapes(project.path) : Promise.resolve(null)).catch(() => null);
    return shapes;
  }
  function drawnPlate(p) {
    const holder = el('span', { class: 'g-plate-nopic' }, Kit.icon('cube', 30), el('small', { text: 'Drawing this plate…' }));
    shapesFor().then((r) => {
      const plate = r && r.ok && r.plates.find((x) => x.index === p.index);
      if (!plate || !plate.tris.length) { holder.lastChild.textContent = plate ? 'This plate is empty' : 'No picture saved for this plate'; return; }
      const W = 480, H = 300;
      const cv = el('canvas', { width: W, height: H, role: 'img', 'aria-label': `Plate ${p.index}, drawn from its models` });
      const g = cv.getContext('2d');
      const [x0, y0, x1, y1] = plate.box;
      const k = Math.min((W - 24) / Math.max(1, x1 - x0), (H - 24) / Math.max(1, y1 - y0));
      const ox = (W - (x1 - x0) * k) / 2 - x0 * k, oy = (H - (y1 - y0) * k) / 2 - y0 * k;
      const t = plate.tris;
      for (let i = 0; i < t.length; i += 7) {
        g.beginPath();
        g.moveTo(t[i] * k + ox, t[i + 1] * k + oy); g.lineTo(t[i + 2] * k + ox, t[i + 3] * k + oy); g.lineTo(t[i + 4] * k + ox, t[i + 5] * k + oy);
        g.closePath();
        // Filling and outlining in the same colour closes the hairline seams between triangles.
        g.fillStyle = g.strokeStyle = `hsl(152 38% ${Math.round(18 + 52 * t[i + 6])}%)`;
        g.fill(); g.stroke();
      }
      holder.replaceWith(cv);
    });
    return holder;
  }
  function platesCard() {
    const count = el('span', { class: 'g-cap', 'aria-live': 'polite' });
    const list = el('div', { class: 'g-plate-list' });
    const search = Kit.search({ label: 'plates', placeholder: 'Search plates', onChange: draw });
    function draw() {
      const m = search.matcher();
      const shown = project.plates.filter((p) => m.test(`${P.plateName(p)} ${p.objects.map((o) => o.name).join(' ')} ${p.inks.map((i) => i.type).join(' ')}`));
      count.textContent = Match.countText(shown.length, project.plates.length);
      list.textContent = '';
      if (!shown.length) { list.append(el('div', { class: 'g-none', text: 'No plate matches this search.' })); return; }
      shown.forEach((p, i) => {
        const card = el('article', { class: 'g-plate-card', dataset: { g: 'tile' }, 'aria-label': P.plateName(p) },
          el('div', { class: 'g-plate-head' },
            el('span', { class: 'g-plate-no', text: String(p.index) }),
            el('div', { class: 'g-plate-title' }, el('strong', { text: P.plateName(p) }), el('small', { text: P.objectsText(p) })),
            p.seconds === null
              ? el('span', { class: 'g-chip is-warn g-plate-time' }, Kit.icon('clock', 14), 'Not sliced')
              : el('span', { class: 'g-chip g-plate-time' }, Kit.icon('clock', 14), P.duration(p.seconds))),
          el('div', { class: 'g-plate-pic' }, p.thumb ? el('img', { src: p.thumb, alt: `Plate ${p.index} from above` }) : drawnPlate(p)),
          el('div', { class: 'g-plate-facts' },
            p.inks.length ? p.inks.map((k) => el('span', { class: 'g-plate-ink' }, dot(k.colour), P.inkText(k))) : el('span', { class: 'g-plate-ink is-none', text: 'No Ink use saved' }),
            p.supportUsed ? chip('Supports') : null,
            el('span', { class: 'g-spacer' }),
            el('button', { type: 'button', class: 'g-btn is-tonal is-small g-plate-open', 'aria-label': `Open plate ${p.index} in Prepare`, onclick: () => toPrepare({ show: p.index }) }, Kit.icon('arrow', 15), 'Open plate')));
        card.style.setProperty('--i', String(i));
        list.append(card);
      });
    }
    draw();
    const card = el('div', { class: 'g-card g-project-panel', id: 'card-project-plates', dataset: { g: 'card', lockable: 'Plates card' } },
      el('div', { class: 'g-panel-head' }, el('h2', { text: 'Plates' }), el('span', { class: 'g-cap', text: P.totalsText(project, 1) }), el('span', { class: 'g-spacer' }), count,
        el('button', { type: 'button', class: 'g-btn is-tonal is-small', id: 'btn-project-addplate', title: 'Opens the project in Prepare with a new empty plate after its own', onclick: () => toPrepare({ addPlate: true }) }, Kit.icon('plus', 16), 'Add a plate')),
      list);
    return { card, search };
  }

  // ---------- Parts list ----------
  function partsCard() {
    const count = el('span', { class: 'g-cap', 'aria-live': 'polite' });
    const body = el('tbody');
    const inkBody = el('tbody');
    const total = el('p', { class: 'g-cap', 'aria-live': 'polite' });
    const search = Kit.search({ label: 'parts', placeholder: 'Search parts', onChange: draw });
    const setsField = el('input', { class: 'g-field g-sets', type: 'number', min: '1', max: '999', step: '1', value: String(sets), 'aria-label': 'Sets to make' });
    const step = (d) => { sets = P.clampSets(sets + d); setsField.value = String(sets); draw(); };
    setsField.addEventListener('input', () => { sets = P.clampSets(setsField.value); draw(); });
    setsField.addEventListener('change', () => { setsField.value = String(sets); });
    function draw() {
      const m = search.matcher();
      const rows = P.partRows(project, sets);
      const shown = rows.filter((r) => m.test(`${r.part} ${r.plate}`));
      count.textContent = Match.countText(shown.length, rows.length);
      body.textContent = '';
      if (!shown.length) body.append(el('tr', {}, el('td', { colSpan: 4, class: 'g-none', text: rows.length ? 'No part matches this search.' : 'No parts are placed on a plate in this project.' })));
      for (const r of shown) body.append(el('tr', {}, el('td', { text: r.part }), el('td', { text: r.plate }), el('td', { class: 'g-num', text: String(r.perSet) }), el('td', { class: 'g-num', text: String(r.total) })));
      const inks = P.inkRows(project, sets);
      inkBody.textContent = '';
      if (!inks.length) inkBody.append(el('tr', {}, el('td', { colSpan: 4, class: 'g-none', text: 'No plate has been sliced, so the Ink needed is not known yet.' })));
      for (const r of inks) inkBody.append(el('tr', {}, el('td', {}, el('span', { class: 'g-inkcell' }, dot(r.colour), r.type)), el('td', { text: r.name || 'Not named in the project' }), el('td', { class: 'g-num', text: P.grams(r.perSet) }), el('td', { class: 'g-num', text: P.grams(r.total) })));
      const t = P.totals(project, sets);
      total.textContent = `${P.plural(t.parts, 'printed piece')} for ${P.plural(sets, 'set')}.${t.known ? ` ${P.duration(t.seconds)} of printing and ${P.grams(t.grams)} of Ink.` : ''}${t.missing && t.known ? ` ${P.plural(t.missing, 'plate')} without an estimate ${t.missing === 1 ? 'is' : 'are'} not counted in the time and Ink.` : ''}`;
    }
    async function copy() {
      try { await navigator.clipboard.writeText(P.csv(project, sets)); Kit.toast(`Copied the parts list for ${P.plural(sets, 'set')} as CSV.`); }
      catch { Kit.toast('The parts list could not be copied.', { error: true }); }
    }
    draw();
    const card = el('div', { class: 'g-card g-project-panel', id: 'card-project-parts', dataset: { g: 'card', lockable: 'Parts list card' } },
      el('div', { class: 'g-panel-head' }, el('h2', { text: 'Bill of materials' }), el('span', { class: 'g-cap', text: 'Printed parts come from the plates, and the Ink comes from the plates that were sliced.' }), el('span', { class: 'g-spacer' }), count),
      el('div', { class: 'g-filterline' },
        el('div', { class: 'g-setsline' }, el('span', { text: 'Sets to make' }),
          el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'One set fewer', title: 'One set fewer', onclick: () => step(-1) }, Kit.icon('min', 18)),
          setsField,
          el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'One set more', title: 'One set more', onclick: () => step(1) }, Kit.icon('plus', 18)))),
      el('table', { class: 'g-table' }, el('thead', {}, el('tr', {}, el('th', { text: 'Part' }), el('th', { text: 'Plate' }), el('th', { class: 'g-num', text: 'Per set' }), el('th', { class: 'g-num', text: 'Total' }))), body),
      el('table', { class: 'g-table' }, el('thead', {}, el('tr', {}, el('th', { text: 'Ink' }), el('th', { text: 'Profile' }), el('th', { class: 'g-num', text: 'Per set' }), el('th', { class: 'g-num', text: 'Total' }))), inkBody),
      total,
      el('div', { class: 'g-ctl' }, el('button', { type: 'button', class: 'g-btn is-tonal', onclick: copy }, Kit.icon('copy', 18), 'Copy as CSV')));
    return { card, search };
  }

  // ---------- Files and pictures ----------
  function filesCard() {
    const count = el('span', { class: 'g-cap', 'aria-live': 'polite' });
    const list = el('div', { class: 'g-col g-files' });
    const search = Kit.search({ label: 'files in the project', placeholder: 'Search files', onChange: draw });
    async function save(f) {
      const r = await api.project.saveFile(project.path, f.entry);
      if (r.ok) Kit.toast(`Saved a copy of ${f.name}.`);
      else if (!r.canceled) Kit.toast(`${f.name} could not be saved: ${r.error}`, { error: true });
    }
    function draw() {
      const m = search.matcher();
      const shown = project.files.filter((f) => m.test(`${f.name} ${f.folder}`));
      count.textContent = project.files.length ? Match.countText(shown.length, project.files.length) : '';
      list.textContent = '';
      if (!project.files.length) { list.append(el('div', { class: 'g-none', text: 'No files or pictures are stored in this project.' })); return; }
      if (!shown.length) { list.append(el('div', { class: 'g-none', text: 'No file matches this search.' })); return; }
      for (const f of shown) {
        list.append(el('div', { class: 'g-filerow' },
          el('span', { class: 'g-file-ic' }, Kit.icon(f.picture ? 'eye' : 'file', 18)),
          el('span', { class: 'g-file-name' }, el('strong', { text: f.name }), el('small', { text: [f.folder || 'Top of the project', P.fileSize(f.size)].join(', ') })),
          f.picture ? el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: () => { cover = { label: f.name, entry: f.entry }; render(); } }, Kit.icon('eye', 18), 'Show as cover') : null,
          el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: () => save(f) }, Kit.icon('download', 18), 'Save a copy')));
      }
    }
    draw();
    const card = el('div', { class: 'g-card g-project-panel', id: 'card-project-files', dataset: { g: 'card', lockable: 'Files and pictures card' } },
      el('div', { class: 'g-panel-head' }, el('h2', { text: 'Files and pictures' }), el('span', { class: 'g-cap', text: 'Stored inside the 3MF, so they travel with the project.' }), el('span', { class: 'g-spacer' }), count),
      list);
    return { card, search };
  }

  // ---------- Into Prepare ----------
  // The plates come into Prepare as they are in the file; show picks the plate to look at after.
  const toPrepare = (opts = {}) => ui.openProjectInPrepare(project.path, { name: project.title, ...opts });

  // ---------- Versions ----------
  // Copies kept in the app's own data folder each time the file is opened with new bytes.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const whenText = (ms) => { const d = new Date(ms); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} at ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  function versionsCard() {
    const count = el('span', { class: 'g-cap', 'aria-live': 'polite' });
    const list = el('div', { class: 'g-ver-list' });
    const search = Kit.search({ label: 'versions', placeholder: 'Search versions', onChange: draw });
    const all = () => project.versions || [];
    async function saveCopy(v, btn) {
      btn.disabled = true;
      try {
        const r = await api.project.saveVersion(project.path, v.n);
        if (r.ok) Kit.toast(`Saved version ${v.n} as ${baseName(r.path)}. The project file stays as it is.`);
        else if (!r.canceled) Kit.toast(r.error || 'That version could not be saved.', { error: true });
      } finally { btn.disabled = false; }
    }
    async function lookAgain(btn) {
      btn.disabled = true;
      try {
        const before = all().length;
        const original = project;
        const r = await api.project.read(project.path);
        if (original !== project) return;
        if (!r.ok) { Kit.toast(r.error || 'The project could not be read again.', { error: true }); return; }
        project = r; shapes = null;
        if (all().length > before) { Kit.toast(`The file has changed, so it is kept as version ${all()[0].n}.`); render(); }
        else Kit.toast(all().length ? `The file is the same as version ${all()[0].n}, so no new version was needed.` : 'No versions are kept for this file.');
      } finally { btn.disabled = false; }
    }
    function draw() {
      const m = search.matcher();
      const shown = all().filter((v) => m.test(`v${v.n} ${v.changes.join(' ')} ${whenText(v.at)} ${v.summary ? v.summary.process : ''}`));
      count.textContent = Match.countText(shown.length, all().length);
      list.textContent = '';
      if (project.versions === null) { list.append(el('div', { class: 'g-none', text: `Versions could not be kept for this file: ${project.versionsError || 'unknown reason'}.` })); return; }
      if (!shown.length) { list.append(el('div', { class: 'g-none', text: all().length ? 'No version matches this search.' : 'No versions kept yet.' })); return; }
      shown.forEach((v, i) => {
        const more = v.changes.length > 1 ? `, ${P.plural(v.changes.length - 1, 'more change')}` : '';
        const row = el('div', { class: `g-ver-row${v.current ? ' is-current' : ''}`, dataset: { g: 'card' }, title: v.changes.join('\n') },
          el('span', { class: 'g-ver-dot', 'aria-hidden': 'true' }),
          el('strong', { class: 'g-ver-tag', text: `v${v.n}` }),
          el('div', { class: 'g-ver-text' }, el('div', { class: 'g-ver-what', text: v.changes[0] + more }), el('div', { class: 'g-cap', text: `${whenText(v.at)}, ${P.fileSize(v.size)}` })),
          v.current ? el('span', { class: 'g-chip g-ver-cur', text: 'Current' }) : null,
          !v.current && v.kept ? el('button', { type: 'button', class: 'g-btn is-tonal is-small g-ver-save', onclick: (e) => saveCopy(v, e.currentTarget) }, Kit.icon('download', 16), 'Save a copy') : null,
          !v.current && !v.kept ? el('span', { class: 'g-cap', text: 'Summary only' }) : null);
        row.style.setProperty('--i', String(i));
        list.append(row);
      });
    }
    draw();
    const card = el('div', { class: 'g-card g-project-panel', id: 'card-project-versions', dataset: { g: 'card', lockable: 'Versions card' } },
      el('div', { class: 'g-panel-head g-ver-head' },
        el('div', { class: 'g-ver-title' }, el('h2', { text: 'Versions' }), el('span', { class: 'g-cap', text: 'A copy is kept on this computer each time the file opens with changes. The file itself is never changed.' })),
        count,
        el('button', { type: 'button', class: 'g-btn is-filled', id: 'btn-project-lookagain', 'data-g': 'cta', onclick: (e) => lookAgain(e.currentTarget) }, Kit.icon('refresh', 18), 'Look for a new version')),
      el('div', { class: 'g-ver-track' }, list));
    return { card, search };
  }

  // ---------- Profile ----------
  function profileCard() {
    const t = P.totals(project, 1);
    return el('div', { class: 'g-card g-project-profile', id: 'card-project-profile', dataset: { g: 'card', lockable: 'Print profile card' } },
      el('div', { class: 'g-profile-head' }, el('span', { class: 'g-eyebrow', text: 'Print profile' }), el('span', { class: 'g-cap', text: 'As saved in the project file' })),
      el('div', { class: 'g-profile-name', title: project.process || '' }, Kit.icon('tune', 18), el('span', { text: project.process || 'No process saved in the project' })),
      fact('Printer', project.printer || 'Not saved in the project'),
      el('div', { class: 'g-row g-row-top' }, el('span', { text: 'Ink' }),
        el('span', { class: 'g-fact g-inklist' }, project.inks.length
          ? project.inks.map((i) => el('span', { class: 'g-inkcell', title: i.name || '' }, dot(i.colour), `${i.slot}. ${i.name || i.type || 'Ink'}`))
          : 'Not saved in the project')),
      fact('Layer height', project.layerHeight ? `${project.layerHeight} mm` : 'Not saved in the project'),
      fact('Print time', t.known ? P.duration(t.seconds) : 'Not sliced'),
      fact('Ink used', t.known ? P.grams(t.grams) : 'Not sliced'),
      el('button', { type: 'button', class: 'g-btn is-filled g-project-open', id: 'btn-project-prepare', 'data-g': 'cta', onclick: () => toPrepare() }, Kit.icon('arrow', 18), 'Open in Prepare'),
      el('button', { type: 'button', class: 'g-btn is-tonal g-project-other', id: 'btn-project-notes', onclick: () => ui.showWorkspace('notes') }, Kit.icon('edit', 18), 'Project notes'),
      el('button', { type: 'button', class: 'g-btn is-tonal g-project-other', onclick: pick }, Kit.icon('folder', 18), 'Open another project'));
  }

  // ---------- Layout ----------
  function emptyState() {
    return el('div', { class: 'g-project' },
      el('div', { class: 'g-empty g-project-empty' },
        el('span', { class: 'g-tile-ic g-float' }, Kit.icon('box', 30)),
        el('h1', { class: 'g-hero', text: 'Open a project' }),
        el('p', { text: 'A 3MF project holds plates, their print profile, and the files and pictures saved with them. Open one to see what is in it, or drop it here.' }),
        el('button', { type: 'button', class: 'g-btn is-filled', id: 'btn-open-project', 'data-g': 'cta', onclick: pick }, Kit.icon('folder', 20), 'Open a project')));
  }

  const TABS = [['plates', 'Plates', 'layers'], ['parts', 'Bill of materials', 'box'], ['files', 'Files and pictures', 'file'], ['versions', 'Versions', 'history']];
  function render() {
    root.textContent = '';
    if (!project) { root.append(emptyState()); return; }
    const p = project;
    const chips = [
      chip(P.plural(p.plates.length, 'plate')),
      p.license ? chip(p.license) : null,
      p.designer ? chip(`By ${p.designer}`) : null,
      ...[...new Set(p.inks.map((i) => i.type).filter(Boolean))].map((t) => chip(t)),
    ];
    const panels = { plates: platesCard(), parts: partsCard(), files: filesCard(), versions: versionsCard() };
    const slot = el('div', { class: 'g-project-find' });
    const seg = el('div', { class: 'g-seg g-project-tabs', role: 'tablist', 'aria-label': 'What to show' });
    const stage = el('div', { class: 'g-project-stage' });
    function showTab(id) {
      tab = id;
      for (const b of seg.children) { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.setAttribute('aria-pressed', String(on)); b.tabIndex = on ? 0 : -1; }
      slot.textContent = ''; slot.append(panels[id].search.el);
      stage.textContent = ''; stage.append(panels[id].card);
      stage.classList.remove('is-in'); void stage.offsetWidth; stage.classList.add('is-in');
    }
    for (const [id, label, icon] of TABS) {
      const count = id === 'plates' ? p.plates.length : id === 'files' ? p.files.length : id === 'versions' && p.versions ? p.versions.length : null;
      seg.append(el('button', { type: 'button', role: 'tab', dataset: { tab: id }, onclick: () => showTab(id) },
        Kit.icon(icon, 16), label, count !== null ? el('small', { class: 'g-tabcount', text: String(count) }) : null));
    }
    seg.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const i = TABS.findIndex(([id]) => id === tab);
      const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0];
      showTab(next); seg.querySelector(`[data-tab="${next}"]`).focus();
    });
    root.append(el('div', { class: 'g-project' },
      el('div', { class: 'g-project-left' },
        coverCard(),
        el('div', { class: 'g-card g-project-about', dataset: { g: 'card' } },
          el('h1', { class: 'g-hero', text: p.title }),
          p.titleFromFile ? el('p', { class: 'g-cap', text: 'The project has no title of its own, so the file name is shown.' }) : null,
          el('p', { class: 'g-project-desc', text: p.description || 'This project has no description.' }),
          el('div', { class: 'g-chips' }, chips),
          p.application ? el('p', { class: 'g-project-made' }, Kit.icon('history', 16), `Written by ${p.application}`) : null,
          el('p', { class: 'g-cap', text: `Saved in ${p.fileName}, ${P.fileSize(p.size)}. Everything on this screen is read from the file, and nothing here changes it.` }),
          p.notes.map((n) => el('p', { class: 'g-cap g-project-note' }, Kit.icon('warn', 16), n))),
        profileCard()),
      el('div', { class: 'g-project-right' },
        el('div', { class: 'g-project-bar' }, seg, slot),
        stage)));
    showTab(tab);
  }

  root.addEventListener('dragover', (e) => { e.preventDefault(); root.classList.add('is-dragging'); });
  root.addEventListener('dragleave', () => root.classList.remove('is-dragging'));
  root.addEventListener('drop', async (e) => {
    e.preventDefault();
    root.classList.remove('is-dragging');
    const file = e.dataTransfer.files[0];
    if (!file) return;
    const r = await api.dropped(file);
    if (r.kind === 'project') await load(r.path);
    else if (r.kind === 'model' || r.kind === 'gcode') await ui.openFile(r.kind, r.path);
    else Kit.toast('Drop a 3MF project file here.', { error: true });
  });

  ui.pickProject = pick;
  ui.openProject = async (p) => { ui.showWorkspace('project'); return load(p); };
  ui.project = () => project;
  ui.projectPage = {
    snapshotProject: () => ({ project, cover, sets, tab, pictures }),
    restoreProject(saved) {
      project = saved?.project || null; shapes = null;
      cover = saved?.cover || null;
      sets = saved?.sets || 1;
      tab = saved?.tab || 'plates';
      pictures = saved?.pictures || new Map();
      render();
    },
  };
  ui.addCommand({ label: 'Open a project', context: true, run: pick });
  render();
})();

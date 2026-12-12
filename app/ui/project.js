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
  const pictures = new Map();   // entry name -> data address, loaded when first shown

  const baseName = (p) => String(p).split(/[\\/]/).pop();
  const chip = (text, cls = '') => el('span', { class: `g-chip ${cls}`.trim(), text });
  const dot = (colour) => el('i', { class: 'g-inkdot', style: colour ? { background: colour } : {}, 'aria-hidden': 'true' });
  const fact = (label, ...value) => el('div', { class: 'g-row' }, el('span', { text: label }), el('span', { class: 'g-fact' }, ...value));

  // ---------- Opening ----------
  async function load(path, { recent = true } = {}) {
    const r = await api.project.read(path);
    if (!r.ok) {
      ui.problems.report('file-unreadable', { key: 'project', name: baseName(path), error: r.error, fileKind: 'project' });
      return false;
    }
    ui.problems.resolve('file-unreadable', 'project', 'Fixed');
    project = r; sets = 1; pictures.clear();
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
    const r = await api.project.picture(project.path, choice.entry);
    if (!r.ok) return null;
    pictures.set(choice.entry, r.url);
    return r.url;
  }
  function coverCard() {
    const big = el('div', { class: 'g-cover' });
    const caption = el('span', { class: 'g-cap' });
    const strip = el('div', { class: 'g-cover-strip', role: 'group', 'aria-label': 'Which picture to show large' });
    const choices = coverChoices();
    async function show(c) {
      cover = c;
      const url = await urlOf(c);
      big.textContent = '';
      if (url) big.append(el('img', { src: url, alt: `Picture: ${c.label}` }));
      else big.append(el('div', { class: 'g-cover-none' }, Kit.icon('warn', 28), el('span', { text: 'This picture could not be read.' })));
      caption.textContent = c.label;
      for (const b of strip.children) b.setAttribute('aria-pressed', String(b.dataset.label === c.label));
    }
    if (!choices.length) {
      big.append(el('div', { class: 'g-cover-none' }, Kit.icon('cube', 34), el('span', { text: 'No pictures are stored in this project.' })));
      return el('div', { class: 'g-cover-wrap' }, big);
    }
    for (const c of choices) {
      const b = el('button', { type: 'button', class: 'g-cover-pick', title: c.label, 'aria-label': `Show ${c.label}`, 'aria-pressed': 'false', dataset: { label: c.label }, onclick: () => show(c) });
      urlOf(c).then((url) => { if (url) b.append(el('img', { src: url, alt: '' })); else b.append(Kit.icon('warn', 18)); });
      strip.append(b);
    }
    show(choices.find((c) => cover && c.label === cover.label) || choices[0]);
    return el('div', { class: 'g-cover-wrap' }, big, el('div', { class: 'g-cover-foot' }, strip, caption));
  }

  // ---------- Plates ----------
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
      for (const p of shown) {
        list.append(el('div', { class: 'g-plate-card', dataset: { g: 'tile' } },
          el('div', { class: 'g-plate-pic' }, p.thumb ? el('img', { src: p.thumb, alt: `Plate ${p.index} from above` }) : Kit.icon('cube', 28), el('span', { class: 'g-plate-no', text: String(p.index) })),
          el('div', { class: 'g-plate-body' },
            el('strong', { text: P.plateName(p) }),
            el('small', { text: P.objectsText(p) }),
            el('div', { class: 'g-plate-facts' },
              chip(p.seconds === null ? 'Not sliced' : P.duration(p.seconds), p.seconds === null ? 'is-warn' : ''),
              p.inks.map((i) => el('span', { class: 'g-chip' }, dot(i.colour), P.inkText(i))),
              p.supportUsed ? chip('Supports') : null))));
      }
    }
    draw();
    return el('div', { class: 'g-card', id: 'card-project-plates', dataset: { g: 'card', lockable: 'Plates card' } },
      el('div', { class: 'g-card-head' }, el('h2', { text: 'Plates' }), el('span', { class: 'g-spacer' }), count),
      el('p', { class: 'g-cap', text: P.totalsText(project, 1) }),
      search.el, list);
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
    return el('div', { class: 'g-card', id: 'card-project-parts', dataset: { g: 'card', lockable: 'Parts list card' } },
      el('div', { class: 'g-card-head' }, el('h2', { text: 'Bill of materials' }), el('span', { class: 'g-spacer' }), count),
      el('p', { class: 'g-cap', text: 'Printed parts come from the plates, and the Ink comes from the plates that were sliced.' }),
      el('div', { class: 'g-filterline' }, search.el,
        el('div', { class: 'g-setsline' }, el('span', { text: 'Sets to make' }),
          el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'One set fewer', title: 'One set fewer', onclick: () => step(-1) }, Kit.icon('min', 18)),
          setsField,
          el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'One set more', title: 'One set more', onclick: () => step(1) }, Kit.icon('plus', 18)))),
      el('table', { class: 'g-table' }, el('thead', {}, el('tr', {}, el('th', { text: 'Part' }), el('th', { text: 'Plate' }), el('th', { class: 'g-num', text: 'Per set' }), el('th', { class: 'g-num', text: 'Total' }))), body),
      el('table', { class: 'g-table' }, el('thead', {}, el('tr', {}, el('th', { text: 'Ink' }), el('th', { text: 'Profile' }), el('th', { class: 'g-num', text: 'Per set' }), el('th', { class: 'g-num', text: 'Total' }))), inkBody),
      total,
      el('div', { class: 'g-ctl' }, el('button', { type: 'button', class: 'g-btn is-tonal', onclick: copy }, Kit.icon('copy', 18), 'Copy as CSV')));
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
          f.picture ? el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: () => { cover = { label: f.name, entry: f.entry }; render(); root.querySelector('.g-project').scrollTo({ top: 0 }); } }, Kit.icon('eye', 18), 'Show') : null,
          el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: () => save(f) }, Kit.icon('download', 18), 'Save a copy')));
      }
    }
    search.el.hidden = project.files.length === 0;
    draw();
    return el('div', { class: 'g-card', id: 'card-project-files', dataset: { g: 'card', lockable: 'Files and pictures card' } },
      el('div', { class: 'g-card-head' }, el('h2', { text: 'Files and pictures' }), el('span', { class: 'g-spacer' }), count),
      el('p', { class: 'g-cap', text: 'Stored inside the 3MF, so they travel with the project.' }),
      search.el, list);
  }

  // ---------- Profile ----------
  function profileCard() {
    const t = P.totals(project, 1);
    return el('div', { class: 'g-card', id: 'card-project-profile', dataset: { g: 'card', lockable: 'Print profile card' } },
      el('div', { class: 'g-card-head' }, el('h2', { text: 'Print profile' })),
      el('p', { class: 'g-cap', text: 'As saved in the project file.' }),
      fact('Printer', project.printer || 'Not saved in the project'),
      fact('Process', project.process || 'Not saved in the project'),
      fact('Layer height', project.layerHeight ? `${project.layerHeight} mm` : 'Not saved in the project'),
      el('div', { class: 'g-row g-row-top' }, el('span', { text: 'Ink' }),
        el('span', { class: 'g-fact g-inklist' }, project.inks.length
          ? project.inks.map((i) => el('span', { class: 'g-inkcell', title: i.name || '' }, dot(i.colour), `${i.slot}. ${i.type || 'Ink'}`))
          : 'Not saved in the project')),
      fact('Print time', t.known ? P.duration(t.seconds) : 'Not sliced'),
      fact('Ink used', t.known ? P.grams(t.grams) : 'Not sliced'));
  }

  // ---------- Layout ----------
  function emptyState() {
    return el('div', { class: 'g-project' },
      el('div', { class: 'g-empty g-project-empty' },
        el('span', { class: 'g-tile-ic g-float' }, Kit.icon('box', 30)),
        el('h1', { class: 'g-hero', text: 'Open a project' }),
        el('p', { text: 'A 3MF project holds plates, their print profile, and the files and pictures saved with them. Open one to see what is in it, or drop it here.' }),
        el('button', { type: 'button', class: 'g-btn is-filled', id: 'btn-open-project', onclick: pick }, Kit.icon('folder', 20), 'Open a project')));
  }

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
    root.append(el('div', { class: 'g-project' },
      el('div', { class: 'g-card g-project-head', dataset: { g: 'card' } },
        coverCard(),
        el('div', { class: 'g-project-about' },
          el('h1', { class: 'g-hero', text: p.title }),
          p.titleFromFile ? el('p', { class: 'g-cap', text: 'The project has no title of its own, so the file name is shown.' }) : null,
          el('p', { class: 'g-project-desc', text: p.description || 'This project has no description.' }),
          el('div', { class: 'g-chips' }, chips),
          el('p', { class: 'g-cap', text: `Saved in ${p.fileName}, ${P.fileSize(p.size)}.${p.application ? ` Written by ${p.application}.` : ''}` }),
          el('p', { class: 'g-cap', text: 'Everything on this screen is read from the project file. Nothing here changes it.' }),
          p.notes.map((n) => el('p', { class: 'g-cap g-project-note' }, Kit.icon('warn', 16), n)),
          el('div', { class: 'g-ctl' }, el('button', { type: 'button', class: 'g-btn is-tonal', onclick: pick }, Kit.icon('folder', 18), 'Open another project')))),
      el('div', { class: 'g-project-cols' },
        el('div', { class: 'g-col' }, platesCard(), partsCard()),
        el('div', { class: 'g-col' }, profileCard(), filesCard()))));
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
  ui.addCommand({ label: 'Open a project', context: true, run: pick });
  render();
})();

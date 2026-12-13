// Change logo: the logo shown inside the app, in the title bar. Seven drawn choices or the user's
// own picture, with fit, zoom, focal point, safe area and background, previewed at every display
// size before it is applied. The installed app icon and the app name are never changed.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const Logo = window.BsgLogo;
  const el = Kit.el;
  const root = document.getElementById('ws-logo');
  const titleLogo = document.querySelector('#titlebar .g-logo');
  const motion = () => document.body.classList.contains('bsg-anim');

  // current: what is saved. draft: what is being edited. upload: the own picture being looked at.
  let current = Logo.clean(ui.prefs().logo);
  let draft = { ...current };
  let ownImage = ui.prefs().logoImage || '';
  let ownName = ui.prefs().logoImageName || '';
  let draftImage = ownImage, draftName = ownName;
  let upload = { state: 'empty' };
  let reading = 0;

  // ---------- Drawing one logo ----------
  // A square of the given size: the background, the rounded or round mask and the drawing inside.
  function mark(v, image, px, { mask = true } = {}) {
    const box = el('span', { class: 'g-lg-mark', 'aria-hidden': 'true' });
    box.style.width = box.style.height = typeof px === 'number' ? `${px}px` : px;
    if (mask) { box.style.borderRadius = Logo.radius(v); box.style.background = Logo.backgroundFill(v); }
    const inner = el('span', { class: 'g-lg-inner' });
    inner.style.transform = Logo.transform(v);
    const p = v.preset === 'own' ? null : Logo.presetById(v.preset);
    if (v.preset === 'own' && image) inner.append(el('img', { src: image, alt: '', draggable: 'false' }));
    else if (p && p.picture) inner.append(el('img', { src: p.picture, alt: '', draggable: 'false' }));
    else if (p) inner.append(svg(p.svg));
    box.append(inner);
    return box;
  }
  // The drawings are fixed strings from lib/logo.js, never text from a file or a page.
  function svg(body) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 48 48');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = body;
    return s;
  }
  const tileMark = (p) => mark({ ...Logo.DEFAULT, preset: p.id, fit: 'fill', bg: 'clear' }, null, 44, { mask: false });

  // ---------- The title bar ----------
  // The app's own picture with nothing changed stays the plain picture the style sheet draws.
  function drawTitle() {
    if (!titleLogo) return;
    titleLogo.textContent = '';
    const plain = Logo.isDefault(current) || (current.preset === 'own' && !ownImage);
    titleLogo.classList.toggle('is-custom', !plain);
    if (!plain) titleLogo.append(mark(current, ownImage, '100%'));
  }

  // ---------- Left: choose a logo ----------
  const find = Kit.search({ label: 'Search logo presets', placeholder: 'Search presets', onChange: () => drawTiles() });
  const tiles = el('div', { class: 'g-lg-tiles', role: 'group', 'aria-label': 'Logo presets' });
  const noPreset = el('p', { class: 'g-cap g-lg-nopreset', text: 'No preset matches this search. Your own image is still below.', hidden: true });
  function drawTiles() {
    const m = find.matcher();
    tiles.textContent = '';
    const shown = [...Logo.PRESETS];
    if (draftImage) shown.push({ id: 'own', name: draftName || 'Your own image', note: 'Your own image' });
    let n = 0;
    for (const p of shown) {
      if (m.error || !m.test(`${p.name} ${p.note || ''}`)) continue;
      const on = draft.preset === p.id;
      const t = el('button', { type: 'button', class: 'g-lg-tile', 'aria-pressed': String(on), 'aria-label': `Use the ${p.name} logo`, title: p.note ? `${p.name}, ${p.note.toLowerCase()}` : p.name,
        onclick: () => { draft.preset = p.id; changed(); } },
      p.id === 'own' ? mark({ ...Logo.DEFAULT, preset: 'own', fit: 'fill' }, draftImage, 44, { mask: false }) : tileMark(p),
      el('span', { class: 'g-lg-tname', text: p.name }));
      t.style.setProperty('--i', n++);
      tiles.append(t);
    }
    noPreset.hidden = n > 0;
  }

  // The drop area for the user's own picture: empty, reading, not used, or ready.
  const picker = el('input', { type: 'file', accept: '.png,.jpg,.jpeg,.webp,.svg,.gif,image/png,image/jpeg,image/webp,image/svg+xml,image/gif', hidden: true });
  picker.addEventListener('change', () => { const f = picker.files && picker.files[0]; picker.value = ''; if (f) read(f); });
  const drop = el('section', { class: 'g-lg-drop', 'aria-label': 'Your own image', dataset: { state: 'empty' } });
  const dropBody = el('div', { class: 'g-lg-dropbody', 'aria-live': 'polite' });
  drop.append(el('div', { class: 'g-lg-drophead' }, el('span', { class: 'g-lg-label', text: 'Your own image' }), el('span', { class: 'g-spacer' }),
    el('span', { class: 'g-cap', text: 'Stays on this computer' })), dropBody, picker);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) read(f);
  });
  const choose = () => picker.click();

  function drawDrop() {
    drop.dataset.state = upload.state;
    drop.classList.remove('g-shake');
    dropBody.textContent = '';
    if (upload.state === 'empty') {
      dropBody.append(
        el('div', { class: 'g-lg-droprow' }, el('span', { class: 'g-lg-bob' }, Kit.icon('upload', 36)),
          el('p', { text: 'Drop a PNG, JPEG, WebP or SVG here, or choose a file. Images are read on this computer and never leave it.' })),
        el('button', { type: 'button', class: 'g-btn is-tonal', id: 'logo-choose', onclick: choose }, Kit.icon('image', 18), 'Choose image'));
    } else if (upload.state === 'loading') {
      dropBody.append(el('strong', { text: `Reading ${upload.name}` }),
        el('span', { class: 'g-cap', text: `${Logo.sizeLabel(upload.bytes)}. Checked for kind, size and animation before it is drawn.` }),
        el('div', { class: 'g-lg-bar' }, el('span', { class: 'g-flow' })),
        el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { reading++; upload = { state: 'empty' }; drawDrop(); } }, Kit.icon('x', 18), 'Cancel'));
    } else if (upload.state === 'bad') {
      dropBody.append(el('div', { class: 'g-lg-badhead' }, Kit.icon('warn', 22), el('strong', { text: upload.title })),
        el('p', { text: upload.reason }),
        el('button', { type: 'button', class: 'g-btn is-tonal', onclick: choose }, Kit.icon('image', 18), 'Choose another image'));
      if (motion()) { void drop.offsetWidth; drop.classList.add('g-shake'); }
    } else if (upload.state === 'ready') {
      dropBody.append(
        el('div', { class: 'g-lg-readyhead' }, mark({ ...Logo.DEFAULT, preset: 'own', fit: 'fill' }, upload.image, 44, { mask: false }),
          el('div', { class: 'g-grow' }, el('strong', { text: `${upload.name} is ready` }),
            el('div', { class: 'g-cap', text: `${upload.w} by ${upload.h} pixels, made into a ${Logo.MASTER} px square. Shown at ${Logo.SIZES[0]} to ${Logo.SIZES[Logo.SIZES.length - 1]} px.` }))),
        upload.lossy ? el('div', { class: 'g-lg-warn' }, Kit.icon('info', 18), el('span', { text: `At ${Logo.SIZES[0]} px fine detail is lost. Check the size row before you apply.` })) : null,
        el('div', { class: 'g-lg-acts' },
          el('button', { type: 'button', class: 'g-btn is-tonal', id: 'logo-use', onclick: () => useUpload() }, Kit.icon('check', 18), 'Use this image'),
          el('button', { type: 'button', class: 'g-btn is-text', onclick: choose }, Kit.icon('refresh', 18), 'Another')));
    }
  }

  // Reads the file in this window: the kind from its bytes, animation refused, then drawn into a
  // square PNG. Nothing leaves the computer.
  async function read(file) {
    const ticket = ++reading;
    upload = { state: 'loading', name: file.name || 'image', bytes: file.size || 0 };
    drawDrop();
    const stale = () => ticket !== reading;
    const fail = (title, reason) => { if (stale()) return; upload = { state: 'bad', title, reason }; drawDrop(); };
    if (file.size > Logo.LIMIT.bytes) { const r = Logo.inspect(new Uint8Array(Logo.LIMIT.bytes + 1), upload.name); return fail(r.title, r.reason); }
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return fail(`${upload.name} was not used`, 'It could not be read. Nothing was applied: your current logo stays.'); }
    if (stale()) return;
    const r = Logo.inspect(bytes, upload.name);
    if (!r.ok) return fail(r.title, r.reason);
    const type = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[r.kind];
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      if (stale()) return;
      const w = img.naturalWidth || 256, h = img.naturalHeight || 256;
      const ok = Logo.sizeOk(w, h);
      if (!ok.ok) return fail(`${upload.name} was not used`, `${ok.reason} Nothing was applied: your current logo stays.`);
      const c = document.createElement('canvas');
      c.width = c.height = Logo.MASTER;
      const g = c.getContext('2d');
      const box = Logo.containRect(w, h);
      g.drawImage(img, box.x, box.y, box.w, box.h);
      const image = c.toDataURL('image/png');
      if (!Logo.imageOk(image)) return fail(`${upload.name} was not used`, 'Even made smaller it is too large to keep. Nothing was applied: your current logo stays.');
      upload = { state: 'ready', name: upload.name.slice(0, Logo.LIMIT.name).replace(/[\u0000-\u001f\u007f<>]/g, ''), w, h, image, lossy: Logo.lossy(detailLoss(c)) };
      drawDrop();
    } catch {
      fail(`${upload.name} was not used`, 'It could not be drawn as a picture. Nothing was applied: your current logo stays.');
    } finally { URL.revokeObjectURL(url); }
  }
  // Draws the master at 16 px and back up to 64 px, and compares that with the master drawn at 64 px.
  function detailLoss(master) {
    const at = (px) => { const c = document.createElement('canvas'); c.width = c.height = px; return c; };
    const small = at(Logo.SIZES[0]), up = at(64), direct = at(64);
    small.getContext('2d').drawImage(master, 0, 0, small.width, small.height);
    const gu = up.getContext('2d'); gu.imageSmoothingEnabled = true; gu.drawImage(small, 0, 0, 64, 64);
    direct.getContext('2d').drawImage(master, 0, 0, 64, 64);
    return Logo.difference(gu.getImageData(0, 0, 64, 64).data, direct.getContext('2d').getImageData(0, 0, 64, 64).data);
  }
  function useUpload() {
    if (upload.state !== 'ready') return;
    draftImage = upload.image; draftName = upload.name;
    draft.preset = 'own';
    if (draft.bg === 'clear' && Logo.isDefault({ ...draft, preset: 'glass' })) draft.fit = 'fill';
    changed();
  }

  const left = el('aside', { class: 'g-glass g-lg-left', dataset: { g: 'panel' } },
    el('div', {}, el('span', { class: 'g-lg-label', text: 'Appearance, app logo' }), el('h2', { text: 'Choose a logo' })),
    find.el, tiles, noPreset, drop);

  // ---------- Middle: edit the draft ----------
  const editTitle = el('h1', { class: 'g-lg-title' });
  const stage = el('div', { class: 'g-lg-stage' });
  const safeRing = el('span', { class: 'g-lg-safe', 'aria-hidden': 'true' });
  const safeChip = el('span', { class: 'g-chip g-lg-safechip', text: 'Safe area' });
  const fitSeg = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Logo fit' });
  const safeSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Show safe area', checked: true });
  safeSw.addEventListener('change', () => drawStage());
  const swatches = el('div', { class: 'g-lg-swatches', role: 'group', 'aria-label': 'Background' });
  const anyColour = el('input', { type: 'color', class: 'g-lg-anycolour', 'aria-label': 'Any background colour', value: '#8bd89b' });
  anyColour.addEventListener('input', () => { draft.bg = anyColour.value.toUpperCase(); changed(); });
  const sliders = el('div', { class: 'g-lg-sliders' });
  const SLIDERS = [['zoom', 'Zoom', 50, 150, (v) => `${v}%`], ['fx', 'Focal point X', -30, 30, (v) => `${v > 0 ? '+' : ''}${v}%`], ['fy', 'Focal point Y', -30, 30, (v) => `${v > 0 ? '+' : ''}${v}%`]];
  const sliderEls = {};
  for (const [key, label, min, max, out] of SLIDERS) {
    const input = el('input', { type: 'range', class: 'g-range', min: String(min), max: String(max), step: '1', 'aria-label': label });
    const shown = el('output', { class: 'g-lg-out' });
    input.addEventListener('input', () => { draft[key] = Math.max(min, Math.min(max, Math.round(Number(input.value)) || 0)); changed(); });
    sliderEls[key] = { input, shown, out };
    sliders.append(el('label', { class: 'g-lg-slider' }, el('span', { class: 'g-lg-slabel', text: label }), input, shown));
  }
  const main = el('section', { class: 'g-glass g-lg-main', dataset: { g: 'panel' } },
    el('div', { class: 'g-lg-head' }, editTitle, el('p', { class: 'g-cap', text: 'Fit, zoom, focal point, safe area and background. Changes stay a draft until you apply.' })),
    el('div', { class: 'g-lg-editrow' },
      el('div', { class: 'g-lg-stagebox' }, stage, safeRing, safeChip),
      el('div', { class: 'g-lg-controls' },
        el('span', { class: 'g-lg-label', text: 'Fit' }), fitSeg,
        el('label', { class: 'g-lg-swrow' }, el('span', { class: 'g-switch' }, safeSw, el('span')), el('b', { text: 'Show safe area' })),
        el('span', { class: 'g-lg-label', text: 'Background' }), swatches,
        el('label', { class: 'g-lg-anyrow' }, Kit.icon('palette', 16), el('span', { text: 'Any colour' }), anyColour))),
    sliders,
    el('div', { class: 'g-grow' }),
    el('p', { class: 'g-cap g-lg-foot', text: 'The default is the app\'s own glass printer. The logo is saved with your settings, and Change logo is in the command palette. The installed app icon and the app name never change.' }));

  function drawStage() {
    stage.textContent = '';
    stage.append(mark(draft, draftImage, 200));
    const on = safeSw.checked;
    safeRing.hidden = safeChip.hidden = !on;
    const p = draft.preset === 'own' ? null : Logo.presetById(draft.preset);
    editTitle.textContent = `Editing ${p ? p.name : (draftName || 'your own image')}`;
  }
  function drawControls() {
    fitSeg.textContent = '';
    for (const f of Logo.FITS) {
      const on = draft.fit === f.id;
      fitSeg.append(el('button', { type: 'button', 'aria-pressed': String(on), onclick: () => { draft.fit = f.id; changed(); } }, on ? Kit.icon('check', 15) : null, f.label));
    }
    swatches.textContent = '';
    for (const b of Logo.BACKGROUNDS) {
      const s = el('button', { type: 'button', class: `g-lg-swatch${b.id === 'clear' ? ' is-clear' : ''}`, 'aria-pressed': String(draft.bg === b.id), 'aria-label': `Background ${b.name}`, title: b.name, onclick: () => { draft.bg = b.id; changed(); } });
      if (b.id !== 'clear') s.style.background = b.fill;
      swatches.append(s);
    }
    const own = /^#/.test(draft.bg);
    anyColour.closest('.g-lg-anyrow')?.classList.toggle('is-on', own);
    if (own) anyColour.value = draft.bg.toLowerCase();
    for (const [key] of SLIDERS) { const s = sliderEls[key]; s.input.value = String(draft[key]); s.shown.textContent = s.out(draft[key]); s.input.style.setProperty('--pct', `${((draft[key] - Number(s.input.min)) / (Number(s.input.max) - Number(s.input.min))) * 100}%`); }
  }

  // ---------- Right: the title bar, every size, apply ----------
  const barLogo = el('span', { class: 'g-lg-barlogo' });
  const barName = el('span', { class: 'g-chip g-lg-barchip' });
  const bar = el('div', { class: 'g-lg-bar-preview' }, barLogo, el('strong', { text: 'Bambu Studio Glass' }), barName);
  const sizes = el('div', { class: 'g-lg-sizes' });
  const sizeNote = el('p', { class: 'g-cap' });
  const resetBtn = el('button', { type: 'button', class: 'g-btn is-text', id: 'logo-reset', onclick: () => resetDraft() }, Kit.icon('undo', 18), 'Reset draft');
  const defaultBtn = el('button', { type: 'button', class: 'g-btn is-text', id: 'logo-default', onclick: () => backToDefault() }, Kit.icon('refresh', 18), 'Back to the app\'s own logo');
  const applyBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'logo-apply', dataset: { g: 'cta' }, onclick: () => apply() }, Kit.icon('check', 18), 'Apply logo');
  const right = el('aside', { class: 'g-glass g-lg-right', dataset: { g: 'panel' } },
    el('span', { class: 'g-lg-label', text: 'In the title bar, current logo' }), bar,
    el('span', { class: 'g-lg-label', text: 'Draft at every display size' }), sizes, sizeNote,
    el('span', { class: 'g-lg-label', text: 'Linked to' }),
    el('div', { class: 'g-lg-links' },
      el('span', { class: 'g-chip' }, Kit.icon('disk', 14), 'Saved with your settings'),
      el('span', { class: 'g-chip' }, Kit.icon('search', 14), 'Command palette: Change logo'),
      el('span', { class: 'g-chip' }, Kit.icon('lock', 14), 'App icon never changes')),
    el('div', { class: 'g-grow' }),
    el('div', { class: 'g-lg-acts' }, defaultBtn),
    el('div', { class: 'g-lg-acts is-main' }, resetBtn, el('span', { class: 'g-spacer' }), applyBtn));

  function drawRight() {
    barLogo.textContent = '';
    const plain = Logo.isDefault(current) || (current.preset === 'own' && !ownImage);
    barLogo.classList.toggle('is-plain', plain);
    if (!plain) barLogo.append(mark(current, ownImage, 26));
    const p = ui.project && ui.project();
    barName.textContent = p && p.path ? p.path.split(/[\\/]/).pop() : 'No model open';
    sizes.textContent = '';
    const lossy = draft.preset === 'own' && upload.state === 'ready' && upload.image === draftImage && upload.lossy;
    for (const px of Logo.SIZES) {
      sizes.append(el('div', { class: 'g-lg-size' }, mark(draft, draftImage, px),
        el('span', { class: `g-lg-sizelabel${lossy && px === Logo.SIZES[0] ? ' is-warn' : ''}`, text: `${px} px` })));
    }
    sizeNote.textContent = draft.preset === 'own'
      ? (lossy ? `${Logo.SIZES[0]} px loses fine detail of ${draftName}. The other sizes keep it.` : `Your own image is kept as a ${Logo.MASTER} px square and drawn smaller for each size.`)
      : 'Preset logos are drawn as vectors and stay sharp at every size.';
    const unchanged = Logo.same(draft, current) && (draft.preset !== 'own' || draftImage === ownImage);
    applyBtn.disabled = unchanged;
    resetBtn.disabled = unchanged;
    defaultBtn.disabled = Logo.isDefault(draft);
  }

  function changed() { drawTiles(); drawStage(); drawControls(); drawRight(); }
  function resetDraft() { draft = { ...current }; draftImage = ownImage; draftName = ownName; changed(); }
  function backToDefault() { draft = { ...Logo.DEFAULT }; changed(); }

  // Saves the draft; the title bar logo zooms in with rings, then a notice says what changed.
  async function apply() {
    const v = { ...draft };
    if (v.preset === 'own') {
      if (!draftImage) return;
      if (draftImage !== ownImage) {
        const a = await ui.setPref('logoImage', draftImage);
        if (!a || !a.ok) return;
        const b = await ui.setPref('logoImageName', draftName);
        if (!b || !b.ok) return;
      }
    }
    const r = await ui.setPref('logo', v);
    if (!r || !r.ok) return;
    const name = Logo.displayName(v, draftName);
    if (motion()) celebrate();
    Kit.toast(`${name} is now the logo inside the app. The installed app icon is unchanged.`);
  }
  function celebrate() {
    for (const target of [titleLogo, barLogo]) {
      if (!target) continue;
      target.classList.remove('is-zoom'); void target.offsetWidth; target.classList.add('is-zoom');
      const ring = el('span', { class: 'g-lg-ring', 'aria-hidden': 'true' });
      const ring2 = el('span', { class: 'g-lg-ring is-late', 'aria-hidden': 'true' });
      target.append(ring, ring2);
      setTimeout(() => { ring.remove(); ring2.remove(); target.classList.remove('is-zoom'); }, 1500);
    }
  }

  root.append(el('div', { class: 'g-lg' }, left, main, right));

  // Saved settings can change from Preferences, the backup or another window: follow them.
  ui.onPrefs((p) => {
    const next = Logo.clean(p.logo);
    const img = p.logoImage || '', nm = p.logoImageName || '';
    const moved = !Logo.same(next, current) || img !== ownImage || nm !== ownName;
    const wasClean = Logo.same(draft, current) && draftImage === ownImage;
    current = next; ownImage = img; ownName = nm;
    if (wasClean) { draft = { ...current }; draftImage = ownImage; draftName = ownName; }
    if (moved) { drawTitle(); changed(); }
  });
  ui.onShow('logo', () => { if (Logo.same(draft, current) && draftImage === ownImage) { draftImage = ownImage; draftName = ownName; } changed(); });
  ui.logoPage = { read, apply, state: () => ({ current, draft, upload: upload.state }) };

  drawDrop();
  drawTitle();
  changed();
})();

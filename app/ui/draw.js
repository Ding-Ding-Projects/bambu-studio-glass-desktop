// Drawing on pictures: seven pens, four shapes and an eraser that takes only the part it touches,
// on a picture you open, paste or drop, a capture of the plate view, or a blank board. Strokes are
// named and listed, Undo and Redo cover every change, and the drawing saves as SVG or as PNG at 1x
// to 3x. Clear takes two keys and a full slide. Pictures and strokes stay in this window.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const D = window.BsgDraw;
  const el = Kit.el;
  const api = window.bsg;
  const root = document.getElementById('ws-draw');
  if (!root || !D) return;

  const BLANK = { w: 1328, h: 812, bg: '#f3f4f9' };
  const MAX_FILE = 40 * 1024 * 1024;
  const MAX_SIDE = 16384;
  const MAX_AREA = 120e6;
  const RAIL = D.PENS.filter((p) => !p.shape);
  const SHAPES = D.PENS.filter((p) => p.shape);
  const SHAPE_ICON = { line: 'ruler', arrow: 'arrow', box: 'box', ring: 'target' };

  const st = {
    strokes: [], picture: null, past: [], future: [],
    pen: 'ballpoint', color: '#4fb3ff', width: 6, opacity: 100, lock: false, tb: 'palette',
    fmt: 'png', scale: 1, renaming: 0, hover: 0, live: null, cursor: null, nextId: 1,
  };
  const pad2 = (n) => String(n).padStart(2, '0');
  const hhmm = () => { const d = new Date(); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const motion = () => document.body.classList.contains('bsg-anim') && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const board = () => (st.picture ? { w: st.picture.w, h: st.picture.h } : { w: BLANK.w, h: BLANK.h });
  const penOf = (id) => D.PEN[id] || D.PEN.ballpoint;
  const nextId = () => st.nextId++;

  // ---------- History ----------
  const snap = () => ({ strokes: st.strokes.slice(), picture: st.picture });
  function remember() { st.past.push(snap()); if (st.past.length > 200) st.past.shift(); st.future = []; }
  function undo() {
    if (!st.past.length) return;
    st.future.push(snap());
    Object.assign(st, st.past.pop());
    drawAll();
  }
  function redo() {
    if (!st.future.length) return;
    st.past.push(snap());
    Object.assign(st, st.future.pop());
    drawAll();
  }

  // ---------- Left rail: pens, eraser, undo and redo ----------
  const penBtns = RAIL.map((p) => el('button', { type: 'button', class: 'g-dr-pen', dataset: { pen: p.id }, 'aria-label': `${p.name}, shortcut ${p.key}`, title: `${p.name} (${p.key})`, onclick: () => setPen(p.id) },
    Kit.icon(p.id === 'eraser' ? 'eraser' : p.id === 'brush' ? 'brush' : 'edit', 20), el('span', { text: p.name }), el('span', { class: 'g-dr-key', text: p.key })));
  const undoBtn = el('button', { type: 'button', class: 'g-ibtn', 'aria-label': 'Undo, Ctrl+Z', title: 'Undo (Ctrl+Z)', onclick: undo }, Kit.icon('undo', 20));
  const redoBtn = el('button', { type: 'button', class: 'g-ibtn g-dr-redo', 'aria-label': 'Redo, Ctrl+Y', title: 'Redo (Ctrl+Y)', onclick: redo }, Kit.icon('undo', 20));
  const histCap = el('span', { class: 'g-cap g-dr-hist' });
  const rail = el('section', { class: 'g-glass g-dr-rail', 'aria-label': 'Pens', dataset: { g: 'panel-l' } }, ...penBtns, el('div', { class: 'g-dr-railgap' }), el('div', { class: 'g-dr-undo' }, undoBtn, redoBtn), histCap);

  // ---------- Stage ----------
  const canvas = el('canvas', { class: 'g-dr-canvas', 'aria-label': 'Drawing board. Draw with the mouse, a pen or a finger.' });
  const ctx = canvas.getContext('2d');
  const swatches = D.COLOURS.map(([name, c]) => {
    const b = el('button', { type: 'button', class: 'g-dr-sw', 'aria-label': name, title: name, onclick: () => { st.color = c; drawTools(); } });
    b.style.setProperty('--c', c);
    return b;
  });
  const anyColour = el('input', { type: 'color', class: 'g-dr-any', 'aria-label': 'Any colour', title: 'Any colour', value: st.color, oninput: (e) => { st.color = e.target.value; drawTools(); } });
  const shapeBtns = SHAPES.map((p) => el('button', { type: 'button', class: 'g-ibtn g-dr-shape', dataset: { pen: p.id }, 'aria-label': `${p.name}, shortcut ${p.key}`, title: `${p.name} (${p.key})`, onclick: () => setPen(p.id) }, Kit.icon(SHAPE_ICON[p.id], 20)));
  const widthIn = el('input', { type: 'range', min: '1', max: '24', value: String(st.width), 'aria-label': 'Stroke width', oninput: (e) => { st.width = Number(e.target.value); drawTools(); } });
  const opIn = el('input', { type: 'range', min: '20', max: '100', value: String(st.opacity), 'aria-label': 'Stroke opacity', oninput: (e) => { st.opacity = Number(e.target.value); drawTools(); } });
  const widthVal = el('b', { class: 'g-dr-val' });
  const opVal = el('b', { class: 'g-dr-val' });
  const palette = el('div', { class: 'g-dr-tbpart' }, ...swatches, anyColour);
  const sliders = el('div', { class: 'g-dr-tbpart' },
    el('label', { class: 'g-dr-slider' }, 'Width', widthIn, widthVal),
    el('label', { class: 'g-dr-slider' }, 'Opacity', opIn, opVal));
  const disc = el('button', { type: 'button', class: 'g-dr-disc', 'aria-label': 'Expand the toolbar', title: 'Expand the toolbar', onclick: () => { st.tb = 'palette'; drawTools(); } }, Kit.icon('palette', 20));
  const shapesPart = el('div', { class: 'g-dr-tbpart g-dr-shapes' }, el('span', { class: 'g-vsep' }), ...shapeBtns);
  const toolbar = el('div', { class: 'g-hud g-dr-tb', role: 'toolbar', 'aria-label': 'Colours, shapes and stroke', dataset: { g: 'hud' } }, palette, sliders, disc, shapesPart);
  const penKey = el('span', { class: 'g-kbd' });
  const penName = el('b');
  const penTip = el('span', { class: 'g-cap' });
  const penHud = el('div', { class: 'g-hud g-dr-penhud', dataset: { g: 'hud' } }, penKey, el('div', { class: 'g-dr-pentext' }, penName, penTip));
  const onCap = el('span', { class: 'g-cap' });
  const srcHud = el('div', { class: 'g-hud g-dr-srchud', dataset: { g: 'hud' } }, Kit.icon('image', 16), onCap);
  const dropHint = el('div', { class: 'g-dr-drop', 'aria-hidden': 'true' }, Kit.icon('upload', 32), el('b', { text: 'Drop a picture to draw on it' }));
  const stage = el('section', { class: 'g-stage g-dr-stage', 'aria-label': 'Drawing board', dataset: { g: 'stage' } }, canvas, toolbar, penHud, srcHud, dropHint);

  // ---------- Right panel ----------
  const count = el('span', { class: 'g-chip' });
  const search = Kit.search({ label: 'Search strokes', placeholder: 'Search strokes', onChange: () => drawList() });
  const list = el('div', { class: 'g-dr-list', role: 'list', 'aria-label': 'Strokes' });
  const fileIn = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { const f = fileIn.files[0]; fileIn.value = ''; if (f) openFile(f); } });
  const pictureRow = el('div', { class: 'g-dr-btnrow g-dr-src' },
    el('button', { type: 'button', class: 'g-btn is-tonal is-small', title: 'Open a picture. You can also paste or drop one.', onclick: () => fileIn.click() }, Kit.icon('folder', 16), 'Picture'),
    el('button', { type: 'button', class: 'g-btn is-tonal is-small', title: 'Capture the plate view', onclick: () => capturePlate() }, Kit.icon('cube', 16), 'Plate view'),
    el('button', { type: 'button', class: 'g-btn is-text is-small', onclick: () => blankBoard() }, 'Blank'));
  const lockIn = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Shift lock', onchange: (e) => { st.lock = e.target.checked; drawTools(); } });
  const lockRow = el('label', { class: 'g-dr-row' }, el('span', { class: 'g-dr-rowtext' }, el('b', { text: 'Shift lock' }), el('span', { class: 'g-cap', text: 'Holds strokes straight, like holding Shift. Default: off' })), el('span', { class: 'g-switch' }, lockIn, el('span')));
  function seg(label, items, get, set) {
    const box = el('div', { class: 'g-seg g-dr-seg', role: 'group', 'aria-label': label });
    for (const [v, t] of items) box.append(el('button', { type: 'button', dataset: { v: String(v) }, onclick: () => { set(v); drawTools(); } }, t));
    return { el: box, draw: () => { for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(get()))); } };
  }
  const tbSeg = seg('Toolbar shape', [['palette', 'Palette'], ['sliders', 'Sliders'], ['disc', 'Disc']], () => st.tb, (v) => { st.tb = v; });
  const fmtSeg = seg('Export format', [['svg', 'SVG'], ['png', 'PNG']], () => st.fmt, (v) => { st.fmt = v; });
  const scSeg = seg('PNG scale', [[1, '1x'], [2, '2x'], [3, '3x']], () => st.scale, (v) => { st.scale = v; });
  const expBtn = el('button', { type: 'button', class: 'g-btn is-filled g-dr-exp', dataset: { g: 'cta' }, onclick: () => exportNow() }, Kit.icon('download', 18), el('span'));
  const clearBtn = el('button', { type: 'button', class: 'g-btn is-tonal is-danger', onclick: () => clearAll() }, Kit.icon('trash', 16), 'Clear');
  const side = el('section', { class: 'g-glass g-dr-side', 'aria-label': 'Strokes and export', dataset: { g: 'panel-r' } },
    el('div', { class: 'g-dr-head' }, el('h2', { text: 'Strokes' }), count),
    search.el, list,
    el('div', { class: 'g-lbl', text: 'Draw on' }), pictureRow, fileIn,
    lockRow,
    el('div', { class: 'g-lbl', text: 'Toolbar shape' }), tbSeg.el,
    el('div', { class: 'g-lbl', text: 'Export what is shown' }), el('div', { class: 'g-dr-btnrow' }, fmtSeg.el, scSeg.el), expBtn,
    el('div', { class: 'g-spacer' }),
    el('div', { class: 'g-lbl g-dr-danger', text: 'Clear every stroke' }),
    el('div', { class: 'g-dr-clearrow' }, el('span', { class: 'g-cap', text: 'Two keys and a full slide. Undo brings them back.' }), clearBtn));

  root.append(rail, stage, side);

  // ---------- Drawing the board ----------
  let view = { s: 1, ox: 0, oy: 0 };
  function fit() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const b = board();
    const s = Math.max(0.05, Math.min((r.width - 64) / b.w, (r.height - 150) / b.h));
    view = { s, ox: (r.width - b.w * s) / 2, oy: 76 + (r.height - 150 - b.h * s) / 2, dpr };
  }
  function strokeLayers(c, s, hover) {
    for (const L of D.layers(s)) {
      c.save();
      c.globalAlpha = L.alpha;
      c.globalCompositeOperation = L.blend === 'multiply' ? 'multiply' : 'source-over';
      c.strokeStyle = L.white ? '#ffffff' : s.color;
      c.lineCap = L.cap; c.lineJoin = 'round';
      if (L.glow) { c.shadowColor = s.color; c.shadowBlur = L.glow * 2; }
      if (hover) { c.shadowColor = '#ffffff'; c.shadowBlur = 14; }
      for (const p of L.parts) {
        c.lineWidth = p.w;
        c.beginPath();
        p.pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
        if (p.closed) c.closePath();
        c.stroke();
      }
      c.restore();
    }
  }
  function paint(c, scale, withLive) {
    const b = board();
    if (st.picture) c.drawImage(st.picture.img, 0, 0, b.w, b.h);
    else { c.fillStyle = BLANK.bg; c.fillRect(0, 0, b.w, b.h); }
    for (const s of D.order(st.strokes)) strokeLayers(c, s, withLive && s.id === st.hover);
    if (withLive && st.live) strokeLayers(c, st.live, false);
  }
  function render() {
    if (root.hidden) return;
    fit();
    const { s, ox, oy, dpr } = view;
    const b = board();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
    ctx.fillStyle = BLANK.bg; ctx.fillRect(ox, oy, b.w * s, b.h * s);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(ox, oy, b.w * s, b.h * s); ctx.clip();
    ctx.translate(ox, oy); ctx.scale(s, s);
    paint(ctx, s, true);
    if (st.cursor && st.pen === 'eraser') {
      ctx.lineWidth = 1.5 / s; ctx.strokeStyle = 'rgba(20,20,30,.7)'; ctx.setLineDash([4 / s, 3 / s]);
      ctx.beginPath(); ctx.arc(st.cursor[0], st.cursor[1], eraserR(), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
  new ResizeObserver(() => render()).observe(canvas);

  // ---------- Pointer ----------
  const eraserR = () => Math.max(4, st.width * penOf('eraser').mult);
  const toBoard = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left - view.ox) / view.s, (e.clientY - r.top - view.oy) / view.s, e.pressure || 0, Math.round(e.timeStamp)];
  };
  let erasing = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const p = toBoard(e);
    if (st.pen === 'eraser') { erasing = false; eraseAt(p); return; }
    st.live = { id: 0, pen: st.pen, color: st.color, width: st.width, opacity: st.opacity / 100, pts: [p, p.slice()], label: '' };
    render();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = toBoard(e);
    st.cursor = p;
    if (st.pen === 'eraser' && e.buttons & 1) { eraseAt(p); return; }
    const L = st.live;
    if (L) {
      if (penOf(L.pen).shape) L.pts[1] = p;
      else {
        const last = L.pts[L.pts.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 1 / view.s) L.pts.push(p);
      }
    }
    render();
  });
  canvas.addEventListener('pointerleave', () => { st.cursor = null; render(); });
  const finish = (e) => {
    if (st.pen === 'eraser') { erasing = false; return; }
    const L = st.live;
    st.live = null;
    if (!L) return;
    let pts = L.pts;
    if (!penOf(L.pen).shape) {
      if (pts.length > 2 && pts[1][0] === pts[0][0] && pts[1][1] === pts[0][1]) pts = [pts[0], ...pts.slice(2)];
      if (st.lock || (e && e.shiftKey)) pts = D.straighten(pts);
    } else if (Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) < 2) { render(); return; }
    remember();
    const s = Object.assign(L, { id: nextId(), pts, label: D.labelFor(st.strokes, L.pen) });
    st.strokes = st.strokes.concat([s]);
    st.fresh = s.id;
    drawAll();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', () => { st.live = null; render(); });
  function eraseAt(p) {
    const out = D.erase(st.strokes, p[0], p[1], eraserR(), nextId);
    if (out !== st.strokes) {
      if (!erasing) { remember(); erasing = true; }
      st.strokes = out;
      drawAll();
    } else render();
  }

  // ---------- Pictures ----------
  function loadPicture(href, name, done) {
    const im = new Image();
    im.onload = () => {
      const big = Math.max(im.naturalWidth, im.naturalHeight);
      if (!big) { Kit.toast(`${name} could not be read as a picture.`, { tone: 'error' }); return; }
      // Very large pictures are drawn at 3000 pixels on the long side, as on the website.
      const f = big > 3000 ? 3000 / big : 1;
      remember();
      st.picture = { href, img: im, name, at: hhmm(), w: Math.max(1, Math.round(im.naturalWidth * f)), h: Math.max(1, Math.round(im.naturalHeight * f)) };
      st.strokes = [];
      st.hover = 0;
      stage.classList.remove('is-new'); void stage.offsetWidth; stage.classList.add('is-new');
      drawAll();
      Kit.toast(`Drawing on ${name}. Undo goes back to the earlier board.`);
      if (done) done();
    };
    im.onerror = () => Kit.toast(`${name} could not be read as a picture.`, { tone: 'error' });
    im.src = href;
  }
  function openFile(f) {
    if (!/^image\//.test(f.type || '')) { Kit.toast(`${f.name} is not a picture, so it was left alone.`, { tone: 'error' }); return; }
    if (f.size > MAX_FILE) { Kit.toast(`${f.name} is over 40 MB, so it was left alone.`, { tone: 'error' }); return; }
    const r = new FileReader();
    r.onload = () => loadPicture(String(r.result), f.name.replace(/\.[^.]+$/, ''));
    r.readAsDataURL(f);
  }
  function capturePlate() {
    const v = ui.plateViewer;
    const ws = document.getElementById('ws-prepare');
    if (!v || !v.plate || !ws) { Kit.toast('Open a model on the plate first, then capture the plate view.', { tone: 'error' }); return; }
    const was = ws.hidden;
    ws.style.visibility = 'hidden'; ws.hidden = false;
    let href = '';
    try { v.draw(); href = v.canvas.toDataURL('image/png'); } catch { href = ''; }
    ws.hidden = was; ws.style.visibility = '';
    if (!href || href.length < 200) { Kit.toast('The plate view could not be captured on this computer.', { tone: 'error' }); return; }
    // The 3D view has a see-through background, so it is laid on the stage colour before drawing.
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 0, c.height);
      grad.addColorStop(0, '#20263a'); grad.addColorStop(1, '#141826');
      g.fillStyle = grad; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(im, 0, 0);
      loadPicture(c.toDataURL('image/png'), 'Plate view');
    };
    im.src = href;
  }
  function blankBoard() {
    if (!st.picture && !st.strokes.length) return;
    remember();
    st.picture = null; st.strokes = []; st.hover = 0;
    drawAll();
    Kit.toast('A blank board. Undo brings back the last one.');
  }
  stage.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); stage.classList.add('is-dragging'); } });
  stage.addEventListener('dragleave', () => stage.classList.remove('is-dragging'));
  stage.addEventListener('drop', (e) => {
    stage.classList.remove('is-dragging');
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault(); e.stopPropagation();
    openFile(f);
  });
  window.addEventListener('paste', (e) => {
    if (root.hidden) return;
    const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type));
    if (f) { e.preventDefault(); openFile(f); }
  });

  // ---------- Keys ----------
  window.addEventListener('keydown', (e) => {
    if (root.hidden || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) && t.type !== 'range' && t.type !== 'checkbox') return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
      return;
    }
    const p = D.PENS.find((x) => x.key.toLowerCase() === k);
    if (p) { e.preventDefault(); setPen(p.id); }
  });

  // ---------- Strokes list ----------
  function rename(s, text) {
    const v = String(text || '').trim().slice(0, 80);
    st.renaming = 0;
    if (v && v !== s.label) { remember(); st.strokes = st.strokes.map((x) => (x.id === s.id ? Object.assign({}, x, { label: v }) : x)); }
    drawAll();
  }
  function remove(s) {
    remember();
    st.strokes = st.strokes.filter((x) => x.id !== s.id);
    if (st.hover === s.id) st.hover = 0;
    Kit.toast(`Removed ${s.label}. Ctrl+Z brings it back.`);
    drawAll();
  }
  function drawList() {
    const m = search.matcher();
    const rows = st.strokes.slice().reverse().filter((s) => m.test(`${s.label} ${penOf(s.pen).name}`));
    count.textContent = `${st.strokes.length} ${st.strokes.length === 1 ? 'stroke' : 'strokes'}`;
    const kids = rows.map((s) => {
      const lab = st.renaming === s.id
        ? el('input', { class: 'g-field g-dr-rename', value: s.label, 'aria-label': `New name for ${s.label}`, 'data-autofocus': true,
          onkeydown: (e) => { if (e.key === 'Enter') rename(s, e.target.value); else if (e.key === 'Escape') { st.renaming = 0; drawList(); } },
          onblur: (e) => { if (st.renaming === s.id) rename(s, e.target.value); } })
        : el('span', { class: 'g-dr-label', text: s.label, title: 'Double-click to rename', ondblclick: () => { st.renaming = s.id; drawList(); } });
      const row = el('div', { class: `g-dr-item${st.fresh === s.id ? ' is-fresh' : ''}`, role: 'listitem',
        onmouseenter: () => { st.hover = s.id; render(); }, onmouseleave: () => { st.hover = 0; render(); } },
      el('span', { class: 'g-dr-dot', style: { background: s.color } }), lab,
      el('span', { class: 'g-cap g-dr-penname', text: penOf(s.pen).name }),
      el('button', { type: 'button', class: 'g-ibtn g-dr-mini', 'aria-label': `Rename ${s.label}`, title: 'Rename', onclick: () => { st.renaming = s.id; drawList(); } }, Kit.icon('edit', 16)),
      el('button', { type: 'button', class: 'g-ibtn g-dr-mini', 'aria-label': `Remove ${s.label}`, title: 'Remove', onclick: () => remove(s) }, Kit.icon('x', 16)));
      return row;
    });
    if (!kids.length) kids.push(el('p', { class: 'g-dr-none', text: st.strokes.length ? 'No stroke matches this search.' : 'Nothing drawn yet. Pick a pen and draw on the board.' }));
    list.replaceChildren(...kids);
    st.fresh = 0;
    const input = list.querySelector('.g-dr-rename');
    if (input) { input.focus(); input.select(); }
  }

  // ---------- Tools ----------
  function setPen(id) {
    st.pen = id;
    drawTools();
    const b = root.querySelector(`[data-pen="${id}"]`);
    if (b && motion()) { b.classList.remove('is-picked'); void b.offsetWidth; b.classList.add('is-picked'); }
  }
  function drawTools() {
    for (const b of root.querySelectorAll('[data-pen]')) b.setAttribute('aria-pressed', String(b.dataset.pen === st.pen));
    for (const [i, b] of swatches.entries()) b.setAttribute('aria-pressed', String(D.COLOURS[i][1] === st.color));
    anyColour.value = st.color;
    toolbar.style.setProperty('--ink', st.color);
    widthIn.value = String(st.width); opIn.value = String(st.opacity);
    widthVal.textContent = String(st.width); opVal.textContent = `${st.opacity}%`;
    palette.hidden = st.tb !== 'palette';
    sliders.hidden = st.tb !== 'sliders';
    disc.hidden = st.tb !== 'disc';
    shapesPart.hidden = st.tb === 'disc';
    toolbar.classList.toggle('is-disc', st.tb === 'disc');
    lockIn.checked = st.lock;
    const p = penOf(st.pen);
    penKey.textContent = p.key;
    penName.textContent = `${p.name} (${p.key})`;
    penTip.textContent = p.tip + (st.lock && !p.shape && p.id !== 'eraser' ? '. Shift lock on.' : '');
    canvas.classList.toggle('is-erasing', st.pen === 'eraser');
    tbSeg.draw(); fmtSeg.draw(); scSeg.draw();
    scSeg.el.hidden = st.fmt !== 'png';
    const b = board();
    expBtn.lastChild.textContent = st.fmt === 'png' ? `Export PNG at ${st.scale}x, ${b.w * st.scale} x ${b.h * st.scale}` : 'Export SVG of what is shown';
    undoBtn.disabled = !st.past.length; redoBtn.disabled = !st.future.length;
    histCap.textContent = `${st.past.length} to undo`;
    onCap.textContent = st.picture ? `Drawing on: ${st.picture.name}, ${st.picture.w} x ${st.picture.h}, opened ${st.picture.at}` : `Drawing on: a blank board, ${BLANK.w} x ${BLANK.h}`;
  }
  function drawAll() { drawTools(); drawList(); render(); }

  // ---------- Export and Clear ----------
  const baseName = () => `${st.picture ? st.picture.name : 'Drawing'} annotated`;
  async function exportNow() {
    const b = board();
    try {
      let r;
      if (st.fmt === 'svg') {
        r = await api.draw.save({ kind: 'svg', name: baseName(), data: D.toSvg(st.strokes, b.w, b.h, st.picture ? { href: st.picture.href, w: b.w, h: b.h } : null, BLANK.bg) });
      } else {
        let sc = st.scale;
        while (sc > 1 && (b.w * sc > MAX_SIDE || b.h * sc > MAX_SIDE || b.w * b.h * sc * sc > MAX_AREA)) sc--;
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(b.w * sc)); c.height = Math.max(1, Math.round(b.h * sc));
        const g = c.getContext('2d');
        g.scale(sc, sc);
        paint(g, sc, false);
        const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
        if (!blob) throw new Error('That drawing is too large for this computer to make a PNG.');
        r = await api.draw.save({ kind: 'png', name: baseName(), data: new Uint8Array(await blob.arrayBuffer()) });
        if (r && r.saved && sc !== st.scale) r.note = ` at ${sc}x, the largest this computer allows`;
      }
      if (r && r.saved) Kit.toast(`Saved ${r.name}${r.note || ''}.`, { tone: 'ok' });
    } catch (err) {
      Kit.toast(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { tone: 'error' });
    }
  }
  async function clearAll() {
    if (!st.strokes.length) { Kit.toast('There are no strokes to clear.'); return; }
    const n = st.strokes.length;
    const ok = await Kit.confirmTwoKey({ title: 'Clear every stroke', body: `${n} ${n === 1 ? 'stroke leaves' : 'strokes leave'} the board. Ctrl+Z brings them back until you close the app.`, confirmLabel: 'clear every stroke' });
    if (!ok) return;
    const go = () => { remember(); st.strokes = []; st.hover = 0; stage.classList.remove('is-wiping'); drawAll(); Kit.toast('All strokes cleared. Ctrl+Z brings them back.'); };
    if (motion()) { stage.classList.add('is-wiping'); setTimeout(go, 520); } else go();
  }

  // ---------- Page ----------
  ui.onShow('draw', (detail) => {
    drawAll();
    if (detail && detail.capture) capturePlate();
  });
  ui.addCommand({ label: 'Draw on a picture', run: () => ui.showWorkspace('draw') });
  ui.addCommand({ label: 'Draw on the plate view', run: () => ui.showWorkspace('draw', { capture: true }) });
  ui.draw = {
    state: () => st,
    setPen, render, drawAll, capturePlate, blankBoard,
    setColour: (c) => { st.color = c; drawTools(); },
    setTb: (v) => { st.tb = v; drawTools(); },
    hover: (i) => { const s = st.strokes[i]; st.hover = s ? s.id : 0; render(); },
    add: (pen, pts, extra = {}) => {
      remember();
      const s = Object.assign({ id: nextId(), pen, color: st.color, width: st.width, opacity: st.opacity / 100, pts: pts.map((p) => [p[0], p[1], p[2] || 0, p[3] || 0]) }, extra);
      s.label = extra.label || D.labelFor(st.strokes, pen);
      st.strokes = st.strokes.concat([s]);
      drawAll();
      return s.id;
    },
    reset: () => { Object.assign(st, { strokes: [], picture: null, past: [], future: [], renaming: 0, hover: 0, live: null, tb: 'palette', lock: false, pen: 'ballpoint', color: '#4fb3ff', width: 6, opacity: 100, fmt: 'png', scale: 1 }); drawAll(); },
  };
  drawTools();
})();

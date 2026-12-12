// The file converter page: converters by kind, with what each is missing; the source, read from
// its bytes and never changed; what to make and where, with what the result loses; and a queue
// that runs on this computer with a storage check before it starts.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const api = window.bsg.convert;
  const root = document.getElementById('ws-convert');

  const st = { cats: [], convs: [], cat: 'models', src: null, conv: '', target: '', where: 'beside', folder: '', plan: null, queue: { paused: false, jobs: [] }, show: 'all', store: null };
  const size = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} bytes`);
  const convOf = (id) => st.convs.find((c) => c.id === id);
  const usable = () => (st.src && st.src.converters ? st.src.converters : []);
  const canRun = (c) => usable().some((u) => u.id === c.id);

  // ---------- Left: converters ----------
  const find = Kit.search({ label: 'Search formats and tools', placeholder: 'Search formats and tools', onChange: () => drawLeft() });
  const catList = el('div', { class: 'g-cv-cats', role: 'listbox', 'aria-label': 'Kinds of file' });
  const convHead = el('div', { class: 'g-cv-lbl' });
  const convList = el('div', { class: 'g-cv-convs' });
  const left = el('section', { class: 'g-glass g-cv-left', dataset: { g: 'panel' } },
    el('h2', { text: 'Converters' }), el('p', { class: 'g-cap', text: 'Every format runs on this computer. Grey rows name what is missing.' }),
    find.el, catList, convHead, convList);

  function drawLeft() {
    const m = find.matcher();
    catList.textContent = '';
    for (const cat of st.cats) {
      const all = st.convs.filter((c) => c.cat === cat.id);
      const ready = all.filter((c) => !c.missing).length;
      const hit = m.empty || m.test(cat.label) || all.some((c) => m.test(c.label));
      if (!hit) continue;
      const on = cat.id === st.cat;
      catList.append(el('button', { type: 'button', role: 'option', 'aria-selected': String(on), class: `g-cv-cat${on ? ' is-on' : ''}`, onclick: () => { st.cat = cat.id; drawLeft(); } },
        el('span', { class: `g-cv-dot ${ready === all.length ? 'is-ok' : ready ? 'is-part' : 'is-none'}` }),
        el('b', { text: cat.label }), el('span', { class: 'g-cv-count', text: `${ready} of ${all.length} ready` })));
    }
    const cat = st.cats.find((c) => c.id === st.cat);
    convHead.textContent = cat ? `${cat.label} converters` : '';
    convList.textContent = '';
    for (const c of st.convs.filter((x) => x.cat === st.cat && (m.empty || m.test(x.label) || m.test(cat.label)))) {
      const runs = !c.missing && canRun(c);
      const row = el(runs ? 'button' : 'div', { class: `g-cv-conv${c.missing ? ' is-missing' : ''}${c.id === st.conv ? ' is-on' : ''}`, type: runs ? 'button' : undefined, title: runs ? 'Use this converter' : c.missing ? c.missing : st.src ? `Cannot read a ${st.src.label}` : 'Pick a file first',
        onclick: runs ? () => useConv(c.id) : undefined },
      el('div', { class: 'g-grow' }, el('b', { text: c.label }), c.missing ? el('span', { class: 'g-cap', text: c.missing }) : null),
      el('span', { class: `g-cv-state ${c.missing ? 'is-warn' : 'is-ok'}`, text: c.missing ? 'Missing library' : 'Ready' }));
      convList.append(row);
    }
  }

  // ---------- Centre: source ----------
  const srcTile = el('div', { class: 'g-cv-tile' }, el('div', { class: 'g-cv-glyph' }, Kit.icon('cube', 54)));
  const srcName = el('h1');
  const srcMeta = el('p', { class: 'g-cap g-cv-meta' });
  const srcChips = el('div', { class: 'g-cv-chips' });
  const pickBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => pick() }, Kit.icon('folder', 16), 'Pick a file');
  const srcCard = el('section', { class: 'g-glass g-cv-src', dataset: { g: 'panel' } }, srcTile,
    el('div', { class: 'g-grow g-cv-srct' }, el('span', { class: 'g-cv-lbl', text: 'Source, never changed' }), srcName, srcMeta, srcChips,
      el('p', { class: 'g-cap g-cv-why', text: 'Type comes from the file bytes, not its name.' })), pickBtn);

  function drawSource() {
    const s = st.src;
    srcCard.classList.toggle('is-empty', !s);
    srcName.textContent = s ? s.name : 'Drop a file here';
    srcMeta.textContent = s ? `\u2066${s.path}, ${size(s.size)}\u2069` : 'Or pick one. It is only read, never changed or moved.';
    srcMeta.title = s ? s.path : '';
    srcMeta.classList.toggle('g-cv-meta', !!s);
    srcChips.textContent = '';
    if (s) srcChips.append(el('span', { class: 'g-cv-chip' }, Kit.icon('target', 14), `Detected from the first ${s.size < 4096 ? `${s.size} bytes` : '4 KB'}`), el('span', { class: 'g-cv-chip is-strong' }, s.why), el('span', { class: 'g-cv-chip' }, s.label));
    pickBtn.replaceChildren(Kit.icon('folder', 16), s ? 'Another file' : 'Pick a file');
    const icon = !s ? 'upload' : /3mf|stl|obj|ply/.test(s.type) ? 'cube' : /png|jpeg|gif|bmp|webp|svg/.test(s.type) ? 'palette' : /zip|gzip|7z|rar/.test(s.type) ? 'box' : /json|csv|xlsx|xml/.test(s.type) ? 'grid' : /video|mp3|wav|ogg|flac/.test(s.type) ? 'play' : 'file';
    srcTile.firstChild.replaceChildren(Kit.icon(icon, 54));
  }

  // ---------- Centre: convert to ----------
  const tgtSel = el('select', { 'aria-label': 'What to make' });
  tgtSel.addEventListener('change', () => { st.target = tgtSel.value; drawConvert(); });
  const whereSeg = el('div', { class: 'g-seg g-cv-seg', role: 'group', 'aria-label': 'Where the result goes' },
    el('button', { type: 'button', dataset: { v: 'beside' }, onclick: () => { st.where = 'beside'; drawConvert(); } }, Kit.icon('check', 16), 'Beside the source'),
    el('button', { type: 'button', dataset: { v: 'folder' }, onclick: () => chooseFolder() }, Kit.icon('check', 16), 'Choose a folder'));
  const lossy = el('div', { class: 'g-cv-lossy', role: 'note' });
  const outCard = el('div', { class: 'g-cv-out' });
  const moreBtn = el('button', { type: 'button', class: 'g-cv-more', 'aria-label': 'More', title: 'More', onclick: () => more() }, Kit.icon('more', 20));
  const goBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => start() }, Kit.icon('refresh', 16), 'Convert');
  const convCard = el('section', { class: 'g-glass g-cv-conv-card', dataset: { g: 'panel' } },
    el('div', { class: 'g-cv-row' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Convert to' }), el('p', { class: 'g-cap', text: 'Converters with a missing library stay visible but cannot run.' })), moreBtn),
    el('div', { class: 'g-cv-row' }, el('div', { class: 'g-cv-tgt' }, tgtSel), whereSeg),
    lossy, outCard,
    el('div', { class: 'g-cv-check' }, el('div', { class: 'g-grow' }, el('b', { text: 'Reopen and check the output' }),
      el('span', { class: 'g-cap', text: 'The written file is opened again and compared with the source.' }),
      el('span', { class: 'g-cap g-cv-small', text: 'Part of every converter, always on' })), el('span', { class: 'g-cv-chip is-strong', text: 'Always on' })),
    el('div', { class: 'g-spacer' }),
    el('div', { class: 'g-cv-foot' }, el('p', { class: 'g-cap g-grow', text: 'Writes to a temporary file first, then swaps it in. An existing file is never replaced.' }), goBtn));
  Kit.dropdown(tgtSel);

  function targets() {
    const c = convOf(st.conv);
    const u = usable().find((x) => x.id === st.conv);
    return c && u ? c.targets.filter((t) => u.targets.includes(t.id)) : [];
  }
  async function drawConvert() {
    const ts = targets();
    tgtSel.textContent = '';
    if (!ts.length) tgtSel.append(el('option', { value: '', text: st.src ? 'Pick a converter on the left' : 'Pick a file first' }));
    for (const t of ts) tgtSel.append(el('option', { value: t.id, text: t.label }));
    if (!ts.some((t) => t.id === st.target)) st.target = ts[0] ? ts[0].id : '';
    tgtSel.disabled = !ts.length;
    tgtSel.value = st.target;
    for (const b of whereSeg.children) { const on = b.dataset.v === st.where; b.setAttribute('aria-pressed', String(on)); b.firstChild.style.display = on ? '' : 'none'; }
    whereSeg.lastChild.lastChild.textContent = st.where === 'folder' && st.folder ? st.folder.split(/[\\/]/).pop() : 'Choose a folder';
    whereSeg.lastChild.lastChild.title = st.folder || '';
    const t = ts.find((x) => x.id === st.target);
    lossy.textContent = '';
    lossy.hidden = !(t && t.lossy);
    if (t && t.lossy) lossy.append(Kit.icon('info', 20), el('div', {}, el('b', { text: t.lossy[0] }), el('span', { class: 'g-cap', text: t.lossy[1] })));
    goBtn.disabled = !t;
    goBtn.replaceChildren(Kit.icon('refresh', 16), t ? `Convert to ${shortOf(t)}` : 'Convert');
    st.plan = t ? await api.plan(st.src.path, st.conv, st.target, st.where === 'folder' ? st.folder : '') : null;
    outCard.textContent = '';
    outCard.hidden = !st.plan;
    if (st.plan) outCard.append(Kit.icon(t.folder ? 'folder' : 'file', 20), el('div', { class: 'g-grow' }, el('b', { text: st.plan.name }),
      el('span', { class: 'g-cap', text: st.plan.clash ? `${st.plan.clash} already exists, so a new name is used. Nothing is overwritten.` : `${t.folder ? 'A new folder' : 'A new file'} in ${st.plan.dir}. Nothing is overwritten.` })));
    drawStorage();
  }
  const shortOf = (t) => t.label.split(',')[0].replace(/^Text$/, 'text').replace(/^Lines end in /, '');

  // ---------- Right: queue ----------
  const pauseBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => api.pause(!st.queue.paused) });
  const qCap = el('p', { class: 'g-cap' });
  const qFind = Kit.search({ label: 'Search the queue', placeholder: 'Search the queue', onChange: () => drawQueue() });
  const showSeg = el('div', { class: 'g-seg g-cv-seg is-wide', role: 'group', 'aria-label': 'Which jobs' },
    ...[['all', 'All'], ['open', 'Open'], ['done', 'Done']].map(([v, t]) => el('button', { type: 'button', dataset: { v }, onclick: () => { st.show = v; drawQueue(); } }, Kit.icon('check', 16), t)));
  const qList = el('div', { class: 'g-cv-jobs', 'aria-live': 'polite' });
  const qEmpty = el('p', { class: 'g-cap g-cv-none' });
  const clearBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => api.clear() }, Kit.icon('trash', 16), 'Clear finished');
  const queue = el('section', { class: 'g-glass g-cv-queue', dataset: { g: 'panel-r' } },
    el('div', { class: 'g-cv-row' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Queue' }), qCap), pauseBtn),
    qFind.el, showSeg, qList, qEmpty, clearBtn);
  const STATE = { waiting: ['Waiting', ''], running: ['Running', 'is-run'], done: ['Done', 'is-ok'], failed: ['Failed', 'is-bad'], cancelled: ['Cancelled', ''] };
  function drawQueue() {
    const q = st.queue;
    const running = q.jobs.filter((j) => j.state === 'running').length;
    qCap.textContent = `${q.jobs.length} ${q.jobs.length === 1 ? 'file' : 'files'}, ${running} running${q.paused ? ', paused' : ''}`;
    pauseBtn.replaceChildren(Kit.icon(q.paused ? 'play' : 'pause', 16), q.paused ? 'Resume' : 'Pause');
    for (const b of showSeg.children) { const on = b.dataset.v === st.show; b.setAttribute('aria-pressed', String(on)); b.firstChild.style.display = on ? '' : 'none'; }
    const m = qFind.matcher();
    const open = (j) => j.state === 'waiting' || j.state === 'running';
    const shown = q.jobs.filter((j) => (st.show === 'all' || (st.show === 'open') === open(j)) && (m.empty || m.test(`${j.name} ${j.converter} ${j.to} ${j.outName}`))).reverse();
    qList.textContent = '';
    shown.forEach((j, i) => {
      const [word, cls] = STATE[j.state] || ['', ''];
      const pct = j.state === 'done' ? 100 : j.total ? Math.round((j.done / j.total) * 100) : 0;
      const act = (icon, label, fn) => el('button', { type: 'button', class: 'g-cv-jbtn', 'aria-label': `${label}: ${j.name}`, title: label, onclick: fn }, Kit.icon(icon, 16));
      qList.append(el('div', { class: `g-cv-job ${cls}`, style: { animationDelay: `${Math.min(i, 8) * 0.05}s` } },
        el('div', { class: 'g-cv-row' }, el('b', { class: 'g-grow', text: j.name }),
          j.state === 'done' ? act('folder', 'Show in folder', () => api.show(j.id)) : null,
          open(j) ? act('x', 'Cancel', () => api.cancel(j.id)) : null,
          el('span', { class: `g-cv-jstate ${cls}`, text: word })),
        el('span', { class: 'g-cap', text: j.state === 'done' ? `${j.outName}: ${j.note}` : j.state === 'failed' ? j.error : `${j.to}, to ${j.outName}` }),
        j.state === 'done' && j.check ? el('span', { class: 'g-cap g-cv-ok' }, Kit.icon('check', 14), j.check) : null,
        el('div', { class: `g-progress g-cv-bar${j.state === 'running' ? ' is-busy' : ''}` }, el('div', { style: { width: `${pct}%` } }))));
    });
    qEmpty.hidden = shown.length > 0;
    qEmpty.textContent = q.jobs.length ? 'Nothing here matches.' : 'Nothing queued yet. Pick a file and press Convert.';
    clearBtn.hidden = !q.jobs.some((j) => !open(j));
  }

  // ---------- Right: storage ----------
  const stoText = el('p', { class: 'g-cap' });
  const stoBar = el('div', { class: 'g-cv-sbar' }, el('div', { class: 'is-used' }), el('div', { class: 'is-queue' }));
  const stoNums = el('div', { class: 'g-cv-snums' });
  const stoCard = el('section', { class: 'g-glass g-cv-store', dataset: { g: 'panel-r' } },
    el('div', { class: 'g-cv-row' }, Kit.icon('target', 20), el('h3', { text: 'Storage check before starting' })), stoText, stoBar, stoNums,
    el('p', { class: 'g-cap', text: 'Gzip, Base64 and hex stream in small parts. The others read files of up to 512 MB.' }));
  async function drawStorage() {
    const dir = st.plan ? st.plan.dir : st.src ? st.src.dir : '';
    const s = await api.storage(dir);
    st.store = s;
    const pend = st.plan && st.src ? st.src.size : 0;
    const need = s.need + pend;
    const usedPct = s.total ? ((s.total - s.free) / s.total) * 100 : 0;
    const qPct = s.total ? (need / s.total) * 100 : 0;
    stoText.textContent = s.total ? `The queue needs about ${size(need)} on ${dir || 'this disk'}. ${size(s.free)} is free.` : 'The free room on this disk could not be read.';
    stoBar.firstChild.style.width = `${usedPct.toFixed(1)}%`;
    stoBar.lastChild.style.width = `${Math.max(qPct ? 0.6 : 0, qPct).toFixed(1)}%`;
    stoCard.classList.toggle('is-short', s.total > 0 && need > s.free);
    stoNums.replaceChildren(...[el('span', { text: `Used ${Math.round(usedPct)}%` }), el('b', { text: `This queue ${qPct < 0.1 && qPct > 0 ? 'under 0.1' : qPct.toFixed(1)}%` }),
      s.total && need > s.free ? el('span', { class: 'g-cv-warn', text: 'Not enough room' }) : null].filter(Boolean));
  }

  root.append(el('div', { class: 'g-cv' }, left, el('div', { class: 'g-cv-mid' }, srcCard, convCard), el('div', { class: 'g-cv-right' }, queue, stoCard)));

  // ---------- Actions ----------
  function useConv(id) {
    st.conv = id;
    const c = convOf(id);
    if (c) st.cat = c.cat;
    drawLeft(); drawConvert();
  }
  async function setSource(s) {
    if (!s) return;
    if (s.error) { Kit.toast(s.error, { error: true }); return; }
    st.src = s;
    // The first converter that is not a general one (zip, gzip, Base64, hex) suits the file best.
    const best = s.converters.find((c) => !['zip-pack', 'gzip', 'b64', 'hex'].includes(c.id)) || s.converters[0];
    st.conv = best ? best.id : '';
    st.target = '';
    const c = convOf(st.conv);
    if (c) st.cat = c.cat;
    drawSource(); drawLeft(); drawConvert();
  }
  async function pick() { setSource(await api.pick()); }
  async function chooseFolder() {
    const f = await api.folder();
    if (f) { st.folder = f; st.where = 'folder'; } else if (!st.folder) st.where = 'beside';
    drawConvert();
  }
  async function start() {
    if (!st.src || !st.target) return;
    if (st.store && st.store.total && st.store.need + st.src.size > st.store.free) { Kit.toast('There is not enough free room on that disk for this queue.', { error: true }); return; }
    const r = await api.add(st.src.path, st.conv, st.target, st.where === 'folder' ? st.folder : '');
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    Kit.toast(`Queued: ${r.job.outName}`);
    if (document.body.classList.contains('bsg-anim')) { goBtn.classList.remove('is-sent'); void goBtn.offsetWidth; goBtn.classList.add('is-sent'); }
    drawConvert();
  }
  function more() {
    Kit.dialog({ title: 'File converter', body: [el('p', { text: 'Clear the finished jobs from the queue, or pick another file. Finished files stay where they were written.' })],
      actions: [{ label: 'Cancel', value: null }, { label: 'Clear finished', value: 'clear', icon: 'trash' }, { label: 'Pick another file', value: 'pick', kind: 'filled', icon: 'folder' }] })
      .then((v) => { if (v === 'clear') api.clear(); else if (v === 'pick') pick(); });
  }
  for (const t of [srcCard, root]) {
    t.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); srcCard.classList.add('is-over'); } });
    t.addEventListener('dragleave', (e) => { if (e.target === srcCard) srcCard.classList.remove('is-over'); });
    t.addEventListener('drop', async (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault(); e.stopPropagation();
      srcCard.classList.remove('is-over');
      setSource(await api.dropped(e.dataTransfer.files[0]));
    });
  }
  api.onQueue((q) => { st.queue = q; drawQueue(); if (q.jobs.some((j) => j.state === 'done')) drawStorage(); });

  (async () => {
    const cat = await api.catalog();
    st.cats = cat.categories;
    st.convs = cat.converters;
    st.queue = await api.list();
    drawLeft(); drawSource(); drawConvert(); drawQueue();
  })();

  ui.convert = { state: () => st, setSource, useConv, start, pick, set(over) { Object.assign(st, over); drawLeft(); drawConvert(); drawQueue(); } };
  ui.addCommand({ label: 'File converter', run: () => ui.showWorkspace('convert') });
})();

// The slice service's web page: drop models, watch them slice, download the sliced files.
// It talks to the same service calls the desktop app uses when it slices here.
// Built on the desktop app's interface kit (Kit, BsgMatch) so it looks and behaves the same.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const K = window.Kit, L = window.SliceLogic, Match = window.BsgMatch;
  const $ = (id) => document.getElementById(id);
  const KEY_STORE = 'bsg-slice-key', THEME_STORE = 'bsg-slice-theme', PICK_STORE = 'bsg-slice-picks';

  const store = {
    get(box, k) { try { return box.getItem(k); } catch { return null; } },
    set(box, k, v) { try { if (v === null) box.removeItem(k); else box.setItem(k, v); } catch { /* storage is off: carry on without it */ } },
  };

  let key = store.get(sessionStorage, KEY_STORE) || '';
  let info = null;          // what the service says about itself
  let jobs = [];            // slices as the service lists them
  let sending = [];         // models still on their way to the service
  let fresh = new Set();    // slices that finished since the page was opened
  let matcher = Match.makeMatcher('');
  let pollTimer = 0, sendCount = 0, asking = false;

  // ---------- Icons on every button ----------
  const ICON_FOR = {
    'Choose files': 'upload', 'Download all': 'download', 'Download shown': 'download', Download: 'download',
    'Try again': 'undo', Remove: 'trash', Cancel: 'x', Dismiss: 'x', Unlock: 'lock', 'Keep it': 'undo',
  };
  function decorate(root) {
    for (const b of root.querySelectorAll('button')) {
      if (b.querySelector('svg')) continue;
      const label = b.textContent.trim();
      if (!label) continue;   // icon-only buttons get their icon where they are made
      const name = ICON_FOR[label] || (b.closest('.g-rx-strip') ? 'plus' : b.closest('.g-opts') ? null : 'chev');
      if (!name) continue;
      b.prepend(K.icon(name, b.closest('.g-rx-strip') ? 12 : 18));
    }
  }
  new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) decorate(n.matches('button') ? n.parentNode : n); })
    .observe(document.body, { childList: true, subtree: true });

  // ---------- Talking to the service ----------
  class ServiceError extends Error {
    constructor(status, code, message) { super(message); this.status = status; this.code = code; }
  }
  async function api(method, path) {
    let res;
    try { res = await fetch(path, { method, headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' }); }
    catch { throw new ServiceError(0, 'unreachable', 'The slice service cannot be reached.'); }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok === false) throw new ServiceError(res.status, (data && data.code) || 'failed', (data && data.error) || `The slice service answered ${res.status}.`);
    return data;
  }
  // No more than three notes on screen at once: the oldest makes room.
  function note(text, options) {
    const t = K.toast(text, options);
    const box = t.parentNode;
    while (box && box.children.length > 3) box.firstElementChild.remove();
    return t;
  }
  // Every failure of a call lands here. A wrong key asks for the key again, once.
  function failed(e) {
    if (e && e.status === 401) { askKey('The access key is not accepted any more.'); return; }
    note(String((e && e.message) || e), { error: true });
  }

  // ---------- The access key ----------
  async function askKey(message) {
    if (asking) return;
    asking = true;
    clearTimeout(pollTimer);
    for (;;) {
      let input;
      await K.dialog({
        title: 'Enter the access key', dismissValue: null,
        body: (done) => {
          input = K.el('input', { type: 'password', class: 'g-field', 'aria-label': 'Access key', placeholder: 'Access key', autocomplete: 'off', spellcheck: 'false', dataset: { autofocus: '1' } });
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done('go'); });
          return K.el('div', { class: 's-key' },
            K.el('p', { text: 'This slice service is locked. Whoever runs it has the key: it is in the file named access-key in the service\'s data folder.' }),
            input,
            message ? K.el('div', { class: 's-key-error', role: 'alert', text: message }) : null,
            K.el('p', { class: 'g-cap', text: 'The key stays in this browser tab only and is forgotten when the tab closes.' }));
        },
        actions: [{ label: 'Unlock', value: 'go', kind: 'filled', cta: true }],
      });
      const typed = input.value.trim();
      if (!typed) { message = 'Type the access key first.'; continue; }
      key = typed;
      try { info = await api('GET', 'v1/info'); } catch (e) { message = e.status === 401 ? 'That is not the right key.' : e.message; key = ''; continue; }
      store.set(sessionStorage, KEY_STORE, key);
      break;
    }
    asking = false;
    opened();
  }

  // ---------- Header ----------
  function setTheme(theme) {
    document.body.dataset.theme = theme;
    store.set(localStorage, THEME_STORE, theme);
    const b = $('s-theme');
    b.replaceChildren(K.icon(theme === 'dark' ? 'sun' : 'moon'));
    b.setAttribute('aria-label', theme === 'dark' ? 'Switch to the light look' : 'Switch to the dark look');
    b.title = b.getAttribute('aria-label');
  }
  function showHeader(queue) {
    const e = $('s-engine');
    e.classList.toggle('is-ok', !!(info && info.engine));
    e.classList.toggle('is-danger', !!(info && !info.engine));
    e.lastElementChild.textContent = !info ? 'Engine' : info.engine ? `Engine ${info.engine.version}` : 'The engine is not answering';
    e.title = info && info.engineError ? info.engineError : 'The slicing engine in this service';
    const q = queue || (info && info.queue);
    $('s-queue').replaceChildren(K.icon('layers', 16), K.el('span', { text: q ? (q.slicing || q.waiting ? `${q.slicing} slicing, ${q.waiting} waiting` : 'Idle') : 'Queue' }));
  }

  // ---------- Presets ----------
  const picks = (() => { try { return JSON.parse(store.get(localStorage, PICK_STORE) || '{}') || {}; } catch { return {}; } })();
  const names = (list) => (Array.isArray(list) ? list : []).map((x) => (typeof x === 'string' ? x : x && x.name)).filter(Boolean);
  function fill(select, list, wanted) {
    select.replaceChildren(...list.map((n) => K.el('option', { value: n, text: n })));
    select.disabled = !list.length;
    if (list.includes(wanted)) select.value = wanted; else if (list.length) select.value = list[0];
  }
  async function loadPrinters() {
    const r = await api('GET', 'v1/profiles');
    const list = names(r.printers);
    fill($('s-printer'), list, list.includes(picks.printer) ? picks.printer : (list.includes('Bambu Lab A1 0.4 nozzle') ? 'Bambu Lab A1 0.4 nozzle' : list[0]));
    await loadPresets(true);
  }
  async function loadPresets(first) {
    const printer = $('s-printer').value;
    if (!printer) return;
    const r = await api('GET', `v1/profiles?printer=${encodeURIComponent(printer)}`);
    const keep = first && picks.printer === printer;
    fill($('s-process'), names(r.processes), keep ? picks.process : r.default_process);
    fill($('s-ink'), names(r.filaments), keep ? picks.ink : r.default_filament);
    remember();
  }
  function remember() {
    picks.printer = $('s-printer').value; picks.process = $('s-process').value; picks.ink = $('s-ink').value;
    store.set(localStorage, PICK_STORE, JSON.stringify(picks));
  }

  // ---------- Sending models ----------
  function shake() {
    const d = $('s-drop');
    d.classList.remove('is-shake'); void d.offsetWidth; d.classList.add('is-shake');
  }
  function sendFiles(files) {
    const exts = (info && info.models) || ['.stl', '.obj'];
    const max = ((info && info.maxMb) || 256) * 1048576;
    let refused = 0;
    for (const file of files) {
      if (!L.modelAllowed(file.name, exts)) { refused++; note(`${file.name} was not taken: only ${exts.join(' and ')} models can be sliced.`, { error: true }); continue; }
      if (file.size > max) { refused++; note(`${file.name} was not taken: it is larger than ${L.fmtBytes(max)}.`, { error: true }); continue; }
      if (file.size === 0) { refused++; note(`${file.name} was not taken: the file is empty.`, { error: true }); continue; }
      sendOne(file);
    }
    if (refused) shake();
    render();
  }
  function sendOne(file) {
    const entry = { id: `sending-${++sendCount}`, name: file.name, state: 'sending', percent: 0, created: Date.now(), modelBytes: file.size, printer: $('s-printer').value, process: $('s-process').value, inks: [$('s-ink').value] };
    const xhr = new XMLHttpRequest();
    entry.stop = () => xhr.abort();
    const gone = () => { sending = sending.filter((s) => s !== entry); };
    xhr.open('POST', 'v1/jobs');
    xhr.setRequestHeader('Authorization', `Bearer ${key}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Bsg-Job', L.encodeJob({ name: file.name, printer: entry.printer, process: entry.process, inks: entry.inks.filter(Boolean) }));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) { entry.percent = (e.loaded / e.total) * 100; render(); } };
    xhr.onload = () => {
      gone();
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* not an answer from the service */ }
      if (xhr.status === 201 && data && data.job) { jobs = [data.job, ...jobs.filter((j) => j.id !== data.job.id)]; poll(); }
      else if (xhr.status === 401) askKey('The access key is not accepted any more.');
      else { shake(); note(`${file.name} was not taken: ${(data && data.error) || `the slice service answered ${xhr.status}.`}`, { error: true }); }
      render();
    };
    xhr.onerror = () => { gone(); shake(); note(`${file.name} did not reach the slice service. Nothing was sliced.`, { error: true, action: { label: 'Try again', run: () => sendFiles([file]) } }); render(); };
    xhr.onabort = () => { gone(); note(`${file.name} was not sent.`, { tone: 'warn' }); render(); };
    sending.push(entry);
    xhr.send(file);
  }

  // ---------- Downloading ----------
  async function sha256Hex(blob) {
    if (!(window.crypto && window.crypto.subtle)) return null;   // only offered on https and on this computer
    const digest = await window.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function download(job, quiet) {
    let res;
    try { res = await fetch(`v1/jobs/${job.id}/gcode`, { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' }); }
    catch { throw new ServiceError(0, 'unreachable', `${job.gcodeName} could not be downloaded: the slice service cannot be reached.`); }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ServiceError(res.status, (data && data.code) || 'failed', `${job.gcodeName} could not be downloaded: ${(data && data.error) || `the slice service answered ${res.status}.`}`);
    }
    const blob = await res.blob();
    const want = res.headers.get('X-Bsg-Sha256') || job.sha256;
    const got = await sha256Hex(blob);
    // A file that arrived damaged or cut short is never handed over as a sliced file.
    if (blob.size !== job.gcodeBytes || (got && want && got !== want)) throw new ServiceError(0, 'damaged', `${job.gcodeName} arrived damaged, so it was not saved. Download it again.`);
    const url = URL.createObjectURL(blob);
    const a = K.el('a', { href: url, download: job.gcodeName, hidden: true });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (!quiet) note(`${job.gcodeName} was downloaded${got ? ' and checked' : ''}.`);
  }
  async function downloadAll() {
    const list = shownDone().filter((j) => j.state === 'done');
    if (!list.length) { note('There is no sliced file to download.', { tone: 'warn' }); return; }
    const b = $('s-all');
    b.disabled = true;
    let done = 0;
    try {
      for (const job of list) { await download(job, true); done++; await new Promise((r) => setTimeout(r, 250)); }
      note(`${done} sliced ${done === 1 ? 'file was' : 'files were'} downloaded.`);
    } catch (e) { failed(e); }
    b.disabled = false;
  }

  // ---------- Lists ----------
  const shownDone = () => L.splitJobs(jobs).done.filter((j) => matcher.test(L.jobText(j)));

  function ibtn(icon, label, run) {
    return K.el('button', { type: 'button', class: 'g-ibtn', 'aria-label': label, title: label, onclick: run }, K.icon(icon, 18));
  }
  function btn(label, icon, kind, run, cta) {
    const b = K.el('button', { type: 'button', class: `g-btn is-${kind} is-small`, onclick: run }, K.icon(icon, 18), K.el('span', { text: label }));
    if (cta) b.dataset.g = 'cta';
    return b;
  }
  const guard = (fn) => async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await fn(); } catch (err) { failed(err); }
    b.disabled = false;
  };

  function nowRow(job) {
    const li = K.el('li', { class: 's-item', dataset: { id: job.id } });
    const tile = K.el('span', { class: 's-tile' });
    const name = K.el('strong'), words = K.el('span', { class: 'g-cap' });
    const bar = K.el('div'), prog = K.el('div', { class: 'g-progress is-busy', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, bar);
    li.append(tile, K.el('div', { class: 's-text' }, name, words, prog),
      ibtn('x', `Stop ${job.name}`, guard(async () => {
        if (job.stop) { job.stop(); return; }
        await api('DELETE', `v1/jobs/${job.id}`);
        jobs = jobs.filter((j) => j.id !== job.id);
        note(`${job.name} was stopped and removed.`, { tone: 'warn' });
        render();
      })));
    li.update = (j) => {
      const icon = j.state === 'sending' ? 'upload' : j.state === 'waiting' ? 'clock' : 'layers';
      if (tile.dataset.icon !== icon) { tile.dataset.icon = icon; tile.replaceChildren(K.icon(icon, 22)); }
      name.textContent = j.name; name.title = j.name;
      words.textContent = `${L.stateWords(j)}, ${L.fmtBytes(j.modelBytes)}`;
      const pct = j.state === 'waiting' ? 0 : Math.max(2, Math.min(100, Math.round(j.percent || 0)));
      bar.style.width = `${pct}%`;
      prog.setAttribute('aria-valuenow', String(pct));
      prog.setAttribute('aria-label', `${j.name}: ${L.stateWords(j)}`);
    };
    return li;
  }

  function doneRow(job) {
    const ok = job.state === 'done';
    const li = K.el('li', { class: `s-item${ok ? '' : ' is-failed'}${fresh.has(job.id) ? ' is-new' : ''}`, dataset: { id: job.id, state: job.state } });
    const title = ok ? job.gcodeName : job.name;
    const line1 = K.el('span', { class: 'g-cap' }), line2 = K.el('span', { class: 'g-cap' });
    li.append(K.el('span', { class: 's-tile' }, K.icon(ok ? 'file' : 'warn', 22)),
      K.el('div', { class: 's-text' }, K.el('strong', { text: title, title }), line1, line2),
      ok ? btn('Download', 'download', 'filled', guard(() => download(job)), true)
        : btn('Try again', 'undo', 'tonal', guard(async () => { const r = await api('POST', `v1/jobs/${job.id}/retry`); jobs = jobs.map((j) => (j.id === job.id ? r.job : j)); render(); poll(); })),
      ibtn('trash', `Remove ${title}`, guard(async () => {
        const yes = await K.confirm({ title: `Remove ${title}?`, body: ok ? 'The sliced file is deleted from the slice service. A copy you already downloaded stays where it is.' : 'The model and what went wrong are deleted from the slice service.', confirmLabel: 'Remove', cancelLabel: 'Keep it', danger: true });
        if (!yes) return;
        await api('DELETE', `v1/jobs/${job.id}`);
        jobs = jobs.filter((j) => j.id !== job.id);
        render();
      })));
    li.update = (j) => {
      const when = L.fmtAgo(j.finished || j.created, Date.now());
      line1.textContent = ok ? [L.resultLine(j.result), L.fmtBytes(j.gcodeBytes), when].filter(Boolean).join(' · ') : `${j.error || 'The model could not be sliced.'}`;
      line1.title = line1.textContent;
      line2.textContent = [j.printer, j.process, (j.inks || []).join(', '), ok ? '' : when].filter(Boolean).join(' · ');
      line2.title = line2.textContent;
    };
    return li;
  }

  // Rows are kept and updated in place, so a list that is looked at every second does not flicker.
  function sync(list, items, make) {
    const want = new Map(items.map((i) => [i.id, i]));
    for (const n of [...list.children]) {
      const item = want.get(n.dataset.id);
      if (!item || (n.dataset.state !== undefined && n.dataset.state !== item.state)) n.remove();
    }
    const have = new Map([...list.children].map((n) => [n.dataset.id, n]));
    let at = list.firstElementChild;
    for (const item of items) {
      let row = have.get(item.id);
      if (!row) {
        row = make(item);
        row.classList.add('is-in');
        row.addEventListener('animationend', (e) => { if (e.target === row) row.classList.remove('is-in', 'is-new'); });
      }
      row.update(item);
      if (row !== at) list.insertBefore(row, at); else at = at.nextElementSibling;
    }
  }

  function render() {
    const split = L.splitJobs([...sending, ...jobs]);
    sync($('s-now-list'), split.now, nowRow);
    $('s-now-count').textContent = String(split.now.length);
    $('s-now-none').hidden = split.now.length > 0;
    const shown = split.done.filter((j) => matcher.test(L.jobText(j)));
    sync($('s-done-list'), shown, doneRow);
    $('s-done-count').textContent = split.done.length ? Match.countText(shown.length, split.done.length) : '';
    $('s-done-none').hidden = split.done.length > 0;
    $('s-done-nomatch').hidden = !(split.done.length > 0 && shown.length === 0);
    const all = $('s-all');
    all.hidden = !split.done.some((j) => j.state === 'done');
    all.lastElementChild.textContent = matcher.empty ? 'Download all' : 'Download shown';
  }

  // ---------- Looking at the service ----------
  let looking = false, lookAgain = false;
  async function poll() {
    clearTimeout(pollTimer);
    if (asking || !key) return;
    if (looking) { lookAgain = true; return; }
    looking = true;
    try {
      const r = await api('GET', 'v1/jobs');
      const finished = L.newlySliced(jobs, r.jobs);
      const before = jobs;
      jobs = r.jobs;
      for (const id of finished) {
        fresh.add(id);
        const job = jobs.find((j) => j.id === id);
        note(`${job.gcodeName} is sliced.`, { ms: 6000, action: { label: 'Download', run: () => download(job).catch(failed) } });
      }
      if (finished.length) K.celebrate();
      for (const j of jobs) {
        const was = before.find((b) => b.id === j.id);
        if (j.state === 'failed' && was && was.state !== 'failed') note(`${j.name} could not be sliced: ${j.error || 'the engine stopped.'}`, { error: true, ms: 9000 });
      }
      showHeader(r.queue);
      render();
    } catch (e) {
      if (e.status === 401) { looking = false; failed(e); return; }
      const q = $('s-queue');
      q.replaceChildren(K.icon('warn', 16), K.el('span', { text: 'Not reachable, trying again' }));
    }
    looking = false;
    if (lookAgain) { lookAgain = false; poll(); return; }
    const busy = jobs.some(L.isBusy) || sending.length > 0;
    pollTimer = setTimeout(poll, document.hidden ? 15000 : busy ? 1000 : 5000);
  }

  // ---------- Start ----------
  async function opened() {
    showHeader();
    $('s-keep').textContent = `Sliced files stay here for ${info.keepHours} ${info.keepHours === 1 ? 'hour' : 'hours'}, then they are deleted.`;
    $('s-drop-note').textContent = `${(info.models || []).join(' and ')} files, up to ${info.maxMb} MB each`;
    $('s-files').setAttribute('accept', (info.models || []).join(','));
    poll();
    try { await loadPrinters(); } catch (e) { failed(e); }
  }

  function wire() {
    decorate(document.body);
    $('s-drop-ic').append(K.icon('upload', 30));
    $('s-lock').append(K.icon('lock'));
    $('s-done-none').prepend(K.icon('layers', 40));
    $('s-done-nomatch').prepend(K.icon('search', 40));
    setTheme(store.get(localStorage, THEME_STORE) === 'light' ? 'light' : 'dark');
    $('s-theme').addEventListener('click', () => setTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark'));
    $('s-lock').addEventListener('click', () => {
      key = ''; info = null; jobs = []; fresh = new Set();
      for (const s of sending.slice()) s.stop();
      store.set(sessionStorage, KEY_STORE, null);
      render(); showHeader();
      askKey('The key was forgotten on this browser. Type it again to carry on.');
    });

    const search = K.search({ label: 'Search sliced files', placeholder: 'Search sliced files by name, printer or Ink', onChange: (m) => { matcher = m; render(); } });
    $('s-search').append(search.el);
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) { e.preventDefault(); search.focus(); }
    });

    K.enhance($('s-printer').closest('section'));
    $('s-printer').addEventListener('change', () => loadPresets(false).catch(failed));
    $('s-process').addEventListener('change', remember);
    $('s-ink').addEventListener('change', remember);

    const files = $('s-files'), drop = $('s-drop');
    $('s-choose').addEventListener('click', () => files.click());
    files.addEventListener('change', () => { sendFiles([...files.files]); files.value = ''; });
    $('s-all').addEventListener('click', downloadAll);

    // The whole window takes a drop, so a model let go beside the card is not opened by the browser instead.
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; drop.classList.add('is-over'); $('s-drop-title').textContent = 'Let go to slice'; });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    const calm = () => { depth = 0; drop.classList.remove('is-over'); $('s-drop-title').textContent = 'Drop models here'; };
    window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) calm(); });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); calm();
      if (!key || asking) return;
      sendFiles([...e.dataTransfer.files]);
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    render();
  }

  async function start() {
    wire();
    if (!key) { askKey(''); return; }
    try { info = await api('GET', 'v1/info'); } catch (e) {
      if (e.status === 401) { key = ''; store.set(sessionStorage, KEY_STORE, null); askKey('The saved key is not accepted any more.'); return; }
      failed(e); info = { keepHours: 24, maxMb: 256, models: ['.stl', '.obj'], engine: null, engineError: e.message };
    }
    opened();
  }
  start();
})();

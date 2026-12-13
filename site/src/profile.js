/* Where this website keeps its data: this browser's own storage, or a profile folder chosen with
   the browser's folder picker and kept as a Git repository (src/profile-core.js), plus the save
   folder that the Tools pages write into. Runs on every page, so a change made on any page is
   committed to the folder; the Settings page holds the controls.
   SPDX-License-Identifier: AGPL-3.0-only */
(function () {
  'use strict';
  const B = window.BSG;
  const C = window.BSG_PROFILE_CORE;
  if (!B || !C) return;
  const { $, $$, icon, esc, toast } = B;

  // ------------------------------------------------------------ what this browser remembers
  const KEY = 'bsg-profile';
  const DEF = { mode: 'browser', name: '', secrets: false, last: '', at: 0, snap: '', saveName: '', remote: false, host: 'github', addr: '' };
  const load = () => { let s = {}; try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { s = {}; } return { ...DEF, ...s, mode: s.mode === 'folder' ? 'folder' : 'browser', secrets: s.secrets === true, remote: s.remote === true, host: ['github', 'gitlab', 'other'].includes(s.host) ? s.host : 'github' }; };
  let st = load();
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* storage full or blocked */ } };
  const canPick = () => typeof window.showDirectoryPicker === 'function' && window.isSecureContext !== false;
  const hash = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };

  // Folder handles live in IndexedDB, the one place a browser keeps them between visits.
  const DB = 'bsg-profile';
  const idb = (mode, fn) => new Promise((ok, no) => {
    let req;
    try { req = indexedDB.open(DB, 1); } catch (e) { no(e); return; }
    req.onupgradeneeded = () => req.result.createObjectStore('h');
    req.onerror = () => no(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('h', mode);
      const r = fn(tx.objectStore('h'));
      tx.oncomplete = () => { db.close(); ok(r && 'result' in r ? r.result : undefined); };
      tx.onerror = () => { db.close(); no(tx.error); };
    };
  });
  const getHandle = (k) => idb('readonly', (s) => s.get(k)).catch(() => null);
  const putHandle = (k, h) => idb('readwrite', (s) => (h ? s.put(h, k) : s.delete(k))).catch(() => null);
  const perm = async (h, ask) => {
    if (!h) return 'none';
    try {
      const o = { mode: 'readwrite' };
      let p = h.queryPermission ? await h.queryPermission(o) : 'granted';
      if (p !== 'granted' && ask && h.requestPermission) p = await h.requestPermission(o);
      return p;
    } catch { return 'denied'; }
  };

  // ------------------------------------------------------------ keeping the folder up to date
  let dir = null; // the connected profile folder
  let pending = ''; // 'reconnect' or 'conflict' while the folder waits on the person
  let lastJson = '';
  const listeners = new Set();
  const emit = () => { for (const f of listeners) { try { f(); } catch { /* a drawing error stays local */ } } };
  const entries = () => { const o = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o.push([k, localStorage.getItem(k)]); } return o; };
  const files = () => C.snapshot(entries(), { secrets: st.secrets });
  const locked = (fn) => (navigator.locks && navigator.locks.request ? navigator.locks.request('bsg-profile-folder', fn) : fn());

  async function saveNow(opts = {}) {
    if (!dir || pending) return null;
    const f = files();
    const j = JSON.stringify(f);
    if (j === lastJson && !opts.force && !opts.message) return null;
    return locked(async () => {
      await C.writeWorkTree(dir, f);
      const r = await C.commit(dir, f, opts.message ? { message: opts.message, allowEmpty: !!opts.allowEmpty } : {});
      lastJson = j;
      st = load();
      st.snap = hash(j);
      if (r.sha) { st.last = r.sha; st.at = Date.now(); }
      keep();
      if (r.sha) emit();
      return r;
    });
  }
  let timer = 0;
  const startLoop = () => {
    clearInterval(timer);
    timer = setInterval(() => { saveNow().catch(fail); }, 4000);
  };
  const stopLoop = () => { clearInterval(timer); timer = 0; };
  function fail(e) {
    stopLoop();
    pending = 'reconnect';
    dir = null;
    emit();
    if (!sessionStorage.getItem('bsg-profile-warned')) {
      sessionStorage.setItem('bsg-profile-warned', '1');
      toast(`The profile folder could not be written to (${String(e && e.message || e).slice(0, 80)}). Your settings stay in this browser; Settings has Reconnect.`, { kind: 'warn' });
    }
  }
  /** Puts files from the folder (or a commit) into this browser's storage. */
  function apply(fileMap, keepSecrets) {
    const next = new Map(C.restore(fileMap));
    for (const [k] of entries()) {
      if (C.skipKey(k)) continue;
      if (keepSecrets && C.SECRET.includes(k) && !next.has(k)) continue;
      if (!next.has(k)) localStorage.removeItem(k);
    }
    for (const [k, v] of next) localStorage.setItem(k, v);
  }
  async function connect(h, how = {}) {
    dir = h;
    pending = '';
    const head = await C.headSha(dir);
    const mine = JSON.stringify(files());
    const changedHere = !!st.snap && hash(mine) !== st.snap;
    if (head && st.last && head !== st.last) {
      // The folder moved on without this browser: another browser, or a change made by hand.
      if (changedHere && !how.folderWins) { pending = 'conflict'; emit(); return 'conflict'; }
      apply(await C.readWorkTree(dir), true);
      lastJson = JSON.stringify(files());
      st = load(); st.last = head; st.snap = hash(lastJson); keep();
      sessionStorage.setItem('bsg-profile-loaded', dir.name);
      location.reload();
      return 'loaded';
    }
    lastJson = '';
    await saveNow();
    startLoop();
    emit();
    return 'live';
  }
  async function resume() {
    st = load();
    if (st.mode !== 'folder') return;
    const h = await getHandle('profile');
    if (!h) { st.mode = 'browser'; keep(); emit(); return; }
    if ((await perm(h, false)) !== 'granted') { dir = null; pending = 'reconnect'; emit(); return; }
    try { await connect(h); } catch (e) { fail(e); }
  }
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow().catch(() => {}); });
  addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    const was = st.mode;
    st = load();
    if (was === 'folder' && st.mode !== 'folder') { stopLoop(); dir = null; pending = ''; }
    else if (was !== 'folder' && st.mode === 'folder') resume();
    emit();
  });

  // ------------------------------------------------------------ moving, copying, starting fresh
  const pause = (ms) => new Promise((r) => setTimeout(r, B.moving && B.moving() ? ms : 0));
  /**
   * Runs one of the three ways into a folder. step(i, state, sub) is told about each step.
   * simulate: true walks the same steps without writing anything and fails at the check.
   */
  async function useFolder(h, mode = 'move', step = () => {}, simulate = false) {
    const f = files();
    const n = Object.keys(f).length;
    const S = mode === 'fresh'
      ? ['Check the folder', 'Keep the old settings in history', 'Create an empty profile', 'Verify files and history', 'Switch to the folder']
      : ['Check the folder', `${mode === 'copy' ? 'Copy' : 'Move'} ${n} files`, 'Record them in the history', 'Verify files and history', mode === 'copy' ? 'Leave this browser in charge' : 'Switch to the folder'];
    let i = 0;
    const go = async (sub) => { step(i, 'ok', sub); i++; if (i < S.length) step(i, 'run', ''); await pause(380); };
    const stop = (sub) => { step(i, 'bad', sub); for (let j = i + 1; j < S.length; j++) step(j, 'skip', 'Not started'); return { ok: false, steps: S, at: i, why: sub }; };
    step(0, 'run', '');
    if (simulate) {
      await go(h ? `${h.name}: checks pass` : 'A sample folder: checks pass');
      await go(`${n} files, in memory only`);
      await go('Nothing is written in a simulation');
      await pause(300);
      return stop('1 file did not read back the same (simulated)');
    }
    if (!C.canGit()) return stop('This browser cannot make the history (it needs Chrome or Edge on an https page).');
    if ((await perm(h, true)) !== 'granted') return stop('The browser did not allow writing to this folder.');
    if (!(await C.canWrite(h))) return stop('Not writable: the folder refused a test file.');
    const seen = await C.inspect(h);
    if (seen.hasGit && !seen.profile) return stop('This folder holds another Git repository, so it is left alone.');
    await go(seen.empty ? 'Writable, empty' : seen.profile ? 'Writable, holds a profile: adds on top' : `Writable, ${seen.count} other items stay as they are`);
    let sha = '';
    if (mode === 'fresh') {
      await C.writeWorkTree(h, f);
      const old = await C.commit(h, f, { message: 'Settings before starting fresh' });
      await go(old.sha ? `Commit ${old.sha.slice(0, 7)}` : 'Already in the history');
      const empty = C.snapshot([], { secrets: st.secrets });
      await C.writeWorkTree(h, empty);
      const r = await C.commit(h, empty, { message: 'Start fresh: an empty profile', allowEmpty: true });
      sha = r.sha;
      await go(`Commit ${sha.slice(0, 7)}, with .gitignore`);
      const v = await C.verify(h, empty);
      if (!v.ok) return stop(`${v.bad.length} files did not read back the same`);
      await go('Files and history match');
      for (const [k] of entries()) if (!C.skipKey(k)) localStorage.removeItem(k);
    } else {
      const wrote = await C.writeWorkTree(h, f);
      await go(`${wrote.length} written, ${n - wrote.length} already the same`);
      const r = await C.commit(h, f);
      sha = r.sha || (await C.headSha(h));
      const out = n - Object.keys(C.tracked(f)).length;
      await go((r.sha ? `Commit ${r.sha.slice(0, 7)}${r.first ? ', the first' : ''}` : `Nothing new since ${sha.slice(0, 7)}`) + (out > 0 ? `; ${out} secret ${out === 1 ? 'file stays' : 'files stay'} out of the history` : ''));
      const v = await C.verify(h, f);
      const lg = await C.log(h, 1);
      if (!v.ok) return stop(`${v.bad.length} ${v.bad.length === 1 ? 'file' : 'files'} did not read back the same`);
      if (!lg.commits.length || lg.commits[0].sha !== sha) return stop('The history did not read back the same');
      await go('Files and history match');
    }
    if (mode === 'copy') {
      await go(`${h.name} has a copy; this browser keeps working as before`);
      return { ok: true, steps: S, sha, mode };
    }
    st = load();
    st.mode = 'folder'; st.name = h.name; st.last = sha; st.at = Date.now(); st.snap = hash(JSON.stringify(files()));
    keep();
    await putHandle('profile', h);
    dir = h; pending = ''; lastJson = JSON.stringify(files());
    startLoop();
    await go(`${h.name} is in use now`);
    emit();
    return { ok: true, steps: S, sha, mode };
  }
  async function backToBrowser() {
    stopLoop();
    if (dir) await saveNow().catch(() => {});
    dir = null; pending = '';
    st = load(); st.mode = 'browser'; st.last = ''; st.snap = ''; keep();
    await putHandle('profile', null);
    emit();
  }
  async function restoreRevision(sha) {
    if (!dir) throw new Error('Reconnect the folder first.');
    const old = await C.filesAt(dir, sha);
    apply(old, true);
    const r = await saveNow({ message: `Restore revision ${sha.slice(0, 7)}`, allowEmpty: true });
    sessionStorage.setItem('bsg-profile-restored', sha.slice(0, 7));
    location.reload();
    return r;
  }

  // ------------------------------------------------------------ the save folder of the Tools pages
  async function saveFolder(ask) {
    const h = await getHandle('save');
    if (!h) return null;
    return (await perm(h, !!ask)) === 'granted' ? h : null;
  }
  async function setSaveFolder(h) {
    await putHandle('save', h || null);
    st = load(); st.saveName = h ? h.name : ''; keep();
    emit();
  }

  window.BSG_PROFILE = Object.freeze({
    state: () => ({ ...st, connected: !!dir, pending }), useFolder, backToBrowser, saveNow, restoreRevision, saveFolder, setSaveFolder,
    log: (n) => (dir ? C.log(dir, n) : Promise.resolve({ commits: [], packed: false })), onChange: (f) => listeners.add(f), canPick,
    reconnect: async () => { const h = await getHandle('profile'); if ((await perm(h, true)) !== 'granted') return 'denied'; return connect(h); },
    loadFolder: async () => { const h = dir || (await getHandle('profile')); if (!h || (await perm(h, true)) !== 'granted') return 'denied'; return connect(h, { folderWins: true }); },
  });

  const loaded = sessionStorage.getItem('bsg-profile-loaded');
  if (loaded) { sessionStorage.removeItem('bsg-profile-loaded'); setTimeout(() => toast(`Settings loaded from the profile folder ${loaded}.`), 400); }
  const restored = sessionStorage.getItem('bsg-profile-restored');
  if (restored) { sessionStorage.removeItem('bsg-profile-restored'); setTimeout(() => toast(`Revision ${restored} is back, recorded as a new commit on top.`), 400); }
  resume().then(() => {
    if (pending === 'reconnect' && !document.getElementById('storage') && !sessionStorage.getItem('bsg-profile-asked')) {
      sessionStorage.setItem('bsg-profile-asked', '1');
      toast(`Your profile folder ${st.name || ''} needs Reconnect in Settings, Where your data lives. Until then changes stay in this browser.`, { kind: 'info' });
    }
  });

  // ------------------------------------------------------------ the Settings page
  const sec = document.getElementById('storage');
  if (!sec) return;
  const q = (s) => $(s, sec);
  let picked = null;
  let check = null; // what Browse found
  let modeNow = 'move';
  const NOTES = {
    move: 'Moves your settings and their history into the folder. This browser keeps a working copy that follows the folder, and a change made on any page is committed there.',
    copy: 'Copies everything into the folder once, as its first commit. This browser stays in charge and the folder is not updated after.',
    fresh: 'Records today\'s settings in the folder\'s history, then starts an empty profile there. Restore in the history brings the old settings back.',
  };
  const GO = { move: 'Move profile folder', copy: 'Copy profile folder', fresh: 'Start fresh here' };
  const chip = (el, ic, text, tone) => { if (!el) return; el.className = `chip ${tone || 'mute'}`; el.innerHTML = `${icon(ic, 's')}<span>${esc(text)}</span>`; };
  const ago = (t) => {
    if (!t) return '';
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    if (m < 1440) return `${Math.round(m / 60)} h ago`;
    if (m < 2880) return 'yesterday';
    return new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  };

  function drawChecks() {
    const ul = q('[data-pf-checks]');
    if (!check) { ul.innerHTML = ''; return; }
    ul.innerHTML = check.chips.map(([t, tone], n) => `<li class="chip ${tone}" style="--d:${n}">${icon(tone === 'bad' ? 'error' : tone === 'warn' ? 'warn' : 'okcircle', 's')}<span>${esc(t)}</span></li>`).join('');
  }
  function draw() {
    st = load();
    const live = st.mode === 'folder';
    const head = q('[data-pf-chip]');
    if (live && dir) chip(head, 'folder', `Folder: ${st.name}`, 'ok');
    else if (live && pending === 'conflict') chip(head, 'warn', 'Folder changed elsewhere', 'bad');
    else if (live) chip(head, 'plug', 'Reconnect needed', 'bad');
    else chip(head, 'device', 'This browser');
    chip(q('[data-pf-badge]'), live ? 'commit' : 'device', live ? 'Git repository' : 'This browser', live ? 'ok' : 'mute');
    q('[data-pf-where]').textContent = `In use: ${live ? `the folder ${st.name}${dir ? '' : ' (waiting for Reconnect)'}` : 'this browser\'s own storage'}. Default: this browser's own storage.`;
    q('[data-pf-picked]').textContent = picked ? picked.name : live ? st.name : 'No folder chosen yet';
    q('[data-pf-default]').hidden = !live && !picked;
    const browse = q('[data-pf-browse]');
    browse.disabled = !canPick();
    const msg = q('[data-pf-msg]');
    if (!canPick()) msg.textContent = 'This browser has no folder picker, so your data stays in its own storage. Chrome and Edge can choose a folder.';
    else if (!C.canGit()) msg.textContent = 'This browser cannot make the folder\'s history. Chrome and Edge can.';
    else if (check) msg.textContent = check.why;
    else if (live && pending === 'conflict') msg.textContent = `The folder ${st.name} was changed outside this browser, and this browser changed too. Load the folder's profile, or Save to the folder now to keep this browser's.`;
    else if (live && !dir) msg.textContent = `The browser needs your permission again for ${st.name}. Press Reconnect the folder; until then changes stay in this browser.`;
    else if (live) msg.textContent = `Every change on any page is committed to ${st.name}${st.at ? `, last ${ago(st.at)}` : ''}.`;
    else msg.textContent = 'Choose a folder with Browse.';
    const go = q('[data-pf-go]');
    go.disabled = !(picked && check && check.ok);
    $('span', go).textContent = GO[modeNow];
    q('[data-pf-modenote]').textContent = NOTES[modeNow] + (check && check.profile ? ' This folder already holds a profile: its history is kept, and Load the folder\'s profile uses it as it is.' : '');
    const liveRow = q('[data-pf-live]');
    liveRow.hidden = !live;
    q('[data-pf-reconnect]').hidden = !(live && !dir);
    q('[data-pf-load]').hidden = !(pending === 'conflict' || (check && check.profile));
    q('[data-pf-now]').hidden = !(live && (dir || pending === 'conflict'));
    // the save folder
    const sf = st.saveName;
    chip(q('[data-sf-badge]'), sf ? 'folder' : 'download', sf ? 'Chosen folder' : 'Downloads', sf ? 'ok' : 'mute');
    q('[data-sf-picked]').textContent = sf || 'Your Downloads folder';
    q('[data-sf-where]').textContent = `In use: ${sf ? `the folder ${sf}` : 'your Downloads folder'}. Default: your Downloads folder.`;
    q('[data-sf-default]').hidden = !sf;
    q('[data-sf-browse]').disabled = !canPick();
    drawIgnore();
    drawRemote();
    drawLog();
  }
  function drawIgnore() {
    const WHY = { 'cache/': 'Copies that can be made again', '*.lock': 'Files a program holds open', 'logs/': 'Logs', 'secrets/': 'Lock codes, the code vault and your words file: in the folder, not in its history' };
    const lines = C.gitignore(st.secrets).split('\n').filter((l) => l && !l.startsWith('#'));
    q('[data-pf-ignore]').innerHTML = lines.map((l, n) => `<li style="--d:${n}"><code>${esc(l)}</code><span class="cap">${esc(WHY[l] || '')}</span></li>`).join('');
  }
  function drawRemote() {
    q('[data-pf-remote]').setAttribute('aria-checked', String(st.remote));
    q('[data-pf-rem]').hidden = !st.remote;
    q('[data-pf-secrets]').setAttribute('aria-checked', String(st.secrets));
    const addr = q('[data-pf-addr]');
    if (document.activeElement !== addr) addr.value = st.addr || '';
    const nSecret = entries().filter(([k]) => C.SECRET.includes(k)).length;
    const rec = q('[data-pf-rec]');
    rec.classList.toggle('warn', !!tried && st.host !== 'gitlab');
    rec.textContent = !st.remote ? `History stays in the folder only. ${nSecret} secret ${nSecret === 1 ? 'file is' : 'files are'} in the folder and ${st.secrets ? 'in its history too' : 'stay out of its history'}.`
      : st.host === 'gitlab' ? (st.secrets ? 'Secret files are in the history, so they go to your local GitLab on this network. You chose this; turn it off at any time.' : 'Local GitLab chosen. Secret files stay out unless you turn on Include secret files.')
        : tried ? 'Secret files cannot go to a repository on the internet from here. To back them up, choose Local GitLab on this network.'
          : st.host === 'github' ? `Make a private repository on GitHub first, then run these. ${nSecret} secret ${nSecret === 1 ? 'file stays' : 'files stay'} out of every push.` : 'Pushes go to the address you give. Secret files stay out of every push.';
    const cmds = C.remoteCommands(st.name || 'profile folder', st.addr).slice(1);
    q('[data-pf-cmds]').textContent = [`# In a terminal opened in the folder ${st.name || 'you chose'}:`, ...cmds].join('\n');
  }
  let tried = false;
  let logBusy = false;
  async function drawLog() {
    const ol = q('[data-pf-log]');
    const msg = q('[data-pf-logmsg]');
    if (!dir) {
      ol.innerHTML = '';
      chip(q('[data-pf-repo]'), 'time', st.mode === 'folder' ? 'Waiting for Reconnect' : 'No history yet');
      msg.textContent = st.mode === 'folder' ? 'Reconnect the folder to read its history.' : 'The history starts when you choose a profile folder.';
      document.dispatchEvent(new Event('bsg:lists'));
      return;
    }
    if (logBusy) return;
    logBusy = true;
    try {
      const L = await C.log(dir, 60);
      chip(q('[data-pf-repo]'), 'commit', L.commits.length ? `Committed ${ago(L.commits[0].time)}` : 'No commits yet', 'ok');
      ol.innerHTML = L.commits.map((c, n) => `<li data-item style="--d:${Math.min(n, 12)}"${n === 0 ? ' class="pftop"' : ''}><i class="pfdot" aria-hidden="true"></i><div class="pfcm"><strong>${esc(c.message.split('\n')[0])}</strong><span class="cap">${esc(ago(c.time))}${c.files != null ? `, ${c.files} ${c.files === 1 ? 'file' : 'files'}` : ''}${c.author && c.author !== C.AUTHOR.name ? `, by ${esc(c.author)}` : ''}</span></div><code class="pfsha">${c.sha.slice(0, 7)}</code>${n ? `<button type="button" class="btn text" data-pf-restore="${c.sha}" aria-label="Restore revision ${c.sha.slice(0, 7)}">${icon('undo', 's')}<span>Restore</span></button>` : `<span class="chip ok">${icon('check', 's')}<span>Now</span></span>`}</li>`).join('');
      msg.textContent = L.packed ? 'Older commits are packed by Git and not shown here; git log in the folder shows them all.' : L.more ? 'The newest 60 commits are shown.' : `${L.commits.length} ${L.commits.length === 1 ? 'commit' : 'commits'} on the branch ${C.BRANCH}.`;
    } catch (e) {
      msg.textContent = `The history could not be read: ${e.message}`;
    } finally { logBusy = false; }
    document.dispatchEvent(new Event('bsg:lists'));
  }

  // the move dialog
  const dlg = q('[data-pf-dlg]');
  let after = null;
  function openDialog(title, path) {
    dlg.classList.remove('failed', 'done', 'pfshake');
    q('[data-pf-dtitle]').textContent = title;
    q('[data-pf-dpath]').textContent = path;
    q('[data-pf-dsteps]').innerHTML = '';
    q('[data-pf-dnote]').textContent = 'Working. Nothing switches until every step passes.';
    q('[data-pf-dbar]').style.width = '0%';
    q('[data-pf-dsecond]').hidden = true;
    q('[data-pf-dclose]').disabled = true;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function stepFn(labels) {
    const ol = q('[data-pf-dsteps]');
    ol.innerHTML = labels.map((l, n) => `<li class="wait" style="--d:${n}"><span class="pfsi" aria-hidden="true">${icon('check', 's ok')}${icon('x', 's bad')}<i></i></span><div><b>${esc(l)}</b><span class="cap">Waiting</span></div></li>`).join('');
    return (i, state, sub) => {
      const li = ol.children[i];
      if (!li) return;
      li.className = state;
      $('.cap', li).textContent = state === 'run' ? 'Working' : sub || '';
      const done = $$('li.ok', ol).length;
      q('[data-pf-dbar]').style.width = `${Math.round((done / labels.length) * 100)}%`;
    };
  }
  const labelsFor = (mode, n) => (mode === 'fresh'
    ? ['Check the folder', 'Keep the old settings in history', 'Create an empty profile', 'Verify files and history', 'Switch to the folder']
    : ['Check the folder', `${mode === 'copy' ? 'Copy' : 'Move'} ${n} files`, 'Record them in the history', 'Verify files and history', mode === 'copy' ? 'Leave this browser in charge' : 'Switch to the folder']);
  async function run(simulate) {
    const mode = modeNow;
    const n = Object.keys(files()).length;
    const target = picked ? picked.name : 'a sample folder';
    openDialog(simulate ? 'Simulated move' : mode === 'fresh' ? 'Starting fresh' : mode === 'copy' ? 'Copying the profile folder' : 'Moving the profile folder', `This browser's storage  to  ${target}`);
    const r = await useFolder(picked, mode, stepFn(labelsFor(mode, n)), simulate).catch((e) => ({ ok: false, why: e.message }));
    const second = q('[data-pf-dsecond]');
    const close = q('[data-pf-dclose]');
    close.disabled = false;
    if (!r.ok) {
      dlg.classList.add('failed');
      if (B.moving()) { void dlg.offsetWidth; dlg.classList.add('pfshake'); }
      q('[data-pf-dtitle]').textContent = 'Move stopped, nothing switched';
      q('[data-pf-dnote]').textContent = `${r.why}. This browser is still in charge and was not touched.${simulate ? ' Nothing was written: this was a simulation.' : ' Anything already written to the folder is left in place so you can look at it.'}`;
      second.hidden = false; $('span', second).textContent = 'Try again';
      $('span', close).textContent = 'Keep this browser';
      after = { second: () => { dlg.close(); run(false); }, close: () => toast('Nothing changed. This browser keeps your data.', { kind: 'info' }) };
      if (simulate) second.hidden = !picked || !check || !check.ok;
      return;
    }
    dlg.classList.add('done');
    q('[data-pf-dbar]').style.width = '100%';
    q('[data-pf-dtitle]').textContent = mode === 'fresh' ? 'Fresh profile ready' : mode === 'copy' ? 'Profile folder copied' : 'Profile folder moved';
    q('[data-pf-dnote]').textContent = mode === 'copy' ? `Files and history in ${picked.name} match. This browser keeps working as before.` : mode === 'fresh' ? `The old settings are commit 1 of the history in ${picked.name}; Restore brings them back. The page reloads with first-visit settings when you press Done.` : `Files and history match. Every change is committed to ${picked.name} from now on. Undo goes back to this browser's storage; the folder keeps what was written.`;
    second.hidden = mode === 'copy'; $('span', second).textContent = mode === 'fresh' ? 'Undo: bring them back' : 'Undo move';
    $('span', close).textContent = 'Done';
    const name = picked.name;
    after = mode === 'fresh'
      ? { second: async () => { const L = await C.log(dir, 3); const old = L.commits.find((c) => c.message === 'Settings before starting fresh'); if (old) { apply(await C.filesAt(dir, old.sha), false); } await backToBrowser(); location.reload(); }, close: () => location.reload() }
      : { second: async () => { await backToBrowser(); toast('Back to this browser\'s own storage. The folder keeps what was written.', { kind: 'info' }); }, close: () => toast(mode === 'copy' ? `${name} has a copy of your profile.` : `Profile folder in use: ${name}.`) };
    picked = null; check = null;
    drawChecks();
    draw();
  }
  q('[data-pf-dsecond]').addEventListener('click', () => { const a = after; after = null; dlg.close(); a?.second(); });
  q('[data-pf-dclose]').addEventListener('click', () => { const a = after; after = null; dlg.close(); a?.close(); });
  dlg.addEventListener('cancel', (e) => { if (q('[data-pf-dclose]').disabled) e.preventDefault(); });

  // Browse and its check
  q('[data-pf-browse]').addEventListener('click', async () => {
    let h;
    try { h = await window.showDirectoryPicker({ id: 'bsg-profile', mode: 'readwrite' }); } catch (e) { if (e && e.name !== 'AbortError') toast('That folder cannot be used. Your data stays in this browser.', { kind: 'warn' }); return; }
    await pick(h);
  });
  async function pick(h) {
    picked = h;
    const chips = [];
    let ok = true; let why = '';
    const w = (await perm(h, true)) === 'granted' && (await C.canWrite(h));
    chips.push(w ? ['Writable', 'ok'] : ['Not writable', 'bad']);
    let seen = { empty: false, count: 0, hasGit: false, profile: false };
    try { seen = await C.inspect(h); } catch { ok = false; }
    if (!w) { ok = false; why = 'Refused: the folder could not be written to. Nothing changed.'; }
    else if (seen.hasGit && !seen.profile) { ok = false; chips.push(['Another Git repository', 'bad']); why = 'Refused: this folder holds another Git repository, and the website does not mix its history into it. Nothing changed.'; }
    else if (seen.profile) { chips.push(['Holds a profile', 'ok'], ['Git repository', 'ok']); why = 'Checked: writable, and it already holds a profile with its history.'; }
    else if (seen.empty) { chips.push(['Empty folder', 'ok']); why = 'Checked: writable and empty.'; }
    else { chips.push([`${seen.count} other ${seen.count === 1 ? 'item' : 'items'}`, 'warn']); why = 'Accepted, with a warning: the folder is not empty. What is in it now stays as it is.'; }
    if (st.mode === 'folder' && st.name === h.name && dir && seen.profile) { chips.unshift(['In use now', 'ok']); }
    check = { ok, why, chips, profile: seen.profile };
    drawChecks();
    draw();
    if (B.moving()) { const c = q('[data-pf]'); c.classList.remove('land'); void c.offsetWidth; c.classList.add('land'); }
  }
  for (const b of $$('[data-pf-mode] button', sec)) {
    b.addEventListener('click', () => {
      modeNow = b.dataset.value;
      for (const x of $$('[data-pf-mode] button', sec)) x.setAttribute('aria-pressed', String(x === b));
      draw();
    });
  }
  q('[data-pf-go]').addEventListener('click', () => run(false));
  q('[data-pf-fail]').addEventListener('click', () => run(true));
  q('[data-pf-default]').addEventListener('click', async () => {
    const was = st.mode === 'folder' ? st.name : '';
    picked = null; check = null; drawChecks();
    await backToBrowser();
    toast(was ? `This browser's own storage is in use again. ${was} keeps what was written.` : 'This browser\'s own storage is in use.', { kind: 'info' });
  });
  q('[data-pf-reconnect]').addEventListener('click', async () => {
    const r = await window.BSG_PROFILE.reconnect().catch((e) => { toast(`Reconnect did not work: ${e.message}`, { kind: 'problem' }); return 'denied'; });
    if (r === 'denied') toast('The browser did not allow the folder. Changes stay in this browser.', { kind: 'warn' });
    else if (r === 'live') toast(`Connected to ${st.name}.`);
    draw();
  });
  q('[data-pf-load]').addEventListener('click', async () => {
    if (picked && check && check.profile && !(st.mode === 'folder' && st.name === picked.name)) {
      // Use a profile that is already in the chosen folder, as it is.
      if ((await perm(picked, true)) !== 'granted') return;
      st = load(); st.mode = 'folder'; st.name = picked.name; st.last = ''; st.snap = ''; keep();
      await putHandle('profile', picked);
      apply(await C.readWorkTree(picked), true);
      st = load(); st.last = (await C.headSha(picked)) || ''; st.snap = hash(JSON.stringify(files())); keep();
      sessionStorage.setItem('bsg-profile-loaded', picked.name);
      location.reload();
      return;
    }
    const r = await window.BSG_PROFILE.loadFolder();
    if (r === 'denied') toast('The browser did not allow the folder.', { kind: 'warn' });
  });
  q('[data-pf-now]').addEventListener('click', async () => {
    if (pending === 'conflict') { pending = ''; }
    if (!dir) { const r = await window.BSG_PROFILE.reconnect(); if (r !== 'live' && r !== 'conflict') return; pending = ''; }
    try {
      const r = await saveNow({ force: true });
      toast(r && r.sha ? `Committed ${r.sha.slice(0, 7)} to ${st.name}.` : `${st.name} already has every change.`);
      startLoop();
    } catch (e) { fail(e); }
    draw();
  });
  q('[data-pf-log]').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pf-restore]');
    if (!b) return;
    b.disabled = true;
    try { await restoreRevision(b.dataset.pfRestore); } catch (err) { b.disabled = false; toast(`That revision could not be restored: ${err.message}`, { kind: 'problem' }); }
  });
  // the save folder
  q('[data-sf-browse]').addEventListener('click', async () => {
    try {
      const h = await window.showDirectoryPicker({ id: 'bsg-save', mode: 'readwrite', startIn: 'downloads' });
      await setSaveFolder(h);
      toast(`Files saved on the Tools pages now go to ${h.name}.`);
      if (B.moving()) { const c = q('[data-sf]'); c.classList.remove('land'); void c.offsetWidth; c.classList.add('land'); }
    } catch (e) { if (e && e.name !== 'AbortError') toast('That folder cannot be used. Files still go to Downloads.', { kind: 'warn' }); }
  });
  q('[data-sf-default]').addEventListener('click', async () => { await setSaveFolder(null); toast('Files save to Downloads again.', { kind: 'info' }); });
  // the backup
  q('[data-pf-remote]').addEventListener('click', () => { st = load(); st.remote = !st.remote; if (!st.remote && st.host !== 'gitlab') st.secrets = false; tried = false; keep(); draw(); });
  q('[data-pf-secrets]').addEventListener('click', () => {
    st = load();
    if (!st.secrets && st.host !== 'gitlab') { tried = true; drawRemote(); const r = q('[data-pf-rec]'); if (B.moving()) { r.classList.remove('pfshake'); void r.offsetWidth; r.classList.add('pfshake'); } return; }
    st.secrets = !st.secrets; tried = false; keep(); draw();
    saveNow().catch(fail);
  });
  q('[data-pf-addr]').addEventListener('input', (e) => { st = load(); st.addr = e.target.value.slice(0, 300); keep(); drawRemote(); });
  const hostCombo = q('[data-pf-rem] .combo');
  if (hostCombo && B.wireCombo) {
    B.wireCombo(hostCombo, (v) => {
      st = load(); st.host = v; tried = false;
      if (v !== 'gitlab' && st.secrets) { st.secrets = false; toast('Secret files are out of the history again: they only go to a local GitLab.', { kind: 'info' }); }
      keep(); draw(); saveNow().catch(() => {});
    });
    const opt = $(`.opts [data-value="${st.host}"]`, hostCombo);
    if (opt && st.host !== 'github') opt.click();
  }
  q('[data-pf-copy]').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(q('[data-pf-cmds]').textContent); toast('Commands copied.'); } catch { toast('The clipboard is not open to this page; select the commands and copy them.', { kind: 'warn' }); }
  });
  window.BSG_PROFILE.onChange(draw);
  draw();
  setInterval(() => { if (dir && document.visibilityState === 'visible') drawLog(); }, 15000);
})();

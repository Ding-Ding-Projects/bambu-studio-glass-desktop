// The "On a hosted machine" tab of the Virtual disk examples page: Quick pack's hosted pipeline, with
// the steps on this PC done for real (encrypt, split, record and check every part, rejoin, decrypt,
// check every file) and the hosted machine played in this tab. Nothing leaves the tab
// (rules in rqpack-core.js, disk writing in vdisk-core.js).
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-vd]');
  const B = window.BSG;
  const V = window.BSG_VD;
  const Q = window.BSG_RQ;
  if (!root || !B || !V || !Q || !document.getElementById('hosted')) return;
  const { $, $$, toast, icon } = B;
  const sec = document.getElementById('hosted');
  const MB = V.MB;
  const LIMIT = 100 * MB;
  const motion = () => document.documentElement.dataset.motion === 'full';
  const pause = (ms) => new Promise((r) => setTimeout(r, motion() ? ms : 0));
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const clock = () => new Date().toTimeString().slice(0, 8);
  const size = (n) => (n < MB ? `${Math.max(1, Math.round(n / 1024))} KB` : V.mbText(n));
  const bytesOf = async (d) => (d instanceof Uint8Array ? d : new Uint8Array(await d.arrayBuffer()));

  let files = [];
  let label = '';
  let result = null;
  const res = $('[data-rq-res]', sec);
  const runBtn = $('[data-rq-run]', sec);
  const done = $('[data-rq-done]', sec);
  const fail = $('[data-rq-fail]', sec);
  const tamper = $('[data-rq-tamper]', sec);
  const stages = $$('[data-rq-stage]', sec);
  const stage = (n, text, kind) => { const li = stages[n]; const chip = $('[data-rq-st]', li); chip.textContent = text; chip.className = `chip ${kind || 'mute'}`; li.dataset.state = kind || ''; };
  const resetStages = () => stages.forEach((_, n) => stage(n, 'Waiting'));

  // ---- Public log: times, part numbers, counts and sizes only
  const logEl = $('[data-rq-log]', sec);
  let lines = [];
  const log = (text) => {
    const line = Q.logLine(clock(), text);
    lines.push(line);
    const li = document.createElement('li');
    li.dataset.item = '';
    li.dataset.text = line;
    li.style.setProperty('--d', String(lines.length % 8));
    li.textContent = line;
    logEl.append(li);
    document.dispatchEvent(new Event('bsg:lists'));
  };

  // ---- Parts list and checks before starting
  const partsEl = $('[data-rq-parts]', sec);
  const drawParts = (parts, pct) => {
    partsEl.innerHTML = '';
    for (const [n, p] of parts.entries()) {
      const li = document.createElement('li');
      li.innerHTML = `${icon('lock', 's')}<span class="w"><strong></strong><span class="cap"></span></span><span class="rqbar"><i></i></span>`;
      $('strong', li).textContent = p.name;
      $('.cap', li).textContent = `${size(p.size)}, SHA-256 ${p.sha256.slice(0, 12)}…`;
      $('.rqbar i', li).style.width = `${pct ? pct[n] : 0}%`;
      partsEl.append(li);
    }
  };
  const drawChecks = () => {
    const total = files.reduce((s, f) => s + f.size, 0);
    const ul = $('[data-rq-checks]', sec);
    ul.innerHTML = '';
    const rows = Q.preflight({ bytes: total }).concat([{ label: 'GitHub CLI signed in', val: 'In the app, with GitHub’s device sign-in', ok: false }]);
    rows.forEach((c, n) => {
      const li = document.createElement('li');
      li.style.setProperty('--d', String(n));
      li.className = c.ok ? 'ok' : 'check';
      li.innerHTML = `<span class="tvmark">${icon(c.ok ? 'check' : 'warn', 's')}</span><span class="w"><span></span><span class="cap"></span></span>`;
      $('.w span', li).textContent = c.label;
      $('.cap', li).textContent = c.val;
      ul.append(li);
    });
  };
  const setFiles = (fs, name) => {
    files = fs;
    label = name;
    result = null;
    done.hidden = true; fail.hidden = true; res.hidden = true;
    resetStages(); partsEl.innerHTML = ''; logEl.innerHTML = ''; lines = [];
    const total = fs.reduce((s, f) => s + f.size, 0);
    $('[data-rq-src]', sec).textContent = fs.length ? `${name}, ${fs.length} ${fs.length === 1 ? 'file' : 'files'}, ${size(total)}, from this tab` : 'No files yet. Pick some, or use the sample files.';
    drawChecks();
    runBtn.disabled = !fs.length;
    if (total > LIMIT) { say(res, `These files come to ${size(total)}. This page runs jobs up to 100 MB; the app sends any size.`, 'bad'); runBtn.disabled = true; }
  };
  $('[data-rq-files]', sec).addEventListener('change', (e) => {
    const fs = [...e.target.files].map((f) => ({ path: f.name, size: f.size, data: f }));
    e.target.value = '';
    setFiles(fs, fs.length === 1 ? fs[0].path.replace(/\.[^.]+$/, '') : 'Picked files');
  });
  $('[data-rq-sample]', sec).addEventListener('click', () => {
    const enc = new TextEncoder();
    const plate = (n) => enc.encode(`; Print archive 2026, plate ${n}\n${Array.from({ length: 6000 }, (_, i) => `G1 X${(i % 180) + 12} Y${(i * 11) % 190} E${(i * 0.017).toFixed(3)}`).join('\n')}\n`);
    const fs = [1, 2, 3, 4].map((n) => { const b = plate(n); return { path: `Print archive 2026/plate ${n}.gcode`, size: b.length, data: b }; });
    const notes = enc.encode('Archive of the spring prints. Ink: PETG, black.\n');
    fs.push({ path: 'Print archive 2026/notes.txt', size: notes.length, data: notes });
    setFiles(fs, 'Print archive 2026');
  });
  tamper.addEventListener('click', () => { const on = tamper.getAttribute('aria-checked') !== 'true'; tamper.setAttribute('aria-checked', String(on)); });

  // ---- The job
  let running = false;
  const run = async () => {
    if (running || !files.length) return;
    running = true; runBtn.disabled = true;
    done.hidden = true; fail.hidden = true; res.hidden = true; result = null;
    resetStages(); logEl.innerHTML = ''; lines = []; partsEl.innerHTML = '';
    const repo = new Map(); // the temporary repository, held in this tab
    const password = Q.makePassword();
    const bad = tamper.getAttribute('aria-checked') === 'true';
    try {
      const originals = await Promise.all(files.map(async (f) => ({ path: f.path.split(/[\\/]+/).filter(Boolean).join('/'), bytes: await bytesOf(f.data) })));
      const hashes = new Map(await Promise.all(originals.map(async (f) => [f.path, await Q.sha256(f.bytes)])));
      log(`job started, ${originals.length} files, ${size(originals.reduce((s, f) => s + f.bytes.length, 0))}`);
      // 1 Encrypt
      stage(0, 'Working', 'acc'); await pause(250);
      const stream = await Q.encrypt(Q.bundle(originals), password, 256 * 1024);
      stage(0, size(stream.length), 'ok');
      // 2 Split: parts of at most 1.5 GB in the app; this small job is cut in three to show the parts
      stage(1, 'Working', 'acc'); await pause(250);
      const partMax = Math.max(1, Math.ceil(stream.length / 3));
      const up = await Q.split(stream, partMax);
      stage(1, `${up.length} parts`, 'ok');
      drawParts(up);
      // 3 Upload, into the repository held in this tab
      stage(2, 'Working', 'acc');
      for (const [n, p] of up.entries()) { repo.set(`in/${p.name}`, p.bytes.slice()); drawParts(up, up.map((_, i) => (i <= n ? 100 : 0))); await pause(200); }
      stage(2, 'In this tab', 'ok');
      up.forEach((p, n) => log(`part ${n + 1} of ${up.length} uploaded, ${size(p.size)}`));
      // 4 Pack on the hosted machine, played in this tab: check, rejoin, decrypt, pack, verify
      stage(3, 'Working', 'acc'); await pause(300);
      const got = up.map((p) => ({ name: p.name, bytes: repo.get(`in/${p.name}`) }));
      if ((await Q.checkParts(got, up)).length) throw new Error('An uploaded part failed its check on the hosted machine.');
      got.forEach((_, n) => log(`part ${n + 1} of ${up.length} received, hash ok`));
      const inFiles = Q.unbundle(await Q.decrypt(Q.join(got), password));
      const diskLabel = label.replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 11) || 'QUICK PACK';
      const planned = V.packEstimate(inFiles.reduce((s, f) => s + f.bytes.length, 0));
      const lay = V.packLayout(inFiles.map((f) => ({ path: f.path, size: f.bytes.length, data: f.bytes })), { label: diskLabel, when: new Date(), planned });
      const disk = V.vhdx(lay.disk, lay.extents);
      const diskBytes = new Uint8Array(await new Blob(disk.parts).arrayBuffer());
      log(`vhdx created, ${size(diskBytes.length)}, ${inFiles.length} entries`);
      const onRunner = V.readFat32Files(V.readVhdx(diskBytes).read);
      let verified = 0;
      for (const f of onRunner.files) if (hashes.get(f.path) === (await Q.sha256(f.bytes))) verified++;
      log(`entries verified, ${verified} of ${inFiles.length}`);
      stage(3, `${verified} of ${inFiles.length}`, verified === inFiles.length ? 'ok' : 'bad');
      // 5 Encrypt again and split
      stage(4, 'Working', 'acc'); await pause(250);
      const outStream = await Q.encrypt(diskBytes, password, 256 * 1024);
      const down = await Q.split(outStream, Math.max(1, Math.ceil(outStream.length / 3)));
      for (const p of down) repo.set(`out/${p.name}`, p.bytes.slice());
      log(`output split into ${down.length} encrypted parts`);
      stage(4, `${down.length} parts`, 'ok');
      // 6 Download and check each part against the hash recorded before upload
      stage(5, 'Working', 'acc');
      const back = [];
      for (const [n, p] of down.entries()) {
        const b = repo.get(`out/${p.name}`).slice();
        if (bad && n === 1) b[Math.floor(b.length / 2)] ^= 0x5a;
        back.push({ name: p.name, bytes: b });
        drawParts(down, down.map((_, i) => (i <= n ? 100 : 0)));
        await pause(220);
      }
      const failed = await Q.checkParts(back, down);
      if (failed.length) {
        stage(5, 'Failed', 'bad');
        for (const n of [6, 7]) stage(n, n === 7 ? 'Working' : 'Stopped', n === 7 ? 'acc' : 'bad');
        repo.clear();
        stage(7, repo.size ? 'Still there' : 'Deleted', repo.size ? 'bad' : 'ok');
        log(`part ${back.findIndex((p) => p.name === failed[0].name) + 1} failed its check, nothing decrypted`);
        log('temporary repository deleted, checked as gone');
        const n = back.findIndex((p) => p.name === failed[0].name) + 1;
        $('[data-rq-failt]', sec).textContent = `Part ${n} failed its check`;
        $('[data-rq-failc]', sec).textContent = `The downloaded ${failed[0].name} ${failed[0].why}. Nothing was decrypted or placed on this PC, and the temporary repository was deleted.`;
        fail.hidden = false;
        fail.classList.remove('shake'); void fail.offsetWidth; fail.classList.add('shake');
        return;
      }
      down.forEach((_, n) => log(`part ${n + 1} of ${down.length} downloaded, hash ok`));
      stage(5, 'All match', 'ok');
      // 7 Rejoin, decrypt and check every file against the originals
      stage(6, 'Working', 'acc'); await pause(250);
      const finalDisk = await Q.decrypt(Q.join(back), password);
      const placed = V.readFat32Files(V.readVhdx(finalDisk).read);
      let match = 0;
      for (const f of placed.files) if (hashes.get(f.path) === (await Q.sha256(f.bytes))) match++;
      stage(6, `${match} of ${originals.length}`, match === originals.length ? 'ok' : 'bad');
      log(`rejoined and decrypted, ${match} of ${originals.length} files match`);
      // 8 Delete the repository and read it back
      stage(7, 'Working', 'acc'); await pause(200);
      repo.clear();
      stage(7, repo.size ? 'Still there' : 'Gone', repo.size ? 'bad' : 'ok');
      log('temporary repository deleted, checked as gone');
      const leaks = Q.leaksNames(lines, originals);
      result = { blob: new Blob([finalDisk], { type: 'application/octet-stream' }), name: `${label}.vhdx` };
      $('[data-rq-donet]', sec).textContent = `${result.name} is ready`;
      $('[data-rq-donec]', sec).textContent = 'Encrypted, sent in parts, packed, brought back, rejoined and decrypted, all inside this tab. In the app the middle runs on a hosted Windows machine.';
      $('[data-rq-match]', sec).textContent = `${match} of ${originals.length} files match by SHA-256`;
      $('[data-rq-back]', sec).textContent = `${back.length} parts, every hash matches`;
      $('[data-rq-gone]', sec).textContent = 'Deleted, checked as gone';
      $('[data-rq-names]', sec).textContent = leaks ? 'A file name was found in the log' : 'No file names in the log';
      $('[data-rq-dl]', sec).hidden = match !== originals.length || leaks;
      done.hidden = false;
      done.classList.remove('yay'); void done.offsetWidth; done.classList.add('yay');
    } catch (err) {
      say(res, `The job stopped: ${err.message}`, 'bad');
    } finally { running = false; runBtn.disabled = !files.length; }
  };
  runBtn.addEventListener('click', run);
  $('[data-rq-again]', sec).addEventListener('click', () => { fail.hidden = true; run(); });
  $('[data-rq-dl]', sec).addEventListener('click', () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(result.blob);
    a.download = result.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    toast(`${result.name} is downloading`);
  });
  drawChecks();
})();

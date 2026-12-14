// The page "Extension examples": six sample extensions with their permissions, version review,
// manifest check, call limits and process log. Run now really runs the sample's handler in a
// locked-down worker, sends only what its allowed permissions cover with every secret removed,
// stops it at the time limit and refuses an answer over the size limit (rules in ext-core.js).
// A package picked from this computer is checked and listed, never run. Nothing is kept or sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-ex]');
  const B = window.BSG;
  const E = window.BSG_EXT;
  const X = window.BSG_EXPORT;
  if (!root || !B || !E) return;
  const { $, toast, icon } = B;
  const clock = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date());
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const swHtml = (on, label) => `<button type="button" class="switch" role="switch" aria-checked="${on}" aria-label="${B.esc(label)}"><span class="thumb">${icon('check', 's')}</span></button>`;

  // ---- The extensions, as the app would hold them
  const exts = E.SAMPLES.map((s) => ({
    s, manifest: E.manifestOf(s), on: !s.off, perms: Object.fromEntries(s.permissions.map((p) => [p, true])),
    review: !!s.next, runs: 0, picked: false,
  }));
  let sel = exts.findIndex((x) => x.review);
  let show = 'all';
  const app = { callSeconds: 5, answerKB: 256 };
  let behaviour = 'normal';
  let busy = null;

  // ---- Process log
  const logList = $('[data-ex-log]', root);
  const runState = $('[data-ex-runstate]', root);
  const log = (text, kind) => {
    const li = document.createElement('li');
    li.dataset.item = '';
    li.dataset.text = text;
    li.className = `exline ${kind || ''}`;
    li.innerHTML = '<time></time><span></span>';
    li.firstChild.textContent = clock();
    li.lastChild.textContent = text;
    logList.prepend(li);
    while (logList.children.length > 80) logList.lastChild.remove();
    document.dispatchEvent(new Event('bsg:lists'));
  };

  // ---- List
  const list = $('[data-ex-items]', root);
  const count = $('[data-ex-count]', root);
  const stateOf = (x) => (x.review ? ['Needs review', 'warn'] : x.on ? ['On', 'ok'] : ['Off', 'mute']);
  const shows = (x) => show === 'all' || (show === 'builtin' && x.s.kind === 'builtin') || (show === 'added' && x.s.kind === 'added') || (show === 'review' && x.review);
  const drawList = () => {
    list.innerHTML = '';
    exts.forEach((x, i) => {
      if (!shows(x)) return;
      const li = document.createElement('li');
      li.dataset.item = '';
      li.dataset.text = `${x.s.name} ${x.s.desc} ${x.s.by}`;
      li.className = 'tvrow exrow';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `vdbtn tvbtn${i === sel ? ' on' : ''}`;
      b.setAttribute('aria-pressed', String(i === sel));
      const [st, tone] = stateOf(x);
      b.innerHTML = `<span class="vdav ${x.s.kind === 'builtin' ? 'acc' : x.picked ? 'mute' : 'acc2'}">${icon(x.s.kind === 'builtin' ? 'verified' : 'spark', 's')}</span><span class="w"><strong></strong><span class="cap"></span></span><span class="chip ${tone}">${st}</span>`;
      $('strong', b).textContent = x.s.name;
      $('.cap', b).textContent = `${x.manifest.version}, ${x.s.kind === 'builtin' ? 'built in' : 'added by you'}`;
      b.addEventListener('click', () => { sel = i; drawList(); drawSel(); });
      const holder = document.createElement('span');
      holder.innerHTML = swHtml(x.on && !x.review, `Turn ${x.s.name} ${x.on ? 'off' : 'on'}`);
      const sw = holder.firstChild;
      if (x.review || x.picked) sw.disabled = true;
      sw.addEventListener('click', () => {
        x.on = !x.on;
        log(`${x.s.name} turned ${x.on ? 'on' : 'off'}.`);
        drawList(); if (i === sel) drawSel();
      });
      li.append(b, sw);
      list.append(li);
    });
    const shown = exts.filter(shows).length;
    count.textContent = `${exts.length} extensions, ${exts.filter((x) => x.on && !x.review).length} on`;
    $('[data-ex-showcount]', root).textContent = `${shown} of ${exts.length} shown`;
    document.dispatchEvent(new Event('bsg:lists'));
  };
  B.wireCombo($('[data-ex-show] .combo', root), (v) => { show = v; drawList(); });

  // ---- Selected extension
  const res = $('[data-ex-res]', root);
  const allowBtn = $('[data-ex-allow]', root);
  const runBtn = $('[data-ex-run]', root);
  const removeBtn = $('[data-ex-remove]', root);
  const permList = $('[data-ex-perms]', root);
  const drawSel = () => {
    const x = exts[sel];
    if (!x) { $('[data-ex-det]', root).hidden = true; return; }
    $('[data-ex-det]', root).hidden = false;
    $('[data-ex-name]', root).textContent = x.s.name;
    $('[data-ex-ver]', root).textContent = x.review ? `Version ${x.manifest.version}, update to ${x.s.next.version} waits for you` : `Version ${x.manifest.version}${x.picked ? ', checked from your file' : ''}`;
    $('[data-ex-desc]', root).textContent = x.s.desc;
    $('[data-ex-by]', root).textContent = x.s.by;
    allowBtn.hidden = !x.review;
    if (x.review) allowBtn.lastChild.textContent = `Allow ${x.s.next.version}`;
    removeBtn.hidden = x.s.kind === 'builtin';
    runBtn.disabled = !!busy;
    // Permissions: the update's list while it waits, so the new one can be read before it is allowed
    const perms = x.review ? x.s.next.permissions : x.manifest.permissions;
    const added = x.review ? E.newPerms(x.manifest.permissions, x.s.next.permissions) : [];
    $('[data-ex-permcount]', root).textContent = `${perms.length} ${perms.length === 1 ? 'permission' : 'permissions'}`;
    const rv = $('[data-ex-review]', root);
    rv.hidden = !x.review;
    if (x.review) rv.lastChild.textContent = `Version ${x.s.next.version} asks for ${added.length} new ${added.length === 1 ? 'permission' : 'permissions'}. It will not run until you allow it.`;
    permList.innerHTML = '';
    for (const p of perms) {
      const d = E.describe(p);
      const li = document.createElement('li');
      li.className = `experm${added.includes(p) ? ' new' : ''}`;
      li.innerHTML = `<span class="vdicon ${d.net ? 'warn' : d.write ? 'acc2' : 'acc'}" aria-hidden="true">${icon(d.net ? 'globe' : d.write ? 'edit' : 'eye', 's')}</span><span class="w"><strong></strong><span class="cap"></span></span>`;
      $('strong', li).textContent = d.label;
      $('.cap', li).textContent = added.includes(p) ? `${d.detail}. New in ${x.s.next.version}` : d.detail;
      const holder = document.createElement('span');
      const on = added.includes(p) ? false : !!x.perms[p];
      holder.innerHTML = swHtml(on, d.label);
      const sw = holder.firstChild;
      if (added.includes(p) || x.picked) sw.disabled = true;
      sw.addEventListener('click', () => {
        x.perms[p] = !x.perms[p];
        sw.setAttribute('aria-checked', String(x.perms[p]));
        log(`${x.s.name}: ${d.label} ${x.perms[p] ? 'allowed' : 'taken away'}.`);
      });
      li.append(sw);
      permList.append(li);
    }
    // Manifest and limits
    const m = x.review ? E.manifestOf(x.s, true) : x.manifest;
    const lim = E.limitsFor(m, app);
    const kv = [['manifest', String(m.manifest)], ['id', m.id], ['version', m.version], ['protocol', m.protocol], ['run', m.run], ['limits', `callSeconds ${m.limits ? m.limits.callSeconds : 'app'}, answerKB ${m.limits ? m.limits.answerKB : 'app'}`], ['permissions', String(m.permissions.length)], ['this call', `${lim.callSeconds} s, ${E.size(lim.answerKB * 1024)}`]];
    const dl = $('[data-ex-manifest]', root);
    dl.innerHTML = '';
    for (const [k, v] of kv) { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); }
  };

  // ---- Allow an update
  allowBtn.addEventListener('click', () => {
    const x = exts[sel];
    if (!x || !x.review) return;
    const added = E.newPerms(x.manifest.permissions, x.s.next.permissions);
    x.manifest = E.manifestOf(x.s, true);
    for (const p of x.manifest.permissions) if (!(p in x.perms) || added.includes(p)) x.perms[p] = true;
    x.review = false;
    x.on = true;
    const msg = `${x.s.name} ${x.manifest.version} allowed with ${x.manifest.permissions.length} permissions.`;
    log(msg, 'ok');
    say(res, msg);
    allowBtn.classList.add('exyay');
    setTimeout(() => allowBtn.classList.remove('exyay'), 900);
    drawList(); drawSel();
  });

  // ---- Remove, with two keys
  removeBtn.addEventListener('click', () => {
    const x = exts[sel];
    if (!x || x.s.kind === 'builtin') return;
    B.confirmKeys({
      ask: `Remove ${x.s.name}?`,
      slideLabel: 'Slide to remove the extension',
      armedLine: 'Both keys turned. Slide all the way to remove it.',
      doneLine: `${x.s.name} is removed from this page`,
      keepLabel: 'Keep it',
      fire: () => {
        exts.splice(sel, 1);
        sel = Math.max(0, Math.min(sel, exts.length - 1));
        log(`${x.s.name} removed. Its program and its settings are gone.`);
        say(res, `${x.s.name} was removed from this page. In the app its folder and its settings are deleted too.`);
        drawList(); drawSel();
      },
    });
  });

  // ---- Run now: one real call in a locked-down worker
  const finish = () => { busy = null; runState.textContent = 'Idle'; runState.className = 'chip mute'; runBtn.disabled = false; runBtn.classList.remove('exbusy'); };
  runBtn.addEventListener('click', () => {
    const x = exts[sel];
    if (!x || busy) return;
    if (x.review) { say(res, `${x.s.name} ${x.s.next.version} will not run until you allow its new permission.`, 'warn'); log(`${x.s.name} not started: version ${x.s.next.version} waits for review.`, 'bad'); return; }
    if (x.picked || !E.HANDLERS[x.s.id]) {
      say(res, `${x.s.name} runs ${x.manifest.run}, a program on your computer. Only the app starts programs; this page checked its manifest and stops there.`, 'warn');
      log(`${x.s.name} not started: its program runs only in the app.`);
      return;
    }
    if (!x.on) { say(res, `${x.s.name} is off. Turn it on in the list to run it.`, 'warn'); return; }
    const allowed = x.manifest.permissions.filter((p) => x.perms[p]);
    const lim = E.limitsFor(x.manifest, app);
    const { msg, sent } = E.request('run', allowed, E.DATA);
    const url = URL.createObjectURL(new Blob([E.workerSource(x.s.id, behaviour)], { type: 'text/javascript' }));
    let w;
    try { w = new Worker(url); } catch { URL.revokeObjectURL(url); say(res, 'This browser would not start a worker, so the call could not run.', 'bad'); return; }
    URL.revokeObjectURL(url);
    const started = performance.now();
    runState.textContent = 'Running'; runState.className = 'chip acc'; runBtn.disabled = true; runBtn.classList.add('exbusy');
    log(`${x.s.name} started as a separate worker, with no network, storage or page access.`);
    log(sent.length ? `Sent: ${sent.join(', ')}${sent.includes('printer') ? ' (access code, serial and passwords removed)' : ''}.` : 'Sent: nothing, because no read permission is allowed.');
    const stop = setTimeout(() => {
      w.terminate();
      log(`${x.s.name} stopped after ${lim.callSeconds} s: no answer within the time limit.`, 'bad');
      say(res, `${x.s.name} did not answer within ${lim.callSeconds} s, so it was stopped. Nothing it was doing was kept.`, 'bad');
      finish();
    }, lim.callSeconds * 1000);
    busy = { w, stop };
    w.addEventListener('message', (ev) => {
      clearTimeout(stop);
      w.terminate();
      const ms = Math.round(performance.now() - started);
      const out = E.checkAnswer(ev.data, allowed, lim);
      if (!out.ok) {
        log(`${x.s.name} answer refused after ${ms} ms: ${out.reason}`, 'bad');
        say(res, out.reason, 'bad');
      } else {
        x.runs += 1;
        const r = out.result;
        log(`${x.s.name} answered in ${ms} ms, ${E.size(out.bytes)}: ${r.message || 'no message'}`, 'ok');
        if (out.applied.length) log(`Applied: ${out.applied.join(', ')}.`, 'ok');
        if (out.refused.length) log(`Refused changes it is not allowed to make: ${out.refused.join(', ')}.`, 'bad');
        if (r.wantsNetwork) log(`Asked to reach ${r.wantsNetwork}. The app opens that one connection when allowed; this page never does.`);
        if (r.saw) log(`It saw only these printer fields: ${r.saw.join(', ')}.`);
        showResult(x, r, out);
        say(res, `${r.message || 'Done.'}${out.refused.length ? ` ${out.refused.length} change was refused because its permission is off.` : ''}`, out.refused.length ? 'warn' : 'ok');
      }
      finish();
    });
    w.addEventListener('error', (ev) => { ev.preventDefault(); clearTimeout(stop); w.terminate(); log(`${x.s.name} failed to start.`, 'bad'); say(res, `${x.s.name} failed to start in this browser.`, 'bad'); finish(); });
    w.postMessage(msg);
  });
  const showResult = (x, r, out) => {
    const pre = $('[data-ex-out]', root);
    pre.hidden = false;
    const shown = Object.assign({}, r);
    if (shown.changes) shown.changes = Object.fromEntries(Object.entries(shown.changes).map(([k, v]) => [k, out.refused.includes(k) ? '(refused)' : v]));
    $('code', pre).textContent = JSON.stringify(shown, null, 2);
  };

  // ---- Limits and test behaviour
  const tl = $('[data-ex-tl]', root);
  const al = $('[data-ex-al]', root);
  const ALS = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096];
  tl.addEventListener('input', () => { app.callSeconds = Number(tl.value); $('[data-ex-tlout]', root).textContent = `${tl.value} s`; drawSel(); });
  al.addEventListener('input', () => { app.answerKB = ALS[Number(al.value)]; $('[data-ex-alout]', root).textContent = E.size(app.answerKB * 1024); drawSel(); });
  B.wireCombo($('[data-ex-beh] .combo', root), (v) => { behaviour = v; log(`The next calls will ${({ normal: 'behave normally', slow: 'never answer', huge: 'answer with 600 KB', error: 'fail with an error' })[v]}.`); });

  // ---- Install from file: checked, listed, never run
  const refused = $('[data-ex-refused]', root);
  const showRefused = (name, problems, from = 'from this computer') => {
    $('[data-ex-rname]', root).textContent = `${name}, ${from}. Nothing was installed or run.`;
    const ul = $('[data-ex-rlist]', root);
    ul.innerHTML = '';
    for (const p of problems) { const li = document.createElement('li'); li.innerHTML = `${icon('error', 's')}<span></span>`; li.lastChild.textContent = p; ul.append(li); }
    log(`${name} refused: ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}.`, 'bad');
    if (typeof refused.showModal === 'function') refused.showModal(); else refused.setAttribute('open', '');
  };
  $('[data-ex-rclose]', root).addEventListener('click', () => refused.close());
  const install = (name, man, from) => {
    const out = E.check(man);
    if (!out.ok) { showRefused(name, out.problems, from); return; }
    const m = out.manifest;
    if (exts.some((x) => x.s.id === m.id)) { say(res, `${m.name} is already in the list. The app would offer it as an update instead.`, 'warn'); return; }
    exts.push({ s: { id: m.id, name: m.name, version: m.version, kind: 'added', by: `From ${name}, checked here`, desc: `Runs ${m.run}. Its manifest passed every check.`, run: m.run, permissions: m.permissions || [] },
      manifest: m, on: false, perms: Object.fromEntries((m.permissions || []).map((p) => [p, false])), review: false, runs: 0, picked: true });
    sel = exts.length - 1;
    log(`${m.name} ${m.version} checked from ${name}: valid, ${out.perms.length} permissions, kept off.`, 'ok');
    say(res, `${m.name} passed the manifest check. It stays off with no permissions: in the app you would read and allow each one first.`);
    drawList(); drawSel();
  };
  const fileIn = $('[data-ex-file]', root);
  $('[data-ex-install]', root).addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    if (f.size > 1024 * 1024) { showRefused(f.name, ['The package is over 1 MB. A manifest check reads small packages only.']); return; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    let text;
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const z = E.zipManifest(bytes);
      if (!z) { showRefused(f.name, ['The package has no manifest.json.']); return; }
      if (z.error) { showRefused(f.name, [z.error]); return; }
      let data = z.data;
      if (z.method === 8) {
        try { data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
        catch { showRefused(f.name, ['The manifest in this package could not be unpacked.']); return; }
      }
      text = new TextDecoder().decode(data);
    } else text = new TextDecoder().decode(bytes);
    install(f.name, text);
  });
  $('[data-ex-trybad]', root).addEventListener('click', () => install(E.REFUSED_SAMPLE.name, E.REFUSED_SAMPLE.manifest, 'a sample made to be refused'));

  // ---- Write your own: a real package to start from
  $('[data-ex-sample]', root).addEventListener('click', () => {
    const manifest = { manifest: 2, id: 'my-first-extension', name: 'My first extension', version: '0.1.0', protocol: E.PROTOCOL, run: 'run.py', limits: { callSeconds: 5, answerKB: 256 }, permissions: ['read-project'] };
    const py = ['# Reads one JSON-RPC 2.0 call per line on standard input and answers on standard output.', 'import json, sys', '', 'for line in sys.stdin:', '    call = json.loads(line)', '    plates = call.get("params", {}).get("project", {}).get("plates", [])', '    answer = {"jsonrpc": "2.0", "id": call["id"], "result": {"message": f"This project has {len(plates)} plates."}}', '    print(json.dumps(answer), flush=True)', ''].join('\n');
    const files = [{ name: 'my-first-extension/manifest.json', data: JSON.stringify(manifest, null, 2) + '\n' }, { name: 'my-first-extension/run.py', data: py }];
    let blob;
    if (X && X.zip) blob = new Blob([X.zip(files)], { type: 'application/zip' });
    else { toast('The package maker did not load, so only the manifest is saved.', { kind: 'warn' }); blob = new Blob([files[0].data], { type: 'application/json' }); }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = X && X.zip ? 'my-first-extension.bsgx' : 'manifest.json';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    log('Saved a starter package with a manifest and a Python program.', 'ok');
  });

  log('Extension examples ready. Six samples are loaded; nothing here is kept after you leave.');
  drawList(); drawSel();
  runState.textContent = 'Idle';
})();

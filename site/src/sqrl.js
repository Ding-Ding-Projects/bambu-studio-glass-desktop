// The page "Windows installer release check": the release's own checks run on a sample release, or on
// release files of the person's own read in this tab. Required assets, the Squirrel RELEASES list with
// real SHA-1 and sizes, SHA256SUMS.txt with real SHA-256, the updater's check of a downloaded
// Setup.exe, and Setup.exe's first run (rules in sqrl-core.js). Nothing is uploaded or stored.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-sq]');
  const B = window.BSG;
  const S = window.BSG_SQRL;
  if (!root || !B || !S || !window.crypto || !crypto.subtle) return;
  const { $, $$, icon, esc, toast } = B;
  const version = root.dataset.version || '0.1.0';
  const motion = () => document.documentElement.dataset.motion === 'full';
  const wait = (ms) => new Promise((r) => setTimeout(r, motion() ? ms : 0));
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} bytes`);
  const saveText = (text, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  };

  let files = [];
  let own = false;
  let scenario = 'ok';
  let last = null;
  const list = $('[data-sq-list]', root);
  const relArea = $('[data-sq-rel]', root);
  const res = $('[data-sq-res]', root);
  const steps = $$('[data-sq-step]', root);
  const reasons = $('[data-sq-reasons]', root);
  const source = $('[data-sq-source]', root);

  const hashAll = async (arr) => {
    for (const f of arr) {
      f.size = f.bytes.length;
      f.sha1 = await S.sha1(f.bytes);
      f.sha256 = await S.sha256(f.bytes);
    }
    return arr;
  };
  const drawList = () => {
    $('[data-sq-count]', root).textContent = `${files.length} ${files.length === 1 ? 'file' : 'files'}`;
    list.innerHTML = files.map((f) => {
      const req = S.REQUIRED.find((r) => r.re.test(f.name));
      return `<li data-item data-text="${esc(`${f.name} ${f.kind || ''}`)}" class="sqf"><span class="vdicon acc" aria-hidden="true">${icon(/\.nupkg$/i.test(f.name) ? 'database' : /RELEASES$/i.test(f.name) ? 'list' : /\.pdf$/i.test(f.name) ? 'pdf' : 'file', 's')}</span><span class="w"><strong>${esc(f.name)}</strong><span class="cap">${esc(f.kind || 'Your file')}, ${kb(f.size)}</span><code class="sqh">SHA-256 ${esc(f.sha256.slice(0, 16))}…</code></span>${req ? `<span class="chip ok">${icon('check', 's')}<span>Required</span></span>` : ''}</li>`;
    }).join('');
    document.dispatchEvent(new Event('bsg:lists'));
  };
  const relFile = () => files.find((f) => /^RELEASES$/i.test(f.name));

  // The sample release, then the chosen problem laid on it
  const loadSample = async () => {
    own = false;
    const set = await hashAll(S.SAMPLE(version));
    let pk = set.filter((f) => /\.nupkg$/i.test(f.name));
    let text = S.releasesText(pk);
    if (scenario === 'missing-delta') set.splice(set.findIndex((f) => /-delta\.nupkg$/.test(f.name)), 1);
    if (scenario === 'missing-asset') set.splice(set.findIndex((f) => /-x64\.exe$/.test(f.name)), 1);
    if (scenario === 'changed') {
      const full = set.find((f) => /-full\.nupkg$/.test(f.name));
      full.bytes = full.bytes.slice();
      full.bytes[100] ^= 1;
      await hashAll([full]);
    }
    const rel = { name: 'RELEASES', kind: 'Squirrel package list', text, bytes: new TextEncoder().encode(text) };
    await hashAll([rel]);
    files = [...set.slice(0, 2), rel, ...set.slice(2)];
    relArea.value = text;
    source.textContent = 'Sample release, made in this tab with fixed bytes so every hash is real.';
    drawList();
    reset();
  };
  const reset = () => {
    for (const s of steps) s.dataset.state = 'idle';
    res.hidden = true;
    reasons.innerHTML = '';
    last = null;
    $('[data-sq-dl]', root).hidden = true;
    drawUpdater();
  };

  // The release check, step by step
  const runCheck = async () => {
    const rel = relFile();
    if (rel) { rel.text = relArea.value; rel.bytes = new TextEncoder().encode(rel.text); await hashAll([rel]); }
    const out = S.releaseCheck(files);
    for (const s of steps) s.dataset.state = 'idle';
    res.hidden = true;
    reasons.innerHTML = '';
    const outcome = [out.required.every((r) => r.ok), out.packages.ok, out.ok];
    let blocked = false;
    for (let i = 0; i < steps.length; i++) {
      steps[i].dataset.state = 'run';
      await wait(500);
      const ok = !blocked && outcome[i];
      steps[i].dataset.state = blocked ? 'skip' : ok ? 'ok' : 'bad';
      if (!ok) blocked = true;
    }
    last = out;
    if (out.ok) {
      say(res, `Release check passed. The Download page offers Setup.exe, and SHA256SUMS.txt lists all ${files.length} files.`, 'ok');
      $('[data-sq-dl]', root).hidden = false;
      if (motion()) { root.classList.remove('sqwin'); void root.offsetWidth; root.classList.add('sqwin'); }
    } else {
      say(res, 'Release blocked. No other installer is offered in its place.', 'bad');
      reasons.innerHTML = out.reasons.map((r) => `<li>${icon('error', 's')}<span>${esc(r)}</span></li>`).join('');
    }
    drawUpdater();
  };

  // The updater: a downloaded Setup.exe is started only if it matches SHA256SUMS.txt
  let transit = 'same';
  const drawUpdater = async () => {
    const box = $('[data-sq-upd]', root);
    if (!last || !last.ok) { say(box, 'Run a release check that passes first. A blocked release gives the updater nothing to fetch.', 'warn'); return; }
    const setup = files.find((f) => S.REQUIRED[0].re.test(f.name));
    let bytes = setup.bytes;
    if (transit === 'changed') { bytes = bytes.slice(); bytes[7] ^= 0x20; }
    if (transit === 'missing') { say(box, S.checkSetup(last.sums.split('\r\n').filter((l) => !l.endsWith(setup.name)).join('\r\n'), setup.name, '').message, 'bad'); return; }
    const got = await S.sha256(bytes);
    const r = S.checkSetup(last.sums, setup.name, got);
    say(box, r.message, r.ok ? 'ok' : 'bad');
  };

  // Setup.exe's first run
  const firstRun = async () => {
    const ol = $('[data-sq-run]', root);
    ol.innerHTML = S.FIRST_RUN(version).map((s) => `<li data-state="idle"><span class="mcdot" aria-hidden="true">${icon('check', 's')}</span><span class="w"><strong>${esc(s.t)}</strong><span class="cap">${esc(s.d)}</span></span></li>`).join('');
    $('[data-sq-warnbox]', root).hidden = true;
    for (const li of $$('li', ol)) { li.dataset.state = 'run'; await wait(450); li.dataset.state = 'ok'; }
    say($('[data-sq-runres]', root), `Installed for this user in %LocalAppData%\\BambuStudioGlass\\app-${version}, with no administrator rights. Sample run: nothing was installed.`, 'ok');
  };

  // Wiring
  B.wireCombo($('[data-sq-scn] .combo', root), (v) => { scenario = v; loadSample(); });
  $('[data-sq-check]', root).addEventListener('click', runCheck);
  $('[data-sq-sample]', root).addEventListener('click', () => { loadSample(); toast('The sample release is back.'); });
  relArea.addEventListener('input', () => { for (const s of steps) s.dataset.state = 'idle'; res.hidden = true; reasons.innerHTML = ''; last = null; drawUpdater(); });
  $('[data-sq-make]', root).addEventListener('click', () => {
    relArea.value = S.releasesText(files.filter((f) => /\.nupkg$/i.test(f.name)));
    relArea.dispatchEvent(new Event('input'));
    toast('RELEASES was written again from the packages here.');
  });
  const pick = $('[data-sq-file]', root);
  $('[data-sq-own]', root).addEventListener('click', () => pick.click());
  pick.addEventListener('change', async () => {
    const chosen = [...pick.files].slice(0, 30);
    pick.value = '';
    if (!chosen.length) return;
    const big = chosen.find((f) => f.size > 512 * 1048576);
    if (big) { toast(`${big.name} is over 512 MB, so it was not read.`, { kind: 'warn' }); return; }
    source.textContent = `Reading ${chosen.length} ${chosen.length === 1 ? 'file' : 'files'} in this tab…`;
    const read = [];
    for (const f of chosen) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const item = { name: f.name, bytes, kind: 'Your file' };
      if (/^RELEASES$/i.test(f.name)) item.text = new TextDecoder().decode(bytes);
      read.push(item);
    }
    files = await hashAll(read);
    own = true;
    const rel = relFile();
    relArea.value = rel ? rel.text : '';
    source.textContent = `${files.length} of your files, read and hashed in this tab. Nothing was uploaded.`;
    drawList();
    reset();
  });
  $('[data-sq-sums]', root).addEventListener('click', () => { if (last && last.ok) saveText(last.sums, 'SHA256SUMS.txt'); });
  $('[data-sq-relsave]', root).addEventListener('click', () => saveText(relArea.value.replace(/\r?\n/g, '\r\n'), 'RELEASES'));
  for (const b of $$('[data-sq-transit] button', root)) b.addEventListener('click', () => {
    for (const o of $$('[data-sq-transit] button', root)) o.setAttribute('aria-pressed', String(o === b));
    transit = b.dataset.value;
    drawUpdater();
  });
  $('[data-sq-start]', root).addEventListener('click', () => { $('[data-sq-warnbox]', root).hidden = false; $('[data-sq-runres]', root).hidden = true; $('[data-sq-run]', root).innerHTML = ''; });
  $('[data-sq-anyway]', root).addEventListener('click', firstRun);
  $('[data-sq-cancel]', root).addEventListener('click', () => { $('[data-sq-warnbox]', root).hidden = true; say($('[data-sq-runres]', root), 'Setup did not run. Nothing changed.', 'warn'); });
  $('[data-sq-warntext]', root).textContent = S.UNSIGNED;
  $('[data-sq-events]', root).innerHTML = S.EVENTS.map((e) => `<li data-item data-text="${esc(`${e.arg} ${e.does}`)}"><code>${esc(e.arg)}</code><span class="w"><span>${esc(e.does)}</span></span><span class="chip ${e.action ? 'ok' : ''}">${icon(e.action ? 'okcircle' : 'play', 's')}<span>${e.action ? `${e.action === 'quit' ? 'Quits' : 'Handled'}, then quits` : 'Window opens'}</span></span></li>`).join('').replace(/Quits, then quits/g, 'Quits at once');
  document.dispatchEvent(new Event('bsg:lists'));
  // Who can update itself: only a copy that Setup installed has Update.exe one folder up
  const localSetup = `C:\\Users\\you\\AppData\\Local\\BambuStudioGlass\\app-${version}\\BambuStudioGlass.exe`;
  const portable = `C:\\Users\\you\\Downloads\\BambuStudio-Glass-${version}-x64.exe`;
  const exists = (p) => p === 'C:\\Users\\you\\AppData\\Local\\BambuStudioGlass\\Update.exe';
  $('[data-sq-who]', root).innerHTML = [[localSetup, 'Installed by Setup.exe'], [portable, 'Portable .exe']].map(([p, l]) => {
    const yes = S.installedBySetup(p, exists);
    return `<li><span class="w"><strong>${esc(l)}</strong><code class="sqh">${esc(p)}</code></span><span class="chip ${yes ? 'ok' : 'warn'}">${icon(yes ? 'download' : 'info', 's')}<span>${yes ? 'Installs updates itself' : 'Shows updates, you download'}</span></span></li>`;
  }).join('');

  loadSample();
})();

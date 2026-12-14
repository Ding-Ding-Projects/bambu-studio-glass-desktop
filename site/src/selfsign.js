// The page "Signing only where it is required": which outputs a format forces to be signed, a project
// key made in this tab, a real CRX3 package signed with it and checked the way a browser checks it,
// and a scan for private key material in files (rules in selfsign-core.js). Nothing is uploaded.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-ss]');
  const B = window.BSG;
  const S = window.BSG_SIGN;
  const X = window.BSG_EXPORT;
  if (!root || !B || !S || !window.crypto || !crypto.subtle) return;
  const { $, $$, icon, esc, toast } = B;
  const motion = () => document.documentElement.dataset.motion === 'full';
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const save = (bytes, name, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  };
  const clock = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());

  // Outputs and whether each must be signed
  let show = 'all';
  const drawOutputs = () => {
    const rows = S.OUTPUTS.filter((o) => show === 'all' || (show === 'need' ? o.need : show === 'none' ? !o.need : !o.here));
    $('[data-ss-outs]', root).innerHTML = rows.map((o) => `<li data-item data-text="${esc(`${o.name} ${o.kind} ${o.why}`)}" class="ssout${o.need ? ' need' : ''}"><span class="vdicon ${o.need ? 'acc' : ''}" aria-hidden="true">${icon(o.need ? 'key' : 'file', 's')}</span><span class="w"><strong>${esc(o.name)}</strong><span class="cap">${esc(o.kind)}. ${esc(o.why)}</span></span><span class="chip ${o.need ? 'ok' : ''}">${icon(o.need ? 'lock' : 'circle', 's')}<span>${o.need ? (o.here ? 'Signed' : 'Must be signed') : 'Left unsigned'}</span></span></li>`).join('');
    $('[data-ss-outcount]', root).textContent = `${rows.length} of ${S.OUTPUTS.length} outputs. ${S.OUTPUTS.filter((o) => o.here && o.need).length} in this release must be signed.`;
    document.dispatchEvent(new Event('bsg:lists'));
  };
  B.wireCombo($('[data-ss-show] .combo', root), (v) => { show = v; drawOutputs(); });

  // The project key, made in this tab
  let keys = null;
  let spki = null;
  const keyBox = $('[data-ss-key]', root);
  const makeKey = async () => {
    const btn = $('[data-ss-make]', root);
    btn.disabled = true;
    keyBox.dataset.state = 'run';
    $('[data-ss-fp]', root).textContent = 'Making an RSA 4096 key in this tab…';
    try {
      keys = await S.makeKey(4096);
      spki = await S.spkiOf(keys.publicKey);
      $('[data-ss-fp]', root).textContent = await S.fingerprint(spki);
      $('[data-ss-made]', root).textContent = `Self-signed and owned by this project. RSA 4096, made ${clock()} Eastern, in this tab.`;
      keyBox.dataset.state = 'ok';
      for (const b of $$('[data-ss-needkey]', root)) b.disabled = false;
      crx = null;
      $('[data-ss-crxres]', root).hidden = true;
    } catch (e) {
      keyBox.dataset.state = 'idle';
      $('[data-ss-fp]', root).textContent = 'This browser could not make the key.';
    }
    btn.disabled = false;
    btn.lastChild.textContent = 'Make a new key';
  };
  $('[data-ss-make]', root).addEventListener('click', makeKey);
  $('[data-ss-copy]', root).addEventListener('click', async () => {
    if (!spki) return;
    try { await navigator.clipboard.writeText($('[data-ss-fp]', root).textContent); toast('Fingerprint copied.'); } catch { toast('The browser did not allow copying.', { kind: 'warn' }); }
  });
  $('[data-ss-pub]', root).addEventListener('click', () => { if (spki) save(S.pem(spki), 'project-public-key.pem', 'application/x-pem-file'); });
  B.wireCombo($('[data-ss-store] .combo', root), (v) => { $('[data-ss-storenote]', root).textContent = S.STORES.find((s) => s.value === v).note; });

  // A real CRX3 package: sign, change a byte if asked, then check it the way a browser does
  let crx = null;
  let changed = false;
  const sampleZip = () => {
    const manifest = { manifest_version: 3, name: 'Bambu Studio Glass helper', version: '0.1.0', description: 'Sample extension package for the signing example.' };
    return X && X.zip ? X.zip([{ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) + '\n' }, { name: 'README.txt', data: 'Sample package made on the Bambu Studio Glass website.\n' }]) : new Uint8Array([80, 75, 5, 6, ...new Array(18).fill(0)]);
  };
  const crxSteps = $$('[data-ss-cstep]', root);
  const verify = async () => {
    const res = $('[data-ss-crxres]', root);
    if (!crx) return;
    const bytes = crx.bytes.slice();
    if (changed) bytes[bytes.length - 30] ^= 1;
    for (const s of crxSteps) s.dataset.state = 'run';
    const out = await S.verifyCrx(bytes);
    for (let i = 0; i < crxSteps.length; i++) {
      if (motion()) await new Promise((r) => setTimeout(r, 220));
      crxSteps[i].dataset.state = out.ok || i < crxSteps.length - 1 ? 'ok' : 'bad';
    }
    say(res, out.ok ? `${out.message} Extension id ${out.id}.` : out.message, out.ok ? 'ok' : 'bad');
  };
  $('[data-ss-sign]', root).addEventListener('click', async () => {
    if (!keys) return;
    crx = await S.makeCrx(sampleZip(), keys);
    $('[data-ss-crxinfo]', root).textContent = `bambu-studio-glass-helper.crx, ${crx.bytes.length} bytes, extension id ${crx.id}.`;
    for (const b of $$('[data-ss-needcrx]', root)) b.disabled = false;
    await verify();
  });
  $('[data-ss-verify]', root).addEventListener('click', verify);
  const flipBtn = $('[data-ss-flip]', root);
  flipBtn.addEventListener('click', () => {
    changed = flipBtn.getAttribute('aria-checked') !== 'true';
    flipBtn.setAttribute('aria-checked', String(changed));
    if (crx) verify();
  });
  $('[data-ss-savecrx]', root).addEventListener('click', () => { if (crx) save(crx.bytes, 'bambu-studio-glass-helper.crx', 'application/x-chrome-extension'); });
  // Check a CRX file of the person's own
  const pick = $('[data-ss-file]', root);
  $('[data-ss-own]', root).addEventListener('click', () => pick.click());
  pick.addEventListener('change', async () => {
    const f = pick.files[0];
    pick.value = '';
    if (!f) return;
    if (f.size > 200 * 1048576) { toast('That file is over 200 MB, so it was not read.', { kind: 'warn' }); return; }
    const out = await S.verifyCrx(new Uint8Array(await f.arrayBuffer()));
    say($('[data-ss-ownres]', root), `${f.name}: ${out.message}${out.ok ? ` Extension id ${out.id}.` : ''}`, out.ok ? 'ok' : 'bad');
  });

  // Scan for private key material
  let scanFiles = S.SAMPLE_FILES.slice();
  const drawScan = () => {
    const rows = scanFiles.map((f) => S.scanText(f.name, f.text));
    const bad = rows.filter((r) => r.found.length).length;
    const chip = $('[data-ss-scanchip]', root);
    chip.className = `chip ${bad ? 'warn' : 'ok'}`;
    chip.innerHTML = `${icon(bad ? 'warn' : 'verified', 's')}<span>${bad ? `${bad} ${bad === 1 ? 'file holds' : 'files hold'} key material` : 'No key material found'}</span>`;
    $('[data-ss-scan]', root).innerHTML = rows.map((r) => `<li data-item data-text="${esc(`${r.name} ${r.found.map((x) => x.what).join(' ')}`)}" class="${r.found.length ? 'bad' : ''}"><span class="vdicon ${r.found.length ? '' : 'acc'}" aria-hidden="true">${icon(r.found.length ? 'error' : 'okcircle', 's')}</span><span class="w"><strong>${esc(r.name)}</strong><span class="cap">${r.found.length ? r.found.map((x) => `${esc(x.what)}${x.line ? `, line ${x.line}` : ''}`).join('; ') : `${r.lines} lines, clean`}</span></span></li>`).join('');
    document.dispatchEvent(new Event('bsg:lists'));
  };
  const leakBtn = $('[data-ss-leak]', root);
  leakBtn.addEventListener('click', () => {
    const on = leakBtn.getAttribute('aria-checked') !== 'true';
    leakBtn.setAttribute('aria-checked', String(on));
    scanFiles = scanFiles.filter((f) => f.name !== S.LEAK_SAMPLE.name);
    if (on) scanFiles.push(S.LEAK_SAMPLE);
    drawScan();
  });
  const scanPick = $('[data-ss-scanfile]', root);
  $('[data-ss-scanown]', root).addEventListener('click', () => scanPick.click());
  scanPick.addEventListener('change', async () => {
    const chosen = [...scanPick.files].slice(0, 200);
    scanPick.value = '';
    if (!chosen.length) return;
    const read = [];
    for (const f of chosen) {
      if (f.size > 20 * 1048576) { read.push({ name: f.webkitRelativePath || f.name, text: '' }); continue; }
      read.push({ name: f.webkitRelativePath || f.name, text: new TextDecoder().decode(new Uint8Array(await f.arrayBuffer())) });
    }
    scanFiles = read;
    leakBtn.setAttribute('aria-checked', 'false');
    $('[data-ss-scansrc]', root).textContent = `${read.length} of your files, scanned in this tab. Nothing was uploaded, and no key is shown.`;
    drawScan();
  });
  $('[data-ss-scanreset]', root).addEventListener('click', () => { scanFiles = S.SAMPLE_FILES.slice(); leakBtn.setAttribute('aria-checked', 'false'); $('[data-ss-scansrc]', root).textContent = 'Sample project files.'; drawScan(); });

  $('[data-ss-statement]', root).textContent = S.STATEMENT;
  drawOutputs();
  drawScan();
})();

// The page "Everything bundled, works offline": a real check of every file this page loaded, the
// app's own lookup for each bundled tool with the network on or off, the first build's downloads,
// and a SHA-256 check of a download (rules in bundle-core.js). Nothing is fetched.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-bn]');
  const B = window.BSG;
  const N = window.BSG_BUNDLE;
  if (!root || !B || !N) return;
  const { $, $$, icon, esc } = B;
  const kb = (n) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

  // This website, from the browser's own record of what it loaded
  const online = () => {
    const c = $('[data-bn-online]', root);
    c.className = `chip ${navigator.onLine ? 'ok' : 'warn'}`;
    c.innerHTML = `${icon(navigator.onLine ? 'globe' : 'cloud', 's')}<span>${navigator.onLine ? 'Online' : 'Offline'}</span>`;
  };
  const checkSite = () => {
    const entries = (performance.getEntriesByType ? performance.getEntriesByType('resource') : []).concat(performance.getEntriesByType ? performance.getEntriesByType('navigation') : []);
    const r = N.sameSite(entries, location.origin);
    $('[data-bn-sitehead]', root).textContent = r.others ? `${r.others} of ${r.files.length} files came from another site` : `All ${r.files.length} files came from this website`;
    $('[data-bn-sitehead]', root).dataset.state = r.others ? 'bad' : 'ok';
    $('[data-bn-files]', root).innerHTML = r.files.map((f) => `<li data-item data-text="${esc(f.name)} ${esc(f.type)}" data-state="${f.own ? 'ok' : 'bad'}"><span class="lrfi" aria-hidden="true">${icon(f.own ? 'check' : 'warn', 's')}</span><span class="w"><code>${esc(f.name)}</code><span class="cap">${esc(f.type)}${f.bytes ? `, ${kb(f.bytes)}` : ''}</span></span></li>`).join('');
    document.dispatchEvent(new Event('bsg:lists'));
    online();
  };
  addEventListener('online', online);
  addEventListener('offline', online);
  $('[data-bn-recheck]', root).addEventListener('click', checkSite);

  // The app's tools
  let network = true;
  let missing = '';
  let envVar = '';
  let kept = false;
  const netSw = $('[data-bn-net]', root);
  const keptSw = $('[data-bn-kept]', root);
  const flip = (sw) => { const on = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', String(on)); return on; };
  netSw.addEventListener('click', () => { network = flip(netSw); draw(); });
  keptSw.addEventListener('click', () => { kept = flip(keptSw); draw(); });
  const missCombo = $('[data-bn-miss] .combo', root);
  const envCombo = $('[data-bn-env] .combo', root);
  B.wireCombo(missCombo, (v) => { missing = v; draw(); });
  B.wireCombo(envCombo, (v) => { envVar = v; draw(); });
  const pickFirst = (combo) => {
    const opts = $$('[role=option]', combo);
    for (const o of opts) o.setAttribute('aria-selected', String(o === opts[0]));
    $('.combo-btn span', combo).textContent = opts[0].dataset.label;
  };
  $('[data-bn-reset]', root).addEventListener('click', () => {
    network = true; missing = ''; envVar = ''; kept = false;
    netSw.setAttribute('aria-checked', 'true');
    keptSw.setAttribute('aria-checked', 'false');
    pickFirst(missCombo);
    pickFirst(envCombo);
    draw();
  });

  const RES = { found: ['okcircle', 'Found'], missing: ['x', 'Not there'], skip: ['time', 'Not looked at'] };
  function draw() {
    const env = envVar ? { [envVar]: `D:\\tools\\${N.TOOLS.find((t) => t.env === envVar).file}` } : {};
    const all = N.resolveAll({ missing: missing ? [missing] : [], env });
    const found = all.filter((r) => r.found).length;
    const pill = $('[data-bn-pill]', root);
    pill.dataset.state = network ? 'on' : 'off';
    pill.innerHTML = `${icon(network ? 'globe' : 'cloud', 's')}<span>${network ? 'Online' : 'Offline'}</span>`;
    $('[data-bn-resolved]', root).textContent = `${found} of ${all.length}`;
    $('[data-bn-resolved]', root).dataset.state = found === all.length ? 'ok' : 'bad';
    $('[data-bn-tools]', root).innerHTML = all.map((r) => {
      const t = r.tool;
      const where = r.found ? (r.found.kind === 'env' ? `From ${t.env}` : 'Bundled copy') : 'Missing';
      return `<li data-item data-text="${esc(`${t.name} ${t.file} ${t.env}`)}" data-state="${r.found ? 'ok' : 'bad'}">
  <div class="bnth"><span class="lrfi" aria-hidden="true">${icon(t.id === 'ffmpeg' ? 'eye' : t.id === 'slicer' ? 'grid' : 'desktop', 's')}</span><span class="w"><strong>${esc(t.name)}</strong><code class="cap">${esc(t.file)}${t.also ? ` ${esc(t.also)}` : ''}</code></span><span class="chip ${r.found ? 'ok' : 'bad'}">${icon(r.found ? 'check' : 'x', 's')}<span>${esc(where)}</span></span></div>
  <p class="cap">${esc(t.uses)}.</p>
  <ol class="bnlook">${r.looked.map((k, n) => `<li data-res="${k.res}"><span class="mcdot" aria-hidden="true">${n + 1}</span><span class="w"><span>${esc(k.label)}</span><code>${esc(k.path)}</code></span><span class="chip ${k.res === 'found' ? 'ok' : k.res === 'missing' ? 'mute' : 'mute'}">${icon(RES[k.res][0], 's')}<span>${RES[k.res][1]}</span></span></li>`).join('')}</ol>
  <p class="bnnote" data-state="${r.found ? 'ok' : 'bad'}">${icon(r.found ? 'okcircle' : 'warn', 's')}<span>${esc(r.message)}${!network && r.found ? ' Still works with the network off.' : ''}</span></p>
</li>`;
    }).join('');
    $('[data-bn-build]', root).innerHTML = N.BUILD.map((b) => {
      const p = N.prepare(b, { network, kept });
      return `<li data-state="${p.state}"><span class="mcdot" aria-hidden="true">${p.state === 'bad' ? icon('x', 's') : p.state === 'ok' ? icon('check', 's') : icon('download', 's')}</span><span class="w"><strong>${esc(b.name)} ${esc(b.version)}</strong><span class="cap">${esc(p.text)}</span><code class="cap">${esc(b.file)}</code></span></li>`;
    }).join('');
    document.dispatchEvent(new Event('bsg:lists'));
  }

  // A download picked for an offline build
  $('[data-bn-pick]', root).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const box = $('[data-bn-idres]', root);
    box.dataset.state = 'busy';
    $('[data-bn-idt]', root).textContent = `Working out the SHA-256 of ${f.name}`;
    const r = await N.identify(f.name, new Uint8Array(await f.arrayBuffer()));
    box.dataset.state = r.ok ? 'ok' : 'bad';
    $('[data-bn-idi]', root).innerHTML = icon(r.ok ? 'verified' : 'warn', 's');
    $('[data-bn-idt]', root).textContent = `${f.name}: ${r.text}`;
    $('[data-bn-ids]', root).textContent = `SHA-256 ${r.sum}`;
  });

  checkSite();
  addEventListener('load', () => setTimeout(checkSite, 300));
  draw();
})();

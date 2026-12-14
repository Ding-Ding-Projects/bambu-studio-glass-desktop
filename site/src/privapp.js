// The page "Website as a desktop app": the visibility what-if, the rule checked against this
// website for real, the real content list, the route each visibility takes, a window that opens
// three real pages and checks every file they loaded, and the desktop wrapper saved as a zip
// (rules in privapp-core.js). Nothing is fetched.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-pa]');
  const B = window.BSG;
  const P = window.BSG_PRIVAPP;
  if (!root || !B || !P) return;
  const { $, $$, icon, esc } = B;

  let priv = false;
  let route = 0;
  const checks = {};
  const rows = P.inventory(window.BSG_INDEX);
  const c = P.counts(rows);

  // The real content
  const inv = () => {
    $('[data-pa-inv]', root).innerHTML = rows.map((r) => `<li data-item data-text="${esc(r.name)} ${esc(r.kind)}"><span class="paik" aria-hidden="true">${icon(r.kind === 'Page' ? 'home' : r.kind === 'Docs article' ? 'book' : 'article', 's')}</span><span class="w"><a href="${esc(r.url)}">${esc(r.name)}</a><span class="cap">${esc(r.kind)}</span></span><span class="chip ${priv ? 'acc' : 'mute'}">${icon(priv ? 'desktop' : 'globe', 's')}<span>${priv ? 'In the package' : 'On the hosted site'}</span></span></li>`).join('');
    $('[data-pa-invcap]', root).textContent = `${c.Page || 0} pages, ${c['Docs article'] || 0} docs articles and ${c['Feature article'] || 0} feature articles, read from this website's own search index.`;
    document.dispatchEvent(new Event('bsg:lists'));
  };
  checks.content = rows.length && c['Docs article'] && c['Feature article'] ? 'ok' : 'bad';

  // This page's own files, as a first offline check
  const own = () => {
    const entries = performance.getEntriesByType ? performance.getEntriesByType('resource') : [];
    const r = P.offline(entries.map((e) => ({ name: e.name })), location.origin);
    if (!checks.offline) checks.offline = r.remote ? 'bad' : 'ok';
  };

  const render = () => {
    const d = P.decide(priv, checks);
    root.dataset.priv = String(priv);
    $('[data-pa-scopelbl]', root).textContent = priv ? 'What-if: the rule would apply' : 'Out of scope for this website today';
    $('[data-pa-scopelbl]', root).className = `chip ${priv ? 'acc' : 'warn'}`;
    $('[data-pa-scope]', root).textContent = priv
      ? 'If this repository were private, its website would ship as a packaged desktop app, because hosting a private repository\'s pages needs a paid plan.'
      : 'This repository is public, so its website is hosted on GitHub Pages. The rule applies only if the repository becomes private.';
    $('[data-pa-head]', root).textContent = d.title;
    const word = { ok: 'Met', bad: 'Not met', acc: 'In the wrapper' };
    $('[data-pa-rules]', root).innerHTML = d.rules.map((r) => `<li data-state="${r.state}"><span class="mcsi" aria-hidden="true">${icon(r.state === 'ok' ? 'check' : r.state === 'bad' ? 'error' : 'info', 's')}</span><span class="w"><strong>${esc(r.text)}</strong><span class="cap">${word[r.state]}${r.id === 'launch' && r.state === 'acc' ? ': open the window below to check it here' : ''}</span></span></li>`).join('');
    const s = P.steps(priv);
    $('[data-pa-flowcap]', root).textContent = priv ? 'What-if route for a private repository' : 'The route this public repository takes';
    $('[data-pa-steps]', root).innerHTML = s.map((x, i) => `<li data-state="${priv ? 'acc' : 'ok'}" style="--d:${(i * 0.07).toFixed(2)}s"><span class="mcdot">${i + 1}</span><span class="w"><strong>${esc(x.title)}</strong><span class="cap">${esc(x.sub)}</span></span></li>`).join('');
    $('[data-pa-wintitle]', root).textContent = priv ? 'Packaged desktop app, what-if' : 'Hosted site on GitHub Pages';
    $('[data-pa-launch] span', root).textContent = priv ? 'Open the package\'s three pages' : 'Open the hosted site\'s three pages';
    $$('[data-pa-vis] button', root).forEach((b, i) => b.setAttribute('aria-pressed', String(i === (priv ? 1 : 0))));
    inv();
  };

  // The window: real pages of this website, in a frame
  const frame = $('[data-pa-frame]', root);
  const addr = $('[data-pa-addr]', root);
  const show = (i) => {
    route = i;
    $$('[data-pa-route] button', root).forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
    addr.textContent = P.ROUTES[i].path;
    frame.src = P.ROUTES[i].path;
  };
  $$('[data-pa-route] button', root).forEach((b, i) => b.addEventListener('click', () => show(i)));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const loaded = () => new Promise((res) => { const t = setTimeout(res, 8000); frame.addEventListener('load', () => { clearTimeout(t); res(); }, { once: true }); });

  $('[data-pa-launch]', root).addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    const out = $('[data-pa-result]', root);
    out.dataset.state = 'busy';
    $('[data-pa-rt]', root).textContent = 'Opening the pages';
    const res = [];
    let remote = 0;
    let files = 0;
    for (let i = 0; i < P.ROUTES.length; i += 1) {
      const p = loaded();
      show(i);
      await p;
      await wait(500);
      let title = '';
      let r = { files: [], remote: 0 };
      try {
        const w = frame.contentWindow;
        title = w.document.title;
        const nav = w.performance.getEntriesByType('navigation');
        const ent = w.performance.getEntriesByType('resource').concat(nav);
        r = P.offline(ent.map((e) => ({ name: e.name })), location.origin);
      } catch (e) { r = { files: [], remote: 1 }; }
      files += r.files.length;
      remote += r.remote;
      res.push({ label: P.ROUTES[i].label, title, n: r.files.length, remote: r.remote });
    }
    checks.offline = remote ? 'bad' : 'ok';
    checks.launch = res.every((x) => x.title) ? 'ok' : 'bad';
    out.dataset.state = remote || checks.launch === 'bad' ? 'bad' : 'ok';
    $('[data-pa-rt]', root).textContent = remote ? `${remote} of ${files} files came from another site` : `3 of 3 pages opened, all ${files} files from this website`;
    $('[data-pa-rs]', root).textContent = res.map((x) => `${x.label}: ${x.n} files${x.remote ? `, ${x.remote} remote` : ''}`).join(' · ');
    btn.disabled = false;
    render();
    B.toast(remote ? 'Some files came from another site' : 'Every page opened from this website alone');
  });

  // Save the wrapper
  $('[data-pa-save]', root).addEventListener('click', () => {
    const files = P.wrapperFiles();
    const blob = new Blob([window.BSG_EXPORT.zip(files)], { type: 'application/zip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'private-app.zip';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    B.toast(`Saved private-app.zip, ${files.length} files`);
  });
  $('[data-pa-files]', root).innerHTML = P.wrapperFiles().map((f) => `<li><span class="paik" aria-hidden="true">${icon('file', 's')}</span><span class="w"><code>${esc(f.name)}</code><span class="cap">${(f.data.length / 1024).toFixed(1)} KB</span></span></li>`).join('');

  $$('[data-pa-vis] button', root).forEach((b, i) => b.addEventListener('click', () => { priv = i === 1; render(); }));
  own();
  render();
  show(0);
})();

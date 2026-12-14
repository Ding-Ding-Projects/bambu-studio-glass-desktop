// The page "Employment resume label": the example job app follows the toggle (kept on the next visit),
// every string shows before and after with the reason, and any pasted strings are checked the same way
// (rules in joblabel-core.js). Nothing is sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-jl]');
  const B = window.BSG;
  const J = window.BSG_JOBLABEL;
  if (!root || !B || !J) return;
  const { $, icon, esc, toast, wireCombo } = B;

  const KEY = 'bsg-joblabel';
  const readOn = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v.on === 'boolean' ? v.on : true; } catch { return true; } };
  const keepOn = (on) => { try { localStorage.setItem(KEY, JSON.stringify({ schemaVersion: 1, on })); return true; } catch { toast('This browser would not keep the choice.', { kind: 'warn' }); return false; } };

  let on = readOn();
  let show = 'all';
  let entries = J.SAMPLE.slice();
  const src = $('[data-jl-src]', root);
  const toText = (list) => list.map((e) => `${e.kind}: ${e.text}`).join('\n');
  src.value = toText(entries);

  const pick = (kind, base) => (J.apply([{ kind, text: base }], on)[0].out);

  const drawApp = () => {
    $('[data-jl-wintitle]', root).textContent = pick('title', 'Hiring desk, resumes');
    $('[data-jl-nav]', root).textContent = pick('label', 'Resume');
    $('[data-jl-head]', root).textContent = pick('label', 'Your resume and cover letter');
    $('[data-jl-sub]', root).textContent = pick('label', 'Add the resume you want employers to see.');
    $('[data-jl-fname]', root).textContent = pick('file', 'Jordan_Lee_CV_2026.pdf');
    $('[data-jl-uplabel]', root).textContent = pick('action', 'Upload resume');
    const aria = pick('aria', 'Upload your resume as a PDF');
    $('[data-jl-upload]', root).setAttribute('aria-label', aria);
    $('[data-jl-aria]', root).textContent = aria;
    $('[data-jl-on]', root).setAttribute('aria-checked', String(on));
    $('[data-jl-kept]', root).textContent = on ? 'On, the default for every job-related app. Kept on your next visit.' : 'Off: the plain word is back. Kept on your next visit.';
  };

  const drawRows = (animate) => {
    const res = J.apply(entries, on);
    const changed = res.filter((r) => r.changed).length;
    $('[data-jl-changed]', root).textContent = `${changed} of ${res.length} changed`;
    const shown = res.filter((r) => show === 'all' || (show === 'changed' ? r.changed : !J.OWNED.includes(r.kind)));
    $('[data-jl-rows]', root).innerHTML = shown.length ? shown.map((r, n) => `<li data-state="${r.changed ? 'acc' : 'ok'}"${animate ? ' data-anim' : ''} style="--d:${(n * 0.06).toFixed(2)}s"><span class="chip mute">${esc(J.KINDS[r.kind] || r.kind)}</span><span class="jlbefore">${esc(r.text)}</span><span class="jlarrow" aria-hidden="true">${icon('arrow', 's')}</span><span class="jlafter">${r.changed ? `<strong>${esc(r.out)}</strong>` : esc(r.out)}</span><span class="cap jlwhy">${esc(r.why)}</span></li>`).join('') : '<li class="cap">Nothing matches this filter.</li>';
    return { res, changed };
  };

  const all = (animate) => { drawApp(); drawRows(animate); };

  $('[data-jl-on]', root).addEventListener('click', () => {
    on = !on;
    keepOn(on);
    all(true);
    root.dataset.flip = on ? 'on' : 'off';
    toast(on ? 'Employment resume wording is on' : 'The plain word is back');
  });
  const combo = $('[data-jl-show] .combo', root);
  if (combo) wireCombo(combo, (v) => { show = v || 'all'; drawRows(false); });
  $('[data-jl-check]', root).addEventListener('click', () => {
    const list = J.parse(src.value).slice(0, 400);
    if (!list.length) { toast('Paste at least one string.', { kind: 'warn' }); return; }
    entries = list;
    const r = drawRows(true);
    toast(`${r.changed} of ${r.res.length} strings changed`);
  });
  $('[data-jl-copy]', root).addEventListener('click', async () => {
    const out = J.apply(entries, on).map((r) => `${r.kind}: ${r.out}`).join('\n');
    try { await navigator.clipboard.writeText(out); toast('Copied the result'); } catch { toast('This browser would not copy. Select the text instead.', { kind: 'warn' }); }
  });
  $('[data-jl-reset]', root).addEventListener('click', () => { entries = J.SAMPLE.slice(); src.value = toText(entries); drawRows(true); });

  all(false);
})();

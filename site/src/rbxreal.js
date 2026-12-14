// The page "Game visual realism": compare a block stand-in with the convincing model (drawn samples, or
// two captures you pick), point at what the rule looks for, and inspect native captures check by check,
// in order, before an object is accepted (rules in rbxreal-core.js). Nothing is sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-rr]');
  const B = window.BSG;
  const V = window.BSG_RBXREAL;
  if (!root || !B || !V) return;
  const { $, $$, icon, esc, toast, wireCombo } = B;

  let st = V.start();
  const urls = [];
  const name = () => ($('[data-rr-name]', root).value.trim() || 'Sawmill');

  // Compare: the wipe shows the stand-in on the left of the line, the model on the right.
  const cmp = $('[data-rr-cmp]', root);
  const wipe = $('[data-rr-wipe]', root);
  const setWipe = () => {
    const v = Math.max(0, Math.min(100, Number(wipe.value) || 0));
    cmp.style.setProperty('--wipe', `${v}%`);
    $('[data-rr-wipetxt]', root).textContent = `${v}% stand-in shown`;
    wipe.setAttribute('aria-valuetext', `${v}% stand-in shown`);
    cmp.dataset.far = v > 66 ? 'high' : v > 33 ? 'mid' : 'low';
  };
  wipe.addEventListener('input', setWipe);
  const pickSide = (side) => async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 12_000_000) { toast('Pick a PNG, JPEG or WebP picture under 12 MB.', { kind: 'warn' }); return; }
    const u = URL.createObjectURL(f);
    urls.push(u);
    const slot = $(`[data-rr-side="${side}"]`, root);
    slot.innerHTML = `<img src="${u}" alt="${side === 'a' ? 'Stand-in' : 'Model'} capture: ${esc(f.name)}">`;
    toast(`Showing ${f.name}`);
  };
  $('[data-rr-pick-a]', root).addEventListener('change', pickSide('a'));
  $('[data-rr-pick-b]', root).addEventListener('change', pickSide('b'));

  // Focus: what the rule looks at, ringed on the model.
  const ring = $('[data-rr-ring]', root);
  const setFocus = (id) => {
    const f = V.FOCUS.find((x) => x.id === id) || V.FOCUS[0];
    ring.style.left = `${f.x}%`;
    ring.style.top = `${f.y}%`;
    $('[data-rr-focusnote]', root).textContent = f.note;
    delete ring.dataset.pulse; void ring.offsetWidth; ring.dataset.pulse = 'true';
  };
  const fc = $('[data-rr-focus] .combo', root);
  if (fc) wireCombo(fc, (v) => setFocus(v));

  // Inspection, one by one.
  const drawCaps = () => {
    $('[data-rr-caps]', root).innerHTML = st.captures.length ? st.captures.map((c, i) => `<li><span class="w">${icon('file', 's')}<span>${esc(c)}</span></span><button type="button" class="btn text" data-rr-rm="${i}" aria-label="Remove ${esc(c)}">${icon('x', 's')}</button></li>`).join('') : '<li class="cap">No capture attached yet.</li>';
  };
  const drawChecks = (anim) => {
    const d = V.decide(st);
    const next = st.verdicts.findIndex((v) => v === null);
    $('[data-rr-checks]', root).innerHTML = V.CHECKS.map((c, i) => {
      const v = st.verdicts[i];
      const state = v === 'pass' ? 'ok' : v === 'fail' ? 'bad' : i === next ? 'acc' : '';
      return `<li data-state="${state}"${anim === i ? ' data-anim' : ''}><span class="mcdot">${i + 1}</span><span class="w"><strong>${esc(c.label)}</strong><span class="cap">${esc(v === 'pass' ? 'Passed' : v === 'fail' ? 'Failed' : c.ask)}</span></span><span class="rrbtns">${v ? `<button type="button" class="btn text" data-rr-undo="${i}">${icon('undo', 's')}<span>Undo</span></button>` : `<button type="button" class="btn tone" data-rr-v="${i}" data-val="pass">${icon('check', 's')}<span>Pass</span></button><button type="button" class="btn text" data-rr-v="${i}" data-val="fail">${icon('x', 's')}<span>Fail</span></button>`}</span></li>`;
    }).join('');
    const res = $('[data-rr-res]', root);
    res.dataset.state = d.state;
    res.innerHTML = `${icon(d.state === 'accepted' ? 'verified' : d.state === 'rejected' ? 'error' : 'time', 's')}<span>${esc(d.state === 'accepted' ? `${name()} is accepted: every check passed on native captures.` : d.state === 'rejected' ? `${name()} is rejected: ${d.reasons.join(', ').toLowerCase()}.` : `${name()} is not decided yet: ${d.reasons.join(', ').toLowerCase()}.`)}</span>`;
    $('[data-rr-prog]', root).value = d.done;
    $('[data-rr-progtxt]', root).textContent = `${d.done} of ${V.CHECKS.length} inspected`;
    root.dataset.verdict = d.state;
  };
  const all = () => { drawCaps(); drawChecks(-1); };

  $('[data-rr-cap]', root).addEventListener('change', (e) => {
    const fs = [...(e.target.files || [])].slice(0, 20);
    e.target.value = '';
    for (const f of fs) st = V.addCapture(st, f.name);
    if (fs.length) toast(`Attached ${fs.length} capture${fs.length === 1 ? '' : 's'}`);
    all();
  });
  $('[data-rr-caps]', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-rr-rm]');
    if (!b) return;
    st = V.removeCapture(st, Number(b.dataset.rrRm));
    all();
  });
  $('[data-rr-checks]', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-rr-v],[data-rr-undo]');
    if (!b) return;
    const i = Number(b.dataset.rrV ?? b.dataset.rrUndo);
    const r = V.judge(st, i, b.dataset.rrUndo != null ? null : b.dataset.val);
    if (!r.ok) {
      toast(r.reason, { kind: 'warn' });
      const li = $$('[data-rr-checks] li', root)[i];
      if (li) { li.dataset.refuse = ''; delete li.dataset.refuse; void li.offsetWidth; li.dataset.refuse = 'true'; }
      return;
    }
    st = r.st;
    drawChecks(i);
  });
  $('[data-rr-name]', root).addEventListener('input', () => drawChecks(-1));
  $('[data-rr-reset]', root).addEventListener('click', () => { st = V.start(); all(); });
  $('[data-rr-save]', root).addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([V.report(st, name())], { type: 'text/markdown' }));
    a.download = 'realism-inspection.md';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('Saved realism-inspection.md');
  });

  // Never counts as the real object: a searchable list.
  $('[data-rr-standins]', root).innerHTML = V.STANDINS.map((s) => `<li data-item data-text="${esc(`${s.label} ${s.why}`)}"><span class="jlwi" aria-hidden="true">${icon('x', 's')}</span><span class="w"><strong>${esc(s.label)}</strong><span class="cap">${esc(s.why)}</span></span></li>`).join('');
  document.dispatchEvent(new Event('bsg:lists'));

  setWipe();
  setFocus('ground');
  all();
})();

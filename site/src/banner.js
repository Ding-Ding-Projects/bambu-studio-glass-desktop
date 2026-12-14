// The page "README opens with the prompt banner": a README editor with the live first-line check,
// the apply step that keeps the managed word list block beneath the banner, the refusal of any line
// above it, the outline with search, and this repository's own README checked the same way (rules
// in banner-core.js). Nothing is fetched.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-rb]');
  const B = window.BSG;
  const R = window.BSG_BANNER;
  if (!root || !B || !R) return;
  const { $, $$, icon, esc, toast } = B;

  const src = $('[data-rb-src]', root);
  const view = $('[data-rb-view]', root);
  const status = $('[data-rb-status]', root);
  let words = R.SAMPLE_WORDS.slice(0, 2);
  let rendered = true;
  src.value = R.SAMPLE;

  // This repository's own README, line 1 as it was when the website was built
  const own = R.check(root.dataset.own || '');
  $('[data-rb-own]', root).textContent = own.line || '(empty)';
  $('[data-rb-ownres]', root).textContent = own.ok ? 'It opens with a prompt banner.' : `No prompt banner: ${own.reason.toLowerCase().replace(/\.$/, '')}. That is right for a slicer, whose README is not the shared rules.`;

  const say = (state, text) => {
    status.dataset.state = state;
    $('[data-rb-st]', root).textContent = text;
    $('[data-rb-sti]', root).innerHTML = icon(state === 'ok' ? 'okcircle' : state === 'bad' ? 'error' : 'info', 's');
  };

  const draw = () => {
    const c = R.check(src.value);
    $('[data-rb-l1]', root).textContent = c.line || '(empty)';
    const res = $('[data-rb-check]', root);
    res.dataset.state = c.ok ? 'ok' : 'bad';
    res.innerHTML = `${icon(c.ok ? 'check' : 'error', 's')}<span>${esc(c.ok ? 'Passes' : 'Fails')}: ${esc(c.reason)}</span>`;
    $('[data-rb-save]', root).disabled = !c.ok;
    const n = R.blocks(R.lines(src.value)).length;
    const chip = $('[data-rb-block]', root);
    const at = R.blocks(R.lines(src.value))[0];
    chip.className = `chip ${n === 1 && at && at[0] <= 2 ? 'ok' : n ? 'warn' : 'mute'}`;
    chip.innerHTML = `${icon('list', 's')}<span>${n === 0 ? 'No managed block' : n > 1 ? `${n} managed blocks` : at[0] <= 2 ? 'Block right below the banner' : `Block on line ${at[0] + 1}`}</span>`;
    view.innerHTML = R.render(src.value);
    const o = R.outline(src.value);
    $('[data-rb-outline]', root).innerHTML = o.map((x) => `<li data-item data-text="${esc(x.title)} ${esc(x.kind)}" data-kind="${esc(x.kind)}"><span class="mcdot">${x.ln}</span><span class="w"><strong>${esc(x.title)}</strong><span class="cap">${esc(x.kind)}</span></span><button type="button" class="btn icon text" data-rb-go="${x.ln}" aria-label="Go to line ${x.ln}">${icon('arrow', 's')}</button></li>`).join('');
    document.dispatchEvent(new Event('bsg:lists'));
  };

  const drawWords = () => {
    $('[data-rb-words]', root).innerHTML = words.map((w, i) => `<li class="rbw"><span>${esc(w)}</span><button type="button" class="btn icon text" data-rb-del="${i}" aria-label="Remove ${esc(w)}">${icon('x', 's')}</button></li>`).join('') || '<li class="cap">No words. The block will be empty.</li>';
  };

  const setView = (r) => {
    rendered = r;
    $$('[data-rb-seg] button', root).forEach((b, i) => b.setAttribute('aria-pressed', String(i === (r ? 0 : 1))));
    view.hidden = !r;
    src.hidden = r;
  };

  const lineAtCursor = () => src.value.slice(0, src.selectionStart || 0).split('\n').length - 1;

  src.addEventListener('input', () => { draw(); say('idle', 'Edited. The check reads line 1 again on every change.'); });
  $$('[data-rb-seg] button', root).forEach((b, i) => b.addEventListener('click', () => setView(i === 0)));

  $('[data-rb-apply]', root).addEventListener('click', () => {
    const r = R.apply(src.value, words);
    if (!r.ok) { say('bad', r.reason); toast(r.reason, { kind: 'warn' }); return; }
    src.value = r.text;
    draw();
    root.dataset.applied = String(Date.now());
    say('ok', `Applied: ${r.moved ? 'the banner moved back to line 1, ' : ''}${r.replaced ? `${r.replaced} old block${r.replaced > 1 ? 's' : ''} replaced, ` : ''}${r.words} word${r.words === 1 ? '' : 's'} in the block, right below the banner.`);
  });
  $('[data-rb-above]', root).addEventListener('click', () => {
    const r = R.insert(src.value, 0, 'New notice for contributors');
    root.dataset.refused = String(Date.now());
    say('bad', r.reason);
    status.style.animation = 'none';
    void status.offsetWidth;
    status.style.animation = '';
    toast('Nothing goes above the banner', { kind: 'warn' });
  });
  $('[data-rb-below]', root).addEventListener('click', () => {
    const at = lineAtCursor() + 1;
    const r = R.insert(src.value, at, '');
    if (!r.ok) { say('bad', r.reason); return; }
    src.value = r.text;
    draw();
    setView(false);
    const pos = R.lines(src.value).slice(0, at).join('\n').length + 1;
    src.focus();
    src.setSelectionRange(pos, pos);
    say('idle', `A new line was added as line ${at + 1}.`);
  });
  $('[data-rb-reset]', root).addEventListener('click', () => { src.value = R.SAMPLE; words = R.SAMPLE_WORDS.slice(0, 2); drawWords(); draw(); say('idle', 'Back to the sample README.'); });
  $('[data-rb-copy]', root).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(src.value); toast('README copied'); } catch { toast('This browser would not copy. Select the source and copy it.', { kind: 'warn' }); }
  });
  $('[data-rb-save]', root).addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([src.value], { type: 'text/markdown' }));
    a.download = 'README.md';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('Saved README.md');
  });
  $('[data-rb-outline]', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-rb-go]');
    if (!b) return;
    const n = Number(b.dataset.rbGo);
    setView(false);
    const pos = R.lines(src.value).slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0);
    src.focus();
    src.setSelectionRange(pos, pos);
  });

  // The word list the apply step writes into the block
  const add = $('[data-rb-add]', root);
  const addWord = () => {
    const w = add.value.trim();
    if (!w) return;
    if (words.includes(w)) { toast(`${w} is already on the list`); return; }
    words = R.cleanWords([...words, w]);
    add.value = '';
    drawWords();
    say('idle', `${w} added. Run the apply step to write it into the block.`);
  };
  $('[data-rb-addbtn]', root).addEventListener('click', addWord);
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addWord(); } });
  $('[data-rb-words]', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-rb-del]');
    if (!b) return;
    const w = words[Number(b.dataset.rbDel)];
    words = words.filter((_, i) => i !== Number(b.dataset.rbDel));
    drawWords();
    say('idle', `${w} removed. Run the apply step to write the change.`);
  });

  drawWords();
  draw();
  setView(true);
})();

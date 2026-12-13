// The page "Instruction mirror": the private source (an invented sample you can edit), its sanitized
// mirror made as you type, the real AGENTS.md and README.md, the wording rules lock worked out in the
// browser, and the leak scan with "Simulate a missed detail". Nothing is saved and nothing is sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-mirror]');
  const B = window.BSG; const M = window.BSG_MIRROR;
  if (!root || !B || !M) return;
  const { $, $$, toast } = B;
  let data = { files: {}, commits: [], lock: {} };
  try { data = JSON.parse($('#mr-data', root).textContent); } catch { /* the page still shows the sample */ }

  const grid = $('[data-mr-grid]', root);
  const srcList = $('[data-mr-src]', root);
  const mirList = $('[data-mr-mir]', root);
  const text = $('[data-mr-text]', root);
  const editBox = $('[data-mr-editbox]', root);
  const editBtn = $('[data-mr-edit]', root);
  const wordsIn = $('[data-mr-words]', root);
  const stateChip = $('[data-mr-state]', root);
  const res = $('[data-mr-res]', root);
  const resText = $('[data-mr-restext]', root);
  const resIc = $('[data-mr-resic]', root);
  const find = $('[data-mr-find]', root);
  const motion = () => document.documentElement.dataset.motion === 'full';
  const st = { target: 'sample', scope: 'mirror', sim: false, scanned: false, mirror: '', lastSan: null };

  const own = () => M.words(wordsIn.value);
  const privWords = () => (st.target === 'sample' ? M.SAMPLE_WORDS.concat(own()) : own());

  // The mirror shown now, as rows and as text, with the simulated detail when it is on.
  function mirrorRows() {
    let rows;
    if (st.target === 'sample') { st.lastSan = M.sanitize(text.value, M.SAMPLE_WORDS.concat(own())); rows = st.lastSan.lines.map((l) => ({ parts: l.parts.map((p) => ({ ...p })) })); }
    else rows = M.fileRows(data.files[st.target] || '');
    if (st.sim && rows.length) {
      const i = Math.min(4, rows.length - 1);
      const r = rows[i];
      const k = r.parts.findIndex((p) => p.kind === 'hosts');
      if (k >= 0) r.parts[k] = { text: M.MISSED };
      else r.parts.push({ text: ` (${M.MISSED})` });
      r.bad = true;
    }
    st.mirror = rows.map((r) => r.parts.map((p) => p.text).join('')).join('\n');
    return rows;
  }

  function drawSource() { srcList.innerHTML = M.linesHtml(M.sourceRows(text.value, M.SAMPLE_WORDS.concat(own()))); }
  function drawMirror() {
    mirList.innerHTML = M.linesHtml(mirrorRows());
    const name = $('[data-mr-name]', root); const sub = $('[data-mr-sub]', root); const foot = $('[data-mr-foot]', root);
    if (st.target === 'sample') {
      name.textContent = 'Sample, sanitized mirror';
      sub.textContent = 'Made from the private source on the left as you type. Public repository: the label is kept at the top of the mirror.';
      const n = st.lastSan ? st.lastSan.omitted : 0;
      foot.textContent = `The private word list is omitted entirely from any mirror in a public repository: ${n} line${n === 1 ? '' : 's'} left out here.`;
    } else {
      const lines = M.lines(data.files[st.target] || '');
      const gen = lines.filter((l) => M.generalized(l).length).length;
      name.textContent = `${st.target}, the published copy`;
      sub.textContent = `The real file in this repository, as of this build: ${lines.length} lines, ${gen} of them generalize on purpose.`;
      foot.textContent = st.target === 'AGENTS.md' ? 'The private word list is not in this file at all; its section names where the list lives instead.' : 'This file holds no private word list.';
      if (st.target === 'AGENTS.md') lockLine(foot);
    }
    document.dispatchEvent(new Event('bsg:lists'));
  }
  // Kinds and their state: generalized counts for the sample, findings after a scan.
  function drawKinds(result) {
    for (const li of $$('[data-kind]', root)) {
      const id = li.dataset.kind; const s = $('[data-kind-state]', li);
      li.classList.remove('bad', 'ok');
      if (result && result.by[id]) { s.textContent = `${result.by[id]} left in what was scanned`; li.classList.add('bad'); continue; }
      if (st.target === 'sample' && st.lastSan) {
        s.textContent = id === 'words' ? (st.lastSan.omitted ? `Omitted, ${st.lastSan.counts.words} in all` : (st.lastSan.counts.words ? `${st.lastSan.counts.words} generalized` : 'None')) : `${st.lastSan.counts[id]} generalized`;
      } else s.textContent = id === 'words' ? (own().length ? `${own().length} of your words checked` : 'Add your own words to check') : 'Looked for';
      if (result) li.classList.add('ok');
    }
  }
  function idle() {
    st.scanned = false;
    stateChip.className = 'chip mute';
    stateChip.textContent = 'Not scanned';
    res.className = 'mrres'; resText.textContent = `Not scanned yet. Scope: ${scopeLabel()}.`; find.hidden = true; find.innerHTML = '';
    resIc.innerHTML = B.icon('shield', 's');
    drawKinds(null);
  }
  const scopeLabel = () => ({ mirror: 'this mirror only', files: 'this mirror and every published instruction file', commits: 'this mirror and the latest commit messages' }[st.scope]);

  function surfaces() {
    const name = st.target === 'sample' ? 'the mirror' : st.target;
    const list = [{ name, text: st.mirror }];
    if (st.scope === 'files') for (const [f, t] of Object.entries(data.files)) if (f !== st.target) list.push({ name: f, text: t });
    if (st.scope === 'commits') for (const c of data.commits) list.push(c);
    return list;
  }
  function scan() {
    const r = M.scan(surfaces(), privWords());
    st.scanned = true;
    const n = r.findings.length;
    stateChip.className = `chip ${n ? 'bad' : 'ok'}`;
    stateChip.textContent = n ? 'Blocked' : 'Scan passed';
    res.className = `mrres ${n ? 'bad' : 'ok'}`;
    resIc.innerHTML = B.icon(n ? 'error' : 'okcircle', 's');
    const label = (k) => M.KINDS.find((x) => x.id === k).label.toLowerCase();
    resText.textContent = n
      ? `${n} finding${n === 1 ? '' : 's'}, first a ${label(r.findings[0].kind).replace(/s$/, '')} detail in ${r.findings[0].name}, line ${r.findings[0].line}. The mirror is held back from the push.`
      : `No finding in ${scopeLabel()}: ${surfaces().length} text${surfaces().length === 1 ? '' : 's'} scanned.`;
    find.innerHTML = r.findings.slice(0, 8).map((f) => `<li><span class="chip bad">${B.esc(M.KINDS.find((x) => x.id === f.kind).label)}</span><span><b>${B.esc(f.name)}</b>, line ${f.line}: <code>${B.esc(f.text.length > 60 ? f.text.slice(0, 57) + '...' : f.text)}</code></span></li>`).join('') + (n > 8 ? `<li class="cap">And ${n - 8} more.</li>` : '');
    find.hidden = !n;
    drawKinds(r);
    if (motion()) {
      const el = n ? $('.mrmir', root) : res;
      el.classList.remove('mrshake', 'mrpass'); void el.offsetWidth; el.classList.add(n ? 'mrshake' : 'mrpass');
      if (n) { stateChip.classList.add('mralarm'); }
    }
    return r;
  }

  // The wording rules lock, worked out here from the published AGENTS.md.
  let lockState = null;
  async function checkLock() {
    const chip = $('[data-mr-lock]', root);
    const sec = M.ruleSection(data.files[data.lock.file] || '', data.lock.section || '');
    try {
      const h = sec ? await M.sha256(sec) : '';
      lockState = { ok: !!h && h === data.lock.sha256, h, sec };
    } catch (e) { lockState = { ok: false, h: '', err: e.message }; }
    chip.className = `chip ${lockState.ok ? 'ok' : 'bad'} mrlock`;
    chip.innerHTML = `${B.icon(lockState.ok ? 'lock' : 'warn', 's')}<span>${lockState.ok ? 'Wording lock holds' : 'Wording lock broken'}</span>`;
    chip.title = lockState.ok ? `The section "${data.lock.section}" hashes to ${lockState.h} here, the same as ${'wording-rules.lock.json'}.` : (lockState.err || 'The section does not hash to the locked SHA-256.');
    if (st.target === 'AGENTS.md') lockLine($('[data-mr-foot]', root));
  }
  function lockLine(foot) {
    if (!lockState) return;
    const n = lockState.sec ? lockState.sec.trim().split('\n').length : 0;
    foot.textContent += lockState.ok ? ` Its ${n}-line section "${data.lock.section}" hashes to ${lockState.h.slice(0, 12)} in this browser, the same as the lock (${(data.lock.changes || []).length} recorded change${(data.lock.changes || []).length === 1 ? '' : 's'}).` : ' Its wording rules section does not match the lock.';
  }

  // Wiring
  for (const b of $$('.mrtarget button', root)) b.addEventListener('click', () => {
    if (st.target === b.dataset.value) return;
    st.target = b.dataset.value; st.sim = false;
    for (const x of $$('.mrtarget button', root)) x.setAttribute('aria-pressed', String(x === b));
    $('.mrsrc', root).classList.toggle('mrdim', st.target !== 'sample');
    drawMirror(); idle();
  });
  const hlBtn = $('[data-mr-hl]', root);
  hlBtn.addEventListener('click', () => { const on = hlBtn.getAttribute('aria-checked') !== 'true'; hlBtn.setAttribute('aria-checked', String(on)); grid.classList.toggle('mrhl', on); });
  editBtn.addEventListener('click', () => {
    const on = editBtn.getAttribute('aria-pressed') !== 'true';
    editBtn.setAttribute('aria-pressed', String(on));
    $('span', editBtn).textContent = on ? 'Done editing' : 'Edit the sample';
    editBox.hidden = !on; srcList.hidden = on;
    if (on) text.focus(); else drawSource();
  });
  let tick = 0;
  text.addEventListener('input', () => { clearTimeout(tick); tick = setTimeout(() => { if (st.target === 'sample') { drawMirror(); idle(); } }, 120); });
  $('[data-mr-reset]', root).addEventListener('click', () => {
    text.value = M.SAMPLE; drawSource();
    if (st.target === 'sample') { st.sim = false; drawMirror(); idle(); }
    toast('The invented sample is back. Nothing was saved.', { kind: 'info' });
  });
  wordsIn.addEventListener('input', () => { clearTimeout(tick); tick = setTimeout(() => { drawSource(); drawMirror(); if (st.scanned) scan(); else drawKinds(null); }, 160); });
  B.wireCombo($('[data-mr-scope]', root), (v) => { st.scope = v; if (st.scanned) scan(); else idle(); });
  $('[data-mr-run]', root).addEventListener('click', () => {
    if (st.sim) { st.sim = false; drawMirror(); toast('The simulated detail is taken out of the mirror again.'); }
    const r = scan();
    if (!r.findings.length) toast('Leak scan passed. The mirror can be pushed.', { kind: 'ok' });
  });
  $('[data-mr-sim]', root).addEventListener('click', () => {
    st.sim = true; drawMirror(); const r = scan();
    toast(`Simulated: a printer host name was left in line ${Math.min(5, M.lines(st.mirror).length)}. The scan caught it and held the mirror back. Nothing was written.`, { kind: 'warn' });
    return r;
  });

  drawSource(); drawMirror(); idle(); checkLock();
})();

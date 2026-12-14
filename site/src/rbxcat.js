// The page "Shared game model catalogue": check a ledger (sample, or a CSV or JSON file with a manifest
// of original hashes), see each model and its nested ones, attach a capture as evidence, and see a
// storage-only copy refused as proof of use (rules in rbxcat-core.js). Nothing is sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-rc]');
  const B = window.BSG;
  const R = window.BSG_RBXCAT;
  if (!root || !B || !R) return;
  const { $, $$, icon, esc, toast, wireCombo } = B;

  const WORD = { integrated: 'Integrated', pending: 'Pending', unavailable: 'Unavailable' };
  const TONE = { integrated: 'ok', pending: 'warn', unavailable: 'bad' };
  let ledger = JSON.parse(JSON.stringify(R.SAMPLE));
  let manifestText = '';
  let source = 'The sample ledger';
  let filter = 'all';
  let sel = 0;
  let result = null;
  const shots = new Map(); // model name -> object URL of an attached capture, this tab only

  const find = (name) => { for (const m of ledger.models) { if (m.name === name) return m; for (const n of m.nested || []) if (n.name === name) return n; } return null; };

  const drawList = (animate) => {
    result = R.check(ledger);
    $('[data-rc-src]', root).textContent = source;
    const sum = $('[data-rc-sum]', root);
    sum.dataset.state = result.passed ? 'ok' : 'warn';
    sum.textContent = `${result.integrated} of ${result.total} models integrated, ${result.everything} counting nested ones`;
    $('[data-rc-counts]', root).innerHTML = ['integrated', 'pending', 'unavailable'].map((s) => `<span class="chip ${TONE[s]}">${esc(WORD[s])} ${result[s]}</span>`).join('');
    $('[data-rc-list]', root).innerHTML = result.rows.map((r, i) => (filter === 'all' || filter === r.state ? `<li data-item data-text="${esc(`${r.name} ${WORD[r.state]} ${r.nested.map((n) => n.name).join(' ')}`)}"${animate ? ' data-anim' : ''} style="--d:${(i * 0.05).toFixed(2)}s"><button type="button" class="pmdir" data-rc-pick="${i}" aria-pressed="${i === sel}">${icon(r.state === 'integrated' ? 'okcircle' : r.state === 'pending' ? 'time' : 'error', 's')}<span class="w"><strong>${esc(r.name)}</strong><span class="cap">${r.nested.length ? `${r.nested.length} nested: ${esc(r.nested.map((n) => n.name.toLowerCase()).join(', '))}` : 'No nested models'}${r.state !== 'integrated' && r.needs[0] ? `. ${esc(r.needs[0])}` : ''}</span></span><span class="chip ${TONE[r.state]}">${esc(WORD[r.state])}</span></button></li>` : '')).join('');
    document.dispatchEvent(new Event('bsg:lists'));
    drawDetail();
  };

  const drawDetail = () => {
    const r = result.rows[sel];
    const box = $('[data-rc-detail]', root);
    if (!r) { box.innerHTML = '<p class="cap">No model in this ledger.</p>'; return; }
    const row = (m, nested) => {
      const url = shots.get(m.name);
      return `<div class="rcmodel${nested ? ' nested' : ''}" data-state="${m.state}">
  <div class="rbhead"><div><span class="cap">${nested ? 'Nested model' : 'Model'}</span><h3>${esc(m.name)}</h3></div><span class="chip ${TONE[m.state]}">${esc(WORD[m.state])}</span></div>
  <dl class="rcdl"><div><dt>Native destination</dt><dd>${m.destination ? esc(m.destination) : '<span class="cap">None</span>'}${R.isStorage(m.destination) ? ' <span class="chip bad">Storage only</span>' : ''}</dd></div><div><dt>Interaction</dt><dd>${m.interaction ? esc(m.interaction) : '<span class="cap">None</span>'}</dd></div><div><dt>Original</dt><dd><code>${m.hash ? esc(m.hash) : 'none'}</code></dd></div><div><dt>Evidence</dt><dd>${m.evidence ? esc(m.evidence) : '<span class="cap">None</span>'}</dd></div></dl>
  <div class="rcshot">${url ? `<img src="${url}" alt="Capture attached for ${esc(m.name)}">` : `<span class="cap">${icon('eye', 's')} A native capture of the interaction goes here.</span>`}<label class="btn tone needs-js mcfile">${icon('upload', 's')}<span>${url ? 'Replace capture' : 'Attach a capture'}</span><input type="file" accept="image/png,image/jpeg,image/webp" data-rc-shot="${esc(m.name)}"></label></div>
  ${m.needs.length ? `<ul class="rcneeds">${m.needs.map((n) => `<li>${icon('warn', 's')}<span>${esc(n)}</span></li>`).join('')}</ul>` : `<p class="rcok">${icon('verified', 's')}<span>Placed, working and shown. This one counts as used.</span></p>`}
</div>`;
    };
    box.innerHTML = row(r, false) + r.nested.map((n) => row(n, true)).join('');
  };

  $('[data-rc-list]', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-rc-pick]');
    if (!b) return;
    sel = Number(b.dataset.rcPick);
    $$('[data-rc-pick]', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    drawDetail();
  });
  $('[data-rc-detail]', root).addEventListener('change', (e) => {
    const inp = e.target.closest('[data-rc-shot]');
    if (!inp || !inp.files || !inp.files[0]) return;
    const f = inp.files[0];
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 12_000_000) { toast('Pick a PNG, JPEG or WebP picture under 12 MB.', { kind: 'warn' }); return; }
    const m = find(inp.dataset.rcShot);
    if (!m) return;
    const old = shots.get(m.name);
    if (old) URL.revokeObjectURL(old);
    shots.set(m.name, URL.createObjectURL(f));
    m.evidence = f.name;
    drawList(false);
    toast(`Attached ${f.name} as evidence for ${m.name}`);
  });

  const combo = $('[data-rc-show] .combo', root);
  if (combo) wireCombo(combo, (v) => { filter = v || 'all'; sel = Math.max(0, result.rows.findIndex((r) => filter === 'all' || r.state === filter)); drawList(true); });

  // Count a storage-only copy as used: always refused, the switch snaps back.
  const sw = $('[data-rc-storage]', root);
  sw.addEventListener('click', () => {
    const r = R.countStorage();
    sw.setAttribute('aria-checked', 'true');
    delete root.dataset.refused;
    void root.offsetWidth; // restarts the stamp animation
    root.dataset.refused = 'true';
    const st = $('[data-rc-refused]', root);
    st.hidden = false;
    st.textContent = r.reason;
    setTimeout(() => { sw.setAttribute('aria-checked', 'false'); }, 650);
    toast(r.reason, { kind: 'warn' });
    drawList(false);
  });

  const read = (inp) => new Promise((res) => { const f = inp.files && inp.files[0]; if (!f) return res(null); if (f.size > 4_000_000) { toast('That file is over 4 MB.', { kind: 'warn' }); return res(null); } f.text().then((t) => res({ name: f.name, text: t })); });
  $('[data-rc-manifest]', root).addEventListener('change', async (e) => {
    const f = await read(e.target);
    e.target.value = '';
    if (!f) return;
    manifestText = f.text;
    ledger = { ...ledger, manifest: R.parse('name\n', manifestText).manifest };
    toast(`Read ${ledger.manifest.length} original hashes from ${f.name}`);
    drawList(true);
  });
  $('[data-rc-ledger]', root).addEventListener('change', async (e) => {
    const f = await read(e.target);
    e.target.value = '';
    if (!f) return;
    try {
      ledger = R.parse(f.text, manifestText);
      source = `${f.name}, read in this tab`;
      sel = 0;
      shots.forEach((u) => URL.revokeObjectURL(u));
      shots.clear();
      drawList(true);
      toast(`Read ${ledger.models.length} models`);
    } catch (err) {
      toast(String(err.message || err), { kind: 'warn' });
    }
  });
  $('[data-rc-sample]', root).addEventListener('click', () => { ledger = JSON.parse(JSON.stringify(R.SAMPLE)); manifestText = ''; source = 'The sample ledger'; sel = 0; drawList(true); });
  $('[data-rc-save]', root).addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([R.toCsv(ledger)], { type: 'text/csv' }));
    a.download = 'model-ledger.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('Saved model-ledger.csv');
  });

  drawList(false);
})();

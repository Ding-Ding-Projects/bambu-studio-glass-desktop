// Sanitized instruction mirror. Shared instructions can hold private details: a machine, an account,
// a host, a folder, an address, a credential and a private word list. This page shows a private
// source beside its public mirror, where each detail is generalized to a placeholder and the private
// word list is left out, runs the leak scan on the mirror, on a repository folder or on its staged
// changes, checks the wording rules lock, and saves the mirror only when the scan finds nothing.
// It never sends anything anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const M = window.BSG_MIRROR;
  const api = window.bsg && window.bsg.mirror;
  const root = document.getElementById('ws-mirror');
  if (!root || !M) return;
  root.classList.add('g-mr');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const motion = () => document.body.classList.contains('bsg-anim');
  const kindLabel = (id) => (M.KINDS.find((k) => k.id === id) || { label: id }).label;

  // Words listed under a "Private word list" heading, as "- word: meaning" lines.
  const wordsFrom = (text) => {
    const out = []; let on = false;
    for (const l of M.lines(text)) {
      if (/^#{1,6}\s/.test(l)) { on = /^#{1,6}\s+private word list\s*$/i.test(l); continue; }
      const m = on && l.match(/^\s*[-*]\s*([^:]{2,40}):/);
      if (m) out.push(m[1].trim());
    }
    return out;
  };

  const st = { target: 'README.md', hl: true, text: M.SAMPLE, source: 'sample', words: M.SAMPLE_WORDS.join(', '), edit: false, leak: false, scope: 'mirror', result: null, repo: null, busy: false };

  // ================= Header =================
  const targetSeg = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Mirror file' });
  const hlSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Highlight generalized', checked: true });
  hlSw.addEventListener('change', () => { st.hl = hlSw.checked; root.classList.toggle('is-plain', !st.hl); });
  const head = el('header', { class: 'g-glass g-mr-head', dataset: { g: 'card' } },
    el('span', { class: 'g-mr-tile' }, Kit.icon('copy', 24)),
    el('div', { class: 'g-mr-titles' },
      el('h2', {}, 'Sanitized instruction mirror'),
      el('p', { class: 'g-cap', text: 'Details are generalized, not deleted. Change the shared rules first, then refresh this mirror in the same task.' })),
    targetSeg,
    el('label', { class: 'g-mr-swrow' }, el('span', { class: 'g-switch' }, hlSw, el('span')), el('span', { text: 'Highlight generalized' })));

  // ================= Source =================
  const srcFind = Kit.search({ label: 'the shared rules', placeholder: 'Search the shared rules', onChange: () => drawSource() });
  const srcList = el('ol', { class: 'g-mr-lines' });
  const srcEdit = el('textarea', { class: 'g-mr-edit', 'aria-label': 'Shared instructions', spellcheck: 'false', rows: 14 });
  let typing = 0;
  srcEdit.addEventListener('input', () => { st.text = srcEdit.value; st.source = 'typed'; st.result = null; clearTimeout(typing); typing = setTimeout(() => drawAll(), 180); });
  const wordsIn = el('input', { class: 'g-mr-words', type: 'text', 'aria-label': 'Private words', placeholder: 'Private words, separated by commas', spellcheck: 'false' });
  wordsIn.addEventListener('input', () => { st.words = wordsIn.value; st.result = null; clearTimeout(typing); typing = setTimeout(() => drawAll(), 180); });
  const srcCap = el('span', { class: 'g-cap' });
  const editLabel = el('span', { text: 'Edit' });
  const editBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { st.edit = !st.edit; drawSource(); if (st.edit) srcEdit.focus(); } }, Kit.icon('file', 16), editLabel);
  const openLabel = 'Open a file';
  const openBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => openSource() }, Kit.icon('folder', 16), el('span', { text: openLabel }));
  const sampleLabel = 'Use the sample';
  const sampleBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => useSample() }, Kit.icon('refresh', 16), el('span', { text: sampleLabel }));
  const srcCard = el('section', { class: 'g-glass g-mr-card', dataset: { g: 'card' } },
    el('div', { class: 'g-mr-cardhead' }, el('h3', { text: 'Shared rules, private source' }), el('span', { class: 'g-mr-chip is-warn' }, Kit.icon('lock', 12), 'Never published')),
    srcCap, srcFind.el, srcList, srcEdit,
    el('div', { class: 'g-mr-wordsrow' }, Kit.icon('key', 16), wordsIn),
    el('div', { class: 'g-mr-actions' }, editBtn, openBtn, sampleBtn));

  // ================= Mirror =================
  const mirFind = Kit.search({ label: 'the mirror', placeholder: 'Search the mirror', onChange: () => drawMirror() });
  const mirList = el('ol', { class: 'g-mr-lines' });
  const mirName = el('h3');
  const mirState = el('span', { class: 'g-mr-chip' });
  const copyLabel = 'Copy mirror';
  const copyBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => copyMirror() }, Kit.icon('copy', 16), el('span', { text: copyLabel }));
  const saveLabel = 'Save mirror';
  const saveBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => saveMirror() }, Kit.icon('download', 16), el('span', { text: saveLabel }));
  const mirCard = el('section', { class: 'g-glass g-mr-card g-mr-mirror', dataset: { g: 'card' } },
    el('div', { class: 'g-mr-cardhead' }, mirName, el('span', { class: 'g-spacer' }), mirState),
    el('span', { class: 'g-cap', text: 'Public repository. Label kept at the top of the mirror.' }),
    mirFind.el, mirList,
    el('p', { class: 'g-mr-omit' }, Kit.icon('info', 14), el('span', { text: 'The private word list is omitted entirely from any mirror in a public repository.' })),
    el('div', { class: 'g-mr-actions' }, saveBtn, copyBtn));

  // ================= Leak scan =================
  const scopeSel = el('select', { 'aria-label': 'Scan scope' },
    el('option', { value: 'mirror', text: 'This mirror only' }), el('option', { value: 'all', text: 'Whole repository' }), el('option', { value: 'staged', text: 'Staged changes only' }));
  scopeSel.addEventListener('change', () => { st.scope = scopeSel.value; st.result = null; drawScan(); });
  const catFind = Kit.search({ label: 'detail kinds', placeholder: 'Search detail kinds', onChange: () => drawKinds() });
  const kindList = el('div', { class: 'g-mr-kinds' });
  const result = el('div', { class: 'g-mr-result', role: 'status', 'aria-live': 'polite' });
  const findList = el('ul', { class: 'g-mr-finds' });
  const lockLine = el('p', { class: 'g-mr-lock' });
  const scanLabel = 'Run leak scan';
  const scanBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => runScan(false) }, Kit.icon('shield', 18), el('span', { text: scanLabel }));
  const leakLabel = el('span', { text: 'Simulate a missed detail' });
  const leakBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { st.leak = !st.leak; st.scope = 'mirror'; scopeSel.value = 'mirror'; runScan(false); } }, Kit.icon('warn', 16), leakLabel);
  const pickLabel = 'Pick another folder';
  const pickBtn = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => runScan(true) }, Kit.icon('folder', 16), el('span', { text: pickLabel }));
  const scanCard = el('section', { class: 'g-glass g-mr-card', dataset: { g: 'card' } },
    el('div', { class: 'g-mr-cardhead' }, el('span', { class: 'g-mr-ptile' }, Kit.icon('shield', 18)), el('div', { class: 'g-mr-btext' }, el('h3', { text: 'Leak scan' }), el('span', { class: 'g-cap', text: 'Checks the mirror before it is pushed.' }))),
    el('label', { class: 'g-mr-field' }, el('span', { class: 'g-cap', text: 'Scope' }), scopeSel),
    result, findList, lockLine,
    el('div', { class: 'g-mr-actions' }, scanBtn, leakBtn, pickBtn),
    catFind.el, kindList);
  Kit.enhance(scanCard);

  root.append(head, el('div', { class: 'g-mr-cols' },
    el('div', { class: 'g-mr-main' }, srcCard, mirCard),
    el('aside', { class: 'g-mr-side' }, scanCard)));

  // ================= Model =================
  const wordList = () => M.words(st.words);
  function mirrorRows() {
    const s = M.sanitize(st.text, wordList());
    const rows = s.lines.map((l) => ({ parts: l.parts.map((p) => ({ ...p })) }));
    if (rows[0] && /^#\s/.test(rows[0].parts.map((p) => p.text).join(''))) rows[0].parts.push({ text: ` (${st.target})` });
    if (st.leak) {
      const r = rows.find((x) => x.parts.some((p) => p.gen && p.kind === 'hosts'));
      if (r) { const p = r.parts.find((x) => x.gen && x.kind === 'hosts'); p.text = M.MISSED; p.gen = false; p.bad = true; }
      else rows.push({ parts: [{ text: 'Printer host: ' }, { text: M.MISSED, bad: true }] });
    }
    return { rows, counts: s.counts, omitted: s.omitted };
  }
  const mirrorText = () => mirrorRows().rows.map((r) => r.parts.map((p) => p.text).join('')).join('\n') + '\n';

  // ================= Drawing =================
  function lineRow(r, i, side, m) {
    const text = r.parts.map((p) => p.text).join('');
    if (!m.test(text)) return null;
    const head = /^#/.test(text);
    return el('li', { class: `g-mr-line ${head ? 'is-head' : ''} ${r.parts.some((p) => p.bad) ? 'is-bad' : ''}`, style: { animationDelay: `${0.15 + Math.min(i, 20) * 0.03}s` } },
      el('span', { class: 'g-mr-n', text: String(i + 1) }),
      el('span', { class: 'g-mr-txt' }, r.parts.map((p) => (p.gen ? el('mark', { class: 'g-mr-gen', title: kindLabel(p.kind), text: p.text })
        : p.det ? el('mark', { class: 'g-mr-det', title: kindLabel(p.kind), text: p.text })
          : p.bad ? el('mark', { class: 'g-mr-bad', title: 'Left in the mirror', text: p.text }) : p.text))));
  }
  function drawHead() {
    put(targetSeg, ['README.md', 'AGENTS.md'].map((t) => el('button', { type: 'button', 'aria-pressed': String(st.target === t), onclick: () => { st.target = t; st.result = null; drawAll(); } }, st.target === t ? Kit.icon('check', 14) : null, t)));
    hlSw.checked = st.hl; root.classList.toggle('is-plain', !st.hl);
  }
  function drawSource() {
    srcCap.textContent = st.source === 'sample' ? 'Invented sample values. Change them or open your own file.' : st.source === 'typed' ? 'Typed in this window. Nothing is saved.' : `Opened from ${st.source}. It stays on this computer.`;
    const m = srcFind.matcher();
    const rows = M.sourceRows(st.text, wordList()).map((r, i) => lineRow(r, i, 's', m)).filter(Boolean);
    put(srcList, rows.length ? rows : el('li', { class: 'g-cap g-mr-none', text: 'No line matches this search.' }));
    srcList.hidden = st.edit; srcFind.el.hidden = st.edit; srcEdit.hidden = !st.edit;
    if (srcEdit.value !== st.text) srcEdit.value = st.text;
    if (wordsIn.value !== st.words) wordsIn.value = st.words;
    editLabel.textContent = st.edit ? 'Done editing' : 'Edit';
  }
  function drawMirror() {
    const mr = mirrorRows();
    mirName.textContent = `${st.target}, sanitized mirror`;
    const blocked = st.result && st.result.state === 'blocked' && st.result.scope === 'mirror';
    const passed = st.result && st.result.state === 'clear' && st.result.scope === 'mirror';
    mirState.className = `g-mr-chip ${blocked ? 'is-bad' : passed ? 'is-ok' : ''}`;
    put(mirState, Kit.icon(blocked ? 'warn' : passed ? 'check' : 'info', 12), blocked ? 'Blocked' : passed ? 'Scan passed' : 'Not scanned');
    const m = mirFind.matcher();
    const rows = mr.rows.map((r, i) => lineRow(r, i, 'm', m)).filter(Boolean);
    put(mirList, rows.length ? rows : el('li', { class: 'g-cap g-mr-none', text: 'No line matches this search.' }));
    mirCard.classList.toggle('is-bad', !!blocked);
    if (blocked && motion()) { mirCard.classList.remove('g-mr-shake'); void mirCard.offsetWidth; mirCard.classList.add('g-mr-shake'); }
    saveBtn.disabled = !api || !!blocked;
  }
  function drawKinds() {
    const { counts, omitted } = mirrorRows();
    const by = st.result ? st.result.by : {};
    const m = catFind.matcher();
    const rows = M.KINDS.filter((k) => m.test(k.label)).map((k, i) => {
      const left = by[k.id] || 0;
      const n = counts[k.id] || 0;
      const state = left ? `${left} left in ${st.result.scope === 'mirror' ? 'the mirror' : 'the files'}` : k.id === 'words' ? (omitted ? `Omitted, ${omitted} line${omitted === 1 ? '' : 's'}` : n ? `${n} generalized` : 'None found') : n ? `${n} generalized` : 'None found';
      return el('div', { class: `g-mr-kind ${left ? 'is-bad' : k.id === 'words' && omitted ? 'is-omit' : n ? 'is-gen' : ''}`, style: { animationDelay: `${0.2 + i * 0.04}s` } },
        el('span', { class: 'g-mr-dot' }), el('span', { class: 'g-mr-klabel', text: k.label }), el('span', { class: 'g-mr-kstate', text: state }));
    });
    put(kindList, rows.length ? rows : el('p', { class: 'g-cap', text: 'No detail kind matches this filter.' }));
  }
  function drawScan() {
    const r = st.result;
    const where = st.scope === 'mirror' ? 'the mirror' : st.scope === 'staged' ? 'the staged changes' : 'the whole repository';
    const state = st.busy ? 'busy' : !r ? 'idle' : r.state === 'clear' ? 'ok' : 'bad';
    result.className = `g-mr-result is-${state}`;
    const n = r ? r.findings.length : 0;
    const title = st.busy ? `Reading ${where}` : !r ? 'Not scanned yet' : n ? `${n} finding${n === 1 ? '' : 's'}: held back from the push` : `No finding in ${r.where}`;
    const cap = st.busy ? 'Reading the files on this computer.' : !r ? `Scope: ${where}. Nothing is read until you run the scan.` : n ? `${r.files} file${r.files === 1 ? '' : 's'} checked. Generalize each detail in the shared rules first, then refresh the mirror.` : `${r.files} file${r.files === 1 ? '' : 's'} checked for machines, accounts, hosts, paths, addresses, credentials and private words.${r.extra ? ` ${r.extra}` : ''}`;
    put(result, el('span', { class: 'g-mr-ric' }, Kit.icon(state === 'ok' ? 'check' : state === 'bad' ? 'warn' : 'shield', 18)),
      el('span', { class: 'g-mr-btext' }, el('strong', { text: title }), el('span', { class: 'g-cap', text: cap })));
    if (r && motion()) { result.classList.remove('g-mr-pop'); void result.offsetWidth; result.classList.add(state === 'bad' ? 'g-mr-shake' : 'g-mr-pop'); }
    put(findList, r ? r.findings.slice(0, 5).map((f) => el('li', { class: 'g-mr-find' }, Kit.icon('warn', 14),
      el('span', { class: 'g-mr-btext' }, el('strong', { text: `${f.name}, line ${f.line}` }), el('span', { class: 'g-cap', text: `${kindLabel(f.kind)}: ${f.text}` })))) : null);
    if (r && r.findings.length > 5) findList.append(el('li', { class: 'g-cap', text: `${r.findings.length - 5} more not listed here.` }));
    const lock = r && r.lock;
    lockLine.hidden = !lock || lock.state === 'none';
    if (lock && lock.state !== 'none') {
      lockLine.className = `g-mr-lock is-${lock.state === 'ok' ? 'ok' : 'bad'}`;
      put(lockLine, Kit.icon(lock.state === 'ok' ? 'lock' : 'warn', 14), el('span', { text: lock.state === 'ok' ? `Wording rules lock matches: "${lock.section}" hashes to ${lock.hash.slice(0, 12)}, ${lock.changes} recorded change${lock.changes === 1 ? '' : 's'}.` : `Wording rules lock does not match: ${lock.reason}.` }));
    }
    leakLabel.textContent = st.leak ? 'Fix the missed detail' : 'Simulate a missed detail';
    pickBtn.hidden = st.scope === 'mirror' || !api;
    scanBtn.disabled = st.busy || (st.scope !== 'mirror' && !api);
    scopeSel.value = st.scope;
  }
  function drawAll() { drawHead(); drawSource(); drawMirror(); drawKinds(); drawScan(); }

  // ================= Actions =================
  async function runScan(pick) {
    if (st.busy) return;
    const words = wordList();
    if (st.scope === 'mirror') {
      const s = M.scan([{ name: st.target, text: mirrorText() }], words);
      st.result = { ...s, scope: 'mirror', where: 'the mirror', files: 1 };
      drawAll(); return;
    }
    if (!api) return;
    st.busy = true; drawScan();
    try {
      const r = await call(api.readRepo(st.scope, !!pick));
      if (r) {
        const s = M.scan(r.files, words);
        const extra = [r.capped ? 'Stopped at 3000 files.' : '', r.skipped ? `${r.skipped} link${r.skipped === 1 ? '' : 's'} or big file${r.skipped === 1 ? '' : 's'} skipped.` : ''].filter(Boolean).join(' ');
        st.result = { ...s, scope: st.scope, where: st.scope === 'staged' ? `the staged changes of ${r.dir}` : r.dir, files: r.files.length, extra, lock: r.lock };
      }
    } catch (e) { Kit.toast(e.message, { error: true }); }
    st.busy = false; drawAll();
  }
  async function openSource() {
    if (!api) return;
    try {
      const r = await call(api.openSource());
      if (!r) return;
      st.text = r.text; st.source = r.name; st.leak = false; st.result = null;
      const w = wordsFrom(r.text); if (w.length) st.words = w.join(', ');
      drawAll();
    } catch (e) { Kit.toast(e.message, { error: true }); }
  }
  function useSample() { st.text = M.SAMPLE; st.source = 'sample'; st.words = M.SAMPLE_WORDS.join(', '); st.leak = false; st.result = null; drawAll(); }
  async function copyMirror() {
    try { await navigator.clipboard.writeText(mirrorText()); Kit.toast('The mirror is copied.'); } catch { Kit.toast('It could not be copied here.', { error: true }); }
  }
  async function saveMirror() {
    if (!api) return;
    const s = M.scan([{ name: st.target, text: mirrorText() }], wordList());
    if (s.state !== 'clear') { st.scope = 'mirror'; st.result = { ...s, scope: 'mirror', where: 'the mirror', files: 1 }; drawAll(); Kit.toast('A private detail is still in the mirror, so it was not saved.', { error: true }); return; }
    try { const r = await call(api.save(st.target, mirrorText(), wordList())); if (r.saved) Kit.toast(`${r.name} is saved. The leak scan found nothing in it.`); } catch (e) { Kit.toast(e.message, { error: true }); }
  }

  ui.mirror = { load: () => drawAll(), scan: runScan, set: (o) => { Object.assign(st, o); if (!('result' in o)) st.result = null; drawAll(); }, state: () => ({ ...st, mirror: mirrorText() }) };
  ui.onShow && ui.onShow('mirror', () => drawAll());
  ui.addCommand && ui.addCommand({ label: 'Sanitized instruction mirror', icon: 'copy', run: () => ui.showWorkspace('mirror') });
  drawAll();
})();

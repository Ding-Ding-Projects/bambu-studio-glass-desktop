// The page "Local installer release": the checks build-installer.bat makes in its own order, real
// SHA-256 hashes, SHA256SUMS.txt, release-notes.md and the publish command, and the read back check
// against a release answer that the person pastes (rules in localrel-core.js). Nothing is uploaded.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-lr]');
  const B = window.BSG;
  const L = window.BSG_LOCALREL;
  if (!root || !B || !L || !window.crypto || !crypto.subtle) return;
  const { $, $$, icon, esc, toast } = B;
  const motion = () => document.documentElement.dataset.motion === 'full';
  const wait = (ms) => new Promise((r) => setTimeout(r, motion() ? ms : 0));
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const save = (text, name, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  };
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast(`Could not copy the ${what.toLowerCase()}`, { kind: 'warn' }); }
  };
  const kb = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const VERSION = '0.1.0';

  let situation = 'ok';
  let publish = true;
  let last = null;
  let busy = false;
  const combo = $('.lrcombos .combo', root);
  if (combo) B.wireCombo(combo, (v) => { situation = v; });
  const nopub = $('[data-lr-nopub]', root);
  nopub.addEventListener('click', () => {
    const on = nopub.getAttribute('aria-checked') !== 'true';
    nopub.setAttribute('aria-checked', String(on));
    publish = !on;
  });

  const STATE = { ok: ['okcircle', 'Passed'], bad: ['x', 'Stopped'], sample: ['desktop', 'On Windows'], wait: ['time', 'Waiting'] };
  const drawSteps = (steps, upto) => {
    $('[data-lr-steps]', root).innerHTML = steps.map((s, i) => {
      const st = i < upto ? s.state : 'wait';
      const [ic, word] = STATE[st];
      return `<li data-state="${st === 'sample' ? 'warn' : st === 'wait' ? 'idle' : st}"${i === upto - 1 ? ' data-new' : ''}><span class="mcdot" aria-hidden="true">${st === 'bad' ? icon('x', 's') : i + 1}</span><span class="w"><strong>${esc(s.label)}</strong>${i < upto && s.detail ? `<span class="cap">${esc(s.detail)}</span>` : ''}${i < upto && s.hint ? `<span class="cap">${esc(s.hint)}</span>` : ''}</span><span class="chip ${st === 'ok' ? 'ok' : st === 'bad' ? 'bad' : st === 'sample' ? 'warn' : 'mute'}">${icon(ic, 's')}<span>${word}</span></span></li>`;
    }).join('');
  };
  const drawFiles = (files) => {
    $('[data-lr-files]', root).innerHTML = (files || []).map((f) => `<li data-item data-text="${esc(f.name)} ${f.sha256}"><span class="lrfi" aria-hidden="true">${icon(f.name.endsWith('.txt') ? 'checklist' : 'file', 's')}</span><span class="w"><strong>${esc(f.name)}</strong><code class="cap">${f.sha256}</code></span><span class="chip">${kb(f.size)}</span></li>`).join('');
    document.dispatchEvent(new Event('bsg:lists'));
    for (const b of ['[data-lr-sums]', '[data-lr-notes]', '[data-lr-cmd]']) $(b, root).disabled = !files;
  };
  const drawBack = (out) => {
    const chip = $('[data-lr-backchip]', root);
    const set = (k, v) => { $(k, root).textContent = v; };
    if (!out || !out.view) {
      chip.className = 'chip';
      chip.innerHTML = `${icon('time', 's')}<span>${out && out.ok && !out.published ? 'Not published' : 'Not read yet'}</span>`;
      set('[data-lr-tag]', out && out.tag ? `${out.tag} (not created)` : 'None yet');
      for (const k of ['[data-lr-target]', '[data-lr-assets]', '[data-lr-notesd]']) set(k, 'None yet');
      return;
    }
    const good = out.ok;
    chip.className = `chip ${good ? 'ok' : 'bad'}`;
    chip.innerHTML = `${icon(good ? 'verified' : 'error', 's')}<span>${good ? 'Matches the source' : 'Does not match'}</span>`;
    set('[data-lr-tag]', out.view.tag_name);
    set('[data-lr-target]', out.view.target_commitish.slice(0, 7));
    set('[data-lr-assets]', `${out.view.assets.length} files, sizes and SHA-256 ${good ? 'match' : 'checked'}`);
    set('[data-lr-notesd]', 'Commit, unsigned, SHA-256 list');
  };

  $('[data-lr-run]', root).addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    const btn = $('[data-lr-run]', root);
    btn.disabled = true;
    $('[data-lr-res]', root).hidden = true;
    const out = await L.run(L.scenario(situation, VERSION), { publish, version: VERSION });
    const pre = $('[data-lr-log]', root);
    pre.textContent = '';
    drawFiles(null);
    drawBack(null);
    const heads = out.log.map((l, n) => (l.startsWith('== ') ? n : -1)).filter((n) => n >= 0);
    for (let i = 0; i <= out.steps.length; i++) {
      drawSteps(out.steps, i);
      pre.textContent = out.log.slice(0, i < heads.length ? heads[i] : out.log.length).join('\n');
      pre.scrollTop = pre.scrollHeight;
      await wait(260);
    }
    last = out;
    const res = $('[data-lr-res]', root);
    if (!out.ok) say(res, `${out.stop.title}. ${out.log.at(-1)}`, 'bad');
    else if (!out.published) say(res, 'Built and hashed. Nothing was published, as asked.', 'ok');
    else say(res, `Published ${out.tag} and read it back: every file matches.`, 'ok');
    root.dataset.lrDone = out.ok ? 'ok' : 'bad';
    drawFiles(out.files || null);
    drawBack(out);
    btn.disabled = false;
    busy = false;
  });

  $('[data-lr-copylog]', root).addEventListener('click', () => copy($('[data-lr-log]', root).textContent, 'Console'));
  $('[data-lr-sums]', root).addEventListener('click', () => last && last.sums && save(last.sums, 'SHA256SUMS.txt', 'text/plain'));
  $('[data-lr-notes]', root).addEventListener('click', () => last && last.notes && save(last.notes, 'release-notes.md', 'text/markdown'));
  $('[data-lr-cmd]', root).addEventListener('click', () => last && last.command && copy(last.command, 'Publish command'));
  $('[data-lr-readcmd]', root).addEventListener('click', () => {
    const tag = (last && last.tag) || L.tagOf(VERSION, L.COMMIT);
    copy(`gh api repos/OWNER/REPO/releases/tags/${tag}`, 'Read command');
  });

  // A pasted release answer, checked against the files of the last run
  $('[data-lr-verify]', root).addEventListener('click', () => {
    const res = $('[data-lr-vres]', root);
    if (!last || !last.files) { say(res, 'Run the script first, so there are files to check the release against.', 'warn'); return; }
    let view;
    try { view = JSON.parse($('[data-lr-paste]', root).value); } catch { say(res, 'That is not the JSON that gh api prints.', 'bad'); return; }
    const check = L.verify(view, last.tag, L.COMMIT, last.files);
    say(res, check.ok ? `${last.tag} matches: tag, commit and all ${last.files.length} files.` : `${check.title}. ${check.hint || ''}`.trim(), check.ok ? 'ok' : 'bad');
  });
  // Fill the paste box with the answer a matching release gives, so the check can be tried
  $('[data-lr-paste]', root).addEventListener('focus', (e) => {
    if (!e.target.value && last && last.view) e.target.value = JSON.stringify(last.view, null, 2);
  });

  // The person's own folder
  $('[data-lr-pick]', root).addEventListener('change', async (e) => {
    const list = await Promise.all([...e.target.files].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    e.target.value = '';
    if (!list.length) return;
    const found = await L.checkFolder(list, VERSION);
    const miss = found.filter((w) => !w.hits.length).length;
    $('[data-lr-want]', root).innerHTML = found.map((w) => `<li data-state="${w.hits.length ? 'ok' : 'bad'}"><span class="mcdot" aria-hidden="true">${icon(w.hits.length ? 'check' : 'x', 's')}</span><span class="w"><strong>${esc(w.want)}</strong><span class="cap">${w.hits.length ? esc(w.hits.join(', ')) : 'Not found'}</span></span></li>`).join('')
      + list.map((f) => `<li data-state="info"><span class="mcdot" aria-hidden="true">${icon('file', 's')}</span><span class="w"><strong>${esc(f.name)}</strong><code class="cap">${f.sha256}</code></span></li>`).join('');
    const core = found.slice(0, L.ASSETS.length).every((w) => w.hits.length);
    say($('[data-lr-ores]', root), core ? (miss ? `The installer files are all here. ${miss} extra file${miss > 1 ? 's are' : ' is'} missing, which only a git checkout builds.` : 'Every expected file is here and hashed.') : 'An expected installer file is missing, so the script would stop before publishing.', core ? (miss ? 'warn' : 'ok') : 'bad');
  });

  drawSteps([{ label: 'Checking rights' }, { label: 'Fetching dependencies' }, { label: 'Checking the source and the release' }, { label: 'Building the C++ engine' }, { label: 'Building the installer' }, { label: 'Verifying the installer' }, { label: 'Publishing the GitHub release' }, { label: 'Reading the release back' }], 0);
  drawFiles(null);
})();

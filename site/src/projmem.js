// The page "Project memory folders": pick a memory/projects folder (or use the samples), see each
// project's files in the repository or public mirror view, run the layout check for real, save the
// public mirror, and make a new project's folder (rules in projmem-core.js). Nothing is sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-pm]');
  const B = window.BSG;
  const M = window.BSG_PROJMEM;
  const X = window.BSG_EXPORT;
  if (!root || !B || !M) return;
  const { $, $$, icon, esc, toast, wireCombo } = B;

  let files = M.SAMPLE.slice();
  let source = 'The samples';
  let dirs = M.folders(files);
  let sel = 0;
  let mirrorView = false;
  let show = 'all';

  const save = (name, list) => {
    if (!X) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([X.zip(list.map((f) => ({ name: f.path, data: f.text })))], { type: 'application/zip' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };

  const drawFolders = () => {
    $('[data-pm-src]', root).textContent = source;
    $('[data-pm-dirs]', root).innerHTML = dirs.map((d, i) => {
      const bits = [d.readme ? 'profile' : 'no profile', d.lessons ? 'lessons' : '', d.priv.length ? 'private snapshot' : ''].filter(Boolean).join(', ');
      return `<li data-item data-text="${esc(d.name)} ${esc(bits)}"><button type="button" class="pmdir" data-pm-pick="${i}" aria-pressed="${i === sel}">${icon('folder', 's')}<span class="w"><strong>${esc(d.name)}</strong><span class="cap">${esc(bits)}</span></span></button></li>`;
    }).join('');
    document.dispatchEvent(new Event('bsg:lists'));
  };

  const drawFiles = () => {
    const d = dirs[sel];
    $('[data-pm-sel]', root).textContent = d ? d.name : 'No folder';
    if (!d) { $('[data-pm-files]', root).innerHTML = ''; return; }
    const rows = [
      { key: 'README.md', req: true, have: !!d.readme, note: 'Scoped profile: what this project covers, and nothing global.' },
      { key: 'lessons.md', req: false, have: !!d.lessons, note: 'Verified methods only, each one tried and confirmed.' },
      { key: 'private/', req: false, have: d.priv.length > 0, note: `Snapshot kept with the repository, never mirrored.${d.priv.length ? ` ${d.priv.length} file${d.priv.length > 1 ? 's' : ''}.` : ''}` },
    ].filter((r) => show === 'all' || (show === 'req' ? r.req : !r.req));
    $('[data-pm-files]', root).innerHTML = rows.map((r) => {
      const hidden = mirrorView && r.key === 'private/' && r.have;
      const st = !r.have ? (r.req ? 'bad' : 'mute') : hidden ? 'off' : 'ok';
      const word = !r.have ? (r.req ? 'Missing' : 'Not present') : hidden ? 'Left out of the mirror' : 'Present';
      return `<li data-state="${st}"><span class="pmfi" aria-hidden="true">${icon(r.key.endsWith('/') ? 'folder' : 'file', 's')}</span><span class="w"><code>${esc(r.key)}</code><span class="cap">${r.req ? 'Required' : 'Optional'}. ${esc(r.note)}</span></span><span class="chip ${st === 'ok' ? 'ok' : st === 'bad' ? 'bad' : st === 'off' ? 'warn' : 'mute'}">${esc(word)}</span></li>`;
    }).join('');
    const scope = d.readme ? (d.readme.text.match(/^(?:#{1,6}\s*scope\b.*\n+([^\n#][^\n]*)|scope\s*:\s*(.+))$/im) || []) : [];
    $('[data-pm-scope]', root).textContent = d.readme ? (scope[1] || scope[2] || 'This profile states no scope.') : 'No profile to read.';
  };

  const run = (animate) => {
    const view = mirrorView ? M.folders(M.mirror(files)) : dirs;
    const r = M.check(view, { mirrorView });
    $('[data-pm-checks]', root).innerHTML = r.items.map((x, n) => `<li data-state="${x.ok ? 'ok' : 'bad'}" style="--d:${(n * 0.12).toFixed(2)}s"${animate ? ' data-anim' : ''}><span class="mcsi" aria-hidden="true">${icon(x.ok ? 'check' : 'error', 's')}</span><span class="w"><strong>${esc(x.label)}</strong><span class="cap">${x.ok ? 'Passes' : esc(x.bad.slice(0, 4).join('; ') + (x.bad.length > 4 ? `; and ${x.bad.length - 4} more` : ''))}</span></span></li>`).join('');
    const head = $('[data-pm-res]', root);
    head.dataset.state = r.passed === r.items.length ? 'ok' : 'bad';
    head.textContent = `${r.passed} of ${r.items.length} checks pass for ${r.folders} folder${r.folders === 1 ? '' : 's'}, ${mirrorView ? 'public mirror view' : 'repository view'}`;
    return r;
  };

  const all = (animate = false) => { drawFolders(); drawFiles(); run(animate); };

  $('[data-pm-dirs]', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-pm-pick]');
    if (!b) return;
    sel = Number(b.dataset.pmPick);
    $$('[data-pm-pick]', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    drawFiles();
  });
  $$('[data-pm-view] button', root).forEach((b, i) => b.addEventListener('click', () => {
    mirrorView = i === 1;
    $$('[data-pm-view] button', root).forEach((x, n) => x.setAttribute('aria-pressed', String(n === i)));
    $('[data-pm-viewnote]', root).textContent = mirrorView ? 'Public mirror view: private snapshots are left out.' : 'Repository view: everything the folders hold.';
    drawFiles();
    run(true);
  }));
  const showCombo = $('[data-pm-show] .combo', root);
  if (showCombo) wireCombo(showCombo, (v) => { show = v || 'all'; drawFiles(); });
  $('[data-pm-run]', root).addEventListener('click', () => { const r = run(true); toast(`${r.passed} of ${r.items.length} checks pass`); });

  $('[data-pm-pickdir]', root).addEventListener('change', async (e) => {
    const list = [...(e.target.files || [])].filter((f) => f.size <= 2_000_000);
    const read = await Promise.all(list.map(async (f) => ({ path: f.webkitRelativePath || f.name, size: f.size, text: /\.(md|txt)$/i.test(f.name) ? await f.text() : '' })));
    e.target.value = '';
    const found = M.folders(read);
    if (!found.length) { toast('No project folders found. Pick memory/projects or the folder above it.', { kind: 'warn' }); return; }
    files = read;
    dirs = found;
    sel = 0;
    source = `Your folder, ${found.length} project folder${found.length === 1 ? '' : 's'}, read in this tab`;
    all(true);
    toast(`Read ${read.length} files`);
  });
  $('[data-pm-sample]', root).addEventListener('click', () => { files = M.SAMPLE.slice(); dirs = M.folders(files); sel = 0; source = 'The samples'; all(true); });
  $('[data-pm-mirror]', root).addEventListener('click', () => {
    const m = M.mirror(files).filter((f) => f.text);
    save('public-mirror.zip', m);
    toast(`Saved the public mirror: ${m.length} files, ${files.length - M.mirror(files).length} private left behind`);
  });

  // A new project's folder
  $('[data-pm-make]', root).addEventListener('click', () => {
    const r = M.newFolder($('[data-pm-name]', root).value, $('[data-pm-scopein]', root).value, $('[data-pm-lessons]', root).getAttribute('aria-checked') === 'true');
    const out = $('[data-pm-made]', root);
    out.dataset.state = r.ok ? 'ok' : 'bad';
    if (!r.ok) { out.textContent = r.reason; return; }
    out.textContent = `Saved ${r.files.map((f) => f.path).join(' and ')}. The layout check passes for it.`;
    save(`${r.files[0].path.split('/')[2]}-memory.zip`, r.files);
  });
  const ls = $('[data-pm-lessons]', root);
  ls.addEventListener('click', () => ls.setAttribute('aria-checked', String(ls.getAttribute('aria-checked') !== 'true')));

  all(false);
})();

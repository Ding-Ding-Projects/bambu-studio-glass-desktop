// The rules build-installer.bat follows to publish a locally built installer as a GitHub release
// (scripts/build-installer.ps1, build.manifest.json): the gates before anything is built, the
// expected files, SHA256SUMS.txt, the release notes and the gh command, and the read back that must
// match before the release counts as published. Pure functions, no network.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const C = (typeof globalThis !== 'undefined' && globalThis.crypto) || null;
  const TAG_PREFIX = 'local';
  const ASSETS = ['*Setup*.exe', 'RELEASES', '*.nupkg'];
  const GIT_EXTRA = (version) => [`BambuStudio-Glass-Deploy-${version}.exe`, 'bambu-studio-glass-docs-mobile.pdf'];
  const UNSIGNED = 'Signing: unsigned. Windows SmartScreen will show an unknown publisher warning.';
  const SCENARIOS = [
    { value: 'ok', label: 'Clean tree, HEAD pushed' },
    { value: 'dirty', label: 'Uncommitted changes' },
    { value: 'unpushed', label: 'HEAD not pushed yet' },
    { value: 'tag', label: 'Release already exists' },
    { value: 'signin', label: 'gh not signed in' },
    { value: 'missing', label: 'Update package missing' },
    { value: 'changed', label: 'Source changed in build' },
    { value: 'readback', label: 'Read back differs' },
  ];
  const COMMIT = '7f3c2a1e9b4d6c8a0f1e2d3c4b5a69788766e5d4';

  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const sha256 = async (bytes) => hex(await C.subtle.digest('SHA-256', bytes));
  // Get-ChildItem -Filter: * matches any run of characters, case-insensitively.
  const glob = (pattern, name) => new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i').test(name);
  const tagOf = (version, commit, prefix = TAG_PREFIX) => `v${version}-${prefix}.${commit.slice(0, 7)}`;

  const fill = (name, n) => { const b = new Uint8Array(n); let x = 0; for (const c of name) x = (x * 31 + c.charCodeAt(0)) >>> 0; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; } return b; };
  function sampleFiles(version) {
    return [
      { name: `BambuStudio-Glass-Setup-${version}.exe`, bytes: fill('setup', 6144) },
      { name: 'RELEASES', bytes: new TextEncoder().encode(`0000000000000000000000000000000000000000 BambuStudioGlass-${version}-full.nupkg 9216\n`) },
      { name: `BambuStudioGlass-${version}-full.nupkg`, bytes: fill('full', 9216) },
      { name: `BambuStudio-Glass-Deploy-${version}.exe`, bytes: fill('deploy', 3072) },
      { name: 'bambu-studio-glass-docs-mobile.pdf', bytes: new TextEncoder().encode('%PDF-1.4\n% sample document\n%%EOF\n') },
    ];
  }
  // A start state for each scenario: the source, GitHub and the files the build would make.
  function scenario(value, version) {
    const s = { kind: 'git', commit: COMMIT, dirty: [], remoteHead: COMMIT, branch: 'main', signedIn: true, tagExists: false, files: sampleFiles(version), after: null, readback: 'match' };
    if (value === 'dirty') s.dirty = ['M  app/renderer/plate.js', '?? notes.txt'];
    if (value === 'unpushed') s.remoteHead = '3b91d0c4a2e7f6158c9d0b1a2e3f4c5d6e7f8091';
    if (value === 'tag') s.tagExists = true;
    if (value === 'signin') s.signedIn = false;
    if (value === 'missing') s.files = s.files.filter((f) => !/\.nupkg$/i.test(f.name));
    if (value === 'changed') s.after = { commit: COMMIT, dirty: ['M  app/package.json'] };
    if (value === 'readback') s.readback = 'size';
    return s;
  }

  // Runs the gates in the script's order. Returns { steps, log, ok, published, tag, stop, sums, notes, command }.
  async function run(state, opts = {}) {
    const publish = opts.publish !== false;
    const version = opts.version || '0.1.0';
    const steps = [];
    const log = ['> build-installer.bat' + (publish ? '' : ' --no-publish')];
    let stop = null;
    const step = (label, st, detail) => { steps.push({ label, state: st, detail }); log.push(`== ${label}`); if (detail) log.push(`   ${detail}`); };
    const refuse = (label, title, hint) => { stop = { label, title, hint }; steps.push({ label, state: 'bad', detail: title, hint }); log.push(`== ${label}`, `   STOPPED: ${title}`, `   ${hint}`); };
    const finish = (extra) => {
      if (stop) log.push(stop.title === 'The release does not match the source' || /^Release could not verify/.test(stop.title) ? 'The release was created but could not be verified. It does not count as published.' : 'Nothing was uploaded. No tag was pushed.');
      return { steps, log, ok: !stop, published: !stop && publish, stop, ...extra };
    };
    const tag = tagOf(version, state.commit);
    step('Checking rights', 'ok', 'Not administrator, and none is needed.');
    step('Fetching dependencies', 'ok', 'Every tool and package in build.manifest.json is present.');
    // Checking the source and the release
    const label = 'Checking the source and the release';
    if (state.dirty.length) { refuse(label, 'The source has uncommitted or untracked files', 'Commit or remove them, or pass --allow-dirty for a local test build.'); return finish({ tag }); }
    if (publish) {
      if (state.kind !== 'git') { refuse(label, 'Publishing needs a git checkout', 'Use --no-publish to only build the installer.'); return finish({ tag }); }
      if (!state.signedIn) { refuse(label, 'GitHub CLI is not signed in', 'Run: gh auth login   then run build-installer.bat again. Nothing was built or published.'); return finish({ tag }); }
      if (state.remoteHead !== state.commit) { refuse(label, `HEAD is not the pushed ${state.branch}`, `HEAD ${state.commit.slice(0, 7)}, origin/${state.branch} ${state.remoteHead.slice(0, 7)}. Push first, then run again.`); return finish({ tag }); }
      if (state.tagExists) { refuse(label, `Release ${tag} already exists`, 'Make a new commit, or use --no-publish.'); return finish({ tag }); }
      step(label, 'ok', `Will publish ${tag} from ${state.commit.slice(0, 7)}`);
    } else step(label, 'ok', '--no-publish: the installer is built but not published.');
    step('Building the C++ engine', 'sample', 'CMake configure and build. Runs on Windows only.');
    step('Building the installer', 'sample', 'npm ci, then npm run dist:win-installer. Runs on Windows only.');
    // Verifying the installer
    const assets = [];
    for (const p of ASSETS) {
      const hit = state.files.filter((f) => glob(p, f.name));
      if (!hit.length) { refuse('Verifying the installer', `Expected installer file is missing: ${p}`, 'app\\dist\\squirrel-windows'); return finish({ tag }); }
      for (const h of hit) if (!assets.includes(h)) assets.push(h);
    }
    if (state.kind === 'git') {
      for (const n of GIT_EXTRA(version)) {
        const f = state.files.find((x) => x.name === n);
        if (!f) { refuse('Verifying the installer', `Expected file is missing: ${n}`, 'The deployment assistant and the phone documentation are built for a git checkout.'); return finish({ tag }); }
        if (!assets.includes(f)) assets.push(f);
      }
    }
    const lines = [];
    for (const a of assets) {
      if (!a.bytes.length) { refuse('Verifying the installer', 'An installer file is empty', a.name); return finish({ tag }); }
      a.sha256 = await sha256(a.bytes);
      lines.push(`${a.sha256}  ${a.name}`);
    }
    const after = state.after || { commit: state.commit, dirty: [] };
    if (after.commit !== state.commit || after.dirty.length) { refuse('Verifying the installer', 'The source changed during the build', 'Nothing was published.'); return finish({ tag }); }
    const sums = `${lines.join('\r\n')}\r\n`;
    step('Verifying the installer', 'ok', `${assets.length} files hashed into SHA256SUMS.txt. ${UNSIGNED}`);
    const notes = notesText(version, state.commit, lines);
    const files = [...assets.map((a) => ({ name: a.name, size: a.bytes.length, sha256: a.sha256 })), { name: 'SHA256SUMS.txt', size: new TextEncoder().encode(sums).length, sha256: await sha256(new TextEncoder().encode(sums)) }];
    const command = commandText(tag, files.map((f) => f.name), state.commit, version);
    if (!publish) { step('Done', 'ok', 'Installer folder: app\\dist\\squirrel-windows'); return finish({ tag, sums, notes, command, files }); }
    step('Publishing the GitHub release', 'sample', command);
    const view = sampleView(tag, state.commit, files, state.readback);
    const check = verify(view, tag, state.commit, files);
    if (!check.ok) { refuse('Reading the release back', check.title, check.hint); return finish({ tag, sums, notes, command, files, view }); }
    step('Reading the release back', 'ok', `Tag, target and ${files.length} assets match. Published: ${view.html_url}`);
    return finish({ tag, sums, notes, command, files, view });
  }

  function notesText(version, commit, lines) {
    return [`Bambu Studio Glass ${version}, built locally by build-installer.bat from ${commit}.`, '', 'Signing: unsigned.', '', 'SHA-256:', '```', ...lines, '```'].join('\r\n') + '\r\n';
  }
  const q = (s) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
  function commandText(tag, names, commit, version) {
    return `gh release create ${tag} ${names.map(q).join(' ')} --target ${commit} --title ${q(`Bambu Studio Glass ${version} (${commit.slice(0, 7)})`)} --notes-file release-notes.md --latest=false`;
  }
  // What `gh api repos/{owner}/{repo}/releases/tags/TAG` would answer for a matching release.
  function sampleView(tag, commit, files, mode) {
    return {
      tag_name: tag, target_commitish: commit, draft: false, prerelease: false,
      html_url: `https://github.com/OWNER/bambu-studio-glass/releases/tag/${tag}`,
      assets: files.map((f, i) => ({ name: f.name.replace(/ /g, '.'), size: mode === 'size' && i === 0 ? f.size - 1 : f.size, digest: `sha256:${f.sha256}` })),
    };
  }
  // The read back, as the script checks it: the release itself, then every file by name, size and digest.
  function verify(view, tag, commit, files) {
    if (!view || typeof view !== 'object') return { ok: false, title: 'The release does not match the source', hint: 'No release answer was read.' };
    if (view.draft || view.prerelease || view.tag_name !== tag || view.target_commitish !== commit) return { ok: false, title: 'The release does not match the source', hint: tag };
    const list = Array.isArray(view.assets) ? view.assets : [];
    for (const f of files) {
      const hit = list.filter((a) => a && (a.name === f.name || a.name === f.name.replace(/ /g, '.')));
      if (hit.length !== 1 || hit[0].size !== f.size || (hit[0].digest && f.sha256 && hit[0].digest !== `sha256:${f.sha256}`)) return { ok: false, title: `Release could not verify ${f.name}`, hint: view.html_url || tag };
    }
    return { ok: true, title: 'The release matches', hint: '' };
  }

  // Files of the person's own installer folder: which expected files are there, and their hashes.
  async function checkFolder(list, version) {
    const out = [];
    for (const p of ASSETS) out.push({ want: p, hits: list.filter((f) => glob(p, f.name)).map((f) => f.name) });
    for (const n of GIT_EXTRA(version)) out.push({ want: n, hits: list.filter((f) => f.name === n).map((f) => f.name) });
    for (const f of list) f.sha256 = await sha256(f.bytes);
    return out;
  }

  const api = { TAG_PREFIX, ASSETS, GIT_EXTRA, UNSIGNED, SCENARIOS, COMMIT, glob, tagOf, sha256, sampleFiles, scenario, run, notesText, commandText, sampleView, verify, checkFolder };
  if (typeof module === 'object' && module.exports) module.exports = api; else window.BSG_LOCALREL = Object.freeze(api);
})();

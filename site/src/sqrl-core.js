// Rules for the page "Windows installer release check". They are the release's own rules: the
// assets .github/scripts/publish-release.ps1 requires before it publishes, the SHA256SUMS.txt it
// writes, the Squirrel RELEASES file that lists each package with its SHA-1 and size, the updater's
// check of a downloaded Setup.exe (app/updates.cjs) and the Squirrel events the app answers
// (app/squirrel.cjs). Hashing uses the browser's crypto; files stay in the tab.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  // publish-release.ps1, step 1: one asset must match each of these, or the release stops
  const REQUIRED = [
    { re: /Setup.*\.exe$/i, src: 'Setup.*\\.exe$', what: 'the Squirrel setup program' },
    { re: /^RELEASES$/i, src: '^RELEASES$', what: 'the Squirrel package list' },
    { re: /-full\.nupkg$/i, src: '-full\\.nupkg$', what: 'the full Squirrel package' },
    { re: /Build-Assistant/i, src: 'Build-Assistant', what: 'the Build Assistant' },
    { re: /Glass-Deploy-/i, src: 'Glass-Deploy-', what: 'the deployment tool' },
    { re: /docs-mobile\.pdf$/i, src: 'docs-mobile\\.pdf$', what: 'the documents as a PDF' },
    { re: /-x64\.exe$/i, src: '-x64\\.exe$', what: 'the portable app' },
  ];
  const required = (names) => REQUIRED.map((r) => {
    const hit = names.find((n) => r.re.test(n));
    return { pattern: r.src, what: r.what, file: hit || null, ok: !!hit, message: hit ? '' : `Missing release asset matching ${r.src}` };
  });

  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const digest = async (algo, bytes) => hex(await crypto.subtle.digest(algo, bytes));
  const sha1 = (bytes) => digest('SHA-1', bytes);
  const sha256 = (bytes) => digest('SHA-256', bytes);

  // SHA256SUMS.txt as Set-Content -Encoding ascii writes it on Windows
  const sumsText = (rows) => rows.map((r) => `${r.sha256.toLowerCase()}  ${r.name}`).join('\r\n') + '\r\n';
  // app/updates.cjs parseSums
  const parseSums = (text) => {
    const out = {};
    for (const line of String(text).split(/\r?\n/)) {
      const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
      if (m) out[m[2]] = m[1].toLowerCase();
    }
    return out;
  };
  // The updater's check before it starts a downloaded setup, with its own words
  const checkSetup = (sums, name, got) => {
    const want = parseSums(sums)[name];
    if (!want) return { ok: false, message: 'The SHA-256 list does not name the setup file.' };
    if (got !== want) return { ok: false, message: 'The downloaded setup file does not match its SHA-256, so it was not started.' };
    return { ok: true, message: 'The setup file matches its SHA-256, so the updater starts it and the app quits.' };
  };

  // Squirrel RELEASES: one package a line, "<SHA-1> <file name> <size in bytes>"
  const releasesText = (rows) => rows.map((r) => `${r.sha1.toUpperCase()} ${r.name} ${r.size}`).join('\r\n');
  const parseReleases = (text) => {
    const lines = [];
    const problems = [];
    String(text).replace(/^﻿/, '').split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (!line) return;
      const m = /^([0-9a-fA-F]{40})\s+(\S+\.nupkg)\s+(\d+)$/.exec(line);
      if (!m) { problems.push(`Line ${i + 1} is not "SHA-1 file size".`); return; }
      lines.push({ sha1: m[1].toLowerCase(), name: m[2], size: Number(m[3]) });
    });
    return { lines, problems };
  };
  // Every package RELEASES lists must be there, with the same size and SHA-1
  const checkReleases = (text, files) => {
    const { lines, problems } = parseReleases(text);
    const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]));
    const rows = lines.map((l) => {
      const f = byName.get(l.name.toLowerCase());
      if (!f) return { ...l, ok: false, message: `RELEASES lists ${l.name}, but that file was not produced.` };
      if (f.size !== l.size) return { ...l, ok: false, message: `${l.name} is ${f.size} bytes, but RELEASES says ${l.size}.` };
      if (f.sha1 !== l.sha1) return { ...l, ok: false, message: `${l.name} does not match the SHA-1 in RELEASES.` };
      return { ...l, ok: true, message: `${l.name} matches its size and SHA-1.` };
    });
    if (!lines.length && !problems.length) problems.push('RELEASES lists no package.');
    if (lines.length && !lines.some((l) => /-full\.nupkg$/i.test(l.name))) problems.push('RELEASES lists no full package, so a new install has nothing to start from.');
    return { rows, problems, ok: !problems.length && rows.every((r) => r.ok) };
  };

  // The whole release check, in the order the release runs it. Any failure blocks the release and no
  // other installer is offered in its place.
  const releaseCheck = (files) => {
    const req = required(files.map((f) => f.name));
    const rel = files.find((f) => /^RELEASES$/i.test(f.name));
    const pk = rel ? checkReleases(rel.text || '', files.filter((f) => /\.nupkg$/i.test(f.name))) : { rows: [], problems: ['There is no RELEASES file to check.'], ok: false };
    const reasons = [...req.filter((r) => !r.ok).map((r) => r.message), ...pk.problems, ...pk.rows.filter((r) => !r.ok).map((r) => `Squirrel packaging failed: ${r.message}`)];
    return { required: req, packages: pk, ok: !reasons.length, reasons, sums: reasons.length ? '' : sumsText(files) };
  };

  // app/squirrel.cjs: what each Squirrel event makes the app do
  const EVENTS = [
    { arg: '--squirrel-install', action: 'install', does: 'Adds the Start menu and desktop shortcuts, puts the command on PATH, then quits.' },
    { arg: '--squirrel-updated', action: 'install', does: 'Refreshes the shortcuts and the PATH entry for the new version, then quits.' },
    { arg: '--squirrel-uninstall', action: 'uninstall', does: 'Removes the shortcuts, its PATH entry and its launcher, then quits.' },
    { arg: '--squirrel-obsolete', action: 'quit', does: 'An old version that an update replaced quits at once.' },
    { arg: '--squirrel-firstrun', action: null, does: 'An ordinary start: setup opens the app for the first time, so the window opens.' },
  ];
  const squirrelAction = (arg) => {
    switch (arg) {
      case '--squirrel-install': case '--squirrel-updated': return 'install';
      case '--squirrel-uninstall': return 'uninstall';
      case '--squirrel-obsolete': return 'quit';
      default: return null;
    }
  };
  // app/updates.cjs installedBySetup: Update.exe sits one folder above the versioned app folder
  const installedBySetup = (execPath, exists) => {
    const parts = String(execPath).split('\\');
    if (parts.length < 3) return false;
    return !!exists(parts.slice(0, -2).concat('Update.exe').join('\\'));
  };

  // Setup.exe's first run for the current user, the steps it shows
  const FIRST_RUN = (version) => [
    { t: 'Unpacking the full package', d: `BambuStudioGlass-${version}-full.nupkg` },
    { t: 'Copying the app for this user', d: `%LocalAppData%\\BambuStudioGlass\\app-${version}` },
    { t: 'Adding Update.exe one folder above', d: '%LocalAppData%\\BambuStudioGlass\\Update.exe' },
    { t: 'Running the install event', d: '--squirrel-install: shortcuts and the command on PATH' },
    { t: 'Starting the app', d: '--squirrel-firstrun: the window opens' },
  ];
  const UNSIGNED = 'Setup.exe is unsigned, so Windows can name the publisher as unknown. Only run files you downloaded from the project\'s own release page.';

  // Sample release: small files with fixed bytes, so their hashes are real
  const SAMPLE = (version) => {
    const enc = new TextEncoder();
    const fill = (name, n) => { const b = new Uint8Array(n); let x = 0; for (const c of name) x = (x * 31 + c.charCodeAt(0)) >>> 0; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; b[i] = x >>> 24; } return b; };
    return [
      { name: `BambuStudio-Glass-Setup-${version}.exe`, bytes: fill('setup', 6144), kind: 'Setup program' },
      { name: `BambuStudioGlass-${version}-full.nupkg`, bytes: fill('full', 9216), kind: 'Full package' },
      { name: `BambuStudioGlass-${version}-delta.nupkg`, bytes: fill('delta', 2048), kind: 'Delta package' },
      { name: `BambuStudio-Glass-${version}-x64.exe`, bytes: fill('portable', 7168), kind: 'Portable app' },
      { name: `BambuStudio-Glass-Build-Assistant-${version}.exe`, bytes: fill('assist', 3072), kind: 'Build Assistant' },
      { name: `BambuStudio-Glass-Deploy-${version}.exe`, bytes: fill('deploy', 3072), kind: 'Deployment tool' },
      { name: 'bambu-studio-glass-docs-mobile.pdf', bytes: enc.encode('%PDF-1.4\n% sample document for the release check\n%%EOF\n'), kind: 'Documents' },
    ];
  };

  const api = { REQUIRED, required, sha1, sha256, sumsText, parseSums, checkSetup, releasesText, parseReleases, checkReleases, releaseCheck, EVENTS, squirrelAction, installedBySetup, FIRST_RUN, UNSIGNED, SAMPLE };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.BSG_SQRL = Object.freeze(api);
})();

// A stand-in for the parts of GitHub's API that the update check reads, for the tests and the
// pictures. Mode 'coming' has a Release run building; 'ready' has a newer release published;
// 'current' has nothing newer. The setup file it serves is a few bytes with a matching SHA-256.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const crypto = require('node:crypto');
const http = require('node:http');

const REPO = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const OWN = { commit: 'a'.repeat(40), run: 90 };
const NEXT = { commit: 'b'.repeat(40), run: 95 };
const SETUP_NAME = 'BambuStudio-Glass-Setup-0.1.95.exe';
const SETUP_BYTES = Buffer.from('stand-in setup file\n');

const at = (base, min) => new Date(base + min * 60000).toISOString().replace(/\.\d+Z$/, 'Z');

function fakeGithub({ now = () => Date.now() } = {}) {
  let mode = 'coming';
  let badSum = false;
  const seen = [];
  const t0 = () => now() - 14 * 60000; // the building run started 14 minutes ago

  function step(name, status, s, e) { return { name, status, conclusion: status === 'completed' ? 'success' : null, started_at: s, completed_at: e }; }
  function buildingJob() {
    const b = t0();
    return { id: 2, status: 'in_progress', started_at: at(b, 0), steps: [
      step('Set up job', 'completed', at(b, 0), at(b, 0.2)),
      step('build.bat /s', 'completed', at(b, 0.2), at(b, 4.3)),
      step('build-installer.bat /s --no-publish', 'completed', at(b, 4.3), at(b, 6.4)),
      step('Portable app', 'completed', at(b, 6.4), at(b, 7.4)),
      step('Start check (the packaged app must open its window)', 'in_progress', at(b, 7.4), null),
      step('Build assistant (portable exe with the source inside)', 'queued', null, null),
      step('Publish a normal release', 'queued', null, null),
    ] };
  }
  function finishedJob() {
    const b = Date.parse('2026-12-12T08:00:00Z');
    return { id: 1, status: 'completed', started_at: at(b, 0), completed_at: at(b, 23), steps: [
      step('build.bat /s', 'completed', at(b, 0.2), at(b, 4.4)),
      step('build-installer.bat /s --no-publish', 'completed', at(b, 4.4), at(b, 6.5)),
      step('Portable app', 'completed', at(b, 6.5), at(b, 7.5)),
      step('Start check (the packaged app must open its window)', 'completed', at(b, 7.5), at(b, 9.5)),
      step('Build assistant (portable exe with the source inside)', 'completed', at(b, 9.5), at(b, 19)),
      step('Publish a normal release', 'completed', at(b, 19), at(b, 23)),
    ] };
  }
  const commits = [
    'Engine slices with infill and supports from the full presets',
    'Search across every process setting',
    'Faster Arrange all on crowded plates',
    'Ink Dispenser slot colours stay right after a sync',
    'Regex button inside every search field',
  ].map((m) => ({ commit: { message: `${m}\n\nMore words.` } }));

  function answer(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    seen.push(p + url.search);
    const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    const base = `http://${req.headers.host}`;
    if (p === `/repos/${REPO}/releases/latest`) {
      if (mode !== 'ready') return json(200, { tag_name: `v0.1.${OWN.run}-ci.${OWN.run}`, target_commitish: OWN.commit, published_at: '2026-12-12T07:59:40Z', assets: [], html_url: `https://github.com/${REPO}/releases/tag/v0.1.${OWN.run}-ci.${OWN.run}` });
      return json(200, {
        tag_name: `v0.1.${NEXT.run}-ci.${NEXT.run}`, target_commitish: NEXT.commit, published_at: at(now(), -6), html_url: `https://github.com/${REPO}/releases/tag/v0.1.${NEXT.run}-ci.${NEXT.run}`,
        assets: [
          { name: SETUP_NAME, size: 50331648, browser_download_url: `${base}/download/${SETUP_NAME}` },
          { name: 'SHA256SUMS.txt', size: 300, browser_download_url: `${base}/download/SHA256SUMS.txt` },
        ],
      });
    }
    if (p === `/repos/${REPO}/actions/workflows/release.yml/runs`) {
      if (url.searchParams.get('status') === 'success') return json(200, { workflow_runs: [{ id: 1, run_number: OWN.run, status: 'completed', head_sha: OWN.commit }] });
      const building = mode === 'coming';
      return json(200, { workflow_runs: [{ id: building ? 2 : 1, run_number: building ? NEXT.run : (mode === 'ready' ? NEXT.run : OWN.run), status: building ? 'in_progress' : 'completed', head_sha: mode === 'current' ? OWN.commit : NEXT.commit, run_started_at: at(t0(), 0) }] });
    }
    if (p === `/repos/${REPO}/actions/runs/2/jobs`) return json(200, { jobs: [buildingJob()] });
    if (p === `/repos/${REPO}/actions/runs/1/jobs`) return json(200, { jobs: [finishedJob()] });
    if (p.startsWith(`/repos/${REPO}/compare/`)) return json(200, { total_commits: commits.length, commits });
    if (p === `/download/${SETUP_NAME}`) { res.writeHead(200, { 'Content-Length': SETUP_BYTES.length }); return res.end(SETUP_BYTES); }
    if (p === '/download/SHA256SUMS.txt') {
      const sum = badSum ? '0'.repeat(64) : crypto.createHash('sha256').update(SETUP_BYTES).digest('hex');
      res.writeHead(200); return res.end(`${sum}  ${SETUP_NAME}\n`);
    }
    return json(404, { message: 'Not Found' });
  }

  const server = http.createServer(answer);
  return {
    server, seen,
    setMode: (m) => { mode = m; },
    breakSum: (on = true) => { badSum = on; },
    own: OWN, next: NEXT, setupName: SETUP_NAME, setupBytes: SETUP_BYTES,
  };
}

module.exports = { fakeGithub, REPO, OWN, NEXT };

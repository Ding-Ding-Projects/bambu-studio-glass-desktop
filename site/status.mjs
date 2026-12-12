// The project's status report for a status hub: its repository, its release channel and the
// result of its release checks, written as status.json when the website is built and shown on
// the Status page. The website sends it nowhere; a hub reads the published file.
// SPDX-License-Identifier: AGPL-3.0-only

export const STATUS_SCHEMA = 'bambu-studio-glass-status/1';
export const STATUS_FILE = 'status.json';

const SHA = /^[0-9a-f]{40}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const iso = (v) => (typeof v === 'string' && ISO.test(v) ? new Date(v).toISOString() : null);
const sha = (v) => (typeof v === 'string' && SHA.test(v) ? v : null);
const https = (v) => (typeof v === 'string' && /^https:\/\/github\.com\/[^\s"<>]+$/.test(v) ? v : null);

// The channel a release tag belongs to: v0.1.134-ci.134 is the ci channel, v1.2.0 is stable,
// v1.2.0-beta.3 is beta. Anything else is unknown.
export function channelOf(tag, prerelease = false) {
  const m = /^v\d+\.\d+\.\d+(?:-([a-z]+)(?:\.\d+)?)?$/.exec(String(tag || ''));
  if (!m) return 'unknown';
  if (m[1]) return m[1];
  return prerelease ? 'prerelease' : 'stable';
}

// overall: 'ok' when the newest release passed every check, 'building' is added as a flag,
// 'failing' when the check failed, 'none' when nothing is published yet.
export function statusReport({ repo, release = {}, commit = '', builtAt = '', version = '', tally = {}, roadmap = null, site = '' }) {
  const state = ['checked', 'failed', 'none'].includes(release.state) ? release.state : 'failed';
  const b = release.building && typeof release.building === 'object' ? release.building : null;
  const steps = b && Array.isArray(b.steps) ? b.steps : [];
  return {
    schema: STATUS_SCHEMA,
    project: 'Bambu Studio Glass',
    repository: { name: repo, url: `https://github.com/${repo}`, branch: 'main' },
    overall: state === 'checked' ? 'ok' : state === 'none' ? 'none' : 'failing',
    channel: state === 'none' ? null : channelOf(release.tag, release.prerelease),
    release: state === 'none' ? null : {
      tag: release.tag || null,
      // the plain name: the code name after ' · ' is left to the release page
      name: release.name ? String(release.name).split(' · ')[0] : null,
      published: iso(release.publishedAt),
      url: https(release.htmlUrl),
      checks: {
        result: state === 'checked' ? 'passed' : 'failed',
        passed: state === 'checked' && Array.isArray(release.checks) ? release.checks.map(String) : [],
        reason: state === 'checked' ? null : String(release.reason || 'The release check did not pass.'),
      },
      installer: state === 'checked' && release.setup ? { name: release.setup.name, size: release.setup.size, sha256: release.setup.sha256 || null } : null,
    },
    building: b ? {
      commit: sha(b.commit),
      queued: Boolean(b.queued),
      started: iso(b.started),
      stepsDone: steps.filter((s) => s.state === 'done').length,
      steps: steps.filter((s) => s.state !== 'skipped').length,
      url: https(b.url),
    } : null,
    website: {
      url: site,
      version,
      commit: sha(commit),
      built: iso(builtAt),
      features: { total: Object.values(tally).reduce((a, n) => a + n, 0), ...tally },
      roadmap,
    },
    checkedAt: iso(release.checkedAt) || iso(builtAt),
  };
}

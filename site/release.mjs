// Decides whether the website may show a download button.
// The button appears only when every check here passes. Anything else is shown as
// "no release" or "check failed", with the reason.
// SPDX-License-Identifier: AGPL-3.0-only

export const REPO = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const SETUP = /^BambuStudio-Glass-Setup-[0-9][0-9A-Za-z.+-]*\.exe$/;
const SUMS = 'SHA256SUMS.txt';

/** Reads "hash  name" lines (the name may start with * for binary mode). */
export function parseSums(text) {
  const out = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) out.set(m[2].replace(/^.*[\\/]/, ''), m[1].toLowerCase());
  }
  return out;
}

// App releases are tagged v<version>-..., for example v0.1.0-ci.15 from GitHub Actions or
// v0.1.0-local.<commit> from build-installer.bat. Other releases in the same repository,
// such as an engine package, never count as the app's newest release.
const APP_TAG = /^v[0-9]/;

/** Newest published release of the app that is not a draft. */
export function newest(releases) {
  return [...(Array.isArray(releases) ? releases : [])]
    .filter((r) => r && !r.draft && r.published_at && APP_TAG.test(String(r.tag_name || '')))
    .sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)))[0] || null;
}

/**
 * @param releases the list from GET /repos/{repo}/releases, or null when it could not be read
 * @param sumsFor  (release) => text of that release's SHA256SUMS.txt, or null
 * @returns {{state:'checked'|'none'|'failed', reason?:string, checks?:string[], ...}}
 */
export function verifyRelease(releases, sumsFor, repo = REPO) {
  if (!Array.isArray(releases)) return { state: 'failed', reason: 'The list of releases could not be read from GitHub when this page was built.' };
  const rel = newest(releases);
  if (!rel) return { state: 'none', reason: 'No release of the app has been published yet.' };
  const fail = (reason) => ({ state: 'failed', reason, tag: rel.tag_name, name: rel.name, htmlUrl: rel.html_url });
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const setup = assets.find((a) => SETUP.test(a.name));
  if (!setup) return fail('The newest release has no installer file.');
  if (setup.state !== 'uploaded' || !(setup.size > 0)) return fail('The installer file in the newest release is not fully uploaded.');
  const prefix = `https://github.com/${repo}/releases/download/${rel.tag_name}/`;
  if (typeof setup.browser_download_url !== 'string' || setup.browser_download_url !== prefix + setup.name) {
    return fail('The installer link does not point at this release on GitHub.');
  }
  if (!assets.some((a) => a.name === SUMS)) return fail('The newest release has no SHA256SUMS.txt file.');
  const sums = parseSums(sumsFor(rel));
  const listed = sums.get(setup.name);
  if (!listed) return fail('SHA256SUMS.txt in the newest release does not list the installer.');
  const checks = [
    'Published on GitHub, not a draft',
    'The installer file is fully uploaded',
    'SHA256SUMS.txt lists the installer',
    'The link points at this exact release',
  ];
  if (typeof setup.digest === 'string' && setup.digest.startsWith('sha256:')) {
    if (setup.digest.slice(7).toLowerCase() !== listed) return fail('The installer on GitHub does not match the hash in SHA256SUMS.txt.');
    checks.push('GitHub\'s own hash of the file matches SHA256SUMS.txt');
  }
  const others = assets
    .filter((a) => a !== setup && a.state === 'uploaded' && a.browser_download_url === prefix + a.name)
    .map((a) => ({ name: a.name, size: a.size, url: a.browser_download_url, sha256: sums.get(a.name) || null }));
  return {
    state: 'checked',
    tag: rel.tag_name,
    name: rel.name || rel.tag_name,
    prerelease: Boolean(rel.prerelease),
    publishedAt: rel.published_at,
    htmlUrl: rel.html_url || `https://github.com/${repo}/releases/tag/${rel.tag_name}`,
    setup: { name: setup.name, size: setup.size, url: setup.browser_download_url, sha256: listed },
    others,
    checks,
  };
}

const SHA = /\bbuilt from ([0-9a-f]{40})\b/;
// A dish photo is taken only from the public catalogue's own release assets.
export const PHOTO = /\(\[photo\]\((https:\/\/github\.com\/Ding-Ding-Projects\/dim-sum-photos\/releases\/download\/catalog-v1[A-Za-z0-9._-]*\/[A-Za-z0-9._-]+\.(?:png|jpe?g|webp))\)/;
const LINE = (body, label) => (new RegExp(`^${label}: (.+)$`, 'm').exec(String(body || '')) || [])[1] || null;

/**
 * The release notes as GitHub keeps them, ready for the safe Markdown renderer: the code name
 * line is left out (the page shows it on its own, so School mode can hide it), links that are
 * not https become their plain label, and very long notes are cut at a line with a mark.
 * @returns {string}
 */
export function releaseNotes(body, max = 6000) {
  let s = String(body || '').replace(/\r\n?/g, '\n').replace(/^Code name: .*$\n?/m, '');
  s = s.replace(/(!?)\[([^\]]*)\]\(([^)\s]*)\)/g, (all, bang, label, href) => (/^https:\/\/[^\s<>"']+$/.test(href) && !bang ? all : label));
  // Every heading small, so none can take the page's own place; lines inside code blocks stay as they are.
  let fence = false;
  s = s.split('\n').map((l) => { if (/^\s*```/.test(l)) fence = !fence; return fence ? l : l.replace(/^#{1,6}[ \t]+/, '#### '); }).join('\n');
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  if (s.length > max) {
    const cut = s.lastIndexOf('\n', max);
    s = s.slice(0, cut > 0 ? cut : max).trimEnd();
    if ((s.match(/^```/gm) || []).length % 2) s += '\n```'; // close a code block the cut left open
    s += '\n\nThe rest of these notes is on GitHub.';
  }
  return s;
}

/**
 * The app's releases, newest first, each with the commits it added since the release before it.
 * @param releases the list from GET /repos/{repo}/releases
 * @param commits  the list from GET /repos/{repo}/commits on main, newest first, or null
 * @returns {{tag,name,publishedAt,htmlUrl,commit,duration,codeName,photo,notes,changes:{sha,subject,date}[]|null}[]}
 */
export function changelog(releases, commits, limit = 30) {
  const list = [...(Array.isArray(releases) ? releases : [])]
    .filter((r) => r && !r.draft && r.published_at && APP_TAG.test(String(r.tag_name || '')))
    .sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)))
    .slice(0, limit);
  const order = Array.isArray(commits) ? commits.map((c) => c && c.sha).filter(Boolean) : [];
  const at = new Map(order.map((s, i) => [s, i]));
  return list.map((r, i) => {
    const commit = (SHA.exec(String(r.body || '')) || [])[1] || null;
    const older = list[i + 1] && (SHA.exec(String(list[i + 1].body || '')) || [])[1];
    let changes = null;
    // Only list changes when both ends are in the commit list, so a list is never cut short silently.
    if (commit && older && at.has(commit) && at.has(older) && at.get(older) >= at.get(commit)) {
      changes = commits.slice(at.get(commit), at.get(older)).map((c) => ({
        sha: c.sha,
        subject: String(c.commit?.message || '').split('\n')[0].slice(0, 200),
        date: c.commit?.committer?.date || c.commit?.author?.date || null,
      }));
    }
    return {
      tag: r.tag_name,
      name: r.name || r.tag_name,
      publishedAt: r.published_at,
      htmlUrl: r.html_url,
      commit,
      duration: LINE(r.body, 'Workflow duration'),
      codeName: (LINE(r.body, 'Code name') || '').replace(/\s*\(\[photo\].*$/, '') || null,
      photo: (PHOTO.exec(LINE(r.body, 'Code name') || '') || [])[1] || null,
      notes: releaseNotes(r.body),
      changes,
    };
  });
}

// Steps GitHub adds around every job; they are listed, but drawn quieter than the build's own parts.
const RUNNER_STEP = /^(?:Set up job|Complete job|Post .+|Run actions\/(?:checkout|upload-artifact|download-artifact|setup-node|cache)@.+)$/;
const RUN_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d{1,20}$/;

/**
 * How long each part of a release's build took, from the run that built it and that run's jobs.
 * Steps without both a start and an end time (not run yet, or skipped before starting) are left
 * out and counted, so a list is never silently short.
 * @param run  one item of GET /repos/{repo}/actions/runs
 * @param jobs the jobs list of GET /repos/{repo}/actions/runs/{id}/jobs
 * @returns {{total:number|null,url:string|null,left:number,parts:{job,name,seconds,state,runner}[]}|null}
 */
export function buildTiming(run, jobs) {
  if (!run || typeof run !== 'object' || !Array.isArray(jobs)) return null;
  const secs = (a, b) => {
    const s = (Date.parse(b) - Date.parse(a)) / 1000;
    return Number.isFinite(s) && s >= 0 && s < 7 * 86400 ? Math.round(s) : null;
  };
  const text = (v) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 120);
  const parts = [];
  let left = 0;
  for (const j of jobs) {
    for (const s of Array.isArray(j?.steps) ? j.steps : []) {
      const seconds = secs(s?.started_at, s?.completed_at);
      if (seconds === null) { left++; continue; }
      const name = text(s.name);
      parts.push({ job: text(j.name), name, seconds, state: ['success', 'failure', 'skipped', 'cancelled'].includes(s.conclusion) ? s.conclusion : 'other', runner: RUNNER_STEP.test(name) });
    }
  }
  if (!parts.length) return null;
  return { total: secs(run.run_started_at, run.updated_at), url: RUN_URL.test(String(run.html_url || '')) ? run.html_url : null, left, parts };
}

/**
 * A newer build of the app that is being made right now: the Release run on main that is not
 * finished and was started from a newer commit than the newest release. Each of the build's own
 * steps is done, running, waiting, failed or skipped; the times left are estimates from the newest
 * release's build, said as estimates.
 * @param run  the newest item of GET /repos/{repo}/actions/workflows/release.yml/runs?branch=main
 * @param jobs the jobs list of that run
 * @param o    { newest: {commit, timing}|null, commits: GitHub commits on main, newest first, now: ISO time }
 */
export function buildingNow(run, jobs, o = {}) {
  if (!run || typeof run !== 'object' || !Array.isArray(jobs)) return null;
  if (run.path !== '.github/workflows/release.yml' || run.head_branch !== 'main') return null;
  if (!['queued', 'in_progress', 'waiting', 'pending', 'requested'].includes(run.status)) return null;
  const sha = String(run.head_sha || '');
  if (!/^[0-9a-f]{40}$/.test(sha) || (o.newest && o.newest.commit === sha)) return null;
  const now = Date.parse(o.now || new Date().toISOString());
  const at = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
  const text = (v) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 120);
  const usual = new Map(((o.newest && o.newest.timing && o.newest.timing.parts) || []).map((p) => [p.name, p.seconds]));
  const steps = [];
  for (const j of jobs) {
    for (const s of Array.isArray(j?.steps) ? j.steps : []) {
      const name = text(s.name);
      if (RUNNER_STEP.test(name)) continue;
      const a = at(s.started_at); const b = at(s.completed_at);
      const state = s.status === 'completed'
        ? (s.conclusion === 'success' ? 'done' : s.conclusion === 'skipped' ? 'skipped' : 'failed')
        : s.status === 'in_progress' ? 'running' : 'waiting';
      const seconds = state === 'running' ? (a !== null && now >= a ? Math.round((now - a) / 1000) : null) : (a !== null && b !== null && b >= a ? Math.round((b - a) / 1000) : null);
      const step = { name, state, seconds, usual: usual.has(name) ? usual.get(name) : null };
      if (state === 'running' && step.usual) step.percent = Math.max(1, Math.min(95, Math.round(((seconds || 0) / step.usual) * 100)));
      steps.push(step);
    }
  }
  const started = at(run.run_started_at) ?? at(run.created_at);
  const known = steps.every((s) => s.state === 'done' || s.state === 'skipped' || s.usual !== null);
  const left = known ? steps.reduce((sum, s) => sum + (s.state === 'waiting' ? s.usual : s.state === 'running' ? Math.max(0, s.usual - (s.seconds || 0)) : 0), 0) : null;
  // What the build brings: the commits on main after the newest release, up to the commit being built.
  let brings = null;
  const list = Array.isArray(o.commits) ? o.commits : null;
  if (list) {
    const from = list.findIndex((c) => c && c.sha === sha);
    const to = o.newest && o.newest.commit ? list.findIndex((c) => c && c.sha === o.newest.commit) : -1;
    if (from >= 0 && to > from) brings = list.slice(from, Math.min(to, from + 30)).map((c) => ({ sha: c.sha, subject: text(String(c.commit?.message || '').split('\n')[0]).slice(0, 200) }));
  }
  return {
    commit: sha,
    read: Number.isFinite(now) ? new Date(now).toISOString() : null,
    url: RUN_URL.test(String(run.html_url || '')) ? run.html_url : null,
    started: started !== null ? new Date(started).toISOString() : null,
    soFar: started !== null && now >= started ? Math.round((now - started) / 1000) : null,
    left,
    queued: run.status !== 'in_progress',
    steps,
    brings,
    more: brings && list ? Math.max(0, list.findIndex((c) => c && c.sha === o.newest.commit) - list.findIndex((c) => c && c.sha === sha) - brings.length) : 0,
  };
}

/** Seconds as 4 s, 2 min 5 s or 1 h 3 min. */
export function spell(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
  return `${Math.floor(s / 3600)} h${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)} min` : ''}`;
}

/**
 * Reads what GitHub answered for the repository's Actions runs and says whether the build
 * service is on. Only an answer that says Actions is disabled counts as off; any other
 * failure is "unknown", never a guess.
 * @returns {{state:'on'|'off'|'unknown', account:string, message?:string}}
 */
export function actionsState(status, body, repo = REPO) {
  const clean = (a) => (/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(a || '') ? a : '');
  const owner = clean(String(repo).split('/')[0]) || 'this account';
  const msg = body && typeof body === 'object' && typeof body.message === 'string' ? body.message.replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) : '';
  if (status >= 200 && status < 300) return { state: 'on', account: owner };
  if (/\bactions\b[^.]{0,60}\b(?:disabled|turned off|not enabled)\b/i.test(msg)) {
    const named = clean((msg.match(/\bfor (?:the )?(?:user|organization|organisation|account|org|owner) @?([A-Za-z0-9-]{1,39})/i) || [])[1]);
    return { state: 'off', account: named || owner, message: msg };
  }
  return { state: 'unknown', account: owner, message: msg || `GitHub answered ${Number(status) || 'nothing'}.` };
}

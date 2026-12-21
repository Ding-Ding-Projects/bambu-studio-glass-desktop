// SPDX-License-Identifier: AGPL-3.0-only
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const repository = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
const project = 'bambu-studio-glass-desktop';
const revision = /^[a-f0-9]{40}$/;
const digest = data => createHash('sha256').update(data).digest('hex');

export function verifyTree(directory, commit) {
  const root = realpathSync(directory);
  const files = readdirSync(root, { recursive: true });
  for (const name of files) {
    const stat = lstatSync(resolve(root, name));
    if (!(stat.isDirectory() || stat.isFile()) || stat.size > 25 * 1024 * 1024 ||
        /(^|[\\/])(?:\.git|\.agent|\.env(?:\.|$)|_worker\.js|functions|_redirects|_headers)(?:[\\/]|$)/i.test(name)) {
      throw Error('Unexpected source, link, function, rule or oversized file in the static output.');
    }
  }
  const read = path => readFileSync(resolve(root, path));
  const meta = JSON.parse(read('build.json'));
  if (!revision.test(commit) || meta.commit !== commit) throw Error('The guide does not match the built revision.');
  const checks = ['index.html', 'build.json', 'docs.html', 'docs/hosted-glass.html',
    'features.html', 'screens.html', 'img/prepare-h2c-overview.png', 'bambu-studio-glass-docs-mobile.pdf'];
  return { root, checks: checks.map(name => [name, digest(read(name))]) };
}

export function publicUrl(domain) {
  if (typeof domain !== 'string' || !/^bambu-studio-glass-desktop(?:-[a-z0-9]+)?\.pages\.dev$/.test(domain)) {
    throw Error('Unexpected Pages project address.');
  }
  return 'https://' + domain + '/';
}

// A fixed name for the step in progress, reported when an unexpected exception stops the
// deployment. Only these words are printed, never the exception or anything it carries.
let step = 'starting';

async function deploy() {
  const credentials = process.env.CLOUDFLARE_API_TOKEN;
  if (!credentials) throw Error('Organization secret HUIFLARE_DAY_TEET_HUI is unavailable to this deployment.');
  if (process.env.GITHUB_REPOSITORY !== repository || process.env.GITHUB_REF !== 'refs/heads/main' ||
      process.env.GITHUB_ACTIONS !== 'true') throw Error('This publisher runs only on the main repository workflow.');
  const commit = process.env.BUILT_COMMIT;
  step = 'checking the static output';
  const { root, checks } = verifyTree(process.argv[2], commit);
  async function api(path, body, allowMissing = false) {
    const response = await fetch('https://api.cloudflare.com/client/v4/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { authorization: 'Bearer ' + credentials, 'content-type': 'application/json' },
      body: body && JSON.stringify(body)
    });
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw Error('Cloudflare Pages API did not authorize or complete the operation (HTTP ' + response.status + ').');
    const data = await response.json();
    if (!data.success) throw Error('Cloudflare Pages did not confirm the operation.');
    return data.result;
  }
  step = 'reading the account';
  const accounts = await api('accounts?per_page=2');
  if (accounts.length !== 1 || !/^[a-f0-9]{32}$/i.test(accounts[0].id)) {
    throw Error('The organization setup must select exactly one Cloudflare account.');
  }
  const account = accounts[0].id;
  const endpoint = 'accounts/' + account + '/pages/projects';
  step = 'reading the project';
  let existing = await api(endpoint + '/' + project, undefined, true);
  if (existing) {
    if (existing.name !== project || existing.production_branch !== 'main' || existing.source?.type) {
      throw Error('Existing project has an incompatible source or branch.');
    }
    if (existing.canonical_deployment) {
      step = 'confirming the existing site';
      const address = publicUrl(existing.subdomain);
      const response = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(18000) });
      if (!response.ok || !(await response.text()).includes('github.com/' + repository + '/')) {
        throw Error('Could not confirm the existing project belongs to this repository.');
      }
    }
  } else {
    existing = await api(endpoint, { name: project, production_branch: 'main' });
  }
  step = 'uploading';
  const base = publicUrl(existing.subdomain);
  const wrangler = fileURLToPath(new URL('./node_modules/wrangler/bin/wrangler.js', import.meta.url));
  // Run only the pinned tool in a separate directory. Keep its authentication
  // and diagnostics out of the build, job outputs and uploaded files.
  const uploaded = spawnSync(process.execPath, [wrangler, 'pages', 'deploy', root, '--project-name', project,
    '--branch', 'main', '--commit-hash', commit, '--commit-dirty=false'], {
    cwd: process.env.RUNNER_TEMP, timeout: 480000, stdio: 'ignore',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, CI: 'true', WRANGLER_SEND_METRICS: 'false',
      CLOUDFLARE_API_TOKEN: credentials, CLOUDFLARE_ACCOUNT_ID: account }
  });
  if (uploaded.status !== 0) throw Error('Cloudflare Pages upload did not finish successfully.');
  step = 'waiting for the new deployment';
  for (let i = 0; i < 10; i++) {
    const result = await api(endpoint + '/' + project);
    const latest = result.canonical_deployment;
    if (latest?.latest_stage?.status === 'success' && latest.deployment_trigger?.metadata?.commit_hash === commit) {
      let verified = true;
      for (const [file, sha] of checks) {
        const url = new URL(file === 'index.html' ? './' : file.replace(/\.html$/, ''), base);
        url.searchParams.set('v', commit);
        try {
          const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
          if (!response.ok || digest(Buffer.from(await response.arrayBuffer())) !== sha) { verified = false; break; }
        } catch { verified = false; break; }
      }
      if (verified) {
        console.log('Verified ' + base + ' at ' + commit);
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, '[Cloudflare Pages](' + base + ') verified at ' + commit + '\n');
        return;
      }
    }
    await wait(5000);
  }
  throw Error('The production guide does not yet match the uploaded static output.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  deploy().catch(error => {
    // Never relay a transport exception containing provider or request details.
    const allowed = /^(Organization secret HUIFLARE_DAY_TEET_HUI is unavailable to this deployment\.|Cloudflare Pages API did not authorize or complete the operation \(HTTP \d+\)\.|The organization setup must select exactly one Cloudflare account\.|Existing project has an incompatible source or branch\.|Could not confirm the existing project belongs to this repository\.|Cloudflare Pages upload did not finish successfully\.|The production guide does not yet match the uploaded static output\.)$/;
    console.error(allowed.test(error.message) ? error.message : 'Cloudflare deployment stopped before verification, while ' + step + '.');
    process.exitCode = 1;
  });
}

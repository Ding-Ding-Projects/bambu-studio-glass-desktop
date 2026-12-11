'use strict';
// Logic for the build assistant that does not need Electron, so it can be tested.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const JOBS = {
  build: { label: 'Build', bat: 'build.bat', args: ['/s'], output: ['app', 'dist'] },
  run: { label: 'Build and run', bat: 'build.bat', args: ['/s', '/run'], output: ['app', 'dist'] },
  installer: { label: 'Build installer', bat: 'build-installer.bat', args: ['/s'], output: ['app', 'dist', 'squirrel-windows'] },
};

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// A folder is a source folder when it has the root build scripts and the manifest.
function isSourceFolder(dir) {
  if (!dir) return false;
  return ['build.bat', 'build-installer.bat', 'build.manifest.json'].every((f) => fs.existsSync(path.join(dir, f)));
}

// Looks next to the exe and a few folders up for a checkout.
function findCheckout(starts) {
  for (const start of starts.filter(Boolean)) {
    let dir = path.resolve(start);
    for (let i = 0; i < 4; i += 1) {
      if (isSourceFolder(dir)) return dir;
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  return null;
}

// cmd.exe treats these specially even inside quotes, so such folders are refused.
const UNSAFE_PATH = /["%^&|<>!\r\n]/;

// The exact command for a job. Only fixed flags are ever passed to the scripts.
function jobCommand(job, folder, { publish = true, platform = process.platform } = {}) {
  const spec = JOBS[job];
  if (!spec) throw new Error(`Unknown job: ${job}`);
  if (platform !== 'win32') throw new Error('Building needs Windows. These scripts install the Windows toolchain.');
  if (UNSAFE_PATH.test(folder)) throw new Error('The folder path has a character that cmd.exe cannot run safely (" % ^ & | < > !). Move the source to a plain path.');
  const args = [...spec.args];
  if (job === 'installer' && !publish) args.push('--no-publish');
  const bat = path.win32.join(folder, spec.bat);
  return {
    file: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `""${bat}" ${args.join(' ')}"`],
    display: `> ${spec.bat} ${args.join(' ')}`,
    cwd: folder,
    windowsVerbatimArguments: true,
  };
}

function outputFolder(job, folder) {
  return path.join(folder, ...JOBS[job].output);
}

// Checks a bundled source copy against its per-file SHA-256 manifest.
function readBundle(bundleDir) {
  const manifestPath = path.join(bundleDir, 'source-manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (m.schema !== 1 || !/^[0-9a-f]{40}$/.test(m.commit) || !Array.isArray(m.files)) throw new Error('The bundled source manifest is not valid.');
  return m;
}

function safeRelative(rel) {
  if (typeof rel !== 'string' || !rel || path.isAbsolute(rel) || rel.includes('\\')) return false;
  return !rel.split('/').some((p) => p === '..' || p === '' || p === '.');
}

function verifyTree(root, manifest) {
  const bad = [];
  for (const f of manifest.files) {
    const p = path.join(root, ...f.path.split('/'));
    if (!fs.existsSync(p) || sha256(p) !== f.sha256) bad.push(f.path);
  }
  return bad;
}

// Copies the bundled source to dest, checking every file, and writes SOURCE_COMMIT.
// An existing copy that still matches is reused.
function unpackBundle(bundleDir, destRoot) {
  const m = readBundle(bundleDir);
  if (!m) throw new Error('This build of the assistant has no bundled source.');
  for (const f of m.files) if (!safeRelative(f.path) || !/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error(`Bad entry in the source manifest: ${f.path}`);
  const dest = path.join(destRoot, m.commit);
  if (fs.existsSync(dest) && verifyTree(dest, m).length === 0 && fs.existsSync(path.join(dest, 'SOURCE_COMMIT'))) return { dir: dest, commit: m.commit, reused: true };
  const stage = `${dest}.stage-${crypto.randomUUID()}`;
  try {
    for (const f of m.files) {
      const from = path.join(bundleDir, 'files', ...f.path.split('/'));
      const to = path.join(stage, ...f.path.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
      if (sha256(to) !== f.sha256) throw new Error(`Bundled file does not match its SHA-256: ${f.path}`);
    }
    fs.writeFileSync(path.join(stage, 'SOURCE_COMMIT'), `${m.commit}\n`);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(stage, dest);
  } catch (err) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw err;
  }
  return { dir: dest, commit: m.commit, reused: false };
}

// What the tools card shows. Reads the fetcher's receipts; the build itself re-checks every hash.
function toolStates(folder, { platform = process.platform, env = process.env, vswhere } = {}) {
  if (platform !== 'win32') return [{ name: 'Windows toolchain', state: 'Windows only', ok: false }];
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(folder, 'build.manifest.json'), 'utf8')); } catch { /* no folder yet */ }
  if (!manifest) return [{ name: 'Tools', state: 'Choose a source folder', ok: false }];
  const root = manifest.toolchainRoot.replace(/%([^%]+)%/g, (_m, k) => env[k] ?? '');
  const names = { node: 'Node.js', cmake: 'CMake', gh: 'GitHub CLI' };
  const out = [];
  for (const [key, tool] of Object.entries(manifest.tools)) {
    let ok = false;
    try {
      const r = JSON.parse(fs.readFileSync(path.join(root, `${key}-${tool.version}`, '.receipt.json'), 'utf8').replace(/^﻿/, ''));
      ok = r.archiveSha256 === tool.sha256;
    } catch { ok = false; }
    out.push({ name: names[key] ?? key, state: ok ? tool.version : (tool.installerOnly ? 'Downloaded for installers' : 'Downloaded on first build'), ok });
  }
  const vs = vswhere ? vswhere() : null;
  out.splice(1, 0, { name: 'Visual Studio Build Tools', state: vs || 'Installed on first build', ok: Boolean(vs) });
  return out;
}

module.exports = { JOBS, isSourceFolder, findCheckout, jobCommand, outputFolder, readBundle, unpackBundle, verifyTree, toolStates, sha256, safeRelative };

#!/usr/bin/env node
// Makes sure every package a folder's lock file lists is installed in full,
// and that the desktop runtime binary is downloaded, before anything runs.
// Usage: node scripts/ensure-deps.cjs [folder] [--runtime-only] [--check]
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const INSTALL_ARGS = ['ci', '--no-audit', '--no-fund'];

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

// Compares the lock file with the record npm leaves in node_modules.
// Returns the packages that are missing or at another version.
function missingPackages(lock, installed) {
  if (!lock || !lock.packages) return [{ name: '(lock file)', want: 'readable', have: 'missing' }];
  const have = (installed && installed.packages) || {};
  const out = [];
  for (const [key, want] of Object.entries(lock.packages)) {
    if (!key) continue;            // the project itself
    if (want.link) continue;
    const got = have[key];
    if (!got) {
      // Packages for another system are left out by npm on purpose.
      if (want.optional && (want.os || want.cpu)) continue;
      out.push({ name: key.replace(/^.*node_modules\//, ''), want: want.version, have: 'missing' });
    } else if (got.version !== want.version) {
      out.push({ name: key.replace(/^.*node_modules\//, ''), want: want.version, have: got.version });
    }
  }
  return out;
}

// The names the project asks for directly, each of which must have its folder.
function missingFolders(dir, pkg) {
  const names = Object.keys({ ...(pkg && pkg.dependencies), ...(pkg && pkg.devDependencies) });
  return names.filter((n) => !fs.existsSync(path.join(dir, 'node_modules', ...n.split('/'), 'package.json')));
}

function runtimeBinaryName(platform) {
  if (platform === 'win32') return 'electron.exe';
  if (platform === 'darwin' || platform === 'mas') return 'Electron.app/Contents/MacOS/Electron';
  return 'electron';
}

// True when the runtime package is present and its binary is the right version.
function runtimeReady(dir, platform = process.platform) {
  const root = path.join(dir, 'node_modules', 'electron');
  const pkg = readJson(path.join(root, 'package.json'));
  if (!pkg) return false;
  let version = '';
  try { version = fs.readFileSync(path.join(root, 'dist', 'version'), 'utf8').trim().replace(/^v/, ''); } catch { return false; }
  if (version !== pkg.version) return false;
  return fs.existsSync(path.join(root, 'dist', runtimeBinaryName(platform)));
}

function wantsRuntime(pkg) {
  return Boolean(pkg && ({ ...pkg.dependencies, ...pkg.devDependencies }).electron);
}

function plan(dir) {
  const pkg = readJson(path.join(dir, 'package.json'));
  const lock = readJson(path.join(dir, 'package-lock.json'));
  const installed = readJson(path.join(dir, 'node_modules', '.package-lock.json'));
  const packages = missingPackages(lock, installed);
  const folders = missingFolders(dir, pkg);
  const needInstall = packages.length > 0 || folders.length > 0;
  const needRuntime = wantsRuntime(pkg) && (needInstall || !runtimeReady(dir));
  return { pkg, packages, folders, needInstall, needRuntime };
}

function run(file, args, cwd) {
  const r = spawnSync(file, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' && /\.cmd$/.test(file) });
  if (r.error) throw r.error;
  return r.status;
}

function ensure(dir, { runtimeOnly = false, checkOnly = false, log = console.log } = {}) {
  let p = plan(dir);
  if (checkOnly) return { ok: !p.needInstall && !p.needRuntime, ...p };
  if (p.needInstall && !runtimeOnly) {
    const first = p.packages[0] || { name: p.folders[0], want: 'present', have: 'missing' };
    log(`Packages are not fully installed (${p.packages.length + p.folders.length} to fix, first: ${first.name} wants ${first.want}, has ${first.have}). Installing them now.`);
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const code = run(npm, INSTALL_ARGS, dir);
    if (code !== 0) throw new Error(`npm ${INSTALL_ARGS.join(' ')} failed with code ${code} in ${dir}`);
    p = plan(dir);
    if (p.needInstall) throw new Error(`Packages are still not fully installed in ${dir} after npm ci`);
  }
  if (wantsRuntime(p.pkg) && !runtimeReady(dir)) {
    const installer = path.join(dir, 'node_modules', 'electron', 'install.js');
    if (!fs.existsSync(installer)) throw new Error(`The desktop runtime package is missing from ${dir}. Run npm ci there.`);
    log('The desktop runtime binary is not downloaded yet. Downloading it now.');
    const code = run(process.execPath, [installer], dir);
    if (code !== 0 || !runtimeReady(dir)) throw new Error(`The desktop runtime binary could not be downloaded in ${dir}`);
  }
  return { ok: true, ...plan(dir) };
}

module.exports = { missingPackages, missingFolders, runtimeReady, runtimeBinaryName, wantsRuntime, plan, ensure, INSTALL_ARGS };

if (require.main === module) {
  const args = process.argv.slice(2);
  const dir = path.resolve(args.find((a) => !a.startsWith('--')) || process.cwd());
  try {
    const r = ensure(dir, { runtimeOnly: args.includes('--runtime-only'), checkOnly: args.includes('--check') });
    if (!r.ok) {
      console.error(`Not fully installed in ${dir}: ${r.packages.length} package(s), ${r.folders.length} folder(s)${r.needRuntime ? ', runtime binary' : ''}.`);
      process.exit(1);
    }
    console.log(`Every package is fully installed in ${dir}.`);
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}

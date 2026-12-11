'use strict';
// Downloads Bambu Lab's network plugin from Bambu's own servers, the same way Bambu Studio
// does, and installs it into this app's data folder. The plugin is closed source and is
// never shipped with this app.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { extractZip } = require('./unzip.cjs');

// The plugin interface this app mirrors (BambuStudio version.inc 02.09.02.x).
const PLUGIN_SERIES = '02.09.02.00';
const API = { US: 'https://api.bambulab.com/', CN: 'https://api.bambulab.cn/' };
const TRUSTED_HOSTS = ['bambulab.com', 'bambulab.cn', 'bblmw.com'];

function resourceUrl(country) {
  const base = API[country] || API.US;
  return `${base}v1/iot-service/api/slicer/resource?slicer/plugins/cloud=${PLUGIN_SERIES}`;
}

function isTrustedUrl(u) {
  let url; try { url = new URL(u); } catch { return false; }
  if (url.protocol !== 'https:') return false;
  return TRUSTED_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));
}

// Picks the plugin entry from Bambu's resource listing.
function pickResource(body) {
  const j = typeof body === 'string' ? JSON.parse(body) : body;
  const list = Array.isArray(j && j.resources) ? j.resources : [];
  const r = list.find((x) => x && String(x.type || '').toLowerCase() === 'slicer/plugins/cloud' && x.url);
  if (!r) throw new Error('Bambu did not list a network plugin for this version');
  if (!isTrustedUrl(r.url)) throw new Error('The plugin address is not on a Bambu Lab server');
  return { version: String(r.version || ''), url: r.url, description: String(r.description || '') };
}

function get(url, { maxBytes = 300 * 1024 * 1024, redirects = 3 } = {}) {
  return new Promise((resolve, reject) => {
    if (!isTrustedUrl(url) && !url.startsWith(API.US) && !url.startsWith(API.CN)) return reject(new Error('Refusing a non-Bambu address'));
    const req = https.get(url, { timeout: 30000, headers: { 'User-Agent': 'BambuStudioGlass' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        if (!isTrustedUrl(next)) return reject(new Error('The plugin download moved to a non-Bambu address'));
        return resolve(get(next, { maxBytes, redirects: redirects - 1 }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Bambu's server answered ${res.statusCode}`)); }
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > maxBytes) { req.destroy(new Error('Download is larger than expected')); } else chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Bambu\'s server did not answer in time')));
    req.on('error', reject);
  });
}

// Windows: every library in the plugin must carry a valid Authenticode signature from Bambu Lab.
function verifySignatures(dir) {
  if (process.platform !== 'win32') return { checked: false, reason: 'Code signatures are only checked on Windows. On this system the plugin is trusted because it came over HTTPS from a Bambu Lab server.' };
  const ps = String.raw`$ErrorActionPreference='Stop'; Get-ChildItem -LiteralPath $env:BSG_DIR -Recurse -Include *.dll,*.exe | ForEach-Object { $s = Get-AuthenticodeSignature -LiteralPath $_.FullName; $subj = if ($s.SignerCertificate) { $s.SignerCertificate.Subject } else { '' }; "$($s.Status)|$subj|$($_.Name)" }`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { env: { ...process.env, BSG_DIR: dir }, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('Could not check the plugin signatures');
  const lines = r.stdout.split(/\r?\n/).filter(Boolean);
  if (!lines.some((l) => /\|bambu_networking\.dll$/i.test(l))) throw new Error('The download has no bambu_networking.dll');
  for (const l of lines) {
    const [status, subject, name] = l.split('|');
    if (status !== 'Valid' || !/Bambu/i.test(subject)) throw new Error(`${name} is not signed by Bambu Lab (${status})`);
  }
  return { checked: true, files: lines.length };
}

function pluginDir(userData) { return path.join(userData, 'plugins'); }
function libraryName() { return process.platform === 'win32' ? 'bambu_networking.dll' : process.platform === 'darwin' ? 'libbambu_networking.dylib' : 'libbambu_networking.so'; }

function installedInfo(userData) {
  try { return JSON.parse(fs.readFileSync(path.join(pluginDir(userData), 'plugin.json'), 'utf8')); } catch { return null; }
}

// Finds the folder in the extracted tree that holds the networking library.
function findLibraryRoot(dir) {
  const want = libraryName();
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isFile() && e.name.toLowerCase() === want.toLowerCase()) return d;
      if (e.isDirectory()) stack.push(path.join(d, e.name));
    }
  }
  return null;
}

async function ensurePlugin({ userData, country = 'US', fetchImpl = get, verify = verifySignatures, onState = () => {} }) {
  onState('checking');
  const listing = await fetchImpl(resourceUrl(country));
  const res = pickResource(listing.toString('utf8'));
  const have = installedInfo(userData);
  if (have && have.version === res.version && fs.existsSync(path.join(pluginDir(userData), libraryName()))) { onState('ready'); return { updated: false, version: have.version }; }
  onState('downloading');
  const zip = await fetchImpl(res.url);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-plugin-'));
  try {
    const zipPath = path.join(stage, 'plugin.zip');
    fs.writeFileSync(zipPath, zip);
    const tree = path.join(stage, 'tree');
    extractZip(zipPath, tree);
    const libRoot = findLibraryRoot(tree);
    if (!libRoot) throw new Error(`The download has no ${libraryName()} for this system`);
    onState('verifying');
    const sig = verify(libRoot);
    fs.writeFileSync(path.join(libRoot, 'plugin.json'), JSON.stringify({ version: res.version, url: res.url, sha256: crypto.createHash('sha256').update(zip).digest('hex'), signatures: sig, installedAt: new Date().toISOString() }, null, 2));
    const dest = pluginDir(userData);
    const old = dest + '.old-' + process.pid;
    if (fs.existsSync(dest)) fs.renameSync(dest, old);
    try { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.cpSync(libRoot, dest, { recursive: true }); }
    catch (e) { fs.rmSync(dest, { recursive: true, force: true }); if (fs.existsSync(old)) fs.renameSync(old, dest); throw e; }
    fs.rmSync(old, { recursive: true, force: true });
    onState('ready');
    return { updated: true, version: res.version, signatures: sig };
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

module.exports = { ensurePlugin, pickResource, isTrustedUrl, resourceUrl, pluginDir, libraryName, installedInfo, PLUGIN_SERIES };

'use strict';
// Downloads Bambu Lab's network plugin from Bambu's own servers, the same way Bambu Studio
// does, and installs it into this app's data folder. The plugin is closed source and is
// never shipped with this app.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const { verifySignatures } = require('./plugin-signatures.cjs');
const { CloudHostStopError } = require('./host.cjs');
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

// Reject alternate streams, Windows path aliases, and duplicate archive entries.
function pluginArchiveEntry() {
  const entries = new Set();
  return (name) => {
    const parts = name.replace(/\\/g, '/').replace(/\/$/, '').split('/');
    if (parts.some((part) => !/^[a-z0-9_-][a-z0-9_.-]*$/i.test(part) || part.endsWith('.') ||
      /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part))) {
      throw new Error('The network plugin archive contains an unsafe entry');
    }
    const key = parts.join('/').toLowerCase();
    if (entries.has(key)) throw new Error('The network plugin archive contains a duplicate entry');
    entries.add(key);
  };
}

function checkWrapperDirectories(tree, libRoot) {
  // Permit a single wrapper chain, with all files inside the verified library folder.
  for (let inner = libRoot; inner !== tree; inner = path.dirname(inner)) {
    const entries = fs.readdirSync(path.dirname(inner));
    if (entries.length !== 1 || entries[0] !== path.basename(inner)) {
      throw new Error('The network plugin archive contains entries outside the library folder');
    }
  }
}

async function ensurePlugin({ userData, country = 'US', fetchImpl = get, verify = verifySignatures, activate, canReplace = () => true, onState = () => {} }) {
  onState('checking');
  const listing = await fetchImpl(resourceUrl(country));
  const res = pickResource(listing.toString('utf8'));
  const dest = pluginDir(userData);
  const have = installedInfo(userData);
  if (have && have.version === res.version) {
    onState('verifying');
    let signatures;
    try {
      signatures = verify(dest, { installed: true });
    } catch {
      // Recheck a fresh download before replacing a cache that failed verification.
    }
    if (signatures) {
      if (activate) await activate();
      onState('ready');
      return { updated: false, version: have.version, signatures };
    }
  }

  if (!canReplace()) throw new Error('The network plugin is in use. Restart Bambu Studio Glass to retry the update.');
  onState('downloading');
  const zip = await fetchImpl(res.url);
  fs.mkdirSync(userData, { recursive: true });
  // Stage on the same volume so swapping the verified directory needs no copy.
  const stage = fs.mkdtempSync(path.join(userData, '.plugin-stage-'));
  let preserveStage = false;
  try {
    const zipPath = path.join(stage, 'plugin.zip');
    fs.writeFileSync(zipPath, zip);
    const tree = path.join(stage, 'tree');
    extractZip(zipPath, tree, { validateEntry: pluginArchiveEntry() });
    const libRoot = findLibraryRoot(tree);
    if (!libRoot) throw new Error(`The download has no ${libraryName()} for this system`);
    checkWrapperDirectories(tree, libRoot);
    onState('verifying');
    const sig = verify(libRoot);
    fs.writeFileSync(path.join(libRoot, 'plugin.json'), JSON.stringify({ version: res.version, url: res.url, sha256: crypto.createHash('sha256').update(zip).digest('hex'), signatures: sig, installedAt: new Date().toISOString() }, null, 2), { flag: 'wx' });

    const old = path.join(stage, 'previous');
    const hadPrevious = fs.existsSync(dest);
    if (hadPrevious) fs.renameSync(dest, old);
    let promoted = false;
    try {
      fs.renameSync(libRoot, dest);
      promoted = true;
      if (activate) await activate();
    } catch (error) {
      if (error instanceof CloudHostStopError) {
        preserveStage = true;
        const backup = hadPrevious ? ` The previous plugin remains in ${path.basename(stage)}/previous inside the app data folder.` : '';
        throw new Error(error.message + backup, { cause: error });
      }
      try {
        if (promoted) fs.renameSync(dest, libRoot);
        if (hadPrevious) fs.renameSync(old, dest);
      } catch {
        preserveStage = true;
        const detail = hadPrevious ? `The previous plugin remains in ${path.basename(stage)}/previous inside the app data folder.` : 'Retry after closing Bambu Studio Glass.';
        throw new Error(`The network plugin could not be restored automatically. ${detail}`, { cause: error });
      }
      throw error;
    }
    onState('ready');
    return { updated: true, version: res.version, signatures: sig };
  } finally {
    if (!preserveStage) fs.rmSync(stage, { recursive: true, force: true, maxRetries: 2 });
  }
}

module.exports = { ensurePlugin, verifySignatures, pickResource, isTrustedUrl, resourceUrl, pluginDir, libraryName, installedInfo, PLUGIN_SERIES };

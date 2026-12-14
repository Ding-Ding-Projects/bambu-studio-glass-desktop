// Signing only where it is required: the main-process side. It scans a folder the user picks for
// private key material with the same rules as the website, opens a CRX file for the page to check,
// and saves a public key. It never reads, writes or sends a private key.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');
const S = require('./ui/lib/selfsign-core.js');

const SKIP = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'out', '.cache']);
const MAX_FILES = 4000;
const MAX_BYTES = 1024 * 1024;
const MAX_CRX = 64 * 1024 * 1024;

/** Walks a folder and scans each small file for private key material. */
function scanFolder(dir) {
  const root = path.resolve(String(dir || ''));
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('That folder cannot be read.');
  const places = new Map();
  const findings = [];
  let files = 0; let skipped = 0; let capped = false;
  const walk = (d, depth) => {
    if (capped || depth > 12) return;
    let names;
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    names.sort((a, b) => a.name.localeCompare(b.name));
    for (const n of names) {
      if (capped) return;
      const full = path.join(d, n.name);
      if (n.isSymbolicLink()) continue;
      if (n.isDirectory()) { if (!SKIP.has(n.name)) walk(full, depth + 1); continue; }
      if (!n.isFile()) continue;
      if (files >= MAX_FILES) { capped = true; return; }
      const rel = path.relative(root, full).split(path.sep).join('/');
      const place = rel.includes('/') ? rel.split('/')[0] : '(top folder)';
      if (!places.has(place)) places.set(place, { place, files: 0, found: 0 });
      const p = places.get(place);
      files += 1; p.files += 1;
      let text = '';
      try {
        const size = fs.statSync(full).size;
        if (size <= MAX_BYTES) text = fs.readFileSync(full, 'utf8'); else skipped += 1;
      } catch { skipped += 1; }
      const r = S.scanText(rel, text);
      for (const f of r.found) { findings.push({ name: rel, line: f.line, what: f.what }); p.found += 1; }
    }
  };
  walk(root, 0);
  return { dir: root, files, skipped, capped, places: [...places.values()], findings: findings.slice(0, 200) };
}

/** A CRX file's bytes, for the page to check; nothing else is read. */
function readCrx(file) {
  const st = fs.statSync(file);
  if (!st.isFile() || st.size > MAX_CRX) throw new Error('That is not a CRX file of at most 64 MiB.');
  return { name: path.basename(file), bytes: new Uint8Array(fs.readFileSync(file)) };
}

/** Only a public key in PEM form can be saved. */
function isPublicPem(text) {
  const s = String(text || '');
  return /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+-----END PUBLIC KEY-----\n?$/.test(s) && S.scanText('key.pem', s).found.length === 0;
}

function registerSigningIpc({ ipcMain, dialog, getWin, env = process.env }) {
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  h('sign:scan', async (pick) => {
    let dir = env.BSG_SIGN_DIR || null;
    if (pick || !dir) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Scan a folder for private keys', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      dir = r.filePaths[0];
    }
    return scanFolder(dir);
  });
  h('sign:openCrx', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Check a CRX package', properties: ['openFile'], filters: [{ name: 'Browser extension package', extensions: ['crx'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return readCrx(r.filePaths[0]);
  });
  h('sign:savePublicKey', async (pem) => {
    if (!isPublicPem(pem)) throw new Error('Only a public key can be saved.');
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save the project public key', defaultPath: 'project-public.pem', filters: [{ name: 'Public key', extensions: ['pem'] }] });
    if (r.canceled || !r.filePath) return { saved: false };
    fs.writeFileSync(r.filePath, String(pem));
    return { saved: true, name: path.basename(r.filePath) };
  });
}

module.exports = { scanFolder, readCrx, isPublicPem, registerSigningIpc };

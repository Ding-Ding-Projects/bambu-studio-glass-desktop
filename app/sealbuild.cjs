// Sealed builds on a public builder: the main-process side. It reads a file the owner picks to seal,
// saves a sealed payload, and writes the builder's public files into a folder the owner picks. It
// checks that every payload it writes is sealed, and it never sends anything anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');

const MAGIC = Buffer.from('BSGE1\0', 'latin1');
const MAX = 64 * 1024 * 1024;
const NAMES = /^(README\.md|SECURITY\.md|LICENSE|\.github\/workflows\/build\.yml|\.github\/scripts\/payload\.mjs|payloads\/[0-9a-f]{6,32}\.enc)$/;

const sealed = (bytes) => { const b = Buffer.from(bytes || []); return b.length >= 34 && b.subarray(0, 6).equals(MAGIC); };

function readPayload(file) {
  const st = fs.statSync(file);
  if (!st.isFile() || st.size > MAX) throw new Error('Pick a file of at most 64 MiB, such as a zip of the source.');
  return { name: path.basename(file), bytes: new Uint8Array(fs.readFileSync(file)) };
}

/** Writes the builder's public files under dir/<builder>, refusing any unknown name or unsealed payload. */
function writeBuilder(dir, builder, files) {
  if (!/^[a-z0-9-]{3,40}$/.test(String(builder || ''))) throw new Error('That is not a builder name.');
  const list = Array.isArray(files) ? files : [];
  for (const f of list) {
    if (!NAMES.test(String(f && f.name))) throw new Error(`${f && f.name} is not one of the builder's files.`);
    if (f.name.startsWith('payloads/') && Buffer.from(f.bytes || []).length && !sealed(f.bytes)) throw new Error(`${f.name} is not sealed, so it was not written.`);
  }
  const root = path.join(dir, builder);
  let n = 0;
  for (const f of list) {
    if (f.name.startsWith('payloads/') && !Buffer.from(f.bytes || []).length) continue;
    const out = path.join(root, ...f.name.split('/'));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, f.bytes ? Buffer.from(f.bytes) : String(f.text || ''));
    n += 1;
  }
  return { folder: root, files: n };
}

function registerSealBuildIpc({ ipcMain, dialog, getWin }) {
  const h = (name, fn) => ipcMain.handle(name, async (_e, ...a) => { try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });
  h('seal:pick', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Pick what to seal', properties: ['openFile'], filters: [{ name: 'Source archive', extensions: ['zip'] }, { name: 'Any file', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return readPayload(r.filePaths[0]);
  });
  h('seal:save', async (bytes, id) => {
    if (!sealed(bytes)) throw new Error('Only a sealed payload can be saved.');
    if (!/^[0-9a-f]{6,32}$/.test(String(id || ''))) throw new Error('That is not an opaque id.');
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save the sealed payload', defaultPath: `${id}.enc`, filters: [{ name: 'Sealed payload', extensions: ['enc'] }] });
    if (r.canceled || !r.filePath) return { saved: false };
    fs.writeFileSync(r.filePath, Buffer.from(bytes));
    return { saved: true, name: path.basename(r.filePath) };
  });
  h('seal:builder', async (builder, files) => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Where to write the builder files', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return writeBuilder(r.filePaths[0], builder, files);
  });
}

module.exports = { readPayload, writeBuilder, sealed, registerSealBuildIpc };

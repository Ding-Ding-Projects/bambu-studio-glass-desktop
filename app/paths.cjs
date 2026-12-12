'use strict';
// Path boxes: a path typed, browsed or dropped into a setting is checked here before it is kept.
// A folder must exist and be writable; a file must exist and have one of the named extensions.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');

const MAX = 1000;
const absolute = (p) => /^(\/|[A-Za-z]:[\\/]|\\\\[^\\])/.test(p);
const cleanExt = (ext) => (Array.isArray(ext) ? ext : []).map((e) => String(e).toLowerCase().replace(/^\./, '')).filter((e) => /^[a-z0-9]{1,8}$/.test(e)).slice(0, 8);

// { ok, path, kind: 'folder'|'file', error, note } for a path and what the box wants.
function checkPath(raw, { kind = 'folder', ext = [] } = {}) {
  const p = typeof raw === 'string' ? raw.trim() : '';
  if (!p) return { ok: true, path: '', empty: true };
  if (p.length > MAX) return { ok: false, error: `A path can be at most ${MAX} characters.` };
  if (/[\u0000-\u001f\u007f]/.test(p)) return { ok: false, error: 'A path cannot hold a line break or other control characters.' };
  if (!absolute(p)) return { ok: false, error: 'Use a full path, starting at a drive or at /.' };
  const full = path.resolve(p);
  let st;
  try { st = fs.statSync(full); } catch { return { ok: false, error: 'Nothing is at that path.' }; }
  const want = cleanExt(ext);
  if (kind === 'folder') {
    if (!st.isDirectory()) {
      // A dropped file means its folder.
      if (st.isFile()) { const dir = path.dirname(full); const r = checkPath(dir, { kind }); return r.ok ? { ...r, note: `That is a file, so its folder is used: ${path.basename(dir) || dir}.` } : r; }
      return { ok: false, error: 'That is not a folder.' };
    }
    try { fs.accessSync(full, fs.constants.W_OK); } catch { return { ok: false, error: 'The app cannot write to that folder.' }; }
    return { ok: true, path: full, kind: 'folder' };
  }
  if (!st.isFile()) return { ok: false, error: want.length ? `That is a folder. Drop a .${want[0]} file.` : 'That is a folder, not a file.' };
  const e = path.extname(full).toLowerCase().replace(/^\./, '');
  if (want.length && !want.includes(e)) return { ok: false, error: `Only ${want.map((x) => `.${x}`).join(' or ')} files fit here.` };
  return { ok: true, path: full, kind: 'file' };
}

function registerPathIpc({ ipcMain, dialog, getWin }) {
  ipcMain.handle('paths:check', (_e, p, opts) => checkPath(p, opts && typeof opts === 'object' ? { kind: opts.kind === 'file' ? 'file' : 'folder', ext: opts.ext } : {}));
  ipcMain.handle('paths:browse', async (_e, opts) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    const file = o.kind === 'file';
    const ext = cleanExt(o.ext);
    const start = typeof o.from === 'string' && o.from && absolute(o.from) && fs.existsSync(o.from) ? o.from : undefined;
    const r = await dialog.showOpenDialog(getWin(), {
      title: String(o.title || (file ? 'Choose a file' : 'Choose a folder')).slice(0, 120),
      defaultPath: start,
      properties: file ? ['openFile'] : ['openDirectory', 'createDirectory'],
      filters: file && ext.length ? [{ name: ext.map((x) => `.${x}`).join(', '), extensions: ext }] : undefined,
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    return checkPath(r.filePaths[0], { kind: file ? 'file' : 'folder', ext });
  });
}

module.exports = { checkPath, registerPathIpc, absolute };

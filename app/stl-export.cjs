// SPDX-License-Identifier: AGPL-3.0-only
// Export as STL: the window sends the bytes of one object as a binary STL file, which is checked
// here before the person picks where it goes. Nothing else is written.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_BYTES = 200 * 1024 * 1024;

// A binary STL: an 80 byte header, a triangle count, then 50 bytes for each triangle.
function checkStl(raw) {
  if (!(raw instanceof Uint8Array)) return null;
  if (raw.length < 84 + 50 || raw.length > MAX_BYTES) return null;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const n = dv.getUint32(80, true);
  if (!n || raw.length !== 84 + n * 50) return null;
  for (let t = 0, off = 84; t < n; t++, off += 50) {
    for (let k = 0; k < 12; k++) if (!Number.isFinite(dv.getFloat32(off + k * 4, true))) return null;
  }
  return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
}

// A file name from the object's name, with nothing a file system would refuse.
function stlName(name) {
  const base = String(name || 'Object').replace(/\.(stl|obj|3mf|step|stp)$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${base || 'Object'}.stl`;
}

function registerStlExport({ ipcMain, dialog, getWin, folder, isEditor }) {
  ipcMain.handle('model:export-stl', async (e, raw, name) => {
    if (isEditor && !isEditor(e)) return { ok: false, error: 'This window cannot save files.' };
    const bytes = checkStl(raw);
    if (!bytes) return { ok: false, error: 'The object did not come through as a whole STL file.' };
    const file = stlName(name);
    const r = await dialog.showSaveDialog(getWin(), {
      title: 'Export as STL', defaultPath: folder() ? path.join(folder(), file) : file,
      filters: [{ name: 'STL model', extensions: ['stl'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false };
    const target = /\.stl$/i.test(r.filePath) ? r.filePath : `${r.filePath}.stl`;
    await fs.promises.writeFile(target, bytes);
    return { ok: true, name: path.basename(target) };
  });
}

module.exports = { checkStl, stlName, registerStlExport, MAX_BYTES };

// Drawing on pictures: saving the SVG or PNG that the Draw page made. The page draws and exports;
// this side only asks where to save and writes the file. Nothing is kept or sent anywhere else.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('fs');
const path = require('path');

const MAX_SVG = 64 * 1024 * 1024;
const MAX_PNG = 256 * 1024 * 1024;

/** A file name that is safe on every system, from what the page suggested. */
function safeName(name, ext) {
  const base = String(name || 'Drawing').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Drawing';
  return base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

/** Checks what the page sent and returns { ext, bytes } or throws a plain message. */
function payload(kind, data) {
  if (kind === 'svg') {
    if (typeof data !== 'string' || !data.startsWith('<svg')) throw new Error('That drawing could not be saved as SVG.');
    if (data.length > MAX_SVG) throw new Error('That drawing is too large to save as SVG.');
    return { ext: 'svg', bytes: Buffer.from(data, 'utf8') };
  }
  if (kind === 'png') {
    const buf = Buffer.from(data instanceof Uint8Array ? data : []);
    if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('That drawing could not be saved as PNG.');
    if (buf.length > MAX_PNG) throw new Error('That drawing is too large to save as PNG.');
    return { ext: 'png', bytes: buf };
  }
  throw new Error('Drawings save as SVG or PNG.');
}

function registerDrawIpc({ ipcMain, dialog, getWin }) {
  ipcMain.handle('draw:save', async (_e, req) => {
    const { kind, name, data } = req || {};
    const { ext, bytes } = payload(kind, data);
    const r = await dialog.showSaveDialog(getWin(), {
      title: ext === 'svg' ? 'Save the drawing as SVG' : 'Save the drawing as PNG',
      defaultPath: safeName(name, ext),
      filters: [{ name: ext === 'svg' ? 'SVG picture' : 'PNG picture', extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return { saved: false };
    fs.writeFileSync(r.filePath, bytes);
    return { saved: true, name: path.basename(r.filePath), bytes: bytes.length };
  });
}

module.exports = { registerDrawIpc, safeName, payload };

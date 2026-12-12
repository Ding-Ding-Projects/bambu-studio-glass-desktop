// Tools in the main process: the Base64 toolkit's file side. A file is read and written in
// pieces, so memory stays the same whatever its size; the result goes beside the file and never
// replaces one; and the result is checked by going back the other way and comparing SHA-256 hashes.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const B64 = require('./ui/lib/base64.js');

const CHUNK = 3 * 64 * 1024; // a multiple of 3, so Base64 pieces join without padding inside
const STD_RE = /[^A-Za-z0-9+/]/g;

function job(onProgress) {
  return { paused: false, cancelled: false, waiters: [], onProgress: onProgress || (() => {}) };
}
async function gate(j, stream) {
  if (j.cancelled) throw Object.assign(new Error('Cancelled.'), { cancelled: true });
  if (!j.paused) return;
  stream.pause();
  await new Promise((r) => j.waiters.push(r));
  if (j.cancelled) throw Object.assign(new Error('Cancelled.'), { cancelled: true });
  stream.resume();
}
function setPaused(j, on) {
  j.paused = !!on;
  if (!on) { const w = j.waiters.splice(0); w.forEach((r) => r()); }
}
function cancel(j) { j.cancelled = true; setPaused(j, false); }

// The variant's alphabet from standard Base64.
const toVariant = (s, variant) => (variant === 'url' ? s.replace(/\+/g, '-').replace(/\//g, '_') : s);

/** Encode `src` into a new file `dst`. */
async function encodeFile(src, dst, opts = {}, j = job()) {
  const v = B64.variantOf(opts.variant);
  const pad = opts.pad === undefined ? v.pad : !!opts.pad;
  const line = opts.line === undefined ? v.line : Math.max(0, Number(opts.line) || 0);
  const nl = v.id === 'mime' ? '\r\n' : '\n';
  const total = (await fs.promises.stat(src)).size;
  const hash = crypto.createHash('sha256');
  const out = await fs.promises.open(dst, 'wx');
  let col = 0;
  let done = 0;
  let written = 0;
  let carry = Buffer.alloc(0);
  const put = async (text) => {
    let s = text;
    if (line) {
      let o = '';
      for (let i = 0; i < s.length;) {
        if (col === line) { o += nl; col = 0; }
        const take = Math.min(line - col, s.length - i);
        o += s.slice(i, i + take); col += take; i += take;
      }
      s = o;
    }
    if (s) { await out.write(s); written += Buffer.byteLength(s); }
  };
  try {
    const stream = fs.createReadStream(src, { highWaterMark: CHUNK });
    for await (const chunk of stream) {
      await gate(j, stream);
      hash.update(chunk);
      done += chunk.length;
      const all = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      const keep = all.length - (all.length % 3);
      await put(toVariant(all.subarray(0, keep).toString('base64'), v.id));
      carry = Buffer.from(all.subarray(keep));
      j.onProgress({ done, total });
    }
    let last = toVariant(carry.toString('base64'), v.id);
    if (!pad) last = last.replace(/=+$/, '');
    await put(last);
    await out.close();
  } catch (e) {
    await out.close().catch(() => {});
    await fs.promises.rm(dst, { force: true });
    throw e;
  }
  const sha256 = hash.digest('hex');
  // Round trip: decode what was written and hash it again.
  const back = crypto.createHash('sha256');
  let rest = '';
  for await (const chunk of fs.createReadStream(dst, { encoding: 'latin1', highWaterMark: 4 * 64 * 1024 })) {
    const s = rest + chunk.replace(/-/g, '+').replace(/_/g, '/').replace(STD_RE, '');
    const keep = s.length - (s.length % 4);
    back.update(Buffer.from(s.slice(0, keep), 'base64'));
    rest = s.slice(keep);
  }
  if (rest) back.update(Buffer.from(rest, 'base64'));
  const again = back.digest('hex');
  return { ok: true, out: dst, bytesIn: total, bytesOut: written, sha256, roundTrip: again === sha256, roundTripSha256: again, skipped: 0 };
}

/** Decode the Base64 text in `src` into a new file `dst`. Strict stops at the first bad character with its offset. */
async function decodeFile(src, dst, opts = {}, j = job()) {
  const v = B64.variantOf(opts.variant);
  const strict = opts.strict !== false;
  const pad = opts.pad === undefined ? v.pad : !!opts.pad;
  const own = v.id === 'url' ? /[A-Za-z0-9\-_]/ : /[A-Za-z0-9+/]/;
  const other = v.id === 'url' ? /[+/]/ : /[\-_]/;
  const total = (await fs.promises.stat(src)).size;
  const out = await fs.promises.open(dst, 'wx');
  const hashOut = crypto.createHash('sha256');
  const hashIn = crypto.createHash('sha256'); // the input's Base64 characters, as standard Base64 without padding
  let offset = 0;
  let body = 0;
  let padSeen = -1;
  let skipped = 0;
  let rest = '';
  let written = 0;
  const fail = (msg, at) => Object.assign(new Error(msg), { offset: at });
  try {
    const stream = fs.createReadStream(src, { encoding: 'latin1', highWaterMark: 4 * 64 * 1024 });
    for await (const chunk of stream) {
      await gate(j, stream);
      let clean = '';
      for (let i = 0; i < chunk.length; i++, offset++) {
        const ch = chunk[i];
        if (ch === '\r' || ch === '\n' || (v.id === 'mime' && /\s/.test(ch))) continue;
        if (ch === '=') { if (padSeen < 0) padSeen = offset; body++; continue; }
        const ok = own.test(ch) || (!strict && other.test(ch));
        if (!ok || (strict && padSeen >= 0)) {
          if (strict) throw fail(ok ? `Strict decoding stopped: "${ch}" at offset ${offset} comes after padding.` : `Strict decoding stopped: invalid character "${/[\x00-\x1f\x7f-\xff]/.test(ch) ? `byte 0x${ch.charCodeAt(0).toString(16)}` : ch}" at offset ${offset}. Switch to lenient to skip it.`, offset);
          skipped++;
          continue;
        }
        clean += ch;
        body++;
      }
      const s = rest + clean.replace(/-/g, '+').replace(/_/g, '/');
      const keep = s.length - (s.length % 4);
      if (keep) {
        const bytes = Buffer.from(s.slice(0, keep), 'base64');
        hashIn.update(s.slice(0, keep));
        hashOut.update(bytes);
        await out.write(bytes);
        written += bytes.length;
      }
      rest = s.slice(keep);
      j.onProgress({ done: offset, total });
    }
    if (strict && rest.length === 1) throw fail('Strict decoding stopped: one character is left over at the end, which cannot hold a byte.', offset);
    if (strict && pad && body % 4 !== 0) throw fail(`Strict decoding stopped: length ${body} is not a multiple of 4 and padding is required.`, offset);
    if (rest.length === 1) { skipped++; rest = ''; }
    if (rest.length > 1) {
      const bytes = Buffer.from(rest, 'base64');
      hashIn.update(rest);
      hashOut.update(bytes);
      await out.write(bytes);
      written += bytes.length;
    }
    await out.close();
  } catch (e) {
    await out.close().catch(() => {});
    await fs.promises.rm(dst, { force: true });
    throw e;
  }
  const sha256 = hashOut.digest('hex');
  const inHash = hashIn.digest('hex');
  // Round trip: encode the decoded file again and compare it with the input's characters.
  const back = crypto.createHash('sha256');
  let carry = Buffer.alloc(0);
  for await (const chunk of fs.createReadStream(dst, { highWaterMark: CHUNK })) {
    const all = carry.length ? Buffer.concat([carry, chunk]) : chunk;
    const keep = all.length - (all.length % 3);
    back.update(all.subarray(0, keep).toString('base64'));
    carry = Buffer.from(all.subarray(keep));
  }
  if (carry.length) back.update(carry.toString('base64').replace(/=+$/, ''));
  const again = back.digest('hex');
  return { ok: true, out: dst, bytesIn: total, bytesOut: written, sha256, roundTrip: again === inHash, roundTripSha256: again, skipped };
}

function registerToolsIpc({ ipcMain, dialog, shell, getWin }) {
  const jobs = new Map();
  const made = new Set(); // files this session wrote, the only ones Undo may move to the bin
  const exists = (p) => fs.existsSync(p);

  ipcMain.handle('tools:b64-pick', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Pick a file for the Base64 toolkit', properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const p = r.filePaths[0];
    return { path: p, name: path.basename(p), size: fs.statSync(p).size };
  });
  ipcMain.handle('tools:b64-stat', async (_e, p) => {
    const st = await fs.promises.stat(String(p)).catch(() => null);
    return st && st.isFile() ? { path: String(p), name: path.basename(String(p)), size: st.size } : null;
  });
  ipcMain.handle('tools:b64-file', async (e, id, p, opts = {}) => {
    const src = String(p || '');
    const st = await fs.promises.stat(src).catch(() => null);
    if (!st || !st.isFile()) return { ok: false, error: 'That file could not be read.' };
    const mode = opts.mode === 'decode' ? 'decode' : 'encode';
    let dst;
    try { dst = path.join(path.dirname(src), B64.outputName(path.basename(src), mode, (n) => exists(path.join(path.dirname(src), n)))); } catch (err) { return { ok: false, error: err.message }; }
    let last = 0;
    const j = job((pr) => { const now = Date.now(); if (now - last > 120 || pr.done === pr.total) { last = now; if (!e.sender.isDestroyed()) e.sender.send('tools:b64-progress', { id, ...pr }); } });
    jobs.set(id, j);
    try {
      const r = mode === 'encode' ? await encodeFile(src, dst, opts, j) : await decodeFile(src, dst, opts, j);
      made.add(r.out);
      return { ...r, name: path.basename(r.out), from: path.basename(src) };
    } catch (err) {
      return { ok: false, cancelled: !!err.cancelled, error: err.message, offset: err.offset ?? -1 };
    } finally { jobs.delete(id); }
  });
  ipcMain.handle('tools:b64-pause', (_e, id, on) => { const j = jobs.get(id); if (j) setPaused(j, on); return !!j; });
  ipcMain.handle('tools:b64-cancel', (_e, id) => { const j = jobs.get(id); if (j) cancel(j); return !!j; });
  ipcMain.handle('tools:b64-undo', async (_e, p) => {
    if (!made.has(p)) return { ok: false, error: 'Only a file the toolkit wrote in this session can be undone.' };
    await shell.trashItem(p);
    made.delete(p);
    return { ok: true };
  });
  // Opens one text file for the Type generator and JSON editor. Large files are refused: the editor holds the whole text.
  ipcMain.handle('tools:text-open', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Open JSON, JSON Schema, TypeScript or GraphQL', properties: ['openFile'],
      filters: [{ name: 'Data and type files', extensions: ['json', 'ts', 'graphql', 'gql'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const p = r.filePaths[0];
    const st = await fs.promises.stat(p).catch(() => null);
    if (!st || !st.isFile()) return { ok: false, error: 'That file could not be read.' };
    if (st.size > 20 * 1024 * 1024) return { ok: false, error: 'That file is over 20 MB, too large to edit here.' };
    return { ok: true, name: path.basename(p), size: st.size, text: await fs.promises.readFile(p, 'utf8') };
  });
  ipcMain.handle('tools:b64-save', async (_e, data, name) => {
    const r = await dialog.showSaveDialog(getWin(), { title: 'Save the result', defaultPath: String(name || 'result.txt').replace(/[\\/:*?"<>|]/g, '_') });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const buf = data && data.base64 != null ? Buffer.from(String(data.base64), 'base64') : Buffer.from(String((data && data.text) || ''), 'utf8');
    await fs.promises.writeFile(r.filePath, buf);
    return { ok: true, path: r.filePath, name: path.basename(r.filePath) };
  });
}

module.exports = { encodeFile, decodeFile, registerToolsIpc, job, setPaused, cancel };

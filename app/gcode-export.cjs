// Native Save As is the only source of a destination. An export request is tied
// to one parsed preview and a short-lived, single-use selection in this window.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { readGcodeFile: parse } = require('./gcode-reader.cjs');

const failed = code => ({ ok: false, code });
const stamp = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
const identity = stat => [stat.dev, stat.ino].join('/');
const check = (condition, code = 'changed') => {
  if (!condition) throw Object.assign(new Error(code), { reason: code });
};
async function fileStat(file) {
  const stat = await fs.lstat(file, { bigint: true });
  check(stat.isFile());
  return stat;
}

async function scan(source, output) {
  const handle = await fs.open(source.file, 'r');
  try {
    check(stamp(await handle.stat({ bigint: true })) === source.stamp);
    const hash = createHash('sha256');
    let remaining = source.size;
    for await (const chunk of handle.createReadStream({ autoClose: false, highWaterMark: 1024 * 1024 })) {
      remaining -= chunk.length;
      check(remaining >= 0);
      hash.update(chunk);
      if (output) {
        let offset = 0;
        while (offset < chunk.length) {
          const { bytesWritten } = await output.write(chunk, offset, chunk.length - offset);
          check(bytesWritten > 0, 'write');
          offset += bytesWritten;
        }
      }
    }
    check(remaining === 0 && hash.digest('hex') === source.digest);
    check(stamp(await fileStat(source.file)) === source.stamp);
  } finally { await handle.close(); }
}

async function removeOwned(file, id) {
  // Do not remove a replacement if another writer took over the name.
  try { if (id && identity(await fileStat(file)) === id) await fs.unlink(file); } catch { /* best effort */ }
}
async function publish(source, destination, link, authorize) {
  const stage = path.join(path.dirname(destination), '.glass-' + randomUUID() + '.partial');
  let stagedId;
  try {
    const out = await fs.open(stage, 'wx', 0o600);
    try {
      stagedId = identity(await out.stat({ bigint: true }));
      await scan(source, out);
      await out.sync();
    } finally { await out.close(); }
    const staged = await fileStat(stage);
    check(identity(staged) === stagedId && Number(staged.size) === source.size, 'write');
    const copy = { ...source, file: stage, stamp: stamp(staged) };
    await scan(copy);
    check(stamp(await fileStat(source.file)) === source.stamp);
    await authorize();
    try {
      // An exclusive link publishes the verified copy atomically, never replacing an existing name.
      await link(stage, destination);
    } catch (err) {
      if (!['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EINVAL'].includes(err.code)) throw err;
      // FAT and some network shares have no hard links. Write a new file only
      // and verify the actual destination before reporting a successful copy.
      let outputId;
      try {
        await authorize();
        const target = await fs.open(destination, 'wx', 0o600);
        try {
          outputId = identity(await target.stat({ bigint: true }));
          await scan(copy, target);
          await target.sync();
        } finally { await target.close(); }
        const saved = await fileStat(destination);
        check(identity(saved) === outputId, 'write');
        await scan({ ...source, file: destination, stamp: stamp(saved) });
        await authorize();
      } catch (error) {
        await removeOwned(destination, outputId);
        throw error;
      }
      return;
    }
    try {
      const saved = await fileStat(destination);
      check(identity(saved) === stagedId, 'write');
      await scan({ ...source, file: destination, stamp: stamp(saved) });
      await authorize();
    } catch (error) {
      await removeOwned(destination, stagedId);
      throw error;
    }
  } finally { await removeOwned(stage, stagedId); }
}

async function readPreview(file) {
  const stat = await fileStat(file);
  const hash = createHash('sha256');
  const result = await parse(file, { onChunk: chunk => hash.update(chunk) });
  if (!result.ok) return { result };
  check(stamp(stat) === stamp(await fileStat(file)));
  return { result, source: { file, stamp: stamp(stat), digest: hash.digest('hex'), size: Number(stat.size) } };
}

async function readPreviewBytes(source, maxBytes) {
  check(source.size > 0 && source.size <= maxBytes);
  const data = Buffer.allocUnsafe(source.size);
  let position = 0;
  await scan(source, { write(chunk, start, length) {
    const bytesWritten = chunk.copy(data, position, start, start + length);
    position += bytesWritten;
    return { bytesWritten };
  } });
  return data;
}

function createGcodeExport({ choose, now = Date.now, link = fs.link }) {
  const previews = new Map();
  let current = null, busy = false;
  async function readGcodeFile(file, owner) {
    try {
      if (!/\.(gcode|gco|g)$/i.test(file)) throw Error();
      const { result, source } = await readPreview(file);
      if (!source) return result;
      const exportId = randomUUID();
      previews.set(exportId, { ...source, owner });
      if (previews.size > 512) previews.delete(previews.keys().next().value);
      return { ...result, exportId };
    } catch { return { ok: false, error: 'The file changed or is unavailable. Open it again.' }; }
  }
  async function request(file, id, owner, isCurrent = () => true) {
    if (busy) return failed('busy');
    const source = previews.get(id);
    if (!source || source.file !== file || (source.owner !== undefined && source.owner !== owner)) return failed('changed');
    busy = true;
    current = null;
    try {
      await scan(source);
      check(isCurrent());
      const result = await choose(file);
      check(isCurrent());
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      const destination = result.filePath;
      if (!path.isAbsolute(destination) || !/\.(gcode|gco|g)$/i.test(destination) ||
          (process.platform === 'win32' && path.basename(destination).includes(':'))) return failed('extension');
      if (path.relative(source.file, destination) === '') return failed('source');
      const existing = await fs.lstat(destination, { bigint: true }).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (existing) return failed(identity(existing) === identity(await fileStat(file)) ? 'source' : 'exists');
      check(stamp(await fileStat(file)) === source.stamp);
      const directory = path.dirname(destination);
      const parent = await fs.realpath(directory);
      const parentId = identity(await fs.stat(parent, { bigint: true }));
      const authorize = async () => {
        check(await fs.realpath(directory) === parent && identity(await fs.stat(parent, { bigint: true })) === parentId);
        check(isCurrent());
      };
      await authorize();
      const ticket = randomUUID();
      current = { ticket, owner, source, destination: path.join(parent, path.basename(destination)), displayPath: destination, authorize, expires: now() + 30000 };
      return { ok: true, ticket };
    } catch (err) { return failed(err.reason || 'read'); }
    finally { busy = false; }
  }
  async function finish(ticket, owner, proceed) {
    if (!current || current.ticket !== ticket || owner !== current.owner) return failed('expired');
    const selection = current;
    current = null;
    if (!proceed) return { ok: false, canceled: true };
    if (now() >= selection.expires) return failed('expired');
    busy = true;
    try {
      await selection.authorize();
      await publish(selection.source, selection.destination, link, selection.authorize);
      return { ok: true, path: selection.displayPath };
    } catch (err) { return failed(err.code === 'EEXIST' ? 'exists' : err.reason || 'write'); }
    finally { busy = false; }
  }
  return { readGcodeFile, request, finish };
}
module.exports = { createGcodeExport, readPreview, readPreviewBytes };

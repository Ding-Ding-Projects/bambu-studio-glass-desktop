// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs/promises');
const { writeFileSync } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { fail } = require('./auth.cjs');

const kinds = {
  '.stl': 'model', '.obj': 'model', '.3mf': 'project', '.gcode': 'gcode', '.gco': 'gcode', '.g': 'gcode',
  '.json': 'data', '.txt': 'data', '.csv': 'data', '.md': 'data', '.xlsx': 'data', '.png': 'data',
  '.jpeg': 'data', '.jpg': 'data', '.webp': 'data', '.pdf': 'data', '.bin': 'data', '.b64': 'data', '.ply': 'data',
  '.amf': 'data', '.gz': 'data', '.zip': 'data', '.xml': 'data', '.html': 'data',
  '.svg': 'data', '.ts': 'data', '.graphql': 'data', '.gql': 'data', '.docx': 'data',
};
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_FILES = 256;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function safeName(value) {
  return Array.from(String(value || '').split(/[\\/]/).pop().normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M} ._()+-]/gu, '_').replace(/^\.+/, '').trim()).slice(-120).join('') || 'file';
}

function createFiles(dir) {
  let writing = 0;
  const reserved = new Set();
  const folder = (id) => path.join(dir, id);
  async function create(name, expectedKind) {
    const safe = safeName(name);
    const kind = kinds[path.extname(safe).toLowerCase()] || 'data';
    if (!kind || (expectedKind && kind !== expectedKind)) throw fail(415, 'This file type is unavailable.');
    if (writing >= 4) throw fail(429, 'Wait for the active file operations to finish.');
    writing += 1;
    try {
      const entries = await fs.readdir(dir);
      if (entries.length + reserved.size >= MAX_FILES) throw fail(507, 'The hosted file library is full.');
      const id = randomUUID();
      reserved.add(id);
      try {
        await fs.mkdir(folder(id), { mode: 0o700 });
        return { id, name: safe, path: path.join(folder(id), safe), kind };
      } finally {
        reserved.delete(id);
      }
    } finally {
      writing -= 1;
    }
  }

  async function finish(file, authorize) {
    const info = await fs.stat(file.path);
    if (!info.isFile() || info.size < 1) throw fail(422, 'The file has no data.');
    if (info.size > MAX_BYTES) throw fail(413, 'The file exceeds the size limit.');
    const marker = path.join(folder(file.id), '.ready');
    if (authorize) {
      authorize();
      // A session cannot be revoked between this final check and publishing the small marker.
      writeFileSync(marker, file.name, { mode: 0o600, flag: 'wx' });
    } else await fs.writeFile(marker, file.name, { mode: 0o600, flag: 'wx' });
    return file;
  }

  async function get(reference, expectedKind) {
    const parts = typeof reference === 'string' ? reference.split('/') : [];
    const [id, requestedName] = parts;
    if (parts.length > 2) throw fail(404, 'The file is unavailable.');
    if (typeof id !== 'string' || !ID.test(id)) throw fail(404, 'The file is unavailable.');
    let name;
    try { name = await fs.readFile(path.join(folder(id), '.ready'), 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT') throw fail(404, 'The file is unavailable.');
      throw error;
    }
    const kind = kinds[path.extname(name).toLowerCase()] || 'data';
    if (name !== safeName(name) || (requestedName && requestedName !== name) || !kind || (expectedKind && kind !== expectedKind)) throw fail(404, 'The file is unavailable.');
    return { id, name, kind, path: path.join(folder(id), name) };
  }

  function discard(file) {
    return fs.rm(folder(file.id), { recursive: true, force: true });
  }

  return { create, finish, get, discard };
}

const reference = (file) => file.id + '/' + file.name;

module.exports = { createFiles, safeName, MAX_BYTES, reference };

// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const { randomUUID } = require('node:crypto');
const { readPreview, readPreviewBytes } = require('../app/gcode-export.cjs');
const { fail } = require('./auth.cjs');
const { reference, MAX_BYTES } = require('./files.cjs');

function createGcodeDownload(files) {
  const sessions = new WeakMap();
  let active = 0;

  async function preview(ref, context) {
    const file = await files.get(ref, 'gcode');
    let preview;
    try { preview = await readPreview(file.path); }
    catch { return { ok: false, error: 'The G-code changed or could not be read.' }; }
    if (!preview.source) return { ok: false, error: 'The G-code could not be read.' };
    context.authorize();
    let session = sessions.get(context.session);
    if (!session) {
      session = { previews: new Map(), tickets: new Map() };
      sessions.set(context.session, session);
    }
    const exportId = randomUUID();
    session.previews.set(exportId, { source: preview.source, ref: reference(file), name: file.name });
    if (session.previews.size > 512) session.previews.delete(session.previews.keys().next().value);
    const { path: localPath, ...safe } = preview.result;
    return { ...safe, exportId };
  }

  async function prepare(ref, exportId, context) {
    const file = await files.get(ref, 'gcode');
    context.authorize();
    const session = sessions.get(context.session);
    const preview = session?.previews.get(exportId);
    if (!preview || preview.ref !== reference(file)) throw fail(409, 'Open and review this G-code before downloading.');
    const ticket = randomUUID();
    session.tickets.set(ticket, { preview, expires: Date.now() + 30_000 });
    if (session.tickets.size > 32) session.tickets.delete(session.tickets.keys().next().value);
    return { ok: true, path: preview.ref, name: preview.name, ticket };
  }

  async function take(ticket, owner, authorize, send) {
    const session = sessions.get(owner);
    const pending = session?.tickets.get(ticket);
    if (!pending || pending.expires <= Date.now()) throw fail(404, 'The download approval expired.');
    if (active >= 2) throw fail(429, 'Wait for an active G-code download to finish.');
    session.tickets.delete(ticket);
    active += 1;
    try {
      const bytes = await readPreviewBytes(pending.preview.source, MAX_BYTES).catch(() => {
        throw fail(409, 'The G-code changed. Open the preview again.');
      });
      authorize();
      return await send(pending.preview.name, bytes);
    } finally { active -= 1; }
  }

  return { preview, prepare, take };
}

module.exports = { createGcodeDownload };

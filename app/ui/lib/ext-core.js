// Rules for extensions, shared with the website's Extension examples page: the manifest check,
// the permission kinds, the secrets no extension may ever receive, version review and the call
// limits. Copied from site/src/ext-core.js; change it there first and copy it here (a test compares them).
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_EXT = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MANIFEST_MAX = 2;
  const PROTOCOL = 'jsonrpc-stdio/1';
  const LIMITS = { callSeconds: { min: 1, max: 30, def: 5 }, answerKB: { min: 16, max: 4096, def: 256 } };

  // What an extension may ask for. read: data the app sends with each call. write: changes it may answer with.
  const KINDS = {
    'read-project': { label: 'Read the open project', detail: 'Plate names and object names in the 3MF', read: 'project' },
    'add-label': { label: 'Add a label object to the plate', detail: 'One text object per plate', write: 'labels' },
    'read-ink-usage': { label: 'Read ink usage after slicing', detail: 'Grams and metres per ink slot', read: 'usage' },
    'read-spool-prices': { label: 'Read your spool prices', detail: 'From Ink settings', read: 'prices' },
    'read-printer-status': { label: 'Read printer status', detail: 'Job, plate and loaded spool, never codes or serials', read: 'printer' },
    'write-project-notes': { label: 'Write notes into the project', detail: 'Text in the 3MF notes', write: 'notes' },
    'change-gcode': { label: 'Change G-code after slicing', detail: 'Lines added to the sliced file', write: 'gcode' },
    'rename-timelapse': { label: 'Rename files in your timelapse folder', detail: 'That folder only', write: 'renames' },
    'read-painted': { label: 'Read painted regions', detail: 'Painted support regions in the 3MF', read: 'painted' },
    'write-painted': { label: 'Write painted regions', detail: 'Only on the selected object', write: 'painted' },
  };
  // Never sent to any extension, and a manifest that asks for one is refused.
  const NEVER = {
    'printer-access-code': 'printer access codes',
    'cloud-token': 'cloud sign-in tokens',
    'wifi-password': 'Wi-Fi passwords',
    'printer-serial': 'the serial numbers of your printers',
  };
  const SECRET_KEYS = ['accessCode', 'serial', 'wifiPassword', 'cloudToken'];

  const netRe = /^net:([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*):(\d{1,5})$/;
  /** Describes one permission string, or says why it is not allowed. */
  function describe(perm) {
    if (typeof perm !== 'string') return { bad: 'A permission is not text.' };
    if (KINDS[perm]) return Object.assign({ id: perm }, KINDS[perm]);
    if (NEVER[perm]) return { never: true, bad: `Asks for ${NEVER[perm]}. No extension can ever receive them.` };
    const m = netRe.exec(perm);
    if (m) {
      const port = Number(m[2]);
      if (port < 1 || port > 65535) return { bad: `Port ${m[2]} in ${perm} is not a port number.` };
      return { id: perm, net: true, host: m[1], port, label: `Talk to ${m[1]} on port ${port}`, detail: 'One host and port, nothing else on the network' };
    }
    return { bad: `Asks for a permission this app does not know: ${perm.slice(0, 60)}.` };
  }

  /** Checks a manifest (text or object). Returns { ok, problems, manifest, perms }. */
  function check(input) {
    const problems = [];
    let m = input;
    if (typeof input === 'string') {
      try { m = JSON.parse(input); } catch { return { ok: false, problems: ['This file is not a manifest: it is not JSON.'], manifest: null, perms: [] }; }
    }
    if (!m || typeof m !== 'object' || Array.isArray(m)) return { ok: false, problems: ['This file is not a manifest: it is not a JSON object.'], manifest: null, perms: [] };
    const v = m.manifest;
    if (!Number.isInteger(v) || v < 1) problems.push('No manifest version.');
    else if (v > MANIFEST_MAX) problems.push(`Manifest version ${v} is newer than this app reads (version ${MANIFEST_MAX}).`);
    if (typeof m.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(m.id)) problems.push('The id must be 2 to 63 lower-case letters, digits and hyphens.');
    if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 60) problems.push('The name must be 1 to 60 characters.');
    if (typeof m.version !== 'string' || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(m.version)) problems.push('The version must look like 1.0.0.');
    if (m.protocol !== PROTOCOL) problems.push(`The protocol must be ${PROTOCOL}.`);
    if (m.run === undefined || m.run === null || m.run === '') problems.push('No entry point named for the run step.');
    else if (typeof m.run !== 'string' || /[\\/:]|\.\./.test(m.run) || m.run.length > 80) problems.push('The entry point must be a file inside the extension, not a path.');
    const lim = m.limits || {};
    if (typeof lim !== 'object' || Array.isArray(lim)) problems.push('Limits must be an object.');
    else for (const [k, r] of Object.entries(LIMITS)) {
      if (lim[k] === undefined) continue;
      if (!Number.isFinite(lim[k]) || lim[k] < r.min || lim[k] > r.max) problems.push(`The limit ${k} must be from ${r.min} to ${r.max}.`);
    }
    const perms = [];
    if (m.permissions !== undefined && !Array.isArray(m.permissions)) problems.push('Permissions must be a list.');
    else for (const p of m.permissions || []) {
      const d = describe(p);
      if (d.bad) { if (!problems.includes(d.bad)) problems.push(d.bad); } else if (!perms.some((x) => x.id === d.id)) perms.push(d);
    }
    // Refusals about secrets come first: they are the reason a person most needs to read.
    problems.sort((a, b) => (/No extension can ever/.test(b) ? 1 : 0) - (/No extension can ever/.test(a) ? 1 : 0));
    return { ok: problems.length === 0, problems, manifest: problems.length ? null : m, perms };
  }

  /** The limits a call runs under: the stricter of the app's setting and the manifest's own ask. */
  function limitsFor(manifest, app) {
    const own = (manifest && manifest.limits) || {};
    return {
      callSeconds: Math.min(app.callSeconds, own.callSeconds || Infinity),
      answerKB: Math.min(app.answerKB, own.answerKB || Infinity),
    };
  }

  /** Permissions a newer version adds, which wait for the person's review before it runs. */
  function newPerms(oldList, newList) {
    const had = new Set(oldList);
    return newList.filter((p) => !had.has(p));
  }

  /** Removes every secret from data before it is sent to an extension, at any depth. */
  function redact(value) {
    if (Array.isArray(value)) return value.map(redact);
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const [k, v] of Object.entries(value)) if (!SECRET_KEYS.includes(k)) out[k] = redact(v);
    return out;
  }

  /** The call that is sent: only what the allowed read permissions cover, with secrets removed. */
  function request(method, allowed, data) {
    const params = {};
    const sent = [];
    for (const p of allowed) {
      const k = KINDS[p];
      if (k && k.read && data[k.read] !== undefined && !(k.read in params)) { params[k.read] = redact(data[k.read]); sent.push(k.read); }
    }
    return { msg: { jsonrpc: '2.0', id: 1, method, params }, sent };
  }

  /** Bytes in an answer as it would arrive on the pipe. */
  const answerBytes = (answer) => new TextEncoder().encode(JSON.stringify(answer)).length;

  /** Checks an answer: its size, its shape, and that every change it asks for is allowed. */
  function checkAnswer(answer, allowed, limits) {
    const bytes = answerBytes(answer);
    const cap = limits.answerKB * 1024;
    if (bytes > cap) return { ok: false, bytes, reason: `The answer was ${size(bytes)}, over the ${size(cap)} limit, so it was refused whole. Nothing was cut.` };
    if (!answer || answer.jsonrpc !== '2.0' || answer.id !== 1) return { ok: false, bytes, reason: 'The answer is not a JSON-RPC 2.0 reply to this call.' };
    if (answer.error) return { ok: false, bytes, reason: `The extension answered with an error: ${String(answer.error.message || 'no message').slice(0, 120)}` };
    const res = answer.result || {};
    const writes = Object.keys(res.changes || {});
    const okWrites = new Set(allowed.map((p) => KINDS[p] && KINDS[p].write).filter(Boolean));
    const refused = writes.filter((w) => !okWrites.has(w));
    return { ok: true, bytes, applied: writes.filter((w) => okWrites.has(w)), refused, result: res };
  }

  function size(n) {
    if (n < 1024) return `${n} bytes`;
    if (n < 1024 * 1024) return `${Math.round(n / 102.4) / 10} KB`;
    return `${Math.round(n / 104857.6) / 10} MB`;
  }

  // ---------------------------------------------------------------- Zip packages (.bsgx)
  /** Finds manifest.json in a ZIP, at the top or one folder down. Returns { name, method, data } or null. */
  function zipManifest(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const dec = new TextDecoder();
    let at = 0;
    while (at + 30 <= bytes.length && dv.getUint32(at, true) === 0x04034b50) {
      const flags = dv.getUint16(at + 6, true);
      const method = dv.getUint16(at + 8, true);
      const csize = dv.getUint32(at + 18, true);
      const nlen = dv.getUint16(at + 26, true);
      const xlen = dv.getUint16(at + 28, true);
      if (flags & 8) return { error: 'This package was written with sizes after the data, which this page cannot read. The app can.' };
      const name = dec.decode(bytes.subarray(at + 30, at + 30 + nlen));
      const start = at + 30 + nlen + xlen;
      if (/^(?:[^/]+\/)?manifest\.json$/.test(name)) {
        if (method !== 0 && method !== 8) return { error: 'The manifest in this package is packed in a way this page cannot read.' };
        return { name, method, data: bytes.subarray(start, start + csize) };
      }
      at = start + csize;
    }
    return null;
  }

  // ---------------------------------------------------------------- Sample extensions
  // Each handler is self-contained: the page sends its source text into a worker, so it can use
  // nothing outside itself. params holds only what the allowed read permissions cover.
  const HANDLERS = {
    'plate-label': function (params) {
      const plates = (params.project && params.project.plates) || [];
      if (!plates.length) return { message: 'No project data was allowed, so there is nothing to label.' };
      const day = '2026-12-14';
      return { message: `Made ${plates.length} labels.`, changes: { labels: plates.map((p, i) => `P${i + 1} ${p.name} ${day}`) } };
    },
    'cost-estimate': function (params) {
      const use = params.usage && params.usage.slots;
      const prices = params.prices && params.prices.perKg;
      if (!use) return { message: 'Ink usage was not allowed, so no cost could be worked out.' };
      if (!prices) return { message: 'Spool prices were not allowed, so only grams are known.', grams: use.reduce((n, s) => n + s.grams, 0) };
      const lines = use.map((s) => ({ slot: s.slot, grams: s.grams, cost: Math.round(s.grams * (prices[s.slot] || 0) / 10) / 100 }));
      const total = Math.round(lines.reduce((n, l) => n + l.cost, 0) * 100) / 100;
      return { message: `This plate costs about ${total.toFixed(2)} in ink.`, lines, total };
    },
    'spool-sync': function (params) {
      const use = params.usage && params.usage.slots;
      if (!use) return { message: 'Ink usage was not allowed, so nothing was subtracted.' };
      const loaded = (params.printer && params.printer.loaded) || {};
      const left = use.map((s) => ({ slot: s.slot, spool: loaded[s.slot] || 'unknown spool', left: Math.max(0, 1000 - s.grams) }));
      return { message: `Subtracted ${use.reduce((n, s) => n + s.grams, 0)} g from ${left.length} spools.`, changes: { notes: left.map((l) => `${l.spool}: ${l.left} g left`).join('\n') }, wantsNetwork: 'spool.local:7912' };
    },
    'pause-at': function (params) {
      const z = 12.4;
      return { message: `Added a pause at ${z} mm.`, changes: { gcode: [`;PAUSE AT ${z}`, 'M400', 'M601'] }, project: !!params.project };
    },
    'tl-rename': function (params) {
      const p = params.printer;
      if (!p) return { message: 'Printer status was not allowed, so the job name is unknown.' };
      return { message: 'Named the timelapse after the job.', changes: { renames: [{ from: 'video_2026-12-14_1932.mp4', to: `${p.job} plate ${p.plate}.mp4` }] }, saw: Object.keys(p).sort() };
    },
    'paint-presets': function (params) {
      const r = params.painted && params.painted.regions;
      if (!r) return { message: 'Painted regions were not allowed, so there is nothing to save.' };
      return { message: `Saved ${r.length} painted regions as a preset and applied it.`, changes: { painted: r.map((x) => Object.assign({}, x, { preset: 'Bracket supports' })) } };
    },
  };
  const BEHAVIOURS = {
    normal: '',
    slow: 'for (;;) { }',
    huge: 'return { message: "Here is everything.", dump: "x".repeat(600 * 1024) };',
    error: 'throw new Error("The spool server did not answer.");',
  };

  /**
   * Worker source for one call. Before the extension's handler runs, every global the worker has
   * that is not on a short list is replaced, so the handler cannot reach the network, storage or
   * other scripts. The worker answers once and is then closed by the page.
   */
  function workerSource(exe, behaviour = 'normal') {
    const h = HANDLERS[exe];
    if (!h) throw new Error(`No sample handler named ${exe}.`);
    const extra = BEHAVIOURS[behaviour];
    if (extra === undefined) throw new Error(`Unknown behaviour ${behaviour}.`);
    const body = extra ? `function (params) { ${extra} }` : h.toString();
    return `'use strict';
const keep = new Set(['Object','Array','String','Number','Boolean','Math','JSON','Date','Error','TypeError','RangeError','Map','Set','Symbol','Infinity','NaN','undefined','parseInt','parseFloat','isNaN','isFinite','console','self','postMessage','close']);
const send = self.postMessage.bind(self);
const listen = self.addEventListener.bind(self);
const shut = self.close.bind(self);
for (let o = self; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
  for (const k of Object.getOwnPropertyNames(o)) {
    if (keep.has(k) || k === 'constructor') continue;
    try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }); } catch (e) { }
  }
}
const handle = ${body};
listen('message', (ev) => {
  const call = ev.data;
  let answer;
  try { answer = { jsonrpc: '2.0', id: call.id, result: handle(call.params) }; }
  catch (e) { answer = { jsonrpc: '2.0', id: call.id, error: { code: -32000, message: String(e && e.message || e) } }; }
  send(answer);
  shut();
});
`;
  }

  // ---------------------------------------------------------------- Samples
  const SAMPLES = [
    { id: 'plate-label', name: 'Plate label stamper', version: '1.4.0', kind: 'builtin', by: 'Built into the app', desc: 'Stamps the plate number and date on a small tab beside each part.', run: 'plate-label.exe', permissions: ['read-project', 'add-label'] },
    { id: 'cost-estimate', name: 'Ink cost estimator', version: '2.1.0', kind: 'builtin', by: 'Built into the app', desc: 'Prices each plate from grams used and your spool prices.', run: 'cost-estimate.exe', permissions: ['read-ink-usage', 'read-spool-prices'] },
    { id: 'spool-sync', name: 'Spool inventory sync', version: '0.9.2', kind: 'added', by: 'By the Spool inventory project, MIT licence', desc: 'Subtracts used grams from your spool list after every print.', run: 'spool-sync.exe', permissions: ['read-ink-usage', 'read-printer-status', 'write-project-notes'],
      next: { version: '1.0.0', permissions: ['read-ink-usage', 'read-printer-status', 'write-project-notes', 'net:spool.local:7912'] } },
    { id: 'pause-at', name: 'Pause at layer height', version: '1.0.3', kind: 'builtin', by: 'Built into the app', desc: 'Adds a pause to the G-code so you can drop in magnets or nuts.', run: 'pause-at.exe', permissions: ['change-gcode'], off: true },
    { id: 'tl-rename', name: 'Timelapse file renamer', version: '0.3.0', kind: 'added', by: 'By a community author', desc: 'Names timelapse videos after the project and plate.', run: 'tl-rename.exe', permissions: ['read-printer-status', 'rename-timelapse'] },
    { id: 'paint-presets', name: 'Support painter presets', version: '1.2.0', kind: 'added', by: 'By a community author', desc: 'Saves and reapplies painted support regions per model.', run: 'paint-presets.exe', permissions: ['read-painted', 'write-painted'] },
  ];
  /** The manifest a sample would ship, as the app reads it. */
  function manifestOf(s, useNext) {
    const v = useNext && s.next ? s.next : s;
    return { manifest: 2, id: s.id, name: s.name, version: v.version, protocol: PROTOCOL, run: s.run, limits: { callSeconds: 5, answerKB: 256 }, permissions: v.permissions.slice() };
  }
  // What the app holds about the open project and printer. The secrets in it are here on purpose:
  // the check is that redact() takes them out before anything is sent.
  const DATA = {
    project: { file: 'Hinge bracket set.3mf', plates: [{ name: 'Hinges' }, { name: 'Brackets' }, { name: 'Spacers' }] },
    usage: { slots: [{ slot: 1, grams: 42.5, metres: 14.2 }, { slot: 2, grams: 18, metres: 6 }] },
    prices: { perKg: { 1: 24.99, 2: 31.5 } },
    printer: { name: 'X1 Carbon, workshop', job: 'Hinge bracket set', plate: 2, loaded: { 1: 'Matte black PLA', 2: 'Orange PETG' }, accessCode: '00000000', serial: '00M00A000000000', wifiPassword: 'sample-only', cloudToken: 'sample-only' },
    painted: { regions: [{ object: 'Bracket', faces: 128 }, { object: 'Bracket', faces: 36 }] },
  };
  const REFUSED_SAMPLE = { name: 'colour-swap-helper.bsgx', manifest: { manifest: 3, id: 'colour-swap-helper', name: 'Colour swap helper', version: '0.1.0', protocol: PROTOCOL, permissions: ['read-printer-status', 'printer-access-code'] } };

  return Object.freeze({ MANIFEST_MAX, PROTOCOL, LIMITS, KINDS, NEVER, SECRET_KEYS, describe, check, limitsFor, newPerms, redact, request, answerBytes, checkAnswer, size, zipManifest, HANDLERS, BEHAVIOURS, workerSource, SAMPLES, manifestOf, DATA, REFUSED_SAMPLE });
});

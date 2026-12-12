'use strict';
// Slicing on a slice service (engine/slice-service): send the model, wait
// while it slices there, download the sliced file, check it, then remove the
// job from the service. The same service also has a web page of its own; this
// is the route the app takes.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const {
  DEFAULT_WAIT_MS, sleep, failure, partOf, finishDownload, discard, progress, saneResult, sliceProtocolMatches,
} = require('./job.cjs');

const IDLE_MS = 60000;

function baseUrl(text) {
  let url;
  try { url = new URL(String(text || '').trim()); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  url.search = ''; url.hash = '';
  return url;
}

// One request to the service. A body comes from a file and a 200 answer can go
// to a file, so a large model or sliced file never sits in memory.
function call(base, key, method, name, { headers = {}, bodyFile, toFile, onBytes, signal, idleMs = IDLE_MS } = {}) {
  return new Promise((resolve) => {
    const url = new URL(name.replace(/^\//, ''), base);
    const lib = url.protocol === 'https:' ? https : http;
    const all = { Accept: 'application/json', ...headers };
    if (key) all.Authorization = `Bearer ${key}`;
    let size = 0;
    if (bodyFile) {
      try { size = fs.statSync(bodyFile).size; } catch { resolve({ error: 'The model file could not be read.', code: 'no-model' }); return; }
      all['Content-Length'] = size;
      all['Content-Type'] = 'application/octet-stream';
    }
    let done = false;
    const finish = (value) => { if (!done) { done = true; resolve(value); } };
    const req = lib.request(url, { method, headers: all }, (res) => {
      const status = res.statusCode || 0;
      if (toFile && status === 200) {
        const target = fs.createWriteStream(toFile);
        let got = 0;
        res.on('data', (d) => { got += d.length; if (onBytes) onBytes(got, Number(res.headers['content-length']) || 0); });
        res.on('error', () => { target.destroy(); finish({ error: 'The connection broke during the download.', code: 'download-broken' }); });
        res.on('aborted', () => { target.destroy(); finish({ error: 'The connection broke during the download.', code: 'download-broken' }); });
        target.on('error', () => finish({ error: 'The sliced file could not be written on this computer.', code: 'disk' }));
        target.on('finish', () => finish({ status, headers: res.headers, bytes: got }));
        res.pipe(target);
        return;
      }
      const chunks = []; let got = 0;
      res.on('data', (d) => { got += d.length; if (got <= 4 * 1048576) chunks.push(d); });
      res.on('error', () => finish({ error: 'The connection broke.', code: 'unreachable' }));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* not JSON */ }
        finish({ status, headers: res.headers, json });
      });
    });
    req.setTimeout(idleMs, () => { req.destroy(new Error('no answer')); });
    req.on('error', (err) => finish({ error: `The slice service could not be reached (${err.code || err.message}).`, code: 'unreachable' }));
    if (signal) {
      if (signal.aborted) { req.destroy(); finish({ error: 'Stopped.', code: 'stopped' }); return; }
      signal.addEventListener('abort', () => { req.destroy(); finish({ error: 'Stopped.', code: 'stopped' }); }, { once: true });
    }
    if (bodyFile) {
      const source = fs.createReadStream(bodyFile);
      let sent = 0;
      source.on('data', (d) => { sent += d.length; if (onBytes) onBytes(sent, size); });
      source.on('error', () => { req.destroy(); finish({ error: 'The model file could not be read.', code: 'no-model' }); });
      source.pipe(req);
    } else {
      req.end();
    }
  });
}

// What a refusal means, in words for the person.
function refusal(r, fallbackText) {
  if (r.error) return { code: r.code || 'unreachable', error: r.error };
  const j = r.json && typeof r.json === 'object' ? r.json : {};
  if (r.status === 401 || r.status === 403) return { code: 'unauthorized', error: 'The slice service did not accept the access key.' };
  if (r.status === 404 && !j.code) return { code: 'not-a-service', error: 'That address answers, but it is not a slice service.' };
  return { code: j.code || `http-${r.status}`, error: j.error || `${fallbackText} (answer ${r.status}).` };
}

// Ask the service who it is. Used by "Test this destination" and before a slice.
async function check(dest, { signal } = {}) {
  const s = (dest && dest.settings) || {};
  const base = baseUrl(s.url);
  if (!base) return { ok: false, code: 'bad-address', error: 'The slice service address must start with http:// or https://.' };
  const health = await call(base, '', 'GET', 'v1/health', { signal, idleMs: 15000 });
  if (health.error || health.status !== 200 || !health.json || health.json.name !== 'bsg-slice-service') {
    return { ok: false, ...refusal(health.status === 200 ? { status: 404 } : health, 'The slice service did not answer') };
  }
  const info = await call(base, s.key, 'GET', 'v1/info', { signal, idleMs: 30000 });
  if (info.error || info.status !== 200 || !info.json) return { ok: false, ...refusal(info, 'The slice service did not answer') };
  return { ok: true, engine: info.json.engine || null, queue: info.json.queue || null, maxMb: info.json.maxMb || null };
}

async function removeJob(base, key, id) {
  const r = await call(base, key, 'DELETE', `v1/jobs/${id}`, { idleMs: 15000 });
  return !r.error && (r.status === 200 || r.status === 404);
}

// The whole trip. Returns the engine's result with `gcode` set to the file on
// this computer, or a failure that names the step.
async function slice(dest, modelPath, outPath, settings, onProgress, { waitMs, pollMs = 1000, signal } = {}) {
  const s = (dest && dest.settings) || {};
  const base = baseUrl(s.url);
  if (!base) return failure(dest, 'send', 'bad-address', 'The slice service address must start with http:// or https://.', { canRetry: false });
  const limit = Number(waitMs) > 0 ? Number(waitMs) : DEFAULT_WAIT_MS;
  const started = Date.now();
  discard(outPath);

  // 1. Send.
  progress(onProgress, 'send', 0, 'Sending the model');
  const job = { name: path.basename(modelPath), ...settings };
  const jobHeader = Buffer.from(JSON.stringify(job), 'utf8').toString('base64url');
  if (jobHeader.length > 12000) {
    return failure(dest, 'send', 'job-too-large', 'The job settings are too large for the slice service.', { canRetry: false });
  }
  const sent = await call(base, s.key, 'POST', 'v1/jobs', {
    headers: { 'X-Bsg-Job': jobHeader },
    bodyFile: modelPath, signal,
    onBytes: (n, total) => progress(onProgress, 'send', total ? (n / total) * 100 : 0, 'Sending the model'),
  });
  if (sent.error || sent.status !== 201 || !sent.json || !sent.json.job || !/^[a-f0-9]{24}$/.test(String(sent.json.job.id))) {
    const why = refusal(sent, 'The slice service did not take the model');
    return failure(dest, 'send', why.code, why.error);
  }
  const id = sent.json.job.id;
  const giveUp = async (step, code, error, extra) => {
    discard(outPath);
    const cleaned = await removeJob(base, s.key, id);
    return failure(dest, step, code, error, { cleaned, ...extra });
  };

  // 2. Wait while it slices there.
  let view = sent.json.job;
  let misses = 0;
  for (;;) {
    if (signal && signal.aborted) return giveUp('slice', 'stopped', 'The slice was stopped.');
    if (view.state === 'done' || view.state === 'failed') break;
    if (Date.now() - started > limit) {
      return giveUp('slice', 'timeout', `The slice did not finish within ${Math.round(limit / 60000)} minutes, so it was stopped.`);
    }
    progress(onProgress, 'slice', view.percent, view.state === 'waiting' ? 'Waiting for a free slot' : (view.text || 'Slicing'));
    await sleep(pollMs, signal);
    const r = await call(base, s.key, 'GET', `v1/jobs/${id}`, { signal, idleMs: 30000 });
    if (r.error || r.status !== 200 || !r.json || !r.json.job) {
      if (r.status === 404) return failure(dest, 'slice', 'job-gone', 'The slice service no longer has this slice.');
      misses += 1;
      if (misses >= 5) { const why = refusal(r, 'The slice service stopped answering'); return giveUp('slice', why.code, why.error); }
      continue;
    }
    misses = 0;
    view = r.json.job;
  }
  if (view.state === 'failed') return giveUp('slice', view.code || 'slice-failed', view.error || 'The model could not be sliced.');
  if (!saneResult(view.result)) return giveUp('slice', 'bad-result', 'The slicing engine gave a result that cannot be right.');
  if (!sliceProtocolMatches(view.result, settings)) return giveUp('slice', 'plate-protocol', 'Update this destination’s slicing engine so it can confirm the plate settings.');

  // 3. Download, check, then tidy up on the service.
  progress(onProgress, 'download', 0, 'Downloading the sliced file');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const got = await call(base, s.key, 'GET', `v1/jobs/${id}/gcode`, {
    toFile: partOf(outPath), signal,
    onBytes: (n, total) => progress(onProgress, 'download', total ? (n / total) * 100 : 0, 'Downloading the sliced file'),
  });
  if (got.error || got.status !== 200) {
    const why = refusal(got, 'The sliced file could not be downloaded');
    return giveUp('download', why.code, why.error);
  }
  const header = String(got.headers['x-bsg-sha256'] || '').toLowerCase();
  if (view.sha256 && header && header !== String(view.sha256).toLowerCase()) {
    return giveUp('download', 'checksum', 'The slice service gave two different checksums for the sliced file.');
  }
  const checked = await finishDownload(outPath, view.sha256 || header);
  if (!checked.ok) return giveUp('download', checked.code, checked.error);
  const cleaned = await removeJob(base, s.key, id);
  progress(onProgress, 'download', 100, 'Sliced');
  return {
    ...(view.result || {}), ok: true, gcode: outPath, sha256: checked.sha256, bytes: checked.bytes,
    destination: { id: dest.id, kind: dest.kind, label: dest.label }, cleaned,
  };
}

module.exports = { slice, check, baseUrl };

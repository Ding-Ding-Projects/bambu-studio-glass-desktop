// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { isIPv4 } = require('node:net');
const { pipeline } = require('node:stream/promises');
const { createAuth, fail } = require('./auth.cjs');
const { createGcodeDownload } = require('./gcode-download.cjs');
const { createFiles, MAX_BYTES, reference } = require('./files.cjs');
const { createServices } = require('./services.cjs');
const root = path.resolve(__dirname, '..');
const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.json': 'application/json', '.md': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json',
}));

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function body(req, max) {
  if (Number(req.headers['content-length']) > max) {
    req.resume();
    throw fail(413, 'The request exceeds the size limit.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > max) {
      req.resume();
      throw fail(413, 'The request exceeds the size limit.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function writeUpload(req, filename) {
  if (Number(req.headers['content-length']) > MAX_BYTES) {
    req.resume();
    throw fail(413, 'The file exceeds the size limit.');
  }
  const file = await fsp.open(filename, 'wx', 0o600);
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > MAX_BYTES) {
        req.resume();
        throw fail(413, 'The file exceeds the size limit.');
      }
      let offset = 0;
      while (offset < chunk.length) {
        const { bytesWritten } = await file.write(chunk, offset, chunk.length - offset);
        if (!bytesWritten) throw fail(507, 'The file could not be stored.');
        offset += bytesWritten;
      }
    }
  } finally { await file.close(); }
}

async function readJson(req, max = 1024 * 1024) {
  if (String(req.headers['content-type'] || '').split(';')[0].trim() !== 'application/json') throw fail(415, 'Send JSON.');
  const raw = await body(req, max);
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw fail(400, 'The request contains invalid JSON.'); }
}

function servedPath(dir, name) {
  const parts = name.split('/');
  if (parts.some((part) => !part || part.startsWith('.') || /[\\:\0]/.test(part))) throw fail(404, 'Page not found.');
  return path.join(dir, ...parts);
}

async function serve(res, file, inject = false) {
  const contentType = types.get(path.extname(file).toLowerCase());
  if (!contentType) throw fail(404, 'Page not found.');
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(inject ? data.toString('utf8').replace('</head>', [
      '<script src="/host-api.js"></script>',
      '<link rel="stylesheet" href="/host-ui/desktop-handoff.css">',
      '<script defer src="/host-ui/desktop-handoff.js"></script>',
      '</head>'
    ].join('\n')) : data);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') throw fail(404, 'Page not found.');
    throw error;
  }
}

async function createServer(options = {}) {
  const setupClient = options.setupClient ?? process.env.BSG_SETUP_CLIENT ?? '';
  if (setupClient && (!isIPv4(setupClient) || !/^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|127\.0\.0\.1$)/.test(setupClient))) {
    throw new Error('Owner setup requires a private IPv4 client address.');
  }
  // Restrict only first registration. Never trust an address supplied by the browser.
  const canRegister = req => !setupClient || req.socket.remoteAddress?.replace(/^::ffff:/, '') === setupClient;
  const dataDir = path.resolve(options.dataDir || process.env.BSG_DATA_DIR || 'hosted-data');
  await fsp.mkdir(dataDir, { recursive: true, mode: 0o700 });
  const fileDir = path.join(dataDir, 'files');
  await fsp.mkdir(fileDir, { recursive: true, mode: 0o700 });
  const certPath = process.env.BSG_TLS_CERT;
  const keyPath = process.env.BSG_TLS_KEY;
  if (!!certPath !== !!keyPath) throw new Error('Both BSG_TLS_CERT and BSG_TLS_KEY are required.');
  const tls = options.tls || (certPath ? { cert: await fsp.readFile(certPath), key: await fsp.readFile(keyPath) } : null);
  const secure = Boolean(tls) || (options.secure ?? process.env.BSG_SECURE_COOKIE === '1');
  const publicOrigin = options.origin || process.env.BSG_PUBLIC_ORIGIN;
  if (publicOrigin && new URL(publicOrigin).origin !== publicOrigin) throw new Error('BSG_PUBLIC_ORIGIN must be an origin without a trailing slash.');
  if (publicOrigin?.startsWith('https:') && !secure) throw new Error('Set BSG_SECURE_COOKIE=1 for HTTPS.');
  const pendingUploads = new Map();
  const auth = await createAuth(dataDir, { onSessionEnd(ended) {
    for (const upload of pendingUploads.values()) if (upload.session === ended) upload.abort();
  } });
  const files = createFiles(fileDir);
  const gcodeDownload = createGcodeDownload(files);
  const streams = new Map();
  let activeUploads = 0;
  let activeActions = 0;
  const services = createServices({ ...options, dataDir, files, gcodeDownload, emit(channel, payload) {
    for (const [res, req] of streams) {
      if (!auth.session(req) || res.writableLength > 1024 * 1024) res.end();
      else res.write('data: ' + JSON.stringify({ channel, payload }) + '\n\n');
    }
  } });
  const uiDir = options.uiDir || path.join(root, 'app', 'ui');
  const authUi = options.authUi || path.join(__dirname, 'ui');
  const sessionState = async (current) => current
    ? { authenticated: true, setupRequired: false, csrf: current.csrf }
    : { authenticated: false, setupRequired: !(await auth.owner()) };

  function requireOrigin(req) {
    const expected = publicOrigin || (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host;
    if (req.headers.origin !== expected || req.headers['sec-fetch-site'] === 'cross-site') throw fail(403, 'The request must come from this service.');
  }

  function requireLiveRequest(req, res, current) {
    if (auth.session(req) !== current) throw fail(401, 'Sign in to continue.');
    if (!auth.verify(req, current)) throw fail(403, 'The session could not authorize this request.');
    if (req.aborted || !req.complete || res.destroyed) throw fail(400, 'The request was interrupted.');
  }

  function watchUpload(req, res, session) {
    function abort() {
      if (res.destroyed || res.headersSent) return;
      res.setHeader('Connection', 'close');
      res.once('finish', () => req.destroy());
      json(res, 401, { error: 'Sign in to continue.' });
    }
    const timeout = setTimeout(abort, Math.max(0, session.expires - Date.now()));
    timeout.unref();
    pendingUploads.set(res, { session, abort });
    return () => { clearTimeout(timeout); pendingUploads.delete(res); };
  }

  async function route(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; frame-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    let target;
    let pathname;
    try {
      target = new URL(req.url, 'http://service.invalid');
      pathname = decodeURIComponent(target.pathname);
    } catch { throw fail(400, 'Invalid request address.'); }
    const method = req.method;
    if (method !== 'GET' && method !== 'POST') throw fail(405, 'This request method is unavailable.');
    if (method === 'POST') requireOrigin(req);
    const current = auth.session(req);
    if (method === 'GET' && pathname === '/healthz') return json(res, 200, { status: 'ok' });
    if (method === 'GET' && pathname === '/api/session') {
      const state = await sessionState(current);
      if (state.setupRequired && !canRegister(req)) return json(res, 200, { authenticated: false, setupRequired: false, setupRestricted: true });
      return json(res, 200, state);
    }
    // The appliance proxy needs only a status code. Never forward session data or a CSRF value.
    if (method === 'GET' && pathname === '/api/session/owner') {
      res.writeHead(current ? 204 : 401);
      return res.end();
    }
    if (method === 'GET' && /^\/(glass\.webmanifest|brand\/glass-(32|64|180|192|256|512)\.png)$/.test(pathname)) {
      return serve(res, servedPath(uiDir, pathname.slice(1)));
    }
    if (method === 'GET' && pathname === '/sign-in') {
      if (current) { res.writeHead(303, { Location: '/' }); return res.end(); }
      return serve(res, path.join(authUi, 'index.html'));
    }
    if (method === 'GET' && pathname.startsWith('/host-ui/')) {
      const file = pathname.slice(9);
      const kit = file === 'kit.css' || file.startsWith('fonts/');
      if (!current && !kit && file !== 'access.css' && file !== 'access.js') throw fail(401, 'Sign in to continue.');
      return serve(res, servedPath(kit ? uiDir : authUi, file));
    }
    if (method === 'POST' && (pathname === '/api/register' || pathname === '/api/login')) {
      if (pathname === '/api/register' && !canRegister(req)) throw fail(403, 'Complete owner registration from the selected setup computer.');
      return json(res, 200, await auth.authenticate(req, res, await readJson(req, 4096), pathname === '/api/register', secure));
    }
    if (!current) {
      if (method === 'GET' && pathname === '/') { res.writeHead(303, { Location: '/sign-in' }); return res.end(); }
      throw fail(401, 'Sign in to continue.');
    }
    if (method === 'POST' && !auth.verify(req, current)) throw fail(403, 'The session could not authorize this request.');
    if (method === 'POST' && pathname === '/api/logout') {
      auth.logout(req, res, secure);
      for (const [stream, request] of streams) if (!auth.session(request)) stream.end();
      res.writeHead(204);
      return res.end();
    }
    if (method === 'GET' && pathname === '/api/events') {
      if (streams.size >= 16) throw fail(429, 'Too many live connections.');
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
      res.write(': connected\n\n');
      streams.set(res, req);
      const heartbeat = setInterval(() => auth.session(req) ? res.write(': ping\n\n') : res.end(), 15_000);
      res.once('close', () => { clearInterval(heartbeat); streams.delete(res); });
      return;
    }
    if (method === 'POST' && pathname === '/api/files') {
      if (activeUploads >= 2) throw fail(429, 'Wait for active uploads before adding another file.');
      activeUploads += 1;
      const unwatch = watchUpload(req, res, current);
      let file;
      try {
        file = await files.create(target.searchParams.get('name'));
        await writeUpload(req, file.path);
        await files.finish(file, () => requireLiveRequest(req, res, current));
        return json(res, 201, { path: reference(file), name: file.name, kind: file.kind });
      } catch (error) {
        if (file) await files.discard(file);
        throw error;
      } finally { unwatch(); activeUploads -= 1; }
    }
    if (method === 'GET' && pathname.startsWith('/api/gcode-download/')) {
      const authorize = () => {
        if (auth.session(req) !== current || res.destroyed) throw fail(401, 'Sign in to continue.');
      };
      return gcodeDownload.take(pathname.slice('/api/gcode-download/'.length), current, authorize, (name, bytes) => {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length,
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name).replace(/[()]/g, c => '%' + c.charCodeAt(0).toString(16)) });
        return pipeline([bytes], res);
      });
    }
    if (method === 'GET' && pathname.startsWith('/api/files/')) {
      const file = await files.get(pathname.slice(11));
      res.writeHead(200, { 'Content-Type': 'application/octet-stream',
        'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.name).replace(/[()]/g, (c) => '%' + c.charCodeAt(0).toString(16)) });
      return pipeline(fs.createReadStream(file.path), res);
    }
    if (method === 'POST' && pathname === '/api/actions') {
      if (activeActions >= 8) throw fail(429, 'Wait for an active request to finish.');
      activeActions += 1;
      try {
        const input = await readJson(req, 32 * 1024 * 1024);
        requireLiveRequest(req, res, current);
        if (!Array.isArray(input?.args) || typeof input.action !== 'string' || input.args.length > 8) throw fail(400, 'Invalid action input.');
        return json(res, 200, { result: await services.invoke(input.action, input.args, {
          session: current, authorize: () => requireLiveRequest(req, res, current),
        }) });
      } finally { activeActions -= 1; }
    }
    if (method !== 'GET' || pathname.startsWith('/api/')) throw fail(404, 'Page not found.');
    if (pathname === '/host-api.js') return serve(res, path.join(__dirname, 'browser.js'));
    return serve(res, servedPath(uiDir, pathname === '/' ? 'index.html' : pathname.slice(1)), pathname === '/' || pathname === '/index.html');
  }

  const transport = tls ? https : http;
  const server = transport.createServer({ ...tls, requestTimeout: 120_000, headersTimeout: 10_000 }, (req, res) => {
    route(req, res).catch((error) => {
      if (res.headersSent || res.destroyed) return res.destroy();
      const status = error.status || 500;
      json(res, status, { error: error.status ? error.message : 'The service could not complete the request.' });
    });
  });
  server.on('close', () => services.close());
  return server;
}

if (require.main === module) {
  process.umask(0o077);
  const host = process.env.BSG_HOST || '127.0.0.1';
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes(host);
  const proxy = process.env.BSG_INTERNAL_PROXY === '1' && process.env.BSG_PUBLIC_ORIGIN?.startsWith('https://') && process.env.BSG_SECURE_COOKIE === '1';
  Promise.resolve().then(() => {
    if (!loopback && !proxy && !(process.env.BSG_TLS_CERT && process.env.BSG_TLS_KEY)) throw new Error('HTTPS is required on a non-loopback address.');
    return createServer();
  }).then((server) => {
    const port = Number(process.env.BSG_PORT || 8080);
    server.listen(port, host, () => console.info('Bambu Studio Glass is listening on ' + host + ':' + port));
  }).catch(() => { console.error('Bambu Studio Glass could not initialize its service. Check the data location and HTTPS configuration.'); process.exitCode = 1; });
}

module.exports = { createServer };

'use strict';
// X1 and H2 printers send their chamber camera as H.264 video over RTSPS on port 322. This
// turns it into the same JPEG pictures the P1/A1 camera gives, so the Camera card shows both.
//
// The printer's TLS certificate is checked here, with the same fingerprint check as every other
// connection to it. ffmpeg (bundled, pinned in build.manifest.json) then reads the stream through
// a plain relay on 127.0.0.1 only, so it never makes an unchecked connection of its own.
// SPDX-License-Identifier: AGPL-3.0-only
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const tls = require('node:tls');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

function findFfmpeg(resourcesPath, env = process.env) {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [env.BSG_FFMPEG, resourcesPath && path.join(resourcesPath, 'engine', 'ffmpeg', exe),
    path.join(__dirname, '..', 'resources', 'engine', 'ffmpeg', exe)].filter(Boolean);
  return candidates.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
}

// Splits a stream of concatenated JPEG pictures (FFD8 ... FFD9) into whole pictures.
class JpegSplitter {
  constructor(max = 8 * 1024 * 1024) { this.buf = Buffer.alloc(0); this.max = max; }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      const start = this.buf.indexOf(Buffer.from([0xff, 0xd8]));
      if (start < 0) { this.buf = Buffer.alloc(0); break; }
      const end = this.buf.indexOf(Buffer.from([0xff, 0xd9]), start + 2);
      if (end < 0) { this.buf = this.buf.subarray(start); if (this.buf.length > this.max) this.buf = Buffer.alloc(0); break; }
      out.push(Buffer.from(this.buf.subarray(start, end + 2)));
      this.buf = this.buf.subarray(end + 2);
    }
    return out;
  }
}

// The relay's side of one RTSP connection. Requests from ffmpeg name the relay's address; the
// camera redirects those to its own rtsps:// address, which ffmpeg would open without the
// certificate check. So each request is rewritten to name the camera, and the relay answers
// the camera's sign-in challenge itself (Basic or Digest, computed over the rewritten request),
// so ffmpeg is never given the access code. Once the camera starts sending interleaved video
// ($-framed), the rest passes through unchanged.
class RtspSession {
  constructor({ from, to, user, password, toServer, toClient }) {
    Object.assign(this, { from, to, user, password, toServer, toClient });
    this.inClient = Buffer.alloc(0);
    this.inServer = Buffer.alloc(0);
    this.challenge = null;
    this.pending = null;     // the last request sent, kept to resend once with sign-in
    this.retried = false;
    this.streaming = false;
  }

  fromClient(chunk) {
    this.inClient = Buffer.concat([this.inClient, chunk]);
    for (;;) {
      const b = this.inClient;
      if (!b.length) return;
      if (b[0] === 0x24) {                     // $ channel len16 data: RTCP from ffmpeg
        if (b.length < 4) return;
        const n = 4 + b.readUInt16BE(2);
        if (b.length < n) return;
        this.toServer(b.subarray(0, n)); this.inClient = b.subarray(n); continue;
      }
      const end = b.indexOf('\r\n\r\n');
      if (end < 0) { if (b.length > 65536) this.inClient = Buffer.alloc(0); return; }
      const head = b.subarray(0, end).toString('latin1');
      const len = Number((/\r\ncontent-length:\s*(\d+)/i.exec(head) || [])[1] || 0);
      if (b.length < end + 4 + len) return;
      const body = b.subarray(end + 4, end + 4 + len);
      this.inClient = b.subarray(end + 4 + len);
      this.send(this.rewrite(head), body);
    }
  }

  rewrite(head) {
    return head.split(this.from).join(this.to).split('\r\n').filter((l) => !/^authorization:/i.test(l)).join('\r\n');
  }

  send(head, body) {
    this.pending = { head, body };
    this.retried = false;
    this.toServer(Buffer.concat([Buffer.from(this.withAuth(head) + '\r\n\r\n', 'latin1'), body]));
  }

  withAuth(head) {
    const c = this.challenge;
    if (!c) return head;
    const [method, uri] = head.split(' ');
    let value;
    if (c.scheme === 'basic') value = 'Basic ' + Buffer.from(`${this.user}:${this.password}`).toString('base64');
    else {
      const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
      const ha1 = md5(`${this.user}:${c.realm}:${this.password}`);
      const ha2 = md5(`${method}:${uri}`);
      if (/auth/.test(c.qop || '')) {
        this.nc = (this.nc || 0) + 1;
        const nc = this.nc.toString(16).padStart(8, '0');
        const cnonce = crypto.randomBytes(8).toString('hex');
        value = `Digest username="${this.user}", realm="${c.realm}", nonce="${c.nonce}", uri="${uri}", qop=auth, nc=${nc}, cnonce="${cnonce}", response="${md5(`${ha1}:${c.nonce}:${nc}:${cnonce}:auth:${ha2}`)}"${c.opaque ? `, opaque="${c.opaque}"` : ''}`;
      } else {
        value = `Digest username="${this.user}", realm="${c.realm}", nonce="${c.nonce}", uri="${uri}", response="${md5(`${ha1}:${c.nonce}:${ha2}`)}"${c.opaque ? `, opaque="${c.opaque}"` : ''}`;
      }
    }
    return head + `\r\nAuthorization: ${value}`;
  }

  fromServer(chunk) {
    if (this.streaming) { this.toClient(chunk); return; }
    this.inServer = Buffer.concat([this.inServer, chunk]);
    for (;;) {
      const b = this.inServer;
      if (!b.length) return;
      if (b[0] === 0x24) { this.streaming = true; this.inServer = Buffer.alloc(0); this.toClient(b); return; }
      const end = b.indexOf('\r\n\r\n');
      if (end < 0) { if (b.length > 262144) { this.streaming = true; this.inServer = Buffer.alloc(0); this.toClient(b); } return; }
      const head = b.subarray(0, end).toString('latin1');
      const len = Number((/\r\ncontent-length:\s*(\d+)/i.exec(head) || [])[1] || 0);
      if (b.length < end + 4 + len) return;
      const whole = b.subarray(0, end + 4 + len);
      this.inServer = b.subarray(end + 4 + len);
      if (/^RTSP\/1\.\d 401/.test(head) && this.pending && !this.retried) {
        const challenge = parseChallenge(head);
        if (challenge) {
          this.challenge = challenge;
          this.retried = true;
          const { head: h, body } = this.pending;
          this.toServer(Buffer.concat([Buffer.from(this.withAuth(h) + '\r\n\r\n', 'latin1'), body]));
          continue;   // the 401 is answered here, not passed to ffmpeg
        }
      }
      this.toClient(whole);
    }
  }
}

function parseChallenge(head) {
  const lines = head.split('\r\n').filter((l) => /^www-authenticate:/i.test(l)).map((l) => l.replace(/^www-authenticate:\s*/i, ''));
  const digest = lines.find((l) => /^digest /i.test(l));
  if (digest) {
    const get = (k) => (new RegExp(`${k}="?([^",]*)"?`, 'i').exec(digest) || [])[1];
    return { scheme: 'digest', realm: get('realm') || '', nonce: get('nonce') || '', qop: get('qop') || '', opaque: get('opaque') || '' };
  }
  if (lines.some((l) => /^basic/i.test(l))) return { scheme: 'basic' };
  return null;
}

class RtspCamera extends EventEmitter {
  // streamPath: X1 printers serve /streaming/live/1. H2 firmware answers that with a redirect to
  // /1 on its own address, which would skip the checked relay, so /1 is asked for directly.
  constructor({ host, port = 322, accessCode, verifyPeer, ffmpeg, fps = 5, width = 1280, timeout = 15000, streamPath = '/streaming/live/1', spawnProcess = spawn }) {
    super();
    Object.assign(this, { host, port, accessCode, verifyPeer, ffmpeg, fps, width, timeout, streamPath, spawnProcess });
    this.stopped = false;
    this.sockets = new Set();
  }

  fail(error) {
    if (this.stopped) return;
    this.stop();
    this.emit('error', error);
  }

  start() {
    this.relay = net.createServer((local) => {
      this.sockets.add(local);
      const remote = tls.connect({ host: this.host, port: this.port, rejectUnauthorized: false, checkServerIdentity: () => undefined });
      this.sockets.add(remote);
      local.pause();
      remote.on('secureConnect', () => {
        try { if (this.verifyPeer) this.verifyPeer(remote.getPeerCertificate()); } catch (e) { local.destroy(); remote.destroy(); return this.fail(e); }
        const session = new RtspSession({ from: `rtsp://127.0.0.1:${this.relay.address().port}`, to: `rtsps://${this.host}`,
          user: 'bblp', password: this.accessCode, toServer: (b) => remote.write(b), toClient: (b) => local.write(b) });
        local.on('data', (b) => session.fromClient(b));
        remote.on('data', (b) => session.fromServer(b));
        local.resume();
      });
      const close = () => { local.destroy(); remote.destroy(); this.sockets.delete(local); this.sockets.delete(remote); };
      remote.on('error', (e) => { close(); this.fail(new Error('The camera stream could not be reached: ' + e.message)); });
      local.on('error', close);
      remote.on('close', close);
      local.on('close', close);
    });
    this.relay.on('error', (e) => this.fail(e));
    this.relay.listen(0, '127.0.0.1', () => {
      if (this.stopped) return;
      const port = this.relay.address().port;
      // No credentials here: the relay signs in, so the access code is not on a command line.
      const url = `rtsp://127.0.0.1:${port}${this.streamPath}`;
      const args = ['-hide_banner', '-loglevel', 'error', '-rtsp_transport', 'tcp', '-i', url, '-an',
        '-vf', `fps=${this.fps},scale='min(${this.width},iw)':-2`, '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '6', 'pipe:1'];
      const proc = this.spawnProcess(this.ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      this.proc = proc;
      const split = new JpegSplitter();
      let got = false; let errText = '';
      const watchdog = setTimeout(() => { if (!got) this.fail(new Error('The camera did not send video. On the printer, turn on LAN Only Liveview.')); }, this.timeout);
      proc.stdout.on('data', (chunk) => {
        for (const pic of split.push(chunk)) { got = true; this.emit('frame', pic); }
      });
      proc.stderr.on('data', (c) => { errText = (errText + c.toString('utf8')).slice(-600); });
      proc.on('error', (e) => { clearTimeout(watchdog); this.fail(new Error('The video helper could not start: ' + e.message)); });
      proc.on('close', (code) => {
        clearTimeout(watchdog);
        if (this.stopped) return;
        const why = /401|Unauthorized/i.test(errText) ? 'The printer refused the access code for the camera.'
          : /404|Not Found/i.test(errText) ? 'The printer has no camera stream. Turn on LAN Only Liveview on the printer.'
            : got ? 'The camera stream ended.' : 'The camera stream could not be read.';
        this.fail(new Error(why + (code ? ` (video helper exit ${code})` : '')));
      });
    });
  }

  stop() {
    this.stopped = true;
    try { this.proc?.kill(); } catch { /* already gone */ }
    for (const s of this.sockets) s.destroy();
    this.sockets.clear();
    try { this.relay?.close(); } catch { /* already closed */ }
  }
}

module.exports = { RtspCamera, RtspSession, JpegSplitter, findFfmpeg, parseChallenge };

'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// The chamber camera of a Bambu Lab printer on the local network.
// P1 and A1 printers send JPEG pictures over TLS on port 6000: an 80-byte sign-in, then each
// picture as a 16-byte header (its length first, little-endian) and the JPEG itself.
// X1 and H2 printers send video over RTSPS on port 322 instead, which this app does not show.
const tls = require('node:tls');
const { EventEmitter } = require('node:events');

const MAX_PICTURE = 8 * 1024 * 1024;

// Which way a printer sends its camera, from the first characters of its serial number.
const RTSP_PREFIXES = ['00M', '00W', '03W', '094'];
function cameraKind(serial) {
  const s = String(serial || '').toUpperCase();
  return RTSP_PREFIXES.some((p) => s.startsWith(p)) ? 'rtsp' : 'jpeg';
}
// The video address an X1 printer offers when LAN Only Liveview is on. The access code is the
// password; it is not put in the address.
const rtspAddress = (host) => `rtsps://${host}:322/streaming/live/1`;

function signIn(accessCode) {
  const b = Buffer.alloc(80);
  b.writeUInt32LE(0x40, 0);
  b.writeUInt32LE(0x3000, 4);
  Buffer.from('bblp').copy(b, 16);
  Buffer.from(String(accessCode)).subarray(0, 32).copy(b, 48);
  return b;
}

// The width and height in a JPEG's frame header, or null.
function jpegSize(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

// Splits the stream into pictures. Throws when a header or picture is not what a camera sends.
class PictureReader {
  constructor() { this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      if (this.buf.length < 16) break;
      const size = this.buf.readUInt32LE(0);
      if (size < 4 || size > MAX_PICTURE) throw new Error('The camera sent something that is not a picture.');
      if (this.buf.length < 16 + size) break;
      const pic = this.buf.subarray(16, 16 + size);
      this.buf = this.buf.subarray(16 + size);
      if (pic[0] !== 0xFF || pic[1] !== 0xD8) throw new Error('The camera sent something that is not a picture.');
      out.push(Buffer.from(pic));
    }
    return out;
  }
}

class CameraStream extends EventEmitter {
  constructor({ host, port = 6000, accessCode, verifyPeer, timeout = 10000 }) {
    super();
    this.opts = { host, port, accessCode, verifyPeer, timeout };
    this.sock = null;
    this.stopped = false;
  }
  start() {
    const o = this.opts;
    const reader = new PictureReader();
    let got = false;
    const sock = tls.connect({ host: o.host, port: o.port, rejectUnauthorized: false, checkServerIdentity: () => undefined, timeout: o.timeout });
    this.sock = sock;
    const fail = (e) => { if (this.stopped) return; this.stopped = true; sock.destroy(); this.emit('error', e); };
    sock.on('secureConnect', () => {
      if (this.stopped || sock.destroyed) return;
      try { if (o.verifyPeer) o.verifyPeer(sock.getPeerCertificate()); } catch (e) { return fail(e); }
      sock.write(signIn(o.accessCode));
    });
    sock.on('timeout', () => fail(new Error(got ? 'The camera stopped sending pictures.' : 'The camera did not answer. Check that the printer is on and on this network.')));
    sock.on('data', (chunk) => {
      if (this.stopped) return;
      let pics;
      try { pics = reader.push(chunk); } catch (e) { return fail(e); }
      for (const p of pics) { got = true; this.emit('frame', p); }
    });
    sock.on('error', (e) => fail(new Error(e.code === 'ECONNREFUSED' ? 'The printer refused the camera connection.' : `The camera connection failed: ${e.message}`)));
    sock.on('close', () => {
      if (this.stopped) return;
      this.stopped = true;
      this.emit('error', new Error(got ? 'The camera connection closed.' : 'The printer closed the camera connection. Check the access code, and on newer firmware turn on LAN Only Liveview.'));
    });
    return this;
  }
  stop() { this.stopped = true; if (this.sock) this.sock.destroy(); }
}

module.exports = { CameraStream, PictureReader, cameraKind, rtspAddress, jpegSize, signIn };

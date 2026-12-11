'use strict';
// Minimal MQTT 3.1.1 client over TLS: connect, subscribe and publish at QoS 0, keep-alive.
// SPDX-License-Identifier: AGPL-3.0-only
const tls = require('node:tls');
const { EventEmitter } = require('node:events');

function encodeLength(n) {
  const out = [];
  do { let b = n % 128; n = Math.floor(n / 128); if (n > 0) b |= 0x80; out.push(b); } while (n > 0);
  return Buffer.from(out);
}
function str(s) { const b = Buffer.from(s, 'utf8'); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); }
function packet(type, flags, body) { return Buffer.concat([Buffer.from([(type << 4) | flags]), encodeLength(body.length), body]); }

function connectPacket({ clientId, username, password, keepalive }) {
  const header = Buffer.concat([str('MQTT'), Buffer.from([4, 0xC2])]); // level 4, user+pass+clean session
  const ka = Buffer.alloc(2); ka.writeUInt16BE(keepalive);
  return packet(1, 0, Buffer.concat([header, ka, str(clientId), str(username), str(password)]));
}
function subscribePacket(id, topic) { const pid = Buffer.alloc(2); pid.writeUInt16BE(id); return packet(8, 2, Buffer.concat([pid, str(topic), Buffer.from([0])])); }
function publishPacket(topic, payload) { return packet(3, 0, Buffer.concat([str(topic), Buffer.from(payload)])); }

// Splits a byte stream into whole MQTT packets.
class PacketReader {
  constructor() { this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    const out = [];
    for (;;) {
      if (this.buf.length < 2) break;
      let len = 0, mult = 1, i = 1, done = false;
      for (; i < 5 && i < this.buf.length; i++) {
        const b = this.buf[i]; len += (b & 0x7f) * mult; mult *= 128;
        if (!(b & 0x80)) { done = true; i++; break; }
      }
      if (!done) { if (i >= 5) throw new Error('bad MQTT length'); break; }
      if (this.buf.length < i + len) break;
      out.push({ type: this.buf[0] >> 4, flags: this.buf[0] & 0x0f, body: this.buf.subarray(i, i + len) });
      this.buf = this.buf.subarray(i + len);
    }
    return out;
  }
}

class MqttClient extends EventEmitter {
  constructor(opts) {
    super();
    this.opts = { port: 8883, keepalive: 30, clientId: 'bsg-' + Math.random().toString(16).slice(2, 10), ...opts };
    this.reader = new PacketReader();
    this.nextId = 1;
    this.connected = false;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const o = this.opts;
      const sock = tls.connect({ host: o.host, port: o.port, servername: o.servername, rejectUnauthorized: false, checkServerIdentity: () => undefined, timeout: 10000 });
      this.sock = sock;
      let settled = false;
      const fail = (e) => { if (!settled) { settled = true; reject(e); } else this.emit('error', e); };
      sock.once('secureConnect', () => {
        try { if (o.verifyPeer) o.verifyPeer(sock.getPeerCertificate()); } catch (e) { sock.destroy(); return fail(e); }
        sock.write(connectPacket(o));
      });
      sock.on('timeout', () => { sock.destroy(new Error('Printer did not answer in time')); });
      sock.on('error', fail);
      sock.on('close', () => { this.connected = false; clearInterval(this.ping); this.emit('close'); });
      sock.on('data', (chunk) => {
        let pkts;
        try { pkts = this.reader.push(chunk); } catch (e) { sock.destroy(e); return; }
        for (const p of pkts) {
          if (p.type === 2) { // CONNACK
            const rc = p.body[1];
            if (rc !== 0) { const e = new Error(rc === 4 || rc === 5 ? 'The printer refused the access code' : `Printer refused the connection (code ${rc})`); e.code = rc; sock.destroy(); return fail(e); }
            this.connected = true; settled = true;
            sock.setTimeout(0);
            this.ping = setInterval(() => sock.write(Buffer.from([0xC0, 0])), o.keepalive * 1000 * 0.8);
            resolve();
          } else if (p.type === 3) { // PUBLISH (QoS 0 only)
            const tl = p.body.readUInt16BE(0);
            const topic = p.body.subarray(2, 2 + tl).toString('utf8');
            const qos = (p.flags >> 1) & 3;
            const start = 2 + tl + (qos > 0 ? 2 : 0);
            this.emit('message', topic, p.body.subarray(start));
          } else if (p.type === 9) { this.emit('suback'); }
        }
      });
    });
  }
  subscribe(topic) { this.sock.write(subscribePacket(this.nextId++, topic)); }
  publish(topic, payload) { if (!this.connected) throw new Error('Not connected to the printer'); this.sock.write(publishPacket(topic, payload)); }
  end() { clearInterval(this.ping); if (this.sock && !this.sock.destroyed) { try { this.sock.write(Buffer.from([0xE0, 0])); } catch { /* closing anyway */ } this.sock.end(); } }
}

module.exports = { MqttClient, PacketReader, encodeLength, connectPacket, publishPacket, subscribePacket };

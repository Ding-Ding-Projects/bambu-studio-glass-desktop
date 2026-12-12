'use strict';
// A fake Bambu printer for tests and screenshots: MQTT broker, FTPS server and camera over TLS.
const tls = require('node:tls');
const fs = require('node:fs');
const path = require('node:path');
const { PacketReader, encodeLength } = require('../printer/mqtt.cjs');

const SERIAL = '01S00TESTSERIAL';
const CODE = '12345678';
const key = fs.readFileSync(path.join(__dirname, 'fixtures', 'test-printer.key'));
const cert = fs.readFileSync(path.join(__dirname, 'fixtures', 'test-printer.crt'));

function str(s) { const b = Buffer.from(s); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); }

function fakeBroker({ onConnect } = {}) {
  const state = { requests: [] };
  const server = tls.createServer({ key, cert }, (sock) => {
    const reader = new PacketReader();
    sock.on('error', () => {});
    sock.on('data', (chunk) => {
      for (const p of reader.push(chunk)) {
        if (p.type === 1) {
          if (onConnect) { onConnect(sock); continue; }
          const b = p.body; let i = 10;
          const read = () => { const l = b.readUInt16BE(i); const s = b.subarray(i + 2, i + 2 + l).toString(); i += 2 + l; return s; };
          read(); const user = read(); const pass = read();
          const ok = user === 'bblp' && pass === CODE;
          sock.write(Buffer.from([0x20, 2, 0, ok ? 0 : 5]));
          if (!ok) sock.end();
        } else if (p.type === 8) {
          sock.write(Buffer.from([0x90, 3, p.body[0], p.body[1], 0]));
        } else if (p.type === 3) {
          const tl = p.body.readUInt16BE(0);
          const topic = p.body.subarray(2, 2 + tl).toString();
          const msg = JSON.parse(p.body.subarray(2 + tl).toString());
          state.requests.push({ topic, msg });
          if (msg.pushing) {
            const body = Buffer.concat([str(`device/${SERIAL}/report`), Buffer.from(JSON.stringify((process.env.FAKE_PRINTER_REPORT ? JSON.parse(process.env.FAKE_PRINTER_REPORT) : { print: { gcode_state: 'IDLE', nozzle_temper: 25.5, bed_temper: 24, mc_percent: 0 } })))]);
            sock.write(Buffer.concat([Buffer.from([0x30]), encodeLength(body.length), body]));
          }
        } else if (p.type === 12) sock.write(Buffer.from([0xD0, 0]));
      }
    });
  });
  return { server, state };
}

function fakeFtps(storeDir) {
  const data = tls.createServer({ key, cert });
  const server = tls.createServer({ key, cert }, (sock) => {
    sock.on('error', () => {});
    sock.write('220 fake printer\r\n');
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString();
      let idx;
      while ((idx = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
        const [cmd, ...rest] = line.split(' '); const arg = rest.join(' ');
        if (cmd === 'USER') sock.write('331 pass\r\n');
        else if (cmd === 'PASS') sock.write(arg === CODE ? '230 ok\r\n' : '530 no\r\n');
        else if (['PBSZ', 'PROT', 'TYPE'].includes(cmd)) sock.write('200 ok\r\n');
        else if (cmd === 'PASV') { const p = data.address().port; sock.write(`227 Entering Passive Mode (127,0,0,1,${p >> 8},${p & 255})\r\n`); }
        else if (cmd === 'STOR') {
          data.once('secureConnection', (ds) => {
            const chunks = []; ds.on('data', (c) => chunks.push(c));
            ds.on('end', () => { fs.writeFileSync(path.join(storeDir, arg), Buffer.concat(chunks)); ds.end(); sock.write('226 done\r\n'); });
          });
          sock.write('150 go\r\n');
        } else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
      }
    });
  });
  return { server, data };
}

// The camera of a P1 or A1 printer: after the 80-byte sign-in it sends the pictures in turn.
function fakeCamera(pictures, every = 250) {
  const state = { signIns: 0, refused: 0 };
  const server = tls.createServer({ key, cert }, (sock) => {
    let buf = Buffer.alloc(0); let timer = null;
    sock.on('error', () => {});
    sock.on('close', () => clearInterval(timer));
    sock.on('data', (d) => {
      if (timer) return;
      buf = Buffer.concat([buf, d]);
      if (buf.length < 80) return;
      const user = buf.subarray(16, 48).toString().replace(/\0+$/, '');
      const code = buf.subarray(48, 80).toString().replace(/\0+$/, '');
      if (buf.readUInt32LE(0) !== 0x40 || user !== 'bblp' || code !== CODE) { state.refused++; sock.end(); return; }
      state.signIns++;
      let n = 0;
      const send = () => {
        const pic = pictures[n++ % pictures.length];
        const head = Buffer.alloc(16); head.writeUInt32LE(pic.length, 0);
        sock.write(Buffer.concat([head, pic]));
      };
      send(); timer = setInterval(send, every);
    });
  });
  return { server, state };
}

const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

module.exports = { SERIAL, CODE, fakeBroker, fakeFtps, fakeCamera, listen };

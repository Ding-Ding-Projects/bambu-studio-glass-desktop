// A minimal implicit-FTPS client for uploading a print file to a Bambu Lab printer over its LAN
// link: TLS from the first byte on port 990, user `bblp`, the LAN access code as the password,
// passive mode, and a protected data channel that reuses the control channel's TLS session
// (the printer refuses a data connection that does not).

import { createReadStream } from 'node:fs';
import tls from 'node:tls';

const REPLY_TIMEOUT_MS = 20000;

class Control {
  constructor(socket) {
    this.socket = socket;
    this.buffer = '';
    this.waiters = [];
    this.replies = [];
    this.closed = null;
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => { this.buffer += chunk; this.parse(); });
    socket.on('error', (err) => this.fail(err));
    socket.on('close', () => this.fail(new Error('The printer closed the FTPS connection')));
  }

  parse() {
    // A reply ends with a line "NNN text"; multi-line replies start with "NNN-".
    for (;;) {
      const lines = this.buffer.split('\r\n');
      if (lines.length < 2) return;
      let end = -1;
      const first = lines[0].slice(0, 3);
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i]) && (i === 0 || lines[i].startsWith(first))) { end = i; break; }
      }
      if (end < 0) return;
      const text = lines.slice(0, end + 1).join('\n');
      this.buffer = lines.slice(end + 1).join('\r\n');
      const reply = { code: Number(text.slice(0, 3)), text };
      const waiter = this.waiters.shift();
      if (waiter) waiter.resolve(reply);
      else this.replies.push(reply);
    }
  }

  fail(err) {
    if (this.closed) return;
    this.closed = err;
    for (const w of this.waiters.splice(0)) w.reject(err);
  }

  next() {
    if (this.replies.length) return Promise.resolve(this.replies.shift());
    if (this.closed) return Promise.reject(this.closed);
    return new Promise((resolve, reject) => {
      const waiter = { resolve: (r) => { clearTimeout(timer); resolve(r); }, reject: (e) => { clearTimeout(timer); reject(e); } };
      const timer = setTimeout(() => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new Error('The printer did not answer in time'));
      }, REPLY_TIMEOUT_MS);
      this.waiters.push(waiter);
    });
  }

  async send(command, expect) {
    this.socket.write(command + '\r\n');
    const reply = await this.next();
    if (expect && !expect.includes(Math.floor(reply.code / 100))) {
      const shown = command.startsWith('PASS ') ? 'PASS ***' : command;
      throw new Error(`${shown}: ${reply.text}`);
    }
    return reply;
  }
}

function connectTls(options) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ rejectUnauthorized: false, ...options }, () => resolve(socket));
    socket.once('error', reject);
  });
}

export function parsePassive(text, fallbackHost) {
  const m = /\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/.exec(text);
  if (!m) throw new Error(`Unexpected passive reply: ${text}`);
  const host = `${m[1]}.${m[2]}.${m[3]}.${m[4]}`;
  // Some firmware answers 0.0.0.0; the control address is the right one then.
  return { host: host === '0.0.0.0' ? fallbackHost : host, port: Number(m[5]) * 256 + Number(m[6]) };
}

// Uploads `file` to `remoteName` at the root of the printer's storage. Never logs the access code.
export async function uploadFile({ host, accessCode, port = 990, file, remoteName, onProgress }) {
  const socket = await connectTls({ host, port });
  const control = new Control(socket);
  try {
    const greeting = await control.next();
    if (greeting.code !== 220) throw new Error(`Unexpected greeting: ${greeting.text}`);
    await control.send('USER bblp', [3, 2]);
    await control.send(`PASS ${accessCode}`, [2]);
    await control.send('TYPE I', [2]);
    await control.send('PBSZ 0', [2]);
    await control.send('PROT P', [2]);
    const pasv = await control.send('PASV', [2]);
    const target = parsePassive(pasv.text, host);
    const data = await connectTls({ host: target.host, port: target.port, session: socket.getSession(), servername: undefined });
    socket.write(`STOR /${remoteName}\r\n`);
    const opening = await control.next();
    if (Math.floor(opening.code / 100) !== 1) { data.destroy(); throw new Error(`STOR: ${opening.text}`); }
    await new Promise((resolve, reject) => {
      let sent = 0;
      const read = createReadStream(file);
      read.on('data', (chunk) => { sent += chunk.length; if (onProgress) onProgress(sent); });
      read.on('error', reject);
      data.on('error', reject);
      read.pipe(data);
      data.on('finish', resolve);
    });
    data.end();
    const done = await control.next();
    if (Math.floor(done.code / 100) !== 2) throw new Error(`Upload: ${done.text}`);
    await control.send('QUIT').catch(() => {});
  } catch (err) {
    const message = String(err && err.message ? err.message : err);
    throw new Error(accessCode ? message.split(accessCode).join('***') : message);
  } finally {
    socket.destroy();
  }
}

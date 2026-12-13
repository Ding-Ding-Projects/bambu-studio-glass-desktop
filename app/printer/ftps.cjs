'use strict';
// Minimal implicit-TLS FTP upload (port 990) as used by Bambu printers in LAN mode.
// The data connection reuses the control connection's TLS session, which the printer requires.
// SPDX-License-Identifier: AGPL-3.0-only
const tls = require('node:tls');
const fs = require('node:fs');

class FtpsUploader {
  constructor(opts) { this.opts = { port: 990, user: 'bblp', ...opts }; this.lines = []; this.waiters = []; this.partial = ''; }

  _onData(chunk) {
    this.partial += chunk.toString('utf8');
    let idx;
    while ((idx = this.partial.indexOf('\n')) >= 0) {
      const line = this.partial.slice(0, idx).replace(/\r$/, '');
      this.partial = this.partial.slice(idx + 1);
      if (!/^\d{3} /.test(line)) continue;
      const response = { code: Number(line.slice(0, 3)), text: line };
      const waiter = this.waiters.shift();
      if (waiter) waiter.resolve(response);
      // The final reply can precede the data socket's close event. Keep exactly one reply.
      else if (this.uploading && !this.lines.length) this.lines.push(response);
    }
  }
  _reply() {
    if (this.lines.length) return Promise.resolve(this.lines.shift());
    if (this.closed) return Promise.reject(this.closed);
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }
  async _cmd(c, ok) {
    this.ctrl.write(c + '\r\n');
    const r = await this._reply();
    if (ok && !ok.includes(Math.floor(r.code / 100))) throw new Error(`Printer storage rejected the command (FTP ${r.code}).`);
    return r;
  }

  async connect() {
    const o = this.opts;
    this.ctrl = tls.connect({ host: o.host, port: o.port, servername: o.servername, rejectUnauthorized: false, checkServerIdentity: () => undefined, timeout: 15000 });
    this.ctrl.on('session', (s) => { this.session = s; });
    this.ctrl.on('data', (d) => this._onData(d));
    this.ctrl.on('timeout', () => this.ctrl.destroy(new Error('Printer storage did not answer in time')));
    const abort = (err) => {
      this.closed = this.closed || err;
      this.data?.destroy(this.closed);
      for (const w of this.waiters.splice(0)) w.reject(this.closed);
    };
    this.ctrl.on('error', abort);
    this.ctrl.on('close', () => abort(new Error('Printer storage closed the connection')));
    await new Promise((res, rej) => {
      this.ctrl.once('secureConnect', res);
      this.ctrl.once('error', rej);
      this.ctrl.once('close', () => rej(this.closed));
    });
    if (o.verifyPeer) {
      const peer = this.ctrl.getPeerCertificate();
      try { o.verifyPeer(peer); } catch (error) { this.ctrl.destroy(); throw error; }
      this.controlFingerprint = peer?.fingerprint256;
    }
    const hello = await this._reply();
    if (hello.code !== 220) throw new Error('Unexpected greeting from printer storage.');
    o.assertDestination?.();
    await this._cmd(`USER ${o.user}`, [2, 3]);
    o.assertDestination?.();
    const pass = await this._cmd(`PASS ${o.password}`);
    if (pass.code !== 230) throw new Error(pass.code === 530 ? 'The printer refused the access code' : 'Sign-in to printer storage failed.');
    await this._cmd('PBSZ 0', [2]);
    await this._cmd('PROT P', [2]);
    await this._cmd('TYPE I', [2]);
  }

  async upload(localPath, remoteName, onProgress) {
    if (/[\r\n]/.test(remoteName) || remoteName.includes('/') || remoteName.includes('\\')) throw new Error('Bad file name');
    if (!this.controlFingerprint) throw new Error('The printer storage control connection was not authenticated');
    const pasv = await this._cmd('PASV', [2]);
    const m = pasv.text.match(/(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/);
    if (!m) throw new Error('Could not read the printer storage data port.');
    const port = Number(m[5]) * 256 + Number(m[6]);
    const controlSession = this.session;
    const data = tls.connect({ host: this.opts.host, port, servername: this.opts.servername, session: controlSession, rejectUnauthorized: false, checkServerIdentity: () => undefined });
    this.data = data;
    data.setTimeout(15000, () => data.destroy(new Error('Printer data connection timed out')));
    const opened = new Promise((res, rej) => {
      data.once('secureConnect', () => {
        // A resumed session is bound to the already verified control peer. A
        // fresh handshake must present that same certificate before any file bytes.
        const resumedControl = controlSession && data.isSessionReused();
        if (resumedControl || data.getPeerCertificate()?.fingerprint256 === this.controlFingerprint) res();
        else rej(new Error('The printer data connection did not match the storage certificate'));
      });
      data.once('error', rej);
      data.once('close', () => rej(new Error('Printer data connection closed')));
    });
    this.uploading = true;
    let storeRequested = false;
    let storeRejected = false;
    try {
      // Both the transfer socket and the control channel must be ready before writing.
      this.opts.assertDestination?.();
      this.opts.beforeUpload?.();
      storeRequested = true;
      const accepted = this._cmd(`STOR ${remoteName}`).then((start) => {
        if (start.code !== 150 && start.code !== 125) {
          storeRejected = start.code >= 400;
          throw new Error(`Printer storage rejected the file (FTP ${start.code}).`);
        }
      });
      await Promise.all([opened, accepted]);
      this.opts.assertDestination?.();
      this.opts.beforeUpload?.();
      // Large uploads may take longer than the control timeout. Watch data activity instead.
      this.ctrl.setTimeout(0);
      const total = fs.statSync(localPath).size;
      let sent = 0;
      if (data.destroyed) throw new Error('Printer data connection closed');
      await new Promise((res, rej) => {
        const rs = fs.createReadStream(localPath);
        rs.on('data', (c) => { sent += c.length; if (onProgress) onProgress(sent, total); });
        rs.on('error', rej);
        data.on('error', rej);
        data.on('close', () => {
          rs.destroy();
          if (!data.writableFinished || sent !== total) rej(new Error('Printer data connection closed before upload finished'));
          else res();
        });
        rs.pipe(data);
      });
      this.ctrl.setTimeout(15000);
      const done = await this._reply();
      if (done.code !== 226) throw new Error(`Upload did not finish (FTP ${done.code}).`);
      return { bytes: sent };
    } catch (error) {
      this.ctrl.destroy();
      if (storeRequested && !storeRejected) {
        throw Object.assign(new Error('Upload completion is unknown. Check printer storage before sending again.'), { code: 'upload-uncertain' });
      }
      throw error;
    } finally {
      this.ctrl.setTimeout(15000);
      this.uploading = false;
      this.data = null;
      data.destroy();
    }
  }

  async close() { if (this.closed || !this.ctrl || this.ctrl.destroyed) return; try { await this._cmd('QUIT'); } catch { /* closing anyway */ } this.ctrl.end(); }
}

module.exports = { FtpsUploader };

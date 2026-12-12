'use strict';
// Runs bsg-cloud (the C++ host for Bambu's plugin) and talks to it one line at a time.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

function findCloudHost(resourcesPath) {
  const exe = process.platform === 'win32' ? 'bsg-cloud.exe' : 'bsg-cloud';
  const candidates = [process.env.BSG_CLOUD, resourcesPath && path.join(resourcesPath, 'engine', exe), path.join(__dirname, '..', 'resources', 'engine', exe), path.join(__dirname, '..', '..', 'build', exe), path.join(__dirname, '..', '..', 'build', 'Release', exe)].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}

class CloudHost {
  constructor(exe) { this.exe = exe; this.queue = []; this.buf = ''; }
  start() {
    return new Promise((resolve, reject) => {
      this.proc = spawn(this.exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      this.proc.on('error', reject);
      this.proc.on('exit', () => { reject(new Error('The plugin host stopped before it was ready')); for (const q of this.queue.splice(0)) q.reject(new Error('The plugin host stopped')); this.proc = null; });
      this.proc.stdout.on('data', (d) => {
        this.buf += d.toString('utf8');
        let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
          if (!line) continue;
          let msg; try { msg = JSON.parse(line); } catch { continue; }
          if (msg.cmd === 'hello') { resolve(msg); continue; }
          const q = this.queue.shift(); if (q) q.resolve(msg);
        }
      });
    });
  }
  call(cmd, arg = '') {
    if (!this.proc) return Promise.reject(new Error('The plugin host is not running'));
    if (/[\r\n]/.test(arg)) return Promise.reject(new Error('Bad argument'));
    return new Promise((resolve, reject) => { this.queue.push({ resolve, reject }); this.proc.stdin.write(arg ? `${cmd} ${arg}\n` : `${cmd}\n`); });
  }
  stop() {
    const proc = this.proc;
    if (!proc?.pid || proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      const timeout = setTimeout(() => proc.kill(), 2000);
      proc.once('close', () => { clearTimeout(timeout); resolve(); });
      proc.stdin.once('error', () => {});
      if (!proc.stdin.destroyed) proc.stdin.end('quit\n');
    });
  }
}

module.exports = { CloudHost, findCloudHost };

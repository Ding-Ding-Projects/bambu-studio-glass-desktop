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

class CloudHostStopError extends Error {}

class CloudHost {
  constructor(exe, { spawnProcess = spawn, greetingMs = 10000, callMs = 15000, stopMs = 2000 } = {}) {
    this.exe = exe;
    this.spawnProcess = spawnProcess;
    this.greetingMs = greetingMs;
    this.callMs = callMs;
    this.stopMs = stopMs;
    this.queue = [];
    this.buf = '';
    this.ready = false;
    // Progress lines the host writes while a long call runs ({"event": ...}); never a reply.
    this.onEvent = null;
  }

  start() {
    if (this.proc) return Promise.reject(new Error('The plugin host has already started'));
    return new Promise((resolve, reject) => {
      const proc = this.spawnProcess(this.exe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      this.proc = proc;
      this.buf = '';
      this.stopping = null;
      const settle = (error, hello) => {
        if (this.finishGreeting !== settle) return;
        this.finishGreeting = null;
        clearTimeout(timer);
        if (error) reject(error);
        else { this.ready = true; resolve(hello); }
      };
      this.finishGreeting = settle;
      const timer = setTimeout(() => this.abort(new Error('The plugin host did not become ready in time. Retry the plugin setup.')), this.greetingMs);
      proc.on('error', (error) => this.failPending(error));
      proc.stdin.on('error', (error) => this.abort(error));
      proc.once('close', () => {
        if (this.proc !== proc) return;
        this.proc = null;
        this.failPending(new Error('The plugin host stopped'));
      });
      proc.stdout.on('data', (chunk) => {
        if (this.proc !== proc || this.stopping) return;
        this.buf += chunk.toString('utf8');
        let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).trim();
          this.buf = this.buf.slice(i + 1);
          if (!line) continue;
          let msg;
          try { msg = JSON.parse(line); } catch { continue; }
          if (msg?.cmd === 'hello') { settle(null, msg); continue; }
          if (typeof msg?.event === 'string') {
            const head = this.queue[0];
            if (head) this.arm(head);   // a long call that reports progress is still alive
            try { this.onEvent?.(msg); } catch { /* a listener failure never breaks the stream */ }
            continue;
          }
          const request = this.queue.shift();
          if (request) { clearTimeout(request.timer); request.resolve(msg); }
          if (this.queue[0]) this.arm(this.queue[0]);
        }
      });
    });
  }

  failPending(error) {
    this.ready = false;
    this.finishGreeting?.(error);
    for (const request of this.queue.splice(0)) {
      clearTimeout(request.timer);
      request.reject(error);
    }
  }

  abort(error) {
    // Once one request times out, a late reply cannot safely be matched to the
    // next request on this stream. Stop the host and reject the entire queue.
    this.failPending(error);
    this.stop().catch(() => {});
  }

  // The host answers one command at a time, so a request's timer runs only while it is the
  // one being answered: a quick status check queued behind a long print never times out early.
  arm(request) {
    clearTimeout(request.timer);
    request.timer = setTimeout(() => this.abort(new Error(`The plugin host did not answer "${request.cmd}" in time. Retry the plugin setup.`)), request.ms);
  }

  call(cmd, arg = '', { timeoutMs } = {}) {
    if (!this.ready || !this.proc) return Promise.reject(new Error('The plugin host is not running'));
    if (/[\r\n]/.test(arg)) return Promise.reject(new Error('Bad argument'));
    return new Promise((resolve, reject) => {
      const request = { resolve, reject, timer: null, cmd, ms: timeoutMs > 0 ? timeoutMs : this.callMs };
      this.queue.push(request);
      if (this.queue[0] === request) this.arm(request);
      try { this.proc.stdin.write(arg ? `${cmd} ${arg}\n` : `${cmd}\n`); } catch (error) { this.abort(error); }
    });
  }

  stop() {
    const proc = this.proc;
    if (!proc?.pid || proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
    if (this.stopping) return this.stopping;
    this.failPending(new Error('The plugin host is stopping'));
    this.stopping = new Promise((resolve, reject) => {
      const exited = () => { clearTimeout(force); clearTimeout(deadline); resolve(); };
      const force = setTimeout(() => proc.kill('SIGKILL'), this.stopMs);
      const deadline = setTimeout(() => {
        proc.off('exit', exited);
        reject(new CloudHostStopError('The plugin host did not stop. Close Bambu Studio Glass before retrying.'));
      }, this.stopMs * 2);
      proc.once('exit', exited);
      if (!proc.stdin.destroyed) proc.stdin.end('quit\n');
    });
    return this.stopping;
  }
}

module.exports = { CloudHost, CloudHostStopError, findCloudHost };

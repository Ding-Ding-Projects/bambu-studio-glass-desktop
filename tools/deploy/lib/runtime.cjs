'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { spawn } = require('node:child_process');
const { X509Certificate } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { check, lan, cloud,virtual } = require('./plan.cjs');
const {isIPv4} = require('node:net');

const addresses = () => Object.values(os.networkInterfaces()).flat().filter(i => !i.internal && lan(i.address)).map(i => i.address);
const urlFor = p => cloud(p.target) ? 'https://' + p.domain + '/' : 'https://' + p.ip + ':' + p.port + '/';
function envFor(extra = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(?:COMPOSE_|DOCKER_(?:HOST|CONTEXT|CERT_PATH|TLS|TLS_VERIFY|API_VERSION)|GLASS_|BSG_|AWS_|NODE_OPTIONS|ELECTRON_RUN_AS_NODE)/i.test(key)) env[key] = value;
  }
  return {...env, AWS_PAGER:'', AWS_CLI_AUTO_PROMPT:'off', ...extra};
}
function run(file, args, options = {}) {
  const {cwd, input, env, signal, timeout = 120000} = options;
  return new Promise((resolve, reject) => {
    const child = spawn(file,args,{cwd,signal,timeout,env:envFor(env),windowsHide:true,shell:false});
    const label = path.basename(file) + ' ' + (args[0] || '');
    const chunks = [];
    let total = 0;
    child.on('error', e => reject(Error(label + ': ' + (e.code || 'could not start'))));
    child.stdout.on('data', data => {
      total += data.length;
      if (total > 8 * 1024 * 1024) child.kill();
      else chunks.push(data);
    });
    // Authentication and provider diagnostics may contain sensitive values.
    child.stderr.resume();
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    child.on('close', (code, reason) => {
      if (code !== 0 || total > 8 * 1024 * 1024) reject(Error(label + ' stopped (' + (code ?? reason) + ').'));
      else resolve(Buffer.concat(chunks).toString('utf8').trim());
    });
  });
}
function verify(p, signal, endpoint = 'glass', get = https.get) {
  const login = ['login','owner'].includes(endpoint);
  const tailnet = endpoint === 'tailnet';
  check(login || tailnet || endpoint === 'glass','Unknown health endpoint.');
  if (login || tailnet || virtual(p.target))
    check(virtual(p.target) && p.pin && p.port === 8080,'Verify the appliance certificate first.');
  const privatePeer = isIPv4(p.ip) && /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(p.ip);
  check(tailnet ? privatePeer : cloud(p.target) || lan(p.ip), 'No private endpoint.');
  const base = login ? 'https://' + p.ip + ':8099/' : urlFor(p);
  const url = new URL(login ? endpoint === 'owner' ? '/' : '/health' : '/healthz',base);
  return new Promise((resolve, reject) => {
    const pinned = !!p.pin && !cloud(p.target);
    // A self-signed certificate is accepted only if its DER hash matches the
    // one obtained over the managed engine connection. Never change the browser.
    const req = get(url, {agent:false, signal, rejectUnauthorized: !pinned, timeout:4000}, res => {
      if (pinned && res.socket?.getPeerCertificate()?.fingerprint256 !== p.pin) {
        res.destroy(); return reject(Error('The TLS certificate changed.'));
      }
      let body = '';
      res.on('data', b => { body += b; if (body.length > 8192) req.destroy(Error('Unexpected health response.')); });
      res.on('error', reject);
      res.on('end', () => {
        try {
          if (endpoint === 'owner') check([401,403].includes(res.statusCode),'The sign-in service did not enforce owner access.');
          else if (endpoint === 'login') check(res.statusCode === 200 && body.trim() === 'ok','Network sign-in is not ready.');
          else check(res.statusCode === 200 && JSON.parse(body).status === 'ok','Glass is not ready.');
          resolve(base);
        } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(Error('Health check timed out.')));
    req.on('error', reject);
  });
}
async function waitFor(fn, signal, attempts = 40, delay = 2500) {
  for (let i = 0; i < attempts; i++) {
    signal?.throwIfAborted();
    try { return await fn(); } catch (err) { if (i === attempts - 1) throw err; }
    await sleep(delay,undefined,{signal});
  }
}
function store(file) {
  return {
    list() {
      if (!fs.existsSync(file)) return [];
      const rows = JSON.parse(fs.readFileSync(file,'utf8'));
      check(Array.isArray(rows) && rows.every(row => /^glass-[a-f0-9]{24}$/.test(row.id)), 'Invalid instance inventory.');
      return rows;
    },
    save(record, remove = false) {
      const rows = this.list().filter(row => row.id !== record.id);
      if (!remove) rows.push(record);
      const tmp = file + '.new';
      fs.writeFileSync(tmp, JSON.stringify(rows,null,2), {mode:0o600});
      fs.renameSync(tmp,file);
    }
  };
}
const pin = cert => new X509Certificate(cert).fingerprint256;
module.exports = {run,envFor,addresses,verify,waitFor,store,pin,urlFor};

'use strict';
// Finds a saved printer again after its network address changed, the way Bambu Studio keeps
// a printer by its serial and not by its address. Two ways, both without the access code:
//
// 1. SSDP notices (see discovery.cjs). Printers announce their serial and address every few
//    seconds, so a printer that moved is usually heard at once.
// 2. A sweep of nearby addresses for the printer's MQTT port. Each answer is read only up to
//    the TLS certificate, whose name is the printer serial; the connection is closed before
//    anything is sent. This works where SSDP cannot, such as a container network or a
//    computer whose firewall drops broadcasts.
//
// Only private and loopback IPv4 networks are swept, one /24 at a time, and at most a few of
// them: the network of the last known address and the networks of this computer.
// SPDX-License-Identifier: AGPL-3.0-only
const tls = require('node:tls');
const net = require('node:net');
const os = require('node:os');

const MAX_NETWORKS = 3;

function octets(host) {
  return net.isIPv4(String(host || '')) ? String(host).split('.').map(Number) : null;
}
// Private (RFC 1918), link-local and loopback addresses only: a printer on the LAN.
function isLocal(host) {
  const o = octets(host);
  if (!o) return false;
  return o[0] === 10 || o[0] === 127 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) ||
    (o[0] === 192 && o[1] === 168) || (o[0] === 169 && o[1] === 254);
}
const prefixOf = (host) => octets(host).slice(0, 3).join('.');

// The /24 networks to sweep: the last known address first, then this computer's own.
function networksToSweep(lastHost, interfaces = os.networkInterfaces()) {
  // The screenshot runner keeps the sweep on loopback, where its stand-in printer listens.
  const only = String(process.env.BSG_PRINTER_NETWORKS || '').split(',').filter((p) => isLocal(p + '.1'));
  if (only.length) return only.slice(0, MAX_NETWORKS);
  const out = [];
  const add = (host) => { if (isLocal(host) && !out.includes(prefixOf(host))) out.push(prefixOf(host)); };
  add(lastHost);
  for (const list of Object.values(interfaces || {})) {
    for (const a of list || []) if (a && (a.family === 'IPv4' || a.family === 4) && !a.internal) add(a.address);
  }
  return out.slice(0, MAX_NETWORKS);
}

// Addresses in those networks, nearest to the last known address first, skipping the address
// the printer no longer answers at.
function sweepHosts(lastHost, interfaces) {
  const last = octets(lastHost);
  const hosts = [];
  for (const prefix of networksToSweep(lastHost, interfaces)) {
    const near = last && prefixOf(lastHost) === prefix ? last[3] : 128;
    const order = Array.from({ length: 254 }, (_, i) => i + 1).sort((a, b) => Math.abs(a - near) - Math.abs(b - near) || a - b);
    for (const n of order) {
      const host = prefix + '.' + n;
      if (host !== lastHost) hosts.push(host);
    }
  }
  return hosts;
}

// Reads the certificate at host:port and closes. Resolves { cn, fingerprint } or null.
function readCertificate(host, port, timeout, connect = tls.connect) {
  return new Promise((resolve) => {
    let done = false;
    let sock;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sock?.destroy(); } catch { /* already closed */ }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeout);
    try {
      sock = connect({ host, port, rejectUnauthorized: false, checkServerIdentity: () => undefined });
    } catch { finish(null); return; }
    sock.on('error', () => finish(null));
    sock.on('close', () => finish(null));
    sock.once('secureConnect', () => {
      let cert = null;
      try { cert = sock.getPeerCertificate(); } catch { cert = null; }
      const cn = cert && cert.subject && typeof cert.subject.CN === 'string' ? cert.subject.CN : '';
      finish(cn ? { cn, fingerprint: cert.fingerprint256 || '' } : null);
    });
  });
}

// Sweeps the hosts for the printer whose certificate names this serial (and carries the
// trusted fingerprint, once there is one). Resolves the address or null.
async function sweepFor({ serial, fingerprint, lastHost, port = 8883, hosts, interfaces, timeout = 1200, concurrency = 48, connect }) {
  const want = String(serial || '').toUpperCase();
  if (!want) return null;
  const queue = (hosts || sweepHosts(lastHost, interfaces)).filter(isLocal);
  let found = null;
  async function worker() {
    while (!found && queue.length) {
      const host = queue.shift();
      const cert = await readCertificate(host, port, timeout, connect);
      if (!found && cert && cert.cn.toUpperCase() === want && (!fingerprint || cert.fingerprint === fingerprint)) found = host;
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return found;
}

// One locator for every saved printer: asks the SSDP listener first, then sweeps. A printer
// is swept at most once a minute so an unplugged printer does not keep the network busy.
function createLocator({ discovery, port, sweep = sweepFor, now = Date.now, gapMs = 60 * 1000, waitMs = 3000 } = {}) {
  const lastSweep = new Map();
  // What SSDP has heard for this serial, if anything.
  function heard(serial) {
    const want = String(serial || '').toUpperCase();
    try { return (discovery?.list() || []).find((p) => p.serial === want) || null; } catch { return null; }
  }
  async function find({ serial, host, fingerprint }) {
    const want = String(serial || '').toUpperCase();
    let p = heard(want);
    if (p && p.host !== host) return { host: p.host, how: 'announce' };
    if (discovery?.scan) {
      try { await discovery.scan({ waitMs }); } catch { /* the sweep still runs */ }
      p = heard(want);
      if (p && p.host !== host) return { host: p.host, how: 'announce' };
    }
    if (!sweep || (lastSweep.has(want) && now() - lastSweep.get(want) < gapMs)) return null;
    lastSweep.set(want, now());
    const found = await sweep({ serial: want, fingerprint, lastHost: host, port });
    return found && found !== host ? { host: found, how: 'sweep' } : null;
  }
  return { find, heard };
}

module.exports = { createLocator, sweepFor, sweepHosts, networksToSweep, readCertificate, isLocal };

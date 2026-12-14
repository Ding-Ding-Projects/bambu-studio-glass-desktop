// Finds the printer again after its network address changed, by the serial in its TLS
// certificate, without sending it anything. The same sweep as the desktop app's
// app/printer/locate.cjs (app/tests/printer-moved.test.cjs runs both against one stand-in).
// Only private and loopback IPv4 networks are swept, one /24 at a time.
// SPDX-License-Identifier: AGPL-3.0-only
import tls from 'node:tls';
import net from 'node:net';
import os from 'node:os';

const MAX_NETWORKS = 3;

function octets(host) {
  return net.isIPv4(String(host || '')) ? String(host).split('.').map(Number) : null;
}
// Private (RFC 1918), link-local and loopback addresses only: a printer on the LAN.
export function isLocal(host) {
  const o = octets(host);
  if (!o) return false;
  return o[0] === 10 || o[0] === 127 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) ||
    (o[0] === 192 && o[1] === 168) || (o[0] === 169 && o[1] === 254);
}
const prefixOf = (host) => octets(host).slice(0, 3).join('.');

// The /24 networks to sweep: the last known address first, then this computer's own.
export function networksToSweep(lastHost, interfaces = os.networkInterfaces()) {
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
export function sweepHosts(lastHost, interfaces) {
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
export function readCertificate(host, port, timeout, connect = tls.connect) {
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
export async function sweepFor({ serial, fingerprint, lastHost, port = 8883, hosts, interfaces, timeout = 1200, concurrency = 48, connect }) {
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

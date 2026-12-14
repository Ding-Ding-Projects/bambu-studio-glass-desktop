'use strict';
// Finds Bambu Lab printers on the local network the same way Bambu Studio does: printers
// announce themselves with SSDP notices on UDP 2021 (broadcast) and 1990 (multicast).
// Only the name, model, address and serial are kept. Access codes are never announced.
// SPDX-License-Identifier: AGPL-3.0-only
const dgram = require('node:dgram');
const net = require('node:net');

const MULTICAST = '239.255.255.250';
const PORTS = [2021, 1990];
const SEARCH_TARGET = 'urn:bambulab-com:device:3dprinter:1';
const STALE_MS = 2 * 60 * 1000;

// SSDP model codes from Bambu Studio's printer profiles.
const MODEL_CODES = {
  'BL-P001': 'X1 Carbon', 'BL-P002': 'X1', C13: 'X1E', C11: 'P1P', C12: 'P1S',
  N1: 'A1 mini', N2S: 'A1', O1D: 'H2D', O1C: 'H2C', O1C2: 'H2C',
};

function clean(value, max) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

// Parses one SSDP message. Returns null for anything that is not a Bambu printer notice.
function parseNotice(text, fromAddress) {
  const lines = String(text).split(/\r?\n/);
  if (!/^(NOTIFY|HTTP\/1\.1 200)/i.test(lines[0] || '')) return null;
  const h = {};
  for (const line of lines.slice(1)) {
    const i = line.indexOf(':');
    if (i > 0) h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  const target = h.nt || h.st || '';
  if (!/bambulab-com:device:3dprinter/i.test(target)) return null;
  const serial = clean(h.usn, 40).replace(/^uuid:/i, '');
  if (!/^[A-Z0-9]{6,40}$/i.test(serial)) return null;
  let host = clean(h.location, 64);
  if (!net.isIPv4(host)) host = net.isIPv4(fromAddress) ? fromAddress : '';
  if (!host) return null;
  const code = clean(h['devmodel.bambu.com'], 16);
  return {
    serial: serial.toUpperCase(),
    host,
    name: clean(h['devname.bambu.com'], 40) || serial,
    model: MODEL_CODES[code] || '',
    modelCode: code,
    connection: clean(h['devconnect.bambu.com'], 16).toLowerCase(),
    bound: clean(h['devbind.bambu.com'], 16).toLowerCase(),
    version: clean(h['devversion.bambu.com'], 32),
  };
}

function searchMessage(port) {
  return Buffer.from([
    'M-SEARCH * HTTP/1.1', `HOST: ${MULTICAST}:${port}`, 'MAN: "ssdp:discover"', 'MX: 2', `ST: ${SEARCH_TARGET}`, '', '',
  ].join('\r\n'));
}

function createDiscovery({ createSocket = dgram.createSocket, now = Date.now } = {}) {
  const found = new Map();
  const sockets = [];
  let started = false;
  let errors = [];
  const listeners = new Set();

  function onMessage(msg, rinfo) {
    const p = parseNotice(msg.toString('utf8'), rinfo && rinfo.address);
    if (!p) return;
    found.set(p.serial, { ...p, seenAt: now() });
    for (const fn of listeners) { try { fn(p); } catch { /* one listener cannot stop the others */ } }
  }
  // Called with every printer notice heard, for following a saved printer whose address changed.
  function onFound(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  function start() {
    if (started) return;
    started = true;
    errors = [];
    for (const port of PORTS) {
      const sock = createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('message', onMessage);
      // Listening in the background never keeps the app (or a test) running.
      try { sock.unref(); } catch { /* an older socket stand-in */ }
      sock.on('error', (err) => { errors.push(`UDP ${port}: ${err.code || err.message}`); try { sock.close(); } catch { /* already closed */ } });
      try {
        sock.bind(port, () => {
          try { sock.setBroadcast(true); } catch { /* not needed to listen */ }
          if (port === 1990) { try { sock.addMembership(MULTICAST); } catch (err) { errors.push(`Multicast: ${err.code || err.message}`); } }
        });
      } catch (err) { errors.push(`UDP ${port}: ${err.code || err.message}`); }
      sockets.push(sock);
    }
  }

  function search() {
    const sock = sockets.find((s) => { try { return !!s.address(); } catch { return false; } });
    if (!sock) return;
    for (const port of PORTS) {
      try { sock.send(searchMessage(port), port, MULTICAST); } catch { /* the notices still arrive */ }
    }
  }

  function list() {
    const cutoff = now() - STALE_MS;
    for (const [k, v] of found) if (v.seenAt < cutoff) found.delete(k);
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  // Listens for a short while, asks printers to answer, and returns what has been heard.
  async function scan({ waitMs = 3500 } = {}) {
    start();
    await new Promise((r) => setTimeout(r, 150));
    search();
    await new Promise((r) => setTimeout(r, waitMs));
    return { printers: list(), errors: errors.slice() };
  }

  function stop() {
    for (const s of sockets.splice(0)) { try { s.close(); } catch { /* already closed */ } }
    started = false;
  }

  return { start, scan, list, stop, onMessage, onFound };
}

module.exports = { createDiscovery, parseNotice, MODEL_CODES };

// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const http = require('node:http');
const { X509Certificate } = require('node:crypto');

const port = Number(process.env.BSG_PORT || 8080);
const certificate = process.env.BSG_TLS_CERT || path.join(process.env.BSG_DATA_DIR || '/data', 'tls', 'cert.pem');
const fingerprint = () => new X509Certificate(fs.readFileSync(certificate)).fingerprint256.replace(/:/g, '').toLowerCase();

function checkHttp() {
  const request = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: 4000 }, (response) => {
    if (response.statusCode === 200) process.exitCode = 0;
    response.resume();
  });
  request.on('error', () => {});
  request.on('timeout', () => request.destroy());
}

function checkPinnedTls() {
  const expected = fingerprint();
  const socket = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false });
  socket.setTimeout(4000, () => socket.destroy());
  socket.on('error', () => {});
  socket.once('secureConnect', () => {
    const observed = socket.getPeerCertificate().fingerprint256?.replace(/:/g, '').toLowerCase();
    if (observed !== expected) return socket.destroy();
    socket.write('GET /healthz HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
    let received = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      received += chunk;
      if (received.length > 8192) socket.destroy();
    });
    socket.once('end', () => {
      if (/^HTTP\/1\.[01] 200\b/.test(received) && /"status":"ok"/.test(received)) process.exitCode = 0;
    });
  });
}

process.exitCode = 1;
try {
  if (process.argv[2] === '--fingerprint') {
    console.log(fingerprint());
    process.exitCode = 0;
  } else if (process.env.BSG_INTERNAL_PROXY === '1') checkHttp();
  else checkPinnedTls();
} catch { /* leave the health check nonzero */ }

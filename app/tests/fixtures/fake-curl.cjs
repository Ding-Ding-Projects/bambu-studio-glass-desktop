// Stand-in for "docker run curlimages/curl ..." and "ssh host curl ...": it reads the curl
// arguments, makes the request itself and prints what curl -i would, so the API runner's
// Docker and SSH paths can be tried without Docker, SSH or curl.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const http = require('http');

function words(s) {
  const out = []; let cur = ''; let q = false; let has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === "'") q = false; else cur += c; continue; }
    if (c === "'") { q = true; has = true; continue; }
    if (c === '\\') { cur += s[++i] || ''; has = true; continue; }
    if (c === ' ') { if (has || cur) out.push(cur); cur = ''; has = false; continue; }
    cur += c;
  }
  if (has || cur) out.push(cur);
  return out;
}

const argv = process.argv.slice(2);
let args;
if (argv[0] === 'run') args = argv.slice(argv.findIndex((a) => a.startsWith('curlimages/curl')) + 1);
else { args = words(argv[argv.length - 1]); args.shift(); if (process.env.FAKE_SSH_LOG) require('fs').appendFileSync(process.env.FAKE_SSH_LOG, argv.slice(0, -1).join(' ') + '\n'); }
if (process.env.FAKE_CURL_FAIL) { process.stderr.write('curl: (7) Failed to connect to the printer port 80: Connection refused\n'); process.exit(7); }

let method = 'GET'; const headers = {}; let body; let w = ''; let url = '';
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-X') method = args[++i];
  else if (a === '-H') { const h = args[++i]; const j = h.indexOf(':'); headers[h.slice(0, j)] = h.slice(j + 1).trim(); }
  else if (a === '--data-binary') body = args[++i];
  else if (a === '-w') w = args[++i];
  else if (a === '--max-time') i++;
  else if (a === '--') { url = args[++i]; }
}
const req = http.request(url, { method, headers }, (res) => {
  const chunks = [];
  res.on('data', (d) => chunks.push(d));
  res.on('end', () => {
    const head = [`HTTP/1.1 ${res.statusCode} ${res.statusMessage}`];
    for (let i = 0; i < res.rawHeaders.length; i += 2) head.push(`${res.rawHeaders[i]}: ${res.rawHeaders[i + 1]}`);
    process.stdout.write(head.join('\r\n') + '\r\n\r\n');
    process.stdout.write(Buffer.concat(chunks));
    process.stdout.write(w.replace('%{time_total}', '0.012'));
  });
});
req.on('error', (e) => { process.stderr.write(`curl: (7) ${e.message}\n`); process.exit(7); });
if (body !== undefined) req.write(body);
req.end();

// A stand-in for Ollama's local API, for tests and screenshots: version, the installed list, a
// streamed pull that fills in steps, and delete. It keeps its models in memory and downloads nothing.
// Also a stand-in nvidia-smi (run this file with the argument "smi").
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

function start({ models = [], stepMs = 40, steps = 6, fail = [], port = 0, sizes = {} } = {}) {
  const have = new Map(models.map((m) => [m.name, m]));
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const json = (code, v) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
      let b = {};
      try { b = body ? JSON.parse(body) : {}; } catch { return json(400, { error: 'bad json' }); }
      if (req.method === 'GET' && req.url === '/api/version') return json(200, { version: '0.13.1' });
      if (req.method === 'GET' && req.url === '/api/tags') return json(200, { models: [...have.values()].map((m) => ({ name: m.name, model: m.name, size: m.size, modified_at: '2026-12-10T09:00:00Z', details: { family: m.name.split(':')[0], parameter_size: (m.name.split(':')[1] || '').toUpperCase(), quantization_level: 'Q4_K_M' } })) });
      if (req.method === 'DELETE' && req.url === '/api/delete') {
        if (!have.delete(b.model)) return json(404, { error: `model '${b.model}' not found` });
        return json(200, {});
      }
      if (req.method === 'POST' && req.url === '/api/pull') {
        const name = String(b.model || '');
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        const total = sizes[name] || 1000000 * (name.length + 3);
        let i = 0;
        res.write(`${JSON.stringify({ status: 'pulling manifest' })}\n`);
        const tick = setInterval(() => {
          if (res.destroyed) return clearInterval(tick);
          i++;
          if (fail.includes(name) && i === 2) { clearInterval(tick); res.end(`${JSON.stringify({ error: `pull model manifest: file does not exist` })}\n`); return; }
          if (i <= steps) { res.write(`${JSON.stringify({ status: 'pulling layer', digest: 'sha256:0', total, completed: Math.round((total * i) / steps) })}\n`); return; }
          clearInterval(tick);
          have.set(name, { name, size: total });
          res.end(`${JSON.stringify({ status: 'verifying sha256 digest' })}\n${JSON.stringify({ status: 'success' })}\n`);
        }, stepMs);
        res.on('close', () => clearInterval(tick));
        return undefined;
      }
      return json(404, { error: 'not found' });
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, have, close: () => new Promise((r) => { server.closeAllConnections && server.closeAllConnections(); server.close(r); }) })));
}

// A stand-in nvidia-smi: FAKE_SMI="RTX 4060,8188,7421" sets what it reports.
function writeSmi(dir) {
  const file = path.join(dir, 'fake-nvidia-smi.cjs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, `require(${JSON.stringify(__filename)}).smi();\n`);
  return file;
}
function smi() {
  const v = (process.env.FAKE_SMI || 'NVIDIA GeForce RTX 4060,8188,7421').split(',');
  process.stdout.write(`${v[0]}, ${v[1]}, ${v[2]}\n`);
}

module.exports = { start, writeSmi, smi };

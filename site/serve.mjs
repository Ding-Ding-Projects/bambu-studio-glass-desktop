// Serves site/dist the way GitHub Pages does: under /bambu-studio-glass-desktop/,
// with 404.html for anything missing. For looking at the build on this machine.
//
//   node site/serve.mjs [port]
//
// SPDX-License-Identifier: AGPL-3.0-only
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), 'dist');
export const BASE = '/bambu-studio-glass-desktop/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };

export function start(port = 4173) {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/') { res.writeHead(302, { Location: BASE }); res.end(); return; }
    let rel = path.startsWith(BASE) ? path.slice(BASE.length) : null;
    if (rel === '' || (rel && rel.endsWith('/'))) rel += 'index.html';
    const file = rel === null ? null : normalize(join(dist, rel));
    try {
      if (!file || !(file + sep).startsWith(dist + sep)) throw new Error('outside');
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      const body = await readFile(join(dist, '404.html')).catch(() => 'Not found');
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(body);
    }
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.argv[2]) || 4173;
  await start(port);
  console.log(`http://127.0.0.1:${port}${BASE}`);
}

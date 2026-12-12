// Keeps a small cache of dim sum pictures for the website's dim sum surprise, taken only
// from the public catalogue (Ding-Ding-Projects/dim-sum-photos): the dishes that the app's
// own releases were named after, whose photo links point at the catalogue's published
// release assets. The pictures go to site/.cache/dimsum (never into the repository),
// shrunk when ImageMagick is there, with the source address and revision written beside
// them. It never fails the build: without pictures the surprise shows the dish names only
// and says that the picture could not be fetched.
//
//   node site/fetch-release.mjs   (first: it finds the releases and their photo links)
//   node site/fetch-dimsum.mjs
//
// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHOTO } from './release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, '.cache');
const dir = join(cache, 'dimsum');
const SOURCE = 'https://github.com/Ding-Ding-Projects/dim-sum-photos';
const CATALOG = 'https://raw.githubusercontent.com/Ding-Ding-Projects/dim-sum-photos/main/catalog/index.json';
const MAX = 30; // one for every release on the Changes page
const headers = { 'User-Agent': 'bambu-studio-glass-site-build' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function get(url, accept = '*/*', auth = false) {
  const h = { ...headers, Accept: accept };
  if (!auth) delete h.Authorization;
  const res = await fetch(url, { headers: h, redirect: 'follow', signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res;
}

const result = { source: SOURCE, catalog: CATALOG, revision: null, fetchedAt: new Date().toISOString(), dishes: [], missing: [], note: '' };
try {
  const rel = JSON.parse(await readFile(join(cache, 'release.json'), 'utf8'));
  const seen = new Set();
  const wanted = [];
  for (const h of rel.history || []) {
    if (!h.codeName || !h.photo || !PHOTO.test(`([photo](${h.photo}))`) || seen.has(h.photo)) continue;
    seen.add(h.photo);
    const [en, zh] = h.codeName.split(' · ');
    if (en && zh) wanted.push({ en, zh, url: h.photo });
    if (wanted.length >= MAX) break;
  }
  let dishes = [];
  try { dishes = (await (await get(CATALOG, 'application/json')).json()).dishes || []; } catch (e) { result.note = 'The catalogue could not be read, so the alt text names the dish only.'; }
  try {
    const c = await (await get('https://api.github.com/repos/Ding-Ding-Projects/dim-sum-photos/commits/main', 'application/vnd.github+json', true)).json();
    if (/^[0-9a-f]{40}$/.test(c.sha || '')) result.revision = c.sha;
  } catch { /* the revision stays unknown and the page says so */ }
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const shrink = (() => { try { execFileSync('convert', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
  for (const w of wanted) {
    const base = w.url.split('/').pop().replace(/\.[a-z]+$/, '');
    const meta = dishes.find((d) => d?.name?.en === w.en && d?.name?.zhHant === w.zh);
    try {
      const bytes = Buffer.from(await (await get(w.url, 'application/octet-stream')).arrayBuffer());
      const raw = join(dir, base + '.src');
      await writeFile(raw, bytes);
      let file = base + '.png';
      if (shrink) {
        file = base + '.jpg';
        execFileSync('convert', [raw, '-resize', '480x480', '-strip', '-quality', '82', join(dir, file)]);
      } else await writeFile(join(dir, file), bytes);
      await rm(raw, { force: true });
      result.dishes.push({ en: w.en, zh: w.zh, file, url: w.url, alt: meta?.image?.alt?.en || `Photograph of ${w.en}`, altYue: meta?.image?.alt?.yue || w.zh });
    } catch (e) {
      result.missing.push({ en: w.en, zh: w.zh, url: w.url, reason: String(e.message || e).slice(0, 120) });
    }
  }
  if (!wanted.length) result.note = 'No release names a dish with a public photo yet.';
} catch (e) {
  result.note = 'The release list was not there, so no picture was fetched (' + String(e.message || e).slice(0, 120) + ').';
}
await mkdir(cache, { recursive: true });
await writeFile(join(cache, 'dimsum.json'), JSON.stringify(result, null, 2) + '\n');
console.log(`dim sum pictures: ${result.dishes.length} kept, ${result.missing.length} missing${result.note ? ' (' + result.note + ')' : ''}`);
if (!existsSync(dir)) await mkdir(dir, { recursive: true });

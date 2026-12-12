import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const m = JSON.parse(readFileSync(join(here, '..', 'src', 'clipping.json'), 'utf8'));
const script = readFileSync(join(here, '..', 'clip-matrix.cjs'), 'utf8');

test('the clipping check covers every page it lists, at every width, theme and text size', () => {
  const listed = JSON.parse(script.match(/const PAGES = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
  assert.deepEqual(m.pages, listed);
  assert.deepEqual(m.widths, [1440, 390, 320]);
  assert.deepEqual(m.themes, ['dark', 'light']);
  assert.deepEqual(m.text, ['regular', 'large', 'larger']);
  assert.equal(m.rows.length, m.pages.length * m.widths.length * m.themes.length * m.text.length);
  for (const p of m.pages) for (const w of m.widths) for (const t of m.themes) for (const x of m.text) {
    assert.ok(m.rows.some((r) => r.page === p && r.width === w && r.theme === t && r.text === x), `${p} ${w} ${t} ${x}`);
  }
});

test('the latest clipping check found nothing cut off and nothing past the screen', () => {
  const faulty = m.rows.filter((r) => r.faults || r.overflowX || r.clipped.length || r.spill.length);
  assert.deepEqual(faulty.map((r) => `${r.page} ${r.width} ${r.theme} ${r.text}`), []);
});

test('every main page of the website is in the clipping check', () => {
  const dist = join(here, '..', 'dist');
  if (!existsSync(dist)) return;
  const top = readdirSync(dist).filter((f) => f.endsWith('.html') && !/^(build|offline|print)/.test(f));
  for (const f of top) assert.ok(m.pages.includes(f), `${f} is not checked`);
});

test('the clipping article shows the latest result', () => {
  const page = join(here, '..', 'dist', 'features', 'clipping-matrix.html');
  if (!existsSync(page)) return;
  const html = readFileSync(page, 'utf8');
  assert.match(html, /id="matrix"/);
  assert.match(html, new RegExp(`${m.rows.length} mixes`));
  assert.equal((html.match(/<tr><th scope="row">/g) || []).length, m.pages.length);
});

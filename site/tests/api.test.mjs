// The Door monitor API page and the request collection the website offers.
// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL, FILE, collectionText, curl } from '../../door-monitor/api/collection.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');

test('curl lines never carry a password and quote every address', () => {
  for (const r of ALL) {
    const line = curl(r);
    assert.match(line, /^curl /);
    assert.match(line, /"\$BASE\//, r.name);
    assert.ok(!/\{\{/.test(line), `${r.name} still has a collection variable`);
    if (!r.open) assert.ok(line.includes('"x-monitor-password: $MONITOR_PASSWORD"'), r.name);
    else assert.ok(!line.includes('x-monitor-password'), r.name);
  }
  assert.ok(curl(ALL.find((r) => r.stream)).startsWith('curl -N '));
});

test('the built page lists every request and the collection it offers is current', { skip: !existsSync(join(dist, 'api.html')) && 'build the website first' }, () => {
  const html = readFileSync(join(dist, 'api.html'), 'utf8');
  assert.equal((html.match(/<li data-item /g) || []).length, ALL.length);
  assert.ok(html.includes(`href="api/${FILE}" download`));
  for (const b of html.match(/<button\b[\s\S]*?<\/button>/g) || []) assert.ok(b.includes('<svg'), 'every button has an icon');
  assert.equal(readFileSync(join(dist, 'api', FILE), 'utf8'), collectionText());
  assert.ok(readFileSync(join(dist, 'docs.html'), 'utf8').includes('href="api.html"'));
});

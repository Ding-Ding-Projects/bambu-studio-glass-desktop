// First start: what each step needs, what the answers turn into, and what the screen may not do.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const FS = require('../ui/lib/firststart.js');
const Prefs = require('../ui/lib/prefs.js');
const ui = path.join(__dirname, '..', 'ui');
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

test('first start has six steps and starts with nothing accepted and nothing chosen', () => {
  assert.deepStrictEqual(FS.STEPS.map((s) => s.id), ['welcome', 'region', 'terms', 'printers', 'network', 'ready']);
  assert.deepStrictEqual(FS.blank(), { region: 'US', accepted: false, owned: [], network: null });
});

test('setup cannot pass the terms until the box is ticked, or the network step until one is picked', () => {
  const a = FS.blank();
  assert.strictEqual(FS.blocked('welcome', a), null);
  assert.strictEqual(FS.blocked('region', a), null);
  assert.match(FS.blocked('terms', a), /Tick the box/);
  assert.strictEqual(FS.reachable(a), 2, 'the terms step is as far as the list at the side goes');
  for (const notTrue of ['yes', 1, 'true', {}]) assert.ok(FS.blocked('terms', { ...a, accepted: notTrue }), 'only a real tick counts');
  a.accepted = true;
  assert.strictEqual(FS.blocked('terms', a), null);
  assert.strictEqual(FS.blocked('printers', a), null, 'owning no printer is allowed');
  assert.match(FS.blocked('network', a), /Pick one/);
  assert.strictEqual(FS.reachable(a), 4);
  a.network = 'lan';
  assert.strictEqual(FS.reachable(a), 5);
  assert.ok(FS.blocked('region', { ...a, region: 'XX' }));
});

test('opening first start again carries the answers over but never the tick', () => {
  const a = FS.fromSaved({ region: 'CN', owned: ['a1mini', 'nope', 'a1mini'], termsAccepted: true });
  assert.deepStrictEqual(a, { region: 'CN', accepted: false, owned: ['a1mini'], network: 'plugin' });
  assert.strictEqual(FS.fromSaved({ termsDeclined: true }).network, 'lan');
  assert.strictEqual(FS.fromSaved({ region: 'DE' }).region, 'US');
  assert.deepStrictEqual(FS.fromSaved(), FS.blank());
});

test('picking printers toggles them and the first with a known plate sets the plate', () => {
  let owned = FS.toggleOwned([], 'other');
  owned = FS.toggleOwned(owned, 'a1mini');
  owned = FS.toggleOwned(owned, 'x1c');
  assert.deepStrictEqual(owned, ['other', 'a1mini', 'x1c']);
  assert.strictEqual(FS.bedFor(owned), '180');
  assert.deepStrictEqual(FS.toggleOwned(owned, 'a1mini'), ['other', 'x1c']);
  assert.strictEqual(FS.bedFor(['other']), null);
  assert.strictEqual(FS.bedFor([]), null);
  assert.deepStrictEqual(FS.toggleOwned(['bogus'], 'bogus'), [], 'unknown ids are dropped, not added');
});

test('every printer plate is a value the Bed size setting accepts', () => {
  const beds = Prefs.rowFor('bed').options.map((o) => o.value);
  for (const m of FS.MODELS) if (m.bed) assert.ok(beds.includes(m.bed), `${m.name}: ${m.bed}`);
  assert.strictEqual(new Set(FS.MODELS.map((m) => m.id)).size, FS.MODELS.length);
  assert.strictEqual(FS.MODELS[FS.MODELS.length - 1].id, 'other', 'the catch-all comes last');
});

test('finishing saves only settings the settings file accepts, with the done mark last', () => {
  const out = FS.outcome({ region: 'CN', accepted: true, owned: ['h2d', 'p1s'], network: 'plugin' });
  assert.deepStrictEqual(out.settings, [['ownedPrinters', ['h2d', 'p1s']], ['bed', '350'], ['chosenAtFirstStart', ['bed']], ['firstStartDone', true]]);
  assert.strictEqual(out.region, 'CN');
  assert.strictEqual(out.network, 'plugin');
  for (const [key, value] of out.settings) assert.strictEqual(Prefs.validate(key, value).ok, true, key);
  const none = FS.outcome({ region: 'US', accepted: true, owned: [], network: 'lan' });
  assert.deepStrictEqual(none.settings, [['ownedPrinters', []], ['chosenAtFirstStart', []], ['firstStartDone', true]]);
  assert.strictEqual(Prefs.validate('ownedPrinters', ['../x']).ok, false);
  assert.strictEqual(Prefs.validate('ownedPrinters', 'x1c').ok, false);
});

test('the summary says what was chosen in plain words', () => {
  const rows = FS.summary({ region: 'US', accepted: true, owned: ['other', 'a1mini'], network: 'lan' });
  const by = Object.fromEntries(rows.map((r) => [r.label, r.text]));
  assert.strictEqual(by.Region, 'Global');
  assert.strictEqual(by.Terms, 'Accepted by you');
  assert.strictEqual(by.Printers, 'Another printer, A1 mini');
  assert.strictEqual(by['Plate in Prepare'], '180 x 180 mm, from the A1 mini');
  assert.match(by.Network, /Nothing is downloaded/);
  const empty = Object.fromEntries(FS.summary(FS.blank()).map((r) => [r.label, r.text]));
  assert.strictEqual(empty.Terms, 'Not accepted');
  assert.strictEqual(empty['Plate in Prepare'], 'Stays as it is');
});

test('the screen never ticks the terms box and never accepts the plug-in terms for the person', () => {
  const src = stripComments(fs.readFileSync(path.join(ui, 'firststart.js'), 'utf8'));
  const sets = [...src.matchAll(/\.checked\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.deepStrictEqual(sets, ['answers.accepted'], 'the box only ever shows the answer the person gave');
  assert.ok(!/acceptTerms|terms-accept|downloadNow|signIn/.test(src), 'accepting, downloading and signing in stay with the person');
  assert.ok(/ui\.cloud\.showTerms\(\)/.test(src), 'the plug-in terms are shown, not answered');
  const cloud = stripComments(fs.readFileSync(path.join(ui, 'cloud.js'), 'utf8'));
  assert.ok(!/termsDeclined\)\s*showTerms\(true\)/.test(cloud), 'the plug-in terms no longer open by themselves at start');
  assert.ok(/if \(on\) \$\('terms-decline'\)\.focus\(\)/.test(cloud), 'the plug-in terms open with focus on the choice that changes nothing');
});

test('first start saves nothing before the last step', () => {
  const src = stripComments(fs.readFileSync(path.join(ui, 'firststart.js'), 'utf8'));
  const finish = src.indexOf('async function finish(');
  assert.ok(finish > 0);
  for (const call of ['ui.setPref(', 'ui.cloud.setRegion(', 'ui.cloud.decline(', 'api.prefs']) {
    const at = src.indexOf(call);
    assert.ok(at === -1 || at > finish, `${call} is only used when finishing`);
  }
});

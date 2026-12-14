// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../ui/lib/prepare.js');

function fixture() {
  const printer = 'Bambu Lab H2C 0.4 nozzle', process = 'Fine', ink = 'PLA';
  const layout = { bed: { width: 330, depth: 320 }, presets: { printer, process, inks: [ink, ink] } };
  const state = { printers: [{ name: printer }], values: { startupMode: 'super-express' }, printer: 'Previous' };
  const source = fs.readFileSync(path.join(__dirname, '../ui/preparepanel.js'), 'utf8');
  const start = source.indexOf('  async function stageLayout(');
  const end = source.indexOf('  // A Bambu Studio project opens on the presets', start);
  assert.ok(start > 0 && end > start);
  const noop = () => {};
  const activate = vm.runInNewContext('(' + source.slice(start, end).trim() + ')', {
    state, P, $: () => ({}), isFull: () => true, fill: noop, processChoices: noop,
    renderLayerChoices: noop, renderSlots: noop, renderProcess: noop, renderTemps: noop,
    applyPrinterSet: noop, checkStartupSupport: noop, showPrinter: noop,
    api: { slicer: { profiles: async () => ({ ok: true, printer, processes: [{ name: process }], filaments: [{ name: ink }] }) } },
    presetSettings: async kind => ({
      printer: { printable_area: ['0x0', '330x0', '330x320', '0x320'] },
      process: { layer_height: '0.20' }, ink: { filament_type: ['PLA'] },
    })[kind],
  });
  return { activate, state, layout };
}

test('project presets are staged first, preserve duplicate Ink slots and never opt in to fast startup', async () => {
  const { activate, state, layout } = fixture();
  const apply = await activate({ ...layout, startupMode: 'super-express', machine_start_gcode: 'untrusted' });
  assert.equal(state.printer, 'Previous');
  assert.equal(state.values.startupMode, 'super-express');
  apply();
  assert.equal(state.printer, layout.presets.printer);
  assert.deepEqual([...state.slots], layout.presets.inks);
  assert.equal(state.values.startupMode, 'normal');
  assert.equal(state.processSet.startupMode, 'normal');
  assert.equal(state.printerSet.machine_start_gcode, undefined);
});

test('unavailable project settings leave the active profile and its startup choice alone', async () => {
  const { activate, state, layout } = fixture();
  for (const change of [{ printer: 'Unknown' }, { inks: ['unknown'] }, { process: 'mine:fast' }]) {
    await assert.rejects(activate({ ...layout, presets: { ...layout.presets, ...change } }), /incompatible/);
  }
  await assert.rejects(activate({ ...layout, bed: { width: 330, depth: 330 } }), /incompatible/);
  assert.equal(state.printer, 'Previous');
  assert.equal(state.values.startupMode, 'super-express');
});

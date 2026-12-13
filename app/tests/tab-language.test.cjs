// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dv = require('../ui/vendor/dockview/dockview-core.min.js');
const source = fs.readFileSync(path.join(__dirname, '../ui/workspacetabs.js'), 'utf8');
const window = { Kit: {} };
vm.runInNewContext(source, { window });

test('the bundled compact controller cannot roll the workspace language back on widening', () => {
  let restored;
  const events = [];
  const api = {
    groups: [],
    panels: [],
    onDidLayoutFromJSON(fn) { events.push(fn); },
    toJSON() { return { panels: { home: { title: this.panels[0].title } } }; },
    fromJSON(layout) {
      const panel = { id: 'home', title: layout.panels.home.title,
        api: { setTitle(label) { panel.title = label; } } };
      this.panels = [panel];
      for (const event of events) event();
    },
  };
  api.fromJSON({ panels: { home: { title: 'Home · 主頁' } } });
  const compact = new dv.CompactModeController({ api });
  compact.onDidChange((e) => { restored = e.restored; });
  compact.update(360);
  const dock = { api, compact };
  window.BsgTabStrip.bindTitles(dock, () => 'Home');
  assert.equal(api.panels[0].title, 'Home');
  assert.equal(compact.wideLayout.panels.home.title, 'Home');
  compact.update(1440);
  assert.equal(restored, true);
  assert.equal(api.panels[0].title, 'Home');
  api.fromJSON({ panels: { home: { title: '主頁' } } });
  assert.equal(api.panels[0].title, 'Home');
  compact.dispose();
});

test('every new workspace dock registers its own title refresh before persisting the layout', () => {
  const setup = source.slice(source.indexOf('function setup()'), source.indexOf('    setup();'));
  assert.match(setup, /dv\.createMaterialDockview[\s\S]+BsgTabStrip\.bindTitles\(dock, title\)[\s\S]+dock\.layouts\.save\(/);
});

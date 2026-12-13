'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseNotice, createDiscovery } = require('../printer/discovery.cjs');
const { prepareHostFolders } = require('../cloud/ipc.cjs');

const NOTICE = [
  'NOTIFY * HTTP/1.1', 'HOST: 239.255.255.250:1990', 'Server: UPnP/1.0', 'Location: 192.168.1.40',
  'NT: urn:bambulab-com:device:3dprinter:1', 'NTS: ssdp:alive', 'USN: 01P00A123456789',
  'Cache-Control: max-age=1800', 'DevModel.bambu.com: C12', 'DevName.bambu.com: Workshop P1S',
  'DevConnect.bambu.com: lan', 'DevBind.bambu.com: free', 'DevVersion.bambu.com: 01.08.00.00', '', '',
].join('\r\n');

test('a Bambu SSDP notice gives the name, model, address and serial', () => {
  const p = parseNotice(NOTICE, '192.168.1.40');
  assert.deepEqual({ serial: p.serial, host: p.host, name: p.name, model: p.model, connection: p.connection },
    { serial: '01P00A123456789', host: '192.168.1.40', name: 'Workshop P1S', model: 'P1S', connection: 'lan' });
});

test('other SSDP traffic and broken notices are ignored', () => {
  assert.equal(parseNotice(NOTICE.replace('bambulab-com:device:3dprinter', 'schemas-upnp-org:device:MediaRenderer'), '1.2.3.4'), null);
  assert.equal(parseNotice('M-SEARCH * HTTP/1.1\r\nST: urn:bambulab-com:device:3dprinter:1\r\n', '1.2.3.4'), null);
  assert.equal(parseNotice(NOTICE.replace('USN: 01P00A123456789', 'USN: ../bad'), '1.2.3.4'), null);
});

test('a notice without a usable Location falls back to the sender address', () => {
  assert.equal(parseNotice(NOTICE.replace('Location: 192.168.1.40', 'Location: http://evil/'), '10.0.0.9').host, '10.0.0.9');
});

test('printers that stop announcing drop off the list', () => {
  let t = 0;
  const d = createDiscovery({ now: () => t });
  d.onMessage(Buffer.from(NOTICE), { address: '192.168.1.40' });
  assert.equal(d.list().length, 1);
  t = 3 * 60 * 1000;
  assert.equal(d.list().length, 0);
});

test('the plugin folders exist before the plugin starts, including logs/log', () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-folders-'));
  const { configDir, logDir } = prepareHostFolders(ud);
  assert.ok(fs.statSync(configDir).isDirectory());
  assert.ok(fs.statSync(path.join(logDir, 'log')).isDirectory());
  prepareHostFolders(ud);
  fs.rmSync(ud, { recursive: true, force: true });
});

// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createDiscover, isOfficial, isMedia, parseCards } = require('../discover.cjs');
const { access, canOpen, validDownload } = require('../discover-window.cjs');

const design = { design: { id: 189, title: '<sample>', designCreator: { name: 'Maker' },
  cover: 'https://makerworld.bblmw.com/example.jpg?track=1', likeCount: 100, downloadCount: 87 } };
const tool = { info: { en: { name: 'Create' }, zh_CN: { name: '製作' } }, jumpTo: 'makerlab/generate' };
test('only regional HTTPS destinations and unsigned media paths are accepted', () => {
  for (const url of ['https://makerworld.com.evil.test/', 'file:///etc/', 'https://u@makerworld.com/', 'https://makerworld.com:80/', 'http://makerworld.com']) {
    assert.equal(isOfficial(url, 'global'), false);
  }
  assert.ok(isOfficial('https://makerworld.com.cn/zh/models/1', 'cn'));
  assert.equal(isMedia('https://makerworld.bblmw.cn/test', 'global'), false);
  const [card] = parseCards('staff', { hits: [design] }, 'global');
  assert.equal(card.url, 'https://makerworld.com/en/models/189');
  assert.equal(card.image, 'https://makerworld.bblmw.com/example.jpg?image_process=resize,w_360/format,webp');
  assert.equal(card.title, '<sample>');
  assert.throws(() => parseCards('labs', { list: [{ ...tool, jumpTo: 'makerlab/../../bad' }] }, 'global'));
  assert.equal(parseCards('labs', { list: [tool] }, 'cn')[0].titleZh, '製作');
});
test('access and download checks fail closed', () => {
  const model = 'https://makerworld.com/en/models/1';
  assert.equal(canOpen(model, access({ termsDeclined: true })), false);
  assert.equal(canOpen(model, access({ termsAccepted: true, account: { restricted: true } })), false);
  assert.equal(canOpen(model, access({ termsAccepted: true, localOnly: true })), false);
  assert.equal(canOpen(model, access({ termsAccepted: true, account: { modelsDisabled: true } })), false);
  assert.equal(canOpen(model, access({ termsAccepted: true })), true);
  for (const ext of ['exe','zip','gcode','stl.exe']) assert.equal(validDownload('a.' + ext, [model], 'global', 3), false);
  for (const ext of ['stl','OBJ','3mf']) assert.equal(validDownload('a.' + ext, [model], 'global', 100), true);
  assert.equal(validDownload('a.obj', [model,'https://example.org/'], 'global', 100), false);
  assert.equal(validDownload('a.obj', [model], 'global', 2 ** 30), false);
});
test('refresh, regional cache, partial data and declined requests stay separate', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'glass-discover-'));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  let calls = 0, offline = false;
  const fetcher = async (url, opts) => {
    calls++;
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.credentials, 'omit');
    if (offline || url.includes('.cn/v1/operation')) throw Error();
    if (url.includes('bblmw')) return new Response('<svg/>');
    return Response.json(url.includes('staffpick') ? { hits: [design] } : { list: [tool] });
  };
  const service = createDiscover({ dataDir, fetcher });
  assert.equal((await service.list({ staff: false, labs: false })).state, 'restricted');
  assert.equal(calls, 0);
  const [a,b] = await Promise.all([service.list(), service.list()]);
  assert.deepEqual(a,b);
  assert.equal(a.staff[0].image, '');
  assert.equal(calls, 3);
  assert.equal((await service.list({ region: 'cn' })).state, 'partial');
  offline = true;
  const restarted = createDiscover({ dataDir, fetcher });
  assert.equal((await restarted.list()).state, 'fresh');
  assert.equal((await restarted.list({ refresh: true })).state, 'stale');
  assert.equal((await restarted.list({ region: 'cn', staff: false })).state, 'offline');
});

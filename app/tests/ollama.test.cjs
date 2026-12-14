// Local models: fit verdicts from memory and size, this computer read through a stand-in nvidia-smi,
// Ollama's address read the way Ollama reads it, and the pull queue, removal and offline view worked
// through IPC against a stand-in Ollama. No real model is downloaded.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const L = require('../ollama.cjs');
const O = require('./fixtures/fake-ollama.cjs');

const GB = 1e9;
const pc = (gpuFree, ramFree, diskFree = 500 * GB) => ({ gpu: gpuFree == null ? null : { free: gpuFree * GB, total: 8 * GB }, ram: { free: ramFree * GB, total: 32 * GB }, disk: { free: diskFree } });

test('fit verdicts come from memory and size, never from the name', () => {
  assert.equal(L.fit(4.7 * GB, pc(7.6, 20)).verdict, 'runs');
  assert.equal(L.fit(9 * GB, pc(7.6, 20)).verdict, 'limits');
  assert.match(L.fit(9 * GB, pc(7.6, 20)).why, /system memory/);
  assert.equal(L.fit(43 * GB, pc(7.6, 20)).verdict, 'unlikely');
  assert.equal(L.fit(null, pc(7.6, 20)).verdict, 'unknown');
  assert.equal(L.fit(4.7 * GB, pc(null, 20)).verdict, 'limits', 'no graphics card: runs from system memory');
  assert.equal(L.fit(4.7 * GB, pc(7.6, 20, 2 * GB)).verdict, 'unlikely', 'not enough disk to pull it');
  // 4.7 GB needs about 5.64 GB with headroom: 5.6 free is just short.
  assert.equal(L.fit(4.7 * GB, pc(5.6, 20)).verdict, 'limits');
  assert.equal(L.gb(398e6), '398 MB'); assert.equal(L.gb(20e9), '20 GB');
  for (const f of L.STORE.families) for (const [tag, size] of f.tags) { assert.match(tag, /^[0-9.]+b$/); assert.ok(size === null || size > 1e8); }
});

test('the store view marks what is on this PC and uses its real size', () => {
  const v = L.storeView(pc(7.6, 20), [{ name: 'llama3.2:1b', size: 1.4e9 }, { name: 'qwen2.5:latest', size: 4.68e9 }]);
  const llama = v.find((f) => f.id === 'llama3.2').tags.find((t) => t.tag === '1b');
  assert.equal(llama.installed, true); assert.equal(llama.size, 1.4e9); assert.equal(llama.published, 1.3e9);
  assert.equal(v.find((f) => f.id === 'gemma2').tags.every((t) => !t.installed), true);
  assert.equal(v.find((f) => f.id === 'granite3.1-moe').tags.find((t) => t.tag === '3b').verdict, 'unknown');
});

test('Ollama\'s address is read as Ollama reads it, and only plain http is spoken', () => {
  assert.equal(L.baseUrl({}).host, '127.0.0.1:11434');
  assert.equal(L.baseUrl({ OLLAMA_HOST: '0.0.0.0' }).host, '127.0.0.1:11434');
  assert.equal(L.baseUrl({ OLLAMA_HOST: 'box.lan:9000' }).host, 'box.lan:9000');
  assert.equal(L.baseUrl({ OLLAMA_HOST: 'http://10.0.0.5' }).host, '10.0.0.5:11434');
  assert.throws(() => L.baseUrl({ OLLAMA_HOST: 'https://x.example' }), /plain http/);
  assert.equal(L.validName('qwen2.5:7b'), true); assert.equal(L.validName('library/llava:13b'), true);
  assert.equal(L.validName('../etc'), false); assert.equal(L.validName('a b'), false); assert.equal(L.validName(''), false);
});

test('this computer: the graphics card with the most free memory, through nvidia-smi', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-llm-'));
  const smi = O.writeSmi(dir);
  const keep = process.env.FAKE_SMI;
  process.env.FAKE_SMI = 'NVIDIA GeForce RTX 4060,8188,7421';
  try {
    const g = await L.gpuInfo({ BSG_NVSMI: smi });
    assert.equal(g.name, 'GeForce RTX 4060'); assert.equal(g.total, 8188 * 1048576); assert.equal(g.free, 7421 * 1048576);
    const m = await L.machine({ BSG_NVSMI: smi, OLLAMA_MODELS: path.join(dir, 'not', 'yet') });
    assert.ok(m.ram.total > 0); assert.ok(m.disk.free > 0, 'free space is read from the nearest folder that exists');
    const s = await L.machine({ BSG_NVSMI: smi, BSG_LLM_SAMPLE: JSON.stringify({ ram: { total: 32, free: 20 }, disk: { free: 5, total: 9 } }) });
    assert.deepEqual(s.ram, { total: 32, free: 20 }); assert.equal(s.disk.free, 5);
  } finally { if (keep === undefined) delete process.env.FAKE_SMI; else process.env.FAKE_SMI = keep; }
  assert.equal(await L.gpuInfo({ BSG_NVSMI: path.join(dir, 'missing.cjs') }), null);
});

function harness(env) {
  const handlers = {}; const sent = [];
  L.registerOllamaIpc({ ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } }, shell: { openPath: async () => '' }, getWin: () => ({ isDestroyed: () => false, webContents: { send: (ch, v) => sent.push([ch, v]) } }), env });
  return { call: (ch, ...a) => handlers[ch]({}, ...a), sent };
}
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timed out'); };

test('through IPC: pull a queue one model at a time, with progress, a failure and a stop', async () => {
  const srv = await O.start({ models: [{ name: 'llama3.2:1b', size: 1.3e9 }], fail: ['gemma2:9b'], stepMs: 30 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-llm-'));
  const { call, sent } = harness({ BSG_OLLAMA_HOST: `127.0.0.1:${srv.port}`, BSG_NVSMI: path.join(dir, 'none.cjs'), OLLAMA_MODELS: dir, BSG_LLM_SAMPLE: JSON.stringify({ ram: { total: 32e9, free: 20e9 }, disk: { free: 400e9, total: 1e12 } }) });
  try {
    let v = await call('llm:state');
    assert.equal(v.ok, true); assert.equal(v.version, '0.13.1'); assert.equal(v.error, '');
    assert.equal(v.store.find((f) => f.id === 'llama3.2').tags[0].installed, true);
    assert.equal((await call('llm:pull')).ok, false, 'nothing queued yet');
    assert.equal((await call('llm:queue-add', 'not a name')).ok, false);
    await call('llm:queue-add', 'qwen2.5:0.5b'); await call('llm:queue-add', 'gemma2:9b'); await call('llm:queue-add', 'qwen2.5:0.5b');
    v = await call('llm:queue-add', 'gemma2:2b');
    assert.deepEqual(v.queue.map((q) => q.name), ['qwen2.5:0.5b', 'gemma2:9b', 'gemma2:2b'], 'a model is queued once');
    await call('llm:queue-drop', 'gemma2:2b');
    await call('llm:pull');
    const last = () => { const q = sent.filter(([ch]) => ch === 'llm:queue').pop(); return q && q[1]; };
    await until(() => last() && !last().running && last().queue.every((q) => !['waiting', 'pulling'].includes(q.state)));
    const q = last().queue;
    assert.equal(q.find((x) => x.name === 'qwen2.5:0.5b').state, 'done');
    assert.equal(q.find((x) => x.name === 'gemma2:9b').state, 'failed');
    assert.match(q.find((x) => x.name === 'gemma2:9b').status, /does not exist/);
    assert.ok(sent.some(([ch, x]) => ch === 'llm:queue' && x.queue.some((y) => y.state === 'pulling' && y.total > 0 && y.completed < y.total)), 'progress was reported');
    assert.ok(sent.some(([ch]) => ch === 'llm:changed'));
    assert.equal(srv.have.has('qwen2.5:0.5b'), true);
    v = await call('llm:queue-clear');
    assert.deepEqual(v.queue, []);
  } finally { await srv.close(); }
  // A pull can be stopped while it runs.
  const slow = await O.start({ stepMs: 150, steps: 40 });
  const h = harness({ BSG_OLLAMA_HOST: `127.0.0.1:${slow.port}`, BSG_NVSMI: path.join(dir, 'none.cjs'), OLLAMA_MODELS: dir });
  const last = () => { const q = h.sent.filter(([ch]) => ch === 'llm:queue').pop(); return q && q[1]; };
  try {
    await h.call('llm:queue-add', 'deepseek-r1:70b');
    await h.call('llm:pull');
    await until(() => last() && last().queue.some((x) => x.state === 'pulling' && x.completed > 0));
    await h.call('llm:queue-drop', 'deepseek-r1:70b');
    await until(() => last().queue.some((x) => x.state === 'stopped'));
    assert.equal(slow.have.has('deepseek-r1:70b'), false);
  } finally { await slow.close(); }
});

test('through IPC: remove a model, simulate offline, and say when Ollama is not there', async () => {
  const srv = await O.start({ models: [{ name: 'gemma2:2b', size: 1.6e9 }] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-llm-'));
  const env = { BSG_OLLAMA_HOST: `127.0.0.1:${srv.port}`, BSG_NVSMI: path.join(dir, 'none.cjs'), OLLAMA_MODELS: dir };
  const { call } = harness(env);
  try {
    let v = await call('llm:remove', 'gemma2:2b');
    assert.equal(v.ok, true); assert.deepEqual(v.installed, []);
    assert.equal((await call('llm:remove', 'gemma2:2b')).ok, false);
    v = await call('llm:offline', true);
    assert.equal(v.offline, true); assert.match(v.error, /Simulating offline/); assert.equal(v.version, null);
    assert.equal((await call('llm:queue-add', 'gemma2:2b')).ok, true, 'queueing still works offline');
    assert.match((await call('llm:pull')).error, /not answering/);
    assert.equal((await call('llm:offline', false)).error, '');
  } finally { await srv.close(); }
  const gone = harness({ BSG_OLLAMA_HOST: `127.0.0.1:${srv.port}`, BSG_NVSMI: path.join(dir, 'none.cjs'), OLLAMA_MODELS: path.join(dir, 'models') });
  const v = await gone.call('llm:state');
  assert.equal(v.ok, true); assert.match(v.error, /not answering/); assert.deepEqual(v.installed, []);
  assert.match((await gone.call('llm:open-dir')).error, /does not exist yet/);
});

test('the page is wired in', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(read('ui/shell.js'), /'installer', 'llm'[,\]]/);
  assert.match(read('ui/workspacetabs.js'), /'installer', 'llm'[,\]]/);
  assert.match(read('ui/workspacetabs.js'), /llm: '本地模型'/);
  assert.match(read('ui/index.html'), /id="ws-llm"/);
  assert.match(read('ui/index.html'), /installer\.js[\s\S]*ollama\.js/);
  assert.match(read('preload.cjs'), /llm: \{/);
  assert.match(read('main.cjs'), /registerOllamaIpc\(/);
});

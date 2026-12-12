// The Models tab on the Tools page: an Ollama Modelfile planned as fields, checked, written out and
// read back. The page never talks to a model server.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const M = require(join(here, '..', 'src', 'modelfile-core.js'));
const dist = join(here, '..', 'dist');

const strip = (m) => ({ ...m, name: '' });

test('the example writes a Modelfile that starts with FROM and reads back the same', () => {
  const m = M.example();
  const w = M.write(m);
  assert.equal(w.ok, true);
  assert.equal(w.file, 'Modelfile');
  const lines = w.text.split('\n').filter((l) => l && !l.startsWith('#'));
  assert.equal(lines[0], 'FROM llama3.2');
  assert.ok(lines.includes('PARAMETER temperature 0.6'));
  assert.ok(lines.includes('PARAMETER stop <|eot_id|>'));
  assert.match(w.text, /^SYSTEM """You answer questions/m);
  assert.match(w.text, /^MESSAGE user Why does my first layer not stick\?$/m);
  const r = M.read(w.text);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.model, strip(m));
});

test('awkward text is quoted so it reads back exactly', () => {
  const m = M.example();
  m.messages = [
    { role: 'user', content: 'two\nlines with \\ and "quotes" inside.' },
    { role: 'assistant', content: '  spaces at both ends  ' },
    { role: 'system', content: '' + '#not a comment' },
  ];
  m.params.stop = { on: true, value: ['User:', 'say "x', '###'] };
  m.template = '{{ if .System }}<|system|>{{ .System }}{{ end }}<|user|>{{ .Prompt }}<|assistant|>';
  m.adapter = './lora adapter.safetensors';
  m.licence = 'Line one.\nLine two.';
  const w = M.write(m);
  assert.equal(w.ok, true, JSON.stringify(w.problems));
  const r = M.read(w.text);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.model, strip(m));
});

test('it reads a Modelfile written by hand, comments, lower case and all', () => {
  const text = [
    '# my model',
    'from mistral:7b',
    'parameter TEMPERATURE 0.2',
    'PARAMETER num_ctx 4096',
    'PARAMETER stop "</s>"',
    'PARAMETER stop [INST]',
    'system """',
    'Be brief.',
    '"""',
    'MESSAGE User hello',
    'LICENSE Apache-2.0',
  ].join('\r\n');
  const r = M.read(text);
  assert.deepEqual(r.problems, []);
  assert.equal(r.model.from, 'mistral:7b');
  assert.deepEqual(r.model.params.temperature, { on: true, value: 0.2 });
  assert.deepEqual(r.model.params.num_ctx, { on: true, value: 4096 });
  assert.deepEqual(r.model.params.stop.value, ['</s>', '[INST]']);
  assert.equal(r.model.system, '\nBe brief.\n');
  assert.deepEqual(r.model.messages, [{ role: 'user', content: 'hello' }]);
  assert.equal(r.model.licence, 'Apache-2.0');
});

test('reading names what it could not use and keeps the rest', () => {
  const r = M.read('PARAMETER tfs_z 1\nPARAMETER top_k 2.5\nQUANTIZE q4\nMESSAGE robot hi\nSYSTEM """never ends');
  const texts = r.problems.map((p) => p.text).join('\n');
  assert.match(texts, /does not know the parameter tfs_z/);
  assert.match(texts, /Top K needs a whole number/);
  assert.match(texts, /QUANTIZE is not a Modelfile instruction/);
  assert.match(texts, /robot is not system, user or assistant/);
  assert.match(texts, /never ends/);
  assert.match(texts, /no FROM line/);
  assert.equal(r.model.params.top_k.on, false);
});

test('the checks stop a Modelfile that would break and warn about odd ones', () => {
  const m = M.defaults({ name: 'Bad Name!' });
  m.params.top_p = { on: true, value: '1.5' };
  m.params.seed = { on: true, value: '4.2' };
  m.params.stop = { on: true, value: [] };
  m.system = 'Ends with a quote"';
  m.messages = [{ role: 'user', content: 'hi' }];
  const out = M.check(m);
  const err = out.filter((p) => p.level === 'error').map((p) => p.field);
  for (const f of ['name', 'from', 'param-top_p', 'param-seed', 'param-stop', 'system']) assert.ok(err.includes(f), f);
  assert.ok(out.some((p) => p.level === 'warn' && /ends with the user/.test(p.text)));
  assert.equal(M.write(m).ok, false);
  assert.equal(M.write(m).text, '');

  const ok = M.example();
  ok.params.mirostat = { on: true, value: 2 };
  ok.params.top_k = { on: true, value: 40 };
  ok.template = 'no placeholders';
  const w = M.check(ok);
  assert.ok(w.every((p) => p.level === 'warn'));
  assert.ok(w.some((p) => /Mirostat/.test(p.text)) && w.some((p) => /\{\{ \}\}/.test(p.text)));
  for (const good of ['llama3.2', 'me/helper:latest', 'a.b_c-d:Q4_K_M']) assert.ok(!M.check({ ...ok, name: good }).some((p) => p.field === 'name'), good);
});

test('the commands use the model name and a saved project opens again', () => {
  const m = M.example();
  assert.deepEqual(M.commands(m).map((c) => c.text), ['ollama create slicing-helper -f Modelfile', 'ollama run slicing-helper', 'ollama show slicing-helper --modelfile', 'ollama rm slicing-helper']);
  assert.deepEqual(M.open(M.save(m)), JSON.parse(JSON.stringify(m)));
  assert.throws(() => M.open('{"kind":"something else"}'), M.ModelfileError);
  const odd = M.open(JSON.stringify({ kind: M.KIND, model: { name: 7, messages: [{ role: 'robot', content: 'x' }, { role: 'user', content: 'y' }], params: { stop: { on: true, value: ['a', 3] } } } }));
  assert.equal(odd.name, '');
  assert.deepEqual(odd.messages, [{ role: 'user', content: 'y' }]);
  assert.deepEqual(odd.params.stop.value, ['a', '']);
});

test('the tab is on the Tools page and nothing in it talks to a server', () => {
  const core = readFileSync(join(here, '..', 'src', 'modelfile-core.js'), 'utf8');
  const tools = readFileSync(join(here, '..', 'src', 'tools.js'), 'utf8');
  const start = tools.indexOf('function wireModels');
  assert.ok(start > 0, 'wireModels is in tools.js');
  const end = tools.indexOf('\n    // ====', start);
  const wire = tools.slice(start, end > 0 ? end : undefined);
  for (const text of [core, wire]) {
    assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon\(|importScripts\(|\bimport\(|localhost|11434/);
  }
  if (existsSync(join(dist, 'tools.html'))) {
    const html = readFileSync(join(dist, 'tools.html'), 'utf8');
    assert.match(html, /data-tool="models"/);
    assert.match(html, /data-value="models"/);
    for (const p of M.PARAMS) assert.match(html, new RegExp(`data-mf-param="${p.key}"`), p.key);
    const panel = html.slice(html.indexOf('data-tool="models"'));
    const stop = panel.search(/<\/main>|data-tool="(?!models)/);
    const buttons = panel.slice(0, stop > 0 ? stop : undefined).match(/<button\b[\s\S]*?<\/button>/g) || [];
    assert.ok(buttons.length > 8);
    for (const b of buttons) assert.match(b, /<svg/, b.slice(0, 120));
  }
});

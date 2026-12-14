'use strict';
// Stand-in installer toolchains for the tests and screenshots. Each fake-<id>.cjs in a tools folder
// calls this with its id; it prints a version like the real tool and, for a build, writes a small
// file where the real tool would put the installer. Nothing here makes a working installer.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');

const VERSIONS = { inno: 'Inno Setup 6.3.3 Command-Line Compiler', nsis: 'v3.10', wix: '5.0.2+aa65968c', sevenzip: '7-Zip 24.08 (x64) : Copyright (c) 1999-2024 Igor Pavlov', signtool: 'SignTool 10.0.22621.0', squirrel: 'Squirrel 2.0.1', nuget: 'NuGet Version: 6.11.0' };

function fake(id) {
  const args = process.argv.slice(2);
  const say = (t) => process.stdout.write(`${t}\n`);
  // FAKE_TOOL_DELAY makes each tool take that many milliseconds to write its file, so a screenshot can catch a build half done.
  const write = (file, text) => { const ms = Number(process.env.FAKE_TOOL_DELAY) || 0; if (ms) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  if (process.env.FAKE_TOOL_FAIL === id) { process.stderr.write(`Error: stand-in ${id} was told to fail\n`); process.exit(2); }
  if (id === 'inno') {
    say(VERSIONS.inno);
    if (!args[0] || args[0] === '/?') return;
    const text = fs.readFileSync(args[0], 'utf8');
    const name = (text.match(/^OutputBaseFilename=(.+)$/m) || [])[1];
    write(path.join('Output', `${name.trim()}.exe`), `stand-in Inno Setup installer\n${text.length}\n`);
    say('Successful compile');
  } else if (id === 'nsis') {
    say(VERSIONS.nsis);
    if (!args[0] || args[0] === '-VERSION') return;
    const text = fs.readFileSync(args[0], 'utf8');
    const out = (text.match(/^OutFile "(.+)"$/m) || [])[1].replace(/\\/g, '/');
    write(out, `stand-in NSIS installer\n${text.length}\n`);
  } else if (id === 'wix') {
    say(VERSIONS.wix);
    if (args[0] !== 'build') return;
    const out = args[args.indexOf('-o') + 1];
    write(out, `stand-in WiX MSI\n${fs.readFileSync(args[1], 'utf8').length}\n`);
  } else if (id === 'sevenzip') {
    say(VERSIONS.sevenzip);
    if (args[0] !== 'a') return;
    const dir = path.dirname(args[args.length - 1]);
    const names = fs.readdirSync(dir);
    write(args[3], `7z stand-in archive\n${names.join('\n')}\n`);
  } else if (id === 'signtool') {
    if (args[0] !== 'sign') { say(VERSIONS.signtool); return; }
    const file = args[args.length - 1];
    fs.appendFileSync(file, `\nsigned ${args[args.indexOf('/sha1') + 1]}\n`);
    say(`Successfully signed: ${file}`);
  } else say(VERSIONS[id] || id);
}

// Makes a tools folder with the given stand-ins, and the 7z.sfx module beside 7-Zip.
function makeTools(dir, ids = ['inno', 'nsis', 'wix', 'sevenzip', 'signtool']) {
  fs.mkdirSync(dir, { recursive: true });
  for (const id of ids) fs.writeFileSync(path.join(dir, `fake-${id}.cjs`), `require(${JSON.stringify(__filename)})(${JSON.stringify(id)});\n`);
  if (ids.includes('sevenzip')) fs.writeFileSync(path.join(dir, '7z.sfx'), 'MZ stand-in 7z.sfx module\n');
  return dir;
}

module.exports = fake;
module.exports.makeTools = makeTools;
module.exports.VERSIONS = VERSIONS;

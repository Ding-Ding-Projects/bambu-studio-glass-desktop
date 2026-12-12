// SPDX-License-Identifier: AGPL-3.0-only
// Builds app/ui/lib/melody-catalog.js from the source fork's own melody tables, so the
// app offers exactly the tunes the fork's slicing engine can put into a print.
//
//   node tools/melodies/build-catalog.mjs <folder of the source fork> [--check]
//
// The fork must be at the commit pinned in engine/slicer/fork.json. With --check the
// file is not written; the run fails when the file in the repository is out of date.
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const outFile = path.join(repo, 'app/ui/lib/melody-catalog.js');
const [forkArg, ...rest] = process.argv.slice(2);
if (!forkArg) { console.error('Give the folder of the source fork.'); process.exit(2); }
const fork = path.resolve(forkArg);
const gcodeDir = path.join(fork, 'src/libslic3r/GCode');

const pinned = JSON.parse(await readFile(path.join(repo, 'engine/slicer/fork.json'), 'utf8')).commit;
const head = execFileSync('git', ['-C', fork, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (head !== pinned) { console.error(`The fork is at ${head}, but engine/slicer/fork.json pins ${pinned}.`); process.exit(1); }

// Only literal aggregate tables are read. Anything else stops the build instead of
// silently dropping a tune.
async function rows(source, table) {
  const start = source.indexOf('> ' + table + '{');
  const end = source.indexOf('};', start);
  if (start < 0 || end < 0) throw new Error('Missing melody table ' + table);
  let body = source.slice(source.indexOf('{', start) + 1, end);
  for (const m of [...body.matchAll(/^\s*#include "([\w]+\.inc)"\s*$/gm)]) {
    body = body.replace(m[0], await readFile(path.join(gcodeDir, m[1]), 'utf8'));
  }
  const tokens = body.match(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\s+|true\b|false\b|\d+|L\b|./gs) || [];
  let json = '';
  for (const t of tokens) {
    if (/^\s|^\/\//.test(t) || ['L', '(', ')'].includes(t)) continue;
    json += t === '{' ? '[' : t === '}' ? ']' : t;
  }
  return JSON.parse('[' + json.replace(/,\s*$/, '').replace(/,(\s*[\]}])/g, '$1') + ']');
}

const source = await readFile(path.join(gcodeDir, 'PrintMelodyCatalog.cpp'), 'utf8');
const po = await readFile(path.join(fork, 'bbl/i18n/yue_HK/BambuStudio_yue_HK.po'), 'utf8');
const yue = new Map();
for (const m of po.matchAll(/^msgid ("(?:[^"\\]|\\.)*")\r?\nmsgstr ("(?:[^"\\]|\\.)*")/gm)) yue.set(JSON.parse(m[1]), JSON.parse(m[2]));
const cantonese = (name) => yue.get(name) || '';
// This app says Ink, never filament, and Ink Dispenser, never AMS. The Cantonese labels are
// looked up by the fork's own English names first.
const ink = (s) => s.replace(/^Filament load and ink dispense$/, 'Ink load and dispense').replace(/\bfilament\b/gi, 'Ink').replace(/\bAMS\b/g, 'Ink Dispenser');

const stages = (await rows(source, 'phases')).map(([id, name, defaultTune, claims]) => ({ id, name: ink(name), nameYue: cantonese(name), defaultTune, claims }));
const stageIds = new Set(stages.map((s) => s.id));
const tunes = (await rows(source, 'melodies')).filter(([id]) => id !== 'silent')
  .map(([id, name, stage, season, notes, recommended = false, children = false, aliases = []]) => {
    const good = stageIds.has(stage) && notes.length > 0 && notes.every(([pitch, ticks]) =>
      Number.isInteger(pitch) && (pitch === 0 || (pitch >= 24 && pitch <= 95)) && Number.isInteger(ticks) && ticks > 0 && ticks <= 255);
    if (!good) throw new Error('Invalid melody: ' + id);
    return { id, name: ink(name), nameYue: cantonese(name), stage, season, notes, recommended, children, aliases: aliases.map(ink), aliasesYue: aliases.map(cantonese) };
  });
for (const s of stages) if (!tunes.some((t) => t.id === s.defaultTune && t.stage === s.id)) throw new Error('No default tune for ' + s.id);
const seasons = [['classic', 'Year-round'], ['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn'], ['winter', 'Winter']]
  .map(([id, name]) => ({ id, name, nameYue: cantonese(name) }));
for (const t of tunes) if (!seasons.some((s) => s.id === t.season)) throw new Error('Unknown collection ' + t.season + ' on ' + t.id);

const data = { fork: pinned, stages, seasons, tunes };
const text = `// SPDX-License-Identifier: AGPL-3.0-only
// Made by tools/melodies/build-catalog.mjs from the source fork at commit ${pinned}.
// Do not change it by hand: change the fork, move the pin, and run the script again.
(function (root, data) {
  if (typeof module === 'object' && module.exports) module.exports = data;
  else root.BsgMelodyCatalog = data;
})(typeof self !== 'undefined' ? self : this, ${JSON.stringify(data)});
`;
if (rest.includes('--check')) {
  const now = await readFile(outFile, 'utf8').catch(() => '');
  if (now !== text) { console.error('app/ui/lib/melody-catalog.js is out of date. Run the script without --check.'); process.exit(1); }
  console.log(`The melody catalogue is current: ${tunes.length} tunes over ${stages.length} stages.`);
} else {
  await writeFile(outFile, text);
  console.log(`Wrote ${tunes.length} tunes over ${stages.length} stages.`);
}

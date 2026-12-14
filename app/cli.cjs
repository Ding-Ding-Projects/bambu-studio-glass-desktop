'use strict';
// The bambu-studio-glass command. Setup puts a launcher for it on the user PATH (squirrel.cjs);
// this file reads what the launcher passes on: files to open, --plate, --printer, --version and
// --help. Arguments reach the app as typed, so quotes, spaces and commas in names are kept.
// A second start with files hands them to the window that is already open.
// SPDX-License-Identifier: AGPL-3.0-only
const path = require('node:path');

const OPENABLE = new Set(['.3mf', '.stl', '.obj', '.gcode', '.gco', '.g']);
const MAX_FILES = 20;
const MAX_PLATE = 36;
const MAX_NAME = 80;

// Flags that Electron, Chromium or Squirrel add on their own. They are passed over quietly.
const PASS_OVER = /^--(squirrel-|no-sandbox$|inspect|remote-debugging|enable-|disable-|allow-|original-process-start-time|user-data-dir|lang=|force-|js-flags|v=|vmodule)/;

function parseCommandLine(argv, { defaultApp = false } = {}) {
  const args = Array.isArray(argv) ? argv.slice(defaultApp ? 2 : 1).map(String) : [];
  const out = { action: null, files: [], plate: null, printer: null, problems: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const [flag, inline] = a.startsWith('--') && a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, null];
    const value = () => {
      if (inline !== null) return inline;
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) return null;
      i++;
      return next;
    };
    if (flag === '--version' || flag === '-v') { out.action = out.action || 'version'; continue; }
    if (flag === '--help' || flag === '-h' || flag === '/?') { out.action = 'help'; continue; }
    if (flag === '--plate') {
      const v = value();
      const n = Number(v);
      if (v === null || !Number.isInteger(n) || n < 1 || n > MAX_PLATE) out.problems.push(`--plate needs a plate number from 1 to ${MAX_PLATE}.`);
      else out.plate = n;
      continue;
    }
    if (flag === '--printer') {
      const v = value();
      const name = v === null ? '' : v.trim();
      if (!name || name.length > MAX_NAME || /[\u0000-\u001f\u007f]/.test(name)) out.problems.push(`--printer needs the name of a printer, ${MAX_NAME} characters at most.`);
      else out.printer = name;
      continue;
    }
    if (a.startsWith('-')) {
      if (!PASS_OVER.test(a)) out.problems.push(`${a.slice(0, 40)} is not an option of this command. Try --help.`);
      continue;
    }
    const ext = path.extname(a).toLowerCase();
    if (!OPENABLE.has(ext)) continue; // the app's own path, or a script, when started from source
    if (out.files.length >= MAX_FILES) { out.problems.push(`Only the first ${MAX_FILES} files are opened.`); break; }
    out.files.push(a);
  }
  if (!out.action && (out.files.length || out.plate || out.printer)) out.action = 'open';
  if (out.plate && !out.files.some((f) => path.extname(f).toLowerCase() === '.3mf')) out.problems.push('--plate only applies to a 3MF project.');
  out.problems = [...new Set(out.problems)];
  return out;
}

function versionText(version) { return `Bambu Studio Glass ${version}`; }

function helpText(command = 'bambu-studio-glass') {
  return [
    `Usage: ${command} [files] [--plate N] [--printer NAME]`,
    '',
    'Opens Bambu Studio Glass, or the window that is already open, with the files you name.',
    '',
    '  files            3MF projects, STL or OBJ models and G-code files',
    `  --plate N        show plate N of the 3MF project (1 to ${MAX_PLATE})`,
    '  --printer NAME   open the printer with this name on Device',
    '  --version, -v    print the version',
    '  --help, -h       print this help',
    '',
    'Quotes, spaces and commas in names reach the app as typed.',
  ].join('\n');
}

// Paths are made whole from the folder the command ran in, so a second start can pass them on.
function resolveFiles(files, cwd) { return files.map((f) => path.resolve(cwd || process.cwd(), f)); }

// Turns a request into files the window may open. allow(path, exts) is main's gate for files the
// person named; a missing or refused file becomes a plain sentence, never a silent drop.
const KINDS = { '.3mf': 'project', '.stl': 'model', '.obj': 'model', '.gcode': 'gcode', '.gco': 'gcode', '.g': 'gcode' };
function prepare(req, { allow, exts, exists }) {
  const out = { items: [], plate: req && req.plate || null, printer: req && req.printer || null, problems: [...(req && req.problems || [])] };
  for (const f of (req && Array.isArray(req.files) ? req.files : []).slice(0, MAX_FILES)) {
    const kind = KINDS[path.extname(String(f)).toLowerCase()];
    const name = path.basename(String(f));
    if (!kind) continue;
    if (!exists(f)) { out.problems.push(`${name} was not found.`); continue; }
    const ok = allow(f, exts[kind]);
    if (ok) out.items.push({ kind, path: ok, name });
    else out.problems.push(`${name} cannot be opened.`);
  }
  return out;
}

// The user PATH as the command line page shows it: each entry, and whether it is ours.
function pathEntries(value, ours, { windows = process.platform === 'win32' } = {}) {
  const sep = windows ? ';' : ':';
  const norm = (p) => { const t = p.trim().replace(/[\\/]+$/, ''); return windows ? t.toLowerCase() : t; };
  return String(value || '').split(sep).filter((p) => p.trim()).slice(0, 200)
    .map((p) => ({ path: p, ours: !!ours && norm(p) === norm(ours) }));
}

module.exports = { parseCommandLine, versionText, helpText, resolveFiles, prepare, pathEntries, OPENABLE, MAX_FILES, MAX_PLATE };

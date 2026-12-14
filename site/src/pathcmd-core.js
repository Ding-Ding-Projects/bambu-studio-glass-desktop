// Rules for the page "Command on PATH example". These are the app's own rules, copied from
// app/squirrel.cjs (adding and removing the one PATH entry, the launcher file) and app/cli.cjs
// (what the command reads from its arguments), so the page and the installer agree. Windows splits
// a command line into arguments by its standard rules; splitArgs follows them. Nothing here touches
// the computer: the PATH is a sample value in the tab.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const COMMAND = 'bambu-studio-glass';
  const MARK = 'rem bambu-studio-glass launcher';
  const OPENABLE = new Set(['.3mf', '.stl', '.obj', '.gcode', '.gco', '.g']);
  const KINDS = { '.3mf': 'project', '.stl': 'model', '.obj': 'model', '.gcode': 'G-code', '.gco': 'G-code', '.g': 'G-code' };
  const MAX_FILES = 20;
  const MAX_PLATE = 36;
  const MAX_NAME = 80;
  const PASS_OVER = /^--(squirrel-|no-sandbox$|inspect|remote-debugging|enable-|disable-|allow-|original-process-start-time|user-data-dir|lang=|force-|js-flags|v=|vmodule)/;

  // squirrel.cjs
  const splitPath = (value) => (value ? value.split(';') : []);
  const samePath = (a, b) => {
    const norm = (p) => p.trim().replace(/[\\/]+$/, '').toLowerCase();
    return norm(a) === norm(b);
  };
  const addEntry = (value, entry) => {
    const parts = splitPath(value);
    if (parts.some((p) => p && samePath(p, entry))) return value;
    if (!value) return entry;
    return value.endsWith(';') ? value + entry : value + ';' + entry;
  };
  const removeEntry = (value, entry) => {
    const parts = splitPath(value);
    const kept = parts.filter((p) => !(p && samePath(p, entry)));
    return kept.length === parts.length ? value : kept.join(';');
  };
  const launcherText = (exePath) => ['@echo off', MARK, `"${exePath}" %*`, 'exit /b %ERRORLEVEL%', ''].join('\r\n');
  const binDir = (localAppData) => `${String(localAppData).replace(/[\\/]+$/, '')}\\BambuStudioGlass\\bin`;
  const exeIn = (localAppData, version) => `${String(localAppData).replace(/[\\/]+$/, '')}\\BambuStudioGlass\\app-${version}\\BambuStudioGlass.exe`;

  // path.win32.extname, enough for file names
  const extname = (p) => {
    const base = String(p).split(/[\\/]/).pop();
    const dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(dot) : '';
  };
  const basename = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p);

  // cli.cjs parseCommandLine, given the arguments after the program name
  const parse = (args) => {
    args = Array.isArray(args) ? args.map(String) : [];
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
      const ext = extname(a).toLowerCase();
      if (!OPENABLE.has(ext)) continue;
      if (out.files.length >= MAX_FILES) { out.problems.push(`Only the first ${MAX_FILES} files are opened.`); break; }
      out.files.push(a);
    }
    if (!out.action && (out.files.length || out.plate || out.printer)) out.action = 'open';
    if (out.plate && !out.files.some((f) => extname(f).toLowerCase() === '.3mf')) out.problems.push('--plate only applies to a 3MF project.');
    out.problems = [...new Set(out.problems)];
    return out;
  };
  const versionText = (version) => `Bambu Studio Glass ${version}`;
  const helpText = (command = COMMAND) => [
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

  // The standard Windows rules for splitting a command line (what every program receives):
  // spaces and tabs part arguments outside quotes; 2n backslashes before a quote give n and the
  // quote opens or closes; 2n+1 give n and a plain quote; "" inside quotes is a plain quote;
  // other backslashes stay as typed. The program name ends at the first space, or at its closing
  // quote, with no escapes.
  const splitLine = (line) => {
    const s = String(line);
    let i = 0;
    while (s[i] === ' ' || s[i] === '\t') i++;
    let prog = '';
    if (s[i] === '"') { i++; while (i < s.length && s[i] !== '"') prog += s[i++]; if (s[i] === '"') i++; }
    else { while (i < s.length && s[i] !== ' ' && s[i] !== '\t') prog += s[i++]; }
    const args = [];
    for (;;) {
      while (s[i] === ' ' || s[i] === '\t') i++;
      if (i >= s.length) break;
      let cur = '';
      let quoted = false;
      while (i < s.length) {
        const c = s[i];
        if (!quoted && (c === ' ' || c === '\t')) break;
        if (c === '\\') {
          let n = 0;
          while (s[i] === '\\') { n++; i++; }
          if (s[i] === '"') {
            cur += '\\'.repeat(Math.floor(n / 2));
            if (n % 2) { cur += '"'; i++; }
          } else cur += '\\'.repeat(n);
          continue;
        }
        if (c === '"') {
          if (quoted && s[i + 1] === '"') { cur += '"'; i += 2; continue; }
          quoted = !quoted;
          i++;
          continue;
        }
        cur += c;
        i++;
      }
      args.push(cur);
    }
    return { prog, args };
  };

  // A Windows path made whole from the folder the command ran in (path.win32.resolve, simply)
  const resolve = (cwd, f) => {
    const p = String(f).replace(/\//g, '\\');
    const abs = /^[A-Za-z]:\\/.test(p) || p.startsWith('\\\\');
    const joined = abs ? p : `${String(cwd).replace(/\\+$/, '')}\\${p}`;
    const m = joined.match(/^([A-Za-z]:|\\\\[^\\]+\\[^\\]+)(.*)$/);
    const root = m ? m[1] : '';
    const out = [];
    for (const part of (m ? m[2] : joined).split('\\')) {
      if (!part || part === '.') continue;
      if (part === '..') out.pop(); else out.push(part);
    }
    return `${root}\\${out.join('\\')}`;
  };

  // cli.cjs pathEntries for Windows, with what the page marks on each entry
  const entries = (value, ours) => String(value || '').split(';').filter((p) => p.trim()).slice(0, 200).map((p) => ({
    path: p,
    ours: !!ours && samePath(p, ours),
    variable: /%[^%]+%/.test(p),
    long: p.length > 120,
  }));

  // What one typed line does in a terminal whose PATH was read when it opened
  const MSG_NOT_FOUND = (name) => `${name} : The term '${name}' is not recognized as the name of a cmdlet, function, script file, or operable program.`;
  const run = (line, { termPath, bin, version, cwd, windowOpen }) => {
    const { prog, args } = splitLine(line);
    const name = prog.replace(/\.(cmd|bat|exe)$/i, '');
    if (!prog) return { kind: 'empty', lines: [] };
    if (name.toLowerCase() !== COMMAND) return { kind: 'other', lines: [`This sample terminal only runs ${COMMAND}.`], args, prog };
    if (!entries(termPath).some((e) => samePath(e.path, bin))) {
      return { kind: 'missing', args, prog, lines: [MSG_NOT_FOUND(prog)] };
    }
    const req = parse(args);
    const res = { kind: req.action || 'none', args, prog, req, lines: [], opens: [], handedOver: false, exit: 0 };
    if (req.action === 'help') { res.lines = helpText().split('\n'); return res; }
    if (req.action === 'version') { res.lines = [versionText(version)]; return res; }
    if (req.problems.length) { res.lines = req.problems.slice(); res.exit = 2; }
    if (req.action === 'open' || !req.action) {
      res.opens = req.files.map((f) => ({ name: basename(f), path: resolve(cwd, f), kind: KINDS[extname(f).toLowerCase()] || 'file' }));
      res.handedOver = !!windowOpen;
    }
    return res;
  };

  // A sample user PATH, unexpanded as the registry keeps it
  const SAMPLE_PATH = [
    '%USERPROFILE%\\AppData\\Local\\Microsoft\\WindowsApps',
    'C:\\Users\\you\\.cargo\\bin',
    '%USERPROFILE%\\bin',
    'C:\\Users\\you\\AppData\\Local\\Programs\\Microsoft VS Code\\bin',
    'C:\\Users\\you\\AppData\\Local\\Programs\\Tools With A Very Long Folder Name\\version 12.4.1 long term support release\\shared\\command line helpers\\bin',
  ].join(';');
  const LOCAL = 'C:\\Users\\you\\AppData\\Local';

  const api = { COMMAND, MARK, MAX_PLATE, MAX_FILES, splitPath, samePath, addEntry, removeEntry, launcherText, binDir, exeIn, extname, parse, versionText, helpText, splitLine, resolve, entries, run, SAMPLE_PATH, LOCAL };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.BSG_PATHCMD = Object.freeze(api);
})();

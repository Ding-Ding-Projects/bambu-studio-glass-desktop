'use strict';
// Installer studio, main side: reads the payload folder (names and sizes), finds the installer
// toolchains on this PC and checks their versions against the pins, writes the Inno Setup, NSIS and
// WiX scripts from the shared plan, runs the tools that are here, makes the portable zip and the
// 7-Zip self-extractor, signs with a certificate already in the Windows store, and can instead write a
// GitHub Actions workflow or build inside a throwaway test machine that this app made.
// SPDX-License-Identifier: AGPL-3.0-only
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const os = require('node:os');
const IN = require('./ui/lib/installer-core.js');
const { crc32 } = require('./cloud/unzip.cjs');
const { asTool, run, makeVbox, findTool } = require('./testvm.cjs');

const MAX_FILES = 50000;
const ZIP_LIMIT = 4 * 1024 ** 3 - 1; // a zip without the 64-bit extension
const FILE_LIMIT = 2 * 1024 ** 3 - 1;

// The toolchains, the version each is pinned to, and where Windows keeps them.
const TOOLS = {
  inno: { names: ['ISCC'], pin: '6.3', label: 'Inno Setup', places: (e) => [[e.pf86, 'Inno Setup 6', 'ISCC.exe'], [e.pf, 'Inno Setup 6', 'ISCC.exe'], [e.local, 'Programs', 'Inno Setup 6', 'ISCC.exe']], ver: ['/?'] },
  nsis: { names: ['makensis'], pin: '3.10', label: 'NSIS', places: (e) => [[e.pf86, 'NSIS', 'makensis.exe'], [e.pf, 'NSIS', 'makensis.exe']], ver: ['-VERSION'] },
  wix: { names: ['wix'], pin: '5.0', label: 'WiX Toolset', places: (e) => [[e.home, '.dotnet', 'tools', 'wix.exe']], ver: ['--version'] },
  squirrel: { names: ['Squirrel'], pin: '2.0', label: 'Squirrel.Windows', places: () => [], ver: ['--help'] },
  nuget: { names: ['nuget'], pin: '', label: 'NuGet', places: () => [], ver: ['help'] },
  sevenzip: { names: ['7z', '7zz'], pin: '24.08', label: '7-Zip', places: (e) => [[e.pf, '7-Zip', '7z.exe'], [e.pf86, '7-Zip', '7z.exe']], ver: [] },
  signtool: { names: ['signtool'], pin: '', label: 'SignTool', places: (e) => kits(e, 'signtool.exe'), ver: ['/?'] },
  makeappx: { names: ['makeappx'], pin: '', label: 'MakeAppx', places: (e) => kits(e, 'makeappx.exe'), ver: ['/?'] },
};
function kits(e, exe) {
  const base = path.join(e.pf86, 'Windows Kits', '10', 'bin');
  let vers = [];
  try { vers = fs.readdirSync(base).filter((v) => /^10\./.test(v)).sort().reverse(); } catch { /* no SDK */ }
  return vers.map((v) => [base, v, 'x64', exe]);
}

// Finds one toolchain. BSG_INST_TOOLS names a folder of stand-ins (fake-<id>.cjs) for the tests.
function findChain(id, env = process.env, platform = process.platform, exists = fs.existsSync) {
  if (env.BSG_INST_TOOLS) {
    const p = path.join(env.BSG_INST_TOOLS, `fake-${id}.cjs`);
    return exists(p) ? { ...asTool(p), path: p } : null;
  }
  const t = TOOLS[id];
  const e = { pf: env.ProgramFiles || 'C:\\Program Files', pf86: env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', local: env.LOCALAPPDATA || '', home: env.USERPROFILE || env.HOME || '' };
  const exts = platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    for (const n of t.names) for (const x of exts) { const p = path.join(dir, n + x); if (exists(p)) return { ...asTool(p), path: p }; }
  }
  if (platform !== 'win32') return null;
  const hit = t.places(e).map((parts) => path.join(...parts)).find((p) => parts0(p) && exists(p));
  return hit ? { ...asTool(hit), path: hit } : null;
}
const parts0 = (p) => !!p && !p.startsWith(path.sep + path.sep);

const verOf = (text) => ((String(text).match(/(\d+\.\d+(?:\.\d+)?)/) || [])[1]) || '';
const pinOk = (found, pin) => !pin || !found || found === pin || found.startsWith(`${pin}.`);

async function toolchains(env = process.env, platform = process.platform) {
  const out = {};
  for (const id of Object.keys(TOOLS)) {
    const t = findChain(id, env, platform);
    if (!t) { out[id] = { found: false, label: TOOLS[id].label, pin: TOOLS[id].pin }; continue; }
    const r = await run(t, TOOLS[id].ver, { timeoutMs: 20000 });
    const version = verOf(`${r.out}\n${r.err}`);
    out[id] = { found: true, label: TOOLS[id].label, pin: TOOLS[id].pin, version, pinned: pinOk(version, TOOLS[id].pin), path: t.path };
  }
  if (out.sevenzip.found) {
    const sfx = path.join(path.dirname(out.sevenzip.path), '7z.sfx');
    out.sevenzip.sfx = fs.existsSync(sfx) ? sfx : '';
  }
  return out;
}

// Electron reads a .asar file as a folder; a payload holds them as plain files, so they are read as such.
const plain = (fn) => { const was = process.noAsar; process.noAsar = true; try { return fn(); } finally { process.noAsar = was; } };

// ---------- The payload: names and sizes only ----------
const scanPayload = (dir) => plain(() => scanPayload1(dir));
function scanPayload1(dir) {
  const root = path.resolve(dir);
  if (!fs.statSync(root).isDirectory()) throw new Error('Pick a folder of the files to install.');
  const files = [];
  const walk = (abs, rel) => {
    for (const d of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (d.isSymbolicLink()) continue;
      const a = path.join(abs, d.name); const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) walk(a, r);
      else if (d.isFile()) {
        if (files.length >= MAX_FILES) throw new Error(`The folder holds more than ${MAX_FILES.toLocaleString('en')} files. Pick the folder of the built app itself.`);
        files.push({ path: r, size: fs.statSync(a).size });
      }
    }
  };
  walk(root, '');
  return { dir: root, files, count: files.length, bytes: files.reduce((n, f) => n + f.size, 0) };
}

// ---------- A zip written one file at a time ----------
// entries: [{ name, abs, size }]. Each file is read and deflated on its own, so memory stays small.
const zipFiles = (entries, outFile, opts) => plain(() => zipFiles1(entries, outFile, opts));
function zipFiles1(entries, outFile, { onFile = () => {} } = {}) {
  const files = entries;
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > ZIP_LIMIT) throw new Error('The files come to more than 4 GB, which a zip here cannot hold.');
  const big = files.find((f) => f.size > FILE_LIMIT);
  if (big) throw new Error(`${big.name} is over 2 GB, which a zip here cannot hold.`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = `${outFile}.part`;
  const fd = fs.openSync(tmp, 'w');
  const dirEntries = [];
  const now = new Date();
  const dos = (((now.getFullYear() - 1980) << 25) | ((now.getMonth() + 1) << 21) | (now.getDate() << 16) | (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) >>> 0;
  let at = 0;
  try {
    files.forEach((f, i) => {
      const raw = fs.readFileSync(f.abs);
      const body = zlib.deflateRawSync(raw, { level: 6 });
      const name = Buffer.from(f.name, 'utf8');
      const crc = crc32(raw);
      const head = Buffer.alloc(30);
      head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
      head.writeUInt32LE(dos, 10); head.writeUInt32LE(crc, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(raw.length, 22);
      head.writeUInt16LE(name.length, 26); head.writeUInt16LE(0, 28);
      fs.writeSync(fd, head); fs.writeSync(fd, name); fs.writeSync(fd, body);
      dirEntries.push({ name, crc, csize: body.length, size: raw.length, at });
      at += 30 + name.length + body.length;
      onFile(i + 1, files.length);
    });
    const start = at;
    for (const e of dirEntries) {
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
      c.writeUInt32LE(dos, 12); c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.csize, 20); c.writeUInt32LE(e.size, 24);
      c.writeUInt16LE(e.name.length, 28); c.writeUInt32LE(e.at, 42);
      fs.writeSync(fd, c); fs.writeSync(fd, e.name);
      at += 46 + e.name.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dirEntries.length, 8); end.writeUInt16LE(dirEntries.length, 10);
    end.writeUInt32LE(at - start, 12); end.writeUInt32LE(start, 16);
    fs.writeSync(fd, end);
  } catch (e) { fs.closeSync(fd); fs.rmSync(tmp, { force: true }); throw e; }
  fs.closeSync(fd);
  fs.renameSync(tmp, outFile);
  return outFile;
}
const zipFolder = (dir, files, outFile, { top = '', onFile } = {}) => zipFiles(files.map((f) => ({ name: top ? `${top}/${f.path}` : f.path, abs: path.join(dir, ...f.path.split('/')), size: f.size })), outFile, { onFile });

// ---------- The plan kept between visits ----------
const ORDER = ['inno', 'nsis', 'wix', 'squirrel', 'sevenzip', 'portable', 'msix'];
function makeStore(file) {
  const blank = () => ({ m: IN.defaults({ name: 'Bambu Studio Glass', version: '0.1.0', publisher: 'Ding-Ding Projects' }), payload: '', out: '', formats: { inno: true, nsis: true, wix: true, squirrel: false, sevenzip: true, portable: true, msix: false }, buildOn: 'pc', signing: { on: false, thumb: '' }, vm: '' });
  let cur = null;
  const get = () => {
    if (cur) return cur;
    cur = blank();
    try {
      const o = JSON.parse(fs.readFileSync(file, 'utf8'));
      const m = IN.open(JSON.stringify({ kind: IN.KIND, ...o.m, files: [] }));
      cur = { ...cur, ...o, m: { ...m, files: [] }, formats: { ...cur.formats, ...(o.formats || {}), msix: false }, signing: { on: !!o.signing?.on, thumb: String(o.signing?.thumb || '').replace(/[^0-9A-Fa-f]/g, '').slice(0, 40) } };
      if (!['pc', 'github', 'vm'].includes(cur.buildOn)) cur.buildOn = 'pc';
    } catch { /* first visit */ }
    return cur;
  };
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); const { m, ...rest } = cur; fs.writeFileSync(file, JSON.stringify({ ...rest, m: { ...m, files: [] } }, null, 1)); };
  return { get, save, set(next) { cur = next; save(); return cur; } };
}

// ---------- What the build writes ----------
const relSource = (outDir, payload) => {
  const r = path.relative(outDir, payload).split(path.sep).join('/');
  return r || '.';
};
function nuspec(m) {
  const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const id = m.output.replace(/-Setup$/, '').replace(/[^A-Za-z0-9.]/g, '') || 'App';
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<package xmlns="http://schemas.microsoft.com/packaging/2010/07/nuspec.xsd">',
    '  <metadata>', `    <id>${x(id)}</id>`, `    <version>${x(m.version)}</version>`, `    <authors>${x(m.publisher || m.name)}</authors>`,
    `    <description>${x(m.name)}</description>`, '  </metadata>',
    '  <files>', `    <file src="${x(m.source.replace(/\//g, '\\'))}\\**" target="lib\\net45" />`, '  </files>', '</package>', '',
  ].join('\n');
}
function workflow(m, formats) {
  const steps = [
    'name: Build installers', '', 'on:', '  workflow_dispatch:', '', 'jobs:', '  build:', '    runs-on: windows-latest', '    steps:',
    '      - uses: actions/checkout@v4',
  ];
  if (formats.includes('inno')) steps.push('      - name: Inno Setup', '        run: |', '          choco install innosetup -y --no-progress', '          & "${env:ProgramFiles(x86)}\\Inno Setup 6\\ISCC.exe" setup.iss');
  if (formats.includes('nsis')) steps.push('      - name: NSIS', '        run: |', '          choco install nsis -y --no-progress', '          & "${env:ProgramFiles(x86)}\\NSIS\\makensis.exe" setup.nsi');
  if (formats.includes('wix')) steps.push('      - name: WiX MSI', '        run: |', '          dotnet tool install --global wix --version 5.0.2', '          wix extension add -g WixToolset.UI.wixext/5.0.2', `          wix build Package.wxs -ext WixToolset.UI.wixext -o Output\\${m.output}.msi`);
  steps.push('      - uses: actions/upload-artifact@v4', '        with:', '          name: installers', '          path: Output/', '');
  return [`# Builds the ${m.name} ${m.version} installers on GitHub's Windows runner.`, '# Commit this file under .github/workflows/ with the scripts and the payload folder.', ...steps].join('\n');
}
// The PowerShell a test machine runs: unpack the build folder, then run each compiler found there.
function vmScript(m, formats) {
  const L = ["$ErrorActionPreference = 'Continue'", '# bsg-build', '$root = "C:\\Users\\Public\\bsg-build"', 'Remove-Item -Recurse -Force "$root\\work" -ErrorAction SilentlyContinue',
    'Expand-Archive -Path "$root\\bsg-build.zip" -DestinationPath "$root\\work" -Force', 'Set-Location "$root\\work"'];
  const tool = (id, exe, args) => L.push(`$t = Get-Command ${exe} -ErrorAction SilentlyContinue; if (-not $t) { $t = Get-Item ${args.place} -ErrorAction SilentlyContinue }`,
    `if ($t) { & $t.Source ${args.run}; if ($LASTEXITCODE -eq 0) { "built ${id}" } else { "failed ${id}" } } else { "missing ${id}" }`);
  if (formats.includes('inno')) tool('inno', 'ISCC.exe', { place: '"${env:ProgramFiles(x86)}\\Inno Setup 6\\ISCC.exe"', run: 'setup.iss' });
  if (formats.includes('nsis')) tool('nsis', 'makensis.exe', { place: '"${env:ProgramFiles(x86)}\\NSIS\\makensis.exe"', run: 'setup.nsi' });
  if (formats.includes('wix')) tool('wix', 'wix.exe', { place: '"$env:USERPROFILE\\.dotnet\\tools\\wix.exe"', run: `build Package.wxs -ext WixToolset.UI.wixext -o Output\\${m.output}.msi` });
  L.push('Get-ChildItem Output -File -ErrorAction SilentlyContinue | ForEach-Object { "file $($_.Name) $($_.Length)" }');
  return L.join('\r\n');
}

const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
const SCRIPT_TOOL = { inno: 'inno', nsis: 'nsis', wix: 'wix' };
const argsFor = (id, file, m) => (id === 'inno' ? [file] : id === 'nsis' ? [file] : ['build', file, '-ext', 'WixToolset.UI.wixext', '-o', path.join('Output', `${m.output}.msi`)]);
const outFileOf = (id, outDir, m) => path.join(outDir, 'Output', id === 'wix' ? `${m.output}.msi` : `${forFmt(m, id).output}.exe`);
// Inno Setup and NSIS both make a .exe, so the NSIS one carries its own name.
const forFmt = (m, id) => (id === 'nsis' ? { ...m, output: `${m.output}-NSIS`.slice(0, 80) } : m);

// Builds every chosen format. onStep({ id, state, text, file, size }) for each, state working|done|script|skip|fail.
async function build(plan, payload, tools, { onStep = () => {}, vbox = null, cred = null } = {}) {
  if (!payload || !payload.files.length) throw new Error('Pick the folder of files to install first.');
  const outDir = plan.out || path.join(path.dirname(payload.dir), `${path.basename(payload.dir)}-installers`);
  fs.mkdirSync(outDir, { recursive: true });
  const m = IN.defaults({ ...plan.m, files: payload.files, source: relSource(outDir, payload.dir) });
  m.exe = plan.m.exe && payload.files.some((f) => f.path === plan.m.exe) ? plan.m.exe : m.exe;
  const want = ORDER.filter((id) => plan.formats[id] && id !== 'msix');
  const results = [];
  const step = (r) => { const i = results.findIndex((x) => x.id === r.id); if (i >= 0) results[i] = { ...results[i], ...r }; else results.push(r); onStep(r); };
  const run1 = async (t, args) => run(t, args, { timeoutMs: 30 * 60000 });
  const sign = async (id, file) => {
    if (!plan.signing.on || !file) return '';
    if (!tools.signtool?.found) return ' Not signed: SignTool was not found.';
    const r = await run1({ ...asTool(tools.signtool.path) }, ['sign', '/sha1', plan.signing.thumb, '/fd', 'SHA256', file]);
    return r.code === 0 ? ' Signed.' : ` Signing failed: ${(r.err || r.out).trim().split(/\r?\n/).pop()}`;
  };
  // The scripts come first: every way of building uses them.
  const scripts = {};
  for (const id of want.filter((x) => SCRIPT_TOOL[x])) {
    const w = IN.write(forFmt(m, id), id);
    if (!w.ok) { step({ id, state: 'fail', text: w.problems[0].text }); continue; }
    fs.writeFileSync(path.join(outDir, w.file), w.text);
    scripts[id] = w.file;
  }
  if (plan.buildOn === 'github') {
    fs.writeFileSync(path.join(outDir, 'build-installers.yml'), workflow(m, Object.keys(scripts)));
    for (const id of want) {
      if (scripts[id]) step({ id, state: 'script', text: `${scripts[id]} written; the workflow builds it on GitHub.`, file: path.join(outDir, scripts[id]) });
      else if (!results.some((r) => r.id === id)) step({ id, state: 'skip', text: 'Not built by the workflow: it needs the files on a PC.' });
    }
    return { outDir, results, workflow: path.join(outDir, 'build-installers.yml') };
  }
  if (plan.buildOn === 'vm') {
    if (!vbox) throw new Error('VirtualBox was not found, so there is no test machine to build in.');
    const zipFile = path.join(os.tmpdir(), `bsg-build-${process.pid}-${Date.now()}`, 'bsg-build.zip');
    for (const id of Object.keys(scripts)) step({ id, state: 'working', text: 'Copying into the test machine' });
    // One zip with the scripts at the top and the payload in the folder the scripts name.
    const src = m.source === '.' ? '' : `${m.source.split('/').filter((x) => x !== '..').join('/') || path.basename(payload.dir)}/`;
    m.source = src ? src.slice(0, -1) : '.';
    fs.mkdirSync(path.dirname(zipFile), { recursive: true });
    for (const id of Object.keys(scripts)) fs.writeFileSync(path.join(path.dirname(zipFile), scripts[id]), IN.write(forFmt(m, id), id).text);
    const staged = [
      ...Object.values(scripts).map((s) => ({ name: s, abs: path.join(path.dirname(zipFile), s), size: sizeOf(path.join(path.dirname(zipFile), s)) })),
      ...payload.files.map((f) => ({ name: `${src}${f.path}`, abs: path.join(payload.dir, ...f.path.split('/')), size: f.size })),
    ];
    try {
      zipFiles(staged, zipFile);
      await vbox.copyIn(plan.vm, [zipFile], { user: cred.user, password: cred.password, to: 'C:\\Users\\Public\\bsg-build' });
      const r = await vbox.runPs(plan.vm, vmScript(m, Object.keys(scripts)), cred);
      for (const id of Object.keys(scripts)) {
        const ok = r.lines.includes(`built ${id}`); const missing = r.lines.includes(`missing ${id}`);
        step({ id, state: ok ? 'done' : missing ? 'script' : 'fail', text: ok ? 'Built inside the test machine, in C:\\Users\\Public\\bsg-build\\work\\Output.' : missing ? `${TOOLS[id].label} is not installed in the test machine; the script is written here.` : 'The tool inside the test machine stopped with an error.' });
      }
    } finally { fs.rmSync(path.dirname(zipFile), { recursive: true, force: true }); }
    for (const id of want.filter((x) => !SCRIPT_TOOL[x])) step({ id, state: 'skip', text: 'Built on this PC only.' });
    return { outDir, results };
  }
  // This PC.
  for (const id of want) {
    if (results.some((r) => r.id === id && r.state === 'fail')) continue;
    if (SCRIPT_TOOL[id]) {
      if (!tools[id]?.found) { step({ id, state: 'script', text: `${scripts[id]} written. ${TOOLS[id].label} is not on this PC, so build it where it is.`, file: path.join(outDir, scripts[id]) }); continue; }
      step({ id, state: 'working', text: `Running ${TOOLS[id].label}` });
      const r = await run1({ ...asTool(tools[id].path), cwd: outDir }, argsFor(id, scripts[id], m));
      const file = outFileOf(id, outDir, m);
      if (r.code !== 0 || !fs.existsSync(file)) { step({ id, state: 'fail', text: `${TOOLS[id].label} stopped: ${(r.err || r.out).trim().split(/\r?\n/).filter(Boolean).pop() || 'no reason given'}` }); continue; }
      step({ id, state: 'done', text: `Built.${await sign(id, file)}`, file, size: sizeOf(file) });
    } else if (id === 'portable') {
      step({ id, state: 'working', text: 'Packing the files' });
      try {
        const file = zipFolder(payload.dir, payload.files, path.join(outDir, 'Output', `${m.output.replace(/-Setup$/, '')}-portable.zip`), { top: m.folder, onFile: (n, t) => { if (n % 50 === 0 || n === t) onStep({ id, state: 'working', text: `Packing the files, ${n} of ${t}`, f: n / t }); } });
        step({ id, state: 'done', text: 'Packed.', file, size: sizeOf(file) });
      } catch (e) { step({ id, state: 'fail', text: e.message }); }
    } else if (id === 'sevenzip') {
      if (!tools.sevenzip?.found) { step({ id, state: 'skip', text: '7-Zip is not on this PC.' }); continue; }
      if (!tools.sevenzip.sfx) { step({ id, state: 'skip', text: '7-Zip is here but its 7z.sfx module is not beside it.' }); continue; }
      step({ id, state: 'working', text: 'Running 7-Zip' });
      const arc = path.join(outDir, 'Output', 'payload.7z');
      fs.mkdirSync(path.dirname(arc), { recursive: true }); fs.rmSync(arc, { force: true });
      const r = await run1(asTool(tools.sevenzip.path), ['a', '-t7z', '-mx=7', arc, path.join(payload.dir, '*')]);
      if (r.code !== 0 || !fs.existsSync(arc)) { step({ id, state: 'fail', text: `7-Zip stopped: ${(r.err || r.out).trim().split(/\r?\n/).pop() || 'no reason given'}` }); continue; }
      const file = path.join(outDir, 'Output', `${m.output.replace(/-Setup$/, '')}-sfx.exe`);
      fs.writeFileSync(file, Buffer.concat([fs.readFileSync(tools.sevenzip.sfx), fs.readFileSync(arc)]));
      fs.rmSync(arc, { force: true });
      step({ id, state: 'done', text: `Built.${await sign(id, file)}`, file, size: sizeOf(file) });
    } else if (id === 'squirrel') {
      const spec = path.join(outDir, `${m.output.replace(/-Setup$/, '')}.nuspec`);
      fs.writeFileSync(spec, nuspec(m));
      if (!tools.squirrel?.found || !tools.nuget?.found) { step({ id, state: 'script', text: `${path.basename(spec)} written. Squirrel needs NuGet and Squirrel.exe on this PC.`, file: spec }); continue; }
      step({ id, state: 'working', text: 'Running NuGet and Squirrel' });
      const p = await run1({ ...asTool(tools.nuget.path), cwd: outDir }, ['pack', spec, '-OutputDirectory', 'Output']);
      const pkg = fs.existsSync(path.join(outDir, 'Output')) ? fs.readdirSync(path.join(outDir, 'Output')).find((f) => /\.nupkg$/.test(f)) : '';
      if (p.code !== 0 || !pkg) { step({ id, state: 'fail', text: 'NuGet could not pack the files.' }); continue; }
      const q = await run1({ ...asTool(tools.squirrel.path), cwd: outDir }, ['--releasify', path.join('Output', pkg), '--releaseDir', path.join('Output', 'Squirrel')]);
      const file = path.join(outDir, 'Output', 'Squirrel', 'Setup.exe');
      if (q.code !== 0 || !fs.existsSync(file)) { step({ id, state: 'fail', text: 'Squirrel stopped while making Setup.exe.' }); continue; }
      step({ id, state: 'done', text: `Built.${await sign(id, file)}`, file, size: sizeOf(file) });
    }
  }
  return { outDir, results };
}
// ---------- IPC ----------
function registerInstallerIpc({ ipcMain, dialog, shell, app, getWin, env = process.env }) {
  const store = makeStore(path.join(app.getPath('userData'), 'installer-studio.json'));
  const send = (ch, v) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, v); };
  let tools = null; let payload = null; let busy = false;
  // Every answer is { ok: true, ... } or { ok: false, error }, so the page can say what went wrong.
  const handle = (ch, fn) => ipcMain.handle(ch, async (...a) => { try { const r = await fn(...a); return r && typeof r === 'object' ? { ok: true, ...r } : { ok: true, value: r }; } catch (e) { return { ok: false, error: e.message }; } });
  const fromApp = () => (env.BSG_INST_APP ? env.BSG_INST_APP : app.isPackaged ? path.dirname(process.execPath) : '');
  const vbTool = findTool('vbox', env);
  const vbox = vbTool ? makeVbox(vbTool) : null;
  const loadPayload = () => {
    const p = store.get().payload;
    if (!p) { payload = null; return; }
    try { payload = scanPayload(p); } catch (e) { payload = { dir: p, files: [], count: 0, bytes: 0, error: e.message }; }
  };
  const machines = async () => {
    if (!vbox) return [];
    try { return (await vbox.list()).filter((x) => x.mine && /windows/i.test(x.os)).map((x) => ({ id: x.id, name: x.name, running: x.state === 'running', os: x.os })); } catch { return []; }
  };
  const view = async () => {
    if (!tools) tools = await toolchains(env);
    if (payload === null && store.get().payload) loadPayload();
    const plan = store.get();
    return { platform: process.platform, plan, payload, tools, fromApp: fromApp(), vms: await machines(), outDefault: payload ? path.join(path.dirname(payload.dir), `${path.basename(payload.dir)}-installers`) : '' };
  };
  handle('inst:state', async (_e, again) => { if (again) { tools = null; loadPayload(); } return view(); });
  handle('inst:set', async (_e, patch) => {
    const cur = store.get();
    const p = patch || {};
    const next = { ...cur };
    if (p.m) {
      const m = { ...cur.m, ...p.m, pages: { ...cur.m.pages, ...(p.m.pages || {}) }, options: { ...cur.m.options, ...(p.m.options || {}) } };
      next.m = { ...IN.open(JSON.stringify({ kind: IN.KIND, ...m, files: [] })), files: [], exe: typeof m.exe === 'string' ? IN.normPath(m.exe) : '' };
    }
    if (p.formats) next.formats = { ...cur.formats, ...Object.fromEntries(Object.entries(p.formats).filter(([k]) => ORDER.includes(k) && k !== 'msix').map(([k, v]) => [k, !!v])) };
    if (p.buildOn && ['pc', 'github', 'vm'].includes(p.buildOn)) next.buildOn = p.buildOn;
    if (p.signing) next.signing = { on: !!p.signing.on, thumb: String(p.signing.thumb ?? cur.signing.thumb).replace(/[^0-9A-Fa-f]/g, '').slice(0, 40).toUpperCase() };
    if (typeof p.vm === 'string') next.vm = p.vm;
    store.set(next);
    return view();
  });
  handle('inst:pick-payload', async (_e, given) => {
    let dir = given === 'app' ? fromApp() : '';
    if (given !== 'app') {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Pick the folder of files to install', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths.length) return view();
      dir = r.filePaths[0];
    }
    if (!dir) throw new Error('This copy of the app is not an installed build, so pick a folder instead.');
    payload = scanPayload(dir);
    const cur = store.get();
    const top = payload.files.find((f) => !f.path.includes('/') && /\.exe$/i.test(f.path)) || payload.files.find((f) => /\.exe$/i.test(f.path));
    const exe = cur.m.exe && payload.files.some((f) => f.path === cur.m.exe) ? cur.m.exe : top ? top.path : '';
    const lic = payload.files.find((f) => /^(licen[cs]e|copying)(\.txt|\.md)?$/i.test(f.path));
    let licence = cur.m.licence;
    if (!licence && lic && lic.size < 200000) licence = fs.readFileSync(path.join(payload.dir, lic.path), 'utf8');
    store.set({ ...cur, payload: payload.dir, m: { ...cur.m, exe, licence } });
    return view();
  });
  handle('inst:pick-licence', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Pick the licence text', properties: ['openFile'], filters: [{ name: 'Text', extensions: ['txt', 'md', 'rtf'] }] });
    if (r.canceled || !r.filePaths.length) return view();
    const text = fs.readFileSync(r.filePaths[0], 'utf8').slice(0, 200000);
    const cur = store.get();
    store.set({ ...cur, m: { ...cur.m, licence: text } });
    return view();
  });
  handle('inst:pick-out', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Pick where the scripts and installers go', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return view();
    store.set({ ...store.get(), out: r.filePaths[0] });
    return view();
  });
  handle('inst:build', async (_e, cred) => {
    if (busy) throw new Error('A build is already running.');
    if (!payload || !payload.files.length) throw new Error('Pick the folder of files to install first.');
    const plan = store.get();
    if (plan.signing.on && !/^[0-9A-F]{40}$/.test(plan.signing.thumb)) throw new Error('Signed needs the certificate thumbprint: 40 letters and numbers from the certificate in your Windows store.');
    if (plan.buildOn === 'vm') {
      const vm = (await machines()).find((x) => x.id === plan.vm);
      if (!vm) throw new Error('Pick a Windows test machine that this app made.');
      if (!vm.running) throw new Error(`Start ${vm.name} first, on the Test machines page.`);
      if (!cred || !cred.password) throw new Error('The test machine needs its user name and password to copy the files in.');
    }
    busy = true;
    try {
      return await build(plan, payload, tools || (tools = await toolchains(env)), { onStep: (r) => send('inst:step', r), vbox, cred: cred ? { user: String(cred.user || 'tester'), password: String(cred.password) } : null });
    } finally { busy = false; }
  });
  handle('inst:show', (_e, file) => {
    const p = String(file || '');
    const plan = store.get();
    const roots = [plan.out, payload && path.join(path.dirname(payload.dir), `${path.basename(payload.dir)}-installers`)].filter(Boolean);
    if (!roots.some((r) => p === r || p.startsWith(r + path.sep))) return false;
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) shell.openPath(p); else shell.showItemInFolder(p);
    return true;
  });
}

module.exports = { TOOLS, ORDER, findChain, toolchains, verOf, pinOk, scanPayload, zipFiles, zipFolder, makeStore, relSource, nuspec, workflow, vmScript, build, registerInstallerIpc };

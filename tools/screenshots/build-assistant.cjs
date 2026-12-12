// Starts the real build assistant with a throwaway profile and saves a picture of each state.
// Usage, from tools/build-assistant: electron ../screenshots/build-assistant.cjs [out-dir]
// On Linux without a display: xvfb-run -a electron --no-sandbox ../screenshots/build-assistant.cjs
//
// The build assistant only builds on Windows. So that the pictures show a working window anywhere,
// this runner tells it that it is on Windows and puts a stand-in in place of the build scripts: the
// stand-in prints the same kind of lines that build.bat prints and builds nothing.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { app } = require('electron');
const { EventEmitter } = require('node:events');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repo = path.resolve(__dirname, '..', '..');
const baDir = path.join(repo, 'tools', 'build-assistant');
const self = process.argv.findIndex((a) => path.resolve(a) === __filename);
const outDir = path.resolve(process.env.BSG_SHOTS_OUT || (self >= 0 && process.argv[self + 1]) || path.join(__dirname, 'out'));
const only = (process.env.BSG_SHOTS_ONLY || '').split(',').filter(Boolean);
const SIZE = { width: 1120, height: 800 };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-ba-shots-'));
app.setPath('userData', path.join(tmp, 'profile'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('password-store', 'basic');
app.setAppPath(baDir);

// A stand-in source folder with the two files the window looks for, and receipts for two of the tools.
const manifest = JSON.parse(fs.readFileSync(path.join(repo, 'build.manifest.json'), 'utf8'));
const checkout = path.join(tmp, 'src', 'bambu-studio-glass-desktop');
fs.mkdirSync(checkout, { recursive: true });
for (const f of ['build.bat', 'build-installer.bat', 'build.manifest.json']) fs.copyFileSync(path.join(repo, f), path.join(checkout, f));
process.env.PORTABLE_EXECUTABLE_DIR = checkout;
process.env.LOCALAPPDATA = path.join(tmp, 'local');
const toolRoot = manifest.toolchainRoot.replace(/%([^%]+)%/g, (_m, k) => process.env[k] ?? '');
for (const key of ['node', 'cmake']) {
  const dir = path.join(toolRoot, `${key}-${manifest.tools[key].version}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.receipt.json'), JSON.stringify({ archiveSha256: manifest.tools[key].sha256 }));
}
process.env['ProgramFiles(x86)'] = path.join(tmp, 'pf86');
const vswhere = path.join(process.env['ProgramFiles(x86)'], 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
fs.mkdirSync(path.dirname(vswhere), { recursive: true });
fs.writeFileSync(vswhere, '');

Object.defineProperty(process, 'platform', { value: 'win32' });

// The stand-in for cmd.exe and the build scripts.
let child = null;
const realExecFile = childProcess.execFile;
childProcess.execFile = (file, args, opts, cb) => {
  const done = typeof opts === 'function' ? opts : cb;
  if (String(file).endsWith('vswhere.exe')) { setImmediate(() => done(null, '17.14.9\n', '')); return null; }
  if (file === 'taskkill') { setImmediate(() => { if (child) child.finish(1); done(null, '', ''); }); return null; }
  return realExecFile(file, args, opts, cb);
};
childProcess.spawn = () => {
  const c = new EventEmitter();
  c.pid = 4242;
  c.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
  c.stderr = Object.assign(new EventEmitter(), { setEncoding() {} });
  c.say = (text) => c.stdout.emit('data', text);
  c.finish = (code) => { if (child === c) { child = null; c.emit('close', code); } };
  c.kill = () => c.finish(1);
  child = c;
  return c;
};

const BUILD = [
  '\n== Checking rights\n   Running as a standard user. Nothing here needs more.\n',
  '   took 0.2s\n\n== Checking the source\n   Commit 2f0fe4c on main, no uncommitted changes.\n',
  '   took 0.6s\n\n== Fetching dependencies\n   node 22.12.0: present, hash checked\n   cmake 4.5.1: present, hash checked\n   gh 2.63.2: downloading\n   gh 2.63.2: hash checked\n',
  '   took 8.4s\n\n== Building the C++ engine\n   -- The CXX compiler identification is MSVC 19.44\n   -- Build files have been written to: build\n   [ 12%] Building CXX object CMakeFiles/bsg-engine.dir/src/stl.cpp.obj\n   [ 37%] Building CXX object CMakeFiles/bsg-engine.dir/src/slice.cpp.obj\n   [ 62%] Building CXX object CMakeFiles/bsg-engine.dir/src/gcode.cpp.obj\n',
];
const BUILD_END = [
  '   [100%] Linking CXX executable Release\\bsg-engine.exe\n   8 of 8 engine tests passed\n',
  '   took 41.7s\n\n== Installing app dependencies\n   added 312 packages in 19s\n',
  '   took 19.3s\n\n== Packaging the app\n   packaging platform=win32 arch=x64\n   building target=portable file=app\\dist\\BambuStudio-Glass-0.1.0-x64.exe\n',
  '   took 52.0s\n\n== Verifying the build\n   The packaged app sliced the test cube: 120 layers.\n   SHA-256 written to app\\dist\\build-receipt.json\n',
  '   took 3.1s\n\n== Done\n   Output folder: app\\dist\n',
];
const INSTALLER_FAIL = [
  '\n== Checking rights\n   Running as a standard user. Nothing here needs more.\n',
  '   took 0.2s\n\n== Fetching dependencies\n   node 22.12.0: present, hash checked\n   cmake 4.5.1: present, hash checked\n   gh 2.63.2: present, hash checked\n',
  '   took 1.1s\n\n== Checking the source and the release\n   Commit 2f0fe4c on main.\n',
  '\nFAILED: The working copy has uncommitted changes\n   Commit or stash them, or pass --allow-dirty to build without publishing.\n',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = async (chunks) => { for (const c of chunks) { if (child) child.say(c); await sleep(120); } };

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      fs.mkdirSync(outDir, { recursive: true });
      const run = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true);
      const shot = async (name, { settle = true } = {}) => {
        if (only.length && !only.includes(name)) return;
        // Entrance animations are jumped to their last frame, so a picture never shows one half way.
        if (settle) { await run(`for (const a of document.getAnimations()) { try { a.finish(); } catch { /* endless ones keep running */ } }`); await sleep(250); }
        fs.writeFileSync(path.join(outDir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
        console.log(`saved ${name}.png`);
      };
      const theme = (want) => run(`for (let i = 0; i < 3 && !document.getElementById('theme').title.endsWith('${want}'); i++) document.getElementById('theme').click(); for (const t of document.querySelectorAll('.g-toast')) t.remove();`);
      win.setContentSize(SIZE.width, SIZE.height);
      await sleep(1500);

      await theme('dark');
      await sleep(400);
      await shot('build-assistant-dark');

      await run(`document.querySelector('[data-job=build]').click()`);
      await sleep(400);
      await say(BUILD);
      await sleep(900);
      await shot('build-assistant-running');

      await say(BUILD_END);
      if (child) child.finish(0);
      await sleep(900);
      await shot('build-assistant-finished', { settle: false });
      await sleep(5200);
      await run(`for (const t of document.querySelectorAll('.g-toast')) t.remove();`);

      // The light picture shows a build that went well, with the confetti gone.
      await theme('light');
      await sleep(400);
      await shot('build-assistant-light');
      await theme('dark');
      await sleep(400);

      await run(`document.querySelector('[data-job=installer]').click()`);
      await sleep(400);
      await say(INSTALLER_FAIL);
      if (child) child.finish(1);
      await sleep(900);
      await shot('build-assistant-failed');

      // The source built into the app (needs npm run bundle first): copied out, checked, ready to build.
      if (fs.existsSync(path.join(baDir, 'source-bundle', 'source-manifest.json'))) {
        await run(`document.getElementById('use-bundle').click()`);
        await sleep(2500);
        await run(`for (const t of document.querySelectorAll('.g-toast')) t.remove();`);
        await shot('build-assistant-built-in');
      }

      console.log('pictures done');
      win.destroy();
      await sleep(300);
      process.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  });
});

require(path.join(baDir, 'main.cjs'));

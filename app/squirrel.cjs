'use strict';
// Squirrel.Windows install, update and uninstall events.
// On install and update: put a small launcher in one fixed per-user folder and add only
// that folder to the user PATH. On uninstall: remove only that entry and our launcher.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const COMMAND = 'bambu-studio-glass';
const MARK = 'rem bambu-studio-glass launcher';

// Pure helpers, tested in tests/squirrel.test.cjs.
function splitPath(value) { return value ? value.split(';') : []; }
function samePath(a, b) {
  const norm = (p) => p.trim().replace(/[\\/]+$/, '').toLowerCase();
  return norm(a) === norm(b);
}
function addEntry(value, entry) {
  const parts = splitPath(value);
  if (parts.some((p) => p && samePath(p, entry))) return value;
  if (!value) return entry;
  return value.endsWith(';') ? value + entry : value + ';' + entry;
}
function removeEntry(value, entry) {
  const parts = splitPath(value);
  const kept = parts.filter((p) => !(p && samePath(p, entry)));
  return kept.length === parts.length ? value : kept.join(';');
}
function launcherText(exePath) {
  return ['@echo off', MARK, `"${exePath}" %*`, 'exit /b %ERRORLEVEL%', ''].join('\r\n');
}

// Registry access goes through PowerShell so the value is read unexpanded and written
// back with its own type, and running programs are told the environment changed.
const PS_EDIT = String.raw`
$ErrorActionPreference = 'Stop'
$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
if (-not $k) { $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment') }
$names = $k.GetValueNames()
if ($env:BSG_MODE -eq 'read') {
  if ($names -contains 'Path') {
    $kind = $k.GetValueKind('Path')
    if ($kind -ne 'String' -and $kind -ne 'ExpandString') { Write-Output 'BADTYPE'; exit 3 }
    Write-Output ('KIND:' + $kind)
    Write-Output $k.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
  } else { Write-Output 'KIND:none' }
  exit 0
}
$kind = 'ExpandString'
if ($names -contains 'Path') { $kind = $k.GetValueKind('Path') }
$k.SetValue('Path', $env:BSG_VALUE, $kind)
Add-Type -Namespace Bsg -Name Env -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, UIntPtr w, string l, uint f, uint t, out UIntPtr r);'
$r = [UIntPtr]::Zero
[void][Bsg.Env]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$r)
`;

function runPs(mode, value) {
  const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', PS_EDIT], {
    env: { ...process.env, BSG_MODE: mode, BSG_VALUE: value || '' }, encoding: 'utf8', windowsHide: true,
  });
  if (res.status !== 0) throw new Error(`PATH ${mode} failed: ${(res.stdout || '') + (res.stderr || '')}`.trim());
  return res.stdout;
}

function readUserPath() {
  const out = runPs('read').replace(/\r/g, '').split('\n');
  const kind = (out.shift() || '').replace('KIND:', '');
  if (kind === 'none') return { exists: false, value: '' };
  return { exists: true, value: out.join('\n').replace(/\n+$/, '') };
}

function binDir(localAppData) { return path.join(localAppData, 'BambuStudioGlass', 'bin'); }

function logFailure(localAppData, err) {
  try {
    const dir = path.join(localAppData, 'BambuStudioGlass');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'path-setup.log'), `${new Date().toISOString()} ${err.message}\n`);
  } catch { /* nothing more we can do */ }
}

function installCommand(exePath, localAppData) {
  const dir = binDir(localAppData);
  fs.mkdirSync(dir, { recursive: true });
  const launcher = path.join(dir, `${COMMAND}.cmd`);
  if (fs.existsSync(launcher) && !fs.readFileSync(launcher, 'utf8').includes(MARK)) {
    throw new Error(`${launcher} belongs to another program, left as it is`);
  }
  fs.writeFileSync(launcher, launcherText(exePath));
  const cur = readUserPath();
  const next = addEntry(cur.value, dir);
  if (next !== cur.value || !cur.exists) runPs('write', next);
}

function uninstallCommand(localAppData) {
  const dir = binDir(localAppData);
  const launcher = path.join(dir, `${COMMAND}.cmd`);
  if (fs.existsSync(launcher) && fs.readFileSync(launcher, 'utf8').includes(MARK)) fs.rmSync(launcher);
  try { fs.rmdirSync(dir); } catch { /* not empty or gone: leave it */ }
  const cur = readUserPath();
  if (!cur.exists) return;
  const next = removeEntry(cur.value, dir);
  if (next !== cur.value) runPs('write', next);
}

// What a Squirrel argument asks for. The first run after setup (--squirrel-firstrun) is an
// ordinary start: the setup program launches the app with it, so the window must open.
function squirrelAction(arg) {
  switch (arg) {
    case '--squirrel-install': case '--squirrel-updated': return 'install';
    case '--squirrel-uninstall': return 'uninstall';
    case '--squirrel-obsolete': return 'quit';
    default: return null;
  }
}

// Returns true when the app should quit right away (a Squirrel event was handled).
function handleSquirrelEvent(app) {
  if (process.platform !== 'win32') return false;
  const cmd = process.argv[1];
  if (!squirrelAction(cmd)) return false;
  const exe = process.execPath;
  const updateExe = path.resolve(path.dirname(exe), '..', 'Update.exe');
  const local = process.env.LOCALAPPDATA || path.join(require('node:os').homedir(), 'AppData', 'Local');
  const shortcut = (flag) => spawnSync(updateExe, [flag, path.basename(exe)], { windowsHide: true });
  try {
    if (squirrelAction(cmd) === 'install') {
      shortcut('--createShortcut');
      try { installCommand(exe, local); } catch (e) { logFailure(local, e); }
    } else if (squirrelAction(cmd) === 'uninstall') {
      shortcut('--removeShortcut');
      try { uninstallCommand(local); } catch (e) { logFailure(local, e); }
    }
  } finally {
    setTimeout(() => app.quit(), 500);
  }
  return true;
}

module.exports = { handleSquirrelEvent, squirrelAction, addEntry, removeEntry, launcherText, samePath, binDir, readUserPath, COMMAND };

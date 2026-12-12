// Installer studio for the website: a project for a Windows installer (name, version, files, the
// pages of the setup flow, shortcuts and PATH) written out as a script for Inno Setup, NSIS or the
// WiX Toolset. The website builds nothing: the script is built with that tool on a Windows PC.
// File contents are never read; only the names and sizes of the files picked are used.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_INSTALLER = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The setup flow, in order. Installing always shows: it is where the files are copied.
  const PAGES = [
    { id: 'welcome', label: 'Welcome', icon: 'info', head: 'Welcome to {name} Setup', text: 'This puts {name} {version} on this computer. Close other programs before you go on.', field: '' },
    { id: 'licence', label: 'Licence', icon: 'book', head: 'Licence', text: 'Read the licence. You need to accept it to install {name}.', field: 'licence.txt' },
    { id: 'folder', label: 'Install folder', icon: 'folder', head: 'Where should {name} go?', text: 'Setup puts {name} in this folder.', field: '{dir}' },
    { id: 'shortcuts', label: 'Shortcuts', icon: 'link', head: 'Shortcuts', text: 'Pick where Setup makes shortcuts to {name}.', field: '' },
    { id: 'ready', label: 'Ready', icon: 'check', head: 'Ready to install', text: 'Setup is ready to put {name} on this computer.', field: '' },
    { id: 'installing', label: 'Installing', icon: 'download', head: 'Installing', text: 'Setup is copying the files of {name}.', field: '', fixed: true },
    { id: 'finish', label: 'Finish', icon: 'check', head: '{name} is installed', text: 'Setup has finished putting {name} on this computer.', field: '' },
  ];

  // What the website can write. The other formats are the desktop app's: they need the built files
  // themselves, a packaging tool the website cannot run, or a signing certificate.
  const FORMATS = [
    { id: 'inno', name: 'Inno Setup', pin: 'Inno Setup 6.3', ext: '.iss', ready: true, icon: 'code', how: 'Open the script in Inno Setup 6 and press Compile, or run ISCC.exe setup.iss.' },
    { id: 'nsis', name: 'NSIS', pin: 'NSIS 3.10', ext: '.nsi', ready: true, icon: 'code', how: 'Run makensis setup.nsi with NSIS 3.' },
    { id: 'wix', name: 'WiX MSI', pin: 'WiX Toolset 5', ext: '.wxs', ready: true, icon: 'code', how: 'Run wix build Package.wxs -ext WixToolset.UI.wixext with the WiX Toolset 5 command line.' },
    { id: 'squirrel', name: 'Squirrel', pin: 'Squirrel.Windows 2.0.1', ready: false, icon: 'download', why: 'Squirrel packs the built app with its own tool; the desktop app runs it.' },
    { id: 'sevenzip', name: '7-Zip self-extractor', pin: '7-Zip 24.08', ready: false, icon: 'folder', why: 'A self-extracting file needs the files themselves and 7-Zip; the desktop app makes it.' },
    { id: 'portable', name: 'Portable zip', pin: 'Built in', ready: false, icon: 'folder', why: 'A portable zip holds the files themselves; the desktop app makes it.' },
    { id: 'msix', name: 'MSIX', pin: 'Not available', ready: false, icon: 'off', why: 'MSIX needs a signing certificate and the Windows SDK, so it is not offered.' },
  ];

  class InstallerError extends Error {}

  // ---------- ids
  // A GUID made from text, so the same name keeps the same id. Four 32-bit FNV-1a hashes with
  // different starts, shaped as a version 4 GUID. Not secret; it only has to stay the same.
  const fnv = (text, seed) => {
    let h = seed >>> 0;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  };
  const guidFromBytes = (b) => {
    const x = Array.from(b, (n) => (n & 255).toString(16).padStart(2, '0'));
    x[6] = ((parseInt(x[6], 16) & 0x0f) | 0x40).toString(16).padStart(2, '0');
    x[8] = ((parseInt(x[8], 16) & 0x3f) | 0x80).toString(16).padStart(2, '0');
    const s = x.join('').toUpperCase();
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
  };
  const guidFrom = (text) => {
    const bytes = [];
    for (const seed of [2166136261, 84696351, 3735928559, 305419896]) {
      const h = fnv(`bsg-installer|${text}`, seed);
      bytes.push(h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255);
    }
    return guidFromBytes(bytes);
  };
  const GUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;

  // ---------- the project
  const defaults = (over = {}) => {
    const name = over.name || 'My App';
    const m = {
      name,
      version: '1.0.0',
      publisher: '',
      url: '',
      folder: name,
      exe: '',
      id: guidFrom(name),
      scope: 'user',
      output: `${name.replace(/[^A-Za-z0-9._-]+/g, '')}-Setup`,
      source: 'dist',
      files: [],
      options: { desktop: true, startMenu: true, path: false, run: true },
      licence: '',
      ...over,
    };
    m.pages = Object.fromEntries(PAGES.map((p) => [p.id, { show: p.fixed ? true : (over.pages?.[p.id]?.show ?? p.id !== 'ready'), head: over.pages?.[p.id]?.head ?? p.head, text: over.pages?.[p.id]?.text ?? p.text }]));
    m.options = { desktop: true, startMenu: true, path: false, run: true, ...(over.options || {}) };
    m.files = (over.files || []).map((f) => ({ path: normPath(f.path), size: Number.isFinite(f.size) && f.size >= 0 ? Math.floor(f.size) : null }));
    if (!m.exe) m.exe = (m.files.find((f) => /\.exe$/i.test(f.path)) || {}).path || '';
    return m;
  };
  const normPath = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/{2,}/g, '/').replace(/^\/+/, '');
  const fill = (text, m) => String(text || '').replace(/\{name\}/g, m.name).replace(/\{version\}/g, m.version).replace(/\{publisher\}/g, m.publisher || m.name).replace(/\{dir\}/g, installDirShown(m));
  const installDirShown = (m) => (m.scope === 'user' ? `%LOCALAPPDATA%\\Programs\\${m.folder}` : `C:\\Program Files\\${m.folder}`);

  // Adds files picked in the browser, keeping one entry per path (the newer one wins).
  const addFiles = (m, list) => {
    const byKey = new Map(m.files.map((f) => [f.path.toLowerCase(), f]));
    let added = 0;
    for (const f of list) {
      const path = normPath(f.path);
      if (!path) continue;
      if (!byKey.has(path.toLowerCase())) added++;
      byKey.set(path.toLowerCase(), { path, size: Number.isFinite(f.size) ? f.size : null });
    }
    m.files = [...byKey.values()].sort((a, b) => a.path.localeCompare(b.path));
    if (!m.exe || !m.files.some((f) => f.path === m.exe)) m.exe = (m.files.find((f) => /\.exe$/i.test(f.path)) || {}).path || '';
    return added;
  };
  const totals = (m) => ({ count: m.files.length, bytes: m.files.reduce((n, f) => n + (f.size || 0), 0), unknown: m.files.filter((f) => f.size == null).length });

  // ---------- checks, each naming the field and what to do
  const BAD_CHARS = /[<>:"|?*\u0000-\u001f]/;
  const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
  const check = (m, fmt) => {
    const out = [];
    const add = (field, text, level = 'error') => out.push({ field, text, level });
    if (!m.name.trim()) add('name', 'Give the app a name.');
    if (!/^\d{1,5}(\.\d{1,5}){0,3}$/.test(m.version)) add('version', 'Write the version as numbers with dots, such as 1.2.0.');
    else if (fmt === 'wix') {
      const parts = m.version.split('.').map(Number);
      if (parts[0] > 255 || parts[1] > 255 || parts.slice(2).some((n) => n > 65535)) add('version', 'An MSI version keeps the first two numbers at 255 or less and the others at 65535 or less.');
    }
    if (!GUID.test(m.id)) add('id', 'The app id is a GUID such as 3F2504E0-4F89-41D3-9A0C-0305E82C3301. Press New id for one.');
    if (!m.folder.trim() || BAD_CHARS.test(m.folder) || /[\\/]/.test(m.folder) || RESERVED.test(m.folder.trim())) add('folder', 'The folder name cannot be empty, hold \\ / : * ? " < > | or be a name Windows keeps for itself.');
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(m.output)) add('output', 'The setup file name keeps to letters, numbers, dots, dashes and underscores.');
    if (m.url && !/^https?:\/\/[^\s"<>]+$/.test(m.url)) add('url', 'The web address starts with https:// and has no spaces.');
    if (!m.files.length) add('files', 'Add the files the installer puts on the PC.');
    const seen = new Set();
    for (const f of m.files) {
      const parts = f.path.split('/');
      if (parts.some((p) => p === '..' || p === '.' || !p)) add('files', `${f.path}: a file path cannot step out of its folder.`);
      else if (parts.some((p) => BAD_CHARS.test(p) || RESERVED.test(p) || /[ .]$/.test(p))) add('files', `${f.path}: Windows cannot use this name.`);
      const key = f.path.toLowerCase();
      if (seen.has(key)) add('files', `${f.path} is listed twice.`);
      seen.add(key);
    }
    if (m.files.length && !m.exe) add('exe', 'Pick the program that the shortcuts start.', m.options.desktop || m.options.startMenu || m.options.run ? 'error' : 'warn');
    else if (m.exe && !m.files.some((f) => f.path === m.exe)) add('exe', 'The program to start is not among the files.');
    if (m.pages.licence.show && !m.licence.trim()) add('licence', 'The Licence page is on: add the licence text, or turn the page off.');
    if (fmt === 'nsis' && m.options.path) add('path', 'NSIS has no safe built-in way to add to PATH, so this script leaves it out. Inno Setup and WiX add it.', 'warn');
    if (fmt === 'wix' && m.scope === 'user') add('scope', 'This WiX script installs for everyone; a per-user MSI needs more than this tool writes.', 'warn');
    if (fmt === 'wix' && m.options.run) add('run', 'WiX needs a custom action to start the app after setup, so this script leaves it out.', 'warn');
    if (fmt === 'wix' && PAGES.some((p) => !p.fixed && (m.pages[p.id].head !== p.head || m.pages[p.id].text !== p.text))) add('pages', 'WiX shows its own page words; your page texts are used by Inno Setup and NSIS.', 'warn');
    return out;
  };

  // ---------- writing helpers
  const winPath = (p) => p.replace(/\//g, '\\');
  const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
  const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
  const header = (m, tool) => [
    `Installer script for ${m.name} ${m.version}, written by the Installer tab of the Bambu Studio Glass website.`,
    `Build it with ${tool} on a Windows PC. The files are read from the folder "${m.source}" next to this script.`,
    'Nothing here was compiled by the website: check it before you publish the installer.',
  ];
  const changed = (m, id) => {
    const p = PAGES.find((x) => x.id === id);
    return m.pages[id].head !== p.head || m.pages[id].text !== p.text;
  };

  // Inno Setup: a string in double quotes doubles its quotes, and { starts a constant, so {{ is a brace.
  const innoStr = (s) => String(s).replace(/\{/g, '{{').replace(/"/g, '""');
  const innoMsg = (s) => String(s).replace(/\r?\n/g, '%n').replace(/\{/g, '{{');
  const innoVal = (s) => String(s).replace(/\r?\n/g, ' ').replace(/\{/g, '{{');
  const toInno = (m) => {
    const L = [];
    for (const h of header(m, 'Inno Setup 6')) L.push(`; ${h}`);
    L.push('', `#define SourceDir "${m.source.replace(/"/g, '')}"`, '', '[Setup]');
    L.push(`AppId={{${m.id}}`, `AppName=${innoVal(m.name)}`, `AppVersion=${m.version}`, `AppVerName=${innoVal(m.name)} ${m.version}`);
    if (m.publisher) L.push(`AppPublisher=${innoVal(m.publisher)}`);
    if (m.url) L.push(`AppPublisherURL=${m.url}`, `AppSupportURL=${m.url}`);
    L.push(`DefaultDirName={autopf}\\${innoVal(m.folder)}`, `DefaultGroupName=${innoVal(m.name)}`);
    L.push(`PrivilegesRequired=${m.scope === 'user' ? 'lowest' : 'admin'}`);
    L.push(`OutputBaseFilename=${m.output}`, 'OutputDir=Output', 'Compression=lzma2', 'SolidCompression=yes', 'WizardStyle=modern');
    L.push('ArchitecturesAllowed=x64compatible', 'ArchitecturesInstallIn64BitMode=x64compatible');
    if (m.exe) L.push(`UninstallDisplayIcon={app}\\${winPath(m.exe)}`);
    L.push(`DisableWelcomePage=${m.pages.welcome.show ? 'no' : 'yes'}`);
    if (m.pages.licence.show) L.push('LicenseFile=licence.txt');
    L.push(`DisableDirPage=${m.pages.folder.show ? 'no' : 'yes'}`);
    L.push(`DisableProgramGroupPage=${m.pages.shortcuts.show ? 'no' : 'yes'}`);
    L.push(`DisableReadyPage=${m.pages.ready.show ? 'no' : 'yes'}`);
    L.push(`DisableFinishedPage=${m.pages.finish.show ? 'no' : 'yes'}`);
    if (m.options.path) L.push('ChangesEnvironment=yes');
    const msgs = [];
    if (changed(m, 'welcome')) msgs.push(`WelcomeLabel1=${innoMsg(fill(m.pages.welcome.head, m))}`, `WelcomeLabel2=${innoMsg(fill(m.pages.welcome.text, m))}`);
    if (changed(m, 'licence')) msgs.push(`WizardLicense=${innoMsg(fill(m.pages.licence.head, m))}`, `LicenseLabel3=${innoMsg(fill(m.pages.licence.text, m))}`);
    if (changed(m, 'folder')) msgs.push(`WizardSelectDir=${innoMsg(fill(m.pages.folder.head, m))}`, `SelectDirLabel3=${innoMsg(fill(m.pages.folder.text, m))}`);
    if (changed(m, 'shortcuts')) msgs.push(`WizardSelectProgramGroup=${innoMsg(fill(m.pages.shortcuts.head, m))}`, `SelectStartMenuFolderLabel3=${innoMsg(fill(m.pages.shortcuts.text, m))}`);
    if (changed(m, 'ready')) msgs.push(`WizardReady=${innoMsg(fill(m.pages.ready.head, m))}`, `ReadyLabel1=${innoMsg(fill(m.pages.ready.text, m))}`);
    if (changed(m, 'installing')) msgs.push(`WizardInstalling=${innoMsg(fill(m.pages.installing.head, m))}`, `InstallingLabel=${innoMsg(fill(m.pages.installing.text, m))}`);
    if (changed(m, 'finish')) msgs.push(`FinishedHeadingLabel=${innoMsg(fill(m.pages.finish.head, m))}`, `FinishedLabel=${innoMsg(fill(m.pages.finish.text, m))}`);
    if (msgs.length) L.push('', '[Messages]', ...msgs);
    if (m.options.desktop) L.push('', '[Tasks]', 'Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"');
    L.push('', '[Files]');
    for (const f of m.files) {
      const d = dirOf(f.path);
      L.push(`Source: "{#SourceDir}\\${innoStr(winPath(f.path))}"; DestDir: "{app}${d ? '\\' + innoStr(winPath(d)) : ''}"; Flags: ignoreversion`);
    }
    if (m.exe && (m.options.startMenu || m.options.desktop)) {
      L.push('', '[Icons]');
      if (m.options.startMenu) L.push(`Name: "{group}\\${innoStr(m.name)}"; Filename: "{app}\\${innoStr(winPath(m.exe))}"`, `Name: "{group}\\Uninstall ${innoStr(m.name)}"; Filename: "{uninstallexe}"`);
      if (m.options.desktop) L.push(`Name: "{autodesktop}\\${innoStr(m.name)}"; Filename: "{app}\\${innoStr(winPath(m.exe))}"; Tasks: desktopicon`);
    }
    if (m.options.path) {
      const rootKey = m.scope === 'user' ? 'HKCU' : 'HKLM';
      const sub = m.scope === 'user' ? 'Environment' : 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment';
      L.push('', '[Registry]', `Root: ${rootKey}; Subkey: "${sub}"; ValueType: expandsz; ValueName: "Path"; ValueData: "{olddata};{app}"; Check: NeedsAddPath(ExpandConstant('{app}'))`);
      L.push('', '[Code]', '// Adds the install folder to PATH only once.', 'function NeedsAddPath(Dir: string): Boolean;', 'var', '  Paths: string;', 'begin', `  if not RegQueryStringValue(${rootKey === 'HKCU' ? 'HKEY_CURRENT_USER' : 'HKEY_LOCAL_MACHINE'}, '${sub.replace(/'/g, "''")}', 'Path', Paths) then`, '  begin', '    Result := True;', '    exit;', '  end;', "  Result := Pos(';' + Uppercase(Dir) + ';', ';' + Uppercase(Paths) + ';') = 0;", 'end;');
    }
    if (m.exe && m.options.run && m.pages.finish.show) L.push('', '[Run]', `Filename: "{app}\\${innoStr(winPath(m.exe))}"; Description: "Start ${innoStr(m.name)}"; Flags: nowait postinstall skipifsilent`);
    return L.join('\r\n') + '\r\n';
  };

  // NSIS: $ starts a variable, so $$ is a dollar; a quote is $\" and a line break $\r$\n.
  const nsisStr = (s) => String(s).replace(/\$/g, '$$$$').replace(/"/g, '$\\"').replace(/\r?\n/g, '$\\r$\\n');
  const toNsis = (m) => {
    const L = [];
    for (const h of header(m, 'NSIS 3')) L.push(`; ${h}`);
    const regRoot = m.scope === 'user' ? 'HKCU' : 'HKLM';
    const uninstKey = `Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{${m.id}}`;
    L.push('', 'Unicode true', '!include "MUI2.nsh"', '', `!define APPNAME "${nsisStr(m.name)}"`, `!define APPVERSION "${m.version}"`, `!define SOURCEDIR "${nsisStr(winPath(m.source))}"`, `!define UNINSTKEY "${uninstKey}"`);
    L.push('', 'Name "${APPNAME}"', `OutFile "Output\\${m.output}.exe"`, `InstallDir "${m.scope === 'user' ? '$LOCALAPPDATA\\Programs' : '$PROGRAMFILES64'}\\${nsisStr(m.folder)}"`, `InstallDirRegKey ${regRoot} "\${UNINSTKEY}" "InstallLocation"`, `RequestExecutionLevel ${m.scope === 'user' ? 'user' : 'admin'}`, 'SetCompressor /SOLID lzma', '');
    L.push('!define MUI_ABORTWARNING');
    if (m.pages.welcome.show) L.push(`!define MUI_WELCOMEPAGE_TITLE "${nsisStr(fill(m.pages.welcome.head, m))}"`, `!define MUI_WELCOMEPAGE_TEXT "${nsisStr(fill(m.pages.welcome.text, m))}"`, '!insertmacro MUI_PAGE_WELCOME');
    if (m.pages.licence.show) L.push(`!define MUI_PAGE_HEADER_TEXT "${nsisStr(fill(m.pages.licence.head, m))}"`, `!define MUI_LICENSEPAGE_TEXT_TOP "${nsisStr(fill(m.pages.licence.text, m))}"`, '!insertmacro MUI_PAGE_LICENSE "licence.txt"');
    if (m.pages.folder.show) L.push(`!define MUI_PAGE_HEADER_TEXT "${nsisStr(fill(m.pages.folder.head, m))}"`, `!define MUI_DIRECTORYPAGE_TEXT_TOP "${nsisStr(fill(m.pages.folder.text, m))}"`, '!insertmacro MUI_PAGE_DIRECTORY');
    if (m.pages.shortcuts.show && m.options.startMenu) L.push('Var StartMenuFolder', `!define MUI_PAGE_HEADER_TEXT "${nsisStr(fill(m.pages.shortcuts.head, m))}"`, `!define MUI_STARTMENUPAGE_TEXT_TOP "${nsisStr(fill(m.pages.shortcuts.text, m))}"`, '!define MUI_STARTMENUPAGE_DEFAULTFOLDER "${APPNAME}"', `!define MUI_STARTMENUPAGE_REGISTRY_ROOT ${regRoot}`, '!define MUI_STARTMENUPAGE_REGISTRY_KEY "${UNINSTKEY}"', '!define MUI_STARTMENUPAGE_REGISTRY_VALUENAME "StartMenuFolder"', '!insertmacro MUI_PAGE_STARTMENU Application $StartMenuFolder');
    L.push(`!define MUI_PAGE_HEADER_TEXT "${nsisStr(fill(m.pages.installing.head, m))}"`, `!define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "${nsisStr(fill(m.pages.installing.text, m))}"`, '!insertmacro MUI_PAGE_INSTFILES');
    if (m.pages.finish.show) {
      L.push(`!define MUI_FINISHPAGE_TITLE "${nsisStr(fill(m.pages.finish.head, m))}"`, `!define MUI_FINISHPAGE_TEXT "${nsisStr(fill(m.pages.finish.text, m))}"`);
      if (m.exe && m.options.run) L.push(`!define MUI_FINISHPAGE_RUN "$INSTDIR\\${nsisStr(winPath(m.exe))}"`);
      L.push('!insertmacro MUI_PAGE_FINISH');
    }
    L.push('!insertmacro MUI_UNPAGE_CONFIRM', '!insertmacro MUI_UNPAGE_INSTFILES', '!insertmacro MUI_LANGUAGE "English"', '');
    const startDir = m.pages.shortcuts.show && m.options.startMenu ? '$SMPROGRAMS\\$StartMenuFolder' : '$SMPROGRAMS\\${APPNAME}';
    L.push('Section "Install"');
    if (m.scope !== 'user') L.push('  SetShellVarContext all');
    const dirs = [...new Set(m.files.map((f) => dirOf(f.path)))].sort();
    for (const d of dirs) {
      L.push(`  SetOutPath "$INSTDIR${d ? '\\' + nsisStr(winPath(d)) : ''}"`);
      for (const f of m.files.filter((x) => dirOf(x.path) === d)) L.push(`  File "\${SOURCEDIR}\\${nsisStr(winPath(f.path))}"`);
    }
    L.push('  SetOutPath "$INSTDIR"', '  WriteUninstaller "$INSTDIR\\Uninstall.exe"');
    L.push(`  WriteRegStr ${regRoot} "\${UNINSTKEY}" "DisplayName" "\${APPNAME}"`, `  WriteRegStr ${regRoot} "\${UNINSTKEY}" "DisplayVersion" "\${APPVERSION}"`, `  WriteRegStr ${regRoot} "\${UNINSTKEY}" "InstallLocation" "$INSTDIR"`, `  WriteRegStr ${regRoot} "\${UNINSTKEY}" "UninstallString" "$\\"$INSTDIR\\Uninstall.exe$\\""`);
    if (m.publisher) L.push(`  WriteRegStr ${regRoot} "\${UNINSTKEY}" "Publisher" "${nsisStr(m.publisher)}"`);
    if (m.exe) L.push(`  WriteRegStr ${regRoot} "\${UNINSTKEY}" "DisplayIcon" "$INSTDIR\\${nsisStr(winPath(m.exe))}"`);
    L.push(`  WriteRegDWORD ${regRoot} "\${UNINSTKEY}" "NoModify" 1`, `  WriteRegDWORD ${regRoot} "\${UNINSTKEY}" "NoRepair" 1`);
    if (m.exe && m.options.startMenu) {
      if (m.pages.shortcuts.show) L.push('  !insertmacro MUI_STARTMENU_WRITE_BEGIN Application');
      L.push(`  CreateDirectory "${startDir}"`, `  CreateShortCut "${startDir}\\\${APPNAME}.lnk" "$INSTDIR\\${nsisStr(winPath(m.exe))}"`, `  CreateShortCut "${startDir}\\Uninstall \${APPNAME}.lnk" "$INSTDIR\\Uninstall.exe"`);
      if (m.pages.shortcuts.show) L.push('  !insertmacro MUI_STARTMENU_WRITE_END');
    }
    if (m.exe && m.options.desktop) L.push(`  CreateShortCut "$DESKTOP\\\${APPNAME}.lnk" "$INSTDIR\\${nsisStr(winPath(m.exe))}"`);
    if (m.options.path) L.push('  ; PATH is left out: NSIS has no safe built-in way to change it. The EnVar plugin can add it.');
    L.push('SectionEnd', '', 'Section "Uninstall"');
    if (m.scope !== 'user') L.push('  SetShellVarContext all');
    for (const f of m.files) L.push(`  Delete "$INSTDIR\\${nsisStr(winPath(f.path))}"`);
    L.push('  Delete "$INSTDIR\\Uninstall.exe"');
    for (const d of [...dirs].filter(Boolean).sort((a, b) => b.split('/').length - a.split('/').length || b.localeCompare(a))) L.push(`  RMDir "$INSTDIR\\${nsisStr(winPath(d))}"`);
    L.push('  RMDir "$INSTDIR"');
    if (m.exe && m.options.startMenu) {
      if (m.pages.shortcuts.show) L.push('  !insertmacro MUI_STARTMENU_GETFOLDER Application $StartMenuFolder');
      L.push(`  Delete "${startDir}\\\${APPNAME}.lnk"`, `  Delete "${startDir}\\Uninstall \${APPNAME}.lnk"`, `  RMDir "${startDir}"`);
    }
    if (m.exe && m.options.desktop) L.push('  Delete "$DESKTOP\\${APPNAME}.lnk"');
    L.push(`  DeleteRegKey ${regRoot} "\${UNINSTKEY}"`, 'SectionEnd');
    return L.join('\r\n') + '\r\n';
  };

  // WiX: an XML file, so text is escaped as XML. Ids keep to letters, numbers, dots and underscores.
  const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const toWix = (m) => {
    const L = [];
    L.push('<?xml version="1.0" encoding="utf-8"?>');
    for (const h of header(m, 'the WiX Toolset 5 (wix build Package.wxs -ext WixToolset.UI.wixext)')) L.push(`<!-- ${xml(h).replace(/--/g, '- -')} -->`);
    L.push('<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs" xmlns:ui="http://wixtoolset.org/schemas/v4/wxs/ui">');
    L.push(`  <Package Name="${xml(m.name)}" Manufacturer="${xml(m.publisher || m.name)}" Version="${m.version}" UpgradeCode="{${m.id}}" Scope="perMachine">`);
    L.push(`    <MajorUpgrade DowngradeErrorMessage="A newer version of [ProductName] is already installed." />`, '    <MediaTemplate EmbedCab="yes" />');
    if (m.url) L.push(`    <Property Id="ARPURLINFOABOUT" Value="${xml(m.url)}" />`);
    if (m.pages.folder.show) L.push('    <ui:WixUI Id="WixUI_InstallDir" InstallDirectory="INSTALLFOLDER" />');
    else L.push('    <ui:WixUI Id="WixUI_Minimal" />');
    if (m.pages.licence.show) L.push('    <WixVariable Id="WixUILicenseRtf" Value="licence.rtf" />');
    L.push('    <StandardDirectory Id="ProgramFiles64Folder">', `      <Directory Id="INSTALLFOLDER" Name="${xml(m.folder)}" />`, '    </StandardDirectory>');
    if (m.exe && m.options.startMenu) L.push('    <StandardDirectory Id="ProgramMenuFolder">', `      <Directory Id="AppMenuFolder" Name="${xml(m.name)}" />`, '    </StandardDirectory>');
    L.push('    <ComponentGroup Id="AppFiles" Directory="INSTALLFOLDER">');
    for (const f of m.files) {
      const d = dirOf(f.path);
      L.push(`      <Component${d ? ` Subdirectory="${xml(winPath(d))}"` : ''}>`, `        <File Source="${xml(winPath(m.source + '/' + f.path))}" Name="${xml(baseOf(f.path))}" KeyPath="yes"${f.path === m.exe ? ' Id="MainExe"' : ''} />`, '      </Component>');
    }
    if (m.options.path) L.push('      <Component Id="PathEntry" Guid="*">', '        <Environment Id="AddToPath" Name="PATH" Value="[INSTALLFOLDER]" Permanent="no" Part="last" Action="set" System="yes" />', `        <RegistryValue Root="HKLM" Key="Software\\${xml(m.folder)}" Name="PathEntry" Type="integer" Value="1" KeyPath="yes" />`, '      </Component>');
    L.push('    </ComponentGroup>');
    if (m.exe && (m.options.startMenu || m.options.desktop)) {
      L.push('    <ComponentGroup Id="Shortcuts">');
      if (m.options.startMenu) L.push('      <Component Id="StartMenuShortcut" Directory="AppMenuFolder" Guid="*">', `        <Shortcut Id="StartMenuLink" Name="${xml(m.name)}" Target="[INSTALLFOLDER]${xml(winPath(m.exe))}" WorkingDirectory="INSTALLFOLDER" />`, '        <RemoveFolder Id="RemoveAppMenuFolder" On="uninstall" />', `        <RegistryValue Root="HKCU" Key="Software\\${xml(m.folder)}" Name="StartMenuShortcut" Type="integer" Value="1" KeyPath="yes" />`, '      </Component>');
      if (m.options.desktop) L.push('      <Component Id="DesktopShortcut" Directory="DesktopFolder" Guid="*">', `        <Shortcut Id="DesktopLink" Name="${xml(m.name)}" Target="[INSTALLFOLDER]${xml(winPath(m.exe))}" WorkingDirectory="INSTALLFOLDER" />`, `        <RegistryValue Root="HKCU" Key="Software\\${xml(m.folder)}" Name="DesktopShortcut" Type="integer" Value="1" KeyPath="yes" />`, '      </Component>');
      L.push('    </ComponentGroup>');
      if (m.options.desktop) L.push('    <StandardDirectory Id="DesktopFolder" />');
    }
    L.push('    <Feature Id="Main">', '      <ComponentGroupRef Id="AppFiles" />');
    if (m.exe && (m.options.startMenu || m.options.desktop)) L.push('      <ComponentGroupRef Id="Shortcuts" />');
    L.push('    </Feature>', '  </Package>', '</Wix>');
    return L.join('\r\n') + '\r\n';
  };

  const WRITERS = { inno: toInno, nsis: toNsis, wix: toWix };
  // The script for one format, with the problems that stop it and the notes that only warn.
  const write = (m, fmt) => {
    const f = FORMATS.find((x) => x.id === fmt);
    if (!f) throw new InstallerError(`No format called ${fmt}.`);
    if (!f.ready) return { ok: false, format: f, problems: [{ field: 'format', text: f.why, level: 'error' }], warnings: [], text: '' };
    const all = check(m, fmt);
    const problems = all.filter((p) => p.level === 'error');
    const warnings = all.filter((p) => p.level !== 'error');
    return { ok: !problems.length, format: f, problems, warnings, text: problems.length ? '' : WRITERS[fmt](m), file: fmt === 'wix' ? 'Package.wxs' : `setup${f.ext}` };
  };

  // ---------- saving and opening the project
  const KIND = 'bambu-studio-glass-installer/1';
  const save = (m) => JSON.stringify({ kind: KIND, ...m }, null, 2);
  const open = (text) => {
    let o;
    try { o = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { throw new InstallerError(`This is not an installer project: ${e.message}`); }
    if (!o || o.kind !== KIND) throw new InstallerError('This is not an installer project saved by this tab.');
    const pick = (k, re, fallback) => (typeof o[k] === 'string' && re.test(o[k]) ? o[k] : fallback);
    const m = defaults({
      name: typeof o.name === 'string' ? o.name.slice(0, 120) : 'My App',
      files: Array.isArray(o.files) ? o.files.filter((f) => f && typeof f.path === 'string').slice(0, 20000).map((f) => ({ path: f.path.slice(0, 400), size: typeof f.size === 'number' ? f.size : null })) : [],
      pages: o.pages && typeof o.pages === 'object' ? Object.fromEntries(PAGES.map((p) => { const x = o.pages[p.id] || {}; return [p.id, { show: x.show !== false, head: typeof x.head === 'string' ? x.head.slice(0, 200) : p.head, text: typeof x.text === 'string' ? x.text.slice(0, 2000) : p.text }]; })) : undefined,
      options: o.options && typeof o.options === 'object' ? Object.fromEntries(['desktop', 'startMenu', 'path', 'run'].map((k) => [k, o.options[k] === true])) : undefined,
    });
    m.version = pick('version', /^[\d.]{1,23}$/, m.version);
    m.publisher = typeof o.publisher === 'string' ? o.publisher.slice(0, 120) : '';
    m.url = typeof o.url === 'string' ? o.url.slice(0, 400) : '';
    m.folder = typeof o.folder === 'string' ? o.folder.slice(0, 120) : m.folder;
    m.id = pick('id', GUID, m.id).toUpperCase();
    m.scope = o.scope === 'machine' ? 'machine' : 'user';
    m.output = pick('output', /^[A-Za-z0-9._-]{1,80}$/, m.output);
    m.source = typeof o.source === 'string' && /^[A-Za-z0-9._\-/ ]{1,120}$/.test(o.source) && !o.source.split('/').some((p) => p === '..' || p === '.') && !o.source.startsWith('/') ? o.source : 'dist';
    m.licence = typeof o.licence === 'string' ? o.licence.slice(0, 200000) : '';
    if (typeof o.exe === 'string' && m.files.some((f) => f.path === normPath(o.exe))) m.exe = normPath(o.exe);
    return m;
  };

  return { PAGES, FORMATS, KIND, InstallerError, defaults, guidFrom, guidFromBytes, addFiles, totals, check, write, fill, installDirShown, save, open, normPath };
});

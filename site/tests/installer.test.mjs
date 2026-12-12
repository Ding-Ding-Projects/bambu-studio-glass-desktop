// The Installer tab on the Tools page: an installer project written out as an Inno Setup, NSIS or
// WiX script, with the checks that stop a broken one. The scripts are not compiled here.
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const I = require(join(here, '..', 'src', 'installer-core.js'));

const sample = (over = {}) => {
  const m = I.defaults({
    name: 'Bambu Studio Glass',
    version: '0.1.171',
    publisher: 'Glass "Team" $1',
    files: [
      { path: 'BambuStudio-Glass.exe', size: 1000 },
      { path: 'resources/app.asar', size: 200 },
      { path: 'resources/locales/en {GB}.pak', size: 3 },
    ],
    ...over,
  });
  m.licence = 'The licence text.';
  return m;
};

test('a new project has every page, a stable id and the first program picked', () => {
  const m = sample();
  assert.deepEqual(Object.keys(m.pages), I.PAGES.map((p) => p.id));
  assert.equal(m.pages.installing.show, true);
  assert.equal(m.pages.ready.show, false, 'the Ready page is off until asked for');
  assert.equal(m.exe, 'BambuStudio-Glass.exe');
  assert.match(m.id, /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
  assert.equal(I.guidFrom('Bambu Studio Glass'), m.id, 'the same name gives the same id');
  assert.notEqual(I.guidFrom('Another app'), m.id);
  assert.equal(I.guidFromBytes(new Array(16).fill(255)), 'FFFFFFFF-FFFF-4FFF-BFFF-FFFFFFFFFFFF');
  assert.deepEqual(I.totals(m), { count: 3, bytes: 1203, unknown: 0 });
});

test('the checks stop a broken project and name the field to fix', () => {
  const fields = (m, f) => I.check(m, f).filter((p) => p.level === 'error').map((p) => p.field);
  assert.deepEqual(fields(sample(), 'inno'), []);
  assert.ok(fields(sample({ version: '1.two' }), 'inno').includes('version'));
  assert.ok(fields(sample({ version: '300.0.1' }), 'wix').includes('version'), 'an MSI version keeps its first number at 255 or less');
  assert.ok(!fields(sample({ version: '300.0.1' }), 'inno').includes('version'));
  assert.ok(fields(sample({ id: 'not-a-guid' }), 'inno').includes('id'));
  assert.ok(fields(sample({ folder: 'a/b' }), 'inno').includes('folder'));
  assert.ok(fields(sample({ folder: 'CON' }), 'inno').includes('folder'));
  assert.ok(fields(sample({ output: 'my setup' }), 'inno').includes('output'));
  assert.ok(fields(sample({ url: 'javascript:alert(1)' }), 'inno').includes('url'));
  for (const path of ['../evil.dll', 'a/./b.dll', 'a/nul.txt', 'bad|name.dll', 'trailing.']) {
    const m = sample();
    I.addFiles(m, [{ path, size: 1 }]);
    assert.ok(fields(m, 'inno').includes('files'), path);
  }
  const m = sample();
  m.licence = '';
  assert.ok(fields(m, 'inno').includes('licence'), 'the Licence page needs its text');
  m.pages.licence.show = false;
  assert.ok(!fields(m, 'inno').includes('licence'));
  const none = sample({ files: [] });
  assert.ok(fields(none, 'inno').includes('files'));
  const r = I.write(none, 'inno');
  assert.equal(r.ok, false);
  assert.equal(r.text, '', 'no script is written while a check fails');
});

test('adding files keeps one entry per path and turns backslashes into folders', () => {
  const m = sample();
  const added = I.addFiles(m, [{ path: 'resources\\app.asar', size: 999 }, { path: 'docs\\read me.txt', size: 4 }, { path: './x.dll', size: 2 }]);
  assert.equal(added, 2);
  assert.equal(m.files.find((f) => f.path === 'resources/app.asar').size, 999, 'the newer file wins');
  assert.ok(m.files.some((f) => f.path === 'docs/read me.txt'));
  assert.ok(m.files.some((f) => f.path === 'x.dll'));
});

test('Inno Setup: the setup section, the files in their folders, braces doubled and the page switches', () => {
  const m = sample();
  m.options.path = true;
  m.pages.welcome.head = 'Hello {name}';
  const t = I.write(m, 'inno').text;
  assert.match(t, new RegExp(`^AppId=\\{\\{${m.id}\\}$`, 'm'));
  assert.match(t, /^PrivilegesRequired=lowest$/m);
  assert.match(t, /^DefaultDirName=\{autopf\}\\Bambu Studio Glass$/m);
  assert.match(t, /^AppPublisher=Glass "Team" \$1$/m);
  assert.match(t, /^Source: "\{#SourceDir\}\\resources\\locales\\en \{\{GB\}\.pak"; DestDir: "\{app\}\\resources\\locales"; Flags: ignoreversion$/m);
  assert.match(t, /^DisableReadyPage=yes$/m);
  assert.match(t, /^LicenseFile=licence\.txt$/m);
  assert.match(t, /^\[Messages\]\r\nWelcomeLabel1=Hello Bambu Studio Glass\r\n/m, 'a changed page text is written, filled in');
  assert.doesNotMatch(t, /FinishedHeadingLabel/, 'an unchanged page keeps Inno Setup\'s own words');
  assert.match(t, /\[Registry\][\s\S]*ValueData: "\{olddata\};\{app\}"; Check: NeedsAddPath/);
  assert.match(t, /function NeedsAddPath/);
  assert.match(t, /\[Run\]\r\nFilename: "\{app\}\\BambuStudio-Glass\.exe"; Description: "Start Bambu Studio Glass"; Flags: nowait postinstall skipifsilent/);
  assert.ok(t.includes('\r\n') && !/[^\r]\n/.test(t), 'Windows line ends');
  m.options.path = false;
  m.scope = 'machine';
  const u = I.write(m, 'inno').text;
  assert.doesNotMatch(u, /NeedsAddPath/);
  assert.match(u, /^PrivilegesRequired=admin$/m);
});

test('NSIS: dollars and quotes escaped, every file removed again, the Start menu folder remembered', () => {
  const m = sample();
  m.options.path = true;
  const r = I.write(m, 'nsis');
  assert.ok(r.ok);
  assert.ok(r.warnings.some((w) => w.field === 'path'), 'PATH left out is said');
  const t = r.text;
  assert.match(t, /WriteRegStr HKCU "\$\{UNINSTKEY\}" "Publisher" "Glass \$\\"Team\$\\" \$\$1"/);
  assert.match(t, /^InstallDir "\$LOCALAPPDATA\\Programs\\Bambu Studio Glass"$/m);
  assert.match(t, /^RequestExecutionLevel user$/m);
  for (const f of m.files) {
    const win = f.path.replace(/\//g, '\\');
    assert.ok(t.includes(`File "\${SOURCEDIR}\\${win}"`), `installs ${f.path}`);
    assert.ok(t.includes(`Delete "$INSTDIR\\${win}"`), `removes ${f.path}`);
  }
  const at = (s) => t.indexOf(s);
  assert.ok(at('RMDir "$INSTDIR\\resources\\locales"') < at('RMDir "$INSTDIR\\resources"'), 'the deepest folder goes first');
  assert.ok(at('RMDir "$INSTDIR\\resources"') < at('RMDir "$INSTDIR"'));
  assert.doesNotMatch(t, /RMDir \/r/, 'never removes a folder with whatever is in it');
  assert.match(t, /MUI_STARTMENUPAGE_REGISTRY_VALUENAME "StartMenuFolder"/);
  assert.match(t, /MUI_STARTMENU_GETFOLDER Application \$StartMenuFolder/);
  assert.doesNotMatch(t, /WriteRegExpandStr|Environment/, 'PATH is never rewritten by NSIS');
  assert.equal((t.match(/^Section "/gm) || []).length, 2);
  assert.equal((t.match(/^SectionEnd/gm) || []).length, 2);
});

// A small check that the WiX file is well formed: every tag closes, in order.
const balanced = (x) => {
  const stack = [];
  for (const [, close, name, self] of x.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([A-Za-z:]+)[^>]*?(\/?)>/g)) {
    if (self) continue;
    if (close) { if (stack.pop() !== name) return false; } else stack.push(name);
  }
  return stack.length === 0;
};

test('WiX: a well-formed package with one component per file, its upgrade code and XML escaped', () => {
  const m = sample({ name: 'A & B <app>', folder: 'A and B' });
  m.options.path = true;
  const r = I.write(m, 'wix');
  assert.ok(r.ok);
  assert.equal(r.file, 'Package.wxs');
  const t = r.text;
  assert.ok(balanced(t), 'every tag closes');
  assert.match(t, new RegExp(`UpgradeCode="\\{${m.id}\\}"`));
  assert.match(t, /Name="A &amp; B &lt;app&gt;"/);
  assert.equal((t.match(/<File /g) || []).length, m.files.length);
  assert.match(t, /<Component Subdirectory="resources\\locales">\r\n {8}<File Source="dist\\resources\\locales\\en \{GB\}\.pak" Name="en \{GB\}\.pak" KeyPath="yes" \/>/);
  assert.match(t, /<Environment Id="AddToPath" Name="PATH" Value="\[INSTALLFOLDER\]"[^>]*Part="last"/);
  assert.match(t, /<ui:WixUI Id="WixUI_InstallDir" InstallDirectory="INSTALLFOLDER" \/>/);
  assert.ok(r.warnings.some((w) => w.field === 'scope'), 'per-user is said to be out of reach for this WiX script');
  assert.ok(r.warnings.some((w) => w.field === 'run'));
  m.pages.folder.show = false;
  assert.match(I.write(m, 'wix').text, /WixUI_Minimal/);
});

test('formats the website cannot make say why, and none is written', () => {
  for (const f of I.FORMATS.filter((x) => !x.ready)) {
    const r = I.write(sample(), f.id);
    assert.equal(r.ok, false);
    assert.equal(r.text, '');
    assert.match(r.problems[0].text, /desktop app|not offered/);
  }
  assert.deepEqual(I.FORMATS.filter((x) => x.ready).map((x) => x.id), ['inno', 'nsis', 'wix']);
  assert.throws(() => I.write(sample(), 'nope'), I.InstallerError);
});

test('a saved project opens again, and anything else is refused', () => {
  const m = sample();
  m.options.path = true;
  m.pages.finish.text = 'All done.';
  const back = I.open(I.save(m));
  assert.deepEqual(back, m);
  assert.throws(() => I.open('{"kind":"other"}'), /not an installer project/);
  assert.throws(() => I.open('not json'), /not an installer project/);
  const odd = I.open({ kind: I.KIND, name: 'X', id: 'bad', scope: 'root', output: 'a b', source: '../..', exe: 'missing.exe', options: { path: 'yes' }, files: [{ path: 'a.exe', size: 'big' }] });
  assert.equal(odd.scope, 'user');
  assert.equal(odd.output, 'X-Setup');
  assert.equal(odd.source, 'dist');
  assert.equal(odd.options.path, false);
  assert.equal(odd.exe, 'a.exe');
  assert.equal(odd.files[0].size, null);
  assert.match(odd.id, /^[0-9A-F-]{36}$/);
});

test('the tab reads only names and sizes and sends nothing', () => {
  const core = readFileSync(join(here, '..', 'src', 'installer-core.js'), 'utf8');
  const tools = readFileSync(join(here, '..', 'src', 'tools.js'), 'utf8');
  const at = tools.indexOf('function wireInstaller');
  assert.ok(at > 0, 'the tab is wired');
  const part = tools.slice(at, tools.indexOf('\n    // ====', at + 10) > 0 ? tools.indexOf('\n    // ====', at + 10) : at + 30000);
  for (const src of [core, part]) {
    assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
  }
  assert.doesNotMatch(core, /FileReader|arrayBuffer|\.text\(\)/, 'the core never reads a file');
  assert.doesNotMatch(part.replace(/licence[\s\S]{0,200}?\.text\(\)/g, ''), /arrayBuffer|readAsArrayBuffer/, 'only the licence text and a saved project are read');
});

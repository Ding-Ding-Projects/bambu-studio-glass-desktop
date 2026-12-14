// Rules for the page "Website as a desktop app": what the rule for a private repository asks for,
// the content this website carries (from its own search index), the route each visibility takes,
// a check of the files a window loaded, and the desktop wrapper you can save as a zip.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_PRIVAPP = api;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const RULES = [
    { id: 'content', text: 'Same reviewed content as the hosted site: home, download, every docs article and every feature article' },
    { id: 'offline', text: 'Fully offline: no remote file and no network request' },
    { id: 'build', text: 'Built from the same sources with one script next to build.bat and build-installer.bat' },
    { id: 'release', text: 'Released as a normal release file' },
    { id: 'launch', text: 'Checked by opening the built window, not by visiting a web address' },
  ];

  // Real pages of this website, one row a page, from window.BSG_INDEX
  const inventory = (index) => {
    const seen = new Map();
    for (const x of index || []) {
      if (!x || !x.u || !x.t) continue;
      const url = String(x.u).split('#')[0];
      let kind = '';
      if (x.k === 'Page' || x.k === 'Download') kind = 'Page';
      else if (x.k === 'Article' && /^docs\//.test(url)) kind = 'Docs article';
      else if (/^Feature/.test(x.k)) kind = 'Feature article';
      else continue;
      if (seen.has(url)) continue;
      const name = kind === 'Docs article' ? String(x.t).split(':')[0].trim() : String(x.t);
      seen.set(url, { name, kind, url });
    }
    return [...seen.values()];
  };
  const counts = (rows) => rows.reduce((c, r) => { c[r.kind] = (c[r.kind] || 0) + 1; return c; }, {});

  const STEPS = {
    public: [
      ['Build the website', 'node site/build.mjs, from the reviewed sources'],
      ['Publish to GitHub Pages', 'The Pages workflow hosts it on github.io'],
      ['Point About at the home page', 'The repository links the exact hosted page'],
      ['Attach the PDF edition', 'To the normal release'],
      ['Open the hosted pages', 'Home, a docs article, a feature article'],
    ],
    private: [
      ['Build the website', 'node site/build.mjs, from the same sources'],
      ['Run build-private-app.bat', 'Copies the website into the desktop wrapper and packages it'],
      ['Run the offline check', 'Opens home, a docs article and a feature article in the built window'],
      ['Publish a normal release', 'The packaged app is attached as a release file'],
      ['Nothing goes to a public host', 'Private pages are never put somewhere public to dodge the paid plan'],
    ],
  };
  const steps = (priv) => (priv ? STEPS.private : STEPS.public).map(([title, sub]) => ({ title, sub }));

  const ROUTES = [
    { id: 'home', label: 'Home', path: 'index.html' },
    { id: 'docs', label: 'Docs article', path: 'docs/building.html' },
    { id: 'feature', label: 'Feature article', path: 'features.html' },
  ];

  // Which files a window loaded came from somewhere other than its own origin
  const offline = (entries, origin) => {
    const files = [];
    for (const e of entries || []) {
      let u;
      try { u = new URL(e.name, origin); } catch (err) { continue; }
      if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') continue;
      files.push({ name: u.pathname, own: u.origin === origin || u.protocol === 'file:' });
    }
    return { files, remote: files.filter((f) => !f.own).length };
  };

  const decide = (priv, checks) => {
    const all = RULES.map((r) => ({ ...r, state: checks && checks[r.id] ? checks[r.id] : 'acc' }));
    const bad = all.filter((r) => r.state === 'bad').length;
    const title = priv
      ? (bad ? `${bad} of ${all.length} rules not met yet` : 'The rule applies: ship the website as a desktop app')
      : 'Out of scope today: this repository is public, so its website is hosted';
    return { rules: all, bad, title };
  };

  const MAIN = `// Opens the website from the files inside this package. Every request that is not a file in the
// package is refused, and the spelling dictionary download is off, so the window never reaches the
// network. A web link opens in your browser.
// SPDX-License-Identifier: AGPL-3.0-only
const { app, BrowserWindow, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const SITE = path.join(__dirname, 'site');
const local = (url) => /^(file|data|blob|devtools):/.test(url);

app.whenReady().then(() => {
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !local(d.url) }));
  const win = new BrowserWindow({
    width: 1280, height: 860, title: 'Bambu Studio Glass Docs', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (local(url)) return;
    e.preventDefault();
    if (/^https:/.test(url)) shell.openExternal(url);
  });
  win.loadURL(pathToFileURL(path.join(SITE, 'index.html')).href);
});
app.on('window-all-closed', () => app.quit());
`;

  const CHECK = `// Opens the built window's pages one by one and counts every request that is not a file in the
// package. Prints the result and exits with 1 if anything tried to reach the network.
// Run: npx electron check-offline.cjs
// SPDX-License-Identifier: AGPL-3.0-only
const { app, BrowserWindow, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const SITE = path.join(__dirname, 'site');
const ROUTES = ${JSON.stringify(ROUTES.map((r) => r.path))};
const local = (url) => /^(file|data|blob|devtools):/.test(url);

app.whenReady().then(async () => {
  const remote = [];
  let files = 0;
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => {
    if (local(d.url)) { files += 1; cb({}); return; }
    remote.push(d.url.slice(0, 120));
    cb({ cancel: true });
  });
  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false } });
  const pages = [];
  for (const r of ROUTES) {
    const url = pathToFileURL(path.join(SITE, r)).href;
    try {
      await win.loadURL(url);
      await new Promise((res) => setTimeout(res, 1500));
      pages.push({ route: r, title: win.webContents.getTitle(), ok: true });
    } catch (e) {
      pages.push({ route: r, ok: false, error: String(e.message || e).slice(0, 120) });
    }
  }
  const ok = pages.every((p) => p.ok) && remote.length === 0;
  console.log(JSON.stringify({ ok, pages, files, remote }, null, 2));
  app.exit(ok ? 0 : 1);
});
`;

  const BAT = `@echo off
rem Builds the website and packages it as a desktop app, for a copy of this repository that is
rem private. Needs Node.js. Run from the repository folder: private-app\\build-private-app.bat
setlocal
cd /d "%~dp0\\.."
node site\\build.mjs || exit /b 1
if exist private-app\\site rmdir /s /q private-app\\site
robocopy site\\dist private-app\\site /E /NFL /NDL /NJH /NJS >nul
if errorlevel 8 exit /b 1
cd private-app
call npm install --no-audit --no-fund || exit /b 1
call npx electron check-offline.cjs || exit /b 1
call npx electron-builder --win portable --publish never || exit /b 1
echo The packaged app is in private-app\\dist. Attach it to a normal release.
exit /b 0
`;

  const PKG = JSON.stringify({
    name: 'bambu-studio-glass-docs',
    version: '0.1.0',
    private: true,
    description: 'The Bambu Studio Glass website as a desktop app, for a private copy of the repository.',
    main: 'main.js',
    license: 'AGPL-3.0-only',
    scripts: { start: 'electron .', check: 'electron check-offline.cjs', dist: 'electron-builder --win portable --publish never' },
    devDependencies: { electron: '45.7.0', 'electron-builder': '26.18.0' },
    build: { appId: 'org.bambustudioglass.docs', productName: 'Bambu Studio Glass Docs', files: ['main.js', 'site/**/*'], directories: { output: 'dist' } },
  }, null, 2) + '\n';

  const README = `# The website as a desktop app

For a private copy of this repository. Hosting a private repository's GitHub Pages site needs a paid
plan, and private pages are never put on a public host instead. So the same website is packaged as a
small desktop app that opens its pages from the files inside it.

1. Put this \`private-app\` folder in the repository folder, next to \`build.bat\`.
2. Run \`private-app\\build-private-app.bat\`. It builds the website, copies it in, installs Electron,
   runs the offline check and packages the app into \`private-app\\dist\`.
3. Attach the packaged app to a normal release.

\`check-offline.cjs\` opens the home page, a docs article and a feature article in the built window and
fails if any of them asks for something that is not a file in the package. \`main.js\` refuses every
such request, and opens a web link in your browser instead of in the window.
`;

  const wrapperFiles = () => [
    { name: 'private-app/README.md', data: README },
    { name: 'private-app/package.json', data: PKG },
    { name: 'private-app/main.js', data: MAIN },
    { name: 'private-app/check-offline.cjs', data: CHECK },
    { name: 'private-app/build-private-app.bat', data: BAT.replace(/\n/g, '\r\n') },
  ];

  return { RULES, inventory, counts, steps, ROUTES, offline, decide, wrapperFiles };
});

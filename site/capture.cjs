// Takes real screen captures of the built website, for the README.
// It opens site/dist (served by serve.mjs) in the desktop runtime the app already
// installs, at a desktop and a phone size, and saves what the window shows.
//
//   node site/build.mjs
//   node site/serve.mjs 4173 &
//   xvfb-run -a -s "-screen 0 1600x1200x24" app/node_modules/electron/dist/electron --no-sandbox site/capture.cjs http://127.0.0.1:4173 docs/screenshots/website
//
// On a machine with a screen, leave out xvfb-run.
// SPDX-License-Identifier: AGPL-3.0-only
const { app, BrowserWindow } = require('electron');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

// Arguments come after this script's own path, wherever the runtime's own flags sit.
const args = process.argv.slice(process.argv.findIndex((a) => /capture\.cjs$/.test(a)) + 1);
const origin = args[0] || 'http://127.0.0.1:4173';
const out = resolve(args[1] || 'docs/screenshots/website');
const preview = args[2] ? resolve(args[2]) : '';
const BASE = '/bambu-studio-glass-desktop/';
const DESK = { w: 1440, h: 900 };
const PHONE = { w: 390, h: 844 };
const NARROW = { w: 320, h: 640 };
const click = (sel) => `document.querySelector(${JSON.stringify(sel)}).click()`;
// A small picture drawn in the page and pasted as a data: address, to show decoding.
const picture = `(() => { const c = document.createElement('canvas'); c.width = 360; c.height = 200; const g = c.getContext('2d');
  const f = g.createLinearGradient(0, 0, 360, 200); f.addColorStop(0, '#1fa84f'); f.addColorStop(1, '#0aa6a6'); g.fillStyle = f; g.fillRect(0, 0, 360, 200);
  g.fillStyle = 'rgba(255,255,255,.9)'; g.font = '700 30px sans-serif'; g.fillText('Decoded in', 28, 92); g.fillText('this browser', 28, 132);
  const i = document.querySelector('#b64-in'); i.value = c.toDataURL('image/png'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`;
// A right-click, or a long press on a phone, opens the part's own menu at that point.
const ctx = (sel) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + Math.min(160, r.width / 2), clientY: r.top + Math.min(70, r.height / 2) })); })()`;
const range = (sel, v) => `(() => { const r = document.querySelector(${JSON.stringify(sel)}); r.value = ${JSON.stringify(String(v))}; r.dispatchEvent(new Event('input', { bubbles: true })); })()`;
// Parts changed on other pages, as the Settings card lists them. The lock's check values here are
// placeholders for the list only: no PIN opens them.
// Open page tabs for the tab captures: one pinned, a group of two and two loose ones.
const TABS = (dock) => ({ on: true, dock, groups: [{ id: 'g1', name: 'Make things', c: 'violet', shut: false }], tabs: [
  { u: 'index.html', t: 'Home', nav: 'index.html', pin: true, at: 1 }, { u: 'features.html', t: 'Features', nav: 'features.html', at: 2 },
  { u: 'tools.html', t: 'Tools', nav: 'tools.html', g: 'g1', at: 3 }, { u: 'docs.html', t: 'Docs', nav: 'docs.html', g: 'g1', at: 4 },
  { u: 'changes.html', t: 'Changes', nav: 'changes.html', at: 5 }] });
const PARTS = {
  'bsg-looks': { parts: { 'index.html|#main>section:nth-of-type(1)': { name: 'Panel: Download for your computer', look: { fill: '#3b1f5c', edge: '#d946ef', radius: 36, shadow: 'glow', motion: 'dramatic' } }, 'features.html|#main>div:nth-of-type(1)>h1:nth-of-type(1)': { name: 'Heading: Features', look: { color: '#ffb86b', size: 140, weight: '800' } } } },
  'bsg-locks': { parts: { 'tools.html|#main>div:nth-of-type(2)': { name: 'Panel: One-time codes', at: Date.now(), methods: [{ kind: 'pin', salt: 'AAAAAAAAAAAAAAAAAAAAAA==', hash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' }, { kind: 'otp', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', digits: 6, period: 30 }] } } },
  'bsg-folds': { parts: { 'changes.html|#main>div:nth-of-type(1)>div:nth-of-type(1)': { name: 'Filters' } } },
  'bsg-logo': { kind: 'ring' },
};
const jump = (sel) => `document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'start', behavior: 'instant' }); scrollBy({ top: -90, behavior: 'instant' })`;
const type = (sel, text) => `(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`;

// A file put in a file field, the way choosing one in the dialog does. body is text, or a script that makes a Blob.
const give = (sel, name, body, isScript = false) => `(async () => { const b = ${isScript ? body : `new Blob([${JSON.stringify(body)}])`}; const dt = new DataTransfer(); dt.items.add(new File([await b], ${JSON.stringify(name)})); const i = document.querySelector(${JSON.stringify(sel)}); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((ok) => setTimeout(ok, 400)); })()`;
// Types the code an account makes right now into the check step, the way a phone showing it would be read.
const codeNow = (b32, digits, period, algorithm) => `(async () => { const T = window.BSGTools; const c = await T.totp(T.base32Decode(${JSON.stringify(b32)}), Date.now() / 1000, { digits: ${digits}, period: ${period}, algorithm: ${JSON.stringify(algorithm)} }); const i = document.querySelector('[data-otp=typed]'); i.value = c; i.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const KEEP = [click('[data-otp=test]'), click('[data-k=start]'), type('[data-k=p1]', 'plate one, ink two'), type('[data-k=p2]', 'plate one, ink two'), click('[data-k=seal]')];
const INKS = 'name,kind,price,note\nPLA Basic,Ink,19.99,"Easy to print, the usual pick"\nPETG HF,Ink,21.50,Strong and a little bendy\nTPU 95A,Ink,32,"Soft, prints slowly"\nPLA Silk,Ink,24.99,"Shiny, ""silk"" finish"\nSupport for PLA,Ink,34.99,Breaks away cleanly\n';
const PIC = `new Promise((ok) => { const c = document.createElement('canvas'); c.width = 640; c.height = 400; const g = c.getContext('2d'); const f = g.createLinearGradient(0, 0, 640, 400); f.addColorStop(0, '#6c5ce7'); f.addColorStop(1, '#0aa6a6'); g.fillStyle = f; g.fillRect(0, 0, 640, 400); g.fillStyle = 'rgba(255,255,255,.92)'; g.font = '700 46px sans-serif'; g.fillText('Plate 1, ready', 40, 210); c.toBlob(ok, 'image/png'); })`;
const ZIP3MF = `Promise.resolve(new Blob([window.BSG_EXPORT.zip([{ name: 'Metadata/model_settings.config', data: '<config/>' }, { name: '3D/3dmodel.model', data: '<model unit="millimeter">' + '<vertex x="0" y="0" z="0"/>'.repeat(400) + '</model>' }, { name: 'Metadata/plate_1.png', data: new Uint8Array(2048) }, { name: 'Metadata/project_settings.config', data: '{"layer_height":"0.2"}' }])]))`;
// A photo-like picture of a QR code: the setup address drawn by the site's own QR maker, turned a little on a desk.
const DRAWN = `(async () => { const c = document.querySelector('[data-dr=canvas]'); const pick = (k) => document.querySelector('[data-pen="' + k + '"]').click(); const hue = (h) => document.querySelector('[data-colour="' + h + '"]').click(); const go = async (pts) => { const b = c.getBoundingClientRect(); const ev = (t, p) => c.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 7, isPrimary: true, button: 0, buttons: t === 'pointerup' ? 0 : 1, pressure: 0.6, clientX: b.left + b.width * p[0], clientY: b.top + b.height * p[1] })); ev('pointerdown', pts[0]); for (const p of pts.slice(1)) { ev('pointermove', p); await new Promise((ok) => setTimeout(ok, 8)); } ev('pointerup', pts[pts.length - 1]); }; const wave = (y, a, n) => Array.from({ length: n }, (_, i) => [0.08 + 0.84 * i / (n - 1), y + Math.sin(i / 3) * a]); hue('#ffb020'); pick('highlighter'); await go(wave(0.78, 0.01, 30)); hue('#ff5a5f'); pick('ring'); await go([[0.12, 0.14], [0.42, 0.52]]); hue('#4fb3ff'); pick('arrow'); await go([[0.72, 0.18], [0.5, 0.34]]); hue('#b18cff'); pick('neon'); await go(wave(0.62, 0.05, 40)); hue('#7bd88f'); pick('brush'); await go(Array.from({ length: 30 }, (_, i) => [0.62 + 0.25 * Math.cos(i / 5), 0.45 + 0.18 * Math.sin(i / 5)])); hue('#16181f'); pick('pencil'); await go(wave(0.9, 0.02, 24)); pick('marker'); })()`;
const QRPIC = `new Promise((ok) => { const q = window.BSG_QR.make('otpauth://totp/Print%20farm:workshop?secret=JBSWY3DPEHPK3PXP&issuer=Print%20farm', { level: 'M' }); const c = document.createElement('canvas'); c.width = 900; c.height = 680; const g = c.getContext('2d'); const f = g.createLinearGradient(0, 0, 900, 680); f.addColorStop(0, '#5b4a3a'); f.addColorStop(1, '#2f2620'); g.fillStyle = f; g.fillRect(0, 0, 900, 680); g.translate(450, 340); g.rotate(-0.21); const px = 9, side = (q.size + 8) * px; g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-side / 2 + 14, -side / 2 + 18, side, side); g.fillStyle = '#f4f1ea'; g.fillRect(-side / 2, -side / 2, side, side); g.fillStyle = '#1b1b1b'; q.modules.forEach((r, y) => r.forEach((d, x) => { if (d) g.fillRect(-side / 2 + (x + 4) * px, -side / 2 + (y + 4) * px, px, px); })); c.toBlob(ok, 'image/png'); })`;
// A pretend camera for the captures: a canvas stream showing a QR code of a web address, which is not a setup address.
const FAKECAM = `(() => { const q = window.BSG_QR.make('https://example.org/print-farm-menu', { level: 'M' }); const c = document.createElement('canvas'); c.width = 640; c.height = 640; const g = c.getContext('2d'); let t = 0; const draw = () => { t += 0.03; g.setTransform(1, 0, 0, 1, 0, 0); const f = g.createLinearGradient(0, 0, 640, 640); f.addColorStop(0, '#3b4a5c'); f.addColorStop(1, '#1c242e'); g.fillStyle = f; g.fillRect(0, 0, 640, 640); g.translate(320, 330); g.rotate(0.12 + Math.sin(t) * 0.02); const px = 9, side = (q.size + 8) * px; g.fillStyle = '#fafafa'; g.fillRect(-side / 2, -side / 2, side, side); g.fillStyle = '#111'; q.modules.forEach((r, y) => r.forEach((d, x) => { if (d) g.fillRect(-side / 2 + (x + 4) * px, -side / 2 + (y + 4) * px, px, px); })); requestAnimationFrame(draw); }; draw(); navigator.mediaDevices.getUserMedia = async () => c.captureStream(15); })()`;
// name, page, size, theme, then the steps a person would take before the capture
// A few days of notices and changes, so the Activity page shows what it does with real entries.
const H = 3600e3; const T0 = Date.now();
const ACT = {
  'bsg-notices': [
    { id: 'n1', at: T0 - 50 * H, kind: 'ok', text: 'Theme set to Light. Easy on the eyes, wah.', page: 'Settings', read: true },
    { id: 'n2', at: T0 - 30 * H, kind: 'info', text: 'Copied the checksum of the Windows installer.', page: 'Download', read: true },
    { id: 'n3', at: T0 - 26 * H, kind: 'warn', text: 'This browser blocked the copy. Select the text and copy it yourself.', page: 'Tools', read: false },
    { id: 'n4', at: T0 - 5 * H, kind: 'ok', text: 'Language switched to English and Cantonese.', page: 'Settings', read: false },
    { id: 'n5', at: T0 - 2 * H, kind: 'problem', text: 'That words file was not read: the entry for "printer" is listed twice.', page: 'Settings', read: false },
    { id: 'n6', at: T0 - 0.3 * H, kind: 'ok', text: 'Accent colour set to Violet.', page: 'Settings', read: false },
  ],
  'bsg-history': [
    { id: 'h1', at: T0 - 50 * H, key: 'bsg-site-settings', area: 'Look', action: 'added', before: null, after: '{"theme":"dark","accent":"mint"}', summary: 'Look: first saved' },
    { id: 'h2', at: T0 - 49 * H, key: 'bsg-site-settings', area: 'Look', action: 'changed', before: '{"theme":"dark","accent":"mint"}', after: '{"theme":"light","accent":"mint"}', summary: 'Look: Theme: dark to light' },
    { id: 'h3', at: T0 - 5 * H, key: 'bsg-site-prefs', area: 'Language and modes', action: 'added', before: null, after: '{"lang":"both"}', summary: 'Language and modes: first saved' },
    { id: 'h4', at: T0 - 4 * H, key: 'bsg-site-prefs', area: 'Language and modes', action: 'changed', before: '{"lang":"both"}', after: '{"lang":"both","narr":true,"funEn":3}', summary: 'Language and modes: Narrator: off to on, Playful level, English: nothing to 3' },
    { id: 'h5', at: T0 - 0.3 * H, key: 'bsg-site-settings', area: 'Look', action: 'changed', before: '{"theme":"light","accent":"mint"}', after: '{"theme":"dark","accent":"violet"}', summary: 'Look: Theme: light to dark, Accent colour: mint to violet' },
  ],
  'bsg-history-labels': { h2: 'Before the demo' },
};
// A few notes, one G-code editor emptied and some history, so the Workspace shows what it does.
const XC = 'bambu-lab-x1-carbon-0-4-nozzle';
const WSNOTE = '<h1>Print notes for the hinge bracket set</h1><p>Plate 1 holds the eight hinge pins in PLA Basic. Plate 2 holds the brackets in PETG HF, printed at 0.20 mm with three wall loops.</p><p>Use a <strong>glue stick on the textured PEI plate</strong> for PETG HF, then wash it off with warm water.</p><h2>Before plate 2</h2><ul><li>Dry PETG HF at 65 °C for 6 hours.</li><li>Brim of 5 mm on plate 2 only.</li><li>Check the first layer scan before leaving the printer.</li></ul><table><thead><tr><th>Plate</th><th>Ink</th><th>Layer</th><th>Time</th></tr></thead><tbody><tr><td>Plate 1</td><td>PLA Basic</td><td>0.16 mm</td><td>36 min</td></tr><tr><td>Plate 2</td><td>PETG HF</td><td>0.20 mm</td><td>2 h 58 min</td></tr></tbody></table><h2>After printing</h2><p>Bag the spare pins with the brackets.</p>';
const WS = {
  'bsg-notes': [
    { id: 'note0001', title: 'Print notes', html: WSNOTE, edited: T0 - 0.4 * H, versions: [] },
    { id: 'note0002', title: 'Customer brief', html: '<p>Twelve sets in black, shipped by Friday.</p>', edited: T0 - 50 * H, versions: [] },
    { id: 'note0003', title: 'Calibration log', html: '<h2>Calibration log</h2><ol><li><strong>Flow:</strong> 0.98 for PETG HF</li></ol>', edited: T0 - 120 * H, versions: [] },
    { id: 'note0004', title: 'Assembly steps', html: '<ol><li>Lay out the parts from each plate.</li></ol>', edited: T0 - 200 * H, versions: [] },
  ],
  'bsg-note-open': 'note0001',
  'bsg-gcode': { [XC]: { layer_change_gcode: '' } },
  'bsg-gcode-pick': { printer: XC, field: 'layer_change_gcode' },
  'bsg-ws-history': [
    { id: 'h1', at: T0 - 26 * H, what: 'Applied starting point Printer default to Machine start G-code', snap: null },
    { id: 'h2', at: T0 - 3 * H, what: 'Cleared Layer change G-code', snap: null },
    { id: 'h3', at: T0 - 0.4 * H, what: 'Saved "Print notes"', snap: null },
  ],
};
const WSFLOAT = { ...WS, 'bsg-ws-layout': { places: { left: { tabs: ['notes', 'editors'], active: 'editors' }, center: { tabs: ['gcode', 'note'], active: 'gcode' }, right: { tabs: ['settings'], active: 'settings' }, bottom: { tabs: ['history'], active: 'history' } }, floats: [{ id: 'outline', x: 560, y: 120, w: 340, h: 280 }], closed: [], sizes: { left: 300, right: 300, bottom: 200 } } };
// A tab picked up and held over the centre, so the dock targets show.
const HOLD = (sel) => `(() => { const t = document.querySelector(${JSON.stringify(sel)}); const r = t.getBoundingClientRect(); const ws = document.querySelector('[data-dock]').getBoundingClientRect(); const o = { bubbles: true, pointerId: 3, isPrimary: true, button: 0, buttons: 1 }; t.dispatchEvent(new PointerEvent('pointerdown', { ...o, clientX: r.left + 20, clientY: r.top + 10 })); document.dispatchEvent(new PointerEvent('pointermove', { ...o, clientX: r.left + 60, clientY: r.top + 40 })); document.dispatchEvent(new PointerEvent('pointermove', { ...o, clientX: ws.left + ws.width / 2 + 8, clientY: ws.top + ws.height / 2 + 6 })); })()`;
const SHOTS = [
  ['home-dark', 'index.html', DESK, 'dark'],
  ['home-light', 'index.html', DESK, 'light'],
  ['screens-dark', 'screens.html', DESK, 'dark'],
  ['screens-surface-list-light', 'screens.html', DESK, 'light', [click('.combo-btn'), click('.pop .rx'), type('.pop input', 'build|desk')]],
  ['screens-viewer-dark', 'screens/prepare.html', DESK, 'dark'],
  ['screens-one-light', 'screens/build-assistant-light.html', DESK, 'light'],
  ['phone-screen-one-dark', 'screens/prepare.html', PHONE, 'dark'],
  ['narrow-screen-one-light', 'screens/prepare.html', NARROW, 'light'],
  ['roadmap-dark', 'roadmap.html', DESK, 'dark'],
  ['roadmap-filter-dark', 'roadmap.html', DESK, 'dark', [click('.head > .tools > .search .rx'), type('.head > .tools > .search input', 'ink|printer')]],
  ['features-dark', 'features.html', DESK, 'dark'],
  ['features-works-here-light', 'features.html', DESK, 'light', [click('.head .combo-btn'), click('.head .opts [data-value=here]')]],
  ['features-select-many-dark', 'features.html', DESK, 'dark', [click('[data-pick-toggle]'), click('.fsec [data-id]:nth-of-type(1)'), click('.fsec [data-id]:nth-of-type(2)'), click('.fsec [data-id]:nth-of-type(3)')]],
  ['changes-select-many-light', 'changes.html', DESK, 'light', [click('[data-pick-toggle]'), click('.rels [data-id]:nth-of-type(1)'), click('.rels [data-id]:nth-of-type(2)')]],
  ['feature-article-dark', 'features/regex-search.html', DESK, 'dark'],
  ['tools-base64-dark', 'tools.html', DESK, 'dark', [type('#b64-in', 'Bambu Studio Glass turns text into Base64 and back, in this browser.')]],
  ['tools-base64-error-light', 'tools.html', DESK, 'light', [click('[data-b64=dir] [data-value=decode]'), type('#b64-in', 'QmFtYnUgU3R1ZGlv\nIEdsYXNz*IQ==')]],
  ['tools-base64-picture-dark', 'tools.html', DESK, 'dark', [click('[data-b64=dir] [data-value=decode]'), picture]],
  ['tools-converter-light', 'tools.html#converter', DESK, 'light'],
  ['tools-converter-csv-dark', 'tools.html#converter', DESK, 'dark', [give('[data-cv=file]', 'ink-prices.csv', INKS), click('[data-cv=go]')]],
  ['tools-converter-fix-dark', 'tools.html#converter', DESK, 'dark', [give('[data-cv=file]', 'broken.csv', 'name,note\nPLA,"never closed\nPETG,fine\n'), click('[data-cv=go]')]],
  ['tools-converter-picture-light', 'tools.html#converter', DESK, 'light', [give('[data-cv=file]', 'plate.png', PIC, true), click('.cvto [role=option][data-value=webp]'), range('[data-quality]', 72), click('[data-cv=go]')]],
  ['tools-converter-zip-dark', 'tools.html#converter', DESK, 'dark', [give('[data-cv=file]', 'benchy.3mf', ZIP3MF, true), click('[data-cv=go]')]],
  ['tools-base64-history-light', 'tools.html', DESK, 'light', [type('#b64-in', 'Ink Dispenser, slot 2: PETG HF'), click('[data-b64=swap]'), click('[data-b64=clear]'), jump('.thist')]],
  ['tools-codes-dark', 'tools.html#authenticator', DESK, 'dark', [click('[data-otp=test]'), type('[data-otp=secret]', 'otpauth://totp/Example:demo@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example&algorithm=SHA256&digits=8&period=60'), click('[data-otp=add]'), codeNow('JBSWY3DPEHPK3PXP', 8, 60, 'SHA256'), click('[data-otp=confirm]'), click('.otp [data-act=next]'), click('[data-otp=check]'), `scrollTo({ top: 0, behavior: 'instant' })`]],
  ['tools-codes-check-light', 'tools.html#authenticator', DESK, 'light', [click('[data-otp=test]'), type('[data-otp=secret]', 'JBSW Y3DP EHPK 3PXP'), type('[data-otp=name]', 'Print farm'), click('[data-otp=add]'), type('[data-otp=typed]', '123456'), click('[data-otp=confirm]'), jump('[data-otp=checkstep]')]],
  ['tools-codes-kept-dark', 'tools.html#authenticator', DESK, 'dark', KEEP],
  ['tools-codes-locked-light', 'tools.html#authenticator', DESK, 'light', [...KEEP, click('[data-k=lock]'), type('[data-k=p]', 'plate one, ink three'), click('[data-k=open]')]],
  ['tools-codes-read-light', 'tools.html#authenticator', DESK, 'light', [give('[data-otp=file]', 'setup-code.png', QRPIC, true), "new Promise((ok) => setTimeout(ok, 700))", jump('[data-otp=qr]')]],
  ['tools-codes-camera-dark', 'tools.html#authenticator', DESK, 'dark', [FAKECAM, click('[data-otp=camera]'), "new Promise((ok) => setTimeout(ok, 1500))", jump('[data-otp=cam]')]],
  ['phone-codes-camera-dark', 'tools.html#authenticator', PHONE, 'dark', [FAKECAM, click('[data-otp=camera]'), "new Promise((ok) => setTimeout(ok, 1500))", jump('[data-otp=cam]')]],
  ['tools-types-dark', 'tools.html#types', DESK, 'dark', ["new Promise((ok) => setTimeout(ok, 900))", jump('[data-tool=types]')]],
  ['tools-types-split-light', 'tools.html#types', DESK, 'light', [click('[data-ty=view] [data-value=split]'), click('[data-ty=lang] .combo-btn'), click('[data-ty=lang] [data-value=rust]'), "new Promise((ok) => setTimeout(ok, 900))", jump('[data-tool=types]')]],
  ['tools-types-lock-dark', 'tools.html#types', DESK, 'dark', [click('[data-ty=lock]'), click('[data-ty=kindbox] .combo-btn'), click('[data-ty=kindbox] [data-value=string]'), click('[data-ty=lang] .combo-btn'), click('[data-ty=lang] [data-value=python]'), "new Promise((ok) => setTimeout(ok, 900))", jump('[data-tool=types]')]],
  ['tools-types-graphql-light', 'tools.html#types', DESK, 'light', [click('[data-ty=kind] [data-value=graphql]'), click('[data-ty=lang] .combo-btn'), click('[data-ty=lang] [data-value=kotlin]'), "new Promise((ok) => setTimeout(ok, 900))", jump('[data-tool=types]')]],
  ['tools-types-node-dark', 'tools.html#types', DESK, 'dark', [click('.tyrow[data-path="$.plates[0]"]'), click('[data-opt=tynode]'), click('[data-ty=lang] .combo-btn'), click('[data-ty=lang] [data-value=go]'), "new Promise((ok) => setTimeout(ok, 900))", jump('[data-tool=types]')]],
  ['phone-types-table-dark', 'tools.html#types', PHONE, 'dark', [click('[data-ty=view] [data-value=table]'), "new Promise((ok) => setTimeout(ok, 900))", jump('[data-ty=views]')]],
  ['tools-draw-dark', 'tools.html#draw', DESK, 'dark', [give('[data-dr=file]', 'plate-preview.png', PIC, true), DRAWN, "new Promise((ok) => setTimeout(ok, 700))", jump('[data-tool=draw]')]],
  ['tools-draw-disc-light', 'tools.html#draw', DESK, 'light', [DRAWN, click('[data-dr=shape] [data-value=disc]'), click('[data-dr=fmt] [data-value=svg]'), "new Promise((ok) => setTimeout(ok, 900))", jump('[data-tool=draw]')]],
  ['tools-draw-clear-dark', 'tools.html#draw', DESK, 'dark', [DRAWN, click('[data-dr=clear]'), "new Promise((ok) => setTimeout(ok, 900))"]],
  ['phone-draw-dark', 'tools.html#draw', PHONE, 'dark', [DRAWN, "new Promise((ok) => setTimeout(ok, 700))", jump('[data-dr=bar]')]],
  ['tools-webapp-path-light', 'tools.html#webapp', DESK, 'light', ["(() => { const z = document.querySelector('[data-wa=pathdrop]'); const dt = new DataTransfer(); dt.items.add(new File(['{}'], 'printers.json', { type: 'application/json' })); z.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); })(); 0", "new Promise((ok) => setTimeout(ok, 900))", "document.querySelector('.twapath').scrollIntoView({ block: 'center', behavior: 'instant' }); 0"]],
  ['tools-webapp-dark', 'tools.html#webapp', DESK, 'dark', [click('[data-wa=layers] [data-layer=e3]'), click('[data-wa=tab] [data-value=style]'), click('[data-wa=tone] [data-value=second]'), "new Promise((ok) => setTimeout(ok, 900))", jump('[data-tool=webapp]')]],
  ['tools-webapp-phone-menu-light', 'tools.html#webapp', DESK, 'light', [click('[data-wa=bp] [data-value=phone]'), click('[data-wa=layers] [data-layer=e4]'), click('[data-wa=menubtn]'), "new Promise((ok) => setTimeout(ok, 900))", jump('[data-tool=webapp]')]],
  ['tools-webapp-done-dark', 'tools.html#webapp', DESK, 'dark', ["HTMLAnchorElement.prototype.click = function () { if (!this.download) HTMLElement.prototype.click.call(this); }; 0", click('[data-wa=make]'), "new Promise((ok) => setTimeout(ok, 1600))"]],
  ['tools-webapp-ctxmenu-dark', 'tools.html#webapp', DESK, 'dark', [jump('[data-wa=stage]'), "(() => { const el = document.querySelector('[data-wa=host]').shadowRoot.querySelector('h1'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: r.left + Math.min(120, r.width / 2), clientY: r.top + Math.min(20, r.height / 2) })); })(); 0"]],
  ['tools-webapp-ctxmenu-more-light', 'tools.html#webapp', DESK, 'light', [jump('[data-wa=stage]'), "(() => { const el = document.querySelector('[data-wa=host]').shadowRoot.querySelector('[data-id=e3]'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: r.left + Math.min(120, r.width / 2), clientY: r.top + Math.min(20, r.height / 2) })); })(); 0", click('.ctxmenu [data-more]')]],
  ['phone-webapp-ctxmenu-dark', 'tools.html#webapp', PHONE, 'dark', [jump('[data-wa=stage]'), "(() => { const el = document.querySelector('[data-wa=host]').shadowRoot.querySelector('h1'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: r.left + Math.min(120, r.width / 2), clientY: r.top + Math.min(20, r.height / 2) })); })(); 0"]],
  ['phone-webapp-ctxmenu-more-light', 'tools.html#webapp', PHONE, 'light', [jump('[data-wa=stage]'), "(() => { const el = document.querySelector('[data-wa=host]').shadowRoot.querySelector('h1'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, clientX: r.left + Math.min(120, r.width / 2), clientY: r.top + Math.min(20, r.height / 2) })); })(); 0", click('.ctxmenu [data-more]')]],
  ['phone-settings-schedule-combo-dark', 'settings.html', PHONE, 'dark', [jump('[data-rule-form]'), click('[data-rule-setting] .combo-btn')]],
  ['settings-schedule-combo-light', 'settings.html', DESK, 'light', [jump('[data-rule-form]'), click('[data-rule-setting] .combo-btn')]],
  ['phone-webapp-dark', 'tools.html#webapp', PHONE, 'dark', ["new Promise((ok) => setTimeout(ok, 700))", jump('[data-wa=stage]')]],
  ['phone-codes-check-dark', 'tools.html#authenticator', PHONE, 'dark', [type('[data-otp=secret]', 'JBSWY3DPEHPK3PXP'), type('[data-otp=name]', 'Print farm'), click('[data-otp=add]'), jump('[data-otp=qr]')]],
  ['move-map-dark', 'move-map.html', DESK, 'dark', [click('.stop:nth-child(3)')]],
  ['docs-article-dark', 'docs/building.html', DESK, 'dark'],
  ['download-dark', 'download.html', DESK, 'dark'],
  ['download-light', 'download.html', DESK, 'light'],
  ['settings-dark', 'settings.html', DESK, 'dark'],
  ['settings-violet-light', 'settings.html', DESK, 'light', [click('[data-set=accent] [data-value=violet]')]],
  ['search-dark', 'index.html', DESK, 'dark', [click('[data-open-palette]'), type('#palette input', 'ink')]],
  ['not-found-dark', 'no-such-page', DESK, 'dark'],
  ['changes-dark', 'changes.html', DESK, 'dark'],
  ['changes-only-github-light', 'changes.html', DESK, 'light', [click('.head .combo-btn'), click('.head .opts [data-value=unlisted]')]],
  ['download-changes-dark', 'download.html', DESK, 'dark', ["document.querySelector('.clist') && document.querySelector('.clist').scrollIntoView({ block: 'center' })"]],
  ['settings-two-key-open-dark', 'settings.html', DESK, 'dark', [click('[data-reset]'), "document.querySelector('#twokey').scrollIntoView({ block: 'center' })"]],
  ['settings-two-key-armed-light', 'settings.html', DESK, 'light', [click('[data-reset]'), click('[data-tk-key="1"]'), click('[data-tk-key="2"]'), "document.querySelector('#twokey').scrollIntoView({ block: 'center' })"]],
  ['settings-two-key-sliding-dark', 'settings.html', DESK, 'dark', [click('[data-reset]'), click('[data-tk-key="1"]'), click('[data-tk-key="2"]'), "(() => { const r = document.querySelector('.tk-range'); r.value = 72; r.dispatchEvent(new Event('input', { bubbles: true })); })()", "document.querySelector('#twokey').scrollIntoView({ block: 'center' })"]],
  ['screens-door-monitor-dark', 'screens.html', DESK, 'dark', [click('.combo-btn'), click('.opts [data-value="Door monitor"]')]],
  ['docs-door-monitor-dark', 'docs/door-monitor.html', DESK, 'dark'],
  ['phone-screens-dark', 'screens.html', PHONE, 'dark'],
  ['phone-home-dark', 'index.html', PHONE, 'dark'],
  ['phone-home-light', 'index.html', PHONE, 'light'],
  ['phone-roadmap-dark', 'roadmap.html', PHONE, 'dark'],
  ['phone-download-dark', 'download.html', PHONE, 'dark'],
  ['phone-features-dark', 'features.html', PHONE, 'dark'],
  ['phone-screens-select-many-dark', 'screens.html', PHONE, 'dark', [click('[data-pick-toggle]'), click('.fsec [data-id]:nth-of-type(1)'), click('.fsec [data-id]:nth-of-type(2)'), jump('.fsec')]],
  ['phone-feature-article-light', 'features/command-palette.html', PHONE, 'light'],
  ['phone-tools-dark', 'tools.html', PHONE, 'dark', [type('#b64-in', 'Hello from a phone')]],
  ['phone-codes-light', 'tools.html#authenticator', PHONE, 'light', [click('[data-otp=test]')]],
  ['phone-converter-dark', 'tools.html#converter', PHONE, 'dark', [give('[data-cv=file]', 'ink-prices.csv', INKS), click('[data-cv=go]')]],
  ['phone-more-dark', 'index.html', PHONE, 'dark', [click('[data-open-more]')]],
  ['phone-changes-dark', 'changes.html', PHONE, 'dark'],
  ['phone-two-key-light', 'settings.html', PHONE, 'light', [click('[data-reset]'), click('[data-tk-key="1"]'), click('[data-tk-key="2"]'), "(() => { const r = document.querySelector('.tk-range'); r.value = 72; r.dispatchEvent(new Event('input', { bubbles: true })); })()", "document.querySelector('#twokey').scrollIntoView({ block: 'center' })"]],
  ['narrow-home-dark', 'index.html', NARROW, 'dark'],
  ['narrow-screens-dark', 'screens.html', NARROW, 'dark'],
  ['narrow-features-dark', 'features.html', NARROW, 'dark'],
  ['narrow-settings-light', 'settings.html', NARROW, 'light'],
  ['narrow-changes-light', 'changes.html', NARROW, 'light'],
  ['narrow-two-key-dark', 'settings.html', NARROW, 'dark', [click('[data-reset]'), click('[data-tk-key="1"]'), "document.querySelector('#twokey').scrollIntoView({ block: 'center' })"]],
  ['narrow-tools-light', 'tools.html', NARROW, 'light', [type('#b64-in', 'Small screens work too')]],
  ['narrow-converter-light', 'tools.html#converter', NARROW, 'light'],
  // language, voice and comfort settings; the sixth part is what this browser had stored before the visit
  ['settings-language-dark', 'settings.html#language', DESK, 'dark', [jump('#language')]],
  ['settings-both-languages-light', 'settings.html#language', DESK, 'light', [click('[data-pref=lang] [data-value=both]'), jump('#language')]],
  ['home-cantonese-dark', 'index.html', DESK, 'dark', [], { 'bsg-site-prefs': { lang: 'yue' } }],
  ['home-both-languages-light', 'index.html', DESK, 'light', [], { 'bsg-site-prefs': { lang: 'both' } }],
  ['settings-school-mode-dark', 'settings.html#school', DESK, 'dark', [jump('#school')], { 'bsg-school': { on: true, name: '' } }],
  ['settings-schedule-dark', 'settings.html#schedule', DESK, 'dark', [jump('#schedule')], { 'bsg-site-prefs': { rules: [{ id: 'r1', enabled: true, label: 'Evenings', setting: 'theme', value: 'dark', from: '19:00', to: '07:00', days: 'every' }] } }],
  ['settings-focus-light', 'settings.html#focus', DESK, 'light', [jump('#focus')], { 'bsg-site-prefs': { focus: { time: true, momentum: true } } }],
  ['settings-name-sounds-dark', 'settings.html#name', DESK, 'dark', [jump('#name')], { 'bsg-site-prefs': { name: 'Print Room', names: ['Garage Lab', 'Night Shift'], sound: { on: true, vol: 0.7 } } }],
  ['words-drop-light', 'index.html', DESK, 'light', ["(() => { const dt = new DataTransfer(); dt.items.add(new File(['{}'], 'my-words.json', { type: 'application/json' })); const m = document.querySelector('main'); m.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt })); m.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })); })(); 0"]],
  ['quick-fix-toast-light', 'index.html', DESK, 'light', ["window.BSG_PREFS.showReminder(); 0", click('[data-m=off]'), "document.querySelector('.toast .qfix .qf-ctl').click(); 0"]],
  ['settings-guided-rule-dark', 'settings.html#schedule', DESK, 'dark', [jump('#schedule'), "(() => { const s = (q, v) => { const i = document.querySelector(q); i.value = v; i.dispatchEvent(new Event('input')); }; s('[data-rule-from]', '21:30'); s('[data-rule-to]', '06:45'); s('[data-rule-start]', '2027-03-10'); s('[data-rule-end]', '2027-03-01'); })(); 0"]],
  ['phone-guided-pin-light', 'settings.html#school', PHONE, 'light', [click('[data-school-switch]'), "(() => { const s = (q, v) => { const i = document.querySelector(q); i.value = v; i.dispatchEvent(new Event('input')); }; s('[data-sf-secret]', '4817'); s('[data-sf-secret2]', '4812'); document.querySelector('[data-school-form]').scrollIntoView({ block: 'center' }); })(); 0"]],
  ['phone-settings-offline-dark', 'settings.html#offline', PHONE, 'dark', [jump('#offline')], {}],
  ['phone-settings-name-light', 'settings.html#name', PHONE, 'light', [jump('#name')], { 'bsg-site-prefs': { name: 'Print Room', names: ['Garage Lab'] } }],
  ['setup-invite-dark', 'index.html', DESK, 'dark', [], { 'bsg-setup': null }],
  ['setup-look-light', 'index.html', DESK, 'light', ["window.BSG_PREFS.setup(1); 0", click('dialog.setup [data-su-set=accent] [data-value=violet]')]],
  ['setup-done-dark', 'index.html', DESK, 'dark', ["window.BSG_PREFS.setup(3); 0", "(() => { const i = document.querySelector('dialog.setup [data-su-name]'); i.value = 'Print Room'; i.dispatchEvent(new Event('input')); })()", click('dialog.setup [data-su=next]')]],
  ['phone-setup-language-light', 'index.html', PHONE, 'light', ["window.BSG_PREFS.setup(0); 0"]],
  ['settings-setup-guide-light', 'settings.html#setup', DESK, 'light', [jump('#setup')], { 'bsg-setup': { state: 'open', step: 2, at: 1797066721219 } }],
  ['tabs-group-dark', 'tools.html', DESK, 'dark', [], { 'bsg-tabs': TABS('top') }],
  ['tabs-menu-light', 'tools.html', DESK, 'light', [click('.pt[data-u="tools.html"] .pt-more')], { 'bsg-tabs': TABS('top') }],
  ['tabs-left-light', 'docs.html', DESK, 'light', [], { 'bsg-tabs': TABS('left') }],
  ['phone-tabs-dark', 'features.html', PHONE, 'dark', [], { 'bsg-tabs': TABS('right') }],
  ['settings-tabs-light', 'settings.html#tabs', DESK, 'light', [jump('#tabs')], { 'bsg-tabs': TABS('bottom') }],
  // Built with SITE_ACTIONS_FILE holding GitHub's "Actions has been disabled" answer, served at DRUM_ORIGIN.
  ['download-drumroll-rolling-dark', 'download.html', DESK, 'dark', ["window.BSG_DRUMROLL.roll(false); 0", "new Promise((ok) => setTimeout(ok, 300))"], {}, { origin: 'DRUM_ORIGIN' }],
  ['download-drumroll-reveal-light', 'download.html', DESK, 'light', ["new Promise((ok) => setTimeout(ok, 2400))"], {}, { origin: 'DRUM_ORIGIN' }],
  ['phone-download-drumroll-dark', 'download.html', PHONE, 'dark', ["new Promise((ok) => setTimeout(ok, 2400))"], {}, { origin: 'DRUM_ORIGIN' }],
  ['home-dim-sum-dark', 'index.html', DESK, 'dark', ["document.querySelector('[data-dimsum-now]') ? document.querySelector('[data-dimsum-now]').click() : window.BSG_PREFS.showDimSum()"]],
  ['features-school-mode-light', 'features.html', DESK, 'light', [], { 'bsg-school': { on: true, name: 'Class time' } }],
  ['feature-dim-sum-school-mode-dark', 'features/dim-sum.html', DESK, 'dark', [], { 'bsg-school': { on: true, name: '' } }],
  ['phone-settings-language-dark', 'settings.html#language', PHONE, 'dark', [click('[data-pref=lang] [data-value=both]'), jump('#language')]],
  ['phone-home-cantonese-light', 'index.html', PHONE, 'light', [], { 'bsg-site-prefs': { lang: 'yue' } }],
  ['narrow-settings-schedule-light', 'settings.html#schedule', NARROW, 'light', [jump('#schedule')]],
  // the Activity page: notification centre, history with restore, selection and export
  ['activity-dark', 'activity.html', DESK, 'dark', [], ACT],
  ['activity-light', 'activity.html', DESK, 'light', [], ACT],
  ['activity-selected-dark', 'activity.html', DESK, 'dark', [click('[data-notes] .arow .cb'), "document.querySelectorAll('[data-notes] .arow .cb')[2].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))"], ACT],
  ['activity-history-diff-light', 'activity.html', DESK, 'light', [click('[data-hist] [data-h-act="diff"]'), "document.querySelector('[data-hist]').scrollIntoView({ block: 'start', behavior: 'instant' }); scrollBy({ top: -90, behavior: 'instant' })"], ACT],
  ['activity-export-dark', 'activity.html', DESK, 'dark', [click('[data-notes] [data-n-act="exportall"]')], ACT],
  ['activity-clear-two-key-light', 'activity.html', DESK, 'light', [click('[data-notes] .arow .cb'), click('[data-notes] [data-n-act="clear"]'), click('.tkdialog [data-tk-key="1"]'), click('.tkdialog [data-tk-key="2"]'), "(() => { const r = document.querySelector('.tkdialog .tk-range'); r.value = 70; r.dispatchEvent(new Event('input', { bubbles: true })); })()"], ACT],
  ['phone-activity-dark', 'activity.html', PHONE, 'dark', [], ACT],
  ['narrow-activity-light', 'activity.html', NARROW, 'light', [], ACT],
  ['narrow-home-both-languages-dark', 'index.html', NARROW, 'dark', [], { 'bsg-site-prefs': { lang: 'both' } }],
  // controls on every page: the right-click menu, restyling, locks, folds, info buttons, the logo, colours
  ['controls-menu-dark', 'features.html', DESK, 'dark', [ctx('main .card')]],
  ['controls-restyle-light', 'index.html', DESK, 'light', ["BSG_CONTROLS.editLook(document.querySelector('main .card'))", click('.aedialog [data-swatch=fill]'), range('.aedialog [data-num=radius]', 40), click('.aedialog [data-pickset=shadow] [data-value=glow]'), click('.aedialog [data-pickset=motion] [data-value=dramatic]')]],
  ['controls-lock-new-dark', 'index.html', DESK, 'dark', ["BSG_CONTROLS.newLock(document.querySelector('main .card'))", type('.lkdialog [data-a=pin]', '2468'), click('.lkdialog .lk-mix .combo-btn')]],
  ['controls-lock-qr-light', 'index.html', DESK, 'light', ["BSG_CONTROLS.newLock(document.querySelector('main .card'))", click('.lkdialog .lk-mix .combo-btn'), click('.lkdialog .lk-mix [data-value="pin+otp"]'), type('.lkdialog [data-a=pin]', '2468'), click('.lkdialog [data-next]'), type('.lkdialog [data-a2=pin]', '2468')]],
  ['controls-lock-qr-phone-dark', 'index.html', PHONE, 'dark', ["BSG_CONTROLS.newLock(document.querySelector('main .card'))", click('.lkdialog .lk-mix .combo-btn'), click('.lkdialog .lk-mix [data-value="password+pin+otp"]'), type('.lkdialog [data-a=pin]', '2468'), type('.lkdialog [data-a=password]', 'dimsum42'), click('.lkdialog [data-next]')]],
  ['controls-locked-light', 'index.html', DESK, 'light', ["BSG_CONTROLS.newLock(document.querySelector('main .card'))", type('.lkdialog [data-a=pin]', '2468'), click('.lkdialog [data-next]'), type('.lkdialog [data-a2=pin]', '2468'), click('.lkdialog [data-go]')]],
  ['controls-unlock-wrong-dark', 'index.html', DESK, 'dark', ["BSG_CONTROLS.newLock(document.querySelector('main .card'))", type('.lkdialog [data-a=pin]', '2468'), click('.lkdialog [data-next]'), type('.lkdialog [data-a2=pin]', '2468'), click('.lkdialog [data-go]'), click('.lockcover button'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]')]],
  ['features-folded-light', 'features.html', DESK, 'light', [click('main .foldbtn')]],
  ['controls-menu-filter-light', 'features.html', DESK, 'light', [ctx('main .card'), type('.ctxmenu .cm-filter input', 'lo'), click('.ctxmenu .rx')]],
  ['controls-lock-wait-dark', 'index.html', DESK, 'dark', ["BSG_CONTROLS.newLock(document.querySelector('main .card'))", type('.lkdialog [data-a=pin]', '2468'), click('.lkdialog [data-next]'), type('.lkdialog [data-a2=pin]', '2468'), click('.lkdialog [data-go]'), click('.lockcover button'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), click('.lkdialog [data-game=mole]')]],
  ['controls-lock-clock-light', 'index.html', DESK, 'light', ["BSG_CONTROLS.newLock(document.querySelector('main .card'))", type('.lkdialog [data-a=pin]', '2468'), click('.lkdialog [data-next]'), type('.lkdialog [data-a2=pin]', '2468'), click('.lkdialog [data-go]'), click('.lockcover button'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), type('.lkdialog [data-a=pin]', '1357'), click('.lkdialog [data-go]'), click('.lkdialog [data-game=clock]')]],
  ['controls-help-desk-dark', 'index.html', DESK, 'dark', ["BSG_CONTROLS.newLock(document.querySelector('main .card'))", type('.lkdialog [data-a=pin]', '2468'), click('.lkdialog [data-next]'), type('.lkdialog [data-a2=pin]', '2468'), click('.lkdialog [data-go]'), click('.lockcover button'), click('.lkdialog [data-help]'), click('.lkdialog [data-helpgo]')]],
  ['settings-parts-dark', 'settings.html#parts', DESK, 'dark', [jump('#parts')], PARTS],
  ['settings-own-accent-light', 'settings.html', DESK, 'light', [click('[data-own-accent]'), "document.querySelector('[data-own-picker]').scrollIntoView({ block: 'center' })"]],
  ['settings-own-accent-on-dark', 'settings.html', DESK, 'dark', [], { 'bsg-site-settings': { theme: 'dark', motion: 'full', accent: 'own', own: { hex: '#ff6b9d' } } }],
  ['settings-info-dark', 'settings.html', DESK, 'dark', [click('.srow .infobtn')]],
  ['settings-rainbow-dark', 'settings.html', DESK, 'dark', [click('[data-set=accent] [data-value=rainbow]'), "new Promise((ok) => setTimeout(ok, 700))", "document.querySelector('[data-rb-box]').scrollIntoView({ block: 'center' })"]],
  ['settings-rainbow-range-light', 'settings.html', DESK, 'light', [click('[data-rb-col] [data-value=range]'), "document.querySelector('[data-rb-box]').scrollIntoView({ block: 'center' })"], { 'bsg-site-settings': { theme: 'light', motion: 'full', accent: 'rainbow', rainbow: { level: 9, colours: 'range', from: 180, to: 300, sat: 120 } } }],
  ['phone-settings-rainbow-light', 'settings.html', PHONE, 'light', ["new Promise((ok) => setTimeout(ok, 500))", "document.querySelector('[data-rb-box]').scrollIntoView({ block: 'start' })"], { 'bsg-site-settings': { theme: 'light', motion: 'full', accent: 'rainbow', rainbow: { level: 7, dir: 'bounce', colours: 'warm', stepped: true } } }],
  ['home-rainbow-dark', 'index.html', DESK, 'dark', ["new Promise((ok) => setTimeout(ok, 1300))"], { 'bsg-site-settings': { theme: 'dark', motion: 'full', accent: 'rainbow', rainbow: { level: 6 } } }],
  ['tools-colour-dark', 'tools.html', DESK, 'dark', [click('[data-tabs] [data-value=colour]'), type('[data-col-in]', 'oklch(70% 0.19 330)')]],
  ['tools-colour-light', 'tools.html', DESK, 'light', [click('[data-tabs] [data-value=colour]'), type('[data-col-in]', 'rebeccapurple')]],
  ['phone-controls-menu-dark', 'features.html', PHONE, 'dark', [ctx('main .card')]],
  ['narrow-tools-colour-light', 'tools.html', NARROW, 'light', [click('[data-tabs] [data-value=colour]')]],
  ['workspace-dark', 'workspace.html', DESK, 'dark', [], WS],
  ['workspace-light', 'workspace.html', DESK, 'light', [], WS],
  ['workspace-blank-editor-dark', 'workspace.html', DESK, 'dark', [click('#tab-gcode')], WS],
  ['workspace-floating-light', 'workspace.html', DESK, 'light', [], WSFLOAT],
  ['workspace-dock-targets-dark', 'workspace.html', DESK, 'dark', [HOLD('#tab-history')], WS],
  ['workspace-move-menu-light', 'workspace.html', DESK, 'light', [click('[data-place=left] [data-gmenu]')], WS],
  ['phone-workspace-dark', 'workspace.html', PHONE, 'dark', [], WS],
  ['narrow-workspace-light', 'workspace.html', NARROW, 'light', [click('#tab-gcode')], WS],
  ['docs-pdf-dark', 'docs.html', DESK, 'dark', [jump('#pdf')]],
  ['phone-docs-pdf-light', 'docs.html', PHONE, 'light', [jump('#pdf')]],
];

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-proxy-server'); // the pages are on this machine
const log = (t) => process.stderr.write(t + '\n');
process.on('unhandledRejection', (err) => { log('capture failed: ' + (err && err.stack || err)); app.exit(1); });
app.on('window-all-closed', () => {}); // windows are opened one after another
app.whenReady().then(async () => {
  mkdirSync(out, { recursive: true });
  if (preview) mkdirSync(preview, { recursive: true });
  const report = [];
  // CAPTURE_ONLY=tools retakes only the captures whose names match, while a page is being worked on.
  const only = process.env.CAPTURE_ONLY ? new RegExp(process.env.CAPTURE_ONLY) : null;
  // A capture with a seventh field { origin: 'NAME' } needs a second build served at the address in that
  // environment variable (the drumroll needs a release record that says GitHub Actions is off); without it, it is skipped.
  for (const [name, page, size, theme, steps = [], stored = {}, from = {}] of SHOTS.filter(([n]) => !only || only.test(n))) {
    if (from.origin && !process.env[from.origin]) { log('skipping ' + name + ': ' + from.origin + ' is not set'); continue; }
    const host = from.origin ? process.env[from.origin] : origin;
    const win = new BrowserWindow({ width: size.w, height: size.h, useContentSize: true, frame: false, show: true, webPreferences: { sandbox: true, contextIsolation: true } });
    win.setContentSize(size.w, size.h);
    // The visitor's settings: the chosen theme, full motion. Stored before the page under test loads.
    log('capturing ' + name);
    const errors = [];
    win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(String(message).slice(0, 200)); });
    await win.loadURL(host + BASE + 'build.json');
    await win.webContents.executeJavaScript(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem('bsg-site-settings', ${JSON.stringify(JSON.stringify({ theme, motion: 'full' }))})`);
    // No surprise, reminder or setup invite pops up by chance in a capture; the captures that show one ask for it.
    await win.webContents.executeJavaScript(`sessionStorage.setItem('bsg-dimsum-drawn', 'true'); localStorage.setItem('bsg-mess', JSON.stringify({ last: Date.now() })); localStorage.setItem('bsg-setup', JSON.stringify({ state: 'done', step: 0, at: Date.now() }));`);
    for (const [k, v] of Object.entries(stored)) await win.webContents.executeJavaScript(`localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(JSON.stringify(v))})`);
    await win.loadURL(host + BASE + page).catch(() => {});
    await wait(2600); // entrance animations finish
    for (const step of steps) { await win.webContents.executeJavaScript(step).catch((err) => errors.push('step failed: ' + step.slice(0, 80) + ' ' + String(err).slice(0, 120))); await wait(1300); }
    const facts = await win.webContents.executeJavaScript(`({
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      width: innerWidth, height: innerHeight, theme: document.documentElement.dataset.theme, motion: document.documentElement.dataset.motion,
      fonts: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family).filter((v, i, a) => a.indexOf(v) === i),
      clipped: [...document.querySelectorAll('.chip, .tab, .tabbar a, h1, h2, .ttl')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim().slice(0, 40)).slice(0, 8),
      offscreen: [...document.querySelectorAll('main *, dialog[open] *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.right > innerWidth + 1 || r.left < -1) && !e.closest('.tablewrap, .tyscroll, pre, .aurora, .pvbox .o'); }).map((e) => (e.className || e.tagName).toString().slice(0, 30)).slice(0, 8),
    })`);
    const image = await win.webContents.capturePage();
    writeFileSync(join(out, name + '.png'), image.toPNG());
    if (preview) writeFileSync(join(preview, name + '.jpg'), image.resize({ width: Math.round(size.w / (size.w > 600 ? 2 : 1)) }).toJPEG(72));
    report.push({ name, page, ...facts, errors, bytes: image.toPNG().length });
    win.destroy();
  }
  console.log(JSON.stringify(report, null, 1));
  app.quit();
});

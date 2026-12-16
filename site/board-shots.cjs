// Draws each screen board as a picture (the Charge redesign in design/screen-map/charge where it
// has one, otherwise design/screen-map/screens), sets it beside the real
// capture of the same screen from docs/screenshots, and measures how close the two are.
//
//   xvfb-run -a app/node_modules/electron/dist/electron --no-sandbox site/board-shots.cjs
//
// Writes docs/boards/<board>.png and site/src/parity.json. The website build reads that file for
// the "Board and build" pages; a test fails when a screen board is missing from it.
//
// The boards are drawn here with a small copy of their template rules (holes, sc-if, sc-for), in
// the theme of its capture (dark when there is none), with motion off. Their web fonts are left out, so the system font stands in.
// The two numbers are rough: colour compares the average colour of small squares, layout compares
// where the edges of panels, text and buttons fall. The boards hold invented sample data, so
// 100 is not expected even for a faithful build.
// SPDX-License-Identifier: AGPL-3.0-only
const { app, BrowserWindow, nativeImage } = require('electron');
const { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');

const repo = resolve(__dirname, '..');
const boardDir = join(repo, 'design', 'screen-map', 'screens');
// The Charge redesign boards. A screen board drawn there is used in place of the older one;
// Parameters was redrawn there as ProcessSettings.
const chargeDir = join(repo, 'design', 'screen-map', 'charge');
const CHARGE_NAME = { Parameters: 'ProcessSettings' };
const outDir = join(repo, 'docs', 'boards');
const outJson = join(repo, 'site', 'src', 'parity.json');

// Which capture of the built app shows the same screen as each board. null: not built yet.
const PAIRS = [
  ['Home', 'home.png'],
  ['Prepare', 'prepare.png'],
  ['Parameters', 'process-settings-strength.png'],
  ['Preview', 'preview-sliced.png'],
  ['Device', 'device.png'],
  ['SendPrint', 'send-print.png'],
  ['Melodies', 'melodies.png'],
  ['MelodyCreator', 'melody-creator.png'],
  ['MultiDevice', 'farm.png'],
  ['Project', 'project.png'],
  ['Calibration', 'calibration-result.png'],
  ['Preferences', 'preferences.png'],
  ['FirstStart', 'first-start.png'],
  ['Problems', 'problems.png'],
  // Feature boards whose part of the app is built, beside the capture that shows it.
  ['FeatFunnyEmoji', 'preferences-comfort.png', 'features-1-language-look'],
  ['FeatVocabularyDropApply', 'words-drop.png', 'features-1-language-look'],
  ['FeatPersonalVocabulary', 'words-list.png', 'features-1-language-look'],
  ['FeatSchoolMode', 'school-on.png', 'features-1-language-look'],
  ['FeatScheduledSettings', 'schedule.png', 'features-1-language-look'],
  ['FeatAdhdModes', 'focus-prepare.png', 'features-1-language-look'],
  ['FeatOfflineDocs', 'help.png', 'features-3-records-tools'],
  ['FeatChangelog', 'whats-new.png', 'features-3-records-tools'],
  ['FeatRenderedProviderText', 'help-notes.png', 'features-3-records-tools'],
  ['FeatBase64Tools', 'base64.png', 'features-3-records-tools'],
  ['FeatFrontProvenance', 'home-provenance.png', 'features-4-evidence-pages-status'],
];

class DCLogic { constructor(p) { this.props = p || {}; this.state = {}; } setState(s) { Object.assign(this.state, typeof s === 'function' ? s(this.state) : s); } }

/** Turns one board file into plain HTML, as its first view shows it. Style sheets the board links
 * from its own folder (the Charge boards share glass3.css) are written into the page. */
function boardHtml(src, theme, dir) {
  const sheets = dir ? [...src.slice(0, src.indexOf('<x-dc>')).matchAll(/<link rel="stylesheet" href="\.\/([A-Za-z0-9-]+\.css)">/g)]
    .map((m) => `<style>${readFileSync(join(dir, m[1]), 'utf8')}</style>`).join('') : '';
  // Their entrance animations are cut to their last frame, so a board is drawn as it settles.
  const still = dir ? '<style>*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}</style>' : '';
  const tpl = /<x-dc>([\s\S]*)<\/x-dc>/.exec(src)[1].replace(/<\/?helmet>/g, '').replace(/<link[^>]*fonts\.googleapis[^>]*>/g, '');
  const sc = /<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/.exec(src)[1];
  const C = new Function('DCLogic', `${sc}\nreturn Component;`)(DCLogic);
  const vals = new C({ theme, motion: false }).renderVals();
  const toks = tpl.split(/(<sc-for\b[^>]*>|<\/sc-for>|<sc-if\b[^>]*>|<\/sc-if>)/);
  let i = 0;
  const parse = (end) => {
    const out = [];
    while (i < toks.length) {
      const t = toks[i++];
      if (t === end) return out;
      if (t.startsWith('<sc-for')) out.push({ k: 'for', list: /list="\{\{\s*([^}]+?)\s*\}\}"/.exec(t)[1], as: /as="([^"]+)"/.exec(t)[1], kids: parse('</sc-for>') });
      else if (t.startsWith('<sc-if')) out.push({ k: 'if', v: /value="\{\{\s*([^}]+?)\s*\}\}"/.exec(t)[1], kids: parse('</sc-if>') });
      else out.push({ k: 't', t });
    }
    return out;
  };
  const tree = parse(null);
  const look = (path, scope) => { const p = path.split('.'); let cur = p[0] in scope ? scope[p[0]] : vals[p[0]]; for (const k of p.slice(1)) cur = cur == null ? cur : cur[k]; return cur; };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const render = (nodes, scope) => nodes.map((n) => {
    if (n.k === 't') return n.t.replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, h) => { const v = look(h, scope); return typeof v === 'function' || v == null ? '' : esc(v); });
    if (n.k === 'if') return look(n.v, scope) ? render(n.kids, scope) : '';
    return (look(n.list, scope) || []).map((it) => render(n.kids, { ...scope, [n.as]: it })).join('');
  }).join('');
  // No script runs in the drawn board: it is a picture of the first view.
  const body = render(tree, {}).replace(/hint-placeholder-[a-z]+="[^"]*"/g, '').replace(/<script\b[\s\S]*?<\/script>/g, '');
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">${sheets}${still}<body style="margin:0;overflow:hidden">${body}`;
}

/** Grey levels of a picture shrunk to w by h, and its RGB values. */
function sample(img, w, h) {
  const bm = img.resize({ width: w, height: h, quality: 'best' }).toBitmap(); // BGRA
  const grey = new Float64Array(w * h); const rgb = new Float64Array(w * h * 3);
  for (let p = 0; p < w * h; p++) {
    const b = bm[p * 4], g = bm[p * 4 + 1], r = bm[p * 4 + 2];
    rgb[p * 3] = r; rgb[p * 3 + 1] = g; rgb[p * 3 + 2] = b;
    grey[p] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return { grey, rgb };
}
function edges(grey, w, h) {
  const e = new Float64Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const at = (dx, dy) => grey[(y + dy) * w + x + dx];
    const gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
    const gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
    e[y * w + x] = Math.hypot(gx, gy);
  }
  return e;
}
function pearson(a, b) {
  const n = a.length; let ma = 0, mb = 0;
  for (let k = 0; k < n; k++) { ma += a[k]; mb += b[k]; }
  ma /= n; mb /= n;
  let sab = 0, saa = 0, sbb = 0;
  for (let k = 0; k < n; k++) { const da = a[k] - ma, db = b[k] - mb; sab += da * db; saa += da * da; sbb += db * db; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}
function compare(boardImg, buildImg) {
  const a = sample(boardImg, 96, 60), b = sample(buildImg, 96, 60);
  let d = 0; for (let k = 0; k < a.rgb.length; k++) d += Math.abs(a.rgb[k] - b.rgb[k]);
  const colour = Math.round(100 * (1 - d / a.rgb.length / 255));
  const ea = edges(sample(boardImg, 240, 150).grey, 240, 150), eb = edges(sample(buildImg, 240, 150).grey, 240, 150);
  const layout = Math.round(100 * Math.max(0, pearson(ea, eb)));
  return { colour, layout };
}

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-proxy-server');
app.whenReady().then(async () => {
  mkdirSync(outDir, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'boards-'));
  const win = new BrowserWindow({ width: 1440, height: 900, useContentSize: true, frame: false, show: true, webPreferences: { sandbox: true, javascript: false } });
  win.setContentSize(1440, 900);
  const items = [];
  for (const [board, capture, dir = 'screens'] of PAIRS) {
    const charge = dir === 'screens' && join(chargeDir, `${CHARGE_NAME[board] || board}.dc.html`);
    const file = charge && existsSync(charge) ? charge : join(boardDir, '..', dir, `${board}.dc.html`);
    const src = readFileSync(file, 'utf8');
    const rel = file.slice(join(repo, 'design', 'screen-map').length + 1).replace(/\\/g, '/');
    const title = /<title>([^<{]*)/.exec(src)?.[1].trim() || board;
    const cap = capture && join(repo, 'docs', 'screenshots', capture);
    if (cap && !existsSync(cap)) throw new Error(`docs/screenshots/${capture} is missing`);
    const built = cap && nativeImage.createFromPath(cap);
    // Draw the board in the theme the capture was taken in, so the colours can be compared.
    const theme = built && sample(built, 48, 30).grey.reduce((a, v) => a + v, 0) / 1440 > 128 ? 'light' : 'dark';
    const page = join(tmp, `${board}.html`);
    writeFileSync(page, boardHtml(src, theme, file === charge ? chargeDir : null));
    await win.loadFile(page);
    await new Promise((r) => setTimeout(r, 700));
    const shot = await win.webContents.capturePage();
    const png = `${board.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}.png`;
    writeFileSync(join(outDir, png), shot.toPNG());
    const item = { board, title, boardFile: `design/screen-map/${rel}`, kind: dir === 'screens' ? 'screen' : 'feature', picture: png, capture, theme };
    if (built) Object.assign(item, compare(shot, built));
    items.push(item);
    console.log(board, theme, capture || '(not built)', item.colour ?? '', item.layout ?? '');
  }
  writeFileSync(outJson, `${JSON.stringify({ checked: new Date().toISOString(), items }, null, 1)}\n`);
  app.quit();
}).catch((err) => {
  // A missing board or capture ends the run with its reason instead of leaving the window open.
  console.error(err);
  app.exit(1);
});

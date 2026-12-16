// Starts the real app with a throwaway profile and saves a picture of each screen.
// Usage: npm run shots  (from app/), or: electron ../tools/screenshots/main.cjs [out-dir]
// On Linux without a display: xvfb-run -a electron --no-sandbox ../tools/screenshots/main.cjs
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { app, dialog, safeStorage } = require('electron');
// Pictures show times on the Eastern clock, as the owner reads them, whatever zone this machine is in.
process.env.TZ = process.env.BSG_SHOTS_TZ || 'America/Toronto';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sampleStl } = require('./sample.cjs');

const appDir = path.resolve(__dirname, '..', '..', 'app');
const self = process.argv.findIndex((a) => path.resolve(a) === __filename);
const outDir = path.resolve(process.env.BSG_SHOTS_OUT || (self >= 0 && process.argv[self + 1]) || path.join(__dirname, 'out'));
// BSG_SHOTS_PLAN names another plan in this folder, such as plan-damaged.cjs.
const plan = require(path.join(__dirname, path.basename(process.env.BSG_SHOTS_PLAN || 'plan.cjs')));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-shots-'));
// A plan can ask for the full slicing engine; the stand-in from the tests answers in its place.
if (plan.fullEngine && process.platform !== 'win32') {
  const wrapper = path.join(profile, 'bsg-slicer');
  fs.writeFileSync(wrapper, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(appDir, 'tests', 'stand-in-slicer.cjs'))} "$@"\n`, { mode: 0o755 });
  process.env.BSG_SLICER = wrapper;
  process.env.BSG_SLICER_RESOURCES = path.join(appDir, 'tests', 'fixtures', 'slicer-resources');
} else {
  delete process.env.BSG_SLICER;
}
app.setPath('userData', profile);
// Open in your editor needs an editor to show: a stand-in called code on PATH, which starts nothing.
if (process.platform !== 'win32') {
  const bin = path.join(profile, 'editors');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'code'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  process.env.PATH = bin + path.delimiter + (process.env.PATH || '');
}
// A plan can put files into the profile before the app starts, to show how it copes with them.
for (const [name, text] of Object.entries(plan.seed || {})) fs.writeFileSync(path.join(profile, path.basename(name)), text);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
// Software drawing, so the 3D view also shows up on a machine with no graphics card.
for (const [name, value] of [['enable-unsafe-swiftshader'], ['ignore-gpu-blocklist'], ['use-gl', 'angle'], ['use-angle', 'swiftshader'], ['in-process-gpu'], ['disable-gpu-compositing']]) {
  app.commandLine.appendSwitch(name, value);
}
app.commandLine.appendSwitch('password-store', 'basic');
app.setAppPath(appDir);

// A stand-in printer on this machine, so the Device screen has a live print to show.
const printerReport = {
  gcode_state: 'RUNNING', mc_percent: 42, mc_remaining_time: 73, layer_num: 189, total_layer_num: 450,
  nozzle_temper: 219.6, nozzle_target_temper: 220, bed_temper: 54.8, bed_target_temper: 55, chamber_temper: 31,
  subtask_name: 'Twisted vase', wifi_signal: '-48dBm', spd_lvl: 2, lights_report: [{ node: 'chamber_light', mode: 'on' }],
  cooling_fan_speed: '11', nozzle_diameter: '0.4',
  // Two toolheads, each with its temperature packed as target * 65536 + current: right 235, left 220.
  device: { extruder: { state: 2, info: [{ id: 0, hnow: 0, info: 8, temp: 235 * 65536 + 234 }, { id: 1, hnow: 1, info: 8, temp: 220 * 65536 + 219 }] } },
  ams: { tray_now: '1', ams: [{ id: '0', humidity_raw: '18', tray: [
    { id: '0', tray_type: 'PLA', tray_color: 'F4F4F4FF', tray_sub_brands: 'PLA Basic', remain: 80 },
    { id: '1', tray_type: 'PLA', tray_color: '00AE42FF', tray_sub_brands: 'PLA Basic', remain: 55 },
    { id: '2', tray_type: 'PETG', tray_color: '2B2B2BFF', tray_sub_brands: 'PETG HF', remain: 8 },
    { id: '3' }] }] },
};
process.env.FAKE_PRINTER_REPORT = JSON.stringify({ print: printerReport });
// A stand-in for GitHub, so the update card on Home can show a build on the way and one ready.
// It starts with nothing newer; a step with github: 'coming' or 'ready' switches it.
const gh = require(path.join(appDir, 'tests', 'fake-github.cjs')).fakeGithub();
gh.server.on('error', (e) => console.error(`stand-in GitHub: ${e.message}`));
gh.setMode('current');
gh.server.listen(18797, '127.0.0.1');
process.env.BSG_UPDATE_API = 'http://127.0.0.1:18797';
// A printer found again after its address changed is looked for on loopback only.
process.env.BSG_PRINTER_NETWORKS = '127.0.0';
process.env.BSG_BUILD_COMMIT = gh.own.commit;
process.env.BSG_BUILD_RUN = String(gh.own.run);
process.env.BSG_UPDATE_DELAY_MS = '0';
process.env.BSG_UPDATE_CAN_INSTALL = '1';
const fake = require(path.join(appDir, 'tests', 'fake-printer.cjs'));
const broker = fake.fakeBroker();
broker.server.on('error', (e) => console.error(`stand-in printer: ${e.message}`));
broker.server.listen(8883, '127.0.0.1');
// Its file server too, so Send print can finish. Port 990 needs an administrator; without it the send shows its error.
const ftp = fake.fakeFtps(fs.mkdtempSync(path.join(profile, 'printer-sdcard-')));
ftp.server.on('error', (e) => console.error(`stand-in printer files: ${e.message}`));
ftp.data.on('error', () => {});
ftp.server.listen(990, '127.0.0.1');
ftp.data.listen(0, '127.0.0.1');
// And its camera, sending two drawn pictures in turn on the P1 and A1 camera port.
const camPics = ['stand-in-camera-1.jpg', 'stand-in-camera-2.jpg'].map((f) => fs.readFileSync(path.join(appDir, 'tests', 'fixtures', f)));
const camera = fake.fakeCamera(camPics, 700);
camera.server.on('error', (e) => console.error(`stand-in printer camera: ${e.message}`));
camera.server.listen(6000, '127.0.0.1');

// File dialogs cannot be clicked here, so the next one answers with the file a step names.
const files = { model: sampleStl(path.join(profile, 'Twisted vase.stl')) };
// A second, smaller model, put beside the first to show several objects on the plate.
files.model2 = sampleStl(path.join(profile, 'Hex pot.stl'), { sides: 6, rings: 12, height: 40, radius: 24 });
// A file that is not a model, to show what the app says when one cannot be read.
files.broken = path.join(profile, 'Bracket v2.stl');
fs.writeFileSync(files.broken, 'this is not a model\n');
// A project file with plates, a print profile and stored pictures, for the Project screen.
files.project = require(path.join(appDir, 'tests', 'make-3mf.cjs')).makeProject(path.join(profile, 'Hinge bracket set.3mf'));
// A real project of your own instead of the made-up ones: BSG_SHOTS_3MF names a Bambu Studio 3MF.
// The pictures then show its objects on Prepare (the first plate's first object, and the second
// smallest other object beside it later) and the project itself on Project and Send print. The file is copied
// into the throwaway profile and never changed; a step that saves a newer made-up project is
// skipped, so the Versions tab shows only the file's own version.
const realProject = process.env.BSG_SHOTS_3MF && fs.existsSync(process.env.BSG_SHOTS_3MF) ? process.env.BSG_SHOTS_3MF : null;
if (process.env.BSG_SHOTS_3MF && !realProject) console.error(`BSG_SHOTS_3MF: no file at ${process.env.BSG_SHOTS_3MF}, so the made-up models are used`);
if (realProject) {
  files.project = path.join(profile, path.basename(realProject).replace(/[^\w .()-]+/g, '_'));
  fs.copyFileSync(realProject, files.project);
  const plates = require(path.join(appDir, 'project-meshes.cjs')).projectToStl(files.project, path.join(profile, 'project-objects'));
  const objs = plates.flatMap((p) => p.objects);
  if (objs[0]) files.model = objs[0].path;
  // The second model is the smallest other object, so the two fit on one plate.
  // Footprint on the bed (X by Y) of a binary STL, the kind projectToStl writes.
  const footprint = (file) => {
    const b = fs.readFileSync(file);
    const n = b.length >= 84 ? b.readUInt32LE(80) : 0;
    if (!n || b.length < 84 + n * 50) return Infinity;
    let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
    for (let i = 0; i < n; i += 1) {
      for (let v = 0; v < 3; v += 1) {
        const at = 84 + i * 50 + 12 + v * 12;
        const x = b.readFloatLE(at); const y = b.readFloatLE(at + 4);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    return (x1 - x0) * (y1 - y0);
  };
  const others = objs.slice(1).map((o) => ({ ...o, area: footprint(o.path) })).sort((a, b) => a.area - b.area);
  if (others[0]) files.model2 = others[0].path;
}
// A sliced file as Bambu Studio writes one, with line types, two Ink slots, fan and temperature changes.
files.gcode = require(path.join(appDir, 'tests', 'make-gcode.cjs')).writeGcode(path.join(profile, 'Hinge bracket.gcode'), { layers: 60 });
// Sample disks for the Virtual disks page: an empty VHD, a differencing child of it, an attached
// VHDX, an ISO, and a folder of prints for Quick pack. The list is written before the app reads it.
const vdDir = path.join(profile, 'Virtual disks');
fs.mkdirSync(vdDir);
const vdisk = require(path.join(appDir, 'vdisk.cjs'));
const vdBase = path.join(vdDir, 'Windows 11 test base.vhd');
const vdChild = path.join(vdDir, 'Windows 11 test.vhd');
const vdResin = path.join(vdDir, 'Resin library.vhdx');
const vdIso = path.join(vdDir, 'Tools install.iso');
const vdReady = Promise.all([
  vdisk.create({ folder: vdDir, name: 'Windows 11 test base', format: 'vhd', gb: 40 }),
  vdisk.create({ folder: vdDir, name: 'Resin library', format: 'vhdx', gb: 8 }),
]);
{
  // A differencing VHD by hand: a dynamic one with its type set to 4 and the parent's name in its header.
  const made = vdisk.VD.vhd(40 * 1024 * 1024 * 1024);
  const b = Buffer.concat(made.parts.map((x) => Buffer.from(x)));
  const sum = (from, len, at) => { b.writeUInt32BE(0, at); let t = 0; for (let i = from; i < from + len; i++) t += b[i]; b.writeUInt32BE((~t) >>> 0, at); };
  for (const f of [0, b.length - 512]) { b.writeUInt32BE(4, f + 60); sum(f, 512, f + 64); }
  const name = path.basename(vdBase);
  for (let i = 0; i < name.length; i++) b.writeUInt16BE(name.charCodeAt(i), 512 + 64 + i * 2);
  sum(512, 1024, 512 + 36);
  fs.writeFileSync(vdChild, b);
  const iso = Buffer.alloc(40000); iso.write('\x01CD001', 32768, 'latin1'); fs.writeFileSync(vdIso, iso);
}
fs.writeFileSync(path.join(profile, 'vdisks.json'), JSON.stringify({ express: true, disks: [
  { path: vdChild, attached: false, readonly: false, last: null },
  { path: vdBase, attached: false, readonly: false, last: { text: 'Created', at: Date.now() - 26 * 3600e3 } },
  { path: vdResin, attached: true, readonly: false, last: { text: 'Attached', at: Date.now() - 3600e3 } },
  { path: vdIso, attached: false, readonly: false, last: null },
] }));
files.packFolder = path.join(profile, 'Hinge bracket set prints');
fs.mkdirSync(path.join(files.packFolder, 'G-code'), { recursive: true });
for (const f of [files.project, files.model, files.model2]) fs.copyFileSync(f, path.join(files.packFolder, path.basename(f)));
fs.copyFileSync(files.gcode, path.join(files.packFolder, 'G-code', path.basename(files.gcode)));
// Quick pack on a hosted runner talks to a stand-in for the GitHub CLI, which keeps its
// repositories in a folder and runs the Pack workflow's own scripts. Nothing reaches GitHub.
process.env.BSG_RQ_GH = path.join(appDir, 'tests', 'fixtures', 'fake-gh.cjs');
process.env.FAKE_GH_DIR = path.join(profile, 'Stand-in GitHub');
fs.mkdirSync(process.env.FAKE_GH_DIR, { recursive: true });
// The Test machines page talks to a stand-in for VirtualBox's VBoxManage, seeded with sample machines,
// one of them made outside the app. An install "finishes" after a few looks; nothing is started.
process.env.BSG_VBOX = path.join(appDir, 'tests', 'fixtures', 'fake-vbox.cjs');
process.env.FAKE_VBOX_DIR = path.join(profile, 'Stand-in VirtualBox');
process.env.FAKE_VBOX_SEED = '1';
process.env.BSG_TVM_HOME = profile;
process.env.BSG_TVM_POLL_MS = '700';
// VMware Workstation's vmrun and vmware-vdiskmanager are stand-ins too.
process.env.BSG_VMRUN = path.join(appDir, 'tests', 'fixtures', 'fake-vmware.cjs');
process.env.BSG_VMDISK = process.env.BSG_VMRUN;
process.env.FAKE_VMWARE_DIR = path.join(profile, 'Stand-in VMware');
fs.mkdirSync(process.env.FAKE_VMWARE_DIR, { recursive: true });
// Windows ISOs wait in a Downloads folder; the publishers' download sites are a local folder laid out
// by host, with a small Ubuntu image and its SHA256SUMS, so nothing is fetched from the internet.
process.env.BSG_TVM_DOWNLOADS = path.join(profile, 'Downloads');
process.env.BSG_TVM_MEDIA_BASE = path.join(profile, 'Publishers');
{
  const disc = (n) => { const b = Buffer.alloc(40000 + n); b.write('\x01CD001', 32768, 'latin1'); return b; };
  fs.mkdirSync(process.env.BSG_TVM_DOWNLOADS, { recursive: true });
  files.iso = path.join(process.env.BSG_TVM_DOWNLOADS, 'Win11_24H2_English_x64.iso');
  fs.writeFileSync(files.iso, disc(0));
  fs.writeFileSync(path.join(process.env.BSG_TVM_DOWNLOADS, '26100.1742.240906-0331.ge_release_svc_refresh_SERVER_EVAL_x64FRE_en-us.iso'), disc(1));
  const ub = path.join(process.env.BSG_TVM_MEDIA_BASE, 'releases.ubuntu.com', '24.04');
  fs.mkdirSync(ub, { recursive: true });
  const img = disc(2);
  fs.writeFileSync(path.join(ub, 'ubuntu-24.04.1-desktop-amd64.iso'), img);
  fs.writeFileSync(path.join(ub, 'SHA256SUMS'), `${require('node:crypto').createHash('sha256').update(img).digest('hex')} *ubuntu-24.04.1-desktop-amd64.iso\n`);
}
// The Installer studio reads a sample build folder made here (sparse files of plausible sizes, no
// real program) and stand-in toolchains that write small placeholder installers.
process.env.FAKE_TOOL_DELAY = '1200';
process.env.BSG_INST_TOOLS = require(path.join(appDir, 'tests', 'fixtures', 'fake-toolchain.cjs')).makeTools(path.join(profile, 'Stand-in toolchains'));
process.env.BSG_INST_APP = path.join(profile, 'Sample build', 'Bambu Studio Glass');
process.noAsar = true; // the sample app.asar is a plain file here
for (const [rel, mb] of [['BambuStudioGlass.exe', 14.2], ['resources/app.asar', 9.1], ['resources/app/package.json', 0.002], ['resources/profiles/BBL.json', 4.1], ['resources/shaders/mesh.glsl', 0.3],
  ['locales/en-US.pak', 0.4], ['locales/zh-HK.pak', 0.5], ['LICENSE.txt', 0.034], ['Third-party notices.txt', 0.21], ['ffmpeg.dll', 2.7], ['libGLESv2.dll', 7.4]]) {
  const f = path.join(process.env.BSG_INST_APP, ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (rel === 'LICENSE.txt') fs.writeFileSync(f, 'GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007\n\nThis sample build is for screenshots only.\n');
  else { fs.writeFileSync(f, ''); fs.truncateSync(f, Math.round(mb * 1024 * 1024)); }
}
process.noAsar = false;
// The Local models page talks to a stand-in Ollama (two small models already pulled, slow pulls so a
// screenshot catches one half done) and a stand-in nvidia-smi; memory and disk are sample numbers.
{
  const ol = require(path.join(appDir, 'tests', 'fixtures', 'fake-ollama.cjs'));
  const port = 40000 + (process.pid % 20000);
  ol.start({ port, stepMs: 450, steps: 14, sizes: { 'llava:7b': 4.7e9, 'qwen2.5:7b': 4.68e9 }, models: [{ name: 'llama3.2:1b', size: 1.3e9 }, { name: 'gemma2:2b', size: 1.6e9 }] });
  process.env.BSG_OLLAMA_HOST = `127.0.0.1:${port}`;
  process.env.BSG_NVSMI = ol.writeSmi(path.join(profile, 'Stand-in nvidia-smi'));
  process.env.FAKE_SMI = 'NVIDIA GeForce RTX 4060,8188,7600';
  process.env.BSG_LLM_SAMPLE = JSON.stringify({ ram: { total: 34359738368, free: 21474836480 }, disk: { free: 412e9, total: 1000e9 } });
}
// The Web app builder talks to a stand-in docker command that starts nothing; a small local server
// answers the site's health check. Two versions of the sample page are deployed before its screenshots.
{
  const http = require('node:http');
  const wport = 40000 + ((process.pid + 7) % 20000);
  http.createServer((req, res) => { res.statusCode = req.url === '/healthz' ? 200 : 404; res.end('ok\n'); }).listen(wport, '127.0.0.1');
  process.env.BSG_DOCKER = path.join(appDir, 'tests', 'fixtures', 'fake-docker.cjs');
  process.env.BSG_WEBAPP_DIR = path.join(profile, 'Web apps');
  process.env.BSG_WEBAPP_PORT = String(wport);
  const { makeWebApps } = require(path.join(appDir, 'webapp.cjs'));
  const Wc = require(path.join(appDir, 'ui', 'lib', 'webapp-core.js'));
  const seed = makeWebApps({ dir: process.env.BSG_WEBAPP_DIR, env: { ...process.env, BSG_WEBAPP_HEALTH_TRIES: '1' } });
  const first = Wc.update(Wc.sample(), 'e1', { text: 'Printers this minute' });
  seed.deploy(first, { target: 'local' }).then(() => seed.deploy(Wc.sample(), { target: 'local' })).catch((e) => console.error('web app seed:', e.message));
}
// Game servers: four sample servers in the profile, run by a stand-in java and the stand-in docker.
// Their EULA files say accepted only because they are made-up test servers; no real server runs.
{
  process.env.BSG_JAVA = path.join(appDir, 'tests', 'fixtures', 'fake-java.cjs');
  process.env.BSG_MC_DIR = path.join(profile, 'Game servers');
  process.env.BSG_MC_VISITOR_PORT = String(40000 + ((process.pid + 11) % 20000));
  process.env.FAKE_MC_JOINS = 'maker_ana,bench_kai,lab_ivy';
  process.env.FAKE_MC_TURNED = 'visitor_lu';
  const { makeServers } = require(path.join(appDir, 'minecraft.cjs'));
  const seed = makeServers({ dir: process.env.BSG_MC_DIR, env: process.env });
  if (!seed.list().length) {
    const base = { edition: 'java', channel: 'Release', difficulty: 'normal' };
    const a = seed.create({ ...base, name: 'Workshop survival', version: '1.21.4', flavour: 'Paper', place: 'Docker', whitelist: true });
    seed.create({ ...base, name: 'Bench creative', edition: 'bedrock', version: '1.21.50', flavour: 'Vanilla Bedrock server', place: 'SSH', host: 'pi@bench.local' });
    const k = seed.create({ ...base, name: 'Kids world', version: '1.20.6', flavour: 'Fabric', place: 'This PC' });
    seed.create({ ...base, name: 'Old modpack', channel: 'Older', version: '1.12.2', flavour: 'Forge', place: 'SSH Docker', host: 'studio' });
    seed.eula(a.id, true);
    seed.eula(k.id, true);
    const jar = path.join(profile, 'fabric-server.jar');
    fs.writeFileSync(jar, Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(64)]));
    seed.setJar(k.id, jar);
    seed.update(a.id, { visitor: true, codeLife: 5, bans: ['griefer_x'] });
  }
}
// API runner: a "Workshop" collection that talks to a small local stand-in printer server, an
// environment "Workshop LAN" pointed at it and one global value. The secret token is a made-up sample.
// SSH sending uses the stand-in curl fixture; nothing reaches a real machine.
{
  const http = require('node:http');
  const aport = 40000 + ((process.pid + 13) % 20000);
  const printer = { id: 'x1c-workshop', name: 'X1C workshop', state: 'printing', nozzle: { now: 219.6, target: 220 }, bed: { now: 54.8, target: 55 }, progress: 0.42, layer: { now: 118, of: 281 }, ink: 'PETG Sky blue', ink_dispenser: { slot: 2 } };
  http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'x-printer': 'stand-in' }); res.end(JSON.stringify(body)); };
    if (!/^Bearer \S+/.test(req.headers.authorization || '')) return send(401, { error: 'sign-in needed' });
    if (u.pathname === '/printers') return send(200, { printers: [{ id: printer.id, name: printer.name, state: printer.state }, { id: 'p1s-bench', name: 'P1S bench', state: 'idle' }] });
    if (u.pathname === '/printers/x1c-workshop' && req.method === 'GET') { const f = (u.searchParams.get('fields') || '').split(',').filter(Boolean); return send(200, f.length ? Object.fromEntries([['id', printer.id], ...f.filter((k) => k in printer).map((k) => [k, printer[k]])]) : printer); }
    if (u.pathname === '/printers/x1c-workshop/pause' && req.method === 'POST') return send(200, { id: printer.id, state: 'paused', job_id: 'job-2291' });
    if (u.pathname.startsWith('/slicing/jobs/')) return send(200, { id: u.pathname.split('/').pop(), state: 'done', plates: 2, minutes: 96 });
    send(404, { error: 'not found' });
  }).listen(aport, '127.0.0.1');
  process.env.BSG_API_DIR = path.join(profile, 'API runner');
  process.env.BSG_SSH = path.join(appDir, 'tests', 'fixtures', 'fake-curl.cjs');
  const { makeApiRunner } = require(path.join(appDir, 'apirunner.cjs'));
  const seed = makeApiRunner({ dir: process.env.BSG_API_DIR, env: process.env });
  if (!seed.list().collections.some((c) => c.name === 'Workshop')) {
    const rq = (id, name, method, url, extra = {}) => ({ id, name, method, url, headers: [], body: { mode: 'none', raw: '' }, auth: null, doc: '', ...extra });
    const model = { name: 'Workshop', variables: [{ key: 'job_id', value: 'job-2291' }], auth: { type: 'bearer', token: '{{printer_token}}' }, notes: [], folders: [
      { name: 'Printers', requests: [
        rq('r-list', 'List printers', 'GET', '{{base_url}}/printers'),
        rq('r-status', 'Printer status', 'GET', '{{base_url}}/printers/{{printer_id}}?fields=state,nozzle,bed,progress'),
        rq('r-pause', 'Pause print', 'POST', '{{base_url}}/printers/{{printer_id}}/pause', { headers: [{ key: 'Content-Type', value: 'application/json' }], body: { mode: 'raw', raw: '{ "reason": "Ink change" }' } }),
      ] },
      { name: 'Slicing', requests: [rq('r-job', 'Slicing job', 'GET', '{{base_url}}/slicing/jobs/{{job_id}}')] },
    ] };
    const scripts = {
      'r-status': { pre: '', test: "pm.test('status is 200', () => pm.response.to.have.status(200));\npm.test('nozzle near target', () => { const n = pm.response.json().nozzle; pm.expect(Math.abs(n.now - n.target)).to.be.below(2); });\npm.collectionVariables.set('last_state', pm.response.json().state);" },
      'r-list': { pre: '', test: "pm.test('two printers', () => pm.expect(pm.response.json().printers.length).to.equal(2));" },
    };
    const id = seed.save('workshop', { model, scripts }).id;
    void id;
    fs.mkdirSync(process.env.BSG_API_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.BSG_API_DIR, 'environments.json'), JSON.stringify({ envs: [
      { id: 'workshop-lan', name: 'Workshop LAN', values: [{ key: 'base_url', value: `http://127.0.0.1:${aport}` }, { key: 'printer_id', value: 'x1c-workshop' }, { key: 'printer_token', value: 'sample-token-9f3a2c' }] },
      { id: 'bench', name: 'Bench Pi over SSH', values: [{ key: 'base_url', value: 'http://192.168.1.60:8080' }, { key: 'printer_id', value: 'p1s-bench' }] },
    ], current: 'workshop-lan', globals: [{ key: 'serial', value: '01S00C-SAMPLE' }] }, null, 2));
  }
}
// Publish to a forge: every forge goes to a stand-in on this machine, and the plan signs in to it.
{
  const { standIn } = require(path.join(appDir, 'tests', 'fixtures', 'forge-stand-in.cjs'));
  const f = standIn();
  f.make('github', 'print-commons', 'glass-profiles', { priv: false, files: { 'README.md': '# Glass profiles\n' } });
  f.make('github', 'maker-one', 'hinge-profiles', { priv: true });
  const fport = 40000 + ((process.pid + 29) % 20000);
  f.server.listen(fport, '127.0.0.1');
  process.env.BSG_FORGE_API = `http://127.0.0.1:${fport}`;
  process.env.BSG_FORGE_DIR = path.join(profile, 'Forge');
}
// Status in Discord: a Status Hub folder on this machine, with a presence file written the way a
// Hub would, so the credentials card has something to read. No Hub or Discord is reached.
{
  const hubDir = path.join(profile, 'Status Hub');
  fs.mkdirSync(path.join(hubDir, 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(hubDir, 'hub.json'), JSON.stringify({ bridge: { present: true, permissions: 'read-reply', separate: true, setAt: '2 Dec 2026 by the owner' } }));
  // The Hub's alarm file: its destinations, with only whether a secret is set, and its last dispatch.
  fs.writeFileSync(path.join(hubDir, 'alarms.json'), JSON.stringify({ setAt: '3 Dec 2026 by the owner', destinations: [
    { name: 'Workshop pager', kind: 'webhook', address: 'https://pager.example.invalid/hooks/sample', secret: true },
    { name: 'Discord bridge', kind: 'discord', address: 'hub-bridge' },
    { name: 'Home Assistant', kind: 'ha', address: 'https://ha.example.invalid/api/webhook/sample-panic', secret: true },
    { name: 'Shed relay', kind: 'webhook', address: 'http://192.168.1.20/in/sample', secret: false },
  ], last: { condition: 'unavailable', verified: true, at: '2026-12-14T19:40:00Z', results: [
    { name: 'Home Assistant', result: 'delivered', attempts: 1, note: 'HTTP 200' },
    { name: 'Discord bridge', result: 'delivered', attempts: 1, note: 'Posted to #print-status' },
    { name: 'Workshop pager', result: 'failed', attempts: 3, note: 'Timed out, the same key on each try' },
    { name: 'Shed relay', result: 'refused', attempts: 0, note: 'Private address, failed closed' },
  ] } }));
  // The Hub's registered displays, each with its installation ID. Frames stay suspended.
  fs.writeFileSync(path.join(hubDir, 'displays.json'), JSON.stringify({ displays: [
    { name: 'Workshop wall', installation: 'sample-ws-01' }, { name: 'Office desk', installation: 'sample-of-02' }, { name: 'Garage shelf', installation: 'sample-gr-03' },
  ] }));
  process.env.BSG_HUB_DIR = hubDir;
  // A stand-in project folder for the key material scan, built from the website's sample tree.
  const signDir = path.join(hubDir, '..', 'sign-sample');
  for (const f of require('../../app/ui/lib/selfsign-core.js').SAMPLE_FILES) {
    fs.mkdirSync(path.dirname(path.join(signDir, f.name)), { recursive: true });
    fs.writeFileSync(path.join(signDir, f.name), f.text);
  }
  process.env.BSG_SIGN_DIR = signDir;
  // A stand-in repository for the instruction mirror's leak scan: a public README and AGENTS.md with
  // a locked wording rules section, and one note that still names an invented printer host.
  const mirDir = path.join(hubDir, '..', 'mirror-sample');
  const agents = '# Agent rules\n\nThe canonical rules are kept privately and are deliberately not restated here.\n\n## Agent conversation vocabulary\nPlain English in every public file.\n\n## Builds\nTokens live in the secret store.\n';
  fs.mkdirSync(path.join(mirDir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(mirDir, 'AGENTS.md'), agents);
  fs.writeFileSync(path.join(mirDir, 'README.md'), '# Sample project\n\nBuild machine: <build machine>\n');
  fs.writeFileSync(path.join(mirDir, 'docs', 'printer-notes.md'), '# Printer notes\n\nThe test print goes to x1c-workshop.local over the LAN.\n');
  const sec = require('../../app/mirror.cjs') && globalThis.BSG_MIRROR.ruleSection(agents, 'Agent conversation vocabulary');
  const sha = require('crypto').createHash('sha256').update(sec, 'utf8').digest('hex');
  fs.writeFileSync(path.join(mirDir, 'wording-rules.lock.json'), JSON.stringify({ file: 'AGENTS.md', section: 'Agent conversation vocabulary', sha256: sha, changes: [{ date: '2026-12-12', sha256: sha, reason: 'First lock' }] }, null, 2));
  process.env.BSG_MIRROR_REPO = mirDir;
  // The discussion records are read from this repository's own history with git, on this computer.
  process.env.BSG_RECORDS_REPO = path.resolve(__dirname, '..', '..');
}
// Sample extension packages for the Extensions page: Spool inventory sync installed and allowed, its
// update that asks for one more permission waiting for review, a timelapse renamer installed but not
// yet allowed, and a package that breaks the rules for the Install refused dialog.
const extApi = require(path.join(appDir, 'extensions.cjs'));
const extDir = path.join(profile, 'Extension packages');
fs.mkdirSync(extDir, { recursive: true });
const spoolProgram = `// Spool inventory sync: subtracts the grams each Ink slot used from a 1000 g spool.
let b = '';
process.stdin.on('data', (d) => {
  b += d;
  const i = b.indexOf('\\n');
  if (i < 0) return;
  const call = JSON.parse(b.slice(0, i));
  const p = call.params || {};
  const use = (p.usage && p.usage.slots) || [];
  const loaded = (p.printer && p.printer.loaded) || {};
  const left = use.map((s) => (loaded[s.slot] || 'Ink ' + s.slot) + ': ' + Math.max(0, 1000 - s.grams) + ' g left');
  const result = use.length ? { message: 'Subtracted ' + use.reduce((n, s) => n + s.grams, 0) + ' g from ' + use.length + ' spools.', changes: { notes: left.join('\\n') }, wantsNetwork: 'spool.local:7912' }
    : { message: 'Ink usage was not sent, so nothing was subtracted.' };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: call.id, result }) + '\\n');
});
`;
const spoolMan = { manifest: 2, id: 'spool-sync', name: 'Spool inventory sync', version: '0.9.2', protocol: 'jsonrpc-stdio/1', run: 'run.js', limits: { callSeconds: 5, answerKB: 256 }, permissions: ['read-ink-usage', 'read-printer-status', 'write-project-notes'] };
const extPack = (name, man, extra) => {
  const file = path.join(extDir, name);
  fs.writeFileSync(file, extApi.zipStore([{ name: 'manifest.json', data: JSON.stringify(man, null, 2) }, ...extra]));
  return file;
};
const spoolOld = extPack('spool-sync-0.9.2.bsgx', spoolMan, [{ name: 'run.js', data: spoolProgram }]);
const spoolNew = extPack('spool-sync-1.0.0.bsgx', { ...spoolMan, version: '1.0.0', permissions: [...spoolMan.permissions, 'net:spool.local:7912'] }, [{ name: 'run.js', data: spoolProgram }]);
const tlPack = extPack('timelapse-renamer-0.3.0.bsgx', { manifest: 2, id: 'tl-rename', name: 'Timelapse file renamer', version: '0.3.0', protocol: 'jsonrpc-stdio/1', run: 'rename.py', permissions: ['read-printer-status', 'rename-timelapse'] },
  [{ name: 'rename.py', data: 'import json, sys\nfor line in sys.stdin:\n    call = json.loads(line)\n    job = call.get("params", {}).get("printer", {}).get("job", "print")\n    print(json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": {"message": f"Named the timelapse after {job}."}}), flush=True)\n' }]);
files.extBad = extPack('colour-swap-helper.bsgx', { manifest: 3, id: 'colour-swap-helper', name: 'Colour swap helper', version: '0.1.0', protocol: 'jsonrpc-stdio/1', permissions: ['read-printer-status', 'printer-access-code'] }, []);
const extReady = (async () => {
  const ex = extApi.makeExtensions({ root: profile });
  await ex.install(spoolOld);
  for (const p of spoolMan.permissions) ex.setPerm('spool-sync', p, true);
  ex.setOn('spool-sync', true);
  await ex.install(tlPack);
  await ex.install(spoolNew);
})();
// A real door monitor from door-monitor/ on this machine, when a plan asks for one and its packages
// are installed, so the Door monitor card has something to connect to.
const monitorDir = path.resolve(__dirname, '..', '..', 'door-monitor', 'server');
const MONITOR = { url: 'http://127.0.0.1:18790/', password: 'shots-page-pass' };
let monitorChild = null;
async function startMonitor() {
  if (!plan.doorMonitor || !fs.existsSync(path.join(monitorDir, 'node_modules', 'mqtt'))) return;
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'bsg-shots-door-'));
  monitorChild = require('node:child_process').spawn(process.execPath, ['src/server.mjs'], {
    cwd: monitorDir, stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: '18790', DATA_DIR: data },
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(MONITOR.url + 'healthz')).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  // First run: the first visitor sets the page password. Then one job waits in the queue.
  await fetch(MONITOR.url + 'api/password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: MONITOR.password }) });
  const { gcodeTo3mf } = require(path.join(appDir, 'door-monitor.cjs'));
  await fetch(MONITOR.url + 'api/queue?name=' + encodeURIComponent('Cable clips.3mf') + '&plate=1', { method: 'POST', headers: { 'x-monitor-password': MONITOR.password }, body: gcodeTo3mf('; cable clips\nG28\n') });
}
const monitorReady = startMonitor().catch((e) => console.error(`door monitor: ${e.message}`));
process.on('exit', () => { if (monitorChild) monitorChild.kill(); });
let nextPick = null;
let failedAt = '';
// A Linux machine with no key store gives Electron only its plain text fallback, which the app
// rightly refuses for access codes. The pictures only save the stand-in printer's made-up code,
// so here alone the fallback is reported as a key store.
if (process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
  const backend = safeStorage.getSelectedStorageBackend.bind(safeStorage);
  safeStorage.getSelectedStorageBackend = () => (backend() === 'basic_text' ? 'screenshots_stand_in' : backend());
  // The same for the pages that only ask whether a key store is there, such as Publish to a forge,
  // whose tokens here are made up for the stand-in forges.
  // Electron's plain fallback seals nothing, so a stand-in seal takes its place here alone.
  const available = safeStorage.isEncryptionAvailable.bind(safeStorage);
  const enc = safeStorage.encryptString.bind(safeStorage);
  const dec = safeStorage.decryptString.bind(safeStorage);
  const standIn = () => !available() && app.isReady() && backend() === 'basic_text';
  safeStorage.isEncryptionAvailable = () => available() || standIn();
  safeStorage.encryptString = (t) => (standIn() ? Buffer.from('shots:' + Buffer.from(String(t)).toString('base64')) : enc(t));
  safeStorage.decryptString = (b) => (standIn() && b.toString().startsWith('shots:') ? Buffer.from(b.toString().slice(6), 'base64').toString() : dec(b));
}
dialog.showOpenDialog = async () => (nextPick ? { canceled: false, filePaths: [nextPick] } : { canceled: true, filePaths: [] });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = (process.env.BSG_SHOTS_ONLY || '').split(',').filter(Boolean);

app.on('browser-window-created', (_e, win) => {
  if (win.getParentWindow()) return;
  win.webContents.once('did-finish-load', async () => {
    try {
      fs.mkdirSync(outDir, { recursive: true });
      await monitorReady;
      await vdReady;
      await extReady;
      const vars = `const PRINTER = ${JSON.stringify({ name: 'Workshop X1C', host: '127.0.0.1', serial: fake.SERIAL, accessCode: fake.CODE })}; const MONITOR = ${JSON.stringify(MONITOR)};`;
      const run = (code) => win.webContents.executeJavaScript(`(async () => { ${vars} ${code} })()`, true);
      win.setContentSize(plan.size.width, plan.size.height);
      await sleep(1200);
      for (const [at, step] of plan.steps.entries()) {
        // A failing step names itself, so a broken run says where it stopped.
        failedAt = step.name || `the unnamed step after ${plan.steps.slice(0, at).reverse().find((x) => x.name)?.name || 'the start'}`;
        nextPick = step.pick ? files[step.pick] : null;
        // A step can change what the stand-in printer reports from then on, such as a print that fails.
        if (step.printer) process.env.FAKE_PRINTER_REPORT = JSON.stringify({ print: { ...printerReport, ...step.printer } });
        // A step can change the window size, to show how a screen copes with a small window.
        if (step.github) gh.setMode(step.github);
        // A step can make the stand-in slicer report what a real slice found, until a step sets it to null.
        if ('standIn' in step) { if (step.standIn) process.env.BSG_STAND_IN_EXTRA = JSON.stringify(step.standIn); else delete process.env.BSG_STAND_IN_EXTRA; }
        // A later save of the project file, so the Versions tab has something new to keep.
        if (step.project && !realProject) { const m = require(path.join(appDir, 'tests', 'make-3mf.cjs')); m.makeProject(files.project, { ...m.SAMPLE, ...step.project(m.SAMPLE) }); }
        if (step.size) { win.setContentSize(step.size.width, step.size.height); await sleep(500); }
        if (step.run) await run(step.run);
        await sleep(step.wait ?? 1100);
        if (step.name && (!only.length || only.includes(step.name))) {
          // Entrance animations are jumped to their last frame, so a picture never shows one half way.
          await run(`for (const a of document.getAnimations()) { try { a.finish(); } catch { /* endless ones keep running */ } }`);
          await sleep(250);
          const image = await win.webContents.capturePage();
          fs.writeFileSync(path.join(outDir, `${step.name}.png`), image.toPNG());
          console.log(`saved ${step.name}.png`);
        }
        if (step.after) { await run(step.after); await sleep(300); }
      }
      broker.server.close();
      gh.server.close();
      // Every picture is on disk at this point. Under software drawing on Linux the shutdown of the
      // 3D drawing can trap after this line, so the line below is the sign that the run worked.
      console.log(`pictures done: ${plan.steps.filter((x) => x.name && (!only.length || only.includes(x.name))).length}`);
      win.destroy();
      await sleep(300);
      process.exit(0);
    } catch (e) {
      console.error(`stopped at ${failedAt}`);
      console.error(e);
      app.exit(1);
    }
  });
});

require(path.join(appDir, 'main.cjs'));

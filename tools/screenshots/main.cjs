// Starts the real app with a throwaway profile and saves a picture of each screen.
// Usage: npm run shots  (from app/), or: electron ../tools/screenshots/main.cjs [out-dir]
// On Linux without a display: xvfb-run -a electron --no-sandbox ../tools/screenshots/main.cjs
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { app, dialog } = require('electron');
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
app.setPath('userData', profile);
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
process.env.FAKE_PRINTER_REPORT = JSON.stringify({ print: {
  gcode_state: 'RUNNING', mc_percent: 42, mc_remaining_time: 73, layer_num: 189, total_layer_num: 450,
  nozzle_temper: 219.6, nozzle_target_temper: 220, bed_temper: 54.8, bed_target_temper: 55, chamber_temper: 31,
  subtask_name: 'Twisted vase', wifi_signal: '-48dBm', spd_lvl: 2, lights_report: [{ node: 'chamber_light', mode: 'on' }],
} });
const fake = require(path.join(appDir, 'tests', 'fake-printer.cjs'));
const broker = fake.fakeBroker();
broker.server.on('error', (e) => console.error(`stand-in printer: ${e.message}`));
broker.server.listen(8883, '127.0.0.1');

// File dialogs cannot be clicked here, so the next one answers with the file a step names.
const files = { model: sampleStl(path.join(profile, 'Twisted vase.stl')) };
let nextPick = null;
dialog.showOpenDialog = async () => (nextPick ? { canceled: false, filePaths: [nextPick] } : { canceled: true, filePaths: [] });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = (process.env.BSG_SHOTS_ONLY || '').split(',').filter(Boolean);

app.on('browser-window-created', (_e, win) => {
  if (win.getParentWindow()) return;
  win.webContents.once('did-finish-load', async () => {
    try {
      fs.mkdirSync(outDir, { recursive: true });
      const vars = `const PRINTER = ${JSON.stringify({ name: 'Workshop X1C', host: '127.0.0.1', serial: fake.SERIAL, accessCode: fake.CODE })};`;
      const run = (code) => win.webContents.executeJavaScript(`(async () => { ${vars} ${code} })()`, true);
      win.setContentSize(plan.size.width, plan.size.height);
      await sleep(1200);
      for (const step of plan.steps) {
        nextPick = step.pick ? files[step.pick] : null;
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
      win.destroy();
      await sleep(300);
      // A plain exit: the pictures are saved, and a full shutdown of the software 3D drawing can trap.
      process.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  });
});

require(path.join(appDir, 'main.cjs'));

// Films the app walking through its screens and saves the film with the commit it was made at.
// Linux only: starts its own virtual display (Xvfb), runs the app through
// tools/screenshots/main.cjs with plan-recording.cjs, and records the display with ffmpeg.
// Usage (from the repository root): node tools/recording/record.mjs [out-dir]
// Needs: Xvfb, ffmpeg, CMake and a C++ compiler (for the small engine), and the app's packages
// installed (npm ci in app/).
// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = resolve(process.argv[2] || join(root, 'docs', 'recording'));
const { width, height } = { width: 1280, height: 800 };
const display = ':' + (process.env.BSG_REC_DISPLAY || '97');
const electron = join(root, 'app', 'node_modules', 'electron', 'dist', 'electron');
if (!existsSync(electron)) throw new Error('Install the app first: npm ci in app/');
const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();
const commit = git('rev-parse', 'HEAD');
const dirty = git('status', '--porcelain', '--', 'app', 'tools/screenshots') !== '';
mkdirSync(out, { recursive: true });
const film = join(out, 'app-tour.webm');
const poster = join(out, 'app-tour.png');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (child) => new Promise((r) => child.once('exit', (code) => r(code)));

// The small engine opens the models, so it is built first, in a folder of its own.
let engine = process.env.BSG_ENGINE;
if (!engine) {
  const b = mkdtempSync(join(tmpdir(), 'bsg-rec-engine-'));
  execFileSync('cmake', ['-S', join(root, 'engine'), '-B', b, '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_TESTING=OFF'], { stdio: 'ignore' });
  execFileSync('cmake', ['--build', b, '--target', 'bsg-engine', '-j', '4'], { stdio: 'ignore' });
  engine = join(b, 'bsg-engine');
}
const xvfb = spawn('Xvfb', [display, '-screen', '0', `${width}x${height}x24`, '-nolisten', 'tcp'], { stdio: 'ignore' });
await sleep(800);
const env = { ...process.env, DISPLAY: display, BSG_SHOTS_PLAN: 'plan-recording.cjs', BSG_SHOTS_OUT: join(out, '.shots'), BSG_ENGINE: engine };
const started = Date.now();
const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'x11grab', '-video_size', `${width}x${height}`, '-framerate', '15', '-i', display,
  '-vf', 'scale=960:-2', '-c:v', 'libvpx-vp9', '-crf', '42', '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-pix_fmt', 'yuv420p', '-an', film], { stdio: ['pipe', 'inherit', 'inherit'] });
const app = spawn(electron, ['--no-sandbox', join(root, 'tools', 'screenshots', 'main.cjs')], { cwd: join(root, 'app'), env, stdio: ['ignore', 'pipe', 'ignore'], detached: true });
let ok = false;
app.stdout.on('data', (d) => { if (/pictures done/.test(String(d))) ok = true; });
const code = await Promise.race([done(app), sleep(10 * 60 * 1000).then(() => 'timeout')]);
// The app's helper processes go with it, so nothing is left holding the display.
try { process.kill(-app.pid, 'SIGKILL'); } catch { /* already gone */ }
ffmpeg.stdin.end('q');
await done(ffmpeg);
xvfb.kill();
rmSync(join(out, '.shots'), { recursive: true, force: true });
const seconds = Math.round((Date.now() - started) / 1000);
if (!ok) throw new Error(`The walk-through did not finish (exit ${code}); the film was not kept as a record.`);
// The poster is a frame from the middle of the film.
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(Math.round(seconds / 2)), '-i', film, '-frames:v', '1', poster]);
const info = { file: 'app-tour.webm', poster: 'app-tour.png', commit, appChangedSinceCommit: dirty, recordedAt: new Date().toISOString(), seconds, width: 960, height: Math.round((960 * height) / width / 2) * 2, bytes: statSync(film).size, plan: 'tools/screenshots/plan-recording.cjs' };
writeFileSync(join(out, 'recording.json'), JSON.stringify(info, null, 2) + '\n');
process.exitCode = 0;
console.log(`film saved: ${info.seconds} s, ${Math.round(info.bytes / 1024)} KB, commit ${commit.slice(0, 7)}${dirty ? ' (with changes not yet committed)' : ''}`);
process.exit(0);

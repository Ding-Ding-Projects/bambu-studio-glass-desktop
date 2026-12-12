// The build assistant's window. Every button runs one of the repository's own scripts; this file only
// shows what they print.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const $ = (id) => document.getElementById(id);
const { el, icon } = window.Kit;
const MAX_CHARS = 400000;
const state = { folder: null, running: false, output: null, info: null, log: '', shown: 0, startedAt: 0, clock: null };
const titles = { build: 'Build', run: 'Build and run', installer: 'Build installer' };
const phases = window.BaPhases.createPhases();

for (const n of document.querySelectorAll('[data-icon]')) n.append(icon(n.dataset.icon, Number(n.dataset.size) || 20));

// ---------- Theme: same as the system, dark or light. Remembered on this computer. ----------
const THEMES = ['system', 'dark', 'light'];
const THEME_LABEL = { system: 'Theme: same as the system', dark: 'Theme: dark', light: 'Theme: light' };
const THEME_ICON = { system: 'auto', dark: 'moon', light: 'sun' };
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let theme = 'system';
try { const saved = localStorage.getItem('ba-theme'); if (THEMES.includes(saved)) theme = saved; } catch { /* storage is off */ }
function applyTheme() {
  const dark = theme === 'system' ? systemDark.matches : theme === 'dark';
  document.body.dataset.theme = dark ? 'dark' : 'light';
  document.body.classList.toggle('bsg-anim', !lessMotion.matches);
  const b = $('theme');
  b.replaceChildren(icon(THEME_ICON[theme]));
  b.title = THEME_LABEL[theme]; b.setAttribute('aria-label', THEME_LABEL[theme]);
}
systemDark.addEventListener('change', applyTheme);
lessMotion.addEventListener('change', applyTheme);
$('theme').addEventListener('click', () => {
  theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  try { localStorage.setItem('ba-theme', theme); } catch { /* storage is off */ }
  applyTheme();
  window.Kit.toast(THEME_LABEL[theme], { ms: 2200 });
});
applyTheme();

const toast = (text, opts) => window.Kit.toast(text, { ms: 3200, ...opts });

// ---------- Status, steps and the log ----------
function setStatus(text, kind) {
  $('status').textContent = text;
  $('status-chip').className = `g-chip ba-status ${kind === 'ok' ? 'is-ok' : kind === 'bad' ? 'is-danger' : kind === 'run' ? 'is-run' : ''}`;
  $('status-dot').className = `g-dot ${kind === 'run' || kind === 'ok' ? 'is-on' : kind === 'bad' ? 'is-danger' : ''}`;
  $('bar').className = `g-progress ba-bar ${kind === 'run' ? 'is-busy' : kind === 'ok' ? 'is-ok' : kind === 'bad' ? 'is-bad' : ''}`;
}

function drawPhases() {
  const list = phases.list();
  const box = $('phases');
  box.hidden = list.length === 0;
  box.replaceChildren(...list.map((p) => el('li', { class: `ba-phase is-${p.state}` },
    p.state === 'now' ? el('i', { class: 'g-dot is-on' }) : icon(p.state === 'failed' ? 'warn' : 'check', 14),
    el('span', { text: p.name }),
    p.took ? el('em', { text: p.took }) : null)));
  box.scrollLeft = box.scrollWidth;
}

function showLog(on) { $('log').hidden = !on; $('empty').hidden = on; }

function addLines(lines) {
  if (!lines.length) return;
  const pre = $('log');
  const atEnd = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 8;
  for (const l of lines) {
    pre.append(el('span', { class: `ba-line is-${l.kind}`, text: `${l.text}\n` }));
    state.shown += l.text.length + 1;
  }
  // The oldest lines leave the window once the log is very long; Copy log keeps the same limit.
  while (state.shown > MAX_CHARS && pre.firstChild) { state.shown -= pre.firstChild.textContent.length; pre.firstChild.remove(); }
  if (atEnd) pre.scrollTop = pre.scrollHeight;
  if (lines.some((l) => l.kind !== 'plain')) drawPhases();
}

function append(text) {
  state.log += text;
  if (state.log.length > MAX_CHARS) state.log = state.log.slice(-MAX_CHARS);
  showLog(true);
  addLines(phases.feed(text));
}

function tick() { $('elapsed').textContent = window.BaPhases.elapsed(Date.now() - state.startedAt); }

function syncButtons() {
  const ready = Boolean(state.folder) && state.info?.platform === 'win32';
  document.querySelectorAll('[data-job]').forEach((b) => { b.disabled = state.running || !ready; });
  $('stop').disabled = !state.running;
  $('stop').classList.toggle('is-filled', state.running);
  $('stop').classList.toggle('is-tonal', !state.running);
  $('browse').disabled = state.running; $('use-bundle').disabled = state.running; $('folder').disabled = state.running;
}

// ---------- Tools ----------
let toolsTurn = 0;
async function renderTools() {
  const turn = ++toolsTurn;
  const tools = await window.ba.tools(state.folder);
  if (turn !== toolsTurn) return; // a newer call is drawing
  $('tools').replaceChildren(...tools.map((t) => el('li', { class: t.ok ? 'is-ok' : '' },
    el('span', { class: 'ba-tool-ic' }, icon(t.ok ? 'check' : 'download', 14)),
    el('span', { class: 'ba-tool-name', text: t.name }),
    el('em', { text: t.state }))));
  const ready = tools.filter((t) => t.ok).length;
  const count = $('tools-count');
  const listed = tools.length > 1 || tools.some((t) => t.ok);
  count.hidden = !listed;
  count.textContent = `${ready} of ${tools.length} ready`;
  count.className = `g-chip ${ready === tools.length ? 'is-ok' : ''}`;
}

// ---------- Source ----------
async function setFolder(dir, note, kind = 'Your folder') {
  const r = await window.ba.checkFolder(dir);
  if (!r.ok) { toast('That folder has no build.bat and build.manifest.json.', { tone: 'warn' }); return; }
  state.folder = dir; $('folder').value = dir; $('folder').scrollLeft = $('folder').scrollWidth;
  const winNote = state.info?.platform === 'win32' ? '' : ' Building needs Windows, so the buttons stay off here.';
  $('source-note').textContent = (note || '') + winNote;
  $('source-kind').textContent = kind; $('source-kind').className = 'g-chip is-ok';
  syncButtons(); renderTools();
}

async function useBundle() {
  try {
    const r = await window.ba.useBundle();
    $('publish').checked = false;
    const b = state.info?.bundle;
    const size = b && b.files ? `${b.files} files, ${(b.bytes / 1048576).toFixed(1)} MB, ` : '';
    await setFolder(r.dir, `Built into this app: ${size}commit ${r.commit.slice(0, 7)}. Nothing to download or clone; every file was checked against its SHA-256. Publishing needs a git checkout, so installers from this source are built only.`, 'Built-in source');
  } catch (err) { toast(err.message, { error: true }); }
}

// ---------- Jobs ----------
async function start(job) {
  state.log = ''; state.shown = 0; $('log').replaceChildren(); phases.reset(); drawPhases(); showLog(true);
  $('job-title').textContent = titles[job];
  setStatus('Running', 'run');
  state.running = true; state.startedAt = Date.now(); tick();
  clearInterval(state.clock); state.clock = setInterval(tick, 1000);
  syncButtons();
  try {
    await window.ba.start({ job, folder: state.folder, publish: $('publish').checked });
  } catch (err) {
    append(`${err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}\n`);
    state.running = false; clearInterval(state.clock); setStatus('Not started', 'bad'); syncButtons();
  }
}

window.ba.onLog(append);
window.ba.onDone(({ code, stopped, output }) => {
  state.running = false; state.output = output;
  clearInterval(state.clock); tick();
  const ok = !stopped && code === 0;
  addLines(phases.end({ ok })); drawPhases();
  if (stopped) setStatus('Stopped', 'bad');
  else if (ok) { setStatus('Finished', 'ok'); window.Kit.celebrate(); toast(`${$('job-title').textContent} finished in ${$('elapsed').textContent}.`); }
  else {
    setStatus(`Failed (exit ${code})`, 'bad');
    const why = phases.failure();
    toast(why ? `Failed: ${why}` : `Failed with exit code ${code}. The log has the details.`, { error: true, ms: 8000 });
  }
  syncButtons(); renderTools();
});

$('win-close').addEventListener('click', () => window.ba.window('close'));
$('win-min').addEventListener('click', () => window.ba.window('minimize'));
$('browse').addEventListener('click', async () => { const d = await window.ba.pickFolder(); if (d) setFolder(d); });
$('folder').addEventListener('change', () => setFolder($('folder').value.trim()));
$('use-bundle').addEventListener('click', useBundle);
document.querySelectorAll('[data-job]').forEach((b) => b.addEventListener('click', () => start(b.dataset.job)));
$('stop').addEventListener('click', () => { window.ba.stop(); append('\nStopping...\n'); });
$('copy').addEventListener('click', async () => { await window.ba.copy(state.log); toast('Log copied'); });
$('open').addEventListener('click', async () => {
  const dir = state.output || (state.folder ? `${state.folder}\\app\\dist` : null);
  const err = await window.ba.openOutput(dir); if (err) toast(err, { tone: 'warn' });
});

// A folder can be dropped on the drop line or anywhere on the source card.
const card = $('source-card');
for (const ev of ['dragenter', 'dragover']) card.addEventListener(ev, (e) => { e.preventDefault(); if (!state.running) card.classList.add('is-over'); });
for (const ev of ['dragleave', 'drop']) card.addEventListener(ev, (e) => { if (ev === 'drop' || !card.contains(e.relatedTarget)) card.classList.remove('is-over'); });
card.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !state.running) setFolder(window.ba.pathOf(f)); });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

(async () => {
  state.info = await window.ba.info();
  if (state.info.bundle && !state.info.bundle.error) $('use-bundle').hidden = false;
  if (state.info.platform !== 'win32') $('source-note').textContent = 'Building needs Windows. On this computer you can only look around.';
  if (state.info.checkout) await setFolder(state.info.checkout, 'Found next to this app.', 'Found next to this app');
  else if (state.info.bundle && !state.info.bundle.error && state.info.platform === 'win32') await useBundle();
  syncButtons(); renderTools();
})();

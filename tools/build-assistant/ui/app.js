'use strict';
const $ = (id) => document.getElementById(id);
const MAX_CHARS = 400000;
const state = { folder: null, running: false, output: null, info: null, log: '' };
const titles = { build: 'Build', run: 'Build and run', installer: 'Build installer' };

function toast(text) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 3200);
}
function setStatus(text, kind) {
  $('status').textContent = text; $('status').className = `ba-status ${kind || ''}`;
  $('bar').className = `ba-bar ${kind || ''}`;
}
function append(text) {
  const pre = $('log');
  const atEnd = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 8;
  state.log += text;
  if (state.log.length > MAX_CHARS) state.log = state.log.slice(-MAX_CHARS);
  pre.textContent = state.log;
  if (atEnd) pre.scrollTop = pre.scrollHeight;
}
function syncButtons() {
  const ready = Boolean(state.folder) && state.info?.platform === 'win32';
  document.querySelectorAll('[data-job]').forEach((b) => { b.disabled = state.running || !ready; });
  $('stop').disabled = !state.running;
  $('browse').disabled = state.running; $('use-bundle').disabled = state.running;
}

let toolsTurn = 0;
async function renderTools() {
  const turn = ++toolsTurn;
  const tools = await window.ba.tools(state.folder);
  if (turn !== toolsTurn) return; // a newer call is drawing
  const items = [];
  for (const t of tools) {
    const li = document.createElement('li');
    const dot = document.createElement('i'); if (t.ok) dot.className = 'ok';
    const name = document.createElement('span'); name.textContent = t.name;
    const st = document.createElement('em'); st.textContent = t.state;
    li.append(dot, name, st); items.push(li);
  }
  $('tools').replaceChildren(...items);
}

async function setFolder(dir, note) {
  const r = await window.ba.checkFolder(dir);
  if (!r.ok) { toast('That folder has no build.bat and build.manifest.json.'); return; }
  state.folder = dir; $('folder').value = dir; $('folder').scrollLeft = $('folder').scrollWidth;
  const winNote = state.info?.platform === 'win32' ? '' : ' Building needs Windows, so the buttons stay off here.';
  $('source-note').textContent = (note || '') + winNote;
  syncButtons(); renderTools();
}

async function useBundle() {
  try {
    const r = await window.ba.useBundle();
    $('publish').checked = false;
    await setFolder(r.dir, `Built-in source, commit ${r.commit.slice(0, 7)}. Every file was checked against its SHA-256. Publishing needs a git checkout, so installers from this source are built only.`);
  } catch (err) { toast(err.message); }
}

async function start(job) {
  state.log = ''; $('log').textContent = '';
  $('job-title').textContent = titles[job];
  setStatus('Running', 'run');
  state.running = true; syncButtons();
  try {
    await window.ba.start({ job, folder: state.folder, publish: $('publish').checked });
  } catch (err) {
    append(`${err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}\n`);
    state.running = false; setStatus('Not started', 'bad'); syncButtons();
  }
}

window.ba.onLog(append);
window.ba.onDone(({ code, stopped, output }) => {
  state.running = false; state.output = output;
  if (stopped) setStatus('Stopped', 'bad');
  else if (code === 0) setStatus('Finished', 'ok');
  else setStatus(`Failed (exit ${code})`, 'bad');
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
  const err = await window.ba.openOutput(dir); if (err) toast(err);
});
const drop = $('drop');
for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setFolder(window.ba.pathOf(f)); });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

(async () => {
  state.info = await window.ba.info();
  if (state.info.bundle && !state.info.bundle.error) $('use-bundle').hidden = false;
  if (state.info.platform !== 'win32') $('source-note').textContent = 'Building needs Windows. On this computer you can only look around.';
  if (state.info.checkout) await setFolder(state.info.checkout, 'Found next to this app.');
  else if (state.info.bundle && !state.info.bundle.error && state.info.platform === 'win32') await useBundle();
  syncButtons(); renderTools();
})();

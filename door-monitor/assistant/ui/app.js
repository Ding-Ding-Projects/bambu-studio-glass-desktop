// The deployment assistant's window. Every button asks the main process to run a fixed docker
// command; this file only collects the choices and shows what happened.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const $ = (id) => document.getElementById(id);
const { el, icon } = window.Kit;
const MAX_CHARS = 300000;
const state = { info: null, running: false, log: '', shown: 0, steps: [], status: null, checked: null, following: false, startedAt: 0, clock: null, target: 'local' };

for (const n of document.querySelectorAll('[data-icon]')) n.append(icon(n.dataset.icon, Number(n.dataset.size) || 20));

// ---------- Theme: same as the system, dark or light. Remembered on this computer. ----------
const THEMES = ['system', 'dark', 'light'];
const THEME_LABEL = { system: 'Theme: same as the system', dark: 'Theme: dark', light: 'Theme: light' };
const THEME_ICON = { system: 'auto', dark: 'moon', light: 'sun' };
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let theme = 'system';
try { const saved = localStorage.getItem('da-theme'); if (THEMES.includes(saved)) theme = saved; } catch { /* storage is off */ }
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
  try { localStorage.setItem('da-theme', theme); } catch { /* storage is off */ }
  applyTheme();
  window.Kit.toast(THEME_LABEL[theme], { ms: 2200 });
});
applyTheme();

const toast = (text, opts) => window.Kit.toast(text, { ms: 3600, ...opts });

// ---------- Choices ----------
function choices() {
  return { target: state.target, ssh: $('ssh').value.trim(), port: Number($('port').value), source: $('source').value, image: $('image').value.trim(), tag: $('tag').value.trim() };
}
const targetName = () => (state.target === 'ssh' ? ($('ssh').value.trim() || 'the SSH host') : 'this computer');
function remember() {
  window.da.saveChoices({ ...choices(), handOver: $('hand-over').checked, signedIn: $('signed-in').checked });
}
const SOURCE_NOTE = {
  build: 'The image is built by Docker where the door monitor runs, from the source this assistant carries. The first build downloads the Node base image.',
  pull: 'The image is pulled from the registry you name. If it cannot be pulled and a copy is already there, that copy is used.',
  present: 'Nothing is built or pulled. Leave the image empty to use the one an earlier build left there.',
};
function mark(id, bad) { $(id).setAttribute('aria-invalid', bad ? 'true' : 'false'); }
function syncForm() {
  $('target-local').setAttribute('aria-pressed', String(state.target === 'local'));
  $('target-ssh').setAttribute('aria-pressed', String(state.target === 'ssh'));
  $('ssh-row').hidden = state.target !== 'ssh';
  $('image-row').hidden = $('source').value === 'build';
  $('source-note').textContent = state.info && !state.info.source && $('source').value === 'build'
    ? 'This copy of the assistant carries no source to build from. Choose a published image instead.' : SOURCE_NOTE[$('source').value];
  $('printer-row').hidden = !$('hand-over').checked;
  $('deploy-label').textContent = state.status && state.status.installed ? 'Deploy again' : 'Deploy';
}
function syncButtons() {
  const busy = state.running;
  for (const id of ['deploy', 'check', 'update', 'retry', 'stop-monitor', 'remove', 'set-password', 'send-printer', 'open']) $(id).disabled = busy;
  for (const id of ['ssh', 'port', 'image', 'tag', 'host', 'serial', 'code', 'hand-over', 'signed-in', 'target-local', 'target-ssh']) $(id).disabled = busy;
  $('cancel').disabled = !busy;
  $('cancel').classList.toggle('is-filled', busy);
  $('cancel').classList.toggle('is-tonal', !busy);
}

// ---------- Status, steps and the log ----------
function setStatus(text, kind) {
  $('status').textContent = text;
  $('status-chip').className = `g-chip da-status ${kind === 'ok' ? 'is-ok' : kind === 'bad' ? 'is-danger' : kind === 'run' ? 'is-run' : ''}`;
  $('status-dot').className = `g-dot ${kind === 'run' || kind === 'ok' ? 'is-on' : kind === 'bad' ? 'is-danger' : ''}`;
  $('bar').className = `g-progress da-bar ${kind === 'run' ? 'is-busy' : kind === 'ok' ? 'is-ok' : kind === 'bad' ? 'is-bad' : ''}`;
}
function took(ms) { return ms < 1000 ? '' : ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`; }
function elapsed(ms) { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
function tick() { $('elapsed').textContent = elapsed(Date.now() - state.startedAt); }

// The list is built once for a deployment and then updated in place, so a finished step does
// not make the whole list animate in again.
function buildSteps() {
  const box = $('steps');
  box.hidden = state.steps.length === 0;
  box.replaceChildren(...state.steps.map((s, i) => {
    s.node = el('li', { class: 'da-step is-wait' }, el('span', { class: 'da-step-ic', text: String(i + 1) }), el('span', { class: 'da-step-name', text: s.label }), el('em'));
    return s.node;
  }));
  drawSteps();
}
function drawSteps() {
  state.steps.forEach((s, i) => {
    if (!s.node) return;
    const cls = `da-step is-${s.state}`;
    if (s.node.className !== cls) {
      s.node.className = cls;
      s.node.firstElementChild.replaceChildren(s.state === 'done' ? icon('check', 16) : s.state === 'failed' ? icon('warn', 16) : String(i + 1));
    }
    s.node.lastElementChild.textContent = [s.detail, took(s.ms || 0)].filter(Boolean).join('  ·  ');
  });
  const done = state.steps.filter((s) => s.state === 'done').length;
  $('bar').firstElementChild.style.width = state.steps.length ? `${Math.round(((done + (state.steps.some((s) => s.state === 'now') ? 0.5 : 0)) / state.steps.length) * 100)}%` : '0';
}

function showStage() {
  const hasLog = state.log.length > 0;
  $('log').hidden = !hasLog;
  $('empty').hidden = hasLog || state.steps.length > 0 || !$('running').hidden || !$('problem').hidden;
}
function append(text, kind = 'plain') {
  const line = text.endsWith('\n') ? text : `${text}\n`;
  state.log += line;
  if (state.log.length > MAX_CHARS) state.log = state.log.slice(-MAX_CHARS);
  const pre = $('log');
  const atEnd = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 12;
  pre.append(el('span', { class: `da-line is-${kind}`, text: line }));
  state.shown += line.length;
  while (state.shown > MAX_CHARS && pre.firstChild) { state.shown -= pre.firstChild.textContent.length; pre.firstChild.remove(); }
  showStage();
  if (atEnd || kind === 'command') pre.scrollTop = pre.scrollHeight; // a new command always shows its own output
}

// ---------- The running card ----------
function when(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) || d.getFullYear() < 2000 ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function drawStatus() {
  const st = state.status;
  const card = $('running');
  card.hidden = !(st && st.installed);
  if (st && st.installed) {
    const up = st.status === 'running';
    card.classList.toggle('is-stopped', !up);
    $('running-title').textContent = up ? `Running on ${st.target}` : `Stopped on ${st.target}`;
    const started = when(st.startedAt);
    $('running-sub').textContent = `Container ${state.info.container}${up && started ? `, started ${started}` : ''}. ${up ? 'Open it from any device on your network. It keeps watching the doors when this assistant is closed.' : 'Its settings, door log and history are kept. Press Deploy again to start it.'}`;
    $('url').textContent = st.url;
    for (const id of ['open', 'copy-url', 'set-password', 'send-printer', 'show-logs', 'stop-monitor']) $(id).hidden = !up;
  }
  syncForm(); showStage();
}
async function refreshStatus() {
  const st = await window.da.status(choices());
  state.status = st && !st.error ? st : null;
  drawStatus();
}

// ---------- Check Docker ----------
function drawCheck() {
  const c = state.checked;
  const out = $('check-out');
  const chip = $('check-chip');
  if (!c) { out.replaceChildren(); chip.hidden = true; return; }
  const row = (ok, text) => el('li', { class: ok === true ? 'is-ok' : ok === false ? 'is-bad' : '' }, el('span', { class: 'da-check-ic' }, icon(ok === false ? 'warn' : ok === true ? 'check' : 'info', 12)), el('span', { text }));
  chip.hidden = false;
  if (!c.ok) {
    chip.textContent = 'Not ready'; chip.className = 'g-chip is-danger';
    out.replaceChildren(row(false, c.error ? c.error.message : c.problem.title), ...(c.problem ? c.problem.fixes.map((f) => row(null, f)) : []),
      ...(c.problem && c.problem.detail ? [el('li', { class: 'da-check-detail g-mono', text: c.problem.detail })] : []));
    return;
  }
  chip.textContent = 'Ready'; chip.className = 'g-chip is-ok';
  out.replaceChildren(
    row(true, c.docker),
    row(true, `Docker Compose ${c.compose}`),
    row(true, `Engine ${c.engine.replace(' ', ' (')}) on ${targetName()}`),
    row(null, c.existing ? `A door monitor is already there (${c.existing.status}). Deploying updates it and keeps its data.` : 'No door monitor is installed there yet.'));
}
async function runCheck() {
  mark('ssh', false);
  $('check').disabled = true;
  $('check-chip').hidden = false; $('check-chip').className = 'g-chip'; $('check-chip').textContent = 'Checking';
  state.checked = await window.da.check(choices());
  if (state.checked.error && state.checked.error.field === 'ssh') mark('ssh', true);
  drawCheck();
  $('check').disabled = state.running;
  remember();
  if (state.checked.ok) refreshStatus();
}

// ---------- Deploy ----------
function showProblem(p) {
  $('problem').hidden = !p;
  if (!p) return;
  $('problem-title').textContent = p.title;
  $('problem-why').textContent = p.why;
  $('problem-fixes').replaceChildren(...p.fixes.map((f) => el('li', { text: f })));
  $('problem-detail').hidden = !p.detail;
  $('problem-detail').textContent = p.detail || '';
  $('scroll').scrollTop = 0;
}
function inputProblem(error) {
  const field = { ssh: 'ssh', port: 'port', image: 'image', tag: 'tag', host: 'host', serial: 'serial', 'access-code': 'code' }[error.field];
  if (field) { mark(field, true); $(field).focus(); }
  if (error.field === 'port') { $('port-note').textContent = error.message; $('port-note').className = 'g-cap da-note is-bad'; }
  toast(error.message, { tone: 'warn' });
}
async function deploy() {
  if (state.running) return;
  for (const id of ['ssh', 'port', 'image', 'tag', 'host', 'serial', 'code']) mark(id, false);
  $('port-note').className = 'g-cap da-note'; $('port-note').textContent = 'The page will be at http://<host>:<port>/. 8790 is the default.';
  const handOver = $('hand-over').checked ? { printer: { host: $('host').value, serial: $('serial').value, accessCode: $('code').value } } : null;
  if (state.following) await setFollowing(false);
  showProblem(null);
  state.steps = []; buildSteps();
  state.running = true; state.startedAt = Date.now(); tick();
  clearInterval(state.clock); state.clock = setInterval(tick, 1000);
  $('run-title').textContent = `Deploying on ${targetName()}`;
  setStatus('Deploying', 'run'); syncButtons(); remember();
  let r;
  try { r = await window.da.deploy(choices(), handOver); }
  catch (err) { r = { ok: false, problem: { title: 'The assistant could not run the deployment', why: String(err.message || err), fixes: ['Close this window, open it again and try once more.'], detail: '' } }; }
  state.running = false; clearInterval(state.clock); tick(); syncButtons();
  if (r.ok) {
    // The door monitor has the printer now: clear the access code and switch the hand-over off,
    // so the next Deploy or Update does not ask for it again.
    $('code').value = '';
    if ($('hand-over').checked) { $('hand-over').checked = false; syncForm(); remember(); }
    state.status = r.status; drawStatus(); drawSteps();
    $('scroll').scrollTop = 0;
    $('run-title').textContent = `Door monitor ${r.version}`;
    setStatus('Running', 'ok');
    append(`Finished in ${$('elapsed').textContent}.`, 'good');
    window.Kit.celebrate();
    toast(`The door monitor is running on ${targetName()}.`);
    if ($('signed-in').checked) openMonitor(true);
    return;
  }
  if (r.step === 'input') { setStatus('Not started', 'bad'); $('run-title').textContent = 'Ready'; $('elapsed').textContent = ''; inputProblem(r.error); showStage(); return; }
  if (r.step === 'busy') { toast('A deployment is already running.', { tone: 'warn' }); return; }
  setStatus(r.problem && r.problem.step === 'cancelled' ? 'Stopped' : 'Failed', 'bad');
  $('run-title').textContent = r.problem && r.problem.step === 'cancelled' ? 'Stopped' : 'The deployment did not finish';
  showProblem(r.problem);
  await refreshStatus();
  // A deployment stopped after the container came up leaves it running. Say so.
  if (r.problem && r.problem.step === 'cancelled' && state.status && state.status.installed && state.status.status === 'running') {
    $('problem-fixes').append(el('li', { text: 'The door monitor had already started and is still running.' }));
  }
}

// ---------- After it runs ----------
// The kit's dialogs draw their buttons without icons. Every button in this window has one.
function dress(icons) {
  const box = [...document.querySelectorAll('.g-dialog')].pop();
  if (!box) return;
  for (const b of box.querySelectorAll('button')) {
    const name = icons[b.textContent.trim()];
    if (name && !b.querySelector('svg')) b.prepend(icon(name, 18));
  }
}

async function openMonitor(signedIn) {
  const r = await window.da.open(choices(), { signedIn });
  if (!r.ok) { toast(r.message || 'The page could not be opened.', { tone: 'warn' }); return; }
  toast(r.signed ? 'Opened in your browser, already signed in.' : signedIn ? 'Opened in your browser. It has no password yet, so its setup page asks for one.' : 'Opened in your browser.');
}
async function setFollowing(on) {
  state.following = on;
  $('logs-label').textContent = on ? 'Stop following the logs' : 'Show the logs';
  if (on) { append('docker compose logs --follow', 'command'); $('log').scrollIntoView({ block: 'end' }); }
  await window.da.logs(choices(), on);
}
function passwordDialog() {
  const a = el('input', { class: 'g-field', type: 'password', 'aria-label': 'New page password', placeholder: 'New page password', autocomplete: 'new-password', 'data-autofocus': true });
  const b = el('input', { class: 'g-field', type: 'password', 'aria-label': 'Type it again', placeholder: 'Type it again', autocomplete: 'new-password' });
  const note = el('p', { class: 'g-cap', 'aria-live': 'polite', text: 'At least 8 characters. It is typed twice and never shown.' });
  const asked = window.Kit.dialog({ title: 'Set a new page password', dismissValue: null, body: (done, box) => {
    const sync = () => {
      const ok = a.value.length >= 8 && a.value.length <= 200 && a.value === b.value;
      const go = box.querySelector('#da-password-go');
      if (go) go.disabled = !ok;
      note.textContent = a.value.length < 8 ? 'At least 8 characters. It is typed twice and never shown.' : a.value !== b.value ? 'The two entries differ.' : 'The two entries match. Every browser will be signed out.';
    };
    a.addEventListener('input', sync); b.addEventListener('input', sync);
    b.addEventListener('keydown', (e) => { const go = box.querySelector('#da-password-go'); if (e.key === 'Enter' && go && !go.disabled) go.click(); });
    return [el('p', { text: 'The door monitor takes the new password at once and signs every browser out.' }), el('div', { class: 'da-dialog-fields' }, a, b), note];
  }, actions: [{ label: 'Cancel', value: null }, { label: 'Set the password', value: true, kind: 'filled', disabled: true, id: 'da-password-go' }] });
  dress({ Cancel: 'x', 'Set the password': 'lock' });
  return asked.then((v) => (v ? a.value : null));
}
async function setPassword() {
  const password = await passwordDialog();
  if (!password) return;
  const r = await window.da.setPassword(choices(), password);
  toast(r.ok ? 'The new password is set. Every browser has been signed out.' : (r.message || 'The password was not changed.'), r.ok ? {} : { error: true });
}
async function sendPrinter() {
  if (!$('hand-over').checked) { $('hand-over').checked = true; syncForm(); remember(); }
  const printer = { host: $('host').value, serial: $('serial').value, accessCode: $('code').value };
  if (!printer.host.trim() || !printer.serial.trim() || !printer.accessCode.trim()) {
    $('host').focus(); $('printer-row').scrollIntoView({ block: 'center' });
    toast('Fill in the printer\'s IP address, serial number and access code on the left, then press Hand over the printer again.', { tone: 'warn', ms: 6000 });
    return;
  }
  for (const id of ['host', 'serial', 'code']) mark(id, false);
  const r = await window.da.handOver(choices(), printer);
  if (r.ok) { $('code').value = ''; toast('The door monitor has the printer details.'); return; }
  const field = { host: 'host', serial: 'serial', 'access-code': 'code' }[r.field];
  if (field) { mark(field, true); $(field).focus(); }
  toast(r.message || 'The printer was not handed over.', { tone: 'warn' });
}
async function stopMonitor() {
  const asked = window.Kit.confirm({ title: 'Stop the door monitor?', body: 'It stops watching the doors until it is started again. Its settings, door log and history are kept.', confirmLabel: 'Stop', danger: true });
  dress({ Cancel: 'x', Stop: 'stop' });
  if (!(await asked)) return;
  if (state.following) await setFollowing(false);
  append('docker compose stop', 'command');
  const r = await window.da.stop(choices());
  state.status = r.status || null; drawStatus();
  if (r.ok) { state.steps = []; buildSteps(); setStatus('Stopped', ''); $('run-title').textContent = 'Stopped'; $('elapsed').textContent = ''; }
  toast(r.ok ? 'Stopped. Its data is kept for the next start.' : 'The door monitor could not be stopped. The log has the details.', r.ok ? {} : { error: true });
}
async function removeMonitor() {
  const keep = el('input', { type: 'checkbox', id: 'da-remove-data' });
  const ticket = await window.da.removeTicket();
  const asked = window.Kit.confirmTwoKey({ title: 'Remove the door monitor?', confirmLabel: 'Remove', body: [
    el('p', { text: 'The container is stopped and removed. The data volume with the settings, the door log and the history is kept unless you turn on the switch below.' }),
    el('label', { class: 'da-keep' }, el('span', { class: 'g-switch' }, keep, el('span')), el('span', { text: `Also delete the data volume ${state.info.volume}` })),
  ] });
  if (!(await asked)) return;
  if (state.following) await setFollowing(false);
  append(`docker compose down${keep.checked ? ' --volumes' : ''}`, 'command');
  const r = await window.da.remove(choices(), { ticket, removeData: keep.checked });
  state.status = r.status || null; drawStatus();
  if (r.ok) { state.steps = []; buildSteps(); setStatus('Removed', ''); $('run-title').textContent = 'Ready'; $('elapsed').textContent = ''; }
  toast(r.ok ? (keep.checked ? 'Removed, with its data.' : 'Removed. Its data volume is kept.') : 'The door monitor could not be removed. The log has the details.', r.ok ? {} : { error: true });
}

// ---------- Wiring ----------
window.da.onSteps((steps) => { state.steps = steps.map((s) => ({ ...s, state: 'wait' })); buildSteps(); showStage(); });
window.da.onStep((u) => {
  const s = state.steps.find((x) => x.id === u.id);
  if (!s) return;
  Object.assign(s, { state: u.state, ms: u.ms, detail: u.detail || s.detail });
  drawSteps();
});
window.da.onLog((line) => append(line, /^docker /.test(line) ? 'command' : 'plain'));
window.da.onLogsEnded(() => { if (state.following) { state.following = false; $('logs-label').textContent = 'Show the logs'; } });

$('win-close').addEventListener('click', () => window.da.window('close'));
$('win-min').addEventListener('click', () => window.da.window('minimize'));
for (const t of ['local', 'ssh']) $(`target-${t}`).addEventListener('click', () => { state.target = t; state.checked = null; drawCheck(); syncForm(); remember(); refreshStatus(); if (t === 'ssh') $('ssh').focus(); });
$('ssh').addEventListener('input', () => { state.checked = null; drawCheck(); mark('ssh', false); });
$('ssh').addEventListener('change', () => { remember(); refreshStatus(); });
$('ssh').addEventListener('keydown', (e) => { if (e.key === 'Enter') runCheck(); });
$('source').addEventListener('change', () => { syncForm(); remember(); });
for (const id of ['port', 'image', 'tag']) $(id).addEventListener('change', remember);
for (const id of ['hand-over', 'signed-in']) $(id).addEventListener('change', () => { syncForm(); remember(); });
$('check').addEventListener('click', runCheck);
$('deploy').addEventListener('click', deploy);
$('update').addEventListener('click', deploy);
$('retry').addEventListener('click', deploy);
$('cancel').addEventListener('click', () => { window.da.cancel(); append('Stopping...'); });
$('open').addEventListener('click', () => openMonitor($('signed-in').checked));
$('copy-url').addEventListener('click', async () => { await window.da.copy(state.status.url); toast('Address copied'); });
$('set-password').addEventListener('click', setPassword);
$('send-printer').addEventListener('click', sendPrinter);
$('show-logs').addEventListener('click', () => setFollowing(!state.following));
$('stop-monitor').addEventListener('click', stopMonitor);
$('remove').addEventListener('click', removeMonitor);
$('change').addEventListener('click', () => { $('cards').scrollTop = 0; (state.target === 'ssh' ? $('ssh') : $('port')).focus(); });
for (const id of ['copy', 'copy-problem']) $(id).addEventListener('click', async () => { await window.da.copy(state.log); toast('Log copied'); });
$('clear').addEventListener('click', () => { state.log = ''; state.shown = 0; $('log').replaceChildren(); showStage(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.running && !document.querySelector('.g-dialog, .g-pop')) window.da.cancel(); });

(async () => {
  state.info = await window.da.info();
  $('volume').textContent = state.info.volume;
  const c = state.info.choices;
  if (c) {
    state.target = c.target === 'ssh' ? 'ssh' : 'local';
    $('ssh').value = c.ssh || ''; $('port').value = c.port || state.info.defaultPort;
    $('source').value = ['build', 'pull', 'present'].includes(c.source) ? c.source : 'build';
    $('image').value = c.image || ''; $('tag').value = c.tag || '';
    $('hand-over').checked = c.handOver === true; $('signed-in').checked = c.signedIn !== false;
  }
  window.Kit.enhance(document);
  syncForm(); syncButtons(); showStage();
  if (state.target === 'local' || $('ssh').value.trim()) refreshStatus();
})();

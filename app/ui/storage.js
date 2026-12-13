// Where your data lives: the profile folder and the save folder, each with the folder in use, the
// default, Browse, a typed path that is checked as it is typed, Reset to default and a choice of
// what happens to what is already there. Moving the profile opens a dialog that ticks each step
// as the main process reports it; the app uses the new folder from its next start. The right
// panel shows the profile folder's own history (a Git repository) and the backup choice.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const api = window.bsg;
  const Kit = window.Kit;
  const el = Kit.el;
  const root = document.getElementById('ws-storage');
  const motion = () => document.body.classList.contains('bsg-anim');

  let info = null;
  let hist = { commits: [], total: 0, complete: true };
  const typed = { profile: null, save: null };
  const result = { profile: null, save: null };
  const mode = { profile: 'move', save: 'leave' };
  const seq = { profile: 0, save: 0 };

  const ago = (ms) => {
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    if (s < 172800) return 'Yesterday';
    if (s < 604800) return `${Math.round(s / 86400)} days ago`;
    return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  };

  // ---------- The two folder cards ----------
  const MODES = {
    profile: [
      { id: 'move', label: 'Move data', note: (i) => `Moves ${i.profile.files.toLocaleString()} files and the history. The old folder is kept until you remove it.`, go: 'Move profile folder' },
      { id: 'copy', label: 'Copy data', note: () => 'Copies everything. The old folder keeps a working copy.', go: 'Copy profile folder' },
      { id: 'fresh', label: 'Start fresh', note: () => 'Creates an empty profile with a new history and .gitignore.', go: 'Start fresh here' },
    ],
    save: [
      { id: 'move', label: 'Move projects', note: (i) => (i.save.dir ? `Moves ${i.save.projects} project${i.save.projects === 1 ? '' : 's'}. Recent files are updated.` : 'No save folder is set yet, so there is nothing to move.'), go: 'Use this save folder' },
      { id: 'leave', label: 'Leave them', note: () => 'Only new projects are saved in the new folder.', go: 'Use this save folder' },
    ],
  };

  function card(kind) {
    const isProfile = kind === 'profile';
    const title = isProfile ? 'Profile folder' : 'Save folder';
    const input = el('input', { type: 'text', class: 'g-field g-st-path', spellcheck: 'false', 'aria-label': `${title} path`, oninput: () => { typed[kind] = input.value; check(kind); } });
    const badge = el('span', { class: 'g-chip g-st-badge' });
    const where = el('div', { class: 'g-st-where' });
    const chips = el('div', { class: 'g-st-chips', 'aria-label': `${title} checks` });
    const seg = el('div', { class: 'g-seg g-st-seg', role: 'group', 'aria-label': `${title}: what happens to existing data` });
    const note = el('span', { class: 'g-st-note' });
    const msg = el('span', { class: 'g-st-msg', 'aria-live': 'polite' });
    const go = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, id: `st-go-${kind}`, onclick: () => apply(kind) });
    const browse = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: async () => { const r = await api.storage.browse(kind); if (r.ok) { input.value = r.path; typed[kind] = r.path; check(kind); } } }, Kit.icon('folder', 16), 'Browse');
    const reset = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => resetTo(kind) }, 'Reset to default');
    const node = el('section', { class: 'g-card g-st-card', dataset: { g: 'card', kind }, 'aria-label': title },
      el('div', { class: 'g-st-cardhead' },
        el('span', { class: 'g-st-icon' }, Kit.icon(isProfile ? 'user' : 'folder', 22)),
        el('div', { class: 'g-st-titles' }, el('h2', { text: title }), el('div', { class: 'g-st-cap', text: isProfile ? 'Settings, printers, presets, history and encrypted secrets' : 'Where new projects are saved, and where Open project starts' })),
        badge),
      el('div', { class: 'g-st-pathrow' }, input, browse, reset),
      where, chips,
      el('div', { class: 'g-st-moderow' }, seg, note),
      el('div', { class: 'g-st-gorow' }, msg, go));
    return { node, input, badge, where, chips, seg, note, msg, go };
  }
  const cards = { profile: card('profile'), save: card('save') };

  function resetTo(kind) {
    const c = cards[kind];
    if (kind === 'profile') { c.input.value = info.profile.defaultDir; typed.profile = c.input.value; check('profile'); return; }
    // The save folder's default is no folder at all: the system's own dialog decides.
    c.input.value = '';
    typed.save = '';
    result.save = { ok: !!info.save.dir, same: !info.save.dir, reset: true, why: info.save.dir ? 'Back to the default: new projects start where the system chooses.' : 'The default is in use now.', chips: [{ label: 'Default', tone: 'ok' }] };
    paint('save');
  }

  async function check(kind) {
    const n = ++seq[kind];
    const value = cards[kind].input.value;
    if (kind === 'save' && !value.trim()) { resetTo('save'); return; }
    const r = await api.storage.check(value, kind);
    if (n !== seq[kind]) return;
    result[kind] = r;
    paint(kind);
  }

  function paint(kind) {
    if (!info) return;
    const c = cards[kind];
    const r = result[kind] || { ok: false, same: true, why: 'This is the folder in use now.', chips: [] };
    const isProfile = kind === 'profile';
    c.badge.textContent = isProfile ? (hist.total ? 'Git repository' : 'Profile') : info.save.dir ? `${info.save.projects} project${info.save.projects === 1 ? '' : 's'}, ${info.save.size}` : 'Not set';
    c.where.textContent = isProfile
      ? `In use: ${info.profile.dir}.  Default: ${info.profile.defaultDir}`
      : `In use: ${info.save.dir || 'none, the system chooses'}.  Default: ${info.save.defaultLabel}`;
    c.where.title = c.where.textContent;
    c.chips.replaceChildren(...(r.chips || []).map((x) => el('span', { class: `g-chip g-st-chip is-${x.tone}`, text: x.label })));
    const bad = !r.ok && !r.same;
    c.input.classList.toggle('is-bad', bad);
    c.input.setAttribute('aria-invalid', String(bad));
    // A folder that already holds a profile is switched to as it is.
    const list = isProfile && r.hasProfile ? [{ id: 'switch', label: 'Use the profile there', note: () => 'Switches to the profile already in that folder. Nothing is copied or changed there.', go: 'Switch to that profile' }] : MODES[kind];
    if (!list.some((m) => m.id === mode[kind])) mode[kind] = list[0].id;
    c.seg.replaceChildren(...list.map((m) => {
      const off = kind === 'save' && m.id === 'move' && !info.save.dir;
      return el('button', { type: 'button', 'aria-pressed': String(mode[kind] === m.id), disabled: off, onclick: () => { mode[kind] = m.id; paint(kind); } }, m.label);
    }));
    if (kind === 'save' && !info.save.dir) mode.save = 'leave';
    const m = list.find((x) => x.id === mode[kind]);
    c.note.textContent = m.note(info);
    c.msg.textContent = r.why || '';
    c.msg.classList.toggle('is-bad', bad);
    c.go.textContent = r.reset ? 'Use the default' : m.go;
    c.go.disabled = !r.ok;
  }

  // ---------- Applying ----------
  async function apply(kind) {
    const r = result[kind];
    if (!r || !r.ok) { Kit.toast('Refused. The folder was not changed.', { error: true }); return; }
    if (kind === 'save') {
      if (r.reset) {
        const set = await ui.setPref('projectFolder', '');
        if (set && set.ok === false) { Kit.toast(set.error || 'The save folder was not changed.', { error: true }); return; }
        Kit.toast('Save folder back to the default. New projects start where the system chooses.');
      } else {
        const done = await api.storage.useSave(r.path, mode.save === 'move');
        if (!done.ok) { Kit.toast(done.error, { error: true }); return; }
        const set = await ui.setPref('projectFolder', done.path);
        if (set && set.ok === false) { Kit.toast(set.error || 'The save folder was not changed.', { error: true }); return; }
        const extra = done.moved ? ` ${done.moved} project${done.moved === 1 ? '' : 's'} moved.` : '';
        const kept = done.skipped && done.skipped.length ? ` ${done.skipped.length} stayed because a file of that name is already there.` : '';
        Kit.toast(`Save folder changed. New projects go to ${done.path}.${extra}${kept}`, { tone: 'ok' });
      }
      await refresh();
      cards.save.input.value = info.save.dir;
      result.save = null;
      check('save');
      return;
    }
    openMove(r.path, mode.profile);
  }

  // ---------- The move dialog ----------
  const STEP_LABELS = {
    move: [['check', 'Check the new folder'], ['copy', 'Move the files'], ['repo', 'Copy the history'], ['verify', 'Verify files and history'], ['switch', 'Switch to the new folder']],
    copy: [['check', 'Check the new folder'], ['copy', 'Copy the files'], ['repo', 'Copy the history'], ['verify', 'Verify files and history'], ['switch', 'Switch to the new folder']],
    fresh: [['check', 'Check the new folder'], ['repo', 'Create the history'], ['switch', 'Switch to the new folder']],
    switch: [['check', 'Check the folder'], ['verify', 'Read its history'], ['switch', 'Switch to that profile']],
  };
  let dialog = null;
  function openMove(to, m) {
    closeMove();
    const steps = STEP_LABELS[m].map(([id, label], i) => {
      const tick = el('span', { class: 'g-st-tick' }, el('span', { class: 'g-st-tickn', text: String(i + 1) }));
      const sub = el('span', { class: 'g-st-stepsub', text: 'Waiting' });
      const row = el('div', { class: 'g-st-step', dataset: { id, state: 'wait' } }, tick, el('span', { class: 'g-st-steplabel', text: label }), sub);
      row.style.setProperty('--i', String(i));
      return { id, row, tick, sub };
    });
    const fill = el('div', { class: 'g-st-fill' });
    const badge = el('span', { class: 'g-st-badgebig' }, Kit.icon('disk', 32));
    const titleEl = el('h2', { id: 'st-move-title', text: m === 'fresh' ? 'Starting a fresh profile' : m === 'switch' ? 'Switching profile' : m === 'copy' ? 'Copying the profile folder' : 'Moving the profile folder' });
    const noteEl = el('p', { class: 'g-st-dlgnote', 'aria-live': 'polite', text: 'Nothing switches until every step has passed.' });
    const second = el('button', { type: 'button', class: 'g-btn is-tonal', hidden: true });
    const close = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, hidden: true });
    const box = el('div', { class: 'g-dialog g-st-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'st-move-title' },
      el('div', { class: 'g-st-dlghead' }, el('div', { class: 'g-st-badgewrap' }, el('span', { class: 'g-st-burst', 'aria-hidden': 'true' }), badge),
        el('div', { class: 'g-st-dlgtitles' }, titleEl, el('div', { class: 'g-st-dlgpath', text: `${info.profile.dir}  to  ${to}`, title: `${info.profile.dir} to ${to}` }))),
      el('div', { class: 'g-st-bar' }, fill),
      el('div', { class: 'g-st-steps' }, ...steps.map((s) => s.row)),
      noteEl,
      el('div', { class: 'g-dialog-actions' }, second, close));
    const scrim = el('div', { class: 'g-scrim g-st-scrim' }, box);
    document.body.append(scrim);
    dialog = { scrim, box, steps, fill, badge, titleEl, noteEl, second, close, m, to, done: false };
    // The main process does the work in one go; the steps it reports are shown one after another.
    const queue = [];
    let shown = 0;
    const show = () => {
      const s = queue.shift();
      if (!s || !dialog) return;
      const step = dialog.steps.find((x) => x.id === s.id);
      if (step) {
        step.row.dataset.state = s.state;
        step.sub.textContent = s.sub || '';
        step.tick.replaceChildren(s.state === 'ok' ? Kit.icon('check', 16) : s.state === 'bad' ? Kit.icon('x', 16) : el('span', { class: 'g-st-spin' }));
        if (s.state === 'ok') shown = Math.max(shown, dialog.steps.indexOf(step) + 1);
        dialog.fill.style.width = `${Math.round((shown / dialog.steps.length) * 100)}%`;
      }
      if (queue.length) setTimeout(show, motion() ? 380 : 0);
      else if (dialog.pending) { const p = dialog.pending; dialog.pending = null; setTimeout(() => finish(p), motion() ? 420 : 0); }
    };
    dialog.push = (s) => { queue.push(s); if (queue.length === 1) setTimeout(show, motion() ? 300 : 0); };
    second.focus();
    api.storage.move(to, m).then((r) => { if (!dialog) return; if (queue.length) dialog.pending = r; else setTimeout(() => finish(r), motion() ? 420 : 0); });
  }
  api.storage.onStep((s) => { if (dialog && !dialog.done) dialog.push(s); });

  function finish(r) {
    const d = dialog;
    if (!d) return;
    d.done = true;
    for (const s of d.steps) if (s.row.dataset.state === 'wait' && !r.ok) { s.row.dataset.state = 'skip'; s.sub.textContent = 'Not started'; s.tick.replaceChildren(Kit.icon('minus', 16)); }
    d.box.classList.toggle('is-ok', r.ok);
    d.box.classList.toggle('is-bad', !r.ok);
    d.badge.replaceChildren(Kit.icon(r.ok ? 'check' : 'x', 34));
    d.second.hidden = false;
    d.close.hidden = false;
    if (r.ok) {
      d.fill.style.width = '100%';
      d.titleEl.textContent = d.m === 'fresh' ? 'Fresh profile ready' : d.m === 'switch' ? 'Profile chosen' : d.m === 'copy' ? 'Profile folder copied' : 'Profile folder moved';
      d.noteEl.textContent = d.m === 'move' || d.m === 'copy'
        ? `Files and all ${r.commits} commit${r.commits === 1 ? '' : 's'} match. The app uses the new folder from its next start. The old folder is kept until you remove it yourself.`
        : 'The app uses this folder from its next start. The folder in use now is kept as it is.';
      d.second.textContent = 'Undo';
      d.second.onclick = async () => { await api.storage.undo(); closeMove(); Kit.toast('Undone. The app keeps using the folder it uses now.'); refresh(); };
      d.close.textContent = 'Restart now';
      d.close.onclick = () => api.storage.restart();
      d.close.focus();
    } else {
      d.titleEl.textContent = 'Move stopped, nothing switched';
      d.noteEl.textContent = r.error;
      d.second.textContent = 'Try again';
      d.second.onclick = () => openMove(d.to, d.m);
      d.close.textContent = 'Keep the old folder';
      d.close.onclick = () => { closeMove(); Kit.toast('Refused. The folder was not changed.', { error: true }); };
      d.close.focus();
    }
    refresh();
  }
  function closeMove() { if (dialog) { dialog.scrim.remove(); dialog = null; } }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dialog && dialog.done) { e.preventDefault(); closeMove(); } }, true);

  // ---------- Profile history and backup ----------
  const find = Kit.search({ label: 'Search profile history', placeholder: 'Search commits', onChange: () => drawHistory() });
  const commitList = el('div', { class: 'g-st-commits', role: 'list', 'aria-label': 'Profile history' });
  const repoState = el('span', { class: 'g-st-cap' });
  const leftOut = el('div', { class: 'g-st-chips is-wrap' });
  const backupSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Back up the profile history to a private remote', onchange: () => saveBackup({ on: backupSw.checked }) });
  const hostSel = el('select', { class: 'g-field g-st-select', 'aria-label': 'Remote host', onchange: () => saveBackup({ host: hostSel.value }) },
    el('option', { value: 'github', text: 'GitHub, private repository' }), el('option', { value: 'local', text: 'Local Git server on this network' }), el('option', { value: 'other', text: 'Other Git address' }));
  const secretSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Include secret files in pushes', onchange: () => saveBackup({ secrets: secretSw.checked }) });
  const rec = el('div', { class: 'g-st-rec' });
  let tried = false;

  function drawHistory() {
    const m = find.matcher();
    const rows = hist.commits.filter((c) => m.test(`${c.message} ${c.sha.slice(0, 7)}`)).slice(0, 4);
    commitList.replaceChildren(...rows.map((c, i) => el('div', { class: `g-st-commit${i ? '' : ' is-new'}`, role: 'listitem' },
      el('span', { class: 'g-st-cdot', 'aria-hidden': 'true' }),
      el('div', { class: 'g-st-ctext' }, el('div', { class: 'g-st-cmsg', text: c.message, title: c.message }), el('div', { class: 'g-st-cap', text: `${ago(c.when)}, ${c.files} file${c.files === 1 ? '' : 's'}` })),
      el('span', { class: 'g-st-sha', text: c.sha.slice(0, 7) }))));
    if (!rows.length) commitList.append(el('p', { class: 'g-st-empty', text: hist.commits.length ? 'No commit matches this search.' : 'No history yet. The first commit is made at the next safe point.' }));
    repoState.textContent = hist.commits[0] ? `Committed ${ago(hist.commits[0].when).replace(/^Yesterday$/, 'yesterday')}, ${hist.total} in all` : 'No commits yet';
  }
  function drawBackup() {
    const b = ui.prefs().profileBackup || { on: false, host: 'github', secrets: false };
    backupSw.checked = b.on;
    hostSel.value = b.host;
    hostSel.disabled = !b.on;
    secretSw.checked = b.secrets;
    secretSw.disabled = !b.on;
    const n = info ? info.profile.secrets.length : 0;
    const which = info ? info.profile.secrets.map((s) => s.holds).join(', ') : '';
    const warn = tried && b.host !== 'local';
    rec.classList.toggle('is-warn', warn);
    rec.replaceChildren(Kit.icon('shield', 18), el('span', { text: !b.on
      ? `History stays on this computer only. ${n} secret file${n === 1 ? '' : 's'} ${n === 1 ? 'is' : 'are'} present${which ? ` (${which})` : ''} and ${n === 1 ? 'is' : 'are'} committed locally as ${n === 1 ? 'it sits' : 'they sit'} on disk.`
      : warn ? 'Secret files cannot be pushed to that host from here. To back them up, choose a local Git server on this network.'
        : b.host === 'local' ? (b.secrets ? 'Secret files will go to your local Git server only, on this network. You chose this; turn it off at any time. Pushing itself is not built yet, so nothing leaves this computer today.' : 'Local Git server chosen. Secret files stay out unless you turn on Include secret files. Pushing itself is not built yet, so nothing leaves this computer today.')
          : `Secret files stay out of every push. Pushing and its sign-in are not built yet, so nothing leaves this computer today; your choice is kept for when they are.` }));
  }
  async function saveBackup(change) {
    const b = { ...(ui.prefs().profileBackup || { on: false, host: 'github', secrets: false }), ...change };
    if (b.secrets && b.host !== 'local') { b.secrets = false; tried = true; } else if ('host' in change || 'on' in change) tried = false;
    const r = await ui.setPref('profileBackup', b);
    if (r && r.ok === false) Kit.toast(r.error || 'The backup choice was not saved.', { error: true });
    drawBackup();
  }

  const aside = el('aside', { class: 'g-glass g-st-aside', dataset: { g: 'panel-r' }, 'aria-label': 'Profile history' },
    el('div', { class: 'g-st-asidehead' }, el('span', { class: 'g-st-acc' }, Kit.icon('history', 22)), el('h2', { text: 'Profile history' }), el('span', { class: 'g-st-okdot', 'aria-hidden': 'true' }), repoState),
    el('p', { class: 'g-st-lead', text: 'The profile folder is a Git repository. Settled changes are committed at safe points in the background; nothing waits for it.' }),
    find.el, commitList,
    el('div', { class: 'g-st-left' }, el('span', { class: 'g-lbl', text: 'Left out by .gitignore' }), leftOut),
    el('div', { class: 'g-st-grow' }),
    el('label', { class: 'g-st-swrow' }, el('b', { text: 'Back up to a private remote' }), el('span', { class: 'g-switch' }, backupSw, el('span'))),
    hostSel,
    el('label', { class: 'g-st-swrow' }, el('div', {}, el('b', { text: 'Include secret files' }), el('div', { class: 'g-st-cap', text: 'Access codes and the cloud sign-in. Off for every push by default.' })), el('span', { class: 'g-switch' }, secretSw, el('span'))),
    rec);

  const sizeChip = el('span', { class: 'g-chip' });
  const lostNote = el('p', { class: 'g-st-lost', hidden: true });
  root.append(
    el('section', { class: 'g-card g-st-head', dataset: { g: 'card' } },
      el('span', { class: 'g-st-acc' }, Kit.icon('disk', 30)),
      el('div', { class: 'g-st-headtext' }, el('h1', { text: 'Where your data lives' }),
        el('p', { text: 'A new folder is checked first. Nothing moves until you confirm, and the old folder stays until the move is verified.' }), lostNote),
      sizeChip),
    el('div', { class: 'g-st-body' }, el('div', { class: 'g-st-cards' }, cards.profile.node, cards.save.node), aside));
  Kit.enhance(root);

  async function refresh() {
    const [i, h] = await Promise.all([api.storage.info(), api.storage.history()]);
    info = i;
    hist = h.ok ? h : hist;
    sizeChip.textContent = `Profile ${info.profile.size}, ${info.profile.files.toLocaleString()} files`;
    lostNote.hidden = !info.profile.lost;
    lostNote.textContent = info.profile.lost ? `The profile folder ${info.profile.lost} could not be found when the app started, so the default folder is in use.` : '';
    leftOut.replaceChildren(...info.profile.leftOut.slice(0, 7).map((n) => el('span', { class: 'g-chip', text: n })),
      ...(info.profile.leftOut.length > 7 ? [el('span', { class: 'g-chip', text: `${info.profile.leftOut.length - 7} more` })] : []));
    for (const kind of ['profile', 'save']) {
      const c = cards[kind];
      if (typed[kind] === null) c.input.value = kind === 'profile' ? info.profile.dir : info.save.dir;
    }
    drawHistory();
    drawBackup();
    await Promise.all([check('profile'), cards.save.input.value ? check('save') : Promise.resolve(resetTo('save'))]);
  }

  ui.onShow('storage', () => { refresh(); });
  ui.onPrefs && ui.onPrefs(() => { if (info) drawBackup(); });
  ui.storagePage = { refresh, check: (kind, value) => { cards[kind].input.value = value; typed[kind] = value; return check(kind); }, openMove, state: () => ({ info, result, mode, hist }) };
})();

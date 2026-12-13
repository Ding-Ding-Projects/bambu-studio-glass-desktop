// Problems: every problem says what happened, what was kept and how to recover.
// Other screens report here; blocking problems can be shown as a full-screen alarm.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const Match = window.BsgMatch;
  const Problems = window.BsgProblems;
  const root = $('ws-problems');

  const list = Problems.createList();
  let sev = 'all';
  let focus = null;
  let alarmOpen = false;

  const clockSec = (t) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });

  // ---------- What each action does ----------
  // The icon each action's button carries.
  const ACTION_ICON = {
    'restore-settings': 'history', 'reset-settings': 'trash', 'go-device': 'printer', 'go-prepare': 'cube', 'go-preview': 'layers',
    'open-model': 'folder', 'open-gcode': 'folder', 'open-project': 'folder', 'check-engine': 'wrench', 'retry-plugin': 'download',
  };
  const RUN = {
    'go-prepare': () => ui.showWorkspace('prepare'),
    'go-preview': () => ui.showWorkspace('preview'),
    'go-device': (p) => { if (p.detail.printerId && ui.selectPrinter) ui.selectPrinter(p.detail.printerId); ui.showWorkspace('device'); },
    'open-model': () => ui.pickModel(),
    'open-gcode': () => ui.pickGcode(),
    'open-project': () => ui.pickProject(),
    'retry-plugin': () => { api.cloud.downloadNow(); ui.showWorkspace('device'); },
    'check-engine': async () => {
      const v = await api.engineVersion();
      ui.engine = v;
      $('engine-version').textContent = v.ok ? `Engine ${v.version}` : 'Engine not found';
      document.dispatchEvent(new CustomEvent('bsg:engine'));
      if (v.ok) { list.resolve('engine-missing', 'Fixed'); Kit.toast(`The engine is back: version ${v.version}.`); }
      else Kit.toast('The engine is still missing.', { tone: 'warn' });
    },
    'restore-settings': async (p) => {
      const r = ui.takePrefs(await api.prefs.restoreBackup());
      if (r && r.ok) { list.resolve(p.id, 'Restored from the backup'); Kit.toast('Settings restored from the backup.'); }
      else Kit.toast((r && r.error) || 'The backup could not be read.', { error: true });
    },
    'reset-settings': async (p) => {
      const yes = await Kit.confirmTwoKey({
        title: 'Discard and reset the settings?',
        body: 'Starts over with installer defaults. The unreadable file stays on disk beside the settings. Recent files and saved printers are not touched.',
        confirmLabel: 'Discard and reset',
      });
      if (!yes) return false;
      await api.prefs.reset(null);
      ui.takePrefs(await api.prefs.acknowledgeDamage());
      list.resolve(p.id, 'Reset to installer defaults');
      const go = await Kit.dialog({
        title: 'Settings reset to installer defaults',
        body: 'Every setting can be changed again in Preferences. First start opens the next time the app starts.',
        dismissValue: null,
        actions: [{ label: 'Stay here', value: null }, { label: 'Back to Prepare', value: 'prepare', kind: 'filled', cta: true }],
      });
      if (go) ui.showWorkspace(go);
      return true;
    },
  };
  async function act(p, a) {
    const fn = RUN[a.id];
    if (fn) await fn(p);
  }

  // ---------- The full-screen alarm for a blocking problem ----------
  const part = (label, text) => el('div', { class: 'g-prob-part' }, el('h3', { text: label }), el('p', { text }));
  async function showAlarm(p) {
    if (!p || alarmOpen) return;
    alarmOpen = true;
    // The choice that changes nothing comes first when the only other one is destructive.
    const safe = { label: 'Not now', value: null };
    const acts = p.actions.map((a, i) => ({ label: a.label, value: a.id, icon: ACTION_ICON[a.id], kind: a.danger ? 'tonal' : 'filled', danger: !!a.danger, cta: i === 0 && !a.danger }));
    const first = acts.filter((a) => !a.danger);
    const last = acts.filter((a) => a.danger);
    const picked = await Kit.alarm({
      title: p.title,
      body: [el('p', { class: 'g-cap', text: `Blocking, needs you. Code ${p.code}.` }), el('p', { text: p.summary }), part('What happened', p.happened), part('What was kept', p.kept)],
      actions: [...first, safe, ...last], wide: true,
    });
    alarmOpen = false;
    const a = p.actions.find((x) => x.id === picked);
    if (a) await act(p, a);
    // A destructive choice that was cancelled leaves the problem open, so the alarm comes back.
    if (a && a.danger && list.has(p.id)) showAlarm(list.get(p.id));
  }

  // ---------- Reporting, used by the other screens ----------
  let fromReport = false;
  // The notice each problem raised, taken down as soon as the problem clears, so a fixed problem never lingers on screen.
  const toasts = new Map();
  function report(kind, detail, { toast = true } = {}) {
    const p = list.report(kind, detail);
    if (toast && !p.alarm) {
      fromReport = true;
      const tone = Problems.severity(p.severity).tone;
      const old = toasts.get(p.id);
      if (old) old.remove();
      toasts.set(p.id, Kit.toast(`${p.title}. ${p.summary}`, { tone, ms: tone === 'ok' ? 7000 : 10000, action: { label: 'Details', run: () => open(p.id) } }));
      fromReport = false;
    }
    if (p.alarm) showAlarm(p);
    return p;
  }
  function resolve(kind, key, how = 'Cleared') {
    const id = Problems.idFor(kind, key);
    const t = toasts.get(id);
    if (t) { t.remove(); toasts.delete(id); }
    return list.resolve(id, how);
  }
  function open(id) {
    if (id && list.has(id)) { focus = id; sev = 'all'; search.clear(); }
    ui.showWorkspace('problems');
    render();
    const card = id && root.querySelector(`[data-problem="${CSS.escape(id)}"]`);
    if (card) card.scrollIntoView({ block: 'nearest' });
  }
  // Every notice lands in the event log too, except the ones this screen raised itself.
  Kit.onToast((n) => { if (!fromReport) list.note(n.text, n.tone, n.at); });

  // ---------- The screen ----------
  const search = Kit.search({ label: 'problems', placeholder: 'Search problems', onChange: () => render() });
  const logSearch = Kit.search({ label: 'the event log', placeholder: 'Search the log', onChange: () => renderLog() });
  const seg = el('div', { class: 'g-seg', role: 'group', 'aria-label': 'Which problems to show' });
  const count = el('span', { class: 'g-cap', 'aria-live': 'polite' });
  const cards = el('div', { class: 'g-prob-list' });
  const alarmBtn = el('button', { type: 'button', class: 'g-btn is-filled g-prob-alarmbtn', id: 'problems-alarm', onclick: () => {
    const p = (focus && list.get(focus) && list.get(focus).severity === 'blocking') ? list.get(focus) : list.list().find((x) => x.severity === 'blocking');
    showAlarm(p);
  } }, Kit.icon('warn', 18), 'Show full-screen alarm');
  const focusBox = el('div', { class: 'g-prob-focus' });
  const focusTitle = el('h2', { class: 'g-prob-ftitle' });
  const focusDot = el('i', { class: 'g-prob-fdot' });
  const logBox = el('div', { class: 'g-prob-log', role: 'log', 'aria-label': 'Event log' });
  const logCount = el('span', { class: 'g-cap', 'aria-live': 'polite' });

  function renderSeg() {
    const c = list.counts();
    seg.textContent = '';
    for (const [v, label] of [['all', 'All'], ...Problems.SEVERITIES.map((s) => [s.id, s.label])]) {
      // The chosen filter carries a check, as on the board.
      const on = v === sev;
      seg.append(el('button', { type: 'button', 'aria-pressed': String(on), dataset: { v }, onclick: () => { sev = v; render(); } },
        on ? Kit.icon('check', 15) : null, `${label} ${c[v]}`));
    }
  }

  // The icon of the place a problem comes from.
  const WHERE_ICON = { Settings: 'gear', Device: 'printer', Files: 'folder', Prepare: 'layers', Preview: 'layers', 'Bambu account': 'cloud' };
  const whereIcon = (p) => WHERE_ICON[p.where] || 'warn';

  // One problem: a row with its title, where it comes from, how bad it is and when; the one in
  // focus opens to what happened, what was kept, how to recover and what to do.
  function card(p) {
    const s = Problems.severity(p.severity);
    const open = p.id === focus;
    const row = el('div', { class: 'g-prob-row' },
      el('span', { class: `g-prob-ic is-${s.tone}` }, Kit.icon(whereIcon(p), 22), el('i', { class: 'g-prob-sevdot', 'aria-hidden': 'true' })),
      el('div', { class: 'g-prob-title' }, el('h2', { text: p.title }), el('p', { text: p.summary })),
      el('span', { class: 'g-chip g-prob-where', text: p.where }),
      el('span', { class: `g-chip is-${s.tone}`, text: s.label }),
      el('time', { class: 'g-prob-time', text: `${clock(p.at)}${p.times > 1 ? `, ${p.times} times` : ''}` }));
    const art = el('article', { class: `g-prob is-${p.severity}${open ? ' is-open' : ''}`, tabindex: '0', 'aria-current': String(open), 'aria-expanded': String(open), dataset: { problem: p.id },
      onclick: () => { if (focus !== p.id) { focus = p.id; render(); } },
      onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { focus = p.id; render(); } } }, row);
    if (!open) return art;
    const acts = el('div', { class: 'g-prob-actions' });
    p.actions.forEach((a, i) => {
      const b = el('button', { type: 'button', class: `g-btn ${a.danger ? 'is-tonal is-danger' : i === 0 ? 'is-filled' : 'is-tonal'}`, onclick: (e) => { e.stopPropagation(); act(p, a); } }, Kit.icon(ACTION_ICON[a.id] || 'arrow', 18), a.label);
      if (i === 0 && !a.danger) b.dataset.g = 'cta';
      acts.append(b);
    });
    if (p.severity === 'blocking') {
      acts.append(el('button', { type: 'button', class: 'g-btn is-tonal g-prob-iconbtn', 'aria-label': 'Show as alarm', title: 'Show as alarm', onclick: (e) => { e.stopPropagation(); showAlarm(p); } }, Kit.icon('warn', 18)));
    } else {
      acts.append(el('button', { type: 'button', class: 'g-btn is-tonal g-prob-iconbtn', 'aria-label': 'Dismiss', title: 'Dismiss', onclick: (e) => { e.stopPropagation(); list.resolve(p.id, 'Dismissed'); } }, Kit.icon('x', 18)));
    }
    art.append(el('div', { class: 'g-prob-body' },
      el('div', { class: 'g-prob-parts' }, part('What happened', p.happened), part('What was kept', p.kept), part('How to recover', p.recover)),
      el('div', { class: 'g-prob-foot' }, acts, el('span', { class: 'g-spacer' }), el('span', { class: 'g-prob-codewrap' }, el('span', { class: 'g-cap', text: 'Code' }), el('code', { class: 'g-prob-code', text: p.code })))));
    return art;
  }

  function renderFocus() {
    focusBox.textContent = '';
    const p = focus && list.get(focus);
    focusTitle.textContent = p ? p.title : 'Nothing in focus';
    focusDot.className = `g-prob-fdot is-${p ? Problems.severity(p.severity).tone : 'ok'}`;
    if (!p) {
      focusBox.append(el('div', { class: 'g-prob-stage is-calm' },
        el('span', { class: 'g-prob-orb' }, Kit.icon('shield', 44)),
        el('p', { class: 'g-cap', text: list.counts().all ? 'Pick a problem to see it here.' : 'Everything is working. Anything that goes wrong shows up here.' })));
      return;
    }
    const s = Problems.severity(p.severity);
    const copy = el('button', { type: 'button', class: 'g-btn is-text', onclick: async () => {
      const text = `${p.code}  ${p.title}\nWhat happened: ${p.happened}\nWhat was kept: ${p.kept}\nHow to recover: ${p.recover}`;
      try { await navigator.clipboard.writeText(text); Kit.toast('Copied the problem report.'); } catch { Kit.toast('The report could not be copied.', { error: true }); }
    } }, Kit.icon('copy', 18), 'Copy report');
    const fact = (k, v) => el('div', { class: 'g-prob-fact' }, el('span', { class: 'g-cap', text: k }), el('strong', { text: v }));
    focusBox.append(
      el('div', { class: `g-prob-stage is-${s.tone}` },
        el('span', { class: 'g-prob-ring' }), el('span', { class: 'g-prob-ring is-b' }),
        el('span', { class: 'g-prob-orb' }, Kit.icon(whereIcon(p), 44)),
        el('div', { class: 'g-prob-callout' }, el('strong', { text: p.where }), el('span', { text: p.summary }))),
      el('div', { class: 'g-prob-facts' },
        fact('Severity', s.label), fact('Code', p.code), fact('Times', String(p.times)),
        fact('First seen', clock(p.firstAt)), fact('Last seen', clock(p.at)), el('div', { class: 'g-prob-fact' }, copy)));
  }

  function renderLog() {
    const all = list.log();
    const m = logSearch.matcher();
    const shown = all.filter((n) => m.test(`${clock(n.at)} ${n.text}`));
    logCount.textContent = all.length ? `${Match.countText(shown.length, all.length)}.` : '';
    logBox.textContent = '';
    if (!all.length) { logBox.append(el('p', { class: 'g-cap', text: 'Nothing has happened yet in this session.' })); return; }
    if (!shown.length) { logBox.append(el('div', { class: 'g-none', text: 'No log line matches this search.' })); return; }
    for (const n of shown.slice(0, 120)) {
      logBox.append(el('div', { class: `g-prob-line is-${n.tone}` }, el('time', { text: clockSec(n.at) }), el('i', { class: 'g-prob-ldot', 'aria-hidden': 'true' }), el('span', { text: n.text })));
    }
  }

  function render() {
    renderSeg();
    const c = list.counts();
    const m = search.matcher();
    const shown = list.shown(sev, (t) => m.test(t));
    if (focus && !list.has(focus)) focus = null;
    // The first problem shown opens by itself, so the page always shows one in full.
    if ((!focus || !shown.some((p) => p.id === focus)) && shown.length) focus = shown[0].id;
    count.textContent = c.all ? Match.countText(shown.length, c.all) : '';
    alarmBtn.disabled = c.blocking === 0;
    cards.textContent = '';
    if (!c.all) {
      cards.append(el('div', { class: 'g-empty' }, el('span', { class: 'g-float' }, Kit.icon('shield', 40)),
        el('strong', { text: 'No problems' }),
        el('p', { text: 'Anything that goes wrong shows up here with what was kept and how to recover.' })));
    } else if (!shown.length) {
      cards.append(el('div', { class: 'g-empty' }, el('strong', { text: 'No problem matches' }), el('p', { text: 'Clear the search or pick All.' })));
    } else {
      for (const p of shown) cards.append(card(p));
    }
    renderFocus();
    renderLog();
    // The title bar button always says how many are open.
    const badge = $('problem-count');
    badge.textContent = String(Math.min(c.all, 99));
    badge.hidden = c.all === 0;
    const btn = $('btn-problems');
    btn.setAttribute('aria-label', c.all ? `Problems, ${c.all} open` : 'Problems, none open');
    btn.title = c.all ? `Problems: ${c.all} open` : 'Problems';
    btn.classList.toggle('is-alert', c.blocking > 0);
  }

  root.append(el('div', { class: 'g-prob-page' },
    el('header', { class: 'g-card g-prob-top', dataset: { g: 'card' } },
      el('div', { class: 'g-prob-heading' }, el('h1', { text: 'Problem states' }), el('p', { class: 'g-cap', text: 'Each one says what happened, what was kept, and how to recover.' })),
      seg, el('div', { class: 'g-prob-find' }, search.el), alarmBtn),
    el('section', { class: 'g-card g-prob-main', 'aria-label': 'Problems', dataset: { g: 'card' } }, count, cards),
    el('aside', { class: 'g-card g-prob-side', 'aria-label': 'In focus and event log', dataset: { g: 'card' } },
      el('div', { id: 'card-problem-focus', class: 'g-prob-focuscard', dataset: { lockable: 'In focus card' } },
        el('span', { class: 'g-prob-eyebrow' }, focusDot, 'In focus'), focusTitle, focusBox),
      el('div', { class: 'g-prob-logcard', id: 'card-problem-log', dataset: { lockable: 'Event log card' } },
        el('div', { class: 'g-prob-loghead' }, el('span', { class: 'g-prob-eyebrow', text: 'Event log' }), el('div', { class: 'g-prob-logfind' }, logSearch.el)),
        logBox, el('p', { class: 'g-cap' }, logCount, ' The log covers this session and is not saved.')))));

  list.onChange(() => { render(); document.dispatchEvent(new CustomEvent('bsg:problems')); });
  ui.onShow('problems', render);
  $('btn-problems').addEventListener('click', () => open(null));
  ui.addCommand({ label: 'Go to Problems', run: () => open(null) });
  ui.addCommand({ label: 'Show the blocking problem as an alarm', when: () => list.counts().blocking > 0, run: () => showAlarm(list.list()[0]) });

  ui.problems = { report, resolve, resolveKind: (kind, how = 'Cleared') => list.resolveKind(kind, how), open, counts: () => list.counts(), list: () => list.list(), showAlarm };

  // The saved settings could not be read: this is the one problem the app can start with.
  ui.ready.then(() => {
    const st = ui.prefState();
    if (st.damaged) report('settings-damaged', { hasBackup: !!st.hasBackup });
  });
  render();
})();

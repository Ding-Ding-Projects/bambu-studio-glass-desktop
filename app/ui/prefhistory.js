// The settings change history in Preferences: every change to a visible setting with what it
// was and what it became, Put back for one change, Go back to before any point, search,
// a section filter, export and clear. The list itself is kept by the main process (shell-ipc.cjs).
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const Prefs = window.BsgPrefs;
  const PH = window.BsgPrefHistory;
  if (!api.prefs || !api.prefs.history || !PH) { ui.prefHistory = null; return; }

  let list = [];
  let section = '';
  const listeners = [];
  const changed = () => { for (const fn of listeners) fn(list); };

  const rowOf = (e) => Prefs.rowFor(e.key);
  const labelOf = (e) => { const r = rowOf(e); return r ? r.label : e.key; };
  const shownText = (e, v) => PH.valueText(rowOf(e), v);
  const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  async function load() {
    try { list = PH.sanitize(await api.prefs.history(), Prefs); } catch { list = []; }
    draw();
    changed();
    return list;
  }

  const search = Kit.search({ label: 'changes', placeholder: 'Search changes', onChange: () => draw() });
  const secLabel = el('span', { text: 'All sections' });
  const secBtn = el('button', { type: 'button', class: 'g-btn is-tonal g-ch-sec', 'aria-haspopup': 'menu', title: 'Show changes from one section',
    onclick: (ev) => {
      const r = ev.currentTarget.getBoundingClientRect();
      const pick = (s) => () => { section = s; draw(); };
      Kit.menu(r.left, r.bottom + 6, [
        { label: 'All sections', icon: section ? 'grid' : 'check', run: pick('') },
        { sep: true },
        ...Prefs.CATEGORIES.map((c) => ({ label: c.label, icon: section === c.label ? 'check' : c.icon, run: pick(c.label) })),
      ], { label: 'Show changes from' });
    } }, Kit.icon('filter', 16), secLabel);
  const exportBtn = el('button', { type: 'button', class: 'g-btn is-tonal g-ch-export', onclick: () => exportList() }, Kit.icon('download', 16), 'Export');
  const listEl = el('div', { class: 'g-ch-list', role: 'list', 'aria-label': 'Settings changes, newest first' });
  const count = el('span', { class: 'g-cap g-ch-count', 'aria-live': 'polite' });
  const clearBtn = el('button', { type: 'button', class: 'g-btn is-text g-ch-clear', onclick: () => clearAll() }, Kit.icon('trash', 16), 'Clear the history');

  const panel = el('section', { class: 'g-ch', 'aria-label': 'Settings change history' },
    el('div', { class: 'g-ch-tools' }, search.el, secBtn, exportBtn),
    count,
    listEl,
    el('div', { class: 'g-ch-foot' },
      el('p', { class: 'g-cap' }, Kit.icon('lock', 16), `The last ${PH.MAX} changes are kept on this computer. Hidden values, like sealed words, are never written here.`),
      clearBtn));

  function shownList() {
    const m = search.matcher();
    return list.map((e, i) => ({ e, i })).filter(({ e }) => (!section || PH.sectionOf(Prefs, e.key) === section)
      && (m.empty || m.error || m.test(`${PH.describe(Prefs, e)} ${PH.timeText(e.t)} ${PH.dayLabel(e.t)}`)));
  }

  function draw() {
    secLabel.textContent = section || 'All sections';
    secBtn.classList.toggle('is-on', !!section);
    const items = shownList();
    exportBtn.disabled = !list.length;
    clearBtn.disabled = !list.length;
    count.textContent = !list.length ? '' : items.length === list.length ? `${list.length} ${list.length === 1 ? 'change' : 'changes'} kept.` : `${items.length} of ${list.length} changes shown.`;
    listEl.textContent = '';
    if (!list.length) {
      listEl.append(el('div', { class: 'g-empty g-ch-none' }, Kit.icon('history', 36),
        el('p', { text: 'No changes yet.' }), el('p', { class: 'g-cap', text: 'Each time a setting changes, it shows here with what it was and when.' })));
      return;
    }
    if (!items.length) {
      listEl.append(el('div', { class: 'g-empty g-ch-none' }, Kit.icon('search', 36), el('p', { text: 'No change matches.' })));
      return;
    }
    const now = Date.now();
    let day = '';
    let group = null;
    items.forEach(({ e, i }, n) => {
      const d = PH.dayLabel(e.t, now);
      if (d !== day) {
        day = d;
        group = el('div', { class: 'g-ch-group', role: 'listitem' }, el('h3', { class: 'g-ch-day', text: d }), el('div', { class: 'g-ch-rows', role: 'list' }));
        listEl.append(group);
      }
      group.lastChild.append(row(e, i, n));
    });
  }

  function row(e, i, n) {
    const current = ui.prefs()[e.key];
    const isBack = sameValue(current, e.from);
    return el('div', { class: `g-ch-row${i === 0 ? ' is-newest' : ''}`, role: 'listitem', tabindex: '0', style: { '--i': String(Math.min(n, 12)) },
      'aria-label': `${PH.timeText(e.t)}, ${labelOf(e)}: ${shownText(e, e.from)} to ${shownText(e, e.to)}`,
      'aria-keyshortcuts': 'Control+C Shift+F10',
      oncontextmenu: (ev) => { ev.preventDefault(); const r = ev.currentTarget.getBoundingClientRect(); rowMenu(e, i, ev.clientX || r.left + 40, ev.clientY || r.bottom); },
      onkeydown: (ev) => {
        if (ev.target !== ev.currentTarget) return;
        if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'c') { ev.preventDefault(); copyOne(e); }
        else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          const all = [...listEl.querySelectorAll('.g-ch-row')];
          const k = all.indexOf(ev.currentTarget) + (ev.key === 'ArrowDown' ? 1 : -1);
          if (all[k]) all[k].focus();
        }
      } },
      el('span', { class: 'g-ch-time', text: PH.timeText(e.t) }),
      el('div', { class: 'g-ch-what' }, el('b', { text: labelOf(e) }), el('small', { text: PH.sectionOf(Prefs, e.key) })),
      el('span', { class: 'g-ch-vals' },
        el('s', { class: 'g-ch-was', text: shownText(e, e.from) }),
        el('span', { class: 'g-ch-to', 'aria-hidden': 'true' }, Kit.icon('arrow', 16)),
        el('span', { class: 'g-ch-now', text: shownText(e, e.to) })),
      el('button', { type: 'button', class: 'g-btn is-tonal g-ch-back', disabled: isBack,
        title: isBack ? `${labelOf(e)} is already ${shownText(e, e.from)}` : `Set ${labelOf(e)} back to ${shownText(e, e.from)}`,
        onclick: () => putBack(e) }, Kit.icon('undo', 16), isBack ? 'Already back' : 'Put back'));
  }

  function rowMenu(e, i, x, y) {
    const isBack = sameValue(ui.prefs()[e.key], e.from);
    const cat = Prefs.CATEGORIES.find((c) => c.rows.some((r) => r.key === e.key));
    Kit.menu(x, y, [
      { label: 'Put back this change', icon: 'undo', disabled: isBack, run: () => putBack(e) },
      { label: `Go back to before ${PH.timeText(e.t)}`, icon: 'history', run: () => goBack(i) },
      { label: 'Copy the change', icon: 'copy', key: 'Ctrl+C', run: () => copyOne(e) },
      { sep: true },
      { label: 'Show the setting', icon: 'arrow', disabled: !cat, run: () => ui.showWorkspace('preferences', { category: cat.id }) },
    ], { label: labelOf(e) });
  }

  async function putBack(e) {
    const r = await ui.setPref(e.key, e.from);
    if (r && r.ok !== false) Kit.toast(`${labelOf(e)} is ${shownText(e, e.from)} again.`);
    await load();
  }

  async function goBack(i) {
    const e = list[i];
    const now = ui.prefs();
    const steps = PH.backTo(list, i).filter((s) => !sameValue(now[s.key], s.value));
    if (!steps.length) { Kit.toast(`Every setting is already as it was before ${PH.timeText(e.t)}.`); return; }
    const body = el('div', { class: 'g-ch-goback' },
      el('p', { text: `${steps.length} ${steps.length === 1 ? 'setting changes' : 'settings change'} back to how ${steps.length === 1 ? 'it was' : 'they were'} before ${PH.dayLabel(e.t).toLowerCase() === 'today' ? '' : PH.dayLabel(e.t) + ', '}${PH.timeText(e.t)}. Each one is kept in the history, so this can be undone too.` }),
      el('ul', { class: 'g-ch-steps' }, steps.map((s) => {
        const x = { key: s.key };
        return el('li', {}, el('b', { text: labelOf(x) }),
          el('span', { class: 'g-ch-vals' }, el('s', { class: 'g-ch-was', text: shownText(x, now[s.key]) }),
            el('span', { class: 'g-ch-to', 'aria-hidden': 'true' }, Kit.icon('arrow', 16)), el('span', { class: 'g-ch-now', text: shownText(x, s.value) })));
      })));
    const ok = await Kit.confirm({ title: `Back to ${PH.timeText(e.t)}`, body, confirmLabel: `Go back to before ${PH.timeText(e.t)}` });
    if (!ok) return;
    let failed = 0;
    for (const s of steps) { const r = await ui.setPref(s.key, s.value); if (!r || r.ok === false) failed += 1; }
    Kit.toast(failed ? `${steps.length - failed} of ${steps.length} settings went back.` : `Settings are back to before ${PH.timeText(e.t)}.`, failed ? { error: true } : undefined);
    await load();
  }

  function copyOne(e) {
    const text = `${PH.timeText(e.t)} ${PH.describe(Prefs, e)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => Kit.toast('Change copied.'), () => Kit.toast('Could not copy the change.', { error: true }));
    }
  }

  const csvCell = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  function exportList() {
    const items = shownList();
    if (!items.length) return;
    const lines = [['Time', 'Setting', 'Section', 'Was', 'Now'].join(',')];
    for (const { e } of items) {
      const d = new Date(e.t);
      const when = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${PH.timeText(e.t)}`;
      lines.push([when, labelOf(e), PH.sectionOf(Prefs, e.key), shownText(e, e.from), shownText(e, e.to)].map(csvCell).join(','));
    }
    const url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }));
    const a = el('a', { href: url, download: 'settings-changes.csv' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    Kit.toast(`${items.length} ${items.length === 1 ? 'change' : 'changes'} exported.`);
  }

  async function clearAll() {
    const ok = await Kit.confirm({ title: 'Clear the change history?', body: `All ${list.length} kept changes are removed from this computer. Your settings stay as they are.`, confirmLabel: 'Clear the history', danger: true });
    if (!ok) return;
    try { await api.prefs.clearHistory(); } catch { /* the list is read again below */ }
    Kit.toast('The change history is clear.');
    await load();
  }

  ui.prefHistory = {
    el: panel,
    load,
    list: () => list.slice(),
    count: () => list.length,
    onChange: (fn) => listeners.push(fn),
    focusSearch: () => search.focus(),
  };
  ui.addCommand && ui.addCommand({ label: 'Settings change history', icon: 'history', run: () => ui.showWorkspace('preferences', { category: 'history' }) });
  ui.onPrefs(() => { load(); });
  load();
})();

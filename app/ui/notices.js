// The Notices page: every notice the app showed, kept on this computer (also after a restart),
// newest first and grouped by day, with search, a Problems, Warnings or Done filter, Mark all read
// and Clear all. Select ticks notices to mark read, export or remove together (with Undo), and
// Export list saves the notices shown. A notice that had a button keeps it for as long as the window stays open.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const N = window.BsgNotices;
  const root = document.getElementById('ws-notices');
  if (!root || !N) return;
  root.classList.add('g-nt');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const KEY = 'bsg.notices';
  const runs = new Map(); // notice id to its button's action, for this window only

  const st = { list: N.parse(localStorage.getItem(KEY)), show: 'all', selecting: false, sel: new Set() };
  const listeners = [];
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(st.list)); } catch { /* kept for this window only */ } }, 150);
    for (const fn of listeners) fn(N.counts(st.list));
  }

  Kit.onToast((t) => {
    const r = N.add(st.list, { text: t.text, tone: t.tone, at: t.at, action: t.action ? t.action.label : '' });
    st.list = r.list;
    if (t.action && typeof t.action.run === 'function') runs.set(r.notice.id, t.action);
    save();
    if (!root.hidden) draw();
  });

  // ---------- Head ----------
  const markBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => markAll() }, Kit.icon('check', 18), 'Mark all read');
  const clearBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => clearAll() }, Kit.icon('trash', 18), 'Clear all');
  const selectBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'nt-select', 'aria-pressed': 'false', onclick: () => setSelecting(!st.selecting) }, Kit.icon('check', 18), el('span', { text: 'Select' }));
  const exportBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'nt-export', 'aria-haspopup': 'menu', onclick: (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const n = chosen().length;
    const what = `${n} ${n === 1 ? 'notice' : 'notices'}`;
    Kit.menu(r.left, r.bottom + 6, [
      { label: `Save ${what} as CSV`, icon: 'download', run: () => exportAs('csv') },
      { label: `Save ${what} as JSON`, icon: 'download', run: () => exportAs('json') },
    ], { label: 'Export list' });
  } }, Kit.icon('download', 18), 'Export list');
  const head = el('header', { class: 'g-nt-head' },
    el('div', { class: 'g-nt-titles' }, el('span', { class: 'g-eyebrow', text: 'Notices' }), el('h1', { class: 'g-hero', text: 'Notices' }),
      el('p', { class: 'g-cap', text: 'Every notice the app showed is kept here on this computer, newest first, also after a restart. Search them, show only problems, and act on a notice again where it had a button. Select ticks notices to mark read, export or remove together; Export list saves every notice shown.' })),
    el('div', { class: 'g-nt-acts' }, selectBtn, markBtn, exportBtn, clearBtn));

  // ---------- Side: at a glance and the filter ----------
  const statEl = (label) => { const b = el('b', { class: 'g-nt-num', text: '0' }); return { b, el: el('div', { class: 'g-nt-stat' }, el('span', { class: 'g-eyebrow', text: label }), b) }; };
  const sKept = statEl('Kept'), sUnread = statEl('Not read'), sDanger = statEl('Problems'), sToday = statEl('Today');
  const glance = el('section', { class: 'g-glass g-nt-card', dataset: { g: 'card' }, style: { animationDelay: '.05s' } },
    el('h3', { class: 'g-nt-ch' }, el('span', { class: 'g-nt-cic' }, Kit.icon('bell', 18)), 'At a glance'),
    el('div', { class: 'g-nt-stats' }, sKept.el, sUnread.el, sDanger.el, sToday.el));
  const segBtns = N.SHOW.map((s) => el('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { st.show = s.id; draw(); } }, s.label));
  const showCard = el('section', { class: 'g-glass g-nt-card', dataset: { g: 'card' }, style: { animationDelay: '.12s' } },
    el('h3', { class: 'g-nt-ch' }, el('span', { class: 'g-nt-cic' }, Kit.icon('filter', 18)), 'Show'),
    el('div', { class: 'g-seg g-nt-seg', role: 'group', 'aria-label': 'Show' }, segBtns),
    el('p', { class: 'g-cap', text: `Up to ${N.MAX} notices are kept. The oldest go first.` }));

  // ---------- The list ----------
  const find = Kit.search({ label: 'Search notices', placeholder: 'Search notices', onChange: () => drawList() });
  const listBox = el('div', { class: 'g-nt-list', role: 'list', 'aria-label': 'Notices' });
  const count = el('p', { class: 'g-cap g-nt-count', role: 'status' });
  const selCount = el('span', { class: 'g-ph-selcount', 'aria-hidden': 'true' });
  const selText = el('b', { class: 'g-ph-seltext', 'aria-live': 'polite' });
  const selAll = el('button', { type: 'button', class: 'g-btn is-text is-small', id: 'nt-sel-all', onclick: () => { for (const n of shown()) st.sel.add(n.id); drawList(); } }, Kit.icon('check', 16), el('span'));
  const selClear = el('button', { type: 'button', class: 'g-btn is-text is-small', id: 'nt-sel-clear', onclick: () => { st.sel.clear(); drawList(); } }, Kit.icon('x', 16), 'Clear');
  const selRead = el('button', { type: 'button', class: 'g-btn is-tonal is-small', id: 'nt-sel-read', onclick: () => markChosen() }, Kit.icon('check', 16), 'Mark read');
  const selExport = el('button', { type: 'button', class: 'g-btn is-tonal is-small', id: 'nt-sel-export', 'aria-haspopup': 'menu', onclick: (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    Kit.menu(r.left, r.bottom + 6, [
      { label: 'Save as CSV', icon: 'download', run: () => exportAs('csv') },
      { label: 'Save as JSON', icon: 'download', run: () => exportAs('json') },
    ], { label: 'Export the ticked notices' });
  } }, Kit.icon('download', 16), 'Export');
  const selRemove = el('button', { type: 'button', class: 'g-btn is-text is-small is-danger', id: 'nt-sel-remove', onclick: () => removeChosen() }, Kit.icon('trash', 16), el('span'));
  const selBar = el('div', { class: 'g-ph-selbar g-nt-selbar', id: 'nt-selbar', role: 'toolbar', 'aria-label': 'Selected notices', hidden: true },
    selCount, selText, el('span', { class: 'g-spacer' }), selAll, selClear, selRead, selExport, selRemove);
  const main = el('section', { class: 'g-glass g-nt-card g-nt-main', dataset: { g: 'card' }, style: { animationDelay: '.18s' } }, find.el, count, selBar, listBox);

  root.append(head, el('div', { class: 'g-nt-grid' }, el('div', { class: 'g-nt-side' }, glance, showCard), main));

  const TONE = { ok: { icon: 'check', name: 'Done' }, warn: { icon: 'warn', name: 'Warning' }, danger: { icon: 'warn', name: 'Problem' } };
  function row(n, i) {
    const run = runs.get(n.id);
    const picked = st.selecting && st.sel.has(n.id);
    const r = el('div', { class: `g-nt-row is-${n.tone}${n.read ? '' : ' is-unread'}${picked ? ' is-picked' : ''}`, role: 'listitem', tabindex: '0', dataset: { id: n.id }, style: { '--i': String(Math.min(i, 12)) },
      'aria-keyshortcuts': 'Delete Control+C Shift+F10',
      onclick: st.selecting ? (ev) => { if (!ev.target.closest('button, input')) pick(n.id, !st.sel.has(n.id)); } : null,
      oncontextmenu: (ev) => { ev.preventDefault(); rowMenu(n, ev.clientX || ev.currentTarget.getBoundingClientRect().left + 40, ev.clientY || ev.currentTarget.getBoundingClientRect().bottom); },
      onkeydown: (ev) => {
        if (ev.target !== ev.currentTarget) return;
        if (ev.key === 'Delete') { ev.preventDefault(); removeOne(n); }
        else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'c') { ev.preventDefault(); copyText(n); }
      } },
      st.selecting ? el('input', { type: 'checkbox', class: 'g-ph-tick', checked: picked, 'aria-label': `Select: ${n.text}`, onchange: (ev) => pick(n.id, ev.target.checked) }) : null,
      el('span', { class: 'g-nt-tic', title: TONE[n.tone].name }, Kit.icon(TONE[n.tone].icon, 16)),
      el('div', { class: 'g-nt-text' }, el('b', { text: n.text }), el('small', { text: `${TONE[n.tone].name}, ${N.time(n.at)}` })),
      run ? el('button', { type: 'button', class: 'g-btn is-tonal g-nt-act', onclick: () => { n.read = true; save(); run.run(); } }, Kit.icon(run.icon || 'arrow', 16), run.label) : null,
      n.read ? null : el('button', { type: 'button', class: 'g-nt-dot', 'aria-label': `Mark read: ${n.text}`, title: 'Mark read', onclick: () => { n.read = true; save(); draw(); } }));
    return r;
  }
  function shown() {
    const m = find.matcher();
    return N.filter(st.list, st.show, m.error ? null : (t) => m.test(t));
  }
  // Ticked notices still in the list; without a selection, every notice shown.
  function chosen() {
    if (!st.selecting || !st.sel.size) return shown();
    return st.list.filter((n) => st.sel.has(n.id));
  }
  function pick(id, on) { if (on) st.sel.add(id); else st.sel.delete(id); drawList(); }
  function setSelecting(on) {
    st.selecting = on;
    if (!on) st.sel.clear();
    selectBtn.setAttribute('aria-pressed', String(on));
    selectBtn.lastChild.textContent = on ? 'Done selecting' : 'Select';
    selectBtn.classList.toggle('is-on', on);
    drawList();
  }
  function drawSel(rows) {
    const have = new Set(st.list.map((n) => n.id));
    for (const id of [...st.sel]) if (!have.has(id)) st.sel.delete(id);
    selBar.hidden = !st.selecting;
    const k = st.sel.size;
    selCount.textContent = String(k);
    selCount.classList.remove('is-bump'); void selCount.offsetWidth; selCount.classList.add('is-bump');
    selText.textContent = k ? `${k} selected` : 'Tick notices to act on them';
    selAll.lastChild.textContent = `All ${rows.length}`;
    selAll.disabled = !rows.length || rows.every((n) => st.sel.has(n.id));
    selClear.disabled = !k;
    for (const b of [selExport, selRemove]) b.disabled = !k;
    selRead.disabled = !k || st.list.every((n) => !st.sel.has(n.id) || n.read);
    selRemove.lastChild.textContent = k ? `Remove ${k}` : 'Remove';
    const c = chosen().length;
    exportBtn.disabled = !c;
    exportBtn.title = c ? `Save ${c} ${c === 1 ? 'notice' : 'notices'} as a file` : 'Nothing to export';
  }
  // Right-click (or the Menu key, or Shift+F10) on a notice: that notice's own actions.
  function rowMenu(n, x, y) {
    const run = runs.get(n.id);
    const items = [];
    if (run) items.push({ label: run.label, icon: run.icon || 'arrow', run: () => { n.read = true; save(); run.run(); } });
    items.push(n.read
      ? { label: 'Mark not read', icon: 'bell', run: () => { n.read = false; save(); draw(); } }
      : { label: 'Mark read', icon: 'check', run: () => { n.read = true; save(); draw(); } });
    items.push({ label: 'Copy the text', icon: 'copy', key: 'Ctrl+C', run: () => copyText(n) });
    items.push({ label: st.selecting && st.sel.has(n.id) ? 'Untick' : 'Select', icon: 'check', run: () => { if (!st.selecting) setSelecting(true); pick(n.id, !st.sel.has(n.id)); } });
    items.push({ sep: true });
    items.push({ label: 'Remove', icon: 'trash', key: 'Delete', danger: true, run: () => removeOne(n) });
    Kit.menu(x, y, items, { label: 'This notice' });
  }
  async function copyText(n) {
    try { await navigator.clipboard.writeText(n.text); Kit.toast('Notice text copied.'); } catch { Kit.toast('The clipboard could not be reached.', { error: true }); }
  }
  // One notice goes straight away, with Undo; many ask first.
  function removeOne(n) {
    const r = N.removeMany(st.list, [n.id]);
    if (!r.removed.length) return;
    const a = runs.get(n.id);
    st.list = r.list; st.sel.delete(n.id); runs.delete(n.id);
    save(); draw();
    Kit.toast('The notice was removed.', { ms: 8000, action: { label: 'Undo', icon: 'undo', run: () => {
      st.list = N.restore(st.list, r.removed).list;
      if (a) runs.set(n.id, a);
      save(); if (!root.hidden) draw();
    } } });
  }
  function markChosen() {
    for (const n of st.list) if (st.sel.has(n.id)) n.read = true;
    save(); draw();
  }
  function exportAs(kind) {
    const list = chosen();
    if (!list.length) return;
    const text = kind === 'json' ? N.toJson(list) : N.toCsv(list);
    const name = N.fileName(kind);
    const url = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/csv' }));
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    ui.notices.lastExport = { kind, name, count: list.length, text };
    Kit.toast(`Saved ${list.length} ${list.length === 1 ? 'notice' : 'notices'} as ${name}.`);
  }
  async function removeChosen() {
    const ids = [...st.sel];
    if (!ids.length) return;
    const ok = await Kit.confirm({ title: `Remove ${ids.length} ${ids.length === 1 ? 'notice' : 'notices'}?`,
      body: 'Only this list changes. You can undo it from the notice that follows.', confirmLabel: `Remove ${ids.length}`, danger: true });
    if (!ok) return;
    const r = N.removeMany(st.list, ids);
    st.list = r.list; st.sel.clear();
    const gone = r.removed, kept = new Map(gone.map((n) => [n.id, runs.get(n.id)]));
    for (const n of gone) runs.delete(n.id);
    save(); draw();
    Kit.toast(`${gone.length} ${gone.length === 1 ? 'notice was' : 'notices were'} removed.`, { ms: 9000, action: { label: 'Undo', icon: 'undo', run: () => {
      const b = N.restore(st.list, gone);
      st.list = b.list;
      for (const [id, a] of kept) if (a) runs.set(id, a);
      save(); if (!root.hidden) draw();
    } } });
  }
  function drawList() {
    const shownNow = shown();
    const g = N.groups(shownNow);
    listBox.classList.toggle('is-selecting', st.selecting);
    listBox.replaceChildren(...(shownNow.length
      ? g.map((d) => [el('span', { class: 'g-eyebrow g-nt-day', role: 'presentation', text: d.name }), d.items.map(row)])
      : [el('div', { class: 'g-nt-empty' }, Kit.icon('bell', 30), el('b', { text: st.list.length ? 'No notice matches.' : 'No notices yet.' }),
        el('span', { class: 'g-cap', text: st.list.length ? 'Clear the search or show All.' : 'Notices show here as the app tells you things.' }))]).flat(2));
    count.textContent = shownNow.length === st.list.length ? `${st.list.length} kept` : `${shownNow.length} of ${st.list.length} shown`;
    drawSel(shownNow);
  }
  function draw() {
    const c = N.counts(st.list);
    sKept.b.textContent = String(c.all); sUnread.b.textContent = String(c.unread); sDanger.b.textContent = String(c.danger); sToday.b.textContent = String(c.today);
    segBtns.forEach((b, i) => { const on = N.SHOW[i].id === st.show; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('is-on', on); });
    markBtn.disabled = c.unread === 0;
    clearBtn.disabled = c.all === 0;
    drawList();
  }
  function markAll() { for (const n of st.list) n.read = true; save(); draw(); }
  async function clearAll() {
    const n = st.list.length;
    const ok = await Kit.dialog({ title: 'Clear every notice?', body: `All ${n} notices kept on this computer go. New notices are kept again from now.`,
      actions: [{ label: 'Keep them', value: false }, { label: `Clear ${n} notices`, value: true, kind: 'filled', danger: true }] });
    if (!ok) return;
    st.list = []; runs.clear(); st.sel.clear(); save(); draw();
  }

  ui.onShow('notices', () => draw());
  ui.addCommand({ label: 'Notices', run: () => ui.showWorkspace('notices') });
  ui.notices = {
    open: () => ui.showWorkspace('notices'),
    counts: () => N.counts(st.list),
    recent: (k = 12) => st.list.slice(0, k).map((n) => ({ ...n, hasAction: runs.has(n.id) })),
    run: (id) => { const a = runs.get(id); if (a) a.run(); },
    markRead: (id) => { const n = st.list.find((x) => x.id === id); if (n) { n.read = true; save(); } },
    markAll, show: (id) => { st.show = id; draw(); },
    search: (t) => { find.input.value = t; find.input.dispatchEvent(new Event('input')); },
    onChange: (fn) => listeners.push(fn),
    seed: (list) => { st.list = list.map((x) => ({ ...x })); save(); draw(); },
    remember: (id, action) => runs.set(id, action),
    select: (on) => setSelecting(!!on),
    pick: (ids) => { for (const id of ids) st.sel.add(id); drawList(); },
    exportAs, rowMenu: (id, x = 400, y = 300) => { const n = st.list.find((v) => v.id === id); if (n) rowMenu(n, x, y); },
    state: () => ({ selecting: st.selecting, selected: [...st.sel], shown: shown().length }),
  };
  draw();
})();

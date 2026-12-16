// The Print history page: every print a connected printer reported, with three sections that fold
// away (search, filters and statistics) and a list that tells you when a folded filter narrows it.
// Which sections are open, the filters and the sort are kept on this computer.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const H = window.BsgPrintHistory;
  const el = Kit.el;
  const api = window.bsg.history;
  const root = document.getElementById('ws-prints');
  const KEY = 'bsg.printHistory.view';

  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
  const saved = read();
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 40) : []);
  const st = {
    entries: [], page: 1,
    open: { search: saved.open ? saved.open.search !== false : true, filters: !!(saved.open && saved.open.filters), stats: !!(saved.open && saved.open.stats) },
    f: { printers: list(saved.printers), inks: list(saved.inks), results: list(saved.results), date: H.DATES.some((d) => d.id === saved.date) ? saved.date : 'any' },
    sort: H.SORTS.some((s) => s.id === saved.sort) ? saved.sort : 'newest',
    selecting: false, sel: new Set(),
  };
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ open: st.open, ...st.f, sort: st.sort })); } catch { /* the view just is not remembered */ } };
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  function when(t) {
    if (!t) return '';
    const d = new Date(t), now = new Date();
    const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
    if (days === 0) return `Today ${clock(t)}`;
    if (days === 1) return `Yesterday ${clock(t)}`;
    if (days < 7) return `${d.toLocaleDateString([], { weekday: 'short' })} ${clock(t)}`;
    return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${clock(t)}`;
  }

  // ---------- A section that folds away ----------
  function section(id, icon, name, body, { extra } = {}) {
    const sub = el('span', { class: 'g-cap g-ph-sub' });
    const chev = el('span', { class: 'g-ph-chev' }, Kit.icon('chev', 20));
    const head = el('button', { type: 'button', class: 'g-ph-head', 'aria-expanded': 'false', 'aria-controls': `ph-${id}`, onclick: () => toggle(id) },
      el('span', { class: 'g-ph-tile' }, Kit.icon(icon, 20)), el('span', { class: 'g-grow' }, el('b', { text: name }), sub), chev);
    const wrap = el('div', { id: `ph-${id}`, class: 'g-ph-body', role: 'region', 'aria-label': name }, body);
    const card = el('section', { class: 'g-glass g-ph-sec', dataset: { g: 'panel', sec: id } }, el('div', { class: 'g-ph-top' }, head, extra || null), wrap);
    return { card, head, sub, wrap };
  }
  function toggle(id, open = !st.open[id]) {
    st.open[id] = open;
    keep();
    draw();
    if (open && id === 'search') find.focus();
  }

  // ---------- Search ----------
  const find = Kit.search({ label: 'Search print history', placeholder: 'File, printer, Ink or result', onChange: () => { st.page = 1; drawList(); } });
  const sSearch = section('search', 'search', 'Search', find.el);

  // ---------- Filters ----------
  const chipBox = el('div', { class: 'g-ph-filters' });
  const clearBtn = el('button', { type: 'button', class: 'g-btn is-text g-ph-clear', onclick: () => clearFilters() }, Kit.icon('x', 16), 'Clear');
  const sFilters = section('filters', 'filter', 'Filters', chipBox, { extra: clearBtn });
  function chipGroup(label, values, chosen, nameOf, onPick) {
    if (!values.length) return null;
    return el('div', { class: 'g-ph-group', role: 'group', 'aria-label': label }, el('span', { class: 'g-ph-lbl', text: label }),
      el('div', { class: 'g-ph-chips' }, ...values.map((v) => {
        const on = chosen.includes(v);
        return el('button', { type: 'button', class: `g-ph-chip${on ? ' is-on' : ''}`, 'aria-pressed': String(on), onclick: () => onPick(v) }, on ? Kit.icon('check', 14) : null, nameOf(v));
      })));
  }
  const flip = (key, v) => { const a = st.f[key]; st.f[key] = a.includes(v) ? a.filter((x) => x !== v) : [...a, v]; st.page = 1; keep(); draw(); };
  function drawFilters() {
    const o = H.options(st.entries);
    // A chosen value that no print has any more stays, so it can be cleared.
    const withChosen = (all, chosen) => [...new Set([...all, ...chosen])];
    chipBox.replaceChildren(
      chipGroup('Printer', withChosen(o.printers, st.f.printers), st.f.printers, (v) => v, (v) => flip('printers', v)),
      chipGroup('Ink', withChosen(o.inks, st.f.inks), st.f.inks, (v) => v, (v) => flip('inks', v)),
      chipGroup('Result', withChosen(o.results, st.f.results), st.f.results, (v) => H.resultOf(v).label, (v) => flip('results', v)),
      el('div', { class: 'g-ph-group', role: 'group', 'aria-label': 'When' }, el('span', { class: 'g-ph-lbl', text: 'When' }),
        el('div', { class: 'g-seg g-ph-seg' }, ...H.DATES.map((d) => el('button', { type: 'button', 'aria-pressed': String(st.f.date === d.id), class: st.f.date === d.id ? 'is-on' : '',
          onclick: () => { st.f.date = d.id; st.page = 1; keep(); draw(); } }, d.label)))));
  }
  function clearFilters() { st.f = { printers: [], inks: [], results: [], date: 'any' }; st.page = 1; keep(); draw(); }

  // ---------- Statistics ----------
  const statBox = el('div', { class: 'g-ph-stats' });
  const sStats = section('stats', 'chart', 'Statistics', statBox);
  function tile(label, value, sub) { return el('div', { class: 'g-ph-tilebox' }, el('span', { class: 'g-ph-lbl', text: label }), el('b', { text: value }), sub ? el('span', { class: 'g-cap', text: sub }) : null); }
  function drawStats(rows, s) {
    const bar = el('div', { class: 'g-ph-bar', role: 'img', 'aria-label': H.RESULTS.filter((r) => s.by[r.id]).map((r) => `${s.by[r.id]} ${r.label.toLowerCase()}`).join(', ') || 'No prints' },
      ...H.RESULTS.filter((r) => s.by[r.id]).map((r) => el('i', { class: `is-${r.tone}`, style: { flexGrow: String(s.by[r.id]) }, title: `${r.label}: ${s.by[r.id]}` })));
    statBox.replaceChildren(
      el('div', { class: 'g-ph-tiles' },
        tile('Prints', String(s.count), `${s.ended} ended`),
        tile('Finished', s.rate == null ? 'None ended' : `${s.rate}%`, `${s.finished} of ${s.ended}`),
        tile('Print time', H.fmtDuration(s.seconds) || '0 h 00 m', 'Measured from the printer'),
        tile('Ink used', H.fmtGrams(s.grams) || '0 g', 'Finished prints sent from here')),
      bar,
      el('div', { class: 'g-ph-legend' }, ...H.RESULTS.filter((r) => s.by[r.id]).map((r) => el('span', {}, el('i', { class: `is-${r.tone}` }), `${r.label} ${s.by[r.id]}`))));
    void rows;
  }

  const leftNote = el('p', { class: 'g-cap g-ph-note', text: 'Statistics describe the list, so they start folded away. Which sections are open is kept for Print history and comes back after a restart.' });
  const left = el('div', { class: 'g-ph-left' }, sSearch.card, sFilters.card, sStats.card, el('div', { class: 'g-spacer' }), leftNote);

  // ---------- The list ----------
  const count = el('span', { class: 'g-cap g-ph-count', 'aria-live': 'polite' });
  const hiddenChip = el('button', { type: 'button', class: 'g-ph-hidden', onclick: () => toggle('filters', true) }, Kit.icon('filter', 16), el('span'));
  const sortSel = el('select', { 'aria-label': 'Sort prints' }, ...H.SORTS.map((s) => el('option', { value: s.id, text: s.label })));
  sortSel.value = st.sort;
  sortSel.addEventListener('change', () => { st.sort = sortSel.value; st.page = 1; keep(); drawList(); });
  const table = el('div', { class: 'g-ph-table', role: 'table', 'aria-label': 'Prints' });
  const headRow = el('div', { class: 'g-ph-row is-head', role: 'row' }, ...['File and plate', 'Printer', 'Ink', 'Time', 'Result', ''].map((t) => el('span', { role: 'columnheader', text: t })));
  const rowsBox = el('div', { class: 'g-ph-rows', role: 'rowgroup' });
  table.append(headRow, rowsBox);
  const empty = el('div', { class: 'g-ph-empty' }, Kit.icon('printer', 34), el('b'), el('span', { class: 'g-cap' }));
  const pageText = el('span', { class: 'g-cap' });
  const prev = el('button', { type: 'button', class: 'g-ibtn g-ph-pg', 'aria-label': 'Previous page', onclick: () => { st.page -= 1; drawList(); } }, Kit.icon('chev', 20));
  const next = el('button', { type: 'button', class: 'g-ibtn g-ph-pg', 'aria-label': 'Next page', onclick: () => { st.page += 1; drawList(); } }, Kit.icon('chev', 20));
  prev.firstChild.style.transform = 'rotate(90deg)';
  next.firstChild.style.transform = 'rotate(-90deg)';
  // ---------- Select many, act once, and Export list ----------
  const selectBtn = el('button', { type: 'button', class: 'g-btn is-tonal', id: 'ph-select', 'aria-pressed': 'false', onclick: () => setSelecting(!st.selecting) }, Kit.icon('check', 18), el('span', { text: 'Select' }));
  const exportBtn = el('button', { type: 'button', class: 'g-btn is-filled', id: 'ph-export', 'aria-haspopup': 'menu', onclick: (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const n = chosen().length;
    Kit.menu(r.left, r.bottom + 6, [
      { label: `Save ${n} ${n === 1 ? 'print' : 'prints'} as CSV`, icon: 'download', run: () => exportAs('csv') },
      { label: `Save ${n} ${n === 1 ? 'print' : 'prints'} as JSON`, icon: 'download', run: () => exportAs('json') },
    ], { label: 'Export list' });
  } }, Kit.icon('download', 18), 'Export list');
  const selCount = el('span', { class: 'g-ph-selcount', 'aria-hidden': 'true' });
  const selText = el('b', { class: 'g-ph-seltext', 'aria-live': 'polite' });
  const selAll = el('button', { type: 'button', class: 'g-btn is-text is-small', id: 'ph-sel-all', onclick: () => { for (const e of shown()) st.sel.add(e.id); drawList(); } }, Kit.icon('check', 16), el('span'));
  const selClear = el('button', { type: 'button', class: 'g-btn is-text is-small', id: 'ph-sel-clear', onclick: () => { st.sel.clear(); drawList(); } }, Kit.icon('x', 16), 'Clear');
  const selCsv = el('button', { type: 'button', class: 'g-btn is-tonal is-small', id: 'ph-sel-csv', onclick: () => exportAs('csv') }, Kit.icon('download', 16), 'Export CSV');
  const selJson = el('button', { type: 'button', class: 'g-btn is-tonal is-small', id: 'ph-sel-json', onclick: () => exportAs('json') }, Kit.icon('download', 16), 'Export JSON');
  const selRemove = el('button', { type: 'button', class: 'g-btn is-text is-small is-danger', id: 'ph-sel-remove', onclick: () => removeChosen() }, Kit.icon('trash', 16), el('span'));
  const selBar = el('div', { class: 'g-ph-selbar', id: 'ph-selbar', role: 'toolbar', 'aria-label': 'Selected prints', hidden: true },
    selCount, selText, el('span', { class: 'g-spacer' }), selAll, selClear, selCsv, selJson, selRemove);

  const right = el('section', { class: 'g-glass g-ph-main', dataset: { g: 'panel' } },
    el('div', { class: 'g-ph-mainhead' }, el('div', { class: 'g-grow g-ph-titles' }, el('h1', { text: 'Print history' }), count), hiddenChip, selectBtn, exportBtn, el('div', { class: 'g-ph-sort' }, sortSel)),
    selBar, table, empty, el('div', { class: 'g-spacer' }), el('div', { class: 'g-ph-foot' }, pageText, el('span', { class: 'g-spacer' }), prev, next));
  root.replaceChildren(el('div', { class: 'g-ph' }, left, right));
  Kit.dropdown(sortSel);

  function shown() {
    const m = find.matcher();
    const rows = H.filter(st.entries, { ...st.f, test: m.empty ? null : m.test });
    return H.sort(rows, st.sort);
  }
  function drawList() {
    const rows = shown();
    const n = H.conditions(st.f);
    const searching = !find.matcher().empty;
    count.textContent = `${rows.length} of ${st.entries.length} ${st.entries.length === 1 ? 'print' : 'prints'} shown${n ? `, narrowed by ${n} ${n === 1 ? 'condition' : 'conditions'}` : ''}${searching ? ', and a search' : ''}`;
    hiddenChip.hidden = !(n && !st.open.filters);
    hiddenChip.lastChild.textContent = `${n} hidden ${n === 1 ? 'filter' : 'filters'} active`;
    const pg = H.page(rows, st.page);
    st.page = pg.page;
    rowsBox.replaceChildren(...pg.rows.map((e, i) => {
      const r = H.resultOf(e.result);
      const secs = H.seconds(e);
      const sub = [when(H.when(e)), H.fmtGrams(e.grams)].filter(Boolean).join(', ');
      const on = st.sel.has(e.id);
      const tick = st.selecting ? el('span', { role: 'cell', class: 'g-ph-tickcell' },
        el('input', { type: 'checkbox', class: 'g-ph-tick', checked: on, 'aria-label': `Select ${H.title(e)}`, onclick: (ev) => { ev.stopPropagation(); pick(e.id, ev.currentTarget.checked); } })) : null;
      return el('div', { class: `g-ph-row${on ? ' is-picked' : ''}`, role: 'row', tabindex: '0', dataset: { id: e.id }, 'aria-selected': st.selecting ? String(on) : null, style: { animationDelay: `${i * 35}ms` },
        'aria-keyshortcuts': 'Delete Control+C Shift+F10',
        onclick: st.selecting ? (ev) => { if (!ev.target.closest('button,input')) pick(e.id, !st.sel.has(e.id)); } : null,
        oncontextmenu: (ev) => { ev.preventDefault(); const b = ev.currentTarget.getBoundingClientRect(); rowMenu(e, ev.clientX || b.left + 40, ev.clientY || b.bottom); },
        onkeydown: (ev) => {
          if (ev.target !== ev.currentTarget) return;
          if (ev.key === 'Delete') { ev.preventDefault(); removeEntry(e); }
          else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'c') { ev.preventDefault(); copyName(e); }
        } }, tick,
        el('span', { role: 'cell', class: 'g-ph-file' }, el('b', { text: H.title(e), title: H.title(e) }), el('small', { text: sub })),
        el('span', { role: 'cell', text: e.printer || 'A printer' }),
        el('span', { role: 'cell', class: 'g-ph-inks', title: e.inks.map((k) => k.name).join(', ') },
          ...(e.inks.length ? [el('span', { class: 'g-ph-ink' }, ...e.inks.slice(0, 4).map((k) => el('i', { style: { background: k.colour || 'var(--muted)' } })), e.inks[0].name)] : [el('span', { class: 'g-cap', text: 'Not known' })]),
          e.inks.length > 1 ? el('span', { class: 'g-cap', text: `+${e.inks.length - 1}` }) : null),
        el('span', { role: 'cell', text: secs == null ? (e.estimate ? `About ${H.fmtDuration(e.estimate)}` : 'Not started') : H.fmtDuration(secs) }),
        el('span', { role: 'cell' }, el('span', { class: `g-ph-pill is-${r.tone}`, text: r.short || r.label, title: r.label })),
        el('span', { role: 'cell' }, el('button', { type: 'button', class: 'g-ibtn g-ph-del', 'aria-label': `Remove ${H.title(e)} from the history`, title: 'Remove from the history', onclick: () => removeEntry(e) }, Kit.icon('trash', 18))));
    }));
    table.classList.toggle('is-selecting', st.selecting);
    drawSel(rows);
    const none = rows.length === 0;
    table.hidden = none;
    empty.hidden = !none;
    if (none) {
      empty.children[1].textContent = st.entries.length ? 'No print matches' : 'No prints yet';
      empty.children[2].textContent = st.entries.length ? 'Clear the filters or the search to see more.' : 'Prints show here once a printer connected on the Device page reports one, whether it was sent from here or started on the printer.';
    }
    pageText.textContent = `Page ${pg.page} of ${pg.pages}, ${H.PAGE} per page`;
    prev.disabled = pg.page <= 1;
    next.disabled = pg.page >= pg.pages;
    const s = H.stats(rows);
    sStats.sub.textContent = st.open.stats ? 'For the prints shown' : `Folded: ${s.count} ${s.count === 1 ? 'print' : 'prints'}${s.rate == null ? '' : `, ${s.rate}% finished`}`;
    if (st.open.stats) drawStats(rows, s);
  }
  // Ticked rows that are still in the list; without a selection, every print shown.
  function chosen() {
    const rows = shown();
    if (!st.selecting || !st.sel.size) return rows;
    return st.entries.filter((e) => st.sel.has(e.id));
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
    const have = new Set(st.entries.map((e) => e.id));
    for (const id of [...st.sel]) if (!have.has(id)) st.sel.delete(id);
    selBar.hidden = !st.selecting;
    const n = st.sel.size;
    selCount.textContent = String(n);
    selCount.classList.remove('is-bump'); void selCount.offsetWidth; selCount.classList.add('is-bump');
    selText.textContent = n ? `${n} selected` : 'Tick prints to act on them';
    selAll.lastChild.textContent = `All ${rows.length}`;
    selAll.disabled = !rows.length || rows.every((e) => st.sel.has(e.id));
    selClear.disabled = !n;
    for (const b of [selCsv, selJson, selRemove]) b.disabled = !n;
    selRemove.lastChild.textContent = n ? `Remove ${n}` : 'Remove';
    const c = chosen().length;
    exportBtn.disabled = !c;
    exportBtn.title = c ? `Save ${c} ${c === 1 ? 'print' : 'prints'} as a file` : 'Nothing to export';
  }
  function exportAs(kind) { exportList(chosen(), kind); }
  function exportList(list, kind) {
    if (!list.length) return;
    const text = kind === 'json' ? H.toJson(list) : H.toCsv(list);
    const name = H.fileName(kind);
    const url = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/csv' }));
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    Kit.toast(`Saved ${list.length} ${list.length === 1 ? 'print' : 'prints'} as ${name}.`);
    ui.printHistory.lastExport = { kind, name, count: list.length, text };
  }
  async function removeChosen() {
    const ids = [...st.sel];
    if (!ids.length) return;
    const ok = await Kit.confirm({ title: `Remove ${ids.length} ${ids.length === 1 ? 'print' : 'prints'} from the history?`,
      body: 'Only this list changes; the printer and your files keep theirs. You can undo it from the notice.', confirmLabel: `Remove ${ids.length}`, danger: true });
    if (!ok) return;
    const r = await api.removeMany(ids);
    if (!r || !r.ok) { Kit.toast('Those prints could not be removed.', { error: true }); return; }
    st.sel.clear();
    const gone = r.removed;
    Kit.toast(`${gone.length} ${gone.length === 1 ? 'print is' : 'prints are'} no longer in the history.`, { ms: 9000, action: { label: 'Undo', icon: 'undo', run: async () => {
      const b = await api.restore(gone);
      Kit.toast(b && b.restored ? `${b.restored} ${b.restored === 1 ? 'print is' : 'prints are'} back in the history.` : 'Those prints are already back.');
    } } });
  }

  async function removeEntry(e) {
    const r = await api.removeMany([e.id]);
    if (!r || !r.ok || !r.removed || !r.removed.length) { Kit.toast('That print could not be removed.', { error: true }); return; }
    st.sel.delete(e.id);
    const gone = r.removed;
    Kit.toast(`${H.title(e)} is no longer in the history.`, { ms: 8000, action: { label: 'Undo', icon: 'undo', run: async () => {
      const b = await api.restore(gone);
      Kit.toast(b && b.restored ? `${H.title(e)} is back in the history.` : 'That print is already back.');
    } } });
  }
  // Right-click (or the Menu key, or Shift+F10) on a print: that print's own actions.
  function rowMenu(e, x, y) {
    const file = H.title(e).replace(/, plate \d+$/, '');
    Kit.menu(x, y, [
      { label: 'Find prints of this file', icon: 'search', run: () => { find.input.value = file; find.input.dispatchEvent(new Event('input', { bubbles: true })); } },
      { label: 'Copy the file name', icon: 'copy', key: 'Ctrl+C', run: () => copyName(e) },
      { label: 'Export as CSV', icon: 'download', run: () => exportList([e], 'csv') },
      { label: st.selecting && st.sel.has(e.id) ? 'Untick' : 'Select', icon: 'check', run: () => { if (!st.selecting) setSelecting(true); pick(e.id, !st.sel.has(e.id)); } },
      { sep: true },
      { label: 'Remove from history', icon: 'trash', key: 'Delete', danger: true, run: () => removeEntry(e) },
    ], { label: 'This print' });
  }
  async function copyName(e) {
    try { await navigator.clipboard.writeText(H.title(e)); Kit.toast('File name copied.'); } catch { Kit.toast('The clipboard could not be reached.', { error: true }); }
  }

  function draw() {
    for (const [id, s] of [['search', sSearch], ['filters', sFilters], ['stats', sStats]]) {
      s.card.classList.toggle('is-open', st.open[id]);
      s.head.setAttribute('aria-expanded', String(st.open[id]));
      s.wrap.hidden = !st.open[id];
    }
    sSearch.sub.textContent = 'Plain text, or a regular expression';
    const n = H.conditions(st.f);
    sFilters.sub.textContent = st.open.filters ? 'Printer, Ink, result and when' : (H.conditions(st.f) ? `Folded, ${H.conditions(st.f)} active` : 'Folded, none active');
    sFilters.card.classList.toggle('is-active', n > 0);
    clearBtn.hidden = n === 0;
    if (st.open.filters) drawFilters();
    drawList();
  }

  async function refresh() {
    try { const r = await api.list(); st.entries = r && r.ok ? r.entries : []; } catch { st.entries = []; }
    draw();
  }
  api.onChange(() => { if (!root.hidden) refresh(); });
  ui.onShow('prints', () => refresh());
  ui.addCommand({ label: 'Print history', run: () => ui.showWorkspace('prints') });
  ui.printHistory = {
    rowMenu: (id, x = 400, y = 300) => { const e = st.entries.find((v) => v.id === id); if (e) rowMenu(e, x, y); },
    refresh, toggle, clearFilters,
    filter(f) { Object.assign(st.f, f); st.page = 1; keep(); draw(); },
    search(text) { find.input.value = text; find.input.dispatchEvent(new Event('input')); },
    sort(id) { sortSel.value = id; sortSel.dispatchEvent(new Event('change')); },
    state: () => ({ open: { ...st.open }, filters: { ...st.f }, sort: st.sort, shown: shown().length, total: st.entries.length, selecting: st.selecting, selected: [...st.sel] }),
    select(on = true) { setSelecting(on); },
    pick(ids) { for (const id of ids) st.sel.add(id); drawList(); },
    exportAs,
  };
  draw();
})();

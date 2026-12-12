// Preferences: every row comes from lib/prefs.js, shows where its value comes from,
// and takes effect as soon as it changes.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const Prefs = window.BsgPrefs;
  const Match = window.BsgMatch;
  const root = document.getElementById('ws-preferences');

  let category = 'general';
  let info = null;
  let live = [];   // update functions for the rows on screen

  const valueOf = (row) => {
    if (row.store === 'cloud') { const st = ui.cloud && ui.cloud.state(); return st ? st[row.key.slice(6)] : row.default; }
    return ui.prefs()[row.key];
  };
  const liveText = (row) => {
    if (row.live === 'plugin') return ui.cloud ? ui.cloud.pluginText() : 'Checking.';
    if (row.live === 'engine') return ui.engine ? (ui.engine.ok ? `Version ${ui.engine.version}` : 'Not found') : 'Checking.';
    if (row.live === 'folder') return info ? info.userData : '';
    if (row.live === 'version') return info ? info.version : '';
    return row.value || '';
  };
  const liveHelp = (row) => (row.live === 'engine' && ui.engine && ui.engine.path ? `${row.help} It is at ${ui.engine.path}` : row.help);

  async function save(row, value) {
    if (row.store === 'cloud') {
      if (row.key === 'cloud.region') await ui.cloud.setRegion(value); else await ui.cloud.setAuto(value);
      return { ok: true };
    }
    return ui.setPref(row.key, value);
  }

  // The icon each action row's button carries.
  const ACTION_ICON = { runFirstStart: 'play', restoreBackup: 'history', resetAll: 'undo', clearRecents: 'trash', reviewTerms: 'file', forgetPrinters: 'trash' };
  const ACTIONS = {
    async restoreBackup() {
      if (!ui.prefState().hasBackup) { ui.toast('There is no backup yet. One is made the first time a setting is saved.', { tone: 'warn' }); return; }
      const yes = await Kit.confirm({ title: 'Restore settings from the backup?', body: 'The settings go back to how they were before the last change was saved.', confirmLabel: 'Restore' });
      if (!yes) return;
      const r = ui.takePrefs(await api.prefs.restoreBackup());
      ui.toast(r.ok ? 'Settings restored from the backup.' : r.error, { error: !r.ok });
    },
    async resetAll() {
      const yes = await Kit.confirmTwoKey({ title: 'Reset every setting?', body: 'Every row in Preferences goes back to its default. Printers, recent files and the Bambu account are not touched. The current settings stay in the backup.', word: 'RESET', confirmLabel: 'Reset settings' });
      if (!yes) return;
      ui.takePrefs(await api.prefs.reset(null));
      ui.toast('Every setting is back to its default.', { action: { label: 'Undo', run: () => ACTIONS.undoReset() } });
    },
    async undoReset() {
      const r = ui.takePrefs(await api.prefs.restoreBackup());
      ui.toast(r.ok ? 'The reset was undone.' : r.error, { error: !r.ok });
    },
    async clearRecents() {
      const yes = await Kit.confirm({ title: 'Clear the recent files list?', body: 'Pinned files stay in the list. No file on this computer is deleted.', confirmLabel: 'Clear list' });
      if (!yes) return;
      await api.recents.clear();
      document.dispatchEvent(new CustomEvent('bsg:recents'));
      ui.toast('The recent files list was cleared.');
    },
    reviewTerms() { ui.cloud.showTerms(); },
    runFirstStart() { ui.firstStart.open(); },
    async forgetPrinters() {
      const n = ui.printers ? ui.printers().list.length : 0;
      if (!n) { ui.toast('There are no saved printers.', { tone: 'warn' }); return; }
      const yes = await Kit.confirmTwoKey({ title: 'Remove all saved printers?', body: `${n === 1 ? 'The saved printer and its access code are' : `All ${n} saved printers and their access codes are`} deleted from this computer. This cannot be undone.`, word: 'REMOVE', confirmLabel: 'Remove printers' });
      if (!yes) return;
      await ui.forgetPrinters();
      ui.toast('All saved printers were removed.');
    },
  };

  function control(row, perr) {
    const fail = (msg) => { perr.textContent = msg || ''; perr.hidden = !msg; };
    if (row.type === 'choice') {
      const select = el('select', { 'aria-label': row.label }, row.options.map((o) => el('option', { value: o.value, text: o.label })));
      select.value = String(valueOf(row));
      select.addEventListener('change', () => save(row, select.value));
      const wrap = el('div', {}, select);
      Kit.dropdown(select);
      return { node: wrap, set: (v) => { if (select.value !== String(v)) select.value = String(v); } };
    }
    if (row.type === 'switch') {
      const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': row.label });
      input.checked = !!valueOf(row);
      input.addEventListener('change', () => save(row, input.checked));
      return { node: el('label', { class: 'g-switch' }, input, el('span')), set: (v) => { input.checked = !!v; } };
    }
    if (row.type === 'number') {
      const input = el('input', { class: 'g-field', type: 'number', min: row.min, max: row.max, step: row.step, 'aria-label': row.label });
      input.value = String(valueOf(row));
      input.addEventListener('change', async () => {
        const r = Prefs.validate(row.key, input.value);
        if (!r.ok) { fail(r.error); return; }
        fail('');
        await save(row, r.value);
      });
      return { node: input, set: (v) => { if (document.activeElement !== input) input.value = String(v); } };
    }
    if (row.type === 'action') {
      const b = el('button', { type: 'button', class: `g-btn is-tonal${row.danger ? ' is-danger' : ''}`, onclick: () => ACTIONS[row.action]() }, Kit.icon(ACTION_ICON[row.action] || 'arrow', 18), row.button);
      return { node: b, set() {} };
    }
    const out = el('span', { class: 'g-pval', text: liveText(row) });
    return { node: out, set: () => { out.textContent = liveText(row); } };
  }

  function rowCard(row) {
    const perr = el('div', { class: 'g-perr', role: 'alert', hidden: true });
    const from = el('span');
    const reset = el('button', { type: 'button', class: 'g-btn is-text is-small', hidden: true, onclick: () => save(row, row.default) }, Kit.icon('undo', 16), 'Use the default');
    const help = el('p', { class: 'g-phelp', text: liveHelp(row) });
    const c = control(row, perr);
    const card = el('div', { class: 'g-card g-prow', dataset: { g: 'card', key: row.key } },
      el('div', {}, el('h3', { text: row.label }), help, row.default !== undefined ? el('p', { class: 'g-pfrom' }, from, reset) : null),
      c.node, perr);
    const update = () => {
      const v = valueOf(row);
      c.set(v);
      help.textContent = liveHelp(row);
      if (row.default === undefined) return;
      const text = Prefs.provenance(row, v, ui.prefs().chosenAtFirstStart);
      from.textContent = text;
      const changed = /Default was/.test(text);
      card.classList.toggle('is-changed', changed);
      reset.hidden = !changed;
    };
    update();
    live.push(update);
    return card;
  }

  // ---------- Layout ----------
  const all = Prefs.CATEGORIES.flatMap((c) => c.rows.map((r) => ({ row: r, cat: c })));
  const count = el('div', { class: 'g-count', 'aria-live': 'polite' });
  const cats = el('div', { class: 'g-col', role: 'list', style: { gap: '4px' } });
  const head = el('div', { class: 'g-phead' });
  const rows = el('div', { class: 'g-prows' });
  const search = Kit.search({ label: 'settings', placeholder: 'Search settings', onChange: render });
  root.append(
    el('aside', { class: 'g-glass g-panel g-pcats', dataset: { g: 'panel-l' }, 'aria-label': 'Preference categories' },
      el('h2', { text: 'Preferences', style: { padding: '6px 6px 0' } }), search.el, count, cats),
    el('div', { class: 'g-grow g-scroll g-col', id: 'prefs-rows' }, head, rows));

  function render() {
    const m = search.matcher();
    const hits = all.filter(({ row, cat }) => m.test(`${row.label} ${row.help} ${cat.label}`));
    count.textContent = Match.countText(hits.length, all.length);
    cats.textContent = '';
    for (const c of Prefs.CATEGORIES) {
      const n = hits.filter((h) => h.cat === c).length;
      cats.append(el('button', { type: 'button', class: 'g-pcat', role: 'listitem', 'aria-current': String(m.empty && c.id === category), disabled: !m.empty && n === 0,
        onclick: () => { category = c.id; search.clear(); } },
        Kit.icon(c.icon, 20), el('span', { text: c.label }), m.empty ? null : el('span', { class: 'g-cap', text: String(n) })));
    }
    live = [];
    head.textContent = '';
    rows.textContent = '';
    if (m.empty) {
      const c = Prefs.CATEGORIES.find((x) => x.id === category) || Prefs.CATEGORIES[0];
      head.append(el('h1', { class: 'g-hero', text: c.label }));
      for (const r of c.rows) rows.append(rowCard(r));
    } else {
      head.append(el('h1', { class: 'g-hero', text: 'Search results' }));
      if (!hits.length) rows.append(el('div', { class: 'g-card g-empty' }, Kit.icon('search', 36), el('p', { text: 'No setting matches this search.' })));
      for (const h of hits) rows.append(rowCard({ ...h.row, label: `${h.cat.label}: ${h.row.label}` }));
    }
  }

  const refresh = () => { for (const fn of live) fn(); };
  ui.onPrefs(refresh);
  if (ui.cloud) ui.cloud.onChange(refresh);
  document.addEventListener('bsg:engine', refresh);
  ui.onShow('preferences', (detail) => {
    if (detail && detail.category) category = detail.category;
    if (detail && detail.category && !search.matcher().empty) search.clear(); else render();
    document.getElementById('prefs-rows').scrollTop = 0;
  });
  api.appInfo().then((i) => { info = i; refresh(); });
  render();
})();

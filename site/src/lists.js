// Select many on the Features, Screens, Changes and Roadmap lists: press Select, pick rows (click, Shift-click
// for a range, Space, Shift+Arrow, Ctrl+A), then export them in every format or copy their links.
// Export the list exports every row the search and filter show. Everything is made in this browser.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const B = window.BSG; const K = window.BSG_BULK;
  if (!B || !K) return;
  const { $, $$, icon, toast } = B;
  const say = (t) => (window.BSG_PREFS && window.BSG_PREFS.sayBoth ? window.BSG_PREFS.sayBoth(t) : t);
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

  const KINDS = {
    features: { one: 'feature', title: 'Features', file: 'features', cols: [{ key: 'id', label: 'Id' }, { key: 'title', label: 'Feature' }, { key: 'group', label: 'Group' }, { key: 'state', label: 'State' }, { key: 'summary', label: 'Summary' }, { key: 'url', label: 'Page' }] },
    screens: { one: 'screen', title: 'Screens', file: 'screens', cols: [{ key: 'id', label: 'Id' }, { key: 'title', label: 'Screen' }, { key: 'surface', label: 'Surface' }, { key: 'size', label: 'Size and theme' }, { key: 'url', label: 'Page' }, { key: 'picture', label: 'Picture' }] },
    roadmap: { one: 'item', title: 'Roadmap', file: 'roadmap', cols: [{ key: 'id', label: 'Id' }, { key: 'item', label: 'Item' }, { key: 'section', label: 'Section' }, { key: 'state', label: 'State' }, { key: 'when', label: 'Ticked or added (UTC)', type: 'textnull' }, { key: 'url', label: 'Link' }] },
    releases: { one: 'release', title: 'Releases and their changes', file: 'releases', cols: [{ key: 'id', label: 'Tag' }, { key: 'name', label: 'Name' }, { key: 'published', label: 'Published (UTC)' }, { key: 'commit', label: 'Commit', type: 'textnull' }, { key: 'changes', label: 'Changes', type: 'json' }, { key: 'url', label: 'Release page' }] },
  };
  const abs = (u) => (u ? new URL(u, location.href).href : u);

  for (const scope of $$('[data-scope][data-pick]')) {
    const kind = KINDS[scope.dataset.pick];
    const bar = $('[data-selbar]', scope);
    const toggleBtn = $('[data-pick-toggle]', scope);
    if (!kind || !bar || !toggleBtn) continue;
    const rows = () => $$('[data-item][data-id]', scope);
    const shown = (it) => !it.closest('[hidden]') && it.getClientRects().length > 0;
    const matches = () => rows().filter(shown).map((it) => ({ id: it.dataset.id, el: it }));
    let picking = false;
    // One element holds every row, so one listener sees every click and key.
    const list = $('[data-pick-list]', scope);
    const sel = K.selection({ list, bar, matches, onPage: matches, noun: kind.one + 's', active: () => picking });
    const boxes = () => [...new Set(rows().map((r) => r.parentElement))];

    // The bar sticks under the top bar, and under the page tabs when they are docked at the top.
    const place = () => {
      let top = 8;
      for (const el of $$('.top, .ptabs[data-dock=top]')) {
        const cs = getComputedStyle(el);
        if (el.getClientRects().length && cs.position === 'sticky') top = Math.max(top, (parseFloat(cs.top) || 0) + el.offsetHeight + 6);
      }
      bar.style.top = `${Math.round(top)}px`;
    };
    addEventListener('resize', () => { if (picking) place(); });
    const setMode = (on) => {
      picking = on;
      if (on) place();
      scope.toggleAttribute('data-picking', on);
      toggleBtn.setAttribute('aria-pressed', String(on));
      $('span', toggleBtn).textContent = on ? 'Done selecting' : 'Select';
      for (const box of boxes()) {
        if (on) { box.setAttribute('role', 'listbox'); box.setAttribute('aria-multiselectable', 'true'); box.setAttribute('aria-label', `${kind.title}: pick with Space or a click`); }
        else for (const a of ['role', 'aria-multiselectable', 'aria-label']) box.removeAttribute(a);
      }
      for (const r of rows()) {
        let cb = $(':scope > .cb', r);
        if (on) {
          if (!cb) { cb = document.createElement('span'); cb.className = 'cb'; cb.setAttribute('aria-hidden', 'true'); cb.innerHTML = icon('check', 's'); r.prepend(cb); }
          r.setAttribute('role', 'option');
          if (!r.hasAttribute('tabindex')) { r.tabIndex = 0; r.dataset.pickTab = ''; }
        } else {
          if (cb) cb.remove();
          r.removeAttribute('role'); r.removeAttribute('aria-selected'); r.classList.remove('is-sel');
          if ('pickTab' in r.dataset) { r.removeAttribute('tabindex'); delete r.dataset.pickTab; }
        }
      }
      if (on) sel.sync(); else { sel.sel.clear(); bar.hidden = true; }
    };
    toggleBtn.addEventListener('click', () => setMode(!picking));
    // While picking, a press picks the row and does not open its page or any link inside it.
    list.addEventListener('click', (e) => { if (picking && e.target.closest('[data-id]')) e.preventDefault(); }, true);
    list.addEventListener('keydown', (e) => {
      if (!picking) return;
      if (e.key === 'Enter' && e.target.closest('[data-id]')) { e.preventDefault(); e.target.closest('[data-id]').click(); }
      if (e.key === 'Escape') { e.preventDefault(); setMode(false); toggleBtn.focus(); }
    });
    scope.addEventListener('bsg:filtered', () => { if (picking) sel.sync(); });

    const filterLine = () => {
      const parts = [];
      const q = $('.head .search input', scope); if (q && q.value.trim()) parts.push(`search "${q.value.trim()}"`);
      const o = $('.head .combo .opts [aria-selected=true]', scope); if (o && o.dataset.value) parts.push(o.dataset.label);
      return parts.length ? parts.join(', ') : 'none';
    };
    const rowsOf = (list2) => list2.map(({ el }) => {
      let x = {}; try { x = JSON.parse(el.dataset.x || '{}'); } catch { x = {}; }
      for (const k of ['url', 'picture']) if (x[k]) x[k] = abs(x[k]);
      return Object.assign({ id: el.dataset.id }, x);
    });
    const exportOf = (picked, label) => K.openExport({ title: kind.title, source: kind.file, file: kind.file, columns: kind.cols, rows: rowsOf(picked), what: label, filter: filterLine(), omitted: [] });
    const links = (picked) => rowsOf(picked).map((r) => r.url).filter(Boolean);
    const copy = async (text, n, how) => {
      try { await navigator.clipboard.writeText(text); toast(say(`Copied ${plural(n, how)}`)); }
      catch { toast(say('This browser did not let the page copy. Try the export instead.'), { kind: 'problem' }); }
    };

    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick-act]');
      if (!b) return;
      const picked = sel.picked();
      if (!picked.length) return;
      const a = b.dataset.pickAct;
      if (a === 'export') exportOf(picked, plural(picked.length, `selected ${kind.one}`));
      if (a === 'links') copy(links(picked).join('\n') + '\n', picked.length, 'link');
      if (a === 'md') copy(rowsOf(picked).map((r) => `- [${String(r.title || r.name || r.item || r.id).replace(/[[\]]/g, '')}](${r.url})`).join('\n') + '\n', picked.length, 'Markdown line');
    });
    const all = $('[data-pick-all]', scope);
    if (all) all.addEventListener('click', () => { const m = matches(); exportOf(m, plural(m.length, kind.one)); });
  }
})();

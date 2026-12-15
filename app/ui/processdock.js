// Prepare's right dock as a properties dock beside the 3D view, as the Prepare board draws it.
// The dock opens on a "Properties" head with two views: Quick settings (the Printer, Ink, Process
// and Melodies cards) and All process settings, which lists every process setting by section with
// its own search and a match count. The dock widens for that list and the 3D view narrows but stays
// in sight. Pressing a setting opens its control in place; it is the same card the Process settings
// page draws (processpage.js), so a change here is the same change there. That page stays the full
// editor, one press away.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const P = window.BsgPrepare;
  const el = Kit.el;
  const C = () => ui.processCards;
  const S = () => ui.prepareSettings;
  const dockRoot = $('prep-settings');
  const allBtn = $('btn-all-settings');
  if (!dockRoot || !C()) return;

  let open = false;
  let editing = '';               // the key of the setting whose control is open in the list

  // ---------- The dock's head, in both views ----------
  const tabBtn = (view, label) => el('button', { type: 'button', id: `pd-tab-${view}`, dataset: { view }, 'aria-pressed': String(view === 'quick'), 'aria-controls': view === 'all' ? 'prep-all' : 'card-process' },
    el('span', { class: 'g-ck', 'aria-hidden': 'true' }, Kit.icon('check', 14)), el('span', { class: 'g-pd-tablabel', text: label }));
  const tabs = el('div', { class: 'g-seg g-pd-tabs', role: 'group', 'aria-label': 'What the dock shows' }, tabBtn('quick', 'Quick settings'), tabBtn('all', 'All process settings'));
  // Each view says how much it shows, so nobody has to guess what the other one holds.
  const VIEW_NOTE = {
    quick: 'Quick settings: the printer, Ink, process and melody cards, with the settings most prints change.',
    all: `All process settings: every one of the ${P.PROCESS_ROWS.length} process settings, by section, each tagged with where its value comes from.`,
  };
  const tabNote = el('p', { class: 'g-cap g-pd-tabnote', id: 'pd-tabnote', 'aria-live': 'polite', text: VIEW_NOTE.quick });
  for (const b of tabs.querySelectorAll('button')) b.title = VIEW_NOTE[b.dataset.view];
  const head = el('div', { class: 'g-pd-dock', id: 'pd-dock' },
    el('div', { class: 'g-pd-dockhead' },
      el('span', { class: 'g-pd-dockic' }, Kit.icon('folder', 20)),
      el('h2', { text: 'Properties' }),
      el('span', { class: 'g-chip g-pd-docked' }, Kit.icon('pin', 14), 'Docked beside the 3D view')),
    tabs, tabNote);
  dockRoot.prepend(head);

  // ---------- All process settings ----------
  const presetSel = el('select', { id: 'pd-preset', 'aria-label': 'Process preset' });
  const find = Kit.search({ label: 'Search every process setting', placeholder: 'Search process settings', onChange: () => { editing = ''; render(); animateIn(); } });
  const count = el('div', { class: 'g-pd-count', id: 'pd-count', 'aria-live': 'polite' });
  const list = el('div', { class: 'g-pd-list', id: 'pd-list' });
  const none = el('p', { class: 'g-cap g-pd-none', id: 'pd-none', hidden: true });
  const back = el('button', { type: 'button', class: 'g-btn is-text g-pd-back', id: 'pd-back' }, el('span', { class: 'g-mc-flip' }, Kit.icon('arrow', 16)), 'Quick settings');
  const full = el('button', { type: 'button', class: 'g-btn is-filled g-pd-full', id: 'pd-full', dataset: { g: 'cta' }, title: 'Every setting with its help, Ink heat, the printer and a comparison with another preset' }, 'Open Process settings', Kit.icon('arrow', 16));
  const card = el('div', { class: 'g-card g-pd', id: 'prep-all', role: 'region', 'aria-label': 'All process settings', hidden: true },
    el('div', { class: 'g-pd-presetf' }, presetSel),
    el('div', { class: 'g-pd-find' }, find.el),
    count,
    el('div', { class: 'g-pd-scroll' }, list, none),
    el('div', { class: 'g-pd-foot' }, back, el('span', { class: 'g-spacer' }), full));
  dockRoot.append(card);
  Kit.enhance(card);
  presetSel.addEventListener('change', () => { if (S() && presetSel.value) S().chooseProcess(presetSel.value); });

  const searching = () => find.input.value.trim() !== '';
  const shownValue = (d, inf) => (P.normal(d, inf.values[d.key]) !== '' ? inf.values[d.key] : inf.preset[d.key]);
  function fillPresets(inf) {
    const opts = S().processOptions();
    const want = JSON.stringify(opts);
    if (presetSel.dataset.opts !== want) {
      presetSel.textContent = '';
      for (const o of opts) presetSel.append(el('option', { value: o.value, text: o.label }));
      presetSel.dataset.opts = want;
    }
    presetSel.value = inf.process || '';
    presetSel.disabled = !inf.full;
  }
  function row(def, inf, i) {
    const changed = P.provenance(def, inf.values[def.key], inf.preset[def.key]).changed;
    const on = editing === def.key;
    const btn = el('button', { type: 'button', class: `g-pd-row${changed ? ' is-changed' : ''}${on ? ' is-open' : ''}`, 'aria-expanded': String(on), dataset: { key: def.key },
      onclick: () => {
        editing = on ? '' : def.key;
        render();
        if (!on) setTimeout(() => { const c = list.querySelector('.g-pd-edit'); if (c) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 420);
      } },
    el('span', { class: 'g-pd-rowtext' },
      el('strong', { text: def.label }),
      el('span', { class: 'g-pd-prov', text: changed ? 'Changed from the process preset' : P.normal(def, inf.preset[def.key]) !== '' ? 'Default from the process preset' : 'The engine\'s own default' })),
    el('span', { class: 'g-pd-val', text: P.display(def, shownValue(def, inf)), title: P.display(def, shownValue(def, inf)) }),
    el('span', { class: 'g-pd-chev', 'aria-hidden': 'true' }, Kit.icon('chev', 16)));
    btn.style.setProperty('--i', String(i));
    const toggle = quickToggle(def, inf);
    let head = btn;
    if (toggle) {
      btn.querySelector('.g-pd-val').remove();
      btn.querySelector('.g-pd-chev').remove();
      head = el('div', { class: `g-pd-rowwrap${changed ? ' is-changed' : ''}${on ? ' is-open' : ''}` }, btn, toggle);
      head.style.setProperty('--i', String(i));
    }
    if (!on) return [head];
    const edit = C().card(def, i);
    edit.classList.add('g-pd-edit');
    return [head, edit];
  }
  // Quick toggles: on/off settings, and choices with an "off" value, switch right in the row.
  // Turning a choice back on restores the last value it had in this session.
  const QUICK = { ironing_type: { off: 'no ironing', on: 'top' }, brim_type: { off: 'no_brim', on: 'auto_brim' } };
  const lastOn = {};
  function quickToggle(def, inf) {
    const q = def.kind === 'switch' ? { off: '0', on: '1' } : QUICK[def.key];
    if (!q || !inf.full) return null;
    const now = P.normal(def, shownValue(def, inf)) || (def.kind === 'switch' ? '0' : q.off);
    const isOn = now !== q.off;
    if (isOn && def.kind !== 'switch') lastOn[def.key] = now;
    const box = el('input', { type: 'checkbox', role: 'switch', 'aria-label': `${def.label}: ${isOn ? 'on' : 'off'}` });
    box.checked = isOn;
    box.addEventListener('change', () => S().change(def.key, box.checked ? (lastOn[def.key] || q.on) : q.off));
    return el('label', { class: 'g-pd-quick', title: isOn ? `Turn off ${def.label.toLowerCase()}` : `Turn on ${def.label.toLowerCase()}` },
      el('span', { class: 'g-pd-val', text: def.kind === 'switch' ? (isOn ? 'On' : 'Off') : P.display(def, now) }),
      el('span', { class: 'g-switch' }, box, el('span')));
  }
  function render() {
    if (!S()) return;
    const inf = C().info();
    fillPresets(inf);
    const m = find.matcher();
    const scroller = list.parentNode;
    const scroll = scroller.scrollTop;
    list.textContent = '';
    let shown = 0; let n = 0;
    const groups = C().groups();
    for (const g of groups) {
      const defs = P.PROCESS_ROWS.filter((d) => d.group === g)
        .filter((d) => !searching() || m.test(`${g} ${d.label} ${P.display(d, shownValue(d, inf))} ${d.help || P.HELP[d.key] || ''}`));
      if (!inf.full || !defs.length) continue;
      const ch = C().changedIn(g);
      const sec = el('div', { class: 'g-pd-sec' }, Kit.icon('layers', 16), el('span', { text: g }), ch ? el('span', { class: 'g-ps-badge is-changed', title: `${ch} changed`, text: String(ch) }) : null);
      sec.style.setProperty('--i', String(n++));
      list.append(sec);
      for (const d of defs) list.append(...row(d, inf, n++));
      shown += defs.length;
    }
    const total = P.PROCESS_ROWS.length;
    count.textContent = !inf.full ? 'Needs the full slicing engine'
      : shown === total ? `${total} settings in ${groups.length} sections` : `${shown} of ${total} settings match`;
    none.hidden = !!shown;
    none.textContent = inf.full ? 'No process setting matches this search.' : 'Every process setting shows here once the full slicing engine is installed on Home.';
    scroller.scrollTop = scroll;
  }
  // Rows rise in when the view opens or a search changes, not each time a value changes.
  function animateIn() {
    list.classList.remove('is-in'); void list.offsetWidth; list.classList.add('is-in');
    clearTimeout(list.inTimer); list.inTimer = setTimeout(() => list.classList.remove('is-in'), 1800);
  }

  // ---------- Switching views ----------
  function setOpen(on, { focus = true } = {}) {
    if (on === open) return;
    open = on;
    card.hidden = !on;
    dockRoot.classList.toggle('is-all', on);
    allBtn.setAttribute('aria-expanded', String(on));
    for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b.dataset.view === 'all') === on));
    tabNote.textContent = VIEW_NOTE[on ? 'all' : 'quick'];
    dockRoot.classList.remove('is-opening', 'is-closing'); void dockRoot.offsetWidth;
    dockRoot.classList.add(on ? 'is-opening' : 'is-closing');
    clearTimeout(dockRoot.swapTimer);
    dockRoot.swapTimer = setTimeout(() => dockRoot.classList.remove('is-opening', 'is-closing'), 1000);
    if (on) { editing = ''; render(); animateIn(); list.parentNode.scrollTop = 0; if (focus) find.focus(); }
    else { dockRoot.scrollTop = 0; if (focus) tabs.querySelector('[data-view=quick]').focus(); }
  }
  tabs.addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) setOpen(b.dataset.view === 'all'); });
  back.addEventListener('click', () => setOpen(false));
  full.addEventListener('click', () => { const q = find.input.value; setOpen(false, { focus: false }); C().openPage(null, q); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open || card.closest('[hidden]')) return;
    if ([...document.querySelectorAll('.g-pop, .g-scrim, .g-alarm, dialog[open]')].some((n) => n.checkVisibility())) return;
    if (e.target === find.input && find.input.value) { find.clear(); return; }
    e.preventDefault();
    if (editing) { editing = ''; render(); return; }
    setOpen(false);
  });

  ui.ready.then(() => { if (S()) S().onChange(() => { if (open) render(); }); });
  ui.addCommand({ label: 'Show every process setting beside the 3D view', run: () => { ui.showWorkspace('prepare'); setOpen(true); } });
  ui.processDock = { open: () => setOpen(true), close: () => setOpen(false), isOpen: () => open };
})();

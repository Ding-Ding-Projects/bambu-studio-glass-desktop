// The Activity page (notification centre and history of your changes), and the parts other pages
// share: multi-select with honest scope, bulk actions with a preview, and the export dialog.
// Everything stays in this browser.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const B = window.BSG; const R = window.BSG_REC; const X = window.BSG_EXPORT;
  if (!B || !R || !X) return;
  const { $, $$, icon, esc, toast, wireSearch, confirmKeys } = B;
  const say = (t) => (window.BSG_PREFS && window.BSG_PREFS.sayBoth ? window.BSG_PREFS.sayBoth(t) : t);
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const rtf = 'Intl' in window && Intl.RelativeTimeFormat ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }) : null;
  const ago = (t) => {
    const s = Math.round((t - Date.now()) / 1000); const a = Math.abs(s);
    if (!rtf) return B.when(t);
    if (a < 45) return rtf.format(s, 'second');
    if (a < 2700) return rtf.format(Math.round(s / 60), 'minute');
    if (a < 79200) return rtf.format(Math.round(s / 3600), 'hour');
    if (a < 2592000) return rtf.format(Math.round(s / 86400), 'day');
    return B.when(t, 'date');
  };
  const full = (t) => B.when(t, 'sec');

  // ---------------------------------------------------------------- the export dialog
  /** doc: { title, source, file, columns, rows, filter, omitted, what } where what says which rows. */
  function openExport(doc) {
    const d = document.createElement('dialog');
    d.className = 'xdialog';
    d.setAttribute('aria-labelledby', 'x-title');
    const n = doc.rows.length;
    d.innerHTML = `<div class="dhead"><strong id="x-title" tabindex="-1">${icon('download', 's')}Export ${esc(doc.what || plural(n, 'row'))}</strong><button type="button" class="ibtn" data-x-close aria-label="Close">${icon('x')}</button></div>
      <p class="cap">${esc(plural(n, 'row'))} · ${esc(doc.filter && doc.filter !== 'none' ? `Filter: ${doc.filter}` : 'No filter')} · UTF-8, LF line endings, ${X.SCHEMA}</p>
      <div class="xfmts" role="radiogroup" aria-label="Format">${X.FORMATS.map((f, i) => `<button type="button" role="radio" aria-checked="${i === 0}" data-fmt="${f.id}" class="xfmt">${icon(f.icon, 's')}<span><b>${esc(f.label)}</b><span class="cap">${esc(f.loss)}</span></span>${icon('check', 's tick')}</button>`).join('')}
</div>
      <div class="x7z" data-x7z hidden>
        <p class="note">${icon('key', 's')}<span>Pick a password of 8 characters or more. Keep it safe: without it nobody can open this file, this website included.</span></p>
        <div class="x7zrow"><label class="tfield"><span>Password</span><input class="tin" type="password" autocomplete="new-password" spellcheck="false" data-x-pw></label><label class="tfield"><span>The same password again</span><input class="tin" type="password" autocomplete="new-password" spellcheck="false" data-x-pw2></label></div>
        <div class="x7zfoot"><button type="button" class="btn text" data-x-show aria-pressed="false">${icon('eye', 's')}<span>Show the password</span></button><span class="cap" data-x-pwsay role="status"></span></div>
      </div>
      ${doc.omitted && doc.omitted.length ? `<p class="note">${icon('shield', 's')}<span>Left out of every format: ${esc([...new Set(doc.omitted)].join('; '))}.</span></p>` : ''}
      <div class="row"><button type="button" class="btn fill" data-g="cta" data-x-go>${icon('download', 's')}<span>Export</span></button><button type="button" class="btn text" data-x-close>${icon('x', 's')}Cancel</button></div>`;
    document.body.append(d);
    const back = document.activeElement;
    let fmt = 'json';
    const done = () => { d.close(); d.remove(); if (back && back.focus) back.focus(); };
    const radios = $$('[data-fmt]', d);
    const box7z = $('[data-x7z]', d); const pw1 = $('[data-x-pw]', d); const pw2 = $('[data-x-pw2]', d); const pwSay = $('[data-x-pwsay]', d); const go = $('[data-x-go]', d);
    const pwProblem = () => (pw1.value.length < 8 ? `Use ${8 - pw1.value.length} more character${8 - pw1.value.length === 1 ? '' : 's'}.` : pw1.value !== pw2.value ? 'The two passwords are not the same yet.' : '');
    const pwDraw = () => {
      if (fmt !== '7z') { go.disabled = false; return; }
      const why = pwProblem(); pwSay.textContent = why || 'The passwords match.'; pwSay.dataset.ok = String(!why); go.disabled = !!why;
    };
    pw1.addEventListener('input', pwDraw); pw2.addEventListener('input', pwDraw);
    $('[data-x-show]', d).addEventListener('click', (e) => {
      const b = e.currentTarget; const on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on)); pw1.type = pw2.type = on ? 'text' : 'password';
      b.innerHTML = `${icon(on ? 'lock' : 'eye', 's')}<span>${on ? 'Hide the password' : 'Show the password'}</span>`;
    });
    const pick = (b) => { fmt = b.dataset.fmt; for (const r of radios) { r.setAttribute('aria-checked', String(r === b)); r.tabIndex = r === b ? 0 : -1; } box7z.hidden = fmt !== '7z'; pwDraw(); };
    radios.forEach((r, i) => { r.tabIndex = i ? -1 : 0; r.addEventListener('click', () => pick(r)); });
    $('.xfmts', d).addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return;
      e.preventDefault();
      const at = radios.indexOf(document.activeElement); const nx = radios[(at + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + radios.length) % radios.length];
      pick(nx); nx.focus();
    });
    for (const c of $$('[data-x-close]', d)) c.addEventListener('click', done);
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(); });
    go.addEventListener('click', async () => {
      if (fmt === '7z' && pwProblem()) { pwDraw(); pw1.focus(); return; }
      try {
        if (fmt === '7z') { go.disabled = true; go.dataset.busy = 'true'; $('span', go).textContent = 'Encrypting'; await new Promise((r) => setTimeout(r, 40)); }
        const out = X.build(fmt, doc, fmt === '7z' ? { password: pw1.value } : {});
        const url = URL.createObjectURL(new Blob([out.bytes], { type: out.mime }));
        const a = document.createElement('a');
        a.href = url; a.download = out.name; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        done();
        toast(say(`Exported ${plural(n, 'row')} as ${X.FORMATS.find((f) => f.id === fmt).label}: ${out.name}`));
      } catch (e) { toast(say(`The export did not run: ${e.message}`), { kind: 'problem' }); if (d.isConnected) { delete go.dataset.busy; $('span', go).textContent = 'Export'; pwDraw(); } }
    });
    d.showModal();
    $('#x-title', d).focus();
  }

  // ---------------------------------------------------------------- the password of an encrypted 7z
  /** Asks for a password; resolves with it, or null when cancelled. */
  function askPassword(fileName, again) {
    return new Promise((resolve) => {
      const d = document.createElement('dialog');
      d.className = 'xdialog xpw';
      d.setAttribute('aria-labelledby', 'xpw-title');
      d.innerHTML = `<div class="dhead"><strong id="xpw-title" tabindex="-1">${icon('lock', 's')}Open ${esc(fileName)}</strong><button type="button" class="ibtn" data-pw-close aria-label="Close">${icon('x')}</button></div>
        ${again ? `<p class="note bad">${icon('error', 's')}<span>That password did not open it. Try again.</span></p>` : '<p class="cap">This 7z is encrypted, names included. Type the password it was made with.</p>'}
        <form method="dialog" class="xpwform"><label class="tfield"><span>Password</span><input class="tin" type="password" autocomplete="current-password" spellcheck="false" required data-pw-in></label>
        <div class="row"><button type="submit" class="btn fill shine" data-g="cta">${icon('key', 's')}<span>Open</span></button><button type="button" class="btn text" data-pw-close>${icon('x', 's')}Cancel</button></div></form>`;
      document.body.append(d);
      const back = document.activeElement;
      const end = (v) => { d.close(); d.remove(); if (back && back.focus) back.focus(); resolve(v); };
      for (const c of $$('[data-pw-close]', d)) c.addEventListener('click', () => end(null));
      d.addEventListener('cancel', (e) => { e.preventDefault(); end(null); });
      $('form', d).addEventListener('submit', (e) => { e.preventDefault(); const v = $('[data-pw-in]', d).value; if (v) end(v); });
      d.showModal();
      $('[data-pw-in]', d).focus();
    });
  }
  /** Reads an encrypted 7z export, asking for its password; returns its files, or null when cancelled. */
  async function open7z(name, bytes) {
    try { return X.unSevenZip(bytes); } catch (e) { if (!e.needsPassword) throw e; }
    for (let again = false; ; again = true) {
      const pw = await askPassword(name, again);
      if (pw === null) return null;
      await new Promise((r) => setTimeout(r, 30));
      try { return X.unSevenZip(bytes, pw); } catch (e) { if (!e.wrongPassword) throw e; }
    }
  }

  // ---------------------------------------------------------------- a preview before a bulk run
  function preview({ title, lines, skipped = [], go, goLabel, goIcon = 'check' }) {
    const d = document.createElement('dialog');
    d.className = 'xdialog';
    d.setAttribute('aria-label', title);
    const shown = lines.slice(0, 40);
    d.innerHTML = `<div class="dhead"><strong tabindex="-1">${esc(title)}</strong><button type="button" class="ibtn" data-p-close aria-label="Close">${icon('x')}</button></div>
      <ol class="plist">${shown.map((l) => `<li>${esc(l)}</li>`).join('')}${lines.length > shown.length ? `<li class="cap">and ${lines.length - shown.length} more</li>` : ''}</ol>
      ${skipped.length ? `<p class="note">${icon('info', 's')}<span>Skipped ${skipped.length}: ${esc(skipped.slice(0, 6).join('; '))}${skipped.length > 6 ? '; and more' : ''}.</span></p>` : ''}
      <div class="row"><button type="button" class="btn fill" data-g="cta" data-p-go ${lines.length ? '' : 'disabled'}>${icon(goIcon, 's')}<span>${esc(goLabel)}</span></button><button type="button" class="btn text" data-p-close>${icon('x', 's')}Cancel</button></div>`;
    document.body.append(d);
    const back = document.activeElement;
    const done = () => { d.close(); d.remove(); if (back && back.focus) back.focus(); };
    for (const c of $$('[data-p-close]', d)) c.addEventListener('click', done);
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(); });
    $('[data-p-go]', d).addEventListener('click', () => { done(); go(); });
    d.showModal();
    $('strong', d).focus();
  }

  // ---------------------------------------------------------------- multi-select for one list
  // Click selects one, Shift-click a range, Space toggles, Shift+Arrow extends, Ctrl+A takes the page.
  function selection({ list, bar, matches, onPage, render, noun, active = () => true }) {
    const sel = new Set(); let anchor = null;
    const ids = () => matches().map((x) => x.id);
    const sync = () => {
      const have = new Set(ids());
      for (const id of [...sel]) if (!have.has(id)) sel.delete(id);
      const total = have.size; const page = onPage().length; const n = sel.size;
      bar.hidden = n === 0;
      $('[data-sel-line]', bar).textContent = `${n} of ${total} ${noun} selected`;
      const pageBtn = $('[data-sel="page"]', bar); const allBtn = $('[data-sel="all"]', bar);
      $('span', pageBtn).textContent = `Select the ${page} on this page`;
      $('span', allBtn).textContent = `Select all ${total} that match`;
      allBtn.hidden = total === page;
      for (const li of $$('[data-id]', list)) {
        const on = sel.has(li.dataset.id);
        li.classList.toggle('is-sel', on);
        li.setAttribute('aria-selected', String(on));
        const cb = $('.cb', li); if (cb) cb.setAttribute('aria-checked', String(on));
      }
      const sec = list.closest('section'); const all = sec && $('[data-sel-toggle]', sec);
      if (all) { const every = page && onPage().every((x) => sel.has(x.id)); $('span', all).textContent = every ? 'Select none' : `Select all ${page}`; }
    };
    const toggle = (id, range) => {
      const order = ids();
      if (range && anchor && order.includes(anchor)) {
        const [a, b] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
        const on = !sel.has(id) || sel.has(anchor);
        for (const k of order.slice(a, b + 1)) on ? sel.add(k) : sel.delete(k);
      } else { sel.has(id) ? sel.delete(id) : sel.add(id); anchor = id; }
      sync();
    };
    list.addEventListener('click', (e) => {
      const li = e.target.closest('[data-id]');
      if (!active() || !li || e.target.closest('.rowacts, .diff, .lbled')) return;
      toggle(li.dataset.id, e.shiftKey);
    });
    list.addEventListener('keydown', (e) => {
      const li = e.target.closest('[data-id]');
      if (!active() || !li) return;
      const rows = $$('[data-id]', list);
      const at = rows.indexOf(li);
      if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); for (const x of onPage()) sel.add(x.id); sync(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const nx = rows[at + (e.key === 'ArrowDown' ? 1 : -1)];
        if (!nx) return;
        if (e.shiftKey) { if (!anchor) anchor = li.dataset.id; sel.add(li.dataset.id); sel.add(nx.dataset.id); sync(); }
        ($('button.cb', nx) || nx).focus();
      }
      if (e.key === ' ' && (e.target.classList.contains('cb') || e.target === li)) { e.preventDefault(); toggle(li.dataset.id, e.shiftKey); }
    });
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sel]');
      if (!b) return;
      const k = b.dataset.sel;
      if (k === 'page') for (const x of onPage()) sel.add(x.id);
      if (k === 'all') for (const id of ids()) sel.add(id);
      if (k === 'invert') for (const id of ids()) sel.has(id) ? sel.delete(id) : sel.add(id);
      if (k === 'none') sel.clear();
      sync();
    });
    const sec = list.closest('section'); const all = sec && $('[data-sel-toggle]', sec);
    if (all) all.addEventListener('click', () => { const page = onPage(); const every = page.length && page.every((x) => sel.has(x.id)); for (const x of page) every ? sel.delete(x.id) : sel.add(x.id); sync(); });
    return { sel, sync, picked: () => matches().filter((x) => sel.has(x.id)), clear: () => { sel.clear(); sync(); }, render };
  }

  function askText({ title, label, hint, placeholder, go }) {
    const d = document.createElement('dialog');
    d.className = 'xdialog';
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="dhead"><strong>${esc(title)}</strong><button type="button" class="ibtn" data-a-close aria-label="Close">${icon('x')}</button></div>
      <label class="field">${icon('label', 's')}<span class="vh">${esc(label)}</span><input type="text" maxlength="80" placeholder="${esc(placeholder)}" data-a-in></label>
      <p class="cap">${esc(hint)}</p>
      <div class="row"><button type="button" class="btn fill" data-g="cta" data-a-go>${icon('save', 's')}<span>Save</span></button><button type="button" class="btn text" data-a-close>${icon('x', 's')}Cancel</button></div>`;
    document.body.append(d);
    const back = document.activeElement;
    const done = () => { d.close(); d.remove(); if (back && back.focus) back.focus(); };
    const run = () => { const v = $('[data-a-in]', d).value; done(); go(v); };
    for (const c of $$('[data-a-close]', d)) c.addEventListener('click', done);
    d.addEventListener('cancel', (e) => { e.preventDefault(); done(); });
    $('[data-a-go]', d).addEventListener('click', run);
    $('[data-a-in]', d).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
    d.showModal();
    $('[data-a-in]', d).focus();
  }

  window.BSG_BULK = Object.freeze({ openExport, preview, selection, askText });

  // ---------------------------------------------------------------- the Activity page
  const page = $('[data-activity]');
  if (!page) return;
  const PER = 25;
  const KINDS = [['all', 'All', 'doneall'], ['ok', 'Done', 'okcircle'], ['info', 'Info', 'info'], ['warn', 'Warnings', 'warn'], ['problem', 'Problems', 'error']];
  const KIND_WORD = { ok: 'Done', info: 'Info', warn: 'Warning', problem: 'Problem' };
  const ACTIONS = { changed: ['Changed', 'edit'], added: ['First saved', 'plus'], removed: ['Back to defaults', 'reset'], restored: ['Restored', 'undo'], imported: ['Imported', 'upload'], 'cleared-notices': ['Notifications cleared', 'trash'], 'restored-notices': ['Notifications put back', 'undo'], pruned: ['Pruned', 'time'] };
  const NOTE_COLS = [{ key: 'id', label: 'Id' }, { key: 'time', label: 'Time (UTC)' }, { key: 'at', label: 'Milliseconds since 1970', type: 'number' }, { key: 'kind', label: 'Kind' }, { key: 'page', label: 'Page' }, { key: 'text', label: 'Text' }, { key: 'read', label: 'Read', type: 'bool' }];
  const HIST_COLS = [{ key: 'id', label: 'Id' }, { key: 'time', label: 'Time (UTC)' }, { key: 'at', label: 'Milliseconds since 1970', type: 'number' }, { key: 'area', label: 'Area' }, { key: 'action', label: 'Action' }, { key: 'summary', label: 'What changed' },
    { key: 'label', label: 'Your label', type: 'textnull' }, { key: 'key', label: 'Storage key' }, { key: 'before', label: 'Value before', type: 'textnull' }, { key: 'after', label: 'Value after', type: 'textnull' }, { key: 'from', label: 'Restored from', type: 'textnull' }, { key: 'count', label: 'Count', type: 'number' }];
  const SET_COLS = [{ key: 'key', label: 'Storage key' }, { key: 'area', label: 'Area' }, { key: 'value', label: 'Value', type: 'json' }];
  const iso = (t) => new Date(t).toISOString();

  let headTest = () => true; let headQ = '';

  // ------------------------------------------------ notifications
  const nCard = $('[data-notes]', page);
  const nList = $('[data-list]', nCard);
  let kind = 'all'; let nPage = 0;
  const nMatch = () => R.notices().slice().reverse().filter((n) => (kind === 'all' || n.kind === kind) && headTest(`${n.text} ${n.page} ${KIND_WORD[n.kind]}`));
  const nOn = () => nMatch().slice(nPage * PER, nPage * PER + PER);
  const nSel = selection({ list: nList, bar: $('[data-selbar]', nCard), matches: nMatch, onPage: nOn, noun: 'notifications' });
  function drawNotes() {
    const all = R.notices();
    $('[data-kinds]', nCard).innerHTML = KINDS.map(([k, l, ic]) => { const c = k === 'all' ? all.length : all.filter((n) => n.kind === k).length; return `<button type="button" class="chip pickchip" data-kind="${k}" aria-pressed="${kind === k}">${icon(ic, 's')}${l} <b>${c}</b></button>`; }).join('');
    const m = nMatch(); const pages = Math.max(1, Math.ceil(m.length / PER)); if (nPage >= pages) nPage = pages - 1;
    nList.innerHTML = nOn().map((n) => `<li data-id="${esc(n.id)}" class="arow k-${esc(n.kind)}${n.read ? '' : ' unread'}" role="option" aria-selected="false">
      <button type="button" class="cb" role="checkbox" aria-checked="false" aria-label="Select: ${esc(n.text.slice(0, 80))}">${icon('check', 's')}</button>
      <span class="kdot" title="${KIND_WORD[n.kind] || 'Info'}" aria-hidden="true"></span>
      <span class="atext"><strong>${esc(n.text)}</strong><span class="cap">${esc(KIND_WORD[n.kind] || 'Info')} · ${esc(n.page)} · <time datetime="${iso(n.at)}" title="${esc(full(n.at))}">${esc(ago(n.at))}</time>${n.read ? '' : ' · unread'}</span></span></li>`).join('');
    $('[data-empty]', nCard).hidden = m.length > 0;
    $('[data-empty]', nCard).textContent = all.length ? 'No notification matches this search or kind.' : 'No notification yet. They appear here as the website shows them.';
    $('[data-n-count]', nCard).textContent = `${m.length} of ${all.length}`;
    pager($('[data-pager]', nCard), nPage, pages, (p) => { nPage = p; drawNotes(); });
    nSel.sync();
  }
  $('[data-kinds]', nCard).addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (b) { kind = b.dataset.kind; nPage = 0; drawNotes(); } });
  const noteRows = (list) => list.map((n) => ({ id: n.id, time: iso(n.at), at: n.at, kind: n.kind, page: n.page, text: n.text, read: !!n.read }));
  nCard.addEventListener('click', (e) => {
    const b = e.target.closest('[data-n-act]');
    if (!b) return;
    const act = b.dataset.nAct; const picked = nSel.picked();
    if (act === 'read' || act === 'unread') {
      const ids = picked.map((n) => n.id); const was = picked.filter((n) => n.read === (act === 'unread')).map((n) => n.id);
      R.markRead(ids, act === 'read');
      toast(say(`Marked ${plural(ids.length, 'notification')} ${act === 'read' ? 'read' : 'unread'}`), { actions: [{ label: 'Undo', icon: 'undo', run: () => R.markRead(ids.filter((id) => !was.includes(id)), act !== 'read') }] });
    }
    if (act === 'allread') { const ids = R.notices().filter((n) => !n.read).map((n) => n.id); R.markRead(ids, true); toast(say(`Marked ${plural(ids.length, 'notification')} read`), { actions: [{ label: 'Undo', icon: 'undo', run: () => R.markRead(ids, false) }] }); }
    if (act === 'export') openExport({ title: 'Notifications', source: 'notifications', file: 'notifications', columns: NOTE_COLS, rows: noteRows(picked), what: plural(picked.length, 'selected notification'), filter: filterLine(), omitted: [] });
    if (act === 'exportall') { const m = nMatch(); openExport({ title: 'Notifications', source: 'notifications', file: 'notifications', columns: NOTE_COLS, rows: noteRows(m), what: plural(m.length, 'notification'), filter: filterLine(), omitted: [] }); }
    if (act === 'clear') {
      const n = picked.length;
      const lines = picked.map((x) => `${KIND_WORD[x.kind]}: ${x.text}`);
      confirmKeys({
        ask: `<strong>${esc(`Clear ${plural(n, 'notification')}?`)}</strong> ${esc('They leave this list. History keeps a copy, so Restore on that history entry puts them back.')}<ol class="plist">${lines.slice(0, 8).map((l) => `<li>${esc(l)}</li>`).join('')}${n > 8 ? `<li class="cap">and ${n - 8} more</li>` : ''}</ol>`,
        slideLabel: `Slide all the way to clear ${plural(n, 'notification')}`, armedLine: `Both keys turned. Armed: slide all the way to clear ${plural(n, 'notification')}.`, doneLine: 'The slide reached the end. Clearing now.', keepLabel: 'Keep them',
        fire: () => { const c = R.clearNotices(picked.map((x) => x.id)); nSel.clear(); toast(say(`Cleared ${plural(c, 'notification')}. Restore it from history to put them back.`)); },
      });
    }
  });
  const filterLine = () => [kind !== 'all' ? `kind: ${KIND_WORD[kind]}` : '', headQ ? `search: ${headQ}` : ''].filter(Boolean).join(', ') || 'none';

  // ------------------------------------------------ history
  const hCard = $('[data-hist]', page);
  const hList = $('[data-list]', hCard);
  let hTest = () => true; let hQ = ''; let act = 'all'; let from = ''; let to = ''; let hPage = 0;
  const open = new Set(); let labelling = null;
  wireSearch($('.search', hCard), (s) => { hTest = s.test; hQ = s.q || ''; hPage = 0; drawHist(); });
  const dayStart = (v) => (v ? new Date(`${v}T00:00:00`).getTime() : -Infinity);
  const dayEnd = (v) => (v ? new Date(`${v}T23:59:59.999`).getTime() : Infinity);
  const inDates = (e) => e.at >= dayStart(from) && e.at <= dayEnd(to);
  const labels = () => R.labels();
  const hBase = () => { const L = labels(); return R.history().slice().reverse().filter((e) => inDates(e) && headTest(`${e.summary} ${e.area} ${L[e.id] || ''}`) && hTest(`${e.summary} ${e.area} ${L[e.id] || ''}`)); };
  const hMatch = () => hBase().filter((e) => act === 'all' || e.action === act);
  const hOn = () => hMatch().slice(hPage * PER, hPage * PER + PER);
  const hSel = selection({ list: hList, bar: $('[data-selbar]', hCard), matches: hMatch, onPage: hOn, noun: 'entries' });
  const shownVal = (v) => (v === undefined || v === null ? '(nothing)' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  function drawHist() {
    const base = hBase(); const L = labels();
    const counts = {}; for (const e of base) counts[e.action] = (counts[e.action] || 0) + 1;
    $('[data-acts]', hCard).innerHTML = [['all', 'All', 'doneall', base.length], ...Object.keys(ACTIONS).filter((k) => counts[k]).map((k) => [k, ACTIONS[k][0], ACTIONS[k][1], counts[k]])]
      .map(([k, l, ic, c]) => `<button type="button" class="chip pickchip" data-act="${k}" aria-pressed="${act === k}">${icon(ic, 's')}${esc(l)} <b>${c}</b></button>`).join('');
    const m = hMatch(); const pages = Math.max(1, Math.ceil(m.length / PER)); if (hPage >= pages) hPage = pages - 1;
    hList.innerHTML = hOn().map((e) => {
      const [aw, ai] = ACTIONS[e.action] || ['Changed', 'edit'];
      const d = open.has(e.id) && e.before !== undefined ? R.diff(e.key, e.before, e.after) : null;
      const canRestore = !['pruned', 'restored-notices'].includes(e.action) && !e.omitted;
      return `<li data-id="${esc(e.id)}" class="arow" role="option" aria-selected="false">
        <button type="button" class="cb" role="checkbox" aria-checked="false" aria-label="Select: ${esc(e.summary)}">${icon('check', 's')}</button>
        <span class="aic" aria-hidden="true">${icon(ai, 's')}</span>
        <span class="atext"><strong>${esc(e.summary)}</strong>${L[e.id] ? `<span class="chip acc lblchip">${icon('label', 's')}${esc(L[e.id])}</span>` : ''}<span class="cap">${esc(aw)} · ${esc(e.area || '')} · <time datetime="${iso(e.at)}" title="${esc(full(e.at))}">${esc(ago(e.at))}</time></span>
          ${labelling === e.id ? `<span class="lbled"><label class="field"><span class="vh">Label for this entry</span><input type="text" maxlength="80" value="${esc(L[e.id] || '')}" placeholder="A label, such as Before the trip" data-lbl-in></label><button type="button" class="btn tone" data-h-act="lsave" data-for="${esc(e.id)}">${icon('save', 's')}Save</button><button type="button" class="btn text" data-h-act="lcancel">${icon('x', 's')}Cancel</button></span>` : ''}
          ${d ? `<table class="diff"><caption class="vh">What changed</caption><thead><tr><th scope="col">Setting</th><th scope="col">Before</th><th scope="col">After</th></tr></thead><tbody>${d.map((x) => `<tr><th scope="row">${esc(x.field)}</th><td>${esc(shownVal(x.before))}</td><td>${esc(shownVal(x.after))}</td></tr>`).join('') || '<tr><td colspan="3">Nothing to compare.</td></tr>'}</tbody></table>` : ''}</span>
        <span class="rowacts">
          ${e.before !== undefined && !['pruned'].includes(e.action) && !e.omitted ? `<button type="button" class="ibtn" data-h-act="diff" data-for="${esc(e.id)}" aria-expanded="${open.has(e.id)}" aria-label="Show what changed" title="Show what changed">${icon('swap', 's')}</button>` : ''}
          <button type="button" class="ibtn" data-h-act="label" data-for="${esc(e.id)}" aria-label="Label this entry" title="Label this entry">${icon('label', 's')}</button>
          ${canRestore ? `<button type="button" class="btn text" data-h-act="restore" data-for="${esc(e.id)}" aria-label="Restore" title="Restore">${icon('undo', 's')}<span>Restore</span></button>` : ''}
        </span></li>`;
    }).join('');
    $('[data-empty]', hCard).hidden = m.length > 0;
    $('[data-empty]', hCard).textContent = R.history().length ? 'No entry matches these filters.' : 'No change yet. Change a setting and it shows here.';
    $('[data-h-count]', hCard).textContent = `${m.length} of ${R.history().length}`;
    pager($('[data-pager]', hCard), hPage, pages, (p) => { hPage = p; drawHist(); });
    hSel.sync();
    const li = labelling && $(`[data-lbl-in]`, hList); if (li) li.focus();
  }
  $('[data-acts]', hCard).addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) { act = b.dataset.act; hPage = 0; drawHist(); } });
  const fromIn = $('[data-from]', hCard); const toIn = $('[data-to]', hCard);
  const setDates = (f, t) => { from = f; to = t; fromIn.value = f; toIn.value = t; hPage = 0; drawHist(); };
  fromIn.addEventListener('change', () => setDates(fromIn.value, toIn.value));
  toIn.addEventListener('change', () => setDates(fromIn.value, toIn.value));
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  $('[data-quick]', hCard).addEventListener('click', (e) => {
    const b = e.target.closest('[data-days]'); if (!b) return;
    const n = Number(b.dataset.days);
    for (const x of $$('[data-days]', hCard)) x.setAttribute('aria-pressed', String(x === b));
    if (!n) setDates('', ''); else { const d = new Date(); d.setDate(d.getDate() - (n - 1)); setDates(ymd(d), ymd(new Date())); }
  });
  const histRows = (list) => {
    const L = labels(); const omitted = [];
    const strip = (key, v) => {
      if (key !== 'bsg-school' || !v) return v;
      try { const o = JSON.parse(v); if (o && o.lock) { delete o.lock; omitted.push('the School mode PIN or password check value'); return JSON.stringify(o); } } catch { /* not JSON */ }
      return v;
    };
    const rows = list.map((e) => ({ id: e.id, time: iso(e.at), at: e.at, area: e.area || '', action: e.action, summary: e.summary, label: L[e.id] || null, key: e.key, before: strip(e.key, e.before ?? null), after: strip(e.key, e.after ?? null), from: e.from || null, count: e.count ?? null }));
    return { rows, omitted };
  };
  const hFilter = () => [act !== 'all' ? `action: ${ACTIONS[act][0]}` : '', from ? `from ${from}` : '', to ? `to ${to}` : '', hQ ? `history search: ${hQ}` : '', headQ ? `search: ${headQ}` : ''].filter(Boolean).join(', ') || 'none';
  hCard.addEventListener('click', (e) => {
    const b = e.target.closest('[data-h-act]');
    if (!b) return;
    const a = b.dataset.hAct; const id = b.dataset.for;
    if (a === 'diff') { open.has(id) ? open.delete(id) : open.add(id); drawHist(); }
    if (a === 'label') { labelling = labelling === id ? null : id; drawHist(); }
    if (a === 'lcancel') { labelling = null; drawHist(); }
    if (a === 'lsave') { const v = $('[data-lbl-in]', hList).value; R.setLabel(id, v); labelling = null; toast(say(v.trim() ? 'Label saved' : 'Label removed')); }
    if (a === 'restore') { const r = R.restore(id); toast(say(r.ok ? r.said : r.why), { kind: r.ok ? 'ok' : 'info' }); }
    if (a === 'export' || a === 'exportall') {
      const list = a === 'export' ? hSel.picked() : hMatch();
      const { rows, omitted } = histRows(list);
      openExport({ title: 'History of your changes', source: 'history', file: 'history', columns: HIST_COLS, rows, what: plural(rows.length, a === 'export' ? 'selected entry' : 'entry', a === 'export' ? 'selected entries' : 'entries'), filter: hFilter(), omitted });
    }
    if (a === 'restoremany') {
      const picked = hSel.picked().slice().sort((x, y) => x.at - y.at);
      const first = new Map(); const skipped = [];
      for (const e of picked) {
        if (e.action === 'pruned' || e.action === 'restored-notices' || e.omitted) { skipped.push(`${e.summary}: cannot be restored`); continue; }
        const k = e.action === 'cleared-notices' ? e.id : e.key;
        if (first.has(k)) { skipped.push(`${e.summary}: an older selected entry for ${e.area} sets that value`); continue; }
        first.set(k, e);
      }
      const go = [...first.values()];
      preview({ title: `Restore ${plural(go.length, 'entry', 'entries')}?`, lines: go.map((e) => `${e.area}: back to the value before "${e.summary}"`), skipped, goLabel: `Restore ${plural(go.length, 'entry', 'entries')}`, goIcon: 'undo',
        go: () => { let ok = 0; const why = []; for (const e of go) { const r = R.restore(e.id); if (r.ok) ok++; else why.push(`${e.area}: ${r.why}`); } toast(say(`Restored ${ok} of ${go.length}.${why.length ? ' Not restored: ' + why.join('; ') : ''}`), { kind: why.length ? 'warn' : 'ok' }); } });
    }
    if (a === 'labelmany') {
      const picked = hSel.picked();
      askText({ title: `Label ${plural(picked.length, 'entry', 'entries')}`, label: 'Label', hint: 'Leave it empty to remove their labels.', placeholder: 'A label, such as Before the trip',
        go: (v) => { for (const e of picked) R.setLabel(e.id, v); toast(say(`${v.trim() ? 'Labelled' : 'Removed the label from'} ${plural(picked.length, 'entry', 'entries')}`)); } });
    }
    if (a === 'prune') {
      const v = $('[data-prune-date]', hCard).value;
      if (!v) { toast(say('Pick a date first: entries before it are removed.'), { kind: 'info' }); $('[data-prune-date]', hCard).focus(); return; }
      const cut = dayStart(v); const n = R.history().filter((e) => e.at < cut).length;
      if (!n) { toast(say('No entry is older than that date.'), { kind: 'info' }); return; }
      confirmKeys({
        ask: `<strong>${esc(`Remove ${plural(n, 'history entry', 'history entries')} from before ${v}?`)}</strong> ${esc('This cannot be undone: pruned entries are not kept anywhere. Export them first if you want a copy.')}`,
        slideLabel: `Slide all the way to remove ${plural(n, 'entry', 'entries')}`, armedLine: `Both keys turned. Armed: slide all the way to remove ${plural(n, 'entry', 'entries')}.`, doneLine: 'The slide reached the end. Pruning now.', keepLabel: 'Keep them',
        fire: () => { const c = R.prune(cut); hSel.clear(); toast(say(`Removed ${plural(c, 'history entry', 'history entries')}`)); },
      });
    }
  });
  hList.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-lbl-in]')) { e.preventDefault(); $('[data-h-act="lsave"]', hList).click(); } if (e.key === 'Escape' && e.target.matches('[data-lbl-in]')) { labelling = null; drawHist(); } });

  // ------------------------------------------------ settings export and every import
  $('[data-set-export]', page).addEventListener('click', () => {
    const { rows, omitted } = R.settingsRows();
    openExport({ title: 'Settings of this website', source: 'settings', file: 'settings', columns: SET_COLS, rows, what: plural(rows.length, 'saved area'), filter: 'none', omitted });
  });
  const fileIn = $('[data-import-file]', page);
  $('[data-import]', page).addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files && fileIn.files[0]; fileIn.value = '';
    if (!f) return;
    if (f.size > 4 * 1048576) { toast(say('That file is larger than 4 MB, so it was not read.'), { kind: 'warn' }); return; }
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    try {
      let text; let hint = ext;
      if (ext === 'zip' || ext === '7z') {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const files = ext === '7z' ? await open7z(f.name, bytes) : X.unzip(bytes);
        if (!files) return;
        const j = files.find((x) => /\.json$/.test(x.name) && !/manifest\.json$/.test(x.name));
        if (!j) throw new Error(`That ${ext === '7z' ? '7z' : 'ZIP'} has no JSON export inside.`);
        text = new TextDecoder().decode(j.data); hint = 'json';
      } else text = await f.text();
      const head = text.slice(0, 400);
      const src = /"source":\s*"(\w+)"|source="(\w+)"|^# source: (\w+)/m.exec(head);
      let source = src ? src[1] || src[2] || src[3] : '';
      if (!source) { const first = text.split('\n')[0]; source = /\bkind\b/.test(first) ? 'notifications' : /\baction\b/.test(first) ? 'history' : /\bvalue\b/.test(first) ? 'settings' : ''; }
      const cols = { notifications: NOTE_COLS, history: HIST_COLS, settings: SET_COLS }[source];
      if (!cols) throw new Error('This file is not a notifications, history or settings export from this website.');
      const got = X.read(text, cols, hint);
      if (source === 'notifications') { const r = R.importNotices(got.items); toast(say(`Imported ${plural(r.done, 'notification')} from ${got.format.toUpperCase()}${r.skipped ? `; skipped ${r.skipped} already here or not valid` : ''}`)); }
      if (source === 'settings') { const r = R.importSettings(got.items); toast(say(r.done ? `Imported ${plural(r.done, 'saved area')}. The page reloads to show it.${r.skipped.length ? ' Skipped: ' + r.skipped.join('; ') : ''}` : `Nothing to import. ${r.skipped.join('; ')}`), { kind: r.done ? 'ok' : 'info' }); }
      if (source === 'history') { const r = R.importHistory(got.items); toast(say(`Imported ${plural(r.done, 'history entry', 'history entries')}${r.skipped ? `; skipped ${r.skipped} already here or not valid` : ''}`)); }
    } catch (e) { toast(say(`That file was not imported: ${e.message}`), { kind: 'problem' }); }
  });

  // ------------------------------------------------ paging and drawing
  function pager(el, at, pages, go) {
    el.hidden = pages <= 1;
    el.innerHTML = `<button type="button" class="ibtn" data-pg="-1" aria-label="Previous page" ${at ? '' : 'disabled'}>${icon('left', 's')}</button><span class="cap">Page ${at + 1} of ${pages}</span><button type="button" class="ibtn" data-pg="1" aria-label="Next page" ${at < pages - 1 ? '' : 'disabled'}>${icon('right', 's')}</button>`;
    el.onclick = (e) => { const b = e.target.closest('[data-pg]'); if (b) go(at + Number(b.dataset.pg)); };
  }
  function draw() { drawNotes(); drawHist(); }
  const headBox = $('.head .search');
  if (headBox) wireSearch(headBox, (st) => { headTest = st.test; headQ = st.q || ''; nPage = 0; hPage = 0; draw(); });
  addEventListener('bsg:notices', drawNotes);
  addEventListener('bsg:history', drawHist);
  addEventListener('storage', (e) => { if (e.key === 'bsg-notices') drawNotes(); if (e.key === 'bsg-history' || e.key === 'bsg-history-labels') drawHist(); });
  setInterval(() => { if (!document.hidden) for (const t of $$('time[datetime]', page)) { const v = Date.parse(t.dateTime); if (v) t.textContent = ago(v); } }, 30000);
  draw();
})();

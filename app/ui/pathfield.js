// Path boxes with a drop helper: type a path, press Browse, or drop a file or folder on the spot
// beside the box. Every path is checked by the main process before it is kept.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const Kit = window.Kit;
  const el = Kit.el;
  const api = window.bsg;

  // kind: 'folder' or 'file'; ext: ['stl'] for a file box. commit(value) saves and returns { ok, error }.
  function create({ label, kind = 'folder', ext = [], value = '', commit, emptyText } = {}) {
    const what = kind === 'file' ? (ext.length ? `.${ext[0]} file` : 'file') : 'folder';
    const notSet = emptyText || `Not set. Drop a ${what}, type a path or Browse.`;
    const input = el('input', { class: 'g-pathin', type: 'text', spellcheck: 'false', 'aria-label': label, placeholder: kind === 'file' ? 'Full path to the file' : 'Full path to the folder' });
    const clear = el('button', { type: 'button', class: 'g-ibtn g-pathclear', title: `Clear ${label}`, 'aria-label': `Clear ${label}` }, Kit.icon('x', 16));
    const box = el('div', { class: 'g-pathbox' }, input, clear);
    const browse = el('button', { type: 'button', class: 'g-btn is-tonal g-pathbrowse' }, Kit.icon('folder', 16), 'Browse');
    const zoneMain = el('b', { text: `Drop a ${what}` });
    const zoneSub = el('small', { text: 'or press to browse' });
    const zone = el('button', { type: 'button', class: 'g-pathdrop', dataset: { pathDrop: kind }, title: `Drop a ${what} here to fill ${label}` },
      el('span', { class: 'g-pathdrop-ic' }, Kit.icon('download', 20)), el('span', { class: 'g-pathdrop-t' }, zoneMain, zoneSub));
    const status = el('p', { class: 'g-pathstat', 'aria-live': 'polite' });
    const root = el('div', { class: 'g-pathfield' }, el('div', { class: 'g-pathrow' }, box, browse, zone), status);
    let current = String(value || '');
    let busy = false;

    function say(text, tone) {
      status.textContent = text;
      status.dataset.tone = tone || '';
    }
    function shown() {
      input.value = current;
      clear.hidden = !current;
      root.classList.toggle('is-set', !!current);
      say(current ? 'In use.' : notSet, current ? 'ok' : '');
    }
    async function keep(next, note) {
      if (busy) return;
      busy = true;
      root.classList.add('is-busy');
      try {
        const r = (await commit(next)) || { ok: true };
        if (!r.ok) { say(r.error || 'That path cannot be used.', 'danger'); input.value = next; return; }
        current = next;
        shown();
        if (note) say(`In use. ${note}`, 'ok');
        if (next) { root.classList.remove('is-landed'); void root.offsetWidth; root.classList.add('is-landed'); }
      } finally {
        busy = false;
        root.classList.remove('is-busy');
      }
    }
    async function pick() {
      const r = await api.paths.browse({ kind, ext, title: `Choose the ${label.toLowerCase()}`, from: current });
      if (r && r.canceled) return;
      if (!r || !r.ok) { say((r && r.error) || 'That path cannot be used.', 'danger'); return; }
      await keep(r.path, r.note);
    }

    input.addEventListener('change', () => keep(input.value.trim()));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); keep(input.value.trim()); } if (e.key === 'Escape') { input.value = current; shown(); } });
    clear.addEventListener('click', () => keep(''));
    browse.addEventListener('click', pick);
    zone.addEventListener('click', pick);

    // A drop on the spot (or the box) fills the path. A drop elsewhere on the page does what it always did.
    const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    for (const t of [zone, box]) {
      t.addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); root.classList.add('is-over'); } });
      t.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'link'; root.classList.add('is-over'); } });
      t.addEventListener('dragleave', (e) => { if (!t.contains(e.relatedTarget)) root.classList.remove('is-over'); });
      t.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); root.classList.remove('is-over'); dropped(e.dataTransfer.files); });
    }
    async function dropped(files) {
      const list = [...(files || [])];
      if (!list.length) return;
      if (list.length > 1) { say(`Drop one ${what} at a time. ${list.length} were dropped, so nothing changed.`, 'danger'); return; }
      const p = api.paths.forDrop(list[0]);
      if (!p) { say('That drop did not carry a path on this computer, so nothing changed.', 'danger'); return; }
      const r = await api.paths.check(p, { kind, ext });
      if (!r.ok) { say(r.error, 'danger'); return; }
      await keep(r.path, r.note);
    }

    shown();
    return {
      el: root, input,
      set(v) { if (document.activeElement !== input && !busy) { current = String(v || ''); shown(); } },
      drop: dropped,
      say,
    };
  }

  window.BsgPathField = { create };
}());

// The bambu-studio-glass command, from the window's side. Files a start was asked to open are
// opened once the window is ready; a later start of the command hands its files over here. The
// Command line page (Preferences, General) shows the command, what it takes, and the PATH
// entries, marking the one setup added. It never changes PATH; setup and uninstall do that.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
(function () {
  const ui = window.bsgUi;
  const api = window.bsg && window.bsg.cli;
  if (!ui || !api) return;
  const { el } = Kit;
  const EXAMPLE = (cmd) => `${cmd} "Cable clip x12.3mf" --plate 2 --printer "P1S, office"`;

  // ---------- Opening what the command named ----------
  let queue = Promise.resolve();
  function findPrinter(name) {
    const list = (ui.printers && ui.printers().list) || [];
    const n = name.toLowerCase();
    return list.find((p) => String(p.name || '').toLowerCase() === n) || list.find((p) => String(p.name || '').toLowerCase().includes(n)) || null;
  }
  async function run(r) {
    if (!r) return;
    const problems = [...(r.problems || [])];
    let opened = 0;
    for (const it of r.items || []) {
      try {
        if (it.kind === 'project' && r.plate) {
          const ok = await ui.openProjectInPrepare(it.path, { show: r.plate });
          if (ok && ok.ok !== false) opened++;
        } else { await ui.openFile(it.kind, it.path); opened++; }
      } catch (e) { problems.push(`${it.name} could not be opened: ${e && e.message || 'unknown problem'}`); }
    }
    if (r.printer) {
      const p = findPrinter(r.printer);
      if (p) {
        ui.selectPrinter(p.id);
        if (!opened) ui.showWorkspace('device');
        Kit.toast(`Picked the printer ${p.name}${opened ? ' on Device' : ''}.`, { tone: 'ok' });
      } else problems.push(`No saved printer is called ${r.printer}.`);
    }
    if (problems.length) Kit.toast(problems.slice(0, 4).join(' '), { error: true, action: { label: 'Command line', icon: 'code', run: open } });
  }
  const take = (r) => { queue = queue.then(() => run(r)).catch(() => {}); return queue; };
  ui.ready.then(() => setTimeout(async () => take(await api.take()), 0));
  api.onOpen((r) => take(r));

  // ---------- The Command line page ----------
  async function copy(text, label) {
    try { await navigator.clipboard.writeText(text); Kit.toast(`Copied ${label}.`); } catch { Kit.toast('The clipboard could not be reached. Select the text and copy it instead.', { error: true }); }
  }

  async function open() {
    const info = await api.path();
    const windows = info.platform === 'win32';
    const cmd = info.command;
    const status = windows
      ? (info.onPath && info.found ? ['On your PATH', 'is-ok', 'check'] : info.found ? ['Launcher found, not on PATH', 'is-warn', 'warn'] : ['Not added yet', 'is-warn', 'warn'])
      : ['Added by Windows setup', '', 'info'];
    const where = windows
      ? `One launcher in ${info.dir}. Updates reuse the same entry, and uninstalling removes only this entry.`
      : 'Windows setup adds one launcher to your PATH. On this computer, start the app with the same arguments.';

    const list = el('div', { class: 'g-cl-list', role: 'list' });
    const count = el('span', { class: 'g-chip g-cl-count', 'aria-live': 'polite' });
    const search = Kit.search({ label: 'PATH entries', placeholder: 'Search your PATH', onChange: draw });
    function draw() {
      const m = search.matcher();
      const shown = info.entries.filter((e) => m.test(e.path));
      count.textContent = `${shown.length} of ${info.entries.length}`;
      list.replaceChildren(...(shown.length ? shown.map((e, i) => el('div', { class: 'g-cl-row' + (e.ours ? ' is-ours' : ''), role: 'listitem', style: { '--i': String(Math.min(i, 12)) } },
        Kit.icon('folder', 18),
        el('span', { class: 'g-mono g-cl-path', title: e.path, text: e.path }),
        el('span', { class: 'g-chip' + (e.ours ? ' is-ok' : ''), text: e.ours ? 'Added by setup' : 'Untouched' }))) :
        [el('div', { class: 'g-none', text: info.entries.length ? 'No PATH entry matches this search.' : 'Your PATH is empty.' })]));
    }
    draw();

    const checks = ['Quotes, spaces and commas reach the app as typed', 'Long, missing or variable-based PATH entries are left as they are', 'A portable copy never edits PATH'];
    const body = el('div', { class: 'g-cl' },
      el('p', { class: 'g-cl-lead', text: 'Setup puts one command on your PATH by itself. There is nothing to tick.' }),
      el('section', { class: 'g-cl-card g-cl-cmd' },
        el('span', { class: 'g-cl-badge' }, Kit.icon('code', 22)),
        el('div', { class: 'g-cl-what' }, el('strong', { text: `The ${cmd} command` }), el('small', { text: where })),
        el('span', { class: 'g-chip ' + status[1] }, Kit.icon(status[2], 14), status[0])),
      info.error ? el('p', { class: 'g-cap is-warn', text: info.error }) : null,
      el('section', { class: 'g-cl-card' },
        el('div', { class: 'g-cl-head' }, el('h3', { text: windows ? 'Your PATH' : 'PATH on this computer' }), count),
        search.el, list),
      el('section', { class: 'g-cl-card g-cl-example' },
        el('div', { class: 'g-cl-head' }, el('h3', {}, Kit.icon('key', 18), 'One launcher, arguments unchanged')),
        el('pre', { class: 'g-mono g-cl-code', text: EXAMPLE(cmd) }),
        el('ul', { class: 'g-cl-checks' }, ...checks.map((c) => el('li', {}, Kit.icon('check', 16), c))),
        el('details', { class: 'g-cl-help' }, el('summary', { text: 'Everything the command takes' }), el('pre', { class: 'g-mono g-cl-code', text: info.help }))));
    await Kit.dialog({ title: 'Use Bambu Studio Glass from any terminal', wide: true, body, actions: [
      { label: 'Copy the example', value: 'copy', kind: 'tonal', icon: 'copy' },
      { label: 'Done', value: null, kind: 'filled', cta: true },
    ] }).then((v) => { if (v === 'copy') copy(EXAMPLE(cmd), 'the example command'); });
  }

  ui.commandLine = { open, run: take };
  ui.addCommand({ label: 'Command line: use the app from any terminal', run: open });
})();

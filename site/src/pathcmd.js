// The page "Command on PATH example": the installer's PATH step and the bambu-studio-glass command,
// run on a sample user PATH in this tab with the app's own rules (pathcmd-core.js). Setup adds one
// entry, a second install changes nothing, uninstall removes only that entry, and a terminal finds
// the command only once it was opened after setup. Nothing on the computer is changed.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-pc]');
  const B = window.BSG;
  const P = window.BSG_PATHCMD;
  if (!root || !B || !P) return;
  const { $, $$, icon, esc, toast } = B;
  const version = root.dataset.version || '0.1.0';
  const bin = P.binDir(P.LOCAL);
  const exe = P.exeIn(P.LOCAL, version);
  const cwd = 'C:\\Users\\you\\Prints';
  const motion = () => document.documentElement.dataset.motion === 'full';
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };

  let kind = 'user';
  let installed = false;
  let windowOpen = false;
  let termPath = '';
  const area = $('[data-pc-path]', root);
  const res = $('[data-pc-res]', root);
  const list = $('[data-pc-entries]', root);
  const count = $('[data-pc-count]', root);
  const stateChip = $('[data-pc-state]', root);
  const out = $('[data-pc-out]', root);
  const termNote = $('[data-pc-termnote]', root);
  const argsBox = $('[data-pc-args]', root);
  const line = $('[data-pc-line]', root);

  const chip = (cls, ic, text) => `<span class="chip ${cls}">${icon(ic, 's')}<span>${esc(text)}</span></span>`;
  const drawEntries = (flash) => {
    const rows = P.entries(area.value, bin);
    count.textContent = `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`;
    list.innerHTML = rows.map((r, i) => {
      const chips = [r.ours ? chip('ok', 'verified', 'Added by setup') : '', r.variable ? chip('', 'text', 'Variable, left as written') : '', r.long ? chip('', 'info', 'Long, left whole') : ''].join('');
      return `<li data-item data-text="${esc(r.path)}" class="pcent${r.ours ? ' ours' : ''}${r.ours && flash ? ' fresh' : ''}"><span class="pcn" aria-hidden="true">${i + 1}</span><code class="pcp">${esc(r.path)}</code>${chips ? `<span class="pcchips">${chips}</span>` : ''}</li>`;
    }).join('');
    document.dispatchEvent(new Event('bsg:lists'));
    const ours = rows.some((r) => r.ours);
    installed = ours;
    stateChip.className = `chip ${ours ? 'ok' : 'warn'}`;
    stateChip.innerHTML = `${icon(ours ? 'okcircle' : 'flag', 's')}<span>${ours ? 'Command on PATH' : 'Not on PATH'}</span>`;
  };

  const act = (what) => {
    if (kind === 'portable') {
      say(res, 'A portable .exe never edits PATH, so nothing changed. Run it by its full path, or install with Setup.exe to get the command.', 'warn');
      return;
    }
    const before = area.value;
    if (area.value.length > 32767) { say(res, 'This PATH is longer than Windows allows for one value, so setup leaves it as it is and writes a line to path-setup.log.', 'bad'); return; }
    const after = what === 'remove' ? P.removeEntry(before, bin) : P.addEntry(before, bin);
    area.value = after;
    const others = P.entries(after, bin).filter((e) => !e.ours).length;
    if (what === 'remove') {
      say(res, after === before ? 'There was no entry from setup, so PATH is unchanged.' : `Uninstall removed only its own entry and the launcher. The other ${others} entries are exactly as written.`, after === before ? 'warn' : 'ok');
    } else if (after === before) {
      say(res, what === 'update' ? 'Update kept the same entry, so PATH is unchanged. The launcher now points at the new version.' : 'The entry is already there, so PATH is unchanged.', 'ok');
    } else {
      say(res, `Setup added one entry at the end. The other ${others} entries are exactly as written, and variables stay unexpanded.`, 'ok');
    }
    drawEntries(after !== before);
    if (after !== before) termNote.textContent = 'PATH changed. A terminal that was already open keeps the PATH it started with: open a new terminal.';
  };

  // Terminal
  const print = (cls, text) => {
    const li = document.createElement('li');
    li.className = cls;
    li.textContent = text;
    out.append(li);
    while (out.children.length > 200) out.firstChild.remove();
    out.scrollTop = out.scrollHeight;
  };
  const openTerminal = (first) => {
    termPath = area.value;
    out.textContent = '';
    print('dim', `Windows PowerShell, opened ${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date())} Eastern`);
    print('dim', P.entries(termPath, bin).some((e) => e.ours) ? 'This terminal read PATH with the command on it.' : 'This terminal read PATH without the command.');
    termNote.textContent = first ? 'The terminal reads PATH once, when it opens.' : 'New terminal opened with the PATH as it is now.';
  };
  const showArgs = (r) => {
    if (!r || !r.args) { argsBox.innerHTML = '<p class="cap">Run a command to see the arguments the app receives.</p>'; return; }
    const parts = [`<span class="lbl">Arguments the app receives</span><ol class="pcargs">${r.args.length ? r.args.map((a) => `<li><code>${esc(a)}</code></li>`).join('') : '<li class="cap">none</li>'}</ol>`];
    if (r.req) {
      const rows = [];
      if (r.opens && r.opens.length) rows.push(...r.opens.map((o) => `<li>${icon('file', 's')}<span><strong>${esc(o.name)}</strong><span class="cap">${esc(o.kind)}, ${esc(o.path)}</span></span></li>`));
      if (r.req.plate) rows.push(`<li>${icon('grid', 's')}<span><strong>Plate ${r.req.plate}</strong><span class="cap">shown first</span></span></li>`);
      if (r.req.printer) rows.push(`<li>${icon('desktop', 's')}<span><strong>${esc(r.req.printer)}</strong><span class="cap">opened on Device</span></span></li>`);
      if (rows.length) parts.push(`<span class="lbl">What opens</span><ul class="pcopen">${rows.join('')}</ul>`);
    }
    argsBox.innerHTML = parts.join('');
  };
  const runLine = (text) => {
    text = String(text || '').slice(0, 2000);
    print('cmd', `PS ${cwd}> ${text}`);
    const r = P.run(text, { termPath, bin, version, cwd, windowOpen });
    if (r.kind === 'empty') return;
    for (const l of r.lines) print(r.exit || r.kind === 'missing' || r.kind === 'other' ? 'err' : '', l);
    if (r.kind === 'missing') {
      print('dim', installed ? 'The command is on PATH now, but this terminal opened before that. Open a new terminal.' : 'Install first: setup puts the command on PATH.');
    }
    if (r.req && (r.req.action === 'open' || (!r.req.action && !r.lines.length))) {
      if (r.handedOver) print('ok', `Handed ${r.opens.length || 'the request'}${r.opens.length ? (r.opens.length === 1 ? ' file' : ' files') : ''} to the window that is already open.`);
      else if (r.req.action === 'open') { windowOpen = true; print('ok', 'Bambu Studio Glass opened.'); }
      else { windowOpen = true; print('ok', 'Bambu Studio Glass opened with no files.'); }
      drawWindow();
    }
    showArgs(r);
  };
  const win = $('[data-pc-win]', root);
  const drawWindow = () => {
    win.className = `chip ${windowOpen ? 'ok' : ''}`;
    win.innerHTML = `${icon(windowOpen ? 'desktop' : 'circle', 's')}<span>${windowOpen ? 'App window open' : 'App window closed'}</span>`;
    $('[data-pc-close]', root).hidden = !windowOpen;
  };

  // Wiring
  B.wireCombo($('[data-pc-kind] .combo', root), (v) => {
    kind = v;
    $('[data-pc-kindcap]', root).textContent = v === 'portable'
      ? 'Runs from any folder and never edits PATH. Start it by its full path.'
      : 'Setup.exe installs for you alone, with no administrator rights, and puts one command on your PATH.';
    for (const b of $$('[data-pc-act]', root)) b.disabled = v === 'portable' && b.dataset.pcAct !== 'install';
  });
  for (const b of $$('[data-pc-act]', root)) b.addEventListener('click', () => act(b.dataset.pcAct));
  $('[data-pc-reset]', root).addEventListener('click', () => { area.value = P.SAMPLE_PATH; res.hidden = true; drawEntries(false); toast('The sample PATH is back.'); });
  area.addEventListener('input', () => drawEntries(false));
  $('[data-pc-newterm]', root).addEventListener('click', () => openTerminal(false));
  $('[data-pc-close]', root).addEventListener('click', () => { windowOpen = false; drawWindow(); print('dim', 'The app window was closed.'); });
  $('[data-pc-run]', root).addEventListener('click', () => { runLine(line.value); });
  line.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runLine(line.value); } });
  for (const b of $$('[data-pc-ex]', root)) b.addEventListener('click', () => { line.value = b.dataset.pcEx; runLine(line.value); line.focus(); });
  $('[data-pc-clear]', root).addEventListener('click', () => { out.textContent = ''; showArgs(null); });
  $('[data-pc-dl]', root).addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([P.launcherText(exe)], { type: 'text/plain' }));
    a.download = `${P.COMMAND}.cmd`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    toast('Saved the launcher file. Setup writes the same file in your profile.');
  });
  $('[data-pc-launcher]', root).textContent = P.launcherText(exe).replace(/\r\n/g, '\n').trim();
  $('[data-pc-bin]', root).textContent = bin;
  $('[data-pc-help]', root).textContent = P.helpText();

  area.value = P.SAMPLE_PATH;
  drawEntries(false);
  drawWindow();
  openTerminal(true);
  showArgs(null);
  if (motion()) root.classList.add('pcready');
})();

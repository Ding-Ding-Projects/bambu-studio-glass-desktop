// The page "Virtual disk examples": the Virtual disk manager on sample disks, with real VHDX and VHD
// files written in this tab (Create a disk, Quick pack) and disk files of the person's own read in this
// tab (Open a disk file). Nothing is uploaded or stored (rules in vdisk-core.js).
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-vd]');
  const B = window.BSG;
  const V = window.BSG_VD;
  if (!root || !B || !V) return;
  const { $, $$, toast, icon } = B;
  const MB = V.MB;
  const motion = () => document.documentElement.dataset.motion === 'full';
  const saveBlob = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  };
  const flip = (btn) => { const on = btn.getAttribute('aria-checked') !== 'true'; btn.setAttribute('aria-checked', String(on)); return on; };
  const segOf = (group, onPick) => {
    for (const b of $$('button', group)) b.addEventListener('click', () => {
      for (const o of $$('button', group)) o.setAttribute('aria-pressed', String(o === b));
      onPick(b.dataset.value);
    });
  };
  const safeName = (s, fallback) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback;
  const gbOut = (v) => (v >= 1024 ? `${Math.round((v / 1024) * 100) / 100} TB` : `${v} GB`);

  // ---- Tabs
  const secs = $$('.vdsec', root);
  const tabs = $$('[data-vd-tab]', root);
  const show = (id) => {
    const want = secs.some((s) => s.id === id) ? id : 'disks';
    for (const s of secs) s.hidden = s.id !== want;
    for (const t of tabs) t.setAttribute('aria-current', String(t.dataset.vdTab === want));
  };
  for (const t of tabs) t.addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', `#${t.dataset.vdTab}`); show(t.dataset.vdTab); });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(location.hash.slice(1));

  // ---- Sample disks, as on the design board: name, kind, size GB, used GB, drive letter, kind of chain
  const disks = [
    { name: 'Print archive 2026.vhdx', kind: 'VHDX, dynamic', format: 'vhdx', gb: 64, used: 41, drive: 'P:', set: 0, chain: [['Print archive 2026.vhdx', 'Dynamic, grows as used'], ['Mounted', 'Drive P:, NTFS']] },
    { name: 'Plate exports.vhd', kind: 'VHD, fixed', format: 'vhd', gb: 8, used: 5.2, drive: '', set: 0, chain: [['Plate exports.vhd', 'Fixed, 8 GB allocated'], ['Not mounted', 'Attach to browse']] },
    { name: 'Calibration snapshots.vhds', kind: 'VHD Set, 3 checkpoints', format: 'vhds', gb: 16, used: 6.8, drive: 'Q:', set: 1, chain: [['Base', 'Set created 2 Dec'], ['Checkpoint 1', 'Before flow tuning'], ['Checkpoint 3', 'Current, 9 Dec']] },
    { name: 'Windows 11 test, child.vhdx', kind: 'VHDX, differencing', format: 'vhdx', gb: 127, used: 9.4, drive: '', set: 2, chain: [['Windows 11 base.vhdx', 'Parent, read only'], ['Windows 11 test, child', 'Changes since 8 Dec']] },
    { name: 'Windows 11 base.vhdx', kind: 'VHDX, dynamic parent', format: 'vhdx', gb: 127, used: 22.1, drive: '', set: 0, chain: [['Windows 11 base.vhdx', 'Parent of 1 child'], ['1 child disk', 'Windows 11 test']] },
    { name: 'Bambu Studio Glass setup.iso', kind: 'ISO, read only', format: 'iso', gb: 0.4, used: 0.4, drive: '', set: 3, chain: [['ISO image', '412 MB'], ['Read only', 'Attaches as a DVD drive']] },
  ];
  for (const d of disks) d.attached = !!d.drive;
  let sel = 0;
  let action = 'attach';
  let convTo = 'vhdx';
  let filter = 'all';
  const list = $('[data-vd-items]', root);
  const tone = (d) => (d.set === 1 ? 'acc2' : d.set === 2 ? 'warn' : d.set === 3 ? 'mute' : 'acc');
  const fileOf = (d) => (d.own ? d.name : `D:\\Disks\\${d.name}`);
  const drawList = () => {
    list.innerHTML = '';
    disks.forEach((d, i) => {
      if ((filter === 'attached' && !d.attached) || (filter === 'sets' && d.set !== 1)) return;
      const li = document.createElement('li');
      li.dataset.item = '';
      li.dataset.text = `${d.name} ${d.kind}`;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `vdbtn${i === sel ? ' on' : ''}`;
      b.setAttribute('aria-pressed', String(i === sel));
      b.innerHTML = `<span class="vdav ${tone(d)}">${icon(d.format === 'iso' ? 'globe' : d.set === 1 ? 'history' : d.set === 2 ? 'branch' : 'database', 's')}</span><span class="w"><strong></strong><span class="cap"></span></span><span class="vdst ${d.attached ? 'ok' : ''}">${icon(d.attached ? 'link' : 'circle', 's')}<span></span></span>`;
      $('strong', b).textContent = d.name;
      $('.cap', b).textContent = `${d.kind}, ${d.gb < 1 ? `${Math.round(d.gb * 1024)} MB` : `${d.gb} GB`}${d.own ? ', read from your file' : ''}`;
      $('.vdst span', b).textContent = d.attached ? `Attached${d.drive ? ` as ${d.drive}` : ''}` : 'Not attached';
      b.addEventListener('click', () => { sel = i; action = 'attach'; drawList(); drawSel(); });
      li.append(b);
      list.append(li);
    });
    document.dispatchEvent(new Event('bsg:lists'));
  };
  segOf($('[data-vd-filter]', root), (v) => { filter = v; drawList(); });

  const ring = $('[data-vd-arc]', root);
  const C = 2 * Math.PI * 70;
  ring.style.strokeDasharray = `${C}`;
  const gbIn = $('[data-vd-gb]', root);
  const gbOutEl = $('[data-vd-gbout]', root);
  const hint = $('[data-vd-hint]', root);
  const res = $('[data-vd-res]', root);
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const script = () => {
    const d = disks[sel];
    const lines = V.diskpart(action === 'attach' ? (d.attached ? 'detach' : 'attach') : action, { file: fileOf(d), gb: Number(gbIn.value), readonly: d.format === 'iso', format: convTo });
    $('[data-vd-script]', root).textContent = lines.join('\n');
  };
  const drawSel = () => {
    const d = disks[sel];
    $('[data-vd-name]', root).textContent = d.name;
    $('[data-vd-meta]', root).textContent = `${d.kind}${d.own ? '. Read from your file in this tab.' : `. Sample disk at ${fileOf(d)}`}`;
    $('[data-vd-icon]', root).className = `vdicon ${tone(d)}`;
    const used = d.used;
    $('[data-vd-used]', root).textContent = d.own ? 'Your file' : `${used} GB used`;
    $('[data-vd-of]', root).textContent = `of ${d.gb < 1 ? `${Math.round(d.gb * 1024)} MB` : `${d.gb} GB`}`;
    const frac = d.own ? 1 : Math.min(1, used / d.gb);
    ring.style.strokeDashoffset = `${C * (1 - frac)}`;
    ring.dataset.tone = frac > 0.85 ? 'warn' : 'ok';
    $('[data-vd-chaint]', root).textContent = d.set === 2 ? 'Differencing chain' : d.set === 1 ? 'Checkpoints' : 'Layout';
    const ol = $('[data-vd-chain]', root);
    ol.innerHTML = '';
    d.chain.forEach(([a, b], i) => {
      const li = document.createElement('li');
      li.style.setProperty('--d', `${0.08 * i}s`);
      if (i === d.chain.length - 1) li.className = 'cur';
      li.innerHTML = '<strong></strong><span class="cap"></span>';
      li.firstChild.textContent = a; li.lastChild.textContent = b;
      ol.append(li);
    });
    const at = $('[data-vd-attach]', root);
    $('span', at).textContent = d.attached ? 'Detach' : 'Attach';
    $('[data-vd-merge]', root).hidden = d.set !== 2;
    $('[data-vd-uac]', root).hidden = d.format === 'iso';
    const ro = d.format === 'iso';
    for (const k of ['[data-vd-compact]', '[data-vd-resize]', '[data-vd-convert]']) $(k, root).disabled = ro;
    gbIn.disabled = ro;
    gbIn.min = String(Math.max(1, Math.ceil(d.used)));
    gbIn.max = String(Math.max(256, d.gb * 2));
    gbIn.value = String(Math.max(Number(gbIn.min), Math.round(d.gb)));
    gbOutEl.textContent = gbOut(Number(gbIn.value));
    hint.textContent = ro ? 'An ISO image is read only: it attaches as a DVD drive and cannot be resized or compacted.' : `Shrinking stops at the last used block, so ${Math.ceil(d.used)} GB is the smallest this disk can be.`;
    res.hidden = true;
    script();
  };
  gbIn.addEventListener('input', () => { gbOutEl.textContent = gbOut(Number(gbIn.value)); action = 'resize'; script(); });
  $('[data-vd-attach]', root).addEventListener('click', () => {
    const d = disks[sel];
    action = 'attach'; script();
    d.attached = !d.attached;
    if (d.attached && !d.drive && d.format !== 'iso') d.drive = 'R:';
    if (d.attached && d.format === 'iso') d.drive = 'E:';
    say(res, d.attached ? `${d.name} is attached as ${d.drive} on the sample machine. The lines above do it on Windows.` : `${d.name} is detached. The lines above do it on Windows.`);
    drawList();
    $('span', $('[data-vd-attach]', root)).textContent = d.attached ? 'Detach' : 'Attach';
  });
  $('[data-vd-compact]', root).addEventListener('click', () => {
    const d = disks[sel];
    action = 'compact'; script();
    const before = d.gb; const freed = Math.round((d.gb - d.used) * 0.3 * 10) / 10;
    say(res, d.format === 'vhd' && d.kind.includes('fixed') ? 'A fixed disk is already its full size, so compacting gives nothing back. The lines show what would run.' : `Compacting gives back about ${freed} GB of the ${before} GB file on the sample machine. The disk is attached read only while it runs.`);
  });
  B.wireCombo($('[data-vd-conv] .combo', root), (v) => { convTo = v; action = 'convert'; script(); });
  $('[data-vd-convert]', root).addEventListener('click', () => {
    const d = disks[sel];
    action = 'convert'; script();
    if (d.format === convTo) { say(res, `${d.name} is already a ${convTo.toUpperCase()} file, so there is nothing to convert.`, 'bad'); return; }
    if (convTo === 'vhd' && d.gb > 2040) { say(res, 'A VHD file holds at most 2040 GB, so this disk cannot become one.', 'bad'); return; }
    say(res, `A new ${d.name.replace(/\.[a-z]+$/i, '')}.${convTo} is written beside the original, which is kept. Nothing is replaced.`);
  });
  $('[data-vd-resize]', root).addEventListener('click', () => {
    const d = disks[sel];
    action = 'resize'; script();
    const why = V.resizeCheck({ format: d.format, usedGb: d.used, newGb: Number(gbIn.value) });
    if (why) { say(res, why, 'bad'); return; }
    const was = d.gb; d.gb = Number(gbIn.value);
    say(res, d.gb === was ? 'That is the size it already has.' : `${d.name} is now ${d.gb} GB on the sample machine, from ${was} GB.`);
    drawList(); drawSel();
  });
  $('[data-vd-merge]', root).addEventListener('click', () => {
    const d = disks[sel];
    action = 'merge'; script();
    B.confirmKeys({
      ask: `<strong>Merge ${B.esc(d.name)} into its parent?</strong> The child's changes are written into the parent disk and the child goes away. This cannot be undone. Nothing is typed: turn both keys, then slide all the way.`,
      slideLabel: 'Merge into the parent',
      armedLine: 'Both keys turned. Armed: slide all the way to merge.',
      doneLine: 'Both keys and the full slide are complete. Merge planned.',
      keepLabel: 'Keep both disks',
      fire: () => {
        const parent = disks.find((x) => x.name === 'Windows 11 base.vhdx');
        disks.splice(sel, 1);
        if (parent) { parent.used = Math.round((parent.used + d.used) * 10) / 10; parent.chain = [['Windows 11 base.vhdx', 'Merged, no children'], ['Ready', 'Attach to browse']]; parent.kind = 'VHDX, dynamic'; }
        sel = Math.max(0, disks.indexOf(parent));
        drawList(); drawSel();
        say(res, 'Merge planned on the sample machine. A copy of the parent is kept until it finishes.');
        toast('Merge planned on the sample machine');
      },
    });
  });
  $('[data-vd-copy]', root).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('[data-vd-script]', root).textContent); toast('Copied the diskpart lines'); } catch { toast('Copying was refused. Select the lines and copy them yourself.', { kind: 'warn' }); }
  });

  // ---- Open a disk file of yours: read its start and end in this tab
  $('[data-vd-open]', root).addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const read = async (off, len) => new Uint8Array(await f.slice(off, off + len).arrayBuffer());
    try {
      const info = await V.inspect(read, f.size, f.name);
      if (info.kind === 'Unknown') { toast(`${f.name}: ${info.note}`, { kind: 'warn' }); return; }
      const gb = info.virtualSize ? Math.round((info.virtualSize / (1024 * MB)) * 10) / 10 : 0;
      const kind = `${info.kind}${info.type ? `, ${info.type}` : ''}`;
      const chain = info.parent ? [[info.parent.split(/[\\/]/).pop(), 'Parent'], [f.name, 'This file, differencing']] : [[f.name, `${V.mbText(f.size)} on disk`], ['Virtual size', info.virtualSize ? V.mbText(info.virtualSize) : 'Not stated']];
      disks.push({ name: f.name, kind, format: info.format, gb: gb || Math.round((f.size / (1024 * MB)) * 10) / 10, used: Math.round((f.size / (1024 * MB)) * 10) / 10, drive: '', set: info.type === 'differencing' ? 2 : info.kind === 'VHD Set' ? 1 : info.kind === 'ISO' ? 3 : 0, chain, own: true, attached: false });
      sel = disks.length - 1;
      drawList(); drawSel();
      say(res, `${f.name} is a ${kind} disk${info.virtualSize ? ` of ${V.mbText(info.virtualSize)}` : ''}.${info.note ? ` ${info.note}` : ''} Only its start and end were read.`, info.note ? 'bad' : 'ok');
    } catch (err) { toast(`That file could not be read: ${err.message}`, { kind: 'problem' }); }
  });

  // ---- Create a disk: a real, empty, expandable VHDX or VHD
  let newFmt = 'vhdx';
  const newGb = $('[data-vd-newgb]', root);
  const newName = $('[data-vd-newname]', root);
  const newCap = () => {
    const gb = Number(newGb.value);
    $('[data-vd-newgbout]', root).textContent = gbOut(gb);
    const payload = gb * 1024;
    const start = newFmt === 'vhdx' ? `${3 + Math.ceil(((payload + Math.floor((payload - 1) / 4096)) * 8) / MB)} MB` : V.mbText(1536 + Math.ceil((Math.ceil(payload / 2) * 4) / 512) * 512 + 512);
    $('[data-vd-newcap]', root).textContent = `A ${gbOut(gb)} expandable ${newFmt.toUpperCase()} file starts at ${start} and grows as it is used.`;
    $('[data-vd-newscript]', root).textContent = V.diskpart('create', { file: `D:\\Disks\\${safeName(newName.value, 'New disk')}.${newFmt}`, gb, type: 'expandable' }).join('\n');
  };
  segOf($('[data-vd-fmt]', root), (v) => { newFmt = v; newCap(); });
  newGb.addEventListener('input', newCap);
  newName.addEventListener('input', newCap);
  newCap();
  $('[data-vd-create]', root).addEventListener('click', () => {
    const gb = Number(newGb.value);
    const name = `${safeName(newName.value, 'New disk')}.${newFmt}`;
    const why = V.resizeCheck({ format: newFmt, usedGb: 0, newGb: gb });
    if (why) { toast(why, { kind: 'warn' }); return; }
    const out = newFmt === 'vhdx' ? V.vhdx(gb * 1024 * MB) : V.vhd(gb * 1024 * MB);
    saveBlob(new Blob(out.parts, { type: 'application/octet-stream' }), name);
    disks.push({ name, kind: `${newFmt.toUpperCase()}, dynamic`, format: newFmt, gb, used: Math.round((out.size / (1024 * MB)) * 100) / 100, drive: '', set: 0, chain: [[name, 'Expandable, empty'], ['Not set up', 'Windows asks to set it up when attached']], attached: false });
    sel = disks.length - 1; drawList(); drawSel();
    toast(`${name} is downloading: ${V.mbText(out.size)} now, up to ${gbOut(gb)}`);
  });

  // ---- Quick pack
  const LIMIT = 200 * MB;
  let picked = [];
  let packed = null;
  const steps = $$('[data-vd-step]', root);
  const stepState = (n, text, kind) => { const li = steps[n]; const chip = $('[data-vd-st]', li); chip.textContent = text; chip.className = `chip ${kind || 'mute'}`; li.dataset.state = kind || ''; };
  const resetSteps = () => steps.forEach((_, n) => stepState(n, 'Waiting'));
  const packBtn = $('[data-vd-pack]', root);
  const packRes = $('[data-vd-packres]', root);
  const done = $('[data-vd-done]', root);
  const srcBox = $('[data-vd-src]', root);
  const commonFolder = (fs) => { const firsts = new Set(fs.map((f) => f.path.split('/')[0])); return fs.length && firsts.size === 1 && fs.every((f) => f.path.includes('/')) ? [...firsts][0] : ''; };
  const setPicked = (fs) => {
    picked = fs;
    packed = null;
    done.hidden = true;
    packRes.hidden = true;
    resetSteps();
    const total = fs.reduce((s, f) => s + f.size, 0);
    const folder = commonFolder(fs);
    srcBox.hidden = !fs.length;
    $('[data-vd-srcname]', root).textContent = folder || (fs.length === 1 ? fs[0].path : `${fs.length} files`);
    $('[data-vd-srcmeta]', root).textContent = `${fs.length} ${fs.length === 1 ? 'file' : 'files'}, ${V.mbText(total)}. Becomes ${diskName()}`;
    packBtn.disabled = !fs.length;
    if (total > LIMIT) { say(packRes, `These files come to ${V.mbText(total)}. This page packs up to 200 MB; the app on Windows packs any size.`, 'bad'); packBtn.disabled = true; return; }
    if (fs.length && $('[data-vd-express]', root).getAttribute('aria-checked') === 'true') run();
  };
  const diskName = () => `${safeName($('[data-vd-packname]', root).value || commonFolder(picked) || (picked.length === 1 ? picked[0].path.replace(/\.[^.]+$/, '') : 'Quick pack'), 'Quick pack')}.vhdx`;
  $('[data-vd-packname]', root).addEventListener('input', () => { if (picked.length) $('[data-vd-srcmeta]', root).textContent = $('[data-vd-srcmeta]', root).textContent.replace(/Becomes .*$/, `Becomes ${diskName()}`); });
  const fromList = (fl) => [...fl].map((f) => ({ path: f.webkitRelativePath || f.name, size: f.size, data: f }));
  $('[data-vd-files]', root).addEventListener('change', (e) => { setPicked(fromList(e.target.files)); e.target.value = ''; });
  $('[data-vd-folder]', root).addEventListener('change', (e) => { setPicked(fromList(e.target.files)); e.target.value = ''; });
  const zone = $('[data-vd-zone]', root);
  const walkEntry = (entry, prefix) => new Promise((resolve) => {
    if (entry.isFile) entry.file((f) => resolve([{ path: prefix + f.name, size: f.size, data: f }]), () => resolve([]));
    else if (entry.isDirectory) {
      const r = entry.createReader(); const all = [];
      const more = () => r.readEntries(async (ents) => { if (!ents.length) { const nested = await Promise.all(all.map((x) => walkEntry(x, `${prefix}${entry.name}/`))); resolve(nested.flat()); return; } all.push(...ents); more(); }, () => resolve([]));
      more();
    } else resolve([]);
  });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', async (e) => {
    e.preventDefault(); zone.classList.remove('over');
    const items = [...(e.dataTransfer.items || [])].map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    const fs = items.length ? (await Promise.all(items.map((x) => walkEntry(x, '')))).flat() : fromList(e.dataTransfer.files);
    setPicked(fs);
  });
  $('[data-vd-express]', root).addEventListener('click', (e) => flip(e.currentTarget));
  $('[data-vd-sample]', root).addEventListener('click', () => {
    const enc = new TextEncoder();
    const plate = (n) => enc.encode(`; Hinge bracket set, plate ${n}\n${Array.from({ length: 4000 }, (_, i) => `G1 X${(i % 200) + 10} Y${(i * 7) % 200} E${(i * 0.013).toFixed(3)}`).join('\n')}\n`);
    const fs = [
      ...[1, 2, 3].map((n) => { const b = plate(n); return { path: `Hinge bracket set/plate ${n}.gcode`, size: b.length, data: b }; }),
      ((b) => ({ path: 'Hinge bracket set/notes.txt', size: b.length, data: b }))(enc.encode('Print with the hinge pins upright. Ink: PLA, white.\n')),
      ((b) => ({ path: 'Hinge bracket set/photos/fit check.txt', size: b.length, data: b }))(enc.encode('A sample file standing in for a photo.\n')),
    ];
    setPicked(fs);
  });
  const sha = async (buf) => { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf)); return [...h].map((x) => x.toString(16).padStart(2, '0')).join(''); };
  const bytesOf = async (d) => (d instanceof Uint8Array ? d : new Uint8Array(await d.arrayBuffer()));
  const pause = (ms) => new Promise((r) => setTimeout(r, motion() ? ms : 0));
  let running = false;
  const run = async () => {
    if (running || !picked.length) return;
    running = true; packBtn.disabled = true; done.hidden = true; packRes.hidden = true; resetSteps();
    try {
      const total = picked.reduce((s, f) => s + f.size, 0);
      stepState(0, 'Working', 'acc'); await pause(350);
      const planned = V.packEstimate(total);
      stepState(0, V.mbText(planned), 'ok');
      stepState(1, 'Working', 'acc'); await pause(300);
      const lay = V.packLayout(picked, { label: diskName().replace(/\.vhdx$/, '').replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 11) || 'QUICK PACK', when: new Date(), planned });
      stepState(1, 'New file', 'ok');
      stepState(2, 'Working', 'acc'); await pause(400);
      const out = V.vhdx(lay.disk, lay.extents);
      const blob = new Blob(out.parts, { type: 'application/octet-stream' });
      stepState(2, lay.grew ? 'Grew' : 'Copied', 'ok');
      stepState(3, 'Working', 'acc');
      const back = V.readFat32Files(V.readVhdx(new Uint8Array(await blob.arrayBuffer())).read);
      const byPath = new Map(back.files.map((f) => [f.path, f]));
      let ok = 0;
      for (const f of picked) { const g = byPath.get(f.path.split(/[\\/]+/).filter(Boolean).join('/')); if (g && (await sha(g.bytes)) === (await sha(await bytesOf(f.data)))) ok++; }
      stepState(3, `${ok} of ${picked.length}`, ok === picked.length ? 'ok' : 'bad');
      stepState(4, 'Untouched', 'ok');
      packed = { blob, name: diskName() };
      $('[data-vd-donet]', root).textContent = `${packed.name} is ready`;
      $('[data-vd-donec]', root).textContent = lay.grew ? `Planned ${V.mbText(lay.planned)}. The files needed more, so the disk grew to ${V.mbText(lay.disk)} without asking.` : `A ${V.mbText(lay.disk)} disk with a FAT32 volume. The file is ${V.mbText(blob.size)} because empty space takes none.`;
      $('[data-vd-planned]', root).textContent = V.mbText(lay.planned);
      $('[data-vd-grew]', root).textContent = lay.grew ? `Grew to ${V.mbText(lay.disk)}` : 'Not needed';
      $('[data-vd-verified]', root).textContent = `${ok} of ${picked.length} files match by SHA-256`;
      done.hidden = false;
      done.classList.remove('yay'); void done.offsetWidth; done.classList.add('yay');
      $('[data-vd-dl]', root).hidden = ok !== picked.length;
      if (ok !== picked.length) { packed = null; say(packRes, 'Some files did not read back the same, so the disk is not offered. Try again or pack fewer files.', 'bad'); }
    } catch (err) {
      say(packRes, `Packing stopped: ${err.message}`, 'bad');
    } finally { running = false; packBtn.disabled = !picked.length; }
  };
  packBtn.addEventListener('click', run);
  $('[data-vd-dl]', root).addEventListener('click', () => { if (packed) { saveBlob(packed.blob, packed.name); toast(`${packed.name} is downloading`); } });

  drawList();
  drawSel();
})();

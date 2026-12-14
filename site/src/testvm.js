// The page "Test machine examples": throwaway test machines in their groups as samples, with the real
// scripts that make a new machine on VirtualBox or VMware Workstation and that promote and check a lab
// domain controller, written in this tab. Nothing is uploaded or stored (rules in testvm-core.js).
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-tv]');
  const B = window.BSG;
  const T = window.BSG_VM;
  if (!root || !B || !T) return;
  const { $, $$, toast, icon } = B;
  const saveText = (text, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  };
  const saveAll = (files) => files.forEach((f, n) => setTimeout(() => saveText(f.text, f.name), n * 400));
  const flip = (btn) => { const on = btn.getAttribute('aria-checked') !== 'true'; btn.setAttribute('aria-checked', String(on)); return on; };
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };

  // ---- Sample machines, as on the design board: name, group, provider, guest, state, pinned
  const GROUP_OF = { release: 0, domain: 1, linux: 2 };
  const machines = [
    ['Win11 clean install', 0, 'VirtualBox', 'Windows 11 Pro 24H2', 'Running', true], ['Win11 upgrade from 0.1.0', 0, 'VMware', 'Windows 11 Pro 23H2', 'Off', false],
    ['Win11 offline install', 0, 'VirtualBox', 'Windows 11 Home 24H2', 'Saved', false], ['lab-dc01', 1, 'VMware', 'Server 2025 Desktop', 'Running', true],
    ['lab-files', 1, 'VirtualBox', 'Server 2025 Core', 'Off', false], ['Ubuntu desktop smoke', 2, 'VirtualBox', 'Ubuntu 24.04 Desktop', 'Off', false],
    ['Debian headless', 2, 'VMware', 'Debian 12 Server', 'Off', false],
  ].map(([name, group, provider, guest, state, pinned]) => ({ name, group, provider, guest, state, pinned, throwaway: group === 0 }));
  let sel = 0;
  let grp = 'all';
  const list = $('[data-tv-items]', root);
  const tones = ['tvg0', 'tvg1', 'tvg2'];
  const stateText = (m) => (m.state === 'Running' ? 'Running' : m.state === 'Saved' ? 'Saved' : 'Off');
  const drawList = () => {
    list.innerHTML = '';
    const order = machines.map((m, i) => ({ m, i })).sort((a, b) => Number(b.m.pinned) - Number(a.m.pinned) || a.i - b.i);
    for (const { m, i } of order) {
      if (grp === 'pinned' ? !m.pinned : grp !== 'all' && m.group !== GROUP_OF[grp]) continue;
      const li = document.createElement('li');
      li.dataset.item = '';
      li.dataset.text = `${m.name} ${m.guest} ${T.GROUPS[m.group][1]} ${m.provider}`;
      li.className = 'tvrow';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `vdbtn tvbtn${i === sel ? ' on' : ''}`;
      b.setAttribute('aria-pressed', String(i === sel));
      b.innerHTML = `<span class="vdav ${tones[m.group]}">${icon(m.group === 2 ? 'server' : 'desktop', 's')}</span><span class="w"><strong></strong><span class="cap"></span></span><span class="tvdot ${m.state.toLowerCase()}" aria-hidden="true"></span>`;
      $('strong', b).textContent = m.name;
      $('.cap', b).textContent = `${m.provider}, ${m.guest}, ${stateText(m)}`;
      b.addEventListener('click', () => { sel = i; drawList(); drawSel(); });
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = `btn text tvpin${m.pinned ? ' on' : ''}`;
      pin.setAttribute('aria-pressed', String(m.pinned));
      pin.setAttribute('aria-label', `${m.pinned ? 'Unpin' : 'Pin'} ${m.name}`);
      pin.innerHTML = icon('pinned', 's');
      pin.addEventListener('click', () => { m.pinned = !m.pinned; drawList(); });
      li.append(b, pin);
      list.append(li);
    }
    document.dispatchEvent(new Event('bsg:lists'));
  };
  B.wireCombo($('[data-tv-grp] .combo', root), (v) => { grp = v; drawList(); });

  const res = $('[data-tv-res]', root);
  const power = $('[data-tv-power]', root);
  const drawSel = () => {
    const m = machines[sel];
    const box = $('[data-tv-sel]', root);
    if (!m) { box.hidden = true; return; }
    box.hidden = false;
    $('[data-tv-name]', root).textContent = m.name;
    $('[data-tv-meta]', root).textContent = `${T.GROUPS[m.group][1]}. ${m.provider}, ${m.guest}. ${stateText(m)}${m.throwaway ? '. Throws away its changes on shut down' : ''}. Sample machine.`;
    $('[data-tv-icon]', root).className = `vdicon ${tones[m.group]}`;
    const on = m.state === 'Running';
    power.innerHTML = `${icon(on ? 'x' : 'play', 's')}<span>${on ? 'Shut down' : m.state === 'Saved' ? 'Resume' : 'Start'}</span>`;
    power.className = `btn ${on ? 'tone' : 'fill'} needs-js`;
  };
  power.addEventListener('click', () => {
    const m = machines[sel];
    if (m.state === 'Running') {
      m.state = 'Off';
      say(res, m.throwaway ? `${m.name} shut down and went back to its clean snapshot. On your PC the app does this with the provider's own snapshot command.` : `${m.name} shut down. Its changes are kept.`);
    } else {
      m.state = 'Running';
      say(res, `${m.name} is running, in this example. On your PC the app starts it in ${m.provider} and waits for its guest tools.`);
    }
    drawList(); drawSel();
  });
  $('[data-tv-revert]', root).addEventListener('click', () => {
    const m = machines[sel];
    m.state = 'Off';
    say(res, `${m.name} went back to the snapshot clean, in this example. On your PC that is one snapshot restore, and nothing else on the machine list changes.`);
    drawList(); drawSel();
  });
  $('[data-tv-remove]', root).addEventListener('click', () => {
    const m = machines[sel];
    B.confirmKeys({
      ask: `Delete ${m.name}?`,
      slideLabel: 'Slide to delete the machine',
      armedLine: 'Both keys turned. Slide all the way to delete it.',
      doneLine: `${m.name} is gone from this page`,
      keepLabel: 'Keep it',
      fire: () => {
        machines.splice(sel, 1);
        sel = Math.max(0, Math.min(sel, machines.length - 1));
        drawList(); drawSel();
        say(res, machines.length ? `${m.name} was deleted from this page. On your PC the app deletes only machines it made.` : 'Every sample machine is deleted. Reload the page to get them back.');
      },
    });
  });

  // ---- New throwaway machine
  let provider = 'virtualbox';
  let guest = 'win11';
  const nameIn = $('[data-tv-name-in]', root);
  const ranges = { cpu: $('[data-tv-cpu]', root), mem: $('[data-tv-mem]', root), disk: $('[data-tv-disk]', root) };
  const throwSw = $('[data-tv-throw]', root);
  const openSw = $('[data-tv-open]', root);
  const newRes = $('[data-tv-newres]', root);
  const made = $('[data-tv-made]', root);
  let lastFiles = [];
  const form = () => ({ provider, guest, name: nameIn.value.trim(), cpu: Number(ranges.cpu.value), memGb: Number(ranges.mem.value), diskGb: Number(ranges.disk.value), throwaway: throwSw.getAttribute('aria-checked') === 'true' });
  const drawNeeds = () => {
    const ul = $('[data-tv-needs]', root);
    ul.innerHTML = '';
    T.needs({ provider, guest }).forEach((d, n) => {
      const li = document.createElement('li');
      li.style.setProperty('--d', String(n));
      li.className = d.ok ? 'ok' : 'check';
      li.innerHTML = `<span class="tvmark">${icon(d.ok ? 'check' : 'warn', 's')}</span><span class="w"><span></span>${d.ok ? '' : '<span class="cap"></span>'}</span>`;
      $('.w span', li).textContent = d.label;
      if (!d.ok) $('.cap', li).textContent = `The script checks this on your PC. ${d.fix}`;
      ul.append(li);
    });
    const p = T.PROVIDERS[provider];
    $('#tv-open', root).textContent = `Open in ${p}`;
    $('[data-tv-opencap]', root).textContent = provider === 'vmware' ? 'Opens the console in VMware Workstation after the snapshot is taken.' : 'Opens the new machine in VirtualBox once the script has taken its snapshot.';
  };
  const drawSizes = () => {
    for (const k of Object.keys(ranges)) $(`[data-tv-${k}out]`, root).textContent = ranges[k].value;
  };
  for (const r of Object.values(ranges)) r.addEventListener('input', () => { drawSizes(); newRes.hidden = true; });
  for (const b of $$('[data-tv-prov] button', root)) b.addEventListener('click', () => {
    for (const o of $$('[data-tv-prov] button', root)) o.setAttribute('aria-pressed', String(o === b));
    provider = b.dataset.value; drawNeeds();
  });
  const DEF_DISK = { win11: 64, srv2025: 48, srv2025core: 32, ubuntu: 32, ubuntusrv: 24, debian: 32, debiansrv: 24 };
  B.wireCombo($('[data-tv-guest] .combo', root), (v) => {
    guest = v;
    ranges.disk.value = String(Math.max(16, DEF_DISK[v] || 32));
    if (v === 'win11' && Number(ranges.mem.value) < 4) ranges.mem.value = '4';
    const base = T.guestOf(v).label.replace(/ (Pro|Desktop)\b/, '');
    if (!nameIn.dataset.own) nameIn.value = v === 'win11' ? 'Win11 clean install 2' : `${base} test`;
    drawSizes(); drawNeeds();
  });
  nameIn.addEventListener('input', () => { nameIn.dataset.own = '1'; newRes.hidden = true; });
  throwSw.addEventListener('click', () => flip(throwSw));
  openSw.addEventListener('click', () => flip(openSw));
  $('[data-tv-create]', root).addEventListener('click', () => {
    const f = form();
    const bad = T.nameCheck(f.name, machines.map((m) => m.name)) || T.sizeCheck(f);
    if (bad) { say(newRes, bad, 'bad'); nameIn.focus(); return; }
    newRes.hidden = true;
    lastFiles = T.machineFiles(f);
    const g = T.guestOf(f.guest);
    machines.push({ name: f.name, group: g.os === 'linux' ? 2 : g.server ? 1 : 0, provider: f.provider === 'vmware' ? 'VMware' : 'VirtualBox', guest: g.label, state: 'Off', pinned: false, throwaway: f.throwaway });
    sel = machines.length - 1;
    drawList(); drawSel();
    $('[data-tv-madet]', root).textContent = `The script for ${f.name} is ready`;
    $('[data-tv-madec]', root).textContent = `${lastFiles.map((x) => x.name).join(' and ')} ${lastFiles.length > 1 ? 'are' : 'is'} downloading. Run ${lastFiles[lastFiles.length - 1].name} in PowerShell on your PC: it checks the ISO's SHA-256 with you, asks for the test account's password, and makes ${f.cpu} cores, ${f.memGb} GB memory and ${f.diskGb} GB disk on ${T.PROVIDERS[f.provider]}.`;
    $('[data-tv-madef]', root).textContent = lastFiles[lastFiles.length - 1].name;
    $('[data-tv-script]', root).textContent = lastFiles.map((x) => (lastFiles.length > 1 ? `# ---- ${x.name}\n` : '') + x.text.replace(/\r\n/g, '\n')).join('\n');
    made.hidden = false;
    made.classList.remove('yay'); void made.offsetWidth; made.classList.add('yay');
    saveAll(lastFiles);
    toast(`${f.name} added to the list, and its script is downloading`);
    made.scrollIntoView({ block: 'nearest', behavior: document.documentElement.dataset.motion === 'full' ? 'smooth' : 'auto' });
  });
  $('[data-tv-dlagain]', root).addEventListener('click', () => { if (lastFiles.length) saveAll(lastFiles); });
  $('[data-tv-back]', root).addEventListener('click', () => { made.hidden = true; $('[data-tv-items]', root).closest('.card').scrollIntoView({ block: 'start', behavior: 'auto' }); });
  $('[data-tv-copy]', root).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('[data-tv-script]', root).textContent); toast('Copied the script'); } catch { toast('Copying was refused. Select the lines and copy them yourself.', { kind: 'warn' }); }
  });

  // ---- Domain controller
  const dom = $('[data-tv-dom]', root);
  const domRes = $('[data-tv-domres]', root);
  const dcBtn = $('[data-tv-dcdl]', root);
  const dcShow = $('[data-tv-dcshow]', root);
  const drawDc = () => {
    const c = T.domainCheck(dom.value);
    if (c.error) say(domRes, c.error, 'bad');
    else say(domRes, `NetBIOS name ${c.netbios}.${c.advice ? ` ${c.advice}` : ' A good name for a lab forest.'}`, c.advice ? 'warn' : 'ok');
    dcBtn.disabled = !!c.error;
    const ul = $('[data-tv-health]', root);
    ul.innerHTML = '';
    T.HEALTH(c.domain || 'the domain').forEach((h, n) => {
      const li = document.createElement('li');
      li.style.setProperty('--d', String(n));
      li.innerHTML = `${icon('checklist', 's')}<span></span><span class="chip mute">In dc-health.ps1</span>`;
      $('span', li).textContent = h;
      ul.append(li);
    });
    const s = T.dcScripts(dom.value);
    $('[data-tv-dcscript]', root).textContent = s.error ? s.error : s.files.map((x) => `# ---- ${x.name}\n${x.text.replace(/\r\n/g, '\n')}`).join('\n');
  };
  dom.addEventListener('input', drawDc);
  dcBtn.addEventListener('click', () => {
    const s = T.dcScripts(dom.value);
    if (s.error) return;
    saveAll(s.files);
    toast(`promote-dc.ps1 and dc-health.ps1 for ${s.domain} are downloading`);
  });
  dcShow.addEventListener('click', () => {
    const box = $('[data-tv-dcpre]', root);
    box.hidden = !box.hidden;
    dcShow.setAttribute('aria-expanded', String(!box.hidden));
    $('span', dcShow).textContent = box.hidden ? 'Show the scripts' : 'Hide the scripts';
  });

  drawList(); drawSel(); drawSizes(); drawNeeds(); drawDc();
})();

// The Test machines page: the machines VirtualBox and VMware know on this PC in colour-coded groups
// with pins and search; start, shut down, revert to clean and a two-key delete for the ones this app
// made; a new throwaway machine in one click, its media fetched or found and checked, installed
// unattended with a password made and sealed here, then snapshotted clean; and lab-dc01 set up as a
// domain controller in one run, from install to health checks. Steps only the person can take come last.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const VM = window.BSG_VM;
  const el = Kit.el;
  const api = window.bsg && window.bsg.testvm;
  const root = document.getElementById('ws-testvm');
  if (!root || !api || !VM) return;

  const GROUP = Object.fromEntries([...VM.GROUPS, ['other', 'Not made here']]);
  const DISK = { win11: 64, srv2025: 48, srv2025core: 40, ubuntu: 32, ubuntusrv: 24, debian: 32, debiansrv: 20 };
  const st = {
    platform: 'win32', providers: { virtualbox: {}, vmware: {} }, machines: [], error: '', folder: '', material: false, loaded: false,
    sel: '', group: 'all', mode: 'new', steps: [], made: null, busy: '', hashF: 0,
    sealed: true, host: null, hostAuto: false, hostF: -1, hostErr: '', media: {}, shaIn: '',
    form: { provider: 'virtualbox', name: '', guest: 'win11', cpu: 4, memGb: 8, diskGb: 64, throwaway: true, material: true, licence: false, group: '' },
    dc: { domain: 'lab.local', check: VM.domainCheck('lab.local'), saved: null, copied: false, health: null, busy: '', steps: [], licence: false },
  };
  const put = (node, ...kids) => node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  const motion = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const provName = (p) => VM.PROVIDERS[p] || p;
  const cssVars = (node, vars) => { for (const [k, v] of Object.entries(vars)) node.style.setProperty(k, String(v)); return node; };
  const selected = () => st.machines.find((m) => m.id === st.sel) || null;
  const dcMachine = () => st.machines.find((m) => m.name.toLowerCase() === 'lab-dc01' && m.mine) || null;
  const host = () => (st.platform === 'win32' ? 'Windows host' : st.platform === 'darwin' ? 'macOS host' : 'Linux host');
  const sw = (on, label, onChange, disabled) => {
    const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: !!on, disabled: !!disabled });
    input.addEventListener('change', () => onChange(input.checked));
    return el('span', { class: 'g-switch' }, input, el('span'));
  };
  const freeName = (guest) => {
    const base = { win11: 'Win11 test', srv2025: 'Server test', srv2025core: 'Server core test', ubuntu: 'Ubuntu test', ubuntusrv: 'Ubuntu server test', debian: 'Debian test', debiansrv: 'Debian server test' }[guest] || 'Test machine';
    const taken = new Set(st.machines.map((m) => m.name.toLowerCase()));
    for (let n = 1; ; n++) { const name = n === 1 ? base : `${base} ${n}`; if (!taken.has(name.toLowerCase())) return name; }
  };

  // ---------- Left: the list ----------
  const find = Kit.search({ label: 'Search test machines', placeholder: 'Search test machines', onChange: () => drawList() });
  const groupSel = el('select', { 'aria-label': 'Group', onchange: () => { st.group = groupSel.value; drawList(); } },
    el('option', { value: 'all', text: 'All groups' }), ...Object.entries(GROUP).map(([v, t]) => el('option', { value: v, text: t })));
  const listBox = el('div', { class: 'g-tv-list', role: 'listbox', 'aria-label': 'Test machines' });
  const legend = el('div', { class: 'g-tv-legend' });
  const left = el('section', { class: 'g-glass g-tv-left', dataset: { g: 'panel' } },
    el('div', { class: 'g-tv-head' },
      el('div', { class: 'g-grow' }, el('h2', { text: 'Test machines' }), el('p', { class: 'g-cap', text: 'Throwaway guests in named, colour-coded groups.' })),
      el('button', { type: 'button', class: 'g-ibtn', title: 'Look again', 'aria-label': 'Look again', onclick: () => load() }, Kit.icon('refresh', 18)),
      el('button', { type: 'button', class: 'g-ibtn', title: 'New throwaway machine', 'aria-label': 'New throwaway machine', onclick: () => newForm() }, Kit.icon('plus', 18))),
    find.el, groupSel, listBox, legend);
  Kit.enhance(left);

  const stateTone = (m) => (m.state === 'running' ? 'is-on' : m.state === 'saved' || m.state === 'paused' ? 'is-warn' : '');
  const metaOf = (m) => `${provName(m.provider)}, ${m.label || m.os}, ${m.stateText}`;
  function drawList() {
    const m = find.matcher();
    const shown = st.machines
      .filter((x) => (st.group === 'all' || x.group === st.group) && (m.empty || m.test(x.name) || m.test(metaOf(x))))
      .sort((a, b) => (b.pinned - a.pinned) || (a.state === 'running' ? -1 : 0) - (b.state === 'running' ? -1 : 0) || a.name.localeCompare(b.name));
    listBox.textContent = '';
    for (const x of shown) {
      const on = x.id === st.sel;
      listBox.append(el('div', { class: `g-tv-row is-${x.group}${on ? ' is-sel' : ''}`, role: 'option', 'aria-selected': String(on), tabindex: '0', title: x.name,
        onclick: () => pick(x.id), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(x.id); } } },
      el('span', { class: 'g-tv-bar' }),
      el('span', { class: 'g-grow' },
        el('b', {}, el('span', { class: `g-tv-dot ${stateTone(x)}` }), x.name),
        el('span', { class: 'g-cap', text: metaOf(x) })),
      x.mine ? el('button', { type: 'button', class: `g-ibtn g-tv-pin${x.pinned ? ' is-on' : ''}`, 'aria-pressed': String(x.pinned), 'aria-label': `${x.pinned ? 'Unpin' : 'Pin'} ${x.name}`, title: x.pinned ? 'Unpin' : 'Pin to the top',
        onclick: (e) => { e.stopPropagation(); pin(x); } }, Kit.icon('pin', 16)) : el('span', { class: 'g-chip g-tv-other', text: 'Left alone' })));
    }
    if (!shown.length) {
      const none = !st.providers.virtualbox.found && !st.machines.length
        ? 'VirtualBox is not installed on this PC, so there are no machines to list. Install it from virtualbox.org, or write a VMware Workstation machine.'
        : st.machines.length ? 'No machine matches.' : 'No test machines yet. Make one with New throwaway machine.';
      listBox.append(el('p', { class: 'g-cap g-tv-none', text: none }));
    }
    legend.textContent = '';
    for (const [g, label] of VM.GROUPS) {
      const n = st.machines.filter((x) => x.group === g).length;
      legend.append(el('button', { type: 'button', class: `g-tv-key is-${g}${st.group === g ? ' is-on' : ''}`, 'aria-pressed': String(st.group === g), title: `${n} in ${label}`,
        onclick: () => { st.group = st.group === g ? 'all' : g; groupSel.value = st.group; groupSel.dispatchEvent(new Event('g-sync')); drawList(); } },
      el('span', { class: 'g-tv-kdot' }), label, el('span', { class: 'g-tv-kn', text: String(n) })));
    }
    if (st.group !== groupSel.value) groupSel.value = st.group;
    const onRow = listBox.querySelector('.is-sel');
    if (onRow) requestAnimationFrame(() => {
      const box = listBox.getBoundingClientRect(); const row = onRow.getBoundingClientRect();
      if (row.bottom > box.bottom) listBox.scrollTop += row.bottom - box.bottom + 8;
      else if (row.top < box.top) listBox.scrollTop -= box.top - row.top + 8;
    });
  }
  async function pin(x) { await api.mark(x.id, { pinned: !x.pinned }); x.pinned = !x.pinned; drawList(); }

  // ---------- Centre: a new machine, or the chosen one ----------
  const centre = el('section', { class: 'g-glass g-tv-centre', dataset: { g: 'panel' } });
  const stepper = (label, key, min, max, step = 1) => {
    const val = el('output', { class: 'g-tv-val', 'aria-live': 'polite' });
    const set = (v) => { st.form[key] = Math.min(max, Math.max(min, v)); drawCentre(); };
    return { val, el: el('div', { class: 'g-tv-stepper' }, el('span', { class: 'g-tv-flabel', text: label }),
      el('button', { type: 'button', class: 'g-ibtn g-tv-step', 'aria-label': `Less ${label}`, onclick: () => set(st.form[key] - step) }, Kit.icon('minus', 18)), val,
      el('button', { type: 'button', class: 'g-ibtn g-tv-step', 'aria-label': `More ${label}`, onclick: () => set(st.form[key] + step) }, Kit.icon('plus', 18))) };
  };
  const cpuS = stepper('Cores', 'cpu', 1, 32);
  const memS = stepper('Memory GB', 'memGb', 1, 128);
  const diskS = stepper('Disk GB', 'diskGb', 16, 2048, 8);
  const nameIn = el('input', { type: 'text', class: 'g-field', 'aria-label': 'Machine name', spellcheck: 'false', autocomplete: 'off', oninput: () => { st.form.name = nameIn.value; drawCheck(); } });
  const shaIn = el('input', { type: 'text', class: 'g-field g-tv-shain', 'aria-label': 'SHA-256 the publisher lists', spellcheck: 'false', autocomplete: 'off', placeholder: 'Paste the SHA-256 from the download page', oninput: () => { st.shaIn = shaIn.value; pasteSha(); } });
  const guestSel = el('select', { 'aria-label': 'Guest', onchange: () => setGuest(guestSel.value) }, VM.GUESTS.map((g) => el('option', { value: g.id, text: g.label })));
  const checkLine = el('p', { class: 'g-tv-check', role: 'status' });
  const createBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => create() }, Kit.icon('plus', 18), 'Create machine');
  const formBox = el('div', { class: 'g-tv-form' });
  Kit.enhance(el('div', {}, guestSel));

  function setGuest(id) {
    const auto = !st.form.name || st.form.name === freeName(st.form.guest);
    st.form.guest = id; st.form.diskGb = Math.max(st.form.diskGb, DISK[id] || 32);
    if (VM.guestOf(id).id === 'win11') st.form.memGb = Math.max(st.form.memGb, 4);
    if (auto) st.form.name = freeName(id);
    st.form.licence = false; st.shaIn = ''; shaIn.value = '';
    drawCentre(); loadMedia(id);
  }
  const isWin = () => VM.guestOf(st.form.guest).os === 'windows';
  // VMware Workstation drives Windows guests here; anything else on VMware is written as files.
  const writesFiles = () => st.form.provider === 'vmware' && (!st.providers.vmware.drives || !isWin());
  function problem() {
    const f = st.form;
    const bad = VM.nameCheck(f.name, st.machines.map((m) => m.name)) || VM.sizeCheck(f);
    if (bad) return bad;
    if (writesFiles()) return '';
    if (!st.providers[f.provider].found) return `Install ${provName(f.provider)}, under Yours to do.`;
    const md = st.media[f.guest];
    if (!md || md.state === 'busy') return 'Looking for the install media.';
    if (md.state === 'yours') return `Download the ISO from ${md.host}, under Yours to do. It is found and checked by itself once it lands.`;
    if (md.state === 'check') return `Paste the SHA-256 ${md.host} lists for ${md.name}, under Yours to do.`;
    if (isWin() && !f.licence) return `Accept Microsoft's licence terms for ${VM.guestOf(f.guest).label}, the last step under Yours to do.`;
    return '';
  }
  function drawCheck() {
    const p = problem();
    checkLine.textContent = p;
    checkLine.hidden = !p;
    createBtn.disabled = !!p || !!st.busy;
    createBtn.lastChild.textContent = writesFiles() ? 'Write the machine' : 'Create machine';
  }
  // One row of What this needs: ok (here and checked), auto (fetched and checked by itself) or yours.
  const needRow = (kind, label, sub, ...extra) => {
    const btns = extra.filter((x) => x && x.classList?.contains('g-btn'));
    const rest = extra.filter((x) => x && !x.classList?.contains('g-btn'));
    // The person's own steps put their buttons under the words, so long text never runs under them.
    return el('li', { class: `g-tv-need is-${kind}` },
      el('span', { class: 'g-tv-mark', 'aria-hidden': 'true' }, Kit.icon(kind === 'ok' ? 'check' : kind === 'auto' ? 'download' : 'user', 14)),
      el('span', { class: 'g-grow' }, el('b', { text: label }), sub ? el('span', { class: 'g-cap', text: sub }) : null, ...rest,
        kind === 'yours' && btns.length ? el('span', { class: 'g-tv-needacts' }, ...btns) : null),
      ...(kind === 'yours' ? [] : btns));
  };
  const pageBtn = (key, label) => el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => api.openPage(key) }, Kit.icon('globe', 16), label);
  function needsList() {
    const f = st.form; const g = VM.guestOf(f.guest);
    const rows = [];
    // The provider.
    const pv = st.providers[f.provider]; const ver = pv.version;
    if (pv.found && (f.provider === 'virtualbox' || pv.drives || !isWin())) rows.push(['ok', `${provName(f.provider)}${ver && ver !== 'found' ? ` ${ver}` : ''} found on this PC`]);
    else if (f.provider === 'vmware' && pv.found) rows.push(['ok', `VMware Workstation ${ver || ''} found`.trim(), 'vmware-vdiskmanager is not beside it, so the machine is written as files.']);
    else if (f.provider === 'vmware') rows.push(['yours', 'VMware Workstation: download it from Broadcom', 'Broadcom asks for your sign-in, so that download is yours. Without it the machine is written as files.', pageBtn('vmware', 'Open Broadcom')]);
    else if (st.host) rows.push(['yours', `Install VirtualBox ${st.host.version}`, `${st.host.name} is here, checked against virtualbox.org's SHA-256 list. Running the installer is your press.`,
      el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => hostInstall() }, Kit.icon('shield', 16), 'Install VirtualBox')]);
    else if (st.hostAuto) rows.push(['auto', st.hostF >= 0 ? `VirtualBox: downloading from virtualbox.org, ${Math.round(st.hostF * 100)}%` : 'VirtualBox: fetched from virtualbox.org and checked', st.hostErr || 'Its SHA-256 is checked against virtualbox.org\'s own list before you install it.',
      st.hostF < 0 ? el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => hostGet() }, Kit.icon('download', 16), st.hostErr ? 'Try again' : 'Get it now') : null]);
    else rows.push(['yours', 'VirtualBox: install it from your system\'s package manager', 'On this system VirtualBox comes from the package manager, which asks for your password.', pageBtn('virtualbox', 'Open virtualbox.org')]);
    // The install media.
    const md = st.media[f.guest];
    if (writesFiles()) rows.push(['ok', `${g.iso.split(',')[0]}: the script asks for it and checks its SHA-256`]);
    else if (!md || md.state === 'busy') rows.push(['auto', `${g.iso.split(',')[0]}: looking in Downloads and the Test machines folder`, st.hashF ? `Checking, ${Math.round(st.hashF * 100)}%` : '']);
    else if (md.state === 'ready') rows.push(['ok', `${md.name}, checksum matches`, `Checked against ${md.source}.`]);
    else if (md.state === 'auto') rows.push(['auto', `${md.name || g.iso.split(',')[0]}: downloaded from ${md.host} and checked`, md.note ? `${md.note} It is tried again when you create.` : `Its SHA-256 is checked against ${md.host}'s own list before it is used.`]);
    else if (md.state === 'check') {
      if (shaIn.value !== st.shaIn) shaIn.value = st.shaIn;
      rows.push(['yours', `${md.name} found. Paste the SHA-256 ${md.host} lists for it`, md.mismatch ? 'It does not match the SHA-256 you pasted. Download it again, or paste the line for your language.' : 'It is compared with this file by itself as you paste.',
        el('span', { class: 'g-tv-sha', text: `This file: ${md.sha256}` }), shaIn, pageBtn(f.guest, `Open ${md.host}`)]);
    } else rows.push(['yours', `${g.iso.split(',')[0]}: download it`, md.why, pageBtn(f.guest, `Open ${md.host}`),
      el('button', { type: 'button', class: 'g-btn is-text', disabled: st.busy === 'hash', onclick: () => pickIso() }, Kit.icon('folder', 16), 'Use one I have')]);
    // The password, the machines left alone, and the licence.
    if (!writesFiles()) rows.push(['ok', 'A strong password for the account tester is made for this machine', st.sealed ? 'Kept sealed by this PC\'s key store. Copy it from the machine when you need it.' : 'This PC has no key store, so it is kept only until the app closes.']);
    rows.push(['ok', 'Only machines made by this app are changed. Others are left alone.']);
    if (g.os === 'windows' && !writesFiles()) {
      rows.push(f.licence ? ['ok', `Microsoft's licence terms for ${g.label}: you accepted them`, 'Evaluation media or your own key, never a shared one.']
        : ['yours', `Accept Microsoft's licence terms for ${g.label}`, 'Evaluation media or your own key, never a shared one. Setup then runs without asking.',
          el('label', { class: 'g-tv-match' }, el('input', { type: 'checkbox', checked: f.licence, onchange: (e) => { f.licence = e.target.checked; drawCentre(); } }), 'I accept them')]);
    } else if (g.os !== 'windows') rows.push(['ok', 'Licence: free to use, no key needed']);
    // Everything the app does by itself first; the steps only the person can take last.
    const list = el('ul', { class: 'g-tv-needs' });
    const mine = rows.filter((r) => r[0] !== 'yours'); const yours = rows.filter((r) => r[0] === 'yours');
    for (const r of mine) list.append(needRow(...r));
    if (yours.length) {
      list.append(el('li', { class: 'g-tv-yours', text: yours.length === 1 ? 'Yours to do' : `Yours to do, ${yours.length} steps` }));
      for (const r of yours) list.append(needRow(...r));
    }
    return list;
  }
  function drawForm() {
    const f = st.form;
    if (nameIn.value !== f.name) nameIn.value = f.name;
    guestSel.value = f.guest; guestSel.dispatchEvent(new Event('g-sync'));
    cpuS.val.textContent = String(f.cpu); memS.val.textContent = String(f.memGb); diskS.val.textContent = String(f.diskGb);
    const seg = el('div', { class: 'g-seg g-tv-seg', role: 'group', 'aria-label': 'Where the machine runs' });
    for (const p of ['vmware', 'virtualbox']) {
      seg.append(el('button', { type: 'button', 'aria-pressed': String(f.provider === p), onclick: () => { f.provider = p; drawCentre(); hostAuto(); } },
        el('span', { class: 'g-ck', 'aria-hidden': 'true' }, Kit.icon('check', 14)), provName(p)));
    }
    const vbox = f.provider === 'virtualbox';
    formBox.textContent = '';
    put(formBox,
      el('div', { class: 'g-tv-top' },
        el('div', { class: 'g-grow' }, el('h1', { text: 'New throwaway machine' }), el('p', { class: 'g-cap', text: 'One click from nothing to a checked, snapshotted guest.' })),
        el('span', { class: 'g-chip g-tv-host' }, Kit.icon('grid', 16), host())),
      seg,
      el('label', { class: 'g-tv-row2' }, el('span', { class: 'g-tv-flabel', text: 'Name' }), nameIn),
      el('div', { class: 'g-tv-row2' }, el('span', { class: 'g-tv-flabel', text: 'Guest' }), guestSel.closest('.g-combo') || guestSel),
      el('div', { class: 'g-tv-steppers' }, cpuS.el, memS.el, diskS.el),
      el('div', { class: 'g-tv-toggle' },
        el('div', { class: 'g-grow' }, el('b', { text: 'Throw away on shut down' }),
          el('span', { class: 'g-cap', text: 'Reverts to the clean snapshot every time it stops.' }), el('span', { class: 'g-cap g-tv-dim', text: 'Default on, from the test machine settings' })),
        sw(f.throwaway, 'Throw away on shut down', (on) => { f.throwaway = on; })),
      vbox ? el('div', { class: 'g-tv-toggle' },
        el('div', { class: 'g-grow' }, el('b', { text: 'Open in Material VirtualBox' }),
          el('span', { class: 'g-cap', text: 'Hands the new machine to the Material VirtualBox app when it is installed.' }),
          el('span', { class: 'g-cap g-tv-dim', text: st.material ? 'Default from the provider you picked' : 'Not installed on this PC' })),
        sw(f.material && st.material, 'Open in Material VirtualBox', (on) => { f.material = on; }, !st.material))
        : el('div', { class: 'g-tv-toggle' },
          el('div', { class: 'g-grow' }, el('b', { text: 'Open in VMware Workstation' }),
            el('span', { class: 'g-cap', text: 'Starts the new machine in a VMware Workstation window once its clean snapshot is taken.' }),
            el('span', { class: 'g-cap g-tv-dim', text: st.providers.vmware.found ? 'Default from the provider you picked' : 'Not installed on this PC' })),
          sw(f.material && st.providers.vmware.found, 'Open in VMware Workstation', (on) => { f.material = on; }, !st.providers.vmware.found)),
      el('p', { class: 'g-tv-label', text: 'What this needs' }),
      needsList(),
      checkLine,
      el('div', { class: 'g-tv-foot' },
        el('p', { class: 'g-cap', text: writesFiles() ? 'The .vmx file and its script go to the Test machines folder. Run the script on this PC to make the disk and the clean snapshot.' : 'Missing pieces are downloaded from their publisher and checked first. Licences and consent stay yours.' }),
        createBtn));
    drawCheck();
  }
  const stepsBox = el('ol', { class: 'g-tv-steps' });
  function drawMaking() {
    stepsBox.textContent = '';
    const names = ['Get and check the install media', 'Make the machine', 'Install the guest', 'Network reachable', 'Guest tools answer', 'Snapshot clean taken'];
    names.forEach((n, i) => {
      const s = st.steps[i] || { state: '', text: 'Waiting' };
      stepsBox.append(el('li', { class: `g-tv-stepi${s.state ? ` is-${s.state}` : ''}` },
        el('span', { class: 'g-tv-num', 'aria-hidden': 'true' }, s.state === 'done' ? Kit.icon('check', 14) : String(i + 1)),
        el('b', { class: 'g-tv-sname', text: n }), el('span', { class: `g-chip${s.state === 'done' ? ' is-ok' : ''}`, text: s.text, title: s.text }),
        s.state === 'now' && s.f >= 0 ? cssVars(el('span', { class: 'g-tv-bar2' }), { '--f': s.f }) : null));
    });
    const f = st.form;
    return [el('div', { class: 'g-tv-top' }, el('div', { class: 'g-grow' }, el('h1', { text: `Making ${f.name}` }),
      el('p', { class: 'g-cap', text: `${VM.guestOf(f.guest).label} on ${provName(f.provider)}, ${f.cpu} cores, ${f.memGb} GB memory, ${f.diskGb} GB disk. The install runs inside the machine and can take an hour.` }))),
    stepsBox,
    el('div', { class: 'g-tv-foot' }, el('p', { class: 'g-cap', text: 'The machine keeps going if you leave this page.' }),
      el('button', { type: 'button', class: 'g-btn is-text', onclick: () => api.stopCreate() }, Kit.icon('stop', 16), 'Stop waiting'))];
  }
  function drawMade() {
    const r = st.made;
    if (r.written) {
      return [el('div', { class: 'g-tv-ready' },
        el('span', { class: 'g-tv-big g-halo', 'aria-hidden': 'true' }, Kit.icon('file', 34)),
        el('h1', { text: `${r.name} is written` }),
        el('p', { class: 'g-cap', text: 'Run the script in PowerShell on this PC. It asks for the ISO and its SHA-256, makes the disk and takes the snapshot clean.' }),
        el('ul', { class: 'g-tv-files' }, r.written.map((p) => el('li', {}, Kit.icon('file', 16), el('code', { text: p.split(/[\\/]/).pop() })))),
        el('div', { class: 'g-tv-acts' },
          el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => api.show(r.folder) }, Kit.icon('folder', 16), 'Open the folder'),
          el('button', { type: 'button', class: 'g-btn is-filled', onclick: () => newForm() }, Kit.icon('arrow', 16), 'Back to the list')))];
    }
    const m = r.machine;
    const confetti = el('div', { class: 'g-tv-confetti', 'aria-hidden': 'true' });
    if (motion()) for (let i = 0; i < 18; i++) confetti.append(cssVars(el('i', { style: { left: `${(i * 53) % 100}%` } }), { '--d': `${(i % 6) * 0.12}s`, '--c': `var(--${['acc', 'acc2', 'acc3', 'warn'][i % 4]})` }));
    const g = VM.guestOf(m.guest || st.form.guest);
    const facts = [['Why', r.why || m.why || 'Testing'], ['Type', `${g.label} on ${provName(m.provider)}`], ['Host', host().replace(/ host$/, '')], ['IP', m.ip || 'Not answered yet']];
    return [el('div', { class: 'g-tv-made', role: 'dialog', 'aria-label': `${m.name} is ready`, dataset: { g: 'dialog' } },
      confetti,
      el('div', { class: 'g-tv-screen', 'aria-hidden': 'true' }, el('span', { class: 'g-tv-screenglow' }), Kit.icon(g.os === 'windows' ? 'grid' : 'terminal', 40)),
      el('div', { class: 'g-tv-fill', 'aria-hidden': 'true' }, el('span')),
      el('p', { class: 'g-tv-kicker', text: 'New test machine created' }),
      el('h1', { text: `${m.name} is ready` }),
      el('div', { class: 'g-tv-chips' },
        el('span', { class: 'g-chip is-ok' }, Kit.icon('check', 14), 'Network reachable'),
        el('span', { class: 'g-chip is-ok' }, Kit.icon('check', 14), 'Guest tools answer'),
        el('span', { class: 'g-chip is-ok' }, Kit.icon('check', 14), 'Snapshot clean taken')),
      el('dl', { class: 'g-tv-facts g-tv-madefacts' }, facts.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])),
      el('p', { class: 'g-cap g-tv-dim', text: `Signs in as tester with a password made for it${st.sealed ? ', kept sealed on this PC' : ', kept until the app closes'}. ${m.throwaway ? 'It goes back to its clean snapshot on every shut down.' : 'Revert to its clean snapshot any time.'}` }),
      el('div', { class: 'g-tv-acts' },
        el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => copyPw(m) }, Kit.icon('key', 16), 'Copy password'),
        el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => act(m.id, 'start') }, Kit.icon('play', 16), 'Start it'),
        el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => newForm() }, Kit.icon('arrow', 16), 'Back to the list')))];
  }
  function drawMachine(m) {
    const running = m.state === 'running' || m.state === 'paused';
    const facts = [['Guest', m.label || m.os], ['Cores', String(m.cpus || '?')], ['Memory', `${m.memGb} GB`], ['Where', provName(m.provider)]];
    const groups = el('div', { class: 'g-seg g-tv-seg', role: 'group', 'aria-label': 'Group' });
    for (const [g, label] of VM.GROUPS) {
      groups.append(el('button', { type: 'button', 'aria-pressed': String(m.group === g), disabled: !m.mine, onclick: async () => { await api.mark(m.id, { group: g }); m.group = g; drawList(); drawCentre(); } },
        el('span', { class: 'g-ck', 'aria-hidden': 'true' }, Kit.icon('check', 14)), label));
    }
    const b = (label, icon, what, kind = 'is-tonal', off = false) => el('button', { type: 'button', class: `g-btn ${kind}`, disabled: off || !!st.busy || !m.mine, onclick: () => act(m.id, what) }, Kit.icon(icon, 16), label);
    const startBtn = b('Start', 'play', 'start', 'is-filled', running);
    if (!running) startBtn.dataset.g = 'cta';
    return [
      el('div', { class: 'g-tv-top' },
        el('div', { class: 'g-grow' }, el('h1', { text: m.name }), el('p', { class: 'g-cap', text: metaOf(m) })),
        el('button', { type: 'button', class: 'g-btn is-text', onclick: () => newForm() }, Kit.icon('plus', 16), 'New throwaway machine')),
      el('div', { class: 'g-tv-chips' },
        el('span', { class: `g-chip ${running ? 'is-ok' : m.state === 'saved' ? 'is-warn' : ''}` }, el('span', { class: `g-tv-dot ${stateTone(m)}` }), m.stateText),
        m.mine ? el('span', { class: 'g-chip', text: m.throwaway ? 'Throwaway' : 'Kept between runs' }) : el('span', { class: 'g-chip is-warn', text: 'Not made by this app' }),
        m.mine ? el('span', { class: `g-chip${m.clean ? ' is-ok' : ''}`, text: m.clean ? 'Snapshot clean' : 'No clean snapshot' }) : null),
      el('dl', { class: 'g-tv-facts' }, facts.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])),
      m.why ? el('p', { class: 'g-tv-why' }, el('span', { class: 'g-tv-label', text: 'Why' }), el('b', { text: m.why })) : null,
      m.mine ? el('p', { class: 'g-tv-label', text: 'Group' }) : null,
      m.mine ? groups : el('p', { class: 'g-tv-note', text: 'This machine was made outside this app, so it is listed and left alone. Start or change it in VirtualBox.' }),
      m.mine ? el('div', { class: 'g-tv-acts' },
        startBtn,
        m.provider === 'virtualbox' ? b('Open window', 'max', 'window', 'is-tonal', running) : null,
        b('Shut down', 'stop', 'shutdown', 'is-tonal', !running),
        b('Revert to clean', 'undo', 'revert', 'is-tonal', !m.clean),
        m.hasCred ? el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => copyPw(m) }, Kit.icon('key', 16), 'Copy password') : null,
        el('button', { type: 'button', class: 'g-btn is-text is-danger', disabled: !!st.busy, onclick: () => remove(m) }, Kit.icon('trash', 16), 'Delete')) : null,
      m.mine && m.throwaway ? el('p', { class: 'g-cap g-tv-dim', text: 'Shut down takes it back to the clean snapshot, so nothing from this run is kept.' }) : null,
    ];
  }
  function drawCentre() {
    centre.textContent = '';
    const m = selected();
    if (st.mode === 'making') centre.append(...drawMaking());
    else if (st.mode === 'made' && st.made) centre.append(...drawMade());
    else if (m) put(centre, drawMachine(m));
    else { drawForm(); centre.append(formBox); }
  }

  // ---------- Right: the domain controller ----------
  const domIn = el('input', { type: 'text', class: 'g-field', 'aria-label': 'Domain name', spellcheck: 'false', autocomplete: 'off', oninput: () => setDomain(domIn.value) });
  const right = el('section', { class: 'g-glass g-tv-right', dataset: { g: 'panel' } });
  async function setDomain(d) {
    st.dc.domain = d; st.dc.check = VM.domainCheck(d); st.dc.health = null; st.dc.saved = null; st.dc.copied = false;
    if (!st.dc.check.error) await api.domain(d);
    drawRight();
  }
  const DC_NAMES = ['Create lab-dc01 from Server 2025', 'Install the AD DS role', 'Promote to domain controller', 'Point DNS at itself', 'Run health checks'];
  function drawRight() {
    const dc = st.dc; const c = dc.check; const m = dcMachine();
    const ready = m && m.state === 'running';
    const pass = dc.health && dc.health.pass;
    const running = dc.busy === 'run';
    const mark = (s) => (s === 'done' ? Kit.icon('check', 14) : s === 'warn' ? Kit.icon('warn', 14) : s === 'now' ? el('span', { class: 'g-tv-pulse' }) : null);
    const steps = DC_NAMES.map((label, i) => {
      const live = dc.steps[i];
      if (live) return [label, live.state, live.text];
      if (pass) return [label, 'done', i === 4 ? 'Pass' : ''];
      if (i === 0 && m) return [label, 'done', ready ? 'Running' : m.stateText];
      if (i === 4 && dc.health) return [label, 'warn', 'Problems'];
      return [label, '', ''];
    });
    if (document.activeElement !== domIn) domIn.value = dc.domain;
    const health = VM.HEALTH(c.domain || dc.domain);
    const winLabel = VM.guestOf('srv2025').label;
    const needVbox = !st.providers.virtualbox.found;
    const needLic = !m && !dc.licence;
    const runOff = !!c.error || !!dc.busy || !!st.busy || needVbox || needLic || (m && !m.hasCred);
    right.textContent = '';
    put(right,
      el('div', { class: 'g-tv-head' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Domain controller setup' }), el('p', { class: 'g-cap', text: 'One guided run for lab-dc01, from install to health checks.' }))),
      el('p', { class: 'g-tv-label', text: 'Domain name' }), domIn,
      c.error ? el('p', { class: 'g-tv-err', role: 'alert', text: c.error }) : el('p', { class: 'g-cap', text: `NetBIOS name ${c.netbios}.${c.advice ? ` ${c.advice}` : ''}` }),
      el('ol', { class: 'g-tv-dcsteps' }, steps.map(([label, s, note], i) => el('li', { class: `g-tv-dcstep${s ? ` is-${s}` : ''}` },
        el('span', { class: 'g-tv-num', 'aria-hidden': 'true' }, mark(s) || String(i + 1)),
        el('span', { class: 'g-grow' }, el('b', { text: label }), note ? el('span', { class: 'g-cap', text: note }) : null)))),
      m && !m.hasCred ? el('p', { class: 'g-cap g-tv-dim', text: 'lab-dc01 was made before passwords were kept here, so the whole run cannot sign in. Save the scripts and run them inside it, or delete it and run again.' }) : null,
      needVbox ? el('p', { class: 'g-cap g-tv-dim', text: 'VirtualBox runs lab-dc01. Get it from the steps in the middle first.' }) : null,
      !m ? el('label', { class: 'g-tv-match g-tv-yourlic' }, el('input', { type: 'checkbox', checked: dc.licence, disabled: running, onchange: (e) => { dc.licence = e.target.checked; drawRight(); } }), `Yours: I accept Microsoft's licence terms for ${winLabel}`) : null,
      el('button', { type: 'button', class: 'g-btn is-filled g-tv-runall', dataset: { g: 'cta' }, disabled: runOff, onclick: () => dcRun() }, Kit.icon(pass ? 'refresh' : 'play', 18),
        running ? 'Setting up lab-dc01' : pass ? 'Run the whole setup again' : 'Run the whole setup'),
      el('div', { class: 'g-tv-health' },
        el('p', { class: 'g-tv-label', text: 'Health checks' }),
        el('ul', {}, health.map((h, i) => {
          const r = dc.health && dc.health.checks[i];
          return el('li', { class: r ? (r.ok ? 'is-ok' : 'is-bad') : '' }, el('span', { class: 'g-grow', text: h }), el('span', { class: 'g-tv-hst', text: r ? (r.ok ? 'Passed' : 'Fails') : dc.busy === 'health' || (running && dc.steps[4]) ? 'Running' : 'Not run' }));
        }))),
      el('div', { class: 'g-tv-dcacts' },
        el('button', { type: 'button', class: 'g-btn is-tonal', disabled: !!c.error || !ready || !!dc.busy, onclick: () => dcHealth() }, Kit.icon('check', 16), dc.busy === 'health' ? 'Running health checks' : dc.health ? 'Run the checks again' : 'Run health checks'),
        el('button', { type: 'button', class: 'g-btn is-text', disabled: !!c.error, onclick: () => dcSave() }, Kit.icon('download', 16), 'Save scripts')),
      ready && !m.hasCred ? el('button', { type: 'button', class: 'g-btn is-text', disabled: !!c.error || !!dc.busy, onclick: () => dcCopy() }, Kit.icon('upload', 16), 'Copy into lab-dc01') : null,
      dc.copied ? el('p', { class: 'g-cap', text: 'promote-dc.ps1 and dc-health.ps1 are on the desktop of lab-dc01. Run promote-dc.ps1 there as administrator; it asks for the restore password and restarts the server.' }) : null);
  }
  // The kept password signs in when this app made the machine; otherwise it is asked for once and not kept.
  async function askCred(what) {
    const m = dcMachine();
    if (m && m.hasCred) return { kept: true };
    const user = el('input', { type: 'text', class: 'g-field', value: 'tester', 'aria-label': 'Account', autocomplete: 'off' });
    const pw = el('input', { type: 'password', class: 'g-field', 'aria-label': 'Password', autocomplete: 'current-password', 'data-autofocus': '' });
    const ok = await Kit.dialog({ title: `Sign in to lab-dc01 to ${what}`, body: [
      el('p', { text: 'This lab-dc01 was not given a password here. The guest tools run this as an account inside it; the password is used once and is not kept.' }),
      el('label', { class: 'g-tv-dlg' }, el('span', { text: 'Account' }), user), el('label', { class: 'g-tv-dlg' }, el('span', { text: 'Password' }), pw),
    ], actions: [{ label: 'Cancel', value: false }, { label: 'Go on', value: true, kind: 'filled', icon: 'key' }] });
    return ok && pw.value ? { user: user.value.trim() || 'tester', password: pw.value } : null;
  }
  async function dcRun() {
    const dc = st.dc;
    dc.busy = 'run'; dc.steps = []; dc.health = null; drawRight();
    const r = await api.dcRun(dc.domain, { licence: dc.licence });
    dc.busy = '';
    if (r.ok) {
      dc.health = { pass: r.pass, checks: r.checks };
      if (r.pass && motion()) { const b = right.getBoundingClientRect(); Kit.celebrate(b.left + b.width / 2, b.bottom - 80); }
      Kit.toast(r.pass ? `${r.domain} is up on lab-dc01 and passes every health check.` : `${r.checks.filter((x) => !x.ok).length} health checks fail on lab-dc01.`, { error: !r.pass });
    } else Kit.toast(r.error, { error: true });
    await load();
  }
  api.onDcStep((s) => { st.dc.steps[s.n] = s; for (let i = 0; i < s.n; i++) if (!st.dc.steps[i]) st.dc.steps[i] = { state: 'done', text: '' }; drawRight(); });
  async function dcSave() {
    const r = await api.dcSave(st.dc.domain);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    st.dc.saved = r; drawRight();
    Kit.toast(`${r.files.join(' and ')} are in ${r.folder.split(/[\\/]/).pop()}.`);
  }
  async function dcCopy(cred) {
    const m = dcMachine(); if (!m) return;
    cred = cred || await askCred('copy the scripts'); if (!cred) return;
    if (cred.kept) cred = undefined;
    st.dc.busy = 'copy'; drawRight();
    const r = await api.dcCopy(m.id, st.dc.domain, cred);
    st.dc.busy = '';
    if (r.ok) { st.dc.copied = true; Kit.toast('The scripts are on the desktop of lab-dc01.'); } else Kit.toast(r.error, { error: true });
    drawRight();
  }
  async function dcHealth(cred) {
    const m = dcMachine(); if (!m) return;
    cred = cred || await askCred('run the health checks'); if (!cred) return;
    if (cred.kept) cred = undefined;
    st.dc.busy = 'health'; drawRight();
    const r = await api.dcHealth(m.id, st.dc.domain, cred);
    st.dc.busy = '';
    if (r.ok) {
      st.dc.health = r;
      if (r.pass && motion()) { const b = right.getBoundingClientRect(); Kit.celebrate(b.left + b.width / 2, b.bottom - 60); }
      Kit.toast(r.pass ? `${st.dc.domain} passes every health check.` : `${r.checks.filter((c) => !c.ok).length} health checks fail. Look at lab-dc01.`, { error: !r.pass });
    } else Kit.toast(r.error, { error: true });
    drawRight();
  }

  // ---------- Actions ----------
  async function load() {
    const s = await api.state();
    Object.assign(st, { platform: s.platform, providers: s.providers, machines: s.machines, error: s.error, folder: s.folder, material: s.materialVbox, loaded: true,
      sealed: s.sealed !== false, host: s.host || null, hostAuto: !!s.hostAuto });
    if (!st.dc.domain || st.dc.domain === 'lab.local') { st.dc.domain = s.domain; st.dc.check = VM.domainCheck(s.domain); }
    if (st.sel && !selected()) st.sel = '';
    if (!st.form.name) st.form.name = freeName(st.form.guest);
    if (!st.providers.virtualbox.found && st.providers.vmware.found) st.form.provider = 'vmware';
    if (s.error) Kit.toast(`VirtualBox did not list its machines: ${s.error}`, { error: true });
    drawList(); drawCentre(); drawRight();
    loadMedia(st.form.guest); hostAuto();
  }
  // The install media for one guest: found, checked, fetched by itself, or the person's download.
  async function loadMedia(guest) {
    if (!st.media[guest]) st.media[guest] = { state: 'busy' };
    const r = await api.media(guest);
    if (r && r.ok) st.media[guest] = r.media;
    if (st.mode === 'new' && st.form.guest === guest) drawCentre();
  }
  // While a download is the person's step, the Downloads folder is looked at again every few seconds.
  setInterval(() => {
    const md = st.media[st.form.guest];
    if (st.mode === 'new' && !st.sel && root.offsetParent !== null && md && (md.state === 'yours' || (md.state === 'check' && md.mismatch))) loadMedia(st.form.guest);
  }, 5000);
  let shaT = 0;
  function pasteSha() {
    clearTimeout(shaT);
    const s = st.shaIn.trim().toLowerCase().replace(/^sha256[:\s]*/, '');
    if (!/^[0-9a-f]{64}$/.test(s)) return;
    shaT = setTimeout(async () => {
      const r = await api.mediaExpect(st.form.guest, s);
      if (r.ok) { st.media[st.form.guest] = r.media; if (r.media.state === 'ready') { st.shaIn = ''; Kit.toast(`${r.media.name} matches. It is ready.`); } }
      else Kit.toast(r.error, { error: true });
      drawCentre();
    }, 250);
  }
  // VirtualBox's installer is fetched and checked by itself; running it stays the person's press.
  let hostTried = false;
  function hostAuto() {
    if (hostTried || !st.loaded || st.providers.virtualbox.found || st.host || !st.hostAuto || st.form.provider !== 'virtualbox') return;
    hostTried = true; hostGet();
  }
  async function hostGet() {
    st.hostF = 0; st.hostErr = ''; drawCentre();
    const r = await api.hostGet();
    st.hostF = -1;
    if (r.ok) st.host = { name: r.name, version: r.version };
    else st.hostErr = `The download stopped: ${r.error}`;
    drawCentre();
  }
  api.onHost((h) => { st.hostF = h.f; if (st.mode === 'new' && !st.sel) drawCentre(); });
  async function hostInstall() {
    const r = await api.hostInstall();
    if (r.ok) Kit.toast(`${r.name} opened. Finish it, then this page finds VirtualBox by itself.`);
    else { Kit.toast(r.error, { error: true }); st.host = null; hostTried = false; }
    drawCentre();
  }
  setInterval(() => { if (st.host && !st.providers.virtualbox.found && root.offsetParent !== null) load(); }, 8000);
  async function copyPw(m) {
    const r = await api.copyPassword(m.id);
    if (r.ok) Kit.toast(`The password for ${r.user} on ${m.name} is copied. It leaves the clipboard after ${r.seconds} seconds.`);
    else Kit.toast(r.error, { error: true });
  }
  function pick(id) { st.sel = id; if (st.mode !== 'making') st.mode = 'machine'; drawList(); drawCentre(); }
  function newForm(over) {
    if (st.mode === 'making') return;
    st.sel = ''; st.mode = 'new'; st.made = null;
    if (over) { Object.assign(st.form, over); if (over.guest && !over.name) st.form.name = freeName(over.guest); if (over.guest) st.form.diskGb = Math.max(st.form.diskGb, DISK[over.guest] || 32); }
    drawList(); drawCentre();
  }
  async function pickIso(file) {
    const g = st.form.guest;
    st.busy = 'hash'; st.hashF = 0; drawCentre();
    const r = await api.pickIso(typeof file === 'string' ? file : undefined, g);
    st.busy = '';
    if (r && r.ok) {
      if (r.match) Kit.toast(`${r.name} matches ${r.against}. It is ready.`);
      else if (r.match === false) Kit.toast(`${r.name} does not match ${r.against}. Download it again.`, { error: true });
      else Kit.toast(`${r.name} is found. Paste the SHA-256 from its download page.`);
    } else if (r) Kit.toast(r.error, { error: true });
    await loadMedia(g);
  }
  api.onHash((h) => { st.hashF = h.f; if (st.busy === 'hash') drawCentre(); });
  // One click: media fetched and checked, the machine made, installed, checked and snapshotted.
  async function create() {
    if (problem()) { drawCheck(); return; }
    const f = st.form;
    const files = writesFiles();
    st.busy = 'create'; st.mode = files ? 'new' : 'making'; st.steps = []; drawCentre();
    const r = await api.create({ provider: f.provider, name: f.name, guest: f.guest, cpu: f.cpu, memGb: f.memGb, diskGb: f.diskGb, throwaway: f.throwaway, group: f.group, licence: f.licence, write: files });
    st.busy = '';
    if (r.ok) {
      st.made = r; st.mode = 'made';
      if (motion() && !r.written) { const b = centre.getBoundingClientRect(); requestAnimationFrame(() => Kit.celebrate(b.left + b.width / 2, b.top + 140)); }
      if (r.machine && f.provider === 'virtualbox' && f.material && st.material) api.openMaterial();
      if (r.machine && f.provider === 'vmware' && f.material) api.action(r.machine.id, 'window');
      f.group = ''; f.licence = false;
      await load();
      f.name = freeName(f.guest);
    } else { st.mode = 'new'; Kit.toast(r.error, { error: true }); }
    drawList(); drawCentre(); drawRight();
  }
  api.onStep((s) => { st.steps[s.n] = s; if (st.mode === 'making') drawMaking(); });
  async function act(id, what) {
    const m = st.machines.find((x) => x.id === id);
    st.busy = what; drawCentre();
    const r = await api.action(id, what);
    st.busy = '';
    if (!r.ok) Kit.toast(r.error, { error: true });
    else Kit.toast({ start: `${m.name} is starting.`, window: `${m.name} opened in a VirtualBox window.`, shutdown: m.throwaway ? `${m.name} shut down and went back to its clean snapshot.` : `${m.name} shut down.`, revert: `${m.name} is back at its clean snapshot.`, delete: `${m.name} and its disk are deleted.` }[what]);
    await load();
  }
  async function remove(m) {
    const go = await Kit.confirmTwoKey({ title: `Delete ${m.name}?`, body: `VirtualBox deletes the machine, its disk and its snapshots. Nothing else is touched.`, confirmLabel: 'Delete machine' });
    if (go) { await act(m.id, 'delete'); st.sel = ''; st.mode = 'new'; drawList(); drawCentre(); }
  }

  root.append(el('div', { class: 'g-tv-grid' }, left, centre, right));
  drawList(); drawCentre(); drawRight();
  load();
  ui.testvm = { state: () => st, load, pick, newForm, pickIso, create, act, remove, setDomain, dcSave, dcCopy, dcHealth, dcRun, loadMedia, hostGet, copyPw,
    setForm: (o) => { Object.assign(st.form, o); drawCentre(); if (o.guest) loadMedia(o.guest); }, setDc: (o) => { Object.assign(st.dc, o); drawRight(); } };
  ui.addCommand({ label: 'Test machines', run: () => ui.showWorkspace('testvm') });
  ui.addCommand({ label: 'New throwaway test machine', run: () => { ui.showWorkspace('testvm'); newForm(); } });
})();

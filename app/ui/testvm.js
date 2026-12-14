// The Test machines page: the machines VirtualBox knows on this PC in colour-coded groups with pins and
// search; start, shut down, revert to clean and a two-key delete for the ones this app made; a new
// throwaway machine made from a checked ISO, installed unattended and snapshotted clean; and the lab
// domain controller's scripts, copied into the machine and its health checks run there.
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
    form: { provider: 'virtualbox', name: '', guest: 'win11', cpu: 4, memGb: 8, diskGb: 64, throwaway: true, material: true, password: '', iso: null, matched: false, group: '' },
    dc: { domain: 'lab.local', check: VM.domainCheck('lab.local'), saved: null, copied: false, health: null, busy: '' },
  };
  const put = (node, ...kids) => node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  const motion = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const provName = (p) => VM.PROVIDERS[p] || p;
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
  const pwIn = el('input', { type: 'password', class: 'g-field', 'aria-label': 'Password for the test account', autocomplete: 'new-password', placeholder: 'At least 8 characters, typed each time', oninput: () => { st.form.password = pwIn.value; drawCheck(); } });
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
    drawCentre();
  }
  function problem() {
    const f = st.form;
    const bad = VM.nameCheck(f.name, st.machines.map((m) => m.name)) || VM.sizeCheck(f);
    if (bad) return bad;
    if (f.provider === 'virtualbox') {
      if (!st.providers.virtualbox.found) return 'VirtualBox is not installed on this PC.';
      if (!f.iso) return 'Pick the install ISO.';
      if (!f.matched) return 'Compare the ISO\'s SHA-256 with the publisher\'s and tick that it matches.';
      if (f.password.length < 8) return 'Type a password of at least 8 characters for the test account.';
    }
    return '';
  }
  function drawCheck() {
    const p = problem();
    checkLine.textContent = p;
    checkLine.hidden = !p;
    createBtn.disabled = !!p || !!st.busy;
    createBtn.lastChild.textContent = st.form.provider === 'vmware' ? 'Write the machine' : 'Create machine';
  }
  function needsList() {
    const f = st.form;
    const found = { provider: !!st.providers[f.provider].found, iso: f.provider === 'vmware' || !!f.iso };
    const items = VM.needs({ provider: f.provider, guest: f.guest, found });
    const ver = st.providers[f.provider].version;
    if (found.provider) items[0].label = `${provName(f.provider)}${ver && ver !== 'found' ? ` ${ver}` : ''} found on this PC`;
    const list = el('ul', { class: 'g-tv-needs' });
    items.forEach((it, i) => {
      const row = el('li', { class: `g-tv-need${it.ok ? ' is-ok' : ' is-warn'}` },
        el('span', { class: 'g-tv-mark', 'aria-hidden': 'true' }, Kit.icon(it.ok ? 'check' : 'warn', 14)),
        el('span', { class: 'g-grow' }, el('b', { text: it.label }), it.ok ? null : el('span', { class: 'g-cap', text: it.fix })));
      if (i === 1 && f.provider === 'vmware') row.querySelector('b').textContent = `${VM.guestOf(f.guest).iso.split(',')[0]}: the script asks for it and shows its SHA-256`;
      if (i === 1 && f.provider === 'virtualbox') {
        if (f.iso) {
          row.querySelector('b').textContent = f.iso.name;
          row.querySelector('.g-grow').append(el('code', { class: 'g-tv-sha', text: `SHA-256 ${f.iso.sha256}` }),
            el('label', { class: 'g-tv-match' }, el('input', { type: 'checkbox', checked: f.matched, onchange: (e) => { f.matched = e.target.checked; drawCentre(); } }), 'It matches the publisher\'s SHA-256'));
        } else if (st.busy === 'hash') row.querySelector('.g-grow').append(el('span', { class: 'g-cap', text: `Reading the ISO, ${Math.round(st.hashF * 100)}%` }));
        row.append(el('button', { type: 'button', class: 'g-btn is-tonal', disabled: st.busy === 'hash', onclick: () => pickIso() }, Kit.icon('folder', 16), f.iso ? 'Another' : 'Pick ISO'));
      }
      list.append(row);
    });
    return list;
  }
  function drawForm() {
    const f = st.form;
    if (nameIn.value !== f.name) nameIn.value = f.name;
    if (pwIn.value !== f.password) pwIn.value = f.password;
    guestSel.value = f.guest; guestSel.dispatchEvent(new Event('g-sync'));
    cpuS.val.textContent = String(f.cpu); memS.val.textContent = String(f.memGb); diskS.val.textContent = String(f.diskGb);
    const seg = el('div', { class: 'g-seg g-tv-seg', role: 'group', 'aria-label': 'Where the machine runs' });
    for (const p of ['vmware', 'virtualbox']) {
      seg.append(el('button', { type: 'button', 'aria-pressed': String(f.provider === p), onclick: () => { f.provider = p; drawCentre(); } },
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
        sw(f.material && st.material, 'Open in Material VirtualBox', (on) => { f.material = on; }, !st.material)) : null,
      el('p', { class: 'g-tv-label', text: 'What this needs' }),
      needsList(),
      vbox ? el('label', { class: 'g-tv-row2' }, el('span', { class: 'g-tv-flabel', text: 'Password' }), pwIn) : null,
      vbox ? el('p', { class: 'g-cap g-tv-dim', text: 'For the account tester inside the machine. It is handed to VirtualBox for the install and is not kept.' }) : null,
      checkLine,
      el('div', { class: 'g-tv-foot' },
        el('p', { class: 'g-cap', text: vbox ? 'Missing pieces come from their publisher, and the ISO is checked here by its SHA-256 first. Licences and consent stay yours.' : 'The .vmx file and its script go to the Test machines folder. Run the script on this PC to make the disk and the clean snapshot.' }),
        createBtn));
    drawCheck();
  }
  const stepsBox = el('ol', { class: 'g-tv-steps' });
  function drawMaking() {
    stepsBox.textContent = '';
    const names = ['Make the machine', 'Install the guest', 'Network reachable', 'Guest tools answer', 'Snapshot clean taken'];
    names.forEach((n, i) => {
      const s = st.steps[i] || { state: '', text: 'Waiting' };
      stepsBox.append(el('li', { class: `g-tv-stepi${s.state ? ` is-${s.state}` : ''}` },
        el('span', { class: 'g-tv-num', 'aria-hidden': 'true' }, s.state === 'done' ? Kit.icon('check', 14) : String(i + 1)),
        el('b', { class: 'g-tv-sname', text: n }), el('span', { class: `g-chip${s.state === 'done' ? ' is-ok' : ''}`, text: s.text })));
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
    return [el('div', { class: 'g-tv-ready' },
      el('span', { class: 'g-tv-big g-halo', 'aria-hidden': 'true' }, Kit.icon('check', 38)),
      el('h1', { text: `${m.name} is ready` }),
      el('ul', { class: 'g-tv-oks' },
        el('li', {}, Kit.icon('check', 16), el('b', { text: 'Network reachable' }), el('span', { class: 'g-cap', text: m.ip })),
        el('li', {}, Kit.icon('check', 16), el('b', { text: 'Guest tools answer' }), el('span', { class: 'g-cap', text: `Version ${m.tools}` })),
        el('li', {}, Kit.icon('check', 16), el('b', { text: 'Snapshot clean taken' }), el('span', { class: 'g-cap', text: m.throwaway ? 'It goes back to it on every shut down' : 'Revert to it any time' }))),
      el('div', { class: 'g-tv-acts' },
        el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => act(m.id, 'start') }, Kit.icon('play', 16), 'Start it'),
        el('button', { type: 'button', class: 'g-btn is-filled', onclick: () => newForm() }, Kit.icon('arrow', 16), 'Back to the list')))];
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
      m.mine ? el('p', { class: 'g-tv-label', text: 'Group' }) : null,
      m.mine ? groups : el('p', { class: 'g-tv-note', text: 'This machine was made outside this app, so it is listed and left alone. Start or change it in VirtualBox.' }),
      m.mine ? el('div', { class: 'g-tv-acts' },
        startBtn,
        m.provider === 'virtualbox' ? b('Open window', 'max', 'window', 'is-tonal', running) : null,
        b('Shut down', 'stop', 'shutdown', 'is-tonal', !running),
        b('Revert to clean', 'undo', 'revert', 'is-tonal', !m.clean),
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
  function drawRight() {
    const dc = st.dc; const c = dc.check; const m = dcMachine();
    const ready = m && m.state === 'running';
    const pass = dc.health && dc.health.pass;
    const steps = [
      ['Create lab-dc01 from Server 2025', m ? 'done' : 'now', m ? (ready ? 'Running' : m.stateText) : ''],
      ['Install the AD DS role', pass ? 'done' : dc.copied ? 'now' : '', ''],
      ['Promote to domain controller', pass ? 'done' : dc.copied ? 'now' : '', ''],
      ['Point DNS at itself', pass ? 'done' : dc.copied ? 'now' : '', ''],
      ['Run health checks', pass ? 'done' : dc.health ? 'warn' : '', dc.health ? (pass ? 'Pass' : 'Problems') : ''],
    ];
    if (document.activeElement !== domIn) domIn.value = dc.domain;
    const health = VM.HEALTH(c.domain || dc.domain);
    right.textContent = '';
    put(right,
      el('div', { class: 'g-tv-head' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Domain controller setup' }), el('p', { class: 'g-cap', text: 'One guided run for lab-dc01, from install to health checks.' }))),
      el('p', { class: 'g-tv-label', text: 'Domain name' }), domIn,
      c.error ? el('p', { class: 'g-tv-err', role: 'alert', text: c.error }) : el('p', { class: 'g-cap', text: `NetBIOS name ${c.netbios}.${c.advice ? ` ${c.advice}` : ''}` }),
      el('ol', { class: 'g-tv-dcsteps' }, steps.map(([label, s, note], i) => el('li', { class: `g-tv-dcstep${s ? ` is-${s}` : ''}` },
        el('span', { class: 'g-tv-num', 'aria-hidden': 'true' }, s === 'done' ? Kit.icon('check', 14) : s === 'warn' ? Kit.icon('warn', 14) : s === 'now' ? Kit.icon('more', 14) : String(i + 1)),
        el('b', { class: 'g-grow', text: label }),
        i === 0 && !m ? el('button', { type: 'button', class: 'g-btn is-text', onclick: () => newForm({ guest: 'srv2025', name: 'lab-dc01', group: 'domain', cpu: 2, memGb: 4 }) }, 'Set up') : note ? el('span', { class: 'g-cap', text: note }) : null))),
      el('div', { class: 'g-tv-dcacts' },
        el('button', { type: 'button', class: 'g-btn is-tonal', disabled: !!c.error, onclick: () => dcSave() }, Kit.icon('download', 16), 'Save scripts'),
        el('button', { type: 'button', class: 'g-btn is-tonal', disabled: !!c.error || !ready || !!dc.busy, title: ready ? '' : 'Start lab-dc01 first', onclick: () => dcCopy() }, Kit.icon('upload', 16), 'Copy into lab-dc01')),
      dc.copied ? el('p', { class: 'g-cap', text: 'promote-dc.ps1 and dc-health.ps1 are on the desktop of lab-dc01. Run promote-dc.ps1 there as administrator; it asks for the restore password and restarts the server.' }) : null,
      el('div', { class: 'g-tv-health' },
        el('p', { class: 'g-tv-label', text: 'Health checks' }),
        el('ul', {}, health.map((h, i) => {
          const r = dc.health && dc.health.checks[i];
          return el('li', { class: r ? (r.ok ? 'is-ok' : 'is-bad') : '' }, el('span', { class: 'g-grow', text: h }), el('span', { class: 'g-tv-hst', text: r ? (r.ok ? 'Pass' : 'Fails') : dc.busy === 'health' ? 'Running' : 'Not run' }));
        }))),
      el('button', { type: 'button', class: 'g-btn is-tonal g-tv-runh', disabled: !!c.error || !ready || !!dc.busy, onclick: () => dcHealth() }, Kit.icon('check', 18), dc.busy === 'health' ? 'Running health checks' : 'Run health checks'));
  }
  // The test account's name and password, typed for each run inside the machine and not kept.
  async function askCred(what) {
    const user = el('input', { type: 'text', class: 'g-field', value: 'tester', 'aria-label': 'Account', autocomplete: 'off' });
    const pw = el('input', { type: 'password', class: 'g-field', 'aria-label': 'Password', autocomplete: 'current-password', 'data-autofocus': '' });
    const ok = await Kit.dialog({ title: `Sign in to lab-dc01 to ${what}`, body: [
      el('p', { text: 'The guest tools run this as an account inside the machine. The password is used once and is not kept.' }),
      el('label', { class: 'g-tv-dlg' }, el('span', { text: 'Account' }), user), el('label', { class: 'g-tv-dlg' }, el('span', { text: 'Password' }), pw),
    ], actions: [{ label: 'Cancel', value: false }, { label: 'Go on', value: true, kind: 'filled', icon: 'key' }] });
    return ok && pw.value ? { user: user.value.trim() || 'tester', password: pw.value } : null;
  }
  async function dcSave() {
    const r = await api.dcSave(st.dc.domain);
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    st.dc.saved = r; drawRight();
    Kit.toast(`${r.files.join(' and ')} are in ${r.folder.split(/[\\/]/).pop()}.`);
  }
  async function dcCopy(cred) {
    const m = dcMachine(); if (!m) return;
    cred = cred || await askCred('copy the scripts'); if (!cred) return;
    st.dc.busy = 'copy'; drawRight();
    const r = await api.dcCopy(m.id, st.dc.domain, cred);
    st.dc.busy = '';
    if (r.ok) { st.dc.copied = true; Kit.toast('The scripts are on the desktop of lab-dc01.'); } else Kit.toast(r.error, { error: true });
    drawRight();
  }
  async function dcHealth(cred) {
    const m = dcMachine(); if (!m) return;
    cred = cred || await askCred('run the health checks'); if (!cred) return;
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
    Object.assign(st, { platform: s.platform, providers: s.providers, machines: s.machines, error: s.error, folder: s.folder, material: s.materialVbox, loaded: true });
    if (!st.dc.domain || st.dc.domain === 'lab.local') { st.dc.domain = s.domain; st.dc.check = VM.domainCheck(s.domain); }
    if (st.sel && !selected()) st.sel = '';
    if (!st.form.name) st.form.name = freeName(st.form.guest);
    if (!st.providers.virtualbox.found && st.providers.vmware.found) st.form.provider = 'vmware';
    if (s.error) Kit.toast(`VirtualBox did not list its machines: ${s.error}`, { error: true });
    drawList(); drawCentre(); drawRight();
  }
  function pick(id) { st.sel = id; if (st.mode !== 'making') st.mode = 'machine'; drawList(); drawCentre(); }
  function newForm(over) {
    if (st.mode === 'making') return;
    st.sel = ''; st.mode = 'new'; st.made = null;
    if (over) { Object.assign(st.form, over); if (over.guest && !over.name) st.form.name = freeName(over.guest); if (over.guest) st.form.diskGb = Math.max(st.form.diskGb, DISK[over.guest] || 32); }
    drawList(); drawCentre();
  }
  async function pickIso(file) {
    st.busy = 'hash'; st.hashF = 0; drawCentre();
    const r = await api.pickIso(typeof file === 'string' ? file : undefined);
    st.busy = '';
    if (r && r.ok) { st.form.iso = r; st.form.matched = false; } else if (r) Kit.toast(r.error, { error: true });
    drawCentre();
  }
  api.onHash((h) => { st.hashF = h.f; if (st.busy === 'hash') drawCentre(); });
  async function create() {
    if (problem()) { drawCheck(); return; }
    const f = st.form;
    if (f.provider === 'virtualbox') {
      const go = await Kit.dialog({ title: `Make ${f.name}?`, body: [
        el('p', { text: `VirtualBox makes ${VM.guestOf(f.guest).label} with ${f.cpu} cores, ${f.memGb} GB memory and a ${f.diskGb} GB disk, in the Test machines folder, and installs it from ${f.iso.name} without asking anything more.` }),
        el('p', { text: 'Only this machine is changed. It shows in VirtualBox with a note that this app made it.' }),
      ], actions: [{ label: 'Cancel', value: false }, { label: 'Create machine', value: true, kind: 'filled', icon: 'plus' }] });
      if (!go) return;
    }
    st.busy = 'create'; st.mode = f.provider === 'virtualbox' ? 'making' : 'new'; st.steps = []; drawCentre();
    const r = await api.create({ provider: f.provider, name: f.name, guest: f.guest, cpu: f.cpu, memGb: f.memGb, diskGb: f.diskGb, throwaway: f.throwaway, group: f.group,
      iso: f.iso && f.iso.file, isoSha: f.iso && f.iso.sha256, matched: f.matched, password: f.password });
    st.busy = ''; f.password = '';
    if (r.ok) {
      st.made = r; st.mode = 'made';
      if (motion()) { const b = centre.getBoundingClientRect(); requestAnimationFrame(() => Kit.celebrate(b.left + b.width / 2, b.top + 120)); }
      if (r.machine && f.provider === 'virtualbox' && f.material && st.material) api.openMaterial();
      f.iso = null; f.matched = false; f.group = '';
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
  ui.testvm = { state: () => st, load, pick, newForm, pickIso, create, act, remove, setDomain, dcSave, dcCopy, dcHealth, setForm: (o) => { Object.assign(st.form, o); drawCentre(); } };
  ui.addCommand({ label: 'Test machines', run: () => ui.showWorkspace('testvm') });
  ui.addCommand({ label: 'New throwaway test machine', run: () => { ui.showWorkspace('testvm'); newForm(); } });
})();

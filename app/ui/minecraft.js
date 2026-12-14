// Game servers, Visitor approval and World generator: three pages over the same Minecraft servers.
// Game servers lists them, makes a new one with choices checked against the version, starts and
// stops it and shows its console. Visitor approval turns on one-time codes for players the whitelist
// turns away, with the server's own whitelist read back. World generator sets how a new world is made.
// The Minecraft EULA is only ever accepted by the person's own press of its switch.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const M = window.BSG_MC;
  const el = Kit.el;
  const api = window.bsg && window.bsg.mc;
  const roots = { mc: document.getElementById('ws-mc'), visitor: document.getElementById('ws-mcvisitor'), world: document.getElementById('ws-mcworld') };
  if (!roots.mc || !api || !M) return;

  const st = {
    v: null, cur: '', loaded: false, logFind: null,
    form: { name: '', edition: 'java', channel: 'Release', version: '1.21.4', flavour: 'Paper', place: 'This PC', host: '', view: 10, difficulty: 'peaceful', players: 20, whitelist: false },
    flow: { step: -1, kind: '', text: '', last: null },
    world: { seed: '', levelType: 'minecraft:normal', gamemode: 'survival', difficulty: 'normal', structures: true, spawnProtection: 16, chunks: 100, shape: 'square', out: 'folder' },
  };
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const motion = () => document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cur = () => (st.v ? st.v.servers.find((s) => s.id === st.cur) || st.v.servers[0] || null : null);
  const ask = async (p, okText) => { const r = await p; if (!r.ok) { Kit.toast(r.error, { error: true }); return null; } if (okText) Kit.toast(okText); return r.v; };
  const seg = (label, items, now, pick, cls = '') => el('div', { class: `g-seg ${cls}`, role: 'group', 'aria-label': label },
    items.map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(now === v), onclick: () => pick(v) }, now === v ? Kit.icon('check', 14) : null, t)));
  const sw = (on, label, onChange, disabled) => {
    const input = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: !!on, disabled: !!disabled });
    input.addEventListener('change', () => onChange(input.checked));
    return el('span', { class: 'g-switch' }, input, el('span'));
  };
  const stepper = (label, value, lo, hi, onSet, step = 1, show = String) => el('div', { class: 'g-gs-step' },
    el('button', { type: 'button', class: 'g-btn is-icon', 'aria-label': `Less ${label}`, disabled: value <= lo, onclick: () => onSet(Math.max(lo, value - step)) }, Kit.icon('minus', 16)),
    el('output', { text: show(value) }),
    el('button', { type: 'button', class: 'g-btn is-icon', 'aria-label': `More ${label}`, disabled: value >= hi, onclick: () => onSet(Math.min(hi, value + step)) }, Kit.icon('plus', 16)));
  const placeLine = (s) => (s.place === 'This PC' ? 'process on this PC' : s.place === 'Docker' ? 'Docker on this PC' : s.place === 'SSH' ? `SSH process on ${s.host}` : `SSH Docker on ${s.host}`);
  const what = (s) => `${s.edition === 'java' ? 'Java' : 'Bedrock'} ${s.version}, ${s.flavour}`;
  const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'S';
  const TINTS = ['#3ccf7d', '#3fb8d6', '#e2a93b', '#9b7bf0', '#e0607e'];
  const clock = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const statusOf = (s) => (s.running ? (s.ready ? `Running, ${s.online.length} of ${s.players} players` : 'Starting') : 'Stopped');

  // ================= Game servers =================
  const left = el('section', { class: 'g-glass g-gs-left', dataset: { g: 'panel' } });
  const mid = el('section', { class: 'g-glass g-gs-mid', dataset: { g: 'panel' } });
  const right = el('section', { class: 'g-glass g-gs-right', dataset: { g: 'panel' } });
  const find = Kit.search({ label: 'Search the game servers', placeholder: 'Search servers', onChange: () => drawList() });
  const list = el('div', { class: 'g-gs-list', role: 'listbox', 'aria-label': 'Game servers' });
  left.append(el('div', { class: 'g-gs-head' }, el('h2', { text: 'Game servers' }), el('p', { class: 'g-cap', text: 'Local, Docker and SSH servers in one list.' })), find.el, list,
    el('p', { class: 'g-cap g-gs-foot', text: 'Each server is a folder of its own files. This page sits beside the slicer and does not touch your prints.' }));

  function drawList() {
    const m = find.matcher();
    const rows = (st.v ? st.v.servers : []).filter((s) => m.test(`${s.name} ${what(s)} ${placeLine(s)}`));
    put(list, rows.length ? rows.map((s, i) => {
      const b = el('button', { type: 'button', role: 'option', class: 'g-gs-card' + (s.running ? ' is-on' : ''), 'aria-selected': String(cur() && s.id === cur().id), onclick: () => { st.cur = s.id; drawAll(); } },
        el('span', { class: 'g-gs-av', text: initials(s.name) }),
        el('span', { class: 'g-gs-ct' }, el('strong', {}, el('span', { class: 'g-gs-dot' }), s.name), el('span', { text: `${what(s)}, ${placeLine(s)}` }), el('span', { text: statusOf(s) })));
      b.style.setProperty('--tint', TINTS[i % TINTS.length]);
      return b;
    }) : el('p', { class: 'g-cap', text: st.v && st.v.servers.length ? 'No server matches.' : 'No servers yet. Make one in the middle.' }));
  }

  function drawCreate() {
    const f = st.form;
    const versions = M.SM[f.edition][f.channel];
    if (!versions.includes(f.version)) f.version = versions[0];
    const flavours = M.SM.flavours[f.edition];
    if (!flavours.includes(f.flavour)) f.flavour = flavours[0];
    const why = M.availability(f);
    const jv = M.javaFor(f);
    const have = st.v && st.v.java && st.v.java.found ? st.v.java.major : 0;
    const docker = f.place.includes('Docker');
    const need = f.edition !== 'java' ? 'Bedrock runs its own program, no Java needed.'
      : docker ? `Needs Java ${jv}: the Docker image brings it.`
        : have >= jv ? `Needs Java ${jv}: Java ${have} on this PC is ready.` : have ? `Needs Java ${jv}, and this PC has Java ${have}. Install Java ${jv} first.` : `Needs Java ${jv}, and this PC has no Java yet.`;
    const vs = el('select', { 'aria-label': 'Version' }, versions.map((v) => el('option', { value: v, selected: v === f.version, text: v })));
    vs.addEventListener('change', () => { f.version = vs.value; drawCreate(); });
    const fl = el('select', { 'aria-label': 'Server type' }, flavours.map((v) => el('option', { value: v, selected: v === f.flavour, text: v })));
    fl.addEventListener('change', () => { f.flavour = fl.value; drawCreate(); });
    const name = el('input', { class: 'g-field', 'aria-label': 'Server name', placeholder: 'Server name, like Workshop survival', value: f.name, maxlength: 40 });
    name.addEventListener('input', () => { f.name = name.value; });
    const host = f.place.startsWith('SSH') ? el('input', { class: 'g-field', 'aria-label': 'Machine', placeholder: 'user@machine, like pi@bench.local', value: f.host }) : null;
    if (host) host.addEventListener('input', () => { f.host = host.value; });
    const view = el('input', { type: 'range', min: 2, max: 32, value: f.view, class: 'g-gs-range', 'aria-label': 'View distance' });
    view.addEventListener('input', () => { f.view = Number(view.value); mid.querySelector('.g-gs-viewv').textContent = `${f.view} chunks`; });
    put(mid,
      el('div', { class: 'g-gs-head' }, el('h2', { text: 'Create a server' }), el('p', { class: 'g-cap', text: 'Every choice is checked against the version you pick.' })),
      name,
      el('div', { class: 'g-gs-pair' }, seg('Edition', [['java', 'Java'], ['bedrock', 'Bedrock']], f.edition, (v) => { f.edition = v; drawCreate(); }),
        seg('Channel', [['Release', 'Release'], ['Preview', 'Preview'], ['Older', 'Older']], f.channel, (v) => { f.channel = v; drawCreate(); })),
      el('div', { class: 'g-gs-pair' }, vs, fl),
      seg('Where it runs', M.SM.places.map((p) => [p, p]), f.place, (v) => { f.place = v; drawCreate(); }, 'g-gs-places'),
      host,
      el('div', { class: 'g-gs-check' + (why ? ' is-bad' : '') }, el('p', {}, Kit.icon('layers', 16), need),
        el('p', { class: why ? 'is-bad' : 'is-ok' }, Kit.icon(why ? 'warn' : 'info', 16), why || `${f.flavour} ${f.version} is available and matches this runtime.`)),
      el('div', { class: 'g-gs-row' }, el('strong', { text: 'View distance' }), el('span', { class: 'g-gs-viewv', text: `${f.view} chunks` })),
      view,
      el('p', { class: 'g-cap', text: `Key view-distance, default 10 from the ${f.version} reference` }),
      el('strong', { text: 'Difficulty' }),
      seg('Difficulty', [['peaceful', 'Peaceful'], ['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], f.difficulty, (v) => { f.difficulty = v; drawCreate(); }),
      el('div', { class: 'g-gs-row' }, el('div', { class: 'g-gs-rl' }, el('strong', { text: 'Most players' }), el('span', { class: 'g-cap', text: 'Players allowed at once. Key max-players, default 20 from the reference' })),
        stepper('players', f.players, 1, 200, (n) => { f.players = n; drawCreate(); })),
      el('label', { class: 'g-gs-row' }, el('div', { class: 'g-gs-rl' }, el('strong', { text: 'Whitelist' }), el('span', { class: 'g-cap', text: 'Only approved players can join. Key white-list, default off from the reference' })),
        sw(f.whitelist, 'Whitelist', (on) => { f.whitelist = on; })),
      el('div', { class: 'g-gs-bot' }, el('p', { class: 'g-cap', text: 'Settings are typed per version, never a plain text editor.' }),
        el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, disabled: !!why, onclick: create }, Kit.icon('plus', 16), 'Create server')));
    Kit.enhance(mid);
  }
  async function create(e) {
    const f = st.form;
    if (!f.name.trim()) { Kit.toast('Give the server a name first.', { error: true }); mid.querySelector('input[aria-label="Server name"]').focus(); return; }
    const sv = await ask(api.create(f), `Made ${f.name.trim()}. Accept the Minecraft EULA on it before it starts.`);
    if (!sv) return;
    if (motion() && e) Kit.celebrate(e.clientX, e.clientY);
    st.cur = sv.id; f.name = '';
    await refresh();
  }

  const logBox = el('div', { class: 'g-gs-log', role: 'log', 'aria-label': 'Server console', tabIndex: 0 });
  const logFind = Kit.search({ label: 'Search the console', placeholder: 'Search the console', onChange: () => drawLog() });
  const cmd = el('input', { class: 'g-field', 'aria-label': 'Console command', placeholder: 'Command, like list or say hello', autocomplete: 'off' });
  cmd.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendCmd(); });
  async function sendCmd() {
    const s = cur(); if (!s || !cmd.value.trim()) return;
    const line = cmd.value; cmd.value = '';
    await ask(api.send(s.id, line));
    refresh();
  }
  function drawLog() {
    const s = cur();
    const m = logFind.matcher();
    const lines = s ? s.log.filter(([l]) => m.test(l)).slice(-120) : [];
    put(logBox, lines.length ? lines.map(([l, k]) => el('div', { class: `is-k${k}`, text: l })) : el('p', { class: 'g-cap', text: s && s.running ? 'Waiting for the server to print.' : 'Start the server to see its console here.' }));
    logBox.scrollTop = logBox.scrollHeight;
  }
  function drawServer() {
    const s = cur();
    if (!s) { put(right, el('div', { class: 'g-gs-head' }, el('h2', { text: 'No server yet' }), el('p', { class: 'g-cap', text: 'Make one in Create a server, and it shows here.' }))); return; }
    const chip = el('span', { class: 'g-chip g-gs-state' + (s.running ? ' is-on' : '') }, el('span', { class: 'g-gs-dot' }), s.running ? (s.ready ? 'Running' : 'Starting') : 'Stopped');
    const needs = !s.running && s.place !== 'SSH' ? [
      !s.eula ? el('label', { class: 'g-gs-need' }, el('div', { class: 'g-gs-rl' }, el('strong', { text: 'I accept the Minecraft EULA' }), el('span', { class: 'g-cap', text: 'Required before the server runs. Read it at aka.ms/MinecraftEULA. Off until you accept it here.' })),
        sw(false, 'I accept the Minecraft EULA', async (on) => { if (on) { await ask(api.eula(s.id, true), 'EULA accepted for this server.'); refresh(); } })) : null,
      s.eula && !s.jar ? el('div', { class: 'g-gs-need' }, el('div', { class: 'g-gs-rl' }, el('strong', { text: 'Pick the server program' }), el('span', { class: 'g-cap', text: `The ${s.flavour} ${s.version} server you downloaded. It is copied into this server's folder.` })),
        el('button', { type: 'button', class: 'g-btn is-tonal is-small', onclick: async () => { const r = await ask(api.pickJar(s.id)); if (r) { Kit.toast('Server program copied in.'); refresh(); } } }, Kit.icon('folder', 15), 'Pick')) : null,
    ] : s.place === 'SSH' && !s.running ? [el('p', { class: 'g-gs-need g-cap', text: `The start files are saved for ${s.host}. Copy the folder there and start the service, or make it an SSH Docker server to start it from here.` })] : [];
    const canStart = s.running || (s.place !== 'SSH' && s.eula && s.jar);
    put(right,
      el('div', { class: 'g-gs-shead' }, el('div', { class: 'g-gs-head' }, el('h2', { text: s.name }), el('p', { class: 'g-cap', text: `${what(s)}, ${placeLine(s)}` })), chip,
        el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'More for this server', onclick: (e) => serverMenu(e, s) }, Kit.icon('more', 18))),
      el('div', { class: 'g-gs-acts' },
        el('button', { type: 'button', class: 'g-btn is-filled', dataset: s.running ? {} : { g: 'cta' }, disabled: !canStart, onclick: () => (s.running ? stopServer(s) : startServer(s)) }, Kit.icon(s.running ? 'stop' : 'play', 16), s.running ? 'Stop server' : 'Start server'),
        el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => backup(s) }, Kit.icon('disk', 16), 'Back up world')),
      needs,
      s.online.length ? el('div', { class: 'g-gs-players' }, s.online.map((p, i) => { const c = el('span', { class: 'g-chip g-gs-player' }, el('span', { class: 'g-gs-face' }), p); c.style.setProperty('--tint', TINTS[i % TINTS.length]); return c; })) : null,
      el('p', { class: 'g-cap', text: s.running ? `${s.online.length} of ${s.players} online` : `${s.players} players at most` }),
      logFind.el, logBox,
      el('div', { class: 'g-gs-send' }, cmd, el('button', { type: 'button', class: 'g-btn is-tonal', disabled: !s.running, onclick: sendCmd }, Kit.icon('arrow', 16), 'Send')));
    cmd.disabled = !s.running;
    drawLog();
  }
  function serverMenu(e, s) {
    Kit.menu(e.clientX, e.clientY, [
      { label: 'Open the server folder', icon: 'folder', run: () => ask(api.openDir(s.id)) },
      { label: 'Whitelist and visitors', icon: 'shield', run: () => ui.showWorkspace('mcvisitor') },
      { label: 'World generator', icon: 'globe', run: () => ui.showWorkspace('mcworld') },
      { sep: true },
      { label: 'Remove this server', icon: 'trash', danger: true, disabled: s.running, run: async () => {
        const go = await Kit.confirmTwoKey({ title: `Remove ${s.name}?`, body: 'Its folder goes, with the world, the backups and the whitelist. The server program you downloaded stays where you got it.', confirmLabel: 'Remove server' });
        if (go) { await ask(api.remove(s.id), `Removed ${s.name}.`); st.cur = ''; refresh(); }
      } },
    ], { label: `More for ${s.name}` });
  }
  async function startServer(s) { if (await ask(api.start(s.id), `Starting ${s.name}.`)) refresh(); }
  async function stopServer(s) { if (await ask(api.stop(s.id), `${s.name} stopped cleanly.`)) refresh(); }
  async function backup(s) { const r = await ask(api.backup(s.id)); if (r) Kit.toast(`Backed up ${r.files} world files into ${r.file.split(/[\\/]/).pop()}.`, { action: { label: 'Open folder', run: () => api.openDir(s.id) } }); }

  roots.mc.classList.add('g-gs');
  roots.mc.append(el('div', { class: 'g-gs-cols' }, left, mid, right));

  // ================= Visitor approval =================
  const RULE = [
    ['Real enable, configure and disable per server', 'Works'],
    ['Visitor page opens without management sign-in', 'Works'],
    ['One-time code inside the disconnect message', 'Needs a plugin'],
    ['No link inside the disconnect message', 'Works'],
    ['Expired, rate-limited and replayed codes refused', 'Works'],
    ['Wrong server or wrong profile refused', 'Works'],
    ['Bans and privileged identities preserved', 'Works'],
    ['Native readback, then an ordinary reconnect', 'Works'],
  ];
  const vTop = el('section', { class: 'g-glass g-mcv-top', dataset: { g: 'panel' } });
  const vScope = el('section', { class: 'g-glass g-mcv-scope', dataset: { g: 'panel' } });
  const vRule = el('section', { class: 'g-glass g-mcv-rule', dataset: { g: 'panel' } });
  const vOps = el('section', { class: 'g-glass g-mcv-ops', dataset: { g: 'panel' } });
  const vFlow = el('section', { class: 'g-glass g-mcv-flow', dataset: { g: 'panel' } });
  const ruleFind = Kit.search({ label: 'Search what the rule asks for', placeholder: 'Search the rule', onChange: () => drawRule() });
  const ruleList = el('ul', { class: 'g-mcv-list' });
  vRule.append(el('div', { class: 'g-gs-row' }, el('h2', { text: 'What the rule asks for' }), el('span', { class: 'g-cap', text: `${RULE.length} items` })), ruleFind.el, ruleList);
  function drawRule() {
    const m = ruleFind.matcher();
    put(ruleList, RULE.filter(([t]) => m.test(t)).map(([t, s]) => el('li', { class: s === 'Works' ? 'is-ok' : 'is-part' }, Kit.icon(s === 'Works' ? 'check' : 'info', 15), el('span', { text: t }), el('em', { text: s }))));
  }
  const serverPick = (onPick) => {
    const s = cur();
    const sel = el('select', { 'aria-label': 'Server' }, (st.v ? st.v.servers : []).map((x) => el('option', { value: x.id, selected: s && x.id === s.id, text: `${x.name}: ${x.edition === 'java' ? 'Java' : 'Bedrock'} ${x.version}` })));
    sel.addEventListener('change', () => { st.cur = sel.value; onPick(); });
    return sel;
  };
  function drawVisitor() {
    const s = cur();
    put(vTop, el('span', { class: 'g-mcv-ic', 'aria-hidden': 'true' }, Kit.icon('shield', 24)),
      el('div', { class: 'g-gs-head' }, el('h1', { text: 'Visitor self-approval' }), el('p', { class: 'g-cap', text: 'A player the whitelist turns away gets a one-time code, and the server itself adds them.' })),
      el('span', { class: 'g-chip g-mcv-chip' + (s && s.visitor && s.whitelist ? ' is-on' : '') }, el('span', { class: 'g-gs-dot' }), s ? (s.visitor && s.whitelist ? `Visitors welcome on ${s.name}` : `Off on ${s.name}`) : 'No server yet'));
    put(vScope, el('p', { class: 'g-mcv-kick', text: 'Scope check' }), el('h2', { text: 'In scope: Game servers hosts them' }),
      el('p', { text: 'The rule covers apps that host Minecraft servers, and Game servers does. The page works on the same servers and their own whitelist.json.' }),
      el('div', { class: 'g-gs-players' }, el('span', { class: 'g-chip', text: 'Rule applies to apps' }), el('span', { class: 'g-chip', text: 'Game servers is that app' })));
    if (!s) { put(vOps, el('h2', { text: 'Operator controls' }), el('p', { class: 'g-cap', text: 'Make a server on Game servers first.' })); put(vFlow, el('h2', { text: 'Visitor flow' })); return; }
    const port = st.v.visitorPort;
    put(vOps,
      el('div', { class: 'g-gs-head' }, el('h2', { text: 'Operator controls' }), el('p', { class: 'g-cap', text: 'Per server, on the real native whitelist' })),
      serverPick(drawVisitor),
      el('label', { class: 'g-gs-row' }, el('div', { class: 'g-gs-rl' }, el('strong', { text: 'Native whitelist' }), el('span', { class: 'g-cap', text: 'Only listed players can join. Written to the server\'s own settings.' })),
        sw(s.whitelist, 'Native whitelist', (on) => upd(s, { whitelist: on }))),
      el('label', { class: 'g-gs-row' }, el('div', { class: 'g-gs-rl' }, el('strong', { text: 'Visitor approval page' }), el('span', { class: 'g-cap', text: port ? `Open now on port ${port} of this computer. Anyone who can reach it may open it.` : 'A page anyone who can reach this computer may open. Off until you turn it on.' })),
        sw(s.visitor, 'Visitor approval page', (on) => upd(s, { visitor: on }), !s.whitelist)),
      el('div', { class: 'g-gs-row' }, el('div', { class: 'g-gs-rl' }, el('strong', { text: 'Code lifetime' }), el('span', { class: 'g-cap', text: 'Short on purpose: a code works once, for one server and one profile.' })),
        stepper('code lifetime', s.codeLife || 5, 1, 30, (n) => upd(s, { codeLife: n }), 1, (n) => `${n} min`)),
      el('p', { class: 'g-mcv-kick', text: 'Always protected' }),
      el('div', { class: 'g-gs-players' }, el('span', { class: 'g-chip' }, Kit.icon('lock', 13), 'Bans stay in force'), el('span', { class: 'g-chip' }, Kit.icon('lock', 13), 'Operators untouched'), el('span', { class: 'g-chip' }, Kit.icon('key', 13), 'Trusted operator recovery')),
      (() => { const b = el('input', { class: 'g-field', 'aria-label': 'Banned players', placeholder: 'Banned players, comma between names', value: (s.bans || []).join(', ') }); b.addEventListener('change', () => upd(s, { bans: b.value.split(/[,\s]+/).filter(Boolean) })); return b; })(),
      el('p', { class: 'g-cap g-gs-foot', text: !s.whitelist ? 'Whitelist off: anyone can join, so no codes are made.' : !s.visitor ? 'Whitelist on, visitor page off: only operators add players.' : `Whitelist on, visitor page on: a turned-away player gets a code that lasts ${s.codeLife} minutes.` }));
    Kit.enhance(vOps);
    drawFlow();
  }
  const FLOW = [['Server turns the player away', 'The whitelist refuses them, and a code is made for that name.'], ['Visitor opens the approval page', 'Address shared separately, no management sign-in'], ['Native whitelist readback', 'The server adds them, and whitelist.json is read back'], ['Ordinary reconnect', 'The visitor joins like any listed player']];
  function drawFlow() {
    const s = cur(); if (!s) return;
    const f = st.flow;
    const waiting = s.waiting.filter((w) => w.until > Date.now());
    put(vFlow,
      el('div', { class: 'g-gs-head' }, el('h2', { text: 'Visitor flow' }), el('p', { class: 'g-cap', text: 'Approval counts only after native readback and an ordinary reconnect.' })),
      waiting.length ? el('div', { class: 'g-mcv-wait' }, el('p', { class: 'g-mcv-kick', text: 'Waiting visitors' }), waiting.map((w) => el('div', { class: 'g-gs-row' }, el('strong', { text: w.name }), el('code', { text: w.code }), el('span', { class: 'g-cap', text: `until ${clock(w.until)}` }))))
        : el('p', { class: 'g-cap g-mcv-none', text: s.running ? (f.last ? 'Nobody else is waiting. When the next player is turned away, their code shows here for you to pass on.' : 'Nobody has been turned away yet. When someone is, their code shows here for you to pass on, because the server\'s own message cannot carry it without a plugin.') : 'Start the server to watch for turned-away players.' }),
      el('ol', { class: 'g-mcv-steps' }, FLOW.map(([t, sub], i) => {
        const state = i < f.step ? 'done' : i === f.step ? f.kind : 'wait';
        return el('li', { class: `is-${state}` }, el('span', { class: 'g-mcv-n', text: String(i + 1) }), el('div', { class: 'g-gs-rl' }, el('strong', { text: t }), el('span', { class: 'g-cap', text: i === f.step && f.text ? f.text : sub })),
          el('span', { class: 'g-chip', text: state === 'done' ? 'Done' : state === 'bad' ? 'Refused' : state === 'run' ? 'Now' : 'Waiting' }));
      })),
      el('div', { class: 'g-mcv-acts' },
        el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: play }, 'Approve the first visitor'),
        el('button', { type: 'button', class: 'g-btn is-tonal', disabled: !f.last, onclick: replay }, Kit.icon('play', 15), 'Try a reused code'),
        el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { st.flow = { step: -1, kind: '', text: '', last: null }; drawFlow(); } }, Kit.icon('undo', 15), 'Reset')));
  }
  async function play(e) {
    const s = cur();
    const w = s.waiting.find((x) => x.until > Date.now());
    if (!w) { Kit.toast('Nobody is waiting. A code shows here when the whitelist turns a player away.', { error: true }); return; }
    st.flow = { step: 0, kind: 'run', text: `${w.name} got code ${w.code}.`, last: w }; drawFlow();
    await new Promise((r) => setTimeout(r, motion() ? 600 : 0));
    st.flow.step = 1; st.flow.text = `Checking ${w.name} with ${w.code}`; drawFlow();
    const r = await ask(api.approve(s.id, { name: w.name, code: w.code }));
    if (!r) return;
    st.flow.step = r.ok ? 3 : (r.why === 'readback' ? 2 : 1);
    st.flow.kind = r.ok ? 'run' : 'bad'; st.flow.text = r.ok ? `${r.text}` : r.text;
    if (r.ok && motion() && e) Kit.celebrate(e.clientX, e.clientY);
    await refresh();
  }
  async function replay() {
    const s = cur(); const w = st.flow.last; if (!w) return;
    const r = await ask(api.approve(s.id, { name: w.name, code: w.code }));
    if (!r) return;
    st.flow = { ...st.flow, step: 1, kind: r.ok ? 'run' : 'bad', text: r.text };
    drawFlow();
  }
  async function upd(s, patch) { const r = await ask(api.update(s.id, patch)); if (r) await refresh(); }
  roots.visitor.classList.add('g-mcv');
  roots.visitor.append(vTop, el('div', { class: 'g-mcv-cols' }, el('div', { class: 'g-mcv-side' }, vScope, vRule), vOps, vFlow));

  // ================= World generator =================
  const wTop = el('section', { class: 'g-glass g-mcv-top', dataset: { g: 'panel' } });
  const wMap = el('section', { class: 'g-glass g-mcw-map', dataset: { g: 'panel' } });
  const wSet = el('section', { class: 'g-glass g-mcw-set', dataset: { g: 'panel' } });
  const wOpt = el('section', { class: 'g-glass g-mcw-opt', dataset: { g: 'panel' } });
  const wWhy = el('section', { class: 'g-glass g-mcw-why', dataset: { g: 'panel' } });
  const canvas = el('canvas', { class: 'g-mcw-canvas', width: 360, height: 360, 'aria-label': 'Land and water preview for this seed' });
  const optFind = Kit.search({ label: 'Search the world options', placeholder: 'Search world options', onChange: () => drawWorld() });
  function paint() {
    const w = st.world; const n = 180;
    const h = M.terrain(w.seed || '0', n, w.levelType === 'minecraft:large_biomes' ? 0.012 : 0.03);
    const ctx = canvas.getContext('2d'); const img = ctx.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      let v = h[i]; if (w.levelType === 'minecraft:amplified') v = Math.pow(v, 0.7);
      const c = w.levelType === 'minecraft:flat' ? [96, 150, 72] : v < 0.42 ? [32, 84, 150 + v * 80] : v < 0.47 ? [206, 192, 132] : v < 0.68 ? [52 + v * 60, 128 + v * 60, 60] : v < 0.8 ? [110, 112, 104] : [232, 236, 240];
      img.data.set([...c, 255], i * 4);
    }
    const tmp = document.createElement('canvas'); tmp.width = n; tmp.height = n; tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, 360, 360);
    ctx.save();
    if (w.shape === 'circle') { ctx.beginPath(); ctx.arc(180, 180, 180, 0, Math.PI * 2); ctx.clip(); }
    ctx.drawImage(tmp, 0, 0, 360, 360);
    const lines = Math.max(1, Math.round(w.chunks / 10));
    ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1;
    for (let i = 1; i < lines; i++) { const p = Math.round((i * 360) / lines) + 0.5; ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 360); ctx.moveTo(0, p); ctx.lineTo(360, p); ctx.stroke(); }
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(180, 180, 5, 0, Math.PI * 2); ctx.fill();
  }
  function drawWorld() {
    const s = cur(); const w = st.world;
    const plan = M.worldPlan({ chunks: w.chunks, shape: w.shape });
    put(wTop, el('span', { class: 'g-mcv-ic is-world', 'aria-hidden': 'true' }, Kit.icon('globe', 24)),
      el('div', { class: 'g-gs-head' }, el('h1', { text: 'World generator' }), el('p', { class: 'g-cap', text: 'How a server\'s next world is made: seed, type, size and its border. The server makes it when it first starts.' })),
      el('span', { class: 'g-chip g-mcv-chip' + (s ? ' is-on' : '') }, el('span', { class: 'g-gs-dot' }), s ? `For ${s.name}` : 'No server yet'));
    put(wMap, el('div', { class: 'g-gs-players' }, el('span', { class: 'g-chip', text: `${plan.side} × ${plan.side} chunks` }), el('span', { class: 'g-chip', text: `${plan.blocks.toLocaleString('en')} × ${plan.blocks.toLocaleString('en')} blocks` }),
      el('span', { class: 'g-cap g-mcw-grid', text: `Grid line every 10 chunks, about ${plan.mbLow} to ${plan.mbHigh} MB once explored` })), el('div', { class: 'g-mcw-stage' }, canvas));
    paint();
    const ready = !!(s && s.eula);
    put(wSet,
      el('div', { class: 'g-gs-head' }, el('h2', { text: 'Generator settings' }), el('p', { class: 'g-cap', text: 'Typed controls, values from the server\'s own settings.' })),
      el('p', { class: 'g-mcv-kick', text: 'Server' }), s ? serverPick(drawWorld) : el('p', { class: 'g-cap', text: 'Make a server on Game servers first.' }),
      el('p', { class: 'g-mcv-kick', text: 'Size in chunks' }),
      el('div', { class: 'g-mcw-size' }, stepper('size', w.chunks, 10, 2000, (n) => { w.chunks = n; drawWorld(); }, 10, (n) => `${n} x ${n} chunks`)),
      el('p', { class: 'g-cap', text: 'Default 100 by 100 chunks. The world border is set to this square.' }),
      el('p', { class: 'g-mcv-kick', text: 'Area' }),
      seg('Area', [['square', 'Square'], ['circle', 'Round area']], w.shape, (v) => { w.shape = v; drawWorld(); }),
      el('p', { class: 'g-mcv-kick', text: 'Copy the settings out' }),
      seg('Output', [['folder', 'Folder'], ['zip', 'ZIP']], w.out, (v) => { w.out = v; drawWorld(); }),
      el('button', { type: 'button', class: 'g-btn is-tonal', disabled: !s, onclick: async () => { const r = await ask(api.exportWorld(s.id, w.out === 'zip')); if (r) Kit.toast(`Saved to ${r.file}`); } }, Kit.icon('folder', 15), 'Browse and save'),
      s ? el('label', { class: 'g-gs-row' }, el('div', { class: 'g-gs-rl' }, el('strong', { text: 'I accept the server EULA' }), el('span', { class: 'g-cap', text: 'Required before the server runs. Off until you accept it here.' })),
        sw(s.eula, 'I accept the server EULA', async (on) => { await ask(api.eula(s.id, on)); refresh(); })) : null,
      el('button', { type: 'button', class: 'g-btn is-filled g-mcw-go', dataset: ready ? { g: 'cta' } : {}, disabled: !ready || s.running, onclick: make }, Kit.icon('spark', 16), !s ? 'Make a server first' : !ready ? 'Accept the EULA first' : s.running ? 'Stop the server first' : 'Make the world'));
    const m = optFind.matcher();
    const opt = (label, node) => (m.test(label) ? el('div', { class: 'g-mcw-o' }, el('span', { text: label }), node) : null);
    const pick = (label, key, items) => { const sel = el('select', { 'aria-label': label }, items.map(([v, t]) => el('option', { value: v, selected: String(w[key]) === String(v), text: t }))); sel.addEventListener('change', () => { w[key] = sel.value === 'true' ? true : sel.value === 'false' ? false : sel.value; drawWorld(); }); return sel; };
    const seed = el('input', { class: 'g-field g-mcw-seed', 'aria-label': 'Seed', value: w.seed, placeholder: 'Random' });
    seed.addEventListener('change', () => { w.seed = seed.value.trim(); drawWorld(); });
    put(wOpt, el('h2', { text: 'World options' }), optFind.el,
      opt('Seed', el('span', { class: 'g-mcw-seedrow' }, seed, el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'New random seed', onclick: () => { w.seed = String((Math.random() * 2 ** 32 - 2 ** 31) | 0); drawWorld(); } }, Kit.icon('dice', 16)))),
      opt('World type', pick('World type', 'levelType', [['minecraft:normal', 'Default'], ['minecraft:flat', 'Flat'], ['minecraft:large_biomes', 'Large biomes'], ['minecraft:amplified', 'Amplified']])),
      opt('Game mode', pick('Game mode', 'gamemode', [['survival', 'Survival'], ['creative', 'Creative'], ['adventure', 'Adventure'], ['spectator', 'Spectator']])),
      opt('Difficulty', pick('Difficulty', 'difficulty', [['peaceful', 'Peaceful'], ['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']])),
      opt('Generate structures', pick('Generate structures', 'structures', [['true', 'On'], ['false', 'Off']])),
      opt('Spawn protection', pick('Spawn protection', 'spawnProtection', [[0, 'Off'], [4, '4 blocks'], [16, '16 blocks'], [32, '32 blocks']])),
      opt('Bonus chest', el('span', { class: 'g-chip', title: 'A server has no bonus chest setting.', text: 'Off' })));
    Kit.enhance(wSet); Kit.enhance(wOpt);
    put(wWhy, el('p', {}, el('span', { class: 'g-mcv-kick', text: 'Why it is in scope ' }), 'The rule asks every Minecraft server tab for a world generator. Game servers hosts them, so this page sets their next world. ',
      el('span', { class: 'g-mcv-kick', text: 'Not done here ' }), 'Pre-making the chunks before anyone plays needs a server plugin.'));
  }
  async function make(e) {
    const s = cur(); if (!s) return;
    let r = await api.world(s.id, st.world);
    if (!r.ok && /already has a world/.test(r.error)) {
      const go = await Kit.confirmTwoKey({ title: `Make a new world for ${s.name}?`, body: 'The old world folder moves into this server\'s backups, whole. The new one is made when the server next starts.', confirmLabel: 'Make the new world' });
      if (!go) return;
      r = await api.world(s.id, { ...st.world, replace: true });
    }
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    Kit.toast(`${s.name} makes a ${r.v.plan.side} by ${r.v.plan.side} chunk world when it next starts.`);
    if (motion() && e) Kit.celebrate(e.clientX, e.clientY);
  }
  roots.world.classList.add('g-mcv');
  roots.world.append(wTop, el('div', { class: 'g-mcw-cols' }, wMap, wSet, el('div', { class: 'g-mcw-side' }, wOpt, wWhy)));

  // ================= Shared =================
  function drawAll() {
    drawList(); drawServer();
    if (!roots.visitor.hidden) drawVisitor();
    if (!roots.world.hidden) drawWorld();
  }
  async function refresh() {
    const r = await api.list();
    if (!r.ok) { Kit.toast(r.error, { error: true }); return; }
    st.v = r.v;
    if (!st.cur || !st.v.servers.some((s) => s.id === st.cur)) st.cur = st.v.servers[0] ? st.v.servers[0].id : '';
    drawList(); drawServer(); drawVisitor(); drawWorld();
  }
  async function load() { st.loaded = true; drawCreate(); drawRule(); await refresh(); }
  let soon = 0;
  api.onEvent((ev) => {
    if (ev.visitorError) Kit.toast(`The visitor page could not open: ${ev.visitorError}`, { error: true });
    if (ev.waiting) Kit.toast(`${ev.waiting.name} was turned away and got code ${ev.waiting.code}.`);
    clearTimeout(soon); soon = setTimeout(() => { if (st.loaded) refresh(); }, ev.line ? 250 : 0);
  });
  for (const r of Object.values(roots)) {
    new MutationObserver(() => { if (!r.hidden) { if (!st.loaded) load(); else refresh(); } }).observe(r, { attributes: true, attributeFilter: ['hidden'] });
    if (!r.hidden && !st.loaded) load();
  }
  ui.mc = { state: () => st, load, refresh, pick: (id) => { st.cur = id; drawAll(); }, form: (patch) => { Object.assign(st.form, patch); drawCreate(); }, create, start: (id) => startServer(cur()), send: (line) => { cmd.value = line; return sendCmd(); }, play, replay, world: (patch) => { Object.assign(st.world, patch); drawWorld(); }, make };
  ui.addCommand({ label: 'Game servers', icon: 'globe', run: () => ui.showWorkspace('mc') });
  ui.addCommand({ label: 'Visitor approval for game servers', icon: 'shield', run: () => ui.showWorkspace('mcvisitor') });
  ui.addCommand({ label: 'World generator', icon: 'globe', run: () => ui.showWorkspace('mcworld') });
})();

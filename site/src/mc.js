// The page "Minecraft rule examples": the whitelist approval rule and the world generator rule,
// working on a sample server in this tab. It makes whitelist.json and server.properties as files to
// download; it runs no server, writes no eula.txt and sends nothing anywhere (rules in mc-core.js).
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-mc]');
  const B = window.BSG;
  const M = window.BSG_MC;
  if (!root || !B || !M) return;
  const { $, $$, toast, icon } = B;
  const motion = () => document.documentElement.dataset.motion === 'full';
  const download = (text, name, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const flip = (btn) => { const on = btn.getAttribute('aria-checked') !== 'true'; btn.setAttribute('aria-checked', String(on)); return on; };
  const segOf = (group, onPick) => {
    for (const b of $$('button', group)) b.addEventListener('click', () => {
      for (const o of $$('button', group)) o.setAttribute('aria-pressed', String(o === b));
      onPick(b.dataset.value);
    });
  };

  // ---- Tabs: one rule at a time
  const secs = $$('.mcsec', root);
  const tabs = $$('[data-mc-tab]', root);
  const show = (id) => {
    const want = secs.some((s) => s.id === id) ? id : 'whitelist';
    for (const s of secs) s.hidden = s.id !== want;
    for (const t of tabs) t.setAttribute('aria-current', String(t.dataset.mcTab === want));
  };
  for (const t of tabs) t.addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', `#${t.dataset.mcTab}`); show(t.dataset.mcTab); });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(location.hash.slice(1));

  // ---- Whitelist approval
  const st = { server: 'survival', whitelist: true, visitor: false, life: 5, gates: {}, last: null, step: -1 };
  const gate = () => (st.gates[st.server] ||= Object.assign(M.newGate(), { ops: ['Owner_Sample'] }));
  const nameIn = $('[data-mc-name]', root);
  const codeIn = $('[data-mc-code]', root);
  const bansIn = $('[data-mc-bans]', root);
  const res = $('[data-mc-res]', root);
  const msg = $('[data-mc-msg]', root);
  const opLine = $('[data-mc-op]', root);
  const steps = $$('[data-mc-step]', root);
  const readBans = () => { gate().bans = bansIn.value.split(/[,\s]+/).filter(Boolean); };
  const opText = () => {
    if (!st.whitelist) return 'Whitelist off: anyone can join this server, so no codes are issued.';
    if (!st.visitor) return 'Whitelist on, visitor page off: only operators add players.';
    return `Whitelist on, visitor page on: an unlisted player gets a code that lasts ${st.life} minute${st.life === 1 ? '' : 's'}.`;
  };
  const setStep = (n, kind, text) => {
    const li = steps[n];
    if (!li) return;
    const chip = $('[data-mc-st]', li);
    chip.className = `chip ${kind}`;
    chip.textContent = text;
    li.dataset.state = kind;
  };
  const resetSteps = () => { steps.forEach((_, n) => setStep(n, 'mute', 'Waiting')); st.step = -1; };
  const say = (ok, text) => {
    res.hidden = false;
    res.className = `mcres ${ok ? 'ok' : 'bad'}`;
    res.innerHTML = `${icon(ok ? 'okcircle' : 'error', 's')}<span></span>`;
    res.lastElementChild.textContent = text;
    if (!ok && motion()) { res.classList.remove('shake'); void res.offsetWidth; res.classList.add('shake'); }
  };
  const drawList = () => {
    const list = gate().whitelist;
    $('[data-mc-wljson]', root).textContent = M.writeWhitelist(list).trim();
    $('[data-mc-wlcount]', root).textContent = list.length ? `${list.length} player${list.length === 1 ? '' : 's'} on ${st.server}.` : `No players listed on ${st.server} yet.`;
  };
  const drawOps = () => { opLine.textContent = opText(); drawList(); };
  const celebrate = () => { if (!motion()) return; root.classList.remove('mcyay'); void root.offsetWidth; root.classList.add('mcyay'); setTimeout(() => root.classList.remove('mcyay'), 2400); };

  B.wireCombo($('[data-mc-srv] .combo', root), (v) => { st.server = v; readBans(); resetSteps(); msg.hidden = true; res.hidden = true; drawOps(); });
  $('[data-mc-wl]', root).addEventListener('click', (e) => { st.whitelist = flip(e.currentTarget); drawOps(); });
  $('[data-mc-va]', root).addEventListener('click', (e) => { st.visitor = flip(e.currentTarget); drawOps(); });
  const life = $('[data-mc-life]', root);
  life.addEventListener('input', () => { st.life = Number(life.value); $('[data-mc-lifeout]', root).textContent = `${st.life} min`; drawOps(); });
  bansIn.addEventListener('change', readBans);

  const join = () => {
    readBans();
    const name = nameIn.value.trim();
    resetSteps();
    if (!M.validName(name)) { say(false, 'A player name is 3 to 16 letters, digits or underscores.'); return null; }
    const g = gate();
    if (g.bans.some((b) => b.toLowerCase() === name.toLowerCase())) { msg.hidden = false; $('[data-mc-msgtext]', root).textContent = 'You are banned from this server.'; say(false, 'Banned players get no code. A ban stays in force.'); return null; }
    if (!st.whitelist) { msg.hidden = true; say(true, 'The whitelist is off, so this player joins straight away.'); return null; }
    if (g.whitelist.some((x) => x.uuid === M.offlineUuid(name))) { msg.hidden = true; say(true, `${name} is already on the whitelist and joins.`); return null; }
    if (!st.visitor) { msg.hidden = false; $('[data-mc-msgtext]', root).textContent = 'You are not white-listed on this server!'; say(false, 'The visitor page is off, so the message holds no code. Turn it on in the operator controls.'); return null; }
    const out = M.issue(g, { server: st.server, name, now: Date.now(), lifeMin: st.life });
    st.last = { code: out.code, name, server: st.server };
    msg.hidden = false;
    $('[data-mc-msgtext]', root).textContent = out.message;
    setStep(0, 'ok', 'Shown');
    res.hidden = true;
    return out.code;
  };
  const approve = (code) => {
    readBans();
    const name = nameIn.value.trim();
    setStep(1, 'acc', 'Opened');
    const r = M.approve(gate(), { server: st.server, name, code, now: Date.now(), settings: { whitelist: st.whitelist, visitor: st.visitor } });
    if (!r.ok) { setStep(1, 'bad', 'Refused'); say(false, r.text); return false; }
    setStep(2, 'ok', 'Read back');
    setStep(3, 'ok', 'Joined');
    say(true, r.text);
    drawList();
    celebrate();
    return true;
  };
  $('[data-mc-join]', root).addEventListener('click', join);
  $('[data-mc-approve]', root).addEventListener('click', () => approve(codeIn.value));
  $('[data-mc-play]', root).addEventListener('click', () => {
    if (!st.visitor) { st.visitor = true; $('[data-mc-va]', root).setAttribute('aria-checked', 'true'); }
    if (!st.whitelist) { st.whitelist = true; $('[data-mc-wl]', root).setAttribute('aria-checked', 'true'); }
    drawOps();
    const code = join();
    if (!code) return;
    codeIn.value = code;
    if (motion()) setTimeout(() => approve(code), 700); else approve(code);
  });
  $('[data-mc-reuse]', root).addEventListener('click', () => {
    if (!st.last) { say(false, 'No code has been issued yet. Play the visitor flow first.'); return; }
    codeIn.value = st.last.code;
    nameIn.value = st.last.name;
    approve(st.last.code);
  });
  $('[data-mc-reset]', root).addEventListener('click', () => {
    st.gates = {};
    st.last = null;
    codeIn.value = '';
    msg.hidden = true;
    res.hidden = true;
    resetSteps();
    drawOps();
    toast('The sample server is back to its first state.');
  });
  $('[data-mc-import]', root).addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 1024 * 1024) { toast('That file is over 1 MB, which is far more than a whitelist.', { kind: 'warn' }); return; }
    try {
      const list = M.readWhitelist(await f.text());
      gate().whitelist = list;
      drawList();
      toast(`Read ${list.length} player${list.length === 1 ? '' : 's'} into ${st.server}.`);
    } catch (err) { toast(`This file could not be read: ${err.message}`, { kind: 'warn' }); }
  });
  $('[data-mc-export]', root).addEventListener('click', () => download(M.writeWhitelist(gate().whitelist), 'whitelist.json', 'application/json'));
  const rq = $$('.mclist [data-item]', root);
  rq.forEach((li, n) => li.style.setProperty('--d', String(n)));
  drawOps();

  // ---- World generator
  const w = { version: '1.21.4', chunks: 100, shape: 'square', type: 'minecraft:normal', structures: true, difficulty: 'normal', view: 10 };
  const seedIn = $('[data-mc-seed]', root);
  const motdIn = $('[data-mc-opt="motd"]', root);
  const canvas = $('[data-mc-canvas]', root);
  const plan = () => M.worldPlan({ chunks: w.chunks, shape: w.shape });
  const css = (n) => getComputedStyle(root).getPropertyValue(n).trim();
  const draw = () => {
    const p = plan();
    $('[data-mc-size]', root).textContent = `${p.side} by ${p.side} chunks`;
    $('[data-mc-blocks]', root).textContent = `${p.blocks} by ${p.blocks} blocks`;
    $('[data-mc-shapecap]', root).textContent = `${w.shape === 'circle' ? 'Circle' : 'Square'}, spawn at the centre`;
    $('[data-mc-chunksout]', root).textContent = String(w.chunks);
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    const n = 128;
    const flat = w.type === 'minecraft:flat';
    const big = w.type === 'minecraft:large_biomes';
    const t = M.terrain(seedIn.value, n, (big ? 0.012 : 0.03) * (100 / Math.max(16, w.chunks)) * 2.2);
    const img = ctx.createImageData(n, n);
    const amp = w.type === 'minecraft:amplified';
    for (let i = 0; i < n * n; i++) {
      const x = i % n, y = (i / n) | 0;
      const dx = x - n / 2 + 0.5, dy = y - n / 2 + 0.5;
      const inside = w.shape === 'circle' ? dx * dx + dy * dy <= (n / 2) ** 2 : true;
      let v = flat ? 0.6 : t[i];
      if (amp && !flat) v = Math.min(1, v * 1.25);
      let c;
      if (!inside) c = [24, 26, 34];
      else if (v < 0.42) c = [38, 92, 168];
      else if (v < 0.46) c = [214, 196, 140];
      else if (v < 0.62) c = flat ? [96, 160, 76] : [70, 142, 66];
      else if (v < 0.72) c = [44, 104, 52];
      else if (v < 0.8) c = [124, 122, 118];
      else c = [236, 238, 242];
      img.data.set([c[0], c[1], c[2], 255], i * 4);
    }
    const off = document.createElement('canvas');
    off.width = n; off.height = n;
    off.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = css('--acc') || '#7aa7ff';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    if (w.shape === 'circle') { ctx.beginPath(); ctx.arc(128, 128, 126, 0, Math.PI * 2); ctx.stroke(); } else ctx.strokeRect(1.5, 1.5, 253, 253);
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(128, 128, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke();
    if (motion()) { canvas.classList.remove('mcdraw'); void canvas.offsetWidth; canvas.classList.add('mcdraw'); }
  };
  B.wireCombo($('[data-mc-ver] .combo', root), (v) => { w.version = v; });
  B.wireCombo($('[data-mc-type] .combo', root), (v) => { w.type = v; draw(); });
  const chunks = $('[data-mc-chunks]', root);
  chunks.addEventListener('input', () => { w.chunks = Number(chunks.value); draw(); });
  segOf($('[data-mc-shape]', root), (v) => { w.shape = v; draw(); });
  seedIn.addEventListener('input', draw);
  $('[data-mc-newseed]', root).addEventListener('click', () => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    seedIn.value = String(a[0]);
    draw();
  });
  $('[data-mc-opt="structures"]', root).addEventListener('click', (e) => { w.structures = flip(e.currentTarget); });
  segOf($('[data-mc-opt="difficulty"]', root), (v) => { w.difficulty = v; });
  const view = $('[data-mc-opt="view"]', root);
  view.addEventListener('input', () => { w.view = Number(view.value); $('[data-mc-viewout]', root).textContent = String(w.view); });
  const eula = $('[data-mc-eula]', root);
  const out = $('[data-mc-out]', root);
  let props = '';
  $('[data-mc-gen]', root).addEventListener('click', () => {
    if (!seedIn.value.trim()) { toast('Write a seed first, or press New seed.', { kind: 'warn' }); seedIn.focus(); return; }
    const p = plan();
    props = M.properties({ seed: seedIn.value.trim(), levelType: w.type, difficulty: w.difficulty, structures: w.structures, chunks: w.chunks, motd: motdIn.value, viewDistance: w.view });
    const stats = [['Chunks', p.total.toLocaleString('en-CA')], ['Blocks across', String(p.blocks)], ['Region files', String(p.regions)], ['About on disk', `${p.mbLow} to ${p.mbHigh} MB`], ['Server', w.version]];
    const box = $('[data-mc-stats]', root);
    box.textContent = '';
    stats.forEach(([k, v], n) => {
      const d = document.createElement('div');
      d.style.setProperty('--d', String(n));
      d.innerHTML = '<span class="lbl"></span><strong></strong>';
      d.firstChild.textContent = k;
      d.lastChild.textContent = v;
      box.append(d);
    });
    $('[data-mc-props]', root).textContent = props.trim();
    out.hidden = false;
    if (motion()) { out.classList.remove('mcin'); void out.offsetWidth; out.classList.add('mcin'); }
    if (!eula.checked) toast('The plan is ready. The server will not start until you accept its EULA yourself.', { kind: 'warn' });
    else toast('The plan is ready. Download server.properties to use it.');
  });
  $('[data-mc-dlprops]', root).addEventListener('click', () => { if (props) download(props, 'server.properties', 'text/plain'); });
  draw();

  // ---- Server manager: sample servers in this tab; the version checks and start files are real
  const clock = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date());
  const mk = (o) => Object.assign({ seed: '', memory: 2, difficulty: 'normal', view: 10, players: 20, whitelist: false, ops: [], wl: [], online: [], log: [] }, o);
  const servers = [
    mk({ name: 'Workshop survival', ab: 'WS', edition: 'java', channel: 'Release', version: '1.21.4', flavour: 'Paper', place: 'Docker', running: true, online: ['maker_ana', 'bench_kai', 'lab_ivy'],
      log: [['[14:02:11] Starting minecraft server version 1.21.4', 0], ['[14:02:13] Preparing level "world"', 0], ['[14:02:19] Done (6.2s)! For help, type "help"', 2], ['[14:05:40] maker_ana joined the game', 0], ['[14:06:02] bench_kai joined the game', 0], ['[14:11:48] lab_ivy joined the game', 0]] }),
    mk({ name: 'Bench creative', ab: 'BC', edition: 'bedrock', channel: 'Release', version: '1.21.50', flavour: 'Vanilla Bedrock server', place: 'SSH', running: false, log: [['[13:58:43] Server stopped cleanly', 2]] }),
    mk({ name: 'Kids world', ab: 'KW', edition: 'java', channel: 'Release', version: '1.20.6', flavour: 'Fabric', place: 'This PC', running: false, whitelist: true, log: [['[09:12:03] Server stopped cleanly', 2]] }),
    mk({ name: 'Old modpack', ab: 'OM', edition: 'java', channel: 'Older', version: '1.12.2', flavour: 'Forge', place: 'SSH Docker', running: false, log: [['[Yesterday] Server stopped cleanly', 2]] }),
  ];
  const TILE = ['#3fb27f', '#2aa7c9', '#e0a63a', '#8e6cf0'];
  let selN = 0;
  const svList = $('[data-mc-svlist]', root);
  const where = (sv) => `${sv.edition === 'java' ? 'Java' : 'Bedrock'} ${sv.version}${sv.edition === 'java' ? `, ${sv.flavour}` : ''}, ${{ 'This PC': 'Windows process on this PC', Docker: 'Docker on this PC', SSH: 'SSH process on a server', 'SSH Docker': 'SSH Docker on a server' }[sv.place]}`;
  const stOf = (sv) => (sv.running ? `Running, ${sv.online.length} of ${sv.players} players` : 'Stopped');
  const drawServers = () => {
    svList.textContent = '';
    servers.forEach((sv, n) => {
      const li = document.createElement('li');
      li.dataset.item = '';
      li.dataset.text = `${sv.name} ${where(sv)}`;
      li.innerHTML = `<button type="button" class="mcsvbtn"><span class="mcab"></span><span class="w"><strong></strong><span class="cap"></span></span><span class="mcst">${icon('server', 's')}<span></span></span></button>`;
      const b = li.firstChild;
      b.setAttribute('aria-pressed', String(n === selN));
      b.querySelector('.mcab').textContent = sv.ab;
      b.querySelector('.mcab').style.background = TILE[n % TILE.length];
      b.querySelector('strong').textContent = sv.name;
      b.querySelector('.cap').textContent = where(sv);
      b.querySelector('.mcst span').textContent = stOf(sv);
      b.querySelector('.mcst').dataset.on = String(sv.running);
      b.addEventListener('click', () => { selN = n; drawServers(); drawSel(); });
      svList.append(li);
    });
    document.dispatchEvent(new Event('bsg:lists'));
  };
  const logEl = $('[data-mc-log]', root);
  const drawSel = () => {
    const sv = servers[selN];
    $('[data-mc-selab]', root).textContent = sv.ab;
    $('[data-mc-selab]', root).style.background = TILE[selN % TILE.length];
    $('[data-mc-selname]', root).textContent = sv.name;
    $('[data-mc-selwhere]', root).textContent = where(sv);
    const st = $('[data-mc-selst]', root);
    st.className = `chip ${sv.running ? 'ok' : 'mute'}`;
    st.textContent = sv.running ? 'Running' : 'Stopped';
    const ss = $('[data-mc-ss]', root);
    ss.innerHTML = `${icon(sv.running ? 'x' : 'play', 's')}<span>${sv.running ? 'Stop server' : 'Start server'}</span>`;
    $('[data-mc-pcap]', root).textContent = sv.online.length ? `${sv.online.length} of ${sv.players} online` : 'Nobody online';
    const pl = $('[data-mc-players]', root);
    pl.textContent = '';
    for (const p of sv.online) { const li = document.createElement('li'); li.className = 'chip acc'; li.textContent = p; pl.append(li); }
    logEl.textContent = '';
    for (const [txt, k] of sv.log.slice(-40)) {
      const li = document.createElement('li');
      li.dataset.item = '';
      li.dataset.text = txt;
      li.dataset.kind = String(k);
      li.textContent = txt;
      logEl.append(li);
    }
    logEl.scrollTop = logEl.scrollHeight;
    document.dispatchEvent(new Event('bsg:lists'));
  };
  const fx = $('[data-mc-fx]', root);
  $('[data-mc-ss]', root).addEventListener('click', () => {
    const sv = servers[selN];
    const c = clock();
    if (sv.running) {
      sv.log.push(...M.consoleRun(sv, 'stop', c));
      toast(`${sv.name} stopped and saved its world.`);
    } else {
      sv.running = true;
      const port = sv.edition === 'java' ? 25565 : 19132;
      sv.log.push([`[${c}] Starting minecraft server version ${sv.version}`, 0], [`[${c}] Preparing level "world"`, 0], [`[${c}] Done! Listening on port ${port}. For help, type "help"`, 2]);
      $('[data-mc-fxtitle]', root).textContent = `${sv.name} is running`;
      $('[data-mc-fxtext]', root).textContent = `Listening on port ${port}. The world loaded and the first health check answered. This is the sample server; a real one starts from its start files.`;
      fx.hidden = false;
      if (motion()) { fx.classList.remove('mcyay'); void fx.offsetWidth; fx.classList.add('mcyay'); }
      $('[data-mc-fxclose]', root).focus();
    }
    drawServers();
    drawSel();
  });
  $('[data-mc-fxclose]', root).addEventListener('click', () => { fx.hidden = true; $('[data-mc-cmd]', root).focus(); });
  $('[data-mc-backup]', root).addEventListener('click', () => {
    const sv = servers[selN];
    sv.log.push([`[${clock()}] Saved the game; a backup copy of the world was made beside the server folder`, 2]);
    drawSel();
    toast(`${sv.name}: world backup saved beside the server folder (in the sample).`);
  });
  $('[data-mc-files]', root).addEventListener('click', () => {
    const sv = servers[selN];
    for (const f of M.startFiles(sv)) download(f.text, f.name, 'text/plain');
    toast(`Downloaded the start files for ${sv.name}. The EULA stays yours to accept.`);
  });
  const send = () => {
    const sv = servers[selN];
    const inp = $('[data-mc-cmd]', root);
    const line = inp.value.trim();
    if (!line) return;
    sv.log.push([`> ${line}`, 3], ...M.consoleRun(sv, line, clock()));
    inp.value = '';
    drawServers();
    drawSel();
  };
  $('[data-mc-cmdform]', root).addEventListener('submit', (e) => { e.preventDefault(); send(); });
  $('[data-mc-send]', root).addEventListener('click', send);

  // Create a server
  const nw = { edition: 'java', channel: 'Release', place: 'Docker', difficulty: 'normal', view: 10, players: 20, whitelist: false, ver: {}, fl: {} };
  const verKey = () => `${nw.edition} ${nw.channel}`;
  const curVer = () => nw.ver[verKey()] || M.SM[nw.edition][nw.channel][0];
  const curFl = () => nw.fl[nw.edition] || M.SM.flavours[nw.edition][0];
  for (const box of $$('[data-mc-verfor]', root)) B.wireCombo($('.combo', box), (v) => { nw.ver[box.dataset.mcVerfor] = v; drawNew(); });
  for (const box of $$('[data-mc-flfor]', root)) B.wireCombo($('.combo', box), (v) => { nw.fl[box.dataset.mcFlfor] = v; drawNew(); });
  const gapEl = $('[data-mc-gap]', root);
  const drawNew = () => {
    for (const box of $$('[data-mc-verfor]', root)) box.hidden = box.dataset.mcVerfor !== verKey();
    for (const box of $$('[data-mc-flfor]', root)) box.hidden = box.dataset.mcFlfor !== nw.edition;
    const spec = { edition: nw.edition, channel: nw.channel, version: curVer(), flavour: curFl() };
    const gap = M.availability(spec);
    gapEl.className = `mcgap ${gap ? 'bad' : 'ok'}`;
    gapEl.innerHTML = `${icon(gap ? 'warn' : 'okcircle', 's')}<span></span>`;
    gapEl.lastChild.textContent = gap || `${spec.flavour} ${spec.version} is available and matches this runtime.`;
    const j = M.javaFor(spec);
    const run = { 'This PC': 'Runs as a Windows process.', Docker: 'Runs in local Docker.', SSH: 'Runs over SSH as a process.', 'SSH Docker': 'Runs in Docker over SSH.' }[nw.place];
    $('[data-mc-runtime]', root).textContent = `${j ? `Needs Java ${j}.` : 'No Java needed: Bedrock server for Windows or Linux.'} ${run}`;
    $('[data-mc-svwl]', root).closest('.mcsw').firstElementChild.textContent = nw.edition === 'bedrock' ? 'Allow list: only approved players can join' : 'Whitelist: only approved players can join';
  };
  segOf($('[data-mc-ed]', root), (v) => { nw.edition = v; drawNew(); });
  segOf($('[data-mc-ch]', root), (v) => { nw.channel = v; drawNew(); });
  segOf($('[data-mc-place]', root), (v) => { nw.place = v; drawNew(); });
  segOf($('[data-mc-svdf]', root), (v) => { nw.difficulty = v; });
  const svvd = $('[data-mc-svvd]', root);
  svvd.addEventListener('input', () => { nw.view = Number(svvd.value); $('[data-mc-svvdout]', root).textContent = `${nw.view} chunks`; });
  const mpOut = $('[data-mc-mp]', root);
  const mpr = $('[data-mc-mpr]', root);
  mpr.addEventListener('input', () => { nw.players = Number(mpr.value); mpOut.textContent = `${nw.players} player${nw.players === 1 ? '' : 's'}`; });
  $('[data-mc-svwl]', root).addEventListener('click', (e) => { nw.whitelist = flip(e.currentTarget); });
  $('[data-mc-create]', root).addEventListener('click', () => {
    const name = $('[data-mc-svname]', root).value.trim();
    const spec = { edition: nw.edition, channel: nw.channel, version: curVer(), flavour: curFl() };
    const gap = M.availability(spec);
    if (!name) { toast('Give the server a name first.', { kind: 'warn' }); return; }
    if (servers.some((s) => s.name.toLowerCase() === name.toLowerCase())) { toast('A server with that name is already in the list.', { kind: 'warn' }); return; }
    if (gap) { toast(`Not created: ${gap}`, { kind: 'warn' }); return; }
    const ab = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'SV';
    servers.push(mk({ name, ab, ...spec, place: nw.place, running: false, difficulty: nw.difficulty, view: nw.view, players: nw.players, whitelist: nw.whitelist, log: [[`[${clock()}] Created. Start it, or download its start files.`, 2]] }));
    selN = servers.length - 1;
    drawServers();
    drawSel();
    toast(`${name} created. Start it from the list, or download its start files.`);
    const li = svList.lastElementChild;
    if (li && motion()) li.classList.add('mcnewrow');
  });
  drawServers();
  drawSel();
  drawNew();
})();

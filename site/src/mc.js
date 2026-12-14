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
})();

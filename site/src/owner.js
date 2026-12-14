// The page "First account owner example": a fresh sample print-farm server in this tab. The first
// account created becomes the owner, a second is refused and sent to sign in, and two Creates
// pressed together really race through one lock (rules in owner-core.js). Nothing is kept or sent.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-ow]');
  const B = window.BSG;
  const O = window.BSG_OWNER;
  if (!root || !B || !O) return;
  const { $, $$, icon } = B;
  const say = (el, text, kind) => { el.hidden = false; el.className = `mcres ${kind || 'ok'}`; el.innerHTML = icon(kind === 'bad' || kind === 'warn' ? 'warn' : 'okcircle', 's') + '<span></span>'; el.lastChild.textContent = text; };
  const clock = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(Date.now() + ms * 1000));
  let n = 0;
  // The browser's own lock when it has one, so the check and the write are one step for every tab
  const lockFor = () => {
    const name = `bsg-owner-${Date.now()}-${n++}`;
    return navigator.locks ? (fn) => navigator.locks.request(name, fn) : O.makeLock();
  };
  let srv = O.server({ lock: lockFor() });

  // ---- Create the owner account
  const form = $('[data-ow-form]', root);
  const res = $('[data-ow-res]', root);
  const done = $('[data-ow-done]', root);
  const createBtn = $('[data-ow-create]', root);
  const val = (k) => $(`[data-ow-${k}]`, form).value;
  const drawState = () => {
    const chip = $('[data-ow-state]', root);
    chip.className = `chip ${srv.owner ? 'ok' : 'warn'}`;
    chip.lastChild.textContent = srv.owner ? 'Owner set, registration closed' : 'No owner yet';
    $('[data-ow-signin]', root).hidden = !srv.owner;
    drawLog();
  };
  createBtn.addEventListener('click', async () => {
    createBtn.disabled = true;
    say(res, 'Checking and keeping the password as a PBKDF2 hash…', 'ok');
    const r = await O.register(srv, { name: val('name'), email: val('email'), password: val('pw') });
    createBtn.disabled = false;
    if (!r.ok) {
      say(res, r.problems.join(' '), 'bad');
      if (r.refused) { form.classList.remove('nope'); void form.offsetWidth; form.classList.add('nope'); }
      drawState();
      return;
    }
    res.hidden = true;
    $('[data-ow-pw]', form).value = '';
    $('[data-ow-donet]', root).textContent = `${r.account.name} is the owner`;
    $('[data-ow-hash]', root).textContent = `Kept: salt ${r.stored.salt}, ${r.stored.iter.toLocaleString('en-CA')} rounds of PBKDF2-SHA256, hash ${r.stored.hash.slice(0, 24)}…; the password itself is not kept.`;
    done.hidden = false;
    done.classList.remove('yay'); void done.offsetWidth; done.classList.add('yay');
    drawState();
  });
  $('[data-ow-continue]', root).addEventListener('click', () => {
    done.hidden = true;
    say(res, 'Owner set. A second Create is now refused and sent to sign in.', 'ok');
  });
  $('[data-ow-reset]', root).addEventListener('click', () => {
    srv = O.server({ lock: lockFor() });
    done.hidden = true;
    say(res, 'A fresh server with no owner. The next account created becomes the owner.', 'ok');
    $('[data-ow-sires]', root).hidden = true;
    drawState();
  });
  // ---- Sign in instead
  $('[data-ow-sibtn]', root).addEventListener('click', async () => {
    const out = $('[data-ow-sires]', root);
    say(out, 'Checking…', 'ok');
    const r = await O.signIn(srv, $('[data-ow-siemail]', root).value, $('[data-ow-sipw]', root).value);
    $('[data-ow-sipw]', root).value = '';
    say(out, r.ok ? `Signed in as ${r.account.name}, the ${r.account.role}. Sample result.` : r.problem, r.ok ? 'ok' : 'bad');
  });

  // ---- Two people press Create at once
  let first = 'a';
  $$('[data-ow-first] button', root).forEach((b) => b.addEventListener('click', () => {
    first = b.dataset.value;
    $$('[data-ow-first] button', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    resetRace();
  }));
  const lanes = { a: $('[data-ow-lane=a]', root), b: $('[data-ow-lane=b]', root) };
  const resetRace = () => {
    for (const k of ['a', 'b']) {
      const l = lanes[k];
      l.dataset.state = 'idle';
      $('[data-ow-at]', l).textContent = '';
      $('[data-ow-out]', l).textContent = 'Waiting to press Create';
    }
    const lock = $('[data-ow-lock]', root);
    lock.classList.remove('on');
    lock.lastChild.textContent = 'One lock decides: the check and the write are one step';
  };
  $('[data-ow-race]', root).addEventListener('click', async () => {
    const btn = $('[data-ow-race]', root);
    btn.disabled = true;
    resetRace();
    const rs = O.server({ lock: lockFor() });
    const t0 = performance.now();
    const people = { a: { name: 'Sam', email: 'sam@example.com', password: 'blue-kettle-on-a-hill' }, b: { name: 'Kit', email: 'kit@example.com', password: 'seven-quiet-orange-boats' } };
    const order = first === 'a' ? ['a', 'b'] : ['b', 'a'];
    const runs = order.map((k, i) => new Promise((r) => setTimeout(r, i * 3)).then(() => {
      const at = (performance.now() - t0).toFixed(1);
      $('[data-ow-at]', lanes[k]).textContent = `pressed at +${at} ms`;
      lanes[k].dataset.state = 'run';
      $('[data-ow-out]', lanes[k]).textContent = 'Waiting for the lock…';
      return O.register(rs, people[k]).then((r) => ({ k, r, end: (performance.now() - t0).toFixed(1) }));
    }));
    const outs = await Promise.all(runs);
    for (const { k, r, end } of outs) {
      lanes[k].dataset.state = r.ok ? 'win' : 'lose';
      $('[data-ow-out]', lanes[k]).textContent = r.ok ? `Committed first at +${end} ms: this account is the owner` : `Refused at +${end} ms: this server already has an owner`;
    }
    const lock = $('[data-ow-lock]', root);
    lock.classList.add('on');
    lock.lastChild.textContent = `One lock committed. The other saw an owner and stopped. Owner: ${rs.owner}.`;
    btn.disabled = false;
  });
  $('[data-ow-racereset]', root).addEventListener('click', resetRace);

  // ---- Everywhere it is said
  const said = $('[data-ow-said]', root);
  O.SAID.forEach(([where, text], i) => {
    const li = document.createElement('li');
    li.dataset.item = '';
    li.dataset.text = `${where} ${text}`;
    li.innerHTML = `<span class="mcdot">${i + 1}</span><span class="w"><strong></strong><span class="cap"></span></span>`;
    $('strong', li).textContent = where;
    $('.cap', li).textContent = text;
    said.append(li);
  });

  // ---- Startup log
  let host = 'docker';
  const oldFiles = ['setup-code.txt', 'farm.db', 'config.toml'];
  const drawLog = () => {
    const s = O.startup(host, oldFiles, !!srv.owner, clock);
    const ol = $('[data-ow-log]', root);
    ol.innerHTML = '';
    s.log.forEach((t, i) => {
      const li = document.createElement('li');
      li.style.setProperty('--d', String(i));
      li.className = /Removed/.test(t) ? 'warn' : /owner/.test(t) ? 'ok' : '';
      li.textContent = t;
      ol.append(li);
    });
  };
  $$('[data-ow-host] button', root).forEach((b) => b.addEventListener('click', () => {
    host = b.dataset.value;
    $$('[data-ow-host] button', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    drawLog();
  }));
  document.dispatchEvent(new Event('bsg:lists'));
  resetRace();
  drawState();
})();

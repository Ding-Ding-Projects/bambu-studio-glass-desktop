// Alarm messages. The Status Hub, a separate app, sends the fixed alarm message to the owner's
// destinations when it has verified a condition; the owner manages those destinations in the Hub. This
// page reads what the Hub reports in its folder (alarms.json: the destinations, in the Hub's own
// words, and the last dispatch it made) and lets the person simulate a dispatch: the same fixed
// message, the same fail-closed guards and the same order the Hub uses. Nothing here sends.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const Out = window.BSG_STATUSOUT;
  const hub = window.bsg && window.bsg.hub;
  const root = document.getElementById('ws-alarms');
  if (!root || !hub || !Out) return;
  root.classList.add('g-al');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const clock = (at) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 5); };
  const prefs = () => (ui.prefs ? ui.prefs() : {});
  const kindName = (k) => (Out.KINDS.find((x) => x.id === k) || { label: 'Webhook' }).label;
  const condName = (id) => (Out.CONDITIONS.find((c) => c.id === id) || { label: id }).label;
  const WORDS = { ready: 'Ready', held: 'Held', refused: 'Refused', delivered: 'Delivered', failed: 'Failed', waiting: 'Waiting' };
  const TONE = { ready: 'ok', delivered: 'ok', held: 'warn', refused: 'warn', failed: 'bad', waiting: '' };

  const st = { folder: '', report: null, condition: 'unavailable', verified: true, sim: null, runId: 0 };
  const dests = () => (st.report && st.report.destinations.length ? st.report.destinations : Out.SAMPLE.map((d) => ({ ...d, secret: d.kind !== 'discord' })));
  const fromHub = () => !!(st.report && st.report.destinations.length);

  // ================= Header =================
  const folderLine = el('code', { class: 'g-al-path' });
  const sourceChip = el('span', { class: 'g-al-chip' });
  const head = el('header', { class: 'g-glass g-al-head', dataset: { g: 'card' } },
    el('span', { class: 'g-al-tile' }, Kit.icon('bell', 24)),
    el('div', { class: 'g-al-titles' },
      el('h2', {}, 'Alarm messages'),
      el('p', { class: 'g-cap', text: 'As the Status Hub reports it. The owner manages destinations in the Status Hub app; this view is read only.' })),
    el('div', { class: 'g-al-folder' },
      el('span', { class: 'g-cap', text: 'Status Hub folder' }),
      el('div', { class: 'g-al-row g-al-pathrow' }, folderLine,
        el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'Change the Status Hub folder', title: 'Change the folder', onclick: () => pickFolder() }, Kit.icon('folder', 18)),
        el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'Read the Status Hub folder again', title: 'Read again', onclick: () => load() }, Kit.icon('refresh', 18)))),
    el('div', { class: 'g-al-headchips' },
      el('span', { class: 'g-al-chip is-scope' }, Kit.icon('shield', 14), 'Sending is the Status Hub’s job, out of scope for Bambu Studio Glass'),
      sourceChip));

  // ================= Status surface: pick a condition and simulate =================
  const condSel = el('select', { 'aria-label': 'Condition' }, Out.CONDITIONS.map((c) => el('option', { value: c.id, text: c.label })));
  condSel.addEventListener('change', () => { st.condition = condSel.value; st.sim = null; drawAll(); });
  const modeSeg = el('div', { class: 'g-seg g-al-seg', role: 'group', 'aria-label': 'How sure the Hub is' });
  const fireBtn = el('button', { type: 'button', class: 'g-btn is-filled g-al-fire', dataset: { g: 'cta' }, onclick: () => simulate() });
  const summary = el('p', { class: 'g-al-summary', 'aria-live': 'polite' });
  const surface = el('section', { class: 'g-glass g-al-card g-al-surface', dataset: { g: 'card' } },
    el('div', { class: 'g-al-cardhead' }, el('h3', { text: 'Status surface' }), el('span', { class: 'g-cap', text: 'Pick a condition and see what the Hub would do' })),
    el('div', { class: 'g-al-controls' },
      el('label', { class: 'g-al-field' }, el('span', { class: 'g-cap', text: 'Condition' }), condSel),
      el('div', { class: 'g-al-field' }, el('span', { class: 'g-cap', text: 'The Hub has' }), modeSeg),
      fireBtn),
    summary);
  function drawSurface() {
    put(modeSeg, [[true, 'Verified'], [false, 'Suspected']].map(([v, t]) => el('button', { type: 'button', 'aria-pressed': String(st.verified === v),
      onclick: () => { st.verified = v; st.sim = null; drawAll(); } }, st.verified === v ? Kit.icon('check', 14) : null, t)));
    const label = 'Simulate dispatch';
    put(fireBtn, Kit.icon('bell', 18), el('span', { text: label }));
    summary.className = `g-al-summary ${st.sim ? (st.verified ? 'is-bad' : 'is-warn') : ''}`;
    summary.textContent = st.sim ? `${st.sim.summary} A refused destination never stops the next one.`
      : 'Nothing simulated yet. Pick a condition and press Simulate dispatch.';
  }

  // ================= The dispatch, destination by destination =================
  const flow = el('div', { class: 'g-al-flow' });
  const flowCard = el('section', { class: 'g-glass g-al-card g-al-flowcard', dataset: { g: 'card' } },
    el('div', { class: 'g-al-cardhead' }, el('h3', { text: 'Dispatch' }), el('span', { class: 'g-cap', text: 'In the order the Hub sends, each with its own result' })), flow);
  function drawFlow() {
    const rows = st.sim ? st.sim.rows : Out.order(dests()).map((d) => ({ dest: d, result: 'waiting', note: 'Not simulated' }));
    const run = !!st.sim;
    const srcState = !run ? 'Idle' : st.verified ? 'Verified, dispatching' : 'Suspected, held';
    const src = el('div', { class: `g-al-src${run ? (st.verified ? ' is-lit' : ' is-held') : ''}${run && st.verified && rows.some((r) => r.result === 'refused') ? ' g-al-shake' : ''}`, dataset: { run: String(st.runId) } },
      el('span', { class: 'g-al-srcic' }, Kit.icon('warn', 22)),
      el('span', { class: 'g-cap', text: 'Condition' }),
      el('code', { class: 'g-al-key', text: st.condition }),
      el('strong', { class: 'g-al-srcstate', text: srcState }));
    const list = el('ol', { class: 'g-al-dlist' }, rows.map((r, i) => el('li', { class: `g-al-drow is-${TONE[r.result] || 'idle'}${run ? ' is-run' : ''}`, style: { animationDelay: run ? `${0.25 + i * 0.35}s` : `${i * 60}ms` } },
      el('span', { class: 'g-al-n', text: String(i + 1) }),
      el('span', { class: 'g-al-dtext' }, el('strong', { text: r.dest.name }), el('code', { class: 'g-al-addr', text: r.dest.kind === 'discord' ? `${r.dest.address}, internal route` : r.dest.address })),
      el('span', { class: 'g-al-res' }, el('span', { class: `g-al-chip is-${TONE[r.result] || ''}`, text: WORDS[r.result] }), el('span', { class: 'g-cap', text: r.note })))));
    put(flow, src, el('div', { class: `g-al-wire${run && st.verified ? ' is-lit' : ''}`, 'aria-hidden': 'true' }), list);
  }

  // ================= Order, schema and guards =================
  const schemaPre = el('pre', { class: 'g-al-json' });
  const sizeChip = el('span', { class: 'g-al-chip' });
  const orderCard = el('section', { class: 'g-glass g-al-card g-al-order', dataset: { g: 'card' } },
    el('div', { class: 'g-al-cardhead' }, el('h3', { text: 'Order and retries' })),
    el('p', { class: 'g-al-p', text: 'Home Assistant first, the Discord bridge next, then generic webhooks. Each destination retries with the same idempotency key, and one destination’s issue never suppresses the next.' }),
    el('p', { class: 'g-cap', text: 'Results are reported per destination, truthfully. Suspicion alone never dispatches.' }));
  const schemaCard = el('section', { class: 'g-glass g-al-card g-al-schema', dataset: { g: 'card' } },
    el('div', { class: 'g-al-cardhead' }, el('h3', { text: 'Fixed panic schema' }), el('span', { class: 'g-spacer' }), sizeChip), schemaPre,
    el('button', { type: 'button', class: 'g-btn is-text', onclick: () => copy(schemaPre.textContent, 'The alarm message is copied.') }, Kit.icon('copy', 16), 'Copy the message'));
  function drawSchema() {
    const body = st.sim ? st.sim.body : Out.payload({ condition: st.condition, at: new Date().toISOString().slice(0, 19) + 'Z', key: 'k-sample' });
    schemaPre.textContent = JSON.stringify(body, null, 2);
    const size = Out.bytes(body);
    sizeChip.className = `g-al-chip ${size <= Out.MAX_BYTES ? 'is-ok' : 'is-bad'}`;
    put(sizeChip, Kit.icon(size <= Out.MAX_BYTES ? 'check' : 'warn', 14), `${size} of ${Out.MAX_BYTES} bytes`);
  }
  const GUARDS = [
    ['Unsafe targets', 'Private, loopback and link-local addresses'],
    ['Redirects', 'Never followed, the send stops'],
    ['Oversized payloads', 'Anything past the fixed schema size'],
    ['DNS rebinding', 'Address pinned between check and send'],
  ];
  const guardCard = el('section', { class: 'g-glass g-al-card g-al-guards', dataset: { g: 'card' } },
    el('div', { class: 'g-al-cardhead' }, el('h3', { text: 'Fails closed on' }), el('span', { class: 'g-spacer' }), el('span', { class: 'g-al-chip is-ok' }, Kit.icon('lock', 14), 'Always on')),
    el('p', { class: 'g-cap', text: 'These cannot be switched off, here or in the Hub.' }),
    el('div', { class: 'g-al-glist' }, GUARDS.map(([k, v], i) => el('div', { class: 'g-al-guard', style: { animationDelay: `${i * 70}ms` } }, el('span', { class: 'g-al-gic' }, Kit.icon('shield', 14)), el('span', { class: 'g-al-dtext' }, el('strong', { text: k }), el('span', { class: 'g-cap', text: v }))))));

  // ================= Destinations, in dispatch order =================
  const find = Kit.search({ label: 'destinations', placeholder: 'Search destinations', onChange: () => drawDests() });
  const destList = el('div', { class: 'g-al-dests' });
  const destNote = el('p', { class: 'g-cap g-al-destnote' });
  const destCard = el('section', { class: 'g-glass g-al-card g-al-destcard', dataset: { g: 'card' } },
    el('div', { class: 'g-al-cardhead' }, el('h3', { text: 'Destinations, in dispatch order' })), destNote, find.el, destList);
  function drawDests() {
    const m = find.matcher();
    const all = Out.order(dests());
    destNote.textContent = fromHub() ? `As the Status Hub listed them${st.report.setAt ? `, ${st.report.setAt}` : ''}. Secrets stay in the Hub; only whether one is set is shown.`
      : 'Sample destinations, until the Status Hub writes its list into this folder.';
    const rows = all.map((d, i) => ({ d, n: i + 1, g: Out.guard(d.kind, d.address) })).filter((x) => m.test(`${x.d.name} ${x.d.address} ${kindName(x.d.kind)}`));
    put(destList, rows.length ? rows.map((x, i) => el('div', { class: 'g-al-dest', style: { animationDelay: `${i * 60}ms` } },
      el('span', { class: 'g-al-n', text: String(x.n) }),
      el('span', { class: 'g-al-dtext' },
        el('strong', { text: `${x.d.name}` }), el('code', { class: 'g-al-addr', text: `${kindName(x.d.kind)} \u00b7 ${x.d.address}`, title: x.d.address })),
      x.d.kind === 'discord' || !x.g.ok ? el('span', { class: 'g-al-destcopy' }) : el('button', { type: 'button', class: 'g-btn is-icon is-text g-al-destcopy', 'aria-label': `Copy a test command for ${x.d.name}`, title: 'Copy a test command',
        onclick: () => copy(Out.curl(x.d, Out.payload({ condition: st.condition, at: new Date().toISOString(), key: 'k-test' })), 'A test command is copied. It sends only when you run it yourself.') }, Kit.icon('copy', 16)),
      el('span', { class: 'g-al-destside' },
        el('span', { class: `g-al-chip ${x.g.ok ? 'is-ok' : 'is-warn'}`, title: x.g.reason }, Kit.icon(x.g.ok ? 'check' : 'warn', 14), x.g.ok ? 'Passes the guards' : 'Refused'),
        x.d.kind === 'discord' ? el('span', { class: 'g-al-chip' }, Kit.icon('lock', 14), 'Internal route') : el('span', { class: `g-al-chip ${x.d.secret ? '' : 'is-warn'}` }, Kit.icon('key', 14), x.d.secret ? 'Secret present' : 'No secret')),
      x.g.ok ? null : el('p', { class: 'g-cap g-al-why', text: x.g.reason })))
      : el('p', { class: 'g-cap', text: 'No destination matches.' }));
  }

  // ================= The last dispatch the Hub reported =================
  const lastCard = el('section', { class: 'g-glass g-al-card g-al-last', dataset: { g: 'card' } });
  function drawLast() {
    const l = st.report && st.report.last;
    put(lastCard, el('div', { class: 'g-al-cardhead' }, el('h3', { text: 'Last dispatch the Hub reported' })),
      l ? [el('p', { class: 'g-cap', text: `${condName(l.condition)}, ${l.verified ? 'verified' : 'suspected'}${l.at ? `, at ${clock(l.at) || l.at}` : ''}.` }),
        l.results.map((r) => el('div', { class: `g-al-lastrow is-${TONE[r.result] || ''}` },
          el('span', { class: `g-al-chip is-${TONE[r.result] || ''}`, text: WORDS[r.result] }),
          el('span', { class: 'g-al-dtext' }, el('strong', { text: r.name }), el('span', { class: 'g-cap', text: [r.attempts ? `${r.attempts} ${r.attempts === 1 ? 'attempt' : 'attempts'}` : '', r.note].filter(Boolean).join(', ') }))))]
        : el('p', { class: 'g-cap', text: 'The Hub has not reported a dispatch in this folder. When it does, each destination’s result shows here as the Hub wrote it.' }));
  }

  root.append(head, el('div', { class: 'g-al-cols' },
    el('div', { class: 'g-al-main' }, surface, flowCard, el('div', { class: 'g-al-pair' }, orderCard, schemaCard)),
    el('aside', { class: 'g-al-side' }, guardCard, destCard, lastCard)));

  // ================= Actions =================
  function simulate() {
    const key = Out.keyFrom(crypto.getRandomValues(new Uint8Array(6)));
    st.sim = Out.simulate({ dests: dests(), verified: st.verified, condition: st.condition, at: new Date().toISOString().slice(0, 19) + 'Z', key });
    st.runId += 1;
    drawAll();
  }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); Kit.toast(done); } catch { Kit.toast('The clipboard could not be reached.', { error: true }); }
  }
  async function load() {
    try { st.folder = await call(hub.folder(prefs().hubFolder || '')); } catch { st.folder = ''; }
    try { st.report = await call(hub.alarms()); } catch { st.report = null; }
    folderLine.textContent = st.folder; folderLine.title = st.folder;
    drawAll();
  }
  async function pickFolder() {
    try { const f = await call(hub.pick()); if (!f) return; await ui.setPref('hubFolder', f); await load(); }
    catch (e) { Kit.toast(e.message, { error: true }); }
  }
  function drawSource() {
    sourceChip.className = `g-al-chip ${fromHub() ? 'is-ok' : ''}`;
    put(sourceChip, Kit.icon(fromHub() ? 'check' : 'clock', 14), fromHub() ? `${st.report.destinations.length} destinations from the Hub` : 'No Hub report yet');
  }
  function drawAll() { condSel.value = st.condition; drawSource(); drawSurface(); drawFlow(); drawSchema(); drawDests(); drawLast(); }

  Kit.enhance(surface);
  ui.alarms = { load, simulate, set: (o) => { if (o.condition) st.condition = o.condition; if (o.verified !== undefined) st.verified = !!o.verified; st.sim = null; drawAll(); }, state: () => ({ ...st }) };
  ui.onShow && ui.onShow('alarms', () => load());
  ui.addCommand && ui.addCommand({ label: 'Alarm messages', icon: 'bell', run: () => ui.showWorkspace('alarms') });
  drawAll();
})();

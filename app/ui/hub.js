// Status in Discord. The Discord bridge runs inside the Status Hub, a separate project: this page
// shows what this app gives it and what comes back. The app writes its sessions (job queues,
// printers, the app itself) to one session view file in the Hub's folder and reads answers from that
// folder's inbox, which is where a reply made in Discord arrives through the Hub's replies route. The
// channel preview is built from the same view with the message rules Discord takes. This app never
// holds a Discord token; the credentials card only shows what the Hub reports.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const View = window.BsgHubView;
  const hub = window.bsg && window.bsg.hub;
  const root = document.getElementById('ws-hub');
  if (!root || !hub || !View) return;
  root.classList.add('g-hb');
  const el = (tag, attrs, ...kids) => Kit.el(tag, attrs, ...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false));
  const put = (node, ...kids) => { node.replaceChildren(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return node; };
  const call = async (p) => { const r = await p; if (!r.ok) throw new Error(r.error); return r.v; };
  const clock = (at) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 5); };
  const prefs = () => (ui.prefs ? ui.prefs() : {});
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };

  const st = { folder: '', view: null, sel: 'app', answers: [], presence: null, published: null, shared: false, reply: '', sending: false, error: '' };
  const projectName = () => { const t = (document.getElementById('project-name')?.textContent || '').trim(); return t && t !== 'No model open' ? t : ''; };

  // The jobs the app has open, as the job center holds them.
  function gather() {
    const queues = ((ui.jobs && ui.jobs.queues && ui.jobs.queues()) || []).map((q) => ({
      name: typeof q.name === 'function' ? q.name() : String(q.name || 'Jobs'),
      running: q.running ? { label: q.running.label } : null,
      failed: q.failed ? { id: q.failed.id, label: q.failed.label, error: q.failed.error } : null,
      waiting: q.waiting ? q.waiting.length : 0, ref: q,
    }));
    const p = (ui.printers && ui.printers()) || { list: [], connected: [] };
    const printers = (p.list || []).map((x) => ({ id: x.id, name: x.name, on: (p.connected || []).includes(x.id), status: x.status || {} }));
    return { project: projectName(), queues, printers };
  }
  function build() {
    const g = gather();
    st.queues = g.queues;
    st.view = { project: g.project || 'Bambu Studio Glass', at: new Date().toISOString(), sessions: View.sessionsFrom(g) };
    if (!st.view.sessions.some((s) => s.id === st.sel)) st.sel = (st.view.sessions.find((s) => s.question) || st.view.sessions[0]).id;
    return st.view;
  }
  const session = () => (st.view ? st.view.sessions.find((s) => s.id === st.sel) : null) || null;
  const answerOf = (s) => s && st.answers.find((a) => a.session === s.id);

  // ================= Header: the folder the Hub reads =================
  const folderLine = el('code', { class: 'g-hb-path' });
  const pubNote = el('span', { class: 'g-cap g-hb-pubnote', 'aria-live': 'polite' });
  const autoSw = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Write the session view again when a session changes' });
  autoSw.addEventListener('change', async () => { await ui.setPref('hubAuto', autoSw.checked); if (autoSw.checked) publish(); });
  const publishBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => publish() }, Kit.icon('upload', 18), el('span', { text: 'Publish the session view' }));
  const head = el('header', { class: 'g-glass g-hb-head', dataset: { g: 'card' } },
    el('span', { class: 'g-hb-tile' }, Kit.icon('globe', 24)),
    el('div', { class: 'g-hb-titles' },
      el('h2', {}, 'Status in Discord'),
      el('p', { class: 'g-cap', text: 'The Discord bridge runs in the Status Hub, a separate app. This app only writes its sessions for it and reads the answers it brings back. It never holds a Discord token.' })),
    el('div', { class: 'g-hb-folder' },
      el('span', { class: 'g-cap', text: 'Status Hub folder' }),
      el('div', { class: 'g-hb-row g-hb-pathrow' }, folderLine,
        el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'Change the Status Hub folder', title: 'Change the folder', onclick: () => pickFolder() }, Kit.icon('folder', 18)),
        el('button', { type: 'button', class: 'g-btn is-icon is-text', 'aria-label': 'Open the Status Hub folder', title: 'Open the folder', onclick: () => hub.reveal() }, Kit.icon('file', 18))),
      pubNote),
    el('div', { class: 'g-hb-pub' },
      el('label', { class: 'g-hb-swrow' }, el('span', { class: 'g-switch' }, autoSw, el('span')), el('span', { text: 'Write again on each change' })), publishBtn));

  // ================= Session view =================
  const find = Kit.search({ label: 'sessions', placeholder: 'Search sessions', onChange: () => drawSessions() });
  const tiles = el('div', { class: 'g-hb-tiles', role: 'listbox', 'aria-label': 'Sessions' });
  const sessCount = el('span', { class: 'g-hb-chip' });
  const sessCard = el('section', { class: 'g-glass g-hb-card g-hb-sess', dataset: { g: 'card' } },
    el('div', { class: 'g-hb-cardhead' }, el('h3', { text: 'Session view' }), el('span', { class: 'g-cap', text: 'The one view the Hub and its bridge both read' }), el('span', { class: 'g-spacer' }), sessCount),
    find.el, tiles);

  function drawSessions() {
    const v = st.view || build();
    const m = find.matcher();
    const rows = v.sessions.filter((s) => m.test(`${s.name} ${s.sub} ${View.WORDS[s.state]}`));
    sessCount.textContent = `${v.sessions.length} ${v.sessions.length === 1 ? 'session' : 'sessions'}`;
    put(tiles, rows.length ? rows.map((s, i) => {
      const a = answerOf(s);
      const tone = a ? 'ok' : s.state;
      return el('button', { type: 'button', role: 'option', 'aria-selected': String(s.id === st.sel), class: `g-hb-tile-s is-${tone}${s.id === st.sel ? ' is-sel' : ''}`,
        style: { animationDelay: `${i * 50}ms` }, onclick: () => { st.sel = s.id; drawAll(); } },
      el('span', { class: 'g-hb-dot' }),
      el('span', { class: 'g-hb-stext' },
        el('strong', { text: s.name }),
        el('span', { class: 'g-cap', text: a ? `Answer arrived: ${a.text}` : `${View.WORDS[s.state]}: ${s.sub}` }),
        s.steps ? el('span', { class: 'g-hb-steps', text: `Step ${s.stepsDone} of ${s.steps}` }) : null));
    }) : el('p', { class: 'g-cap g-hb-empty', text: 'No session matches this search.' }));
  }

  // ================= How the bridge connects =================
  const pathChip = el('span', { class: 'g-hb-chip' });
  const diagram = el('div', { class: 'g-hb-diagram', role: 'img', 'aria-label': 'This app writes the session view; the Discord bridge reads it and posts to the channel; a reply in Discord goes through the replies route into the session inbox, which this app reads.' });
  const flowCard = el('section', { class: 'g-glass g-hb-card g-hb-flow', dataset: { g: 'card' } },
    el('div', { class: 'g-hb-cardhead' }, el('h3', { text: 'How the bridge connects' }), el('span', { class: 'g-cap', text: 'Reads the same session view, writes answers into the same inbox' }), el('span', { class: 'g-spacer' }), pathChip),
    diagram);
  function drawFlow() {
    const back = st.answers.length > 0;
    pathChip.className = `g-hb-chip${back ? ' is-ok' : ''}`;
    put(pathChip, Kit.icon(back || st.used ? 'check' : 'clock', 14), back ? 'Answer path used' : st.used ? `Answer used at ${clock(st.used)}` : 'Waiting for a reply');
    if (st.used && !back) pathChip.className = 'g-hb-chip is-ok';
    const W = 384, H = 196, w = 112, h = 46;
    const node = (x, y, label, sub, cls = '') => svg('g', { class: `g-hb-node ${cls}` },
      svg('rect', { x, y, width: w, height: h, rx: 14 }),
      svg('text', { x: x + w / 2, y: y + 20, 'text-anchor': 'middle', class: 'g-hb-nl' }, label),
      svg('text', { x: x + w / 2, y: y + 36, 'text-anchor': 'middle', class: 'g-hb-ns' }, sub));
    const line = (d, cls) => svg('path', { d, class: `g-hb-line ${cls}`, 'marker-end': 'url(#g-hb-arrow)' });
    const lit = back ? ' is-lit' : '';
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'g-hb-svg', 'aria-hidden': 'true' },
      svg('defs', {}, svg('marker', { id: 'g-hb-arrow', viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse' }, svg('path', { d: 'M0 0 L10 5 L0 10 z', class: 'g-hb-head-a' }))),
      line('M114 25 L134 25', 'is-out'), line('M250 25 L270 25', 'is-out'), line('M326 50 L326 128', 'is-out'),
      line('M270 153 L250 153', `is-back${lit}`), line('M134 153 L114 153', `is-back${lit}`), line('M58 128 L58 52', `is-back${lit}`),
      node(2, 2, 'This app', 'writes, polls', 'is-me'), node(136, 2, 'Session view', 'one file'), node(270, 2, 'Discord bridge', 'in the Status Hub', 'is-hub'),
      node(270, 130, 'Discord', '#print-status', 'is-dc'), node(136, 130, 'Replies route', 'the Hub\'s own', `is-hub${lit}`), node(2, 130, 'Session inbox', 'one folder', back ? 'is-lit' : ''),
      svg('text', { x: 192, y: 94, 'text-anchor': 'middle', class: 'g-hb-cap' }, 'ONE VIEW, ONE INBOX'));
    put(diagram, s);
  }

  // ================= The channel, as the bridge would post =================
  const chan = el('div', { class: 'g-hb-chan' });
  const replyIn = el('input', { type: 'text', class: 'g-hb-replyin', placeholder: 'Reply in the thread', 'aria-label': 'Your reply in Discord, as a sample' });
  replyIn.addEventListener('input', () => { st.reply = replyIn.value; drawReplyBtn(); });
  replyIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendReply(); });
  const replyBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => sendReply() }, Kit.icon('arrow', 16), el('span', { text: 'Reply as a sample' }));
  const fits = el('span', { class: 'g-hb-chip' });
  const chanCard = el('section', { class: 'g-glass g-hb-card g-hb-chancard', dataset: { g: 'card' } },
    el('div', { class: 'g-hb-cardhead' }, el('h3', { text: '#print-status' }), el('span', { class: 'g-cap', text: 'Discord channel, as the bridge would post' }), el('span', { class: 'g-spacer' }), fits),
    chan);
  function drawReplyBtn() { replyBtn.disabled = st.sending || !st.reply.trim() || !(session() && session().question) || !!answerOf(session()); }
  function drawChannel() {
    const v = st.view || build();
    const s = session();
    const m = View.message(v, { only: s ? s.id : '' });
    const e = m.embeds[0];
    const problems = View.problems(m);
    fits.className = `g-hb-chip ${problems.length ? 'is-bad' : 'is-ok'}`;
    put(fits, Kit.icon(problems.length ? 'warn' : 'check', 14), problems.length ? problems[0] : 'Fits Discord\'s limits');
    const hex = '#' + e.color.toString(16).padStart(6, '0');
    const a = answerOf(s);
    const embed = el('div', { class: 'g-hb-msg' },
      el('span', { class: 'g-hb-av' }, Kit.icon('bell', 18)),
      el('div', { class: 'g-hb-msgbody' },
        el('div', { class: 'g-hb-who' }, el('strong', { text: m.username }), el('span', { class: 'g-hb-bot', text: 'APP' }), el('span', { class: 'g-cap', text: clock(v.at) })),
        el('div', { class: 'g-hb-embed', style: { borderLeftColor: hex } },
          el('div', { class: 'g-hb-etitle', text: e.title }),
          el('div', { class: 'g-hb-edesc', text: e.description }),
          e.fields.map((f) => el('div', { class: 'g-hb-field' }, el('div', { class: 'g-hb-fname', text: f.name }), el('div', { class: 'g-hb-fval', text: f.value }))),
          el('div', { class: 'g-hb-efoot', text: e.footer.text }))));
    const thread = [];
    if (s && s.question) {
      if (a) {
        thread.push(el('div', { class: 'g-hb-bubble' }, el('div', { class: 'g-hb-who' }, el('strong', { text: a.via === 'sample' ? 'You (sample)' : (a.from || 'Discord') }), el('span', { class: 'g-cap', text: clock(a.at) })), el('span', { text: a.text })),
          el('p', { class: 'g-cap g-hb-arrived' }, Kit.icon('check', 14), el('span', { text: `Arrived in the session inbox through the replies route.${a.via === 'sample' ? ' Sample only.' : ''}` })));
      } else {
        thread.push(el('div', { class: 'g-hb-replyrow' }, replyIn, replyBtn),
          el('p', { class: 'g-cap', text: 'A sample reply is written into the inbox the way the Hub\'s replies route would. Nothing goes to Discord.' }));
      }
    } else thread.push(el('p', { class: 'g-cap g-hb-noq', text: s ? `${s.name} has no question waiting, so there is nothing to answer.` : '' }));
    put(chan, embed, thread);
    drawReplyBtn();
  }

  // ================= Using an answer =================
  const answerCard = el('div', { class: 'g-hb-use' });
  function drawUse() {
    const s = session();
    const a = answerOf(s);
    if (!a) { put(answerCard); answerCard.hidden = true; return; }
    answerCard.hidden = false;
    const m = View.answerFor(st.view, a);
    const opt = m.option >= 0 ? s.question.options[m.option] : '';
    put(answerCard,
      el('div', { class: 'g-hb-usehead' }, Kit.icon('history', 18), el('strong', { text: m.stale ? 'This answer is for a question that has gone' : opt ? `The answer means ${opt}` : 'The answer names neither choice' })),
      el('p', { class: 'g-cap', text: m.stale ? 'The job was already tried again or cancelled here.' : opt ? `Nothing happens until you use it here. ${opt === 'Cancel' ? 'Cancelling removes the paused job from the queue.' : 'The paused job runs again.'}` : `Read it and decide here: "${a.text}"` }),
      el('div', { class: 'g-hb-row' },
        !m.stale && opt ? el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => useAnswer(a, m.option) }, Kit.icon(opt === 'Cancel' ? 'x' : 'refresh', 16), `Use the answer: ${opt}`) : null,
        el('button', { type: 'button', class: 'g-btn is-text', onclick: () => dismiss(a) }, Kit.icon('check', 16), 'Mark as read')));
  }
  async function useAnswer(a, option) {
    const q = (st.queues || []).find((x) => `queue-${View.slug(x.name)}` === a.session);
    const job = q && q.ref.failed;
    if (!job || `job-${job.id}` !== a.question) { Kit.toast('That job is no longer paused.', { error: true }); await dismiss(a); return; }
    if (option === 1) { if (!(await Kit.confirm({ title: `Cancel ${job.label}?`, body: 'The answer from Discord says Cancel. The paused job is removed from the queue.', confirmLabel: 'Cancel the job', cancelLabel: 'Keep it' }))) return; q.ref.cancel(job); }
    else q.ref.retry(job);
    await dismiss(a, true);
    st.used = new Date().toISOString();
    await publish(true);
    Kit.toast(option === 1 ? `${job.label} was cancelled.` : `${job.label} is running again.`);
  }
  async function dismiss(a, quiet) {
    try { await call(hub.take(a.file)); } catch (e) { if (!quiet) Kit.toast(e.message, { error: true }); }
    await readInbox();
  }

  // ================= Bridge credentials =================
  const credCard = el('section', { class: 'g-glass g-hb-card g-hb-cred', dataset: { g: 'card' } });
  function drawCred() {
    const p = st.presence;
    const shared = st.shared || (p && p.present && !p.separate);
    const row = (k, v, tone) => el('div', { class: 'g-hb-kv' }, el('span', { class: 'g-cap', text: k }), el('span', { class: `g-hb-kvv ${tone ? 'is-' + tone : ''}`, text: v }));
    put(credCard,
      el('div', { class: 'g-hb-cardhead' }, el('h3', { text: 'Bridge credentials' }), el('span', { class: 'g-cap', text: 'Held on the Hub host, read back as presence only' })),
      p ? [row('Bridge token', p.present ? 'Present' : 'Missing', p.present ? 'ok' : 'bad'), row('Permissions', p.readReplyOnly ? 'Read and reply only' : 'Wider than read and reply', p.readReplyOnly ? 'ok' : 'warn'),
        row('Differs from the worker token', shared ? 'No, same token' : 'Yes', shared ? 'bad' : 'ok')]
        : el('p', { class: 'g-cap g-hb-nohub', text: 'No Status Hub has reported here yet. When the Hub writes hub.json in this folder, its bridge token shows here as present or missing.' }),
      el('p', { class: 'g-cap', text: `The value is never shown, and this app never stores it.${p && p.setAt ? ` Last set ${p.setAt}.` : ''}` }),
      el('button', { type: 'button', class: `g-btn ${st.shared ? 'is-filled' : 'is-tonal'}`, onclick: () => { st.shared = !st.shared; drawCred(); drawDenied(); } }, Kit.icon(st.shared ? 'undo' : 'key', 16), st.shared ? 'Restore separate tokens' : 'Simulate a shared token'));
  }

  // ================= What Discord cannot carry =================
  const ruleFind = Kit.search({ label: 'rules', placeholder: 'Search the rules', onChange: () => drawRules() });
  const ruleList = el('div', { class: 'g-hb-rules' });
  const rulesCard = el('section', { class: 'g-glass g-hb-card g-hb-rulecard', dataset: { g: 'card' } },
    el('div', { class: 'g-hb-cardhead' }, el('h3', { text: 'What Discord cannot carry' }), el('span', { class: 'g-cap', text: 'Each rule with the equivalent the bridge uses' })),
    ruleFind.el, ruleList);
  function drawRules() {
    const m = ruleFind.matcher();
    const rows = View.RULES.filter((r) => m.test(`${r.rule} ${r.eq}`));
    put(ruleList, rows.length ? rows.map((r, i) => el('div', { class: 'g-hb-rule', style: { animationDelay: `${i * 40}ms` } }, el('strong', { text: r.rule }), el('span', { class: 'g-cap', text: r.eq })))
      : el('p', { class: 'g-cap g-hb-empty', text: 'No rule matches.' }));
  }

  // ================= Hub startup denied (simulated) =================
  const denied = el('div', { class: 'g-hb-denied', role: 'alert', hidden: true });
  function drawDenied() {
    denied.hidden = !st.shared;
    if (!st.shared) return;
    put(denied, el('div', { class: 'g-hb-deniedcard' },
      el('div', { class: 'g-hb-usehead' }, Kit.icon('warn', 22), el('strong', { text: 'Hub startup denied' })),
      el('p', { text: 'The bridge token matches the worker enrollment token. The Hub refuses to start until the bridge has its own read and reply token.' }),
      el('p', { class: 'g-cap', text: 'Simulated, nothing was changed.' }),
      el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => { st.shared = false; drawCred(); drawDenied(); } }, Kit.icon('undo', 16), 'Restore separate tokens')));
  }

  root.append(head, el('div', { class: 'g-hb-cols' },
    el('div', { class: 'g-hb-main' }, sessCard, el('div', { class: 'g-hb-pair' }, el('div', { class: 'g-hb-stack' }, flowCard, answerCard), chanCard)),
    el('aside', { class: 'g-hb-side' }, credCard, rulesCard)), denied);

  // ================= Folder, publish and inbox =================
  async function loadFolder() {
    try { st.folder = await call(hub.folder(prefs().hubFolder || '')); } catch { st.folder = ''; }
    folderLine.textContent = st.folder;
    folderLine.title = st.folder;
    autoSw.checked = !!prefs().hubAuto;
  }
  async function pickFolder() {
    try { const f = await call(hub.pick()); if (!f) return; await ui.setPref('hubFolder', f); await loadFolder(); await readInbox(); }
    catch (e) { Kit.toast(e.message, { error: true }); }
  }
  async function publish(quiet) {
    build();
    try {
      st.published = await call(hub.publish(st.view));
      pubNote.textContent = `Written at ${clock(st.published.at)}: ${st.published.sessions} sessions, ${st.published.bytes} bytes.`;
      if (!quiet) Kit.toast('The session view is written. The Status Hub reads it from this folder.');
    } catch (e) { pubNote.textContent = e.message; if (!quiet) Kit.toast(e.message, { error: true }); }
    drawAll();
  }
  // The timer reads the inbox every few seconds. It redraws only when what it read changed, so the
  // lists keep still and their entry animation plays once instead of every few seconds.
  let drawnSig = '';
  const inboxSig = () => JSON.stringify([st.view && st.view.sessions, st.answers, st.presence]);
  async function readInbox(fromTimer) {
    try { st.answers = await call(hub.answers()); } catch { st.answers = []; }
    try { st.presence = await call(hub.presence()); } catch { st.presence = null; }
    const sig = inboxSig();
    if (fromTimer && sig === drawnSig) return;
    drawnSig = sig;
    drawAll();
  }
  async function sendReply() {
    const s = session();
    if (!s || !s.question || !st.reply.trim() || st.sending) return;
    st.sending = true; drawReplyBtn();
    try { await call(hub.sample({ session: s.id, question: s.question.id, text: st.reply.trim() })); st.reply = ''; replyIn.value = ''; }
    catch (e) { Kit.toast(e.message, { error: true }); }
    st.sending = false;
    await readInbox();
  }
  function drawAll() { drawSessions(); drawFlow(); drawChannel(); drawUse(); drawCred(); drawRules(); drawDenied(); }

  // While the page shows, and whenever writing on each change is on, the view and inbox are read again.
  let lastSig = '';
  setInterval(() => {
    const showing = !root.hidden;
    if (!showing && !prefs().hubAuto) return;
    build();
    const sig = JSON.stringify(st.view.sessions);
    if (prefs().hubAuto && sig !== lastSig) { lastSig = sig; publish(true); }
    else if (showing) { readInbox(true); }
  }, 4000);

  ui.hub = { load: async () => { await loadFolder(); build(); await readInbox(); }, publish, pick: (id) => { st.sel = id; drawAll(); },
    reply: (text) => { st.reply = text; replyIn.value = text; return sendReply(); }, useAnswer: (i) => { const a = answerOf(session()); return a && useAnswer(a, i); },
    simulateShared: (on) => { st.shared = !!on; drawCred(); drawDenied(); }, state: () => ({ ...st }) };
  ui.onShow && ui.onShow('hub', () => { ui.hub.load(); });
  ui.addCommand && ui.addCommand({ label: 'Status in Discord', icon: 'globe', run: () => ui.showWorkspace('hub') });
  drawRules();
})();

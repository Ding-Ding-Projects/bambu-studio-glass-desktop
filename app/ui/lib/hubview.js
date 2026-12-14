// Status in Discord: the app's sessions as the Status Hub reads them, and the message its Discord
// bridge would post for them. Pure functions, shared by the page and the tests. Nothing here sends.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./statusout-core.js'));
  else root.BsgHubView = factory(root.BSG_STATUSOUT);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'session';
  const OPTIONS = Object.freeze(['Try again', 'Cancel']);
  const WORDS = Object.freeze({ working: 'Working', question: 'Waiting on your answer', idle: 'Idle', done: 'Done', failed: 'Failed' });

  /** Sessions from what the app has open: each job queue, each saved printer and the app itself. */
  function sessionsFrom({ project = '', queues = [], printers = [] } = {}) {
    const out = [{ id: 'app', name: 'Bambu Studio Glass', state: 'idle', sub: project ? `Open, project ${project}` : 'Open, no project' }];
    for (const q of queues) {
      const id = `queue-${slug(q.name)}`;
      const waiting = Number(q.waiting) || 0;
      const after = waiting ? `, ${waiting} more waiting` : '';
      if (q.failed) {
        out.push({ id, name: q.name, state: 'question', sub: `${q.failed.label} paused: ${q.failed.error || 'it stopped'}${after}`,
          question: { id: `job-${Number(q.failed.id) || 0}`, text: `${q.failed.label} paused. Try it again or cancel it?`, options: OPTIONS.slice() } });
      } else if (q.running) out.push({ id, name: q.name, state: 'working', sub: `${q.running.label}${after}` });
      else out.push({ id, name: q.name, state: 'idle', sub: 'Nothing queued' });
    }
    for (const p of printers) {
      const s = p.status || {};
      const id = `printer-${slug(p.id || p.name)}`;
      const name = p.name || 'Printer';
      if (!p.on) { out.push({ id, name, state: 'idle', sub: 'Not connected' }); continue; }
      const active = s.state === 'RUNNING' || s.state === 'PREPARE' || s.state === 'PAUSE';
      const row = { id, name, state: active ? 'working' : s.state === 'FAILED' ? 'failed' : s.state === 'FINISH' ? 'done' : 'idle',
        sub: active ? `${s.state === 'PAUSE' ? 'Paused' : 'Printing'} ${s.job || 'a job'}, ${Math.round(Number(s.percent) || 0)}%`
          : s.state === 'FINISH' ? `${s.job || 'The print'} finished` : s.state === 'FAILED' ? `${s.job || 'The print'} failed` : 'Ready for the next job' };
      if (active && Number(s.totalLayers) > 0) Object.assign(row, { stepsDone: Number(s.layer) || 0, steps: Number(s.totalLayers) });
      out.push(row);
    }
    return out;
  }

  function overall(sessions) {
    if (sessions.some((s) => s.state === 'failed')) return 'bad';
    if (sessions.some((s) => s.state === 'question')) return 'warn';
    return 'ok';
  }

  /** The message the bridge would post: one field for each session, at most 25, with steps as a count. */
  function message(view, { only = '' } = {}) {
    const L = Core.LIMITS;
    const all = (view && view.sessions) || [];
    const list = only ? all.filter((s) => s.id === only) : all;
    const o = overall(list);
    const word = { ok: 'All good', warn: 'Needs an answer', bad: 'Failing' }[o];
    const shown = list.slice(0, L.fields - (list.length > L.fields ? 1 : 0));
    const fields = shown.map((s) => {
      const steps = s.steps ? `\nStep ${s.stepsDone} of ${s.steps}` : '';
      const q = s.question ? `\nQuestion: ${s.question.text}\nReply in this thread with ${s.question.options.join(' or ')}.` : '';
      return { name: cutText(s.name, L.name), value: cutText(`${WORDS[s.state] || s.state}: ${s.sub || ''}${steps}${q}`, L.value), inline: false };
    });
    if (list.length > shown.length) fields.push({ name: 'More sessions', value: `${list.length - shown.length} more not shown here`, inline: false });
    const project = (view && view.project) || 'Bambu Studio Glass';
    const embed = {
      title: cutText(`${project}: ${word}`, L.title),
      description: cutText(`${list.length} ${list.length === 1 ? 'session' : 'sessions'} from Bambu Studio Glass.`, L.description),
      color: Core.COLORS[o], fields,
      footer: { text: cutText('Posted by the Status Hub bridge. Reply in this thread to answer.', L.footer) },
    };
    if (view && view.at) embed.timestamp = view.at;
    return { username: 'Status Hub bridge', content: cutText(`${word}: ${project}`, L.content), embeds: [embed], allowed_mentions: { parse: [] } };
  }
  function cutText(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  /** Which offered answer a reply means, matched without case; -1 when it names none of them. */
  function answerFor(view, a) {
    const s = ((view && view.sessions) || []).find((x) => x.id === a.session);
    if (!s || !s.question || s.question.id !== a.question) return { session: s || null, option: -1, stale: true };
    const t = String(a.text || '').trim().toLowerCase();
    const option = s.question.options.findIndex((o) => t === o.toLowerCase() || t.startsWith(o.toLowerCase() + ' ') || t.startsWith(o.toLowerCase() + ','));
    return { session: s, option, stale: false };
  }

  return Object.freeze({ slug, sessionsFrom, message, answerFor, overall, OPTIONS, WORDS, RULES: Core.RULES, LIMITS: Core.LIMITS, problems: Core.discordProblems });
});

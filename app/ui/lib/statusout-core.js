// The app's copy of the website's site/src/statusout-core.js, kept the same apart from this header.
// SPDX-License-Identifier: AGPL-3.0-only
/* Status going out: the fixed alarm message with its fail-closed guards and dispatch order, and the
   Discord message a bridge would post from status.json. Builds and checks only; nothing here sends.
   SPDX-License-Identifier: AGPL-3.0-only */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_STATUSOUT = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- alarms
  const SCHEMA = 'panic.v1';
  const APP = 'bambu-studio-glass';
  const MAX_BYTES = 512;
  const CONDITIONS = Object.freeze([
    { id: 'destroyed', label: 'Destroyed' },
    { id: 'intrusion_attempt', label: 'Intrusion attempt' },
    { id: 'reset', label: 'Reset' },
    { id: 'unavailable', label: 'Unavailable' },
    { id: 'vocabulary_leak', label: 'Word list leak' },
  ]);
  const KINDS = Object.freeze([
    { id: 'ha', label: 'Home Assistant', rank: 0 },
    { id: 'discord', label: 'Discord bridge', rank: 1 },
    { id: 'webhook', label: 'Webhook', rank: 2 },
  ]);
  const BRIDGE = 'hub-bridge';
  const SAMPLE = Object.freeze([
    { name: 'Home Assistant', kind: 'ha', address: 'https://ha.example.invalid/api/webhook/sample-panic' },
    { name: 'Discord bridge', kind: 'discord', address: BRIDGE },
    { name: 'Workshop pager', kind: 'webhook', address: 'https://pager.example.invalid/hooks/sample' },
    { name: 'Backup relay', kind: 'webhook', address: 'http://192.168.1.20/in/sample' },
  ]);

  const v4 = (h) => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h); return m && m.slice(1).every((n) => Number(n) <= 255) ? m.slice(1).map(Number) : null; };
  function privateV4(p) {
    const [a, b] = p;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  function privateV6(h) {
    const x = h.toLowerCase();
    if (x === '::' || x === '::1') return true;
    if (/^f[cd][0-9a-f]{0,2}:/.test(x) || /^fe[89ab][0-9a-f]?:/.test(x)) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped) return privateV4(v4(mapped[1]) || [0]);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(x)) return true;
    return false;
  }
  /** The fail-closed check of one destination: { ok, reason }. */
  function guard(kind, address) {
    const a = String(address || '').trim();
    if (kind === 'discord') return a === BRIDGE ? { ok: true, reason: 'The Hub’s own internal route to its bridge.' } : { ok: false, reason: `The Discord bridge is reached only through the Hub’s internal route, ${BRIDGE}.` };
    if (!a) return { ok: false, reason: 'There is no address.' };
    let u;
    try { u = new URL(a); } catch { return { ok: false, reason: 'This is not a web address.' }; }
    if (u.protocol !== 'https:') return { ok: false, reason: 'Only https addresses are sent to, so the message cannot be read on the way.' };
    if (u.username || u.password) return { ok: false, reason: 'The address holds a user name or password. Keep secrets in the destination’s secret, not the address.' };
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (host === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa|intranet)$/.test(host)) return { ok: false, reason: 'This name points inside your own network, so it is refused as unsafe.' };
    const p4 = v4(host);
    if (p4 && privateV4(p4)) return { ok: false, reason: 'This is a private, loopback or link-local address, so it is refused as unsafe.' };
    if (host.includes(':') && privateV6(host)) return { ok: false, reason: 'This is a private, loopback or link-local address, so it is refused as unsafe.' };
    if (!p4 && !host.includes(':') && !host.includes('.')) return { ok: false, reason: 'A name without a dot points inside your own network, so it is refused as unsafe.' };
    return { ok: true, reason: 'Public https address.' };
  }
  const rank = (k) => (KINDS.find((x) => x.id === k) || { rank: 9 }).rank;
  /** Home Assistant first, the Discord bridge next, then webhooks, each kind in the order given. */
  const order = (dests) => dests.map((d, i) => [d, i]).sort((x, y) => rank(x[0].kind) - rank(y[0].kind) || x[1] - y[1]).map((x) => x[0]);
  function payload({ condition, at, key }) {
    if (!CONDITIONS.some((c) => c.id === condition)) throw new Error('That is not one of the alarm conditions.');
    return { schema: SCHEMA, condition, app: APP, at, idempotency_key: key };
  }
  const bytes = (obj) => new TextEncoder().encode(JSON.stringify(obj)).length;
  const keyFrom = (rand) => 'k-' + Array.from(rand.slice(0, 6), (b) => b.toString(16).padStart(2, '0')).join('');
  /** What each destination would do. Suspicion alone never sends; a refused destination never stops the next. */
  function simulate({ dests, verified, condition, at, key }) {
    const body = payload({ condition, at, key });
    const size = bytes(body);
    const rows = order(dests).map((d) => {
      const g = guard(d.kind, d.address);
      if (!g.ok) return { dest: d, result: 'refused', note: g.reason };
      if (size > MAX_BYTES) return { dest: d, result: 'refused', note: `The message is ${size} bytes, past the ${MAX_BYTES} byte limit.` };
      if (!verified) return { dest: d, result: 'held', note: 'Only suspected, so nothing is sent.' };
      return { dest: d, result: 'ready', note: 'Passes every guard. The Status Hub sends it once, retrying with the same key.' };
    });
    const n = (r) => rows.filter((x) => x.result === r).length;
    const parts = [n('ready') && `${n('ready')} ready`, n('held') && `${n('held')} held`, n('refused') && `${n('refused')} refused`].filter(Boolean);
    return { body, size, rows, summary: `${verified ? 'Verified' : 'Suspected'}: ${parts.join(', ') || 'no destinations'}. Nothing was sent.` };
  }
  const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  /** A command that sends the message the way the Hub does: https only, no redirects, the same key. */
  function curl(dest, body) {
    if (dest.kind === 'discord') return '';
    return ['curl --fail --proto =https --max-redirs 0 --max-time 10 \\', `  -H 'Content-Type: application/json' \\`, `  -H ${sq('Idempotency-Key: ' + body.idempotency_key)} \\`, `  --data-binary ${sq(JSON.stringify(body))} \\`, `  ${sq(dest.address)}`].join('\n');
  }

  // ---------------------------------------------------------------- Discord
  const LIMITS = Object.freeze({ content: 2000, title: 256, description: 4096, fields: 25, name: 256, value: 1024, footer: 2048, total: 6000 });
  const COLORS = Object.freeze({ ok: 0x1fa84f, warn: 0xf5a524, bad: 0xe5484d });
  const RULES = Object.freeze([
    { rule: 'Two-key confirmations', eq: 'Never done in Discord. The message links back to the Hub, where the keys are turned.' },
    { rule: 'Tokens and secrets', eq: 'Never posted. The bridge holds its own read and reply token, separate from the worker token.' },
    { rule: 'Live progress bars', eq: 'Steps are written as a count, like 3 of 7.' },
    { rule: 'Colours for each state', eq: 'One side bar colour, and the state in words.' },
    { rule: 'Long lists', eq: 'At most 25 fields; the rest is cut with a count.' },
    { rule: 'Tables', eq: 'One field for each row.' },
    { rule: 'Answers to questions', eq: 'A reply in the thread arrives in the session inbox through the ordinary replies route.' },
  ]);
  const cut = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  /** The message a bridge would post for this project's status.json. */
  function discordMessage(status, opts = {}) {
    const s = status || {};
    const want = Object.assign({ release: true, building: true, website: true }, opts);
    const overall = s.overall === 'ok' ? 'ok' : s.overall === 'failed' || s.overall === 'bad' ? 'bad' : 'warn';
    const word = { ok: 'All good', warn: 'Needs a look', bad: 'Failing' }[overall];
    const fields = [];
    const r = s.release || {};
    if (want.release && r.tag) {
      const c = r.checks || {};
      const passed = Array.isArray(c.passed) ? c.passed.length : 0;
      fields.push({ name: 'Release', value: cut(`${r.name || r.tag}\n${c.result === 'passed' ? `Every check passed (${passed})` : `Checks: ${c.result || 'unknown'}${c.reason ? `, ${c.reason}` : ''}`}`, LIMITS.value), inline: false });
      if (r.installer && r.installer.name) fields.push({ name: 'Installer', value: cut(`${r.installer.name}\nSHA-256 ${String(r.installer.sha256 || '').slice(0, 16)}…`, LIMITS.value), inline: true });
    }
    const b = s.building;
    if (want.building && b) fields.push({ name: 'Building now', value: cut(b.queued ? 'Waiting in the queue' : `Step ${b.stepsDone || 0} of ${b.steps || 0}, commit ${String(b.commit || '').slice(0, 7)}`, LIMITS.value), inline: true });
    const w = s.website;
    if (want.website && w) {
      const f = w.features || {};
      if (f.total) fields.push({ name: 'Features on the website', value: `${f.here || 0} of ${f.total} work, ${f.part || 0} in part`, inline: true });
      if (w.roadmap) fields.push({ name: 'Roadmap', value: `${w.roadmap.done} of ${w.roadmap.total} done`, inline: true });
    }
    const repo = (s.repository && s.repository.name) || '';
    const embed = {
      title: cut(`${s.project || 'Project'}: ${word}`, LIMITS.title),
      description: cut(`Release channel ${s.channel || 'unknown'}${repo ? ` on ${repo}` : ''}.`, LIMITS.description),
      color: COLORS[overall],
      fields: fields.slice(0, LIMITS.fields),
      footer: { text: cut('Posted by the Status Hub bridge. Reply in this thread to answer.', LIMITS.footer) },
    };
    if (w && w.url) embed.url = w.url;
    if (s.checkedAt) embed.timestamp = s.checkedAt;
    return { username: 'Status Hub bridge', content: cut(`${word}: ${s.project || 'project'} status`, LIMITS.content), embeds: [embed], allowed_mentions: { parse: [] } };
  }
  /** Problems a Discord message would be refused for. */
  function discordProblems(m) {
    const out = [];
    if ((m.content || '').length > LIMITS.content) out.push(`The text is past ${LIMITS.content} characters.`);
    let total = 0;
    for (const e of m.embeds || []) {
      if ((e.title || '').length > LIMITS.title) out.push(`A title is past ${LIMITS.title} characters.`);
      if ((e.fields || []).length > LIMITS.fields) out.push(`There are more than ${LIMITS.fields} fields.`);
      for (const f of e.fields || []) {
        if (!f.name || !f.value) out.push('A field is empty.');
        if ((f.name || '').length > LIMITS.name || (f.value || '').length > LIMITS.value) out.push(`The field ${cut(f.name, 30)} is too long.`);
        total += (f.name || '').length + (f.value || '').length;
      }
      total += (e.title || '').length + (e.description || '').length + ((e.footer && e.footer.text) || '').length;
    }
    if (total > LIMITS.total) out.push(`The message is past ${LIMITS.total} characters in all.`);
    return out;
  }

  return Object.freeze({ SCHEMA, APP, MAX_BYTES, CONDITIONS, KINDS, BRIDGE, SAMPLE, guard, order, payload, bytes, keyFrom, simulate, curl, LIMITS, COLORS, RULES, discordMessage, discordProblems });
});

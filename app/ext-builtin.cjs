// The program behind the extensions built into the app. It runs as its own process, the same way
// an extension you add does: one JSON-RPC 2.0 call per line on standard input, one answer per line
// on standard output. params holds only what the extension's allowed read permissions cover.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const HANDLERS = {
  'plate-label'(params) {
    const plates = (params.project && params.project.plates) || [];
    if (!plates.length) return { message: 'No project data was allowed or open, so there is nothing to label.' };
    const day = today();
    return { message: `Made ${plates.length} ${plates.length === 1 ? 'label' : 'labels'}.`, changes: { labels: plates.map((p, i) => `P${i + 1} ${p.name || `Plate ${i + 1}`} ${day}`) } };
  },
  'cost-estimate'(params) {
    const use = params.usage && params.usage.slots;
    if (!use || !use.length) return { message: 'Ink usage was not allowed, or nothing has been sliced yet, so no cost could be worked out.' };
    const grams = Math.round(use.reduce((n, s) => n + (Number(s.grams) || 0), 0) * 10) / 10;
    const prices = params.prices && params.prices.perKg;
    if (!prices) return { message: `This plate uses ${grams} g of Ink. Spool prices were not sent, so it is not priced.`, grams, slots: use };
    const lines = use.map((s) => ({ slot: s.slot, grams: s.grams, cost: Math.round((Number(s.grams) || 0) * (Number(prices[s.slot]) || 0) / 10) / 100 }));
    const total = Math.round(lines.reduce((n, l) => n + l.cost, 0) * 100) / 100;
    return { message: `This plate costs about ${total.toFixed(2)} in Ink.`, lines, total };
  },
};

const id = process.argv[2];
const handle = HANDLERS[id];
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl);
    buf = buf.slice(nl + 1);
    let call;
    try { call = JSON.parse(line); } catch { continue; }
    let answer;
    try {
      if (!handle) throw new Error(`No built-in extension named ${id}.`);
      answer = { jsonrpc: '2.0', id: call.id, result: handle(call.params || {}) };
    } catch (e) { answer = { jsonrpc: '2.0', id: call.id, error: { code: -32000, message: String((e && e.message) || e) } }; }
    process.stdout.write(`${JSON.stringify(answer)}\n`);
  }
});

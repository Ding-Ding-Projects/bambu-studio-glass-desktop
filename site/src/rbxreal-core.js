// The visual realism rule for games: an object counts only once native captures of it have been inspected,
// check by check and in order; a block stand-in, a picture on a flat part, a floating machine or one that
// never visibly moves never counts as the real object. Pure functions, no DOM.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_RBXREAL = api;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const CHECKS = [
    { id: 'capture', label: 'Native capture of every object', ask: 'Is every object shown in a capture taken in the game itself, not a render or a mock-up?' },
    { id: 'ground', label: 'Ground contact', ask: 'Do posts and walls sit on the ground, with no gap and no float?' },
    { id: 'structure', label: 'Structural connections', ask: 'Is every moving part held by something, such as an axle on posts and a beam?' },
    { id: 'operation', label: 'Visible operation', ask: 'Can you see it work, such as the blade turning while a log feeds along?' },
    { id: 'timer', label: 'Timer on an in-world instrument', ask: 'Does time show on something in the world, such as a dial, not a floating label?' },
  ];

  const FOCUS = [
    { id: 'ground', label: 'Ground contact', x: 35, y: 86, note: 'Posts and walls sit on the ground, with no gap and no float.' },
    { id: 'structure', label: 'Structural connections', x: 35, y: 64, note: 'The axle rests on two posts and a beam, not in mid-air.' },
    { id: 'operation', label: 'Working interaction', x: 65, y: 66, note: 'The saw blade turns while a log feeds along the carriage.' },
    { id: 'timer', label: 'In-world timer', x: 72, y: 37, note: 'Time shows on a dial at the mill, not a floating label.' },
  ];

  const STANDINS = [
    { label: 'Grey block named Sawmill', why: 'A name is not a model.' },
    { label: 'Block with a picture on a SurfaceGui', why: 'A picture on a flat part has no depth or working parts.' },
    { label: 'Machine floating with no support', why: 'It fails ground contact and structural connections.' },
    { label: 'Machine that never visibly moves', why: 'It fails visible operation.' },
  ];

  const start = () => ({ verdicts: CHECKS.map(() => null), captures: [] });

  // Judge check i: 'pass' or 'fail'. Checks go one by one, so a later one waits for every earlier one.
  const judge = (st, i, v) => {
    if (!CHECKS[i]) return { ok: false, reason: 'There is no such check.', st };
    if (v !== 'pass' && v !== 'fail' && v !== null) return { ok: false, reason: 'A check passes or fails.', st };
    if (v !== null && i === 0 && !st.captures.length) return { ok: false, reason: 'Attach a native capture first: nothing can be inspected without one.', st };
    const before = st.verdicts.slice(0, i).findIndex((x) => x === null);
    if (v !== null && before >= 0) return { ok: false, reason: `Inspect ${CHECKS[before].label} first. The checks go one by one.`, st };
    const verdicts = st.verdicts.slice();
    verdicts[i] = v;
    if (v === null) for (let k = i + 1; k < verdicts.length; k++) verdicts[k] = null;
    return { ok: true, st: { ...st, verdicts } };
  };

  const addCapture = (st, name) => ({ ...st, captures: st.captures.concat(String(name || 'capture')) });
  const removeCapture = (st, n) => {
    const captures = st.captures.filter((_, i) => i !== n);
    return { ...st, captures, verdicts: captures.length ? st.verdicts : st.verdicts.map(() => null) };
  };

  const decide = (st) => {
    const fails = CHECKS.filter((_, i) => st.verdicts[i] === 'fail').map((c) => c.label);
    if (fails.length) return { state: 'rejected', reasons: fails.map((f) => `${f} failed`), done: st.verdicts.filter((v) => v).length };
    if (!st.captures.length) return { state: 'open', reasons: ['No native capture attached yet'], done: 0 };
    const left = st.verdicts.filter((v) => v === null).length;
    if (left) return { state: 'open', reasons: [`${left} check${left === 1 ? '' : 's'} not inspected yet`], done: CHECKS.length - left };
    return { state: 'accepted', reasons: [], done: CHECKS.length };
  };

  const report = (st, object = 'The object') => {
    const d = decide(st);
    const word = { accepted: 'Accepted', rejected: 'Rejected', open: 'Not decided' }[d.state];
    return [`# ${object}: ${word}`, '', `Captures inspected: ${st.captures.length ? st.captures.join(', ') : 'none'}`, '', ...CHECKS.map((c, i) => `- ${c.label}: ${st.verdicts[i] === 'pass' ? 'passed' : st.verdicts[i] === 'fail' ? 'failed' : 'not inspected'}`), ...(d.reasons.length ? ['', ...d.reasons.map((r) => `Reason: ${r}`)] : []), ''].join('\n');
  };

  return { CHECKS, FOCUS, STANDINS, start, judge, addCapture, removeCapture, decide, report };
});

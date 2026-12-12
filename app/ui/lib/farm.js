// Rules for the Multi-device page: printer models, states, the summary line and the filters.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BsgFarm = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The model from the first three characters of the serial number.
  const MODELS = [['00M', 'X1 Carbon'], ['00W', 'X1'], ['03W', 'X1E'], ['01S', 'P1P'], ['01P', 'P1S'], ['030', 'A1 mini'], ['039', 'A1'], ['094', 'H2D']];
  function modelOf(serial) {
    const s = String(serial || '').toUpperCase();
    const hit = MODELS.find(([p]) => s.startsWith(p));
    return hit ? hit[1] : 'Other model';
  }

  const STATES = ['Printing', 'Preparing', 'Paused', 'Idle', 'Finished', 'Needs attention', 'Not connected'];
  const WORD = { RUNNING: 'Printing', PREPARE: 'Preparing', SLICING: 'Preparing', PAUSE: 'Paused', IDLE: 'Idle', FINISH: 'Finished', FAILED: 'Needs attention' };
  function stateOf(status, connected) {
    if (!connected) return 'Not connected';
    const st = (status || {}).state;
    if (!st || st === 'OFFLINE') return 'Not connected';
    return WORD[st] || 'Idle';
  }
  const TONE = { Printing: 'ok', Preparing: 'ok', Paused: 'warn', 'Needs attention': 'danger', Finished: 'ok', Idle: '', 'Not connected': '' };

  const round = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  function row(p, connected) {
    const s = p.status || {};
    const state = stateOf(s, connected);
    const live = state !== 'Not connected';
    const active = ['Printing', 'Preparing', 'Paused'].includes(state);
    const pct = active || state === 'Finished' ? Math.max(0, Math.min(100, round(s.percent) || 0)) : null;
    const left = active && round(s.remainingMin) !== null ? round(s.remainingMin) : null;
    const nozzle = round(s.nozzle); const bed = round(s.bed);
    return {
      id: p.id, name: p.name || p.serial, host: p.host || '', serial: p.serial || '', model: modelOf(p.serial),
      state, tone: TONE[state] || '', connected: live,
      job: active || state === 'Finished' ? (s.job || 'Unnamed job') : (state === 'Idle' ? 'Plate clear' : state === 'Not connected' ? 'Not reachable' : ''),
      pct, left,
      leftText: left === null ? '' : left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min left` : `${left} min left`,
      temps: live && nozzle !== null ? `Nozzle ${nozzle} °C, bed ${bed === null ? 0 : bed} °C` : '',
      tempsShort: live && nozzle !== null ? `${nozzle} / ${bed === null ? 0 : bed} °C` : 'No reading',
      ink: inkOf(s),
      canPause: state === 'Printing' || state === 'Preparing',
      canResume: state === 'Paused',
      canSend: state === 'Idle' || state === 'Finished' || state === 'Not connected' || state === 'Needs attention',
    };
  }
  // The Ink in use: the active tray, or else the first loaded one. Null when the printer reports none.
  function inkOf(s) {
    const trays = Array.isArray(s.trays) ? s.trays.filter((t) => t && !t.empty) : [];
    const t = trays.find((x) => s.activeTray !== null && s.activeTray !== undefined && x.index === s.activeTray) || trays[0];
    if (!t) return null;
    const colour = /^#?[0-9a-f]{6}/i.test(String(t.colour || '')) ? '#' + String(t.colour).replace('#', '').slice(0, 6) : '';
    return { name: t.name || t.type || 'Ink', colour };
  }
  const rows = (list, connected) => (list || []).map((p) => row(p, (connected || []).includes(p.id)));

  function summary(all) {
    if (!all.length) return 'No printers yet. Add them on Device.';
    const n = (s) => all.filter((r) => r.state === s).length;
    const parts = [];
    const printing = n('Printing') + n('Preparing');
    parts.push(`${printing} printing`);
    if (n('Paused')) parts.push(`${n('Paused')} paused`);
    if (n('Needs attention')) parts.push(`${n('Needs attention')} ${n('Needs attention') === 1 ? 'needs' : 'need'} attention`);
    if (n('Idle') + n('Finished')) parts.push(`${n('Idle') + n('Finished')} ready`);
    if (n('Not connected')) parts.push(`${n('Not connected')} not connected`);
    return `${all.length} ${all.length === 1 ? 'printer' : 'printers'}: ${parts.join(', ')}.`;
  }

  function filter(all, { state = 'All states', model = 'All models', test = () => true } = {}) {
    return all.filter((r) => (state === 'All states' || r.state === state)
      && (model === 'All models' || r.model === model)
      && test(`${r.name} ${r.model} ${r.state} ${r.job} ${r.host}`));
  }
  const modelsIn = (all) => ['All models', ...[...new Set(all.map((r) => r.model))].sort()];

  // What a bulk action would do to the selected rows.
  function bulk(sel) {
    return {
      pause: sel.filter((r) => r.canPause),
      resume: sel.filter((r) => r.canResume),
      send: sel.filter((r) => r.canSend),
      busy: sel.filter((r) => !r.canSend),
    };
  }

  return { MODELS, STATES, modelOf, stateOf, row, rows, summary, filter, modelsIn, bulk };
});

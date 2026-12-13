/* A queue for long jobs: one job runs at a time, each queued job says what it waits for, and any
   job can be cancelled, running or waiting. A cancelled or failed job never stops the next one.
   SPDX-License-Identifier: AGPL-3.0-only */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_QUEUE = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STATES = Object.freeze(['queued', 'running', 'done', 'failed', 'cancelled']);
  const LIMIT = 20;

  /**
   * createQueue({ onChange }) gives { add, cancel, cancelAll, list, running, waitingFor, idle }.
   * add(label, run) queues run(job), an async function. It should call job.progress(0..1) and stop
   * when job.cancelled() is true. add returns the job.
   */
  function createQueue(opts = {}) {
    const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
    const limit = opts.limit || LIMIT;
    const jobs = [];
    let seq = 0;
    let active = null;
    let waiters = [];
    const changed = () => { try { onChange(list()); } catch { /* a view's fault never stops the queue */ } };
    const list = () => jobs.map((j) => ({ id: j.id, label: j.label, state: j.state, progress: j.progress, note: j.note, waitingFor: waitingFor(j.id) }));
    function waitingFor(id) {
      const j = jobs.find((x) => x.id === id);
      if (!j || j.state !== 'queued') return null;
      const ahead = jobs.filter((x) => x.state === 'queued' && x.id < id).length;
      return { label: active ? active.label : null, ahead };
    }
    function trim() {
      while (jobs.length > limit) {
        const k = jobs.findIndex((x) => x.state !== 'queued' && x.state !== 'running');
        if (k < 0) break;
        jobs.splice(k, 1);
      }
    }
    async function pump() {
      if (active) return;
      const next = jobs.find((x) => x.state === 'queued');
      if (!next) { const w = waiters; waiters = []; w.forEach((f) => f()); return; }
      active = next;
      next.state = 'running';
      changed();
      const handle = {
        id: next.id,
        label: next.label,
        cancelled: () => next.state === 'cancelled',
        progress: (p) => { if (next.state !== 'running') return; const n = Number(p); next.progress = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0; changed(); },
      };
      try {
        const out = await next.run(handle);
        if (next.state === 'running') { next.state = 'done'; next.progress = 1; next.note = out == null ? '' : String(out); }
      } catch (e) {
        if (next.state === 'running') { next.state = 'failed'; next.note = (e && e.message) || 'It stopped with a problem.'; }
      }
      active = null;
      trim();
      changed();
      return pump();
    }
    function add(label, run) {
      if (typeof run !== 'function') throw new Error('A job needs something to run.');
      const job = { id: ++seq, label: String(label || 'Job'), state: 'queued', progress: 0, note: '', run };
      jobs.push(job);
      changed();
      Promise.resolve().then(pump);
      return { id: job.id, label: job.label };
    }
    function cancel(id) {
      const j = jobs.find((x) => x.id === id);
      if (!j || (j.state !== 'queued' && j.state !== 'running')) return false;
      j.state = 'cancelled';
      j.note = active === j ? 'Stopped while running.' : 'Cancelled before it started.';
      changed();
      return true;
    }
    const cancelAll = () => jobs.filter((x) => x.state === 'queued' || x.state === 'running').map((x) => cancel(x.id)).length;
    const running = () => (active ? { id: active.id, label: active.label, progress: active.progress } : null);
    /** Resolves once nothing is queued or running. */
    const idle = () => (active || jobs.some((x) => x.state === 'queued') ? new Promise((r) => waiters.push(r)) : Promise.resolve());
    return { add, cancel, cancelAll, list, running, waitingFor, idle };
  }

  /** The words a queued job shows. */
  function waitText(w) {
    if (!w) return '';
    if (!w.label) return 'Starting next.';
    return w.ahead ? `Waiting for ${w.label}, then ${w.ahead} more.` : `Waiting for ${w.label}.`;
  }

  return Object.freeze({ STATES, LIMIT, createQueue, waitText });
});

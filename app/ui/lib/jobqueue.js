// Serial execution for one resource. A cancelled in-flight call retains its slot until it settles.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgJobQueue = factory();
})(this, function () {
  'use strict';
  class JobQueue {
    constructor(notify = () => {}) {
      this.notify = notify;
      this.running = this.failed = null;
      this.waiting = [];
      this.nextId = 1;
    }
    get blocker() { return this.running || this.failed; }
    get jobs() { return this.blocker ? [this.blocker, ...this.waiting] : this.waiting.slice(); }
    submit(task) {
      const job = { ...task, id: this.nextId++, queuedAt: Date.now(), cancelled: false };
      const pending = new Promise((resolve) => { job.resolve = resolve; });
      this.waiting.push(job);
      if (this.blocker) this.notify('queued', job);
      this.pump();
      return pending;
    }
    async pump() {
      if (this.blocker || !this.waiting.length) return;
      const job = this.running = this.waiting.shift();
      let result;
      try {
        this.notify('started', job);
        result = await job.run(job);
        if (result === false) result = { ok: false, error: job.failure };
      } catch (e) { result = { ok: false, error: e.message || String(e) }; }
      this.running = null;
      if (job.cancelled || result?.cancelled) result = { ok: false, cancelled: true };
      else if (result?.ok === false) {
        job.error = result.error || job.failure;
        this.failed = job;
      }
      job.resolve(result);
      this.notify(result?.cancelled ? 'cancelled' : this.failed ? 'failed' : 'done', job, result);
      this.pump();
    }
    move(job, delta) {
      const from = this.waiting.indexOf(job), to = from + delta;
      if (from < 0 || to < 0 || to >= this.waiting.length) return false;
      this.waiting.splice(to, 0, this.waiting.splice(from, 1)[0]);
      this.notify('reordered', job);
      return true;
    }
    cancel(job) {
      if (!job || job.cancelled || !this.jobs.includes(job)) return false;
      if (job === this.running && job.interruptible === false) return false;
      job.cancelled = true;
      if (job === this.running) {
        this.notify('stopping', job);
        job.stop?.();
        return true;
      }
      if (job === this.failed) this.failed = null;
      else this.waiting.splice(this.waiting.indexOf(job), 1);
      job.resolve({ ok: false, cancelled: true });
      this.notify('cancelled', job);
      this.pump();
      return true;
    }
    cancelAll(matches = () => true) {
      // Remove followers first so removing a failed blocker cannot start one of them.
      for (const job of this.jobs.reverse()) if (matches(job)) this.cancel(job);
    }
    retry(job = this.failed) {
      if (!job || this.failed !== job) return false;
      this.failed = null;
      this.waiting.unshift(job);
      this.pump();
      return true;
    }
    resume(job = this.failed) {
      if (!job || this.failed !== job) return false;
      this.failed = null;
      this.notify('resumed', job);
      this.pump();
      return true;
    }
  }
  return JobQueue;
});

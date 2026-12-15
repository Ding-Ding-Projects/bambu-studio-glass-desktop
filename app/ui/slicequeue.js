// One engine runs one job at a time. All inputs are copied before queuing and belong to one document revision.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const t = window.BsgTabText;
  const $ = (id) => document.getElementById(id);
  window.BsgSliceQueue = function ({ ui, api, input, apply, failed, invalidate }) {
    const completed = new Map();
    const here = (job) => ui.sessions.current() === job.owner.id;
    const valid = (job) => !job.cancelled && ui.sessions.valid(job.owner);
    function updateButton() {
      if (document.body.classList.contains('g-busy')) return;
      const label = $('btn-slice-label');
      const blocker = queue.blocker;
      const normal = ui.destinations ? BsgDest.sliceLabel(ui.destinations.current()) : t('Slice this plate', '切呢塊板');
      const queued = queue.waiting.find((job) => here(job) && job.kind === 'slice');
      const next = queued ? t('Queued', '已排隊') + ' · #' + (queue.waiting.indexOf(queued) + 1)
        : blocker ? t('Queue slice', '切片排隊') : normal;
      if (label.textContent !== next) label.textContent = next;
      const after = queued ? queue.jobs[queue.waiting.indexOf(queued)] : queue.jobs.at(-1);
      const control = $('btn-slice');
      control.title = after ? t('Runs after ', '排喺呢份工作之後 ') + after.label : normal;
      control.setAttribute?.('aria-label', after ? next + ' · ' + control.title : normal);
      const cancel = $('cancel-waiting-slice');
      if (cancel) cancel.hidden = !queued;
    }
    function consume(job, result, background) {
      if (!valid(job)) return;
      if (!here(job)) {
        completed.set(job.owner.id, { job, result });
        return;
      }
      if (result.ok) {
        if (job.background) ui.preparePanel.sliceStart(result.info.where);
        apply(result, background || job.background || ui.current() !== 'prepare');
      } else {
        ui.preparePanel.sliceFailed();
        failed(result, job);
      }
    }
    function event(type, job, result) {
      if (job.kind !== 'slice') return;
      if (['cancelled', 'stopping', 'resumed'].includes(type)) {
        queue.cancelAll(item => item.slice === job);
      }
      if (type === 'started') {
        if (completed.get(job.owner.id)?.job === job) completed.delete(job.owner.id);
        job.background = !here(job) || ui.current() !== 'prepare';
        if (!job.background) ui.preparePanel.sliceStart(job.where);
      } else if (type === 'done' || type === 'failed') {
        consume(job, result, false);
        // Hosted downloads must identify the exact successful job, even after a retry or reorder.
        if (type === 'done' && result?.ok && valid(job)) {
          if (api.hosted) job.downloadRef = result.source?.path;
          job.exportId = result.data?.exportId;
        }
      } else if (type === 'cancelled' || type === 'stopping' || type === 'resumed') {
        if (completed.get(job.owner.id)?.job === job) completed.delete(job.owner.id);
        if (here(job) && (!queue.running || queue.running === job)) ui.preparePanel.sliceFailed();
      }
    }
    const queue = ui.jobs.create(() => t('Slicing engine', '切片引擎'), event);
    function activate(id) {
      const job = queue.running;
      if (job?.kind === 'slice') {
        job.background = true;
        if (valid(job) && here(job)) ui.preparePanel.sliceStart(job.where);
      }
      const done = completed.get(id);
      if (done) {
        completed.delete(id);
        consume(done.job, done.result, true);
      }
      updateButton();
    }
    function forget(id) {
      completed.delete(id);
      queue.cancelAll((j) => j.owner.id === id);
    }
    function edited(id) {
      forget(id);
      invalidate();
      updateButton();
    }
    function submit(task) {
      return queue.submit({ ...task, notify: true, failure: t('Slicing did not finish.', '切片未完成。') });
    }
    function slice(override) {
      if (ui.sessions.busy()) {
        return ui.sessions.runExclusive(() => true, t('Slice after import', '匯入後切片')).then((ok) => ok && slice(override));
      }
      const owner = ui.sessions.owner();
      if (queue.waiting.some((j) => j.owner.id === owner.id && j.kind === 'slice')) {
        ui.jobs.open();
        return Promise.resolve({ ok: false, queued: true });
      }
      const where = ui.destinations?.target(typeof override === 'string' ? override : undefined) || null;
      let request;
      try { request = input(where); }
      catch (err) { ui.toast(err.message, { error: true }); return Promise.resolve({ ok: false, error: err.message }); }
      return submit({
        kind: 'slice', owner, where, label: t('Slice', '切片') + ' · ' + owner.label + ' · ' + (where?.label || t('Local', '本機')),
        stop: where && where.kind !== 'local' ? () => api.destinations.cancel().catch(() => ui.toast(t('The engine is still stopping.', '引擎仍在停止中。'), { tone: 'warn' })) : null,
        run: (job) => BsgSliceJob.execute(api, request, () => valid(job)),
      });
    }
    async function estimate(choices, onStep) {
      const owner = ui.sessions.owner();
      let requests;
      try {
        requests = await Promise.all(choices.map((choice) => input(null, { choice })));
      } catch (err) { return { ok: false, error: err.message }; }
      if (!ui.sessions.valid(owner)) return { ok: false, cancelled: true };
      return submit({ kind: 'estimate', owner, label: t('Compare presets', '比較預設') + ' · ' + owner.label,
        async run(job) {
          let result;
          for (const request of requests) {
            if (!valid(job)) return { ok: false, cancelled: true };
            onStep?.(request.opts.estimate);
            result = await BsgSliceJob.execute(api, request, () => valid(job));
            if (!result.ok) return result;
            onStep?.(request.opts.estimate, result);
          }
          return result;
        },
      });
    }
    $('cancel-waiting-slice')?.addEventListener?.('click', () => {
      const waiting = queue.waiting.find((job) => here(job) && job.kind === 'slice');
      if (waiting) queue.cancel(waiting);
    });
    // This queue entry has no filesystem authority. It only offers a review action
    // when the exact successful preview is still selected in the originating tab.
    function exportTarget() {
      const owned = queue.jobs.filter(job => here(job) && valid(job));
      return owned.find(job => job.kind === 'export-review') || owned.find(job => job.kind === 'slice');
    }
    function queueExport(target, getPreviewId, ready) {
      if (api.hosted || !target || target !== exportTarget()) return false;
      if (target.kind === 'export-review') return queue.cancel(target);
      const owner = target.owner;
      const selected = ui.previewSelection();
      const current = () => selected() && here(target) && valid(target) && !!target.exportId && getPreviewId() === target.exportId;
      queue.submit({
        kind: 'export-review', owner, slice: target, label: t('Review G-code export', '核對 G-code 匯出') + ' · ' + target.label,
        run: job => {
          if (job.cancelled || !current()) return { ok: false, cancelled: true };
          return { ok: true };
        }
      }).then(result => {
        if (result?.ok && current()) ready(target.exportId, current);
      });
      return true;
    }
    if (!api.hosted) document.addEventListener?.('bsg:project-switch', () => {
      queue.cancelAll(job => job.kind === 'export-review');
    });
    return { queue, slice, estimate, activate, forget, edited, updateButton, exportTarget, queueExport,
      owns: (id) => queue.jobs.some((j) => j.owner.id === id),
      cancelActive: () => queue.cancel(queue.running),
      isEstimating: () => queue.running?.kind === 'estimate' && here(queue.running),
    };
  };
})();

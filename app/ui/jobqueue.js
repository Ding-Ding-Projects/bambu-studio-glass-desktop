// Queue controls are shared by the editor and the slicing engine. They can run independently.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const { el, icon } = Kit;
  const t = window.BsgTabText;
  window.BsgJobCenter = function (ui) {
    const queues = [];
    const name = () => t('Job queue', '工作佇列');
    let list = null;
    const button = (label, glyph, onclick, disabled = false) =>
      el('button', { type: 'button', class: 'g-btn is-tonal', disabled, onclick }, icon(glyph, 16), label);
    function cancel(queue, job) {
      if (queue.running === job && !job.stop) {
        ui.toast(t('This engine cannot stop midway. Its result will be discarded before the next job starts.',
          '呢個引擎唔可以中途停止。下一份工作開始前會棄用今次結果。'), { tone: 'warn' });
      }
      queue.cancel(job);
    }
    const chip = el('button', { type: 'button', class: 'g-btn is-text g-jobs-chip', id: 'job-queue', onclick: open });
    const files = document.getElementById('file-tabs');
    const strip = el('div', { class: 'g-project-strip' });
    files.before(strip);
    strip.append(files, chip);
    const all = () => queues.flatMap((q) => q.jobs);
    function draw() {
      const jobs = all();
      chip.hidden = !jobs.length;
      const summary = name() + ' · ' + jobs.length;
      chip.replaceChildren(icon('clock', 16), el('span', { text: summary }));
      chip.title = jobs.map((j) => j.label).join('\n');
      chip.setAttribute('aria-label', summary + ' ' + chip.title);
      ui.sliceQueue?.updateButton();
      document.dispatchEvent(new CustomEvent('bsg:job-queue'));
      if (!list) return;
      const focus = [...list.querySelectorAll('button')].indexOf(document.activeElement);
      list.replaceChildren();
      for (const queue of queues) {
        if (!queue.jobs.length) continue;
        list.append(el('h3', { text: queue.name() }));
        queue.jobs.forEach((job, index, order) => {
          const active = job === queue.running, halted = job === queue.failed;
          const status = halted ? t('Paused', '已暫停') + ' · ' + job.error
            : active ? job.cancelled ? t('Stopping', '停止中') : t('Running', '進行中')
              : index === 0 ? t('Starting', '即將開始')
                : '#' + index + ' · ' + t('Runs after ', '排喺呢份工作之後 ') + order[index - 1].label;
          const when = window.BsgTime.clock(job.queuedAt, true);
          const controls = el('div', { class: 'g-job-actions' });
          if (halted) {
            controls.append(button(t('Try again', '再試'), 'refresh', () => queue.retry(job)));
            if (queue.waiting.length) controls.append(button(t('Run now', '立即執行'), 'arrow', async () => {
              const next = queue.waiting[0];
              if (await Kit.confirm({ title: t('Skip the failed job?', '跳過失敗嘅工作？'), body: next.label,
                confirmLabel: t('Run now', '立即執行') }) && next === queue.waiting[0]) queue.resume(job);
            }));
          } else if (!active) {
            controls.append(button(t('Earlier', '提前'), 'arrow', () => queue.move(job, -1), index === 1),
              button(t('Later', '移後'), 'chev', () => queue.move(job, 1), index === order.length - 1));
          }
          if (!active || job.interruptible !== false) controls.append(button(t('Cancel', '取消'), 'x', () => cancel(queue, job), job.cancelled));
          else controls.append(el('span', { class: 'g-cap', text: t('Finishing an editor change safely.', '正在安全完成編輯。') }));
          list.append(el('section', { class: 'g-card g-job-line' },
            el('strong', { text: job.label }), el('span', { text: status }), el('time', { class: 'g-cap', text: t('Queued ', '加入時間 ') + when }), controls));
        });
      }
      if (!jobs.length) list.append(el('p', { text: t('No jobs in the queue.', '佇列冇工作。') }));
      else list.append(button(t('Cancel all', '全部取消'), 'stop', () => queues.forEach((q) => q.cancelAll())));
      if (focus >= 0) (list.querySelectorAll('button')[focus] || list).focus();
    }
    async function open() {
      if (list) return;
      list = el('div', { class: 'g-job-list', tabindex: '-1', 'aria-live': 'polite' });
      draw();
      await Kit.dialog({ title: name(), body: [
        el('p', { class: 'g-cap', text: t('These jobs use open files. Closing or reloading this window clears the queue.',
          '工作需要已開啟嘅檔案。關閉或者重新載入視窗會清空佇列。') }), list,
      ], actions: [{ label: t('Close', '關閉') }] });
      list = null;
    }
    function create(label, listener) {
      const queue = new BsgJobQueue((event, job, result) => {
        listener?.(event, job, result);
        draw();
        if (event === 'queued' || event === 'failed' || event === 'cancelled' || job.wasQueued || job.notify) {
          const text = { queued: t('Queued', '已排隊'), started: t('Started', '已開始'), done: t('Finished', '已完成'),
            failed: t('Paused', '已暫停'), cancelled: t('Cancelled', '已取消') }[event];
          if (!text) return;
          const place = event === 'queued' ? ' · #' + queue.waiting.length + ' · ' + t('Runs after ', '排喺呢份工作之後 ') + queue.jobs.at(-2).label : '';
          const outcome = event === 'done' && job.kind === 'desktop-gcode'
            ? t('Download requested. Check your browser’s downloads.', '已要求下載。請查看瀏覽器嘅下載記錄。') : text;
          const message = outcome + ' · ' + job.label + place + (event === 'failed' ? ' · ' + job.error : '');
          const notice = ui.toast(message, {
            error: event === 'failed', action: { label: name(), run: open, icon: 'clock' },
          });
          if (job.kind === 'slice' || job.kind === 'desktop-gcode') {
            ui.transferNotice?.(job.owner, job.kind, event, message, notice);
          }
          if (event === 'queued') job.wasQueued = true;
        }
      });
      queue.name = label;
      queues.push(queue);
      return queue;
    }
    ui.addCommand({ label: name, run: open });
    ui.onPrefs(draw);
    draw();
    return { create, open, draw, all, queues: () => queues.slice(), editor: create(() => t('File operations', '檔案操作')) };
  };
})();

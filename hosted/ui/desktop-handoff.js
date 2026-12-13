// Hosted workspaces only. File exports stay on the authenticated host.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const { bsg: api, bsgUi: ui, Kit } = window;
  if (!api?.hosted || !ui || !Kit) return;
  const { el, icon } = Kit;
  const releases = 'https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/releases';
  const t = (en, zh) => {
    const mode = ui.wording?.mode();
    return mode === 'both' ? en + ' / ' + zh : mode === 'yue' ? zh : en;
  };
  const title = () => t('Continue on desktop', '轉用桌面版繼續');
  let pending = false, panelId = 0;
  const downloadKind = 'desktop-gcode';
  const queue = ui.sliceQueue?.queue;
  const owns = (job, owner) => job.owner.id === owner.id && job.owner.revision === owner.revision && job.owner.plate === owner.plate;
  const cancelled = () => ({ ok: false, cancelled: true });

  // Kit already recorded these in Notifications and the event log. Move only
  // this project's transfer notices into the panel, including a still-visible
  // slice notice from before the panel opened. Other toasts keep their lifetime.
  const notices = [];
  const panels = new Map();
  ui.transferNotice = (owner, kind, event, message, toast) => {
    if (!owner || !['slice', downloadKind, 'layout'].includes(kind)) return;
    const entry = { id: owner.id, kind, event, message, toast };
    notices.unshift(entry);
    if (notices.length > 40) notices.pop();
    for (const [section, receive] of panels) {
      if (section.isConnected) receive(entry);
      else panels.delete(section);
    }
  };
  document.addEventListener('bsg:project-close', ({ detail }) => {
    for (let i = notices.length - 1; i >= 0; i--) if (notices[i].id === detail) notices.splice(i, 1);
  });
  // Switches invalidate the request even if the person returns to the same tab before the response.
  document.addEventListener('bsg:project-switch', () => queue?.cancelAll(job => job.kind === downloadKind));
  function enqueue(slice, owner) {
    const file = ui.gcodePath();
    const id = ui.gcodeExportId();
    const immediate = ui.previewCurrent(owner, file, id);
    return queue.submit({
      kind: downloadKind, owner, slice, notify: true,
      label: t('Download G-code', '下載 G-code') + ' · ' + (slice?.label || owner.label),
      failure: t('Download unavailable. Retry or cancel the download.', '未能下載，請再試或取消下載。'),
      async run(job) {
        const ref = slice ? slice.downloadRef : file;
        const exportId = slice ? slice.exportId : id;
        const preview = slice ? ui.previewCurrent(owner, ref, exportId) : immediate;
        const current = () => !job.cancelled && (!slice || (!slice.cancelled && owns(slice, owner))) && preview();
        // If the predecessor was skipped or moved behind us, do not use an older file.
        if (!ref || !current()) return cancelled();
        const result = await api.exportGcode(ref, exportId, current);
        if (result?.code === 'changed' || result?.code === 'expired') {
          ui.toast(t('The preview changed. Open the file or slice again.', '預覽有變。請重新開啟檔案或再切片。'), { error: true });
          return cancelled();
        }
        if (!current() || result?.stale || result?.canceled || result?.cancelled) return cancelled();
        return result?.ok && result.path === ref ? result : { ok: false, error: job.failure };
      }
    });
  }
  // Both Preview and the handoff panel submit to the same serial queue.
  // Do not bind the active preview to a slice which has not finished yet.
  ui.queuePreviewDownload = () => {
    const owner = ui.sessions.owner();
    const existing = queue.jobs.find(job => job.kind === downloadKind && owns(job, owner));
    if (existing) return ui.jobs.open();
    return enqueue(null, owner);
  };
  function panel() {
    const prefix = 'dh-' + (++panelId);
    let offered = null;
    const status = el('p', { class: 'dh-status', role: 'status', 'aria-live': 'polite' });
    const attention = el('p', { class: 'dh-attention', role: 'alert' });
    const log = el('ol', { class: 'dh-log', tabindex: '0', 'aria-label': t('Transfer history', '轉移記錄') });
    const history = el('details', { class: 'dh-history', hidden: true },
      el('summary', { text: t('Transfer history', '轉移記錄') }), log);
    const jobs = el('button', { class: 'g-btn is-text', type: 'button', onclick: () => {
      // Leave this modal before opening the queue so only one keyboard trap is active.
      const close = section.closest('.g-dialog')?.querySelector(':scope > .g-dialog-actions > button:only-child');
      close?.click(); ui.jobs.open();
    } }, icon('clock', 18), t('Job queue', '工作佇列'));
    const name = el('strong', { dataset: { noWords: '' } });
    const layoutHint = el('p', { class: 'g-cap', id: prefix + '-layout-hint' });
    const codeHint = el('p', { class: 'g-cap', id: prefix + '-code-hint', 'aria-live': 'polite' });
    const download = (kind, label) => el('button', {
      type: 'button', class: 'g-btn is-tonal', 'aria-describedby': prefix + '-' + kind + '-hint',
      onclick: () => run(kind)
    }, icon('download', 18), el('span', { text: label }));
    const layout = download('layout', t('Download 3MF layout', '下載 3MF 排版'));
    const code = download('code', t('Download G-code', '下載 G-code'));
    const retryLabel = el('span');
    const retry = el('button', { type: 'button', class: 'g-btn is-tonal dh-retry', hidden: true,
      onclick: () => {
        const failed = queue?.failed;
        if (failed && (failed === offered || failed === offered?.slice) && !failed.cancelled &&
          owns(failed, ui.sessions.owner())) queue.retry(failed);
        sync();
      } }, icon('refresh', 18), retryLabel);
    const section = el('section', { class: 'dh-panel', 'aria-label': title() },
      el('h3', { text: t('Take a copy of your work', '下載工作副本') }),
      name,
      el('div', { class: 'dh-export' }, layout, layoutHint),
      el('div', { class: 'dh-export' }, code, codeHint, retry),
      status, attention,
      el('div', { class: 'dh-activity' }, history, jobs),
      el('h3', { text: t('On your computer', '喺電腦上繼續') }),
      el('p', { text: t('Open Bambu Studio Glass on Windows. Open the 3MF as a project and review the plates in Prepare. Check the local presets before slicing. A G-code file opens in Preview and cannot restore an editable layout.',
        '喺 Windows 開啟 Bambu Studio Glass。用專案方式開啟 3MF，再喺「準備」核對打印板同本機預設，然後先切片。G-code 只可以喺「預覽」檢視，唔可以還原可編輯嘅排版。') }),
      el('p', { text: t('For Bambu sign-in, open Device → More → Bambu account on desktop. Review the network plug-in terms there. Your hosted session and device access codes do not transfer.',
        '要登入 Bambu，請喺桌面版開啟「裝置」→「更多」→「Bambu 帳戶」，再閱讀網絡插件條款。主機登入狀態同裝置存取碼唔會轉移。') }),
      el('a', { class: 'g-btn is-tonal', href: releases, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' },
        icon('globe', 18), el('span', { text: t('Get Glass for Windows ↗', '下載 Windows 版 Glass ↗') })),
      el('p', { class: 'g-cap', text: t('The official releases page opens in a new tab. Choose the installer or portable desktop build. Verify the checksum before opening it.',
        '官方版本頁面會喺新分頁開啟。揀安裝程式或免安裝桌面版，開啟前請核對校驗碼。') }));
    function receive(entry) {
      const id = ui.sessions.current();
      if (entry && entry.id !== id) return;
      const recent = notices.filter(n => n.id === id);
      for (const n of recent) {
        n.toast?.remove();
        n.toast = null;
      }
      if (!recent.length) {
        status.textContent = attention.textContent = '';
        history.hidden = true;
        log.replaceChildren();
        return;
      }
      history.hidden = false;
      log.replaceChildren(...recent.map(n => el('li', { text: n.message })));
      const latest = recent[0];
      const alert = recent.find(n => ['failed', 'cancelled', 'stale'].includes(n.event) &&
        recent.find(other => other.kind === n.kind) === n);
      status.textContent = latest === alert ? '' : latest.message;
      const warning = alert?.message || '';
      if (attention.textContent !== warning) attention.textContent = warning;
    }
    receive();
    panels.set(section, receive);
    let shownOwner = ui.sessions.current();
    function sync() {
      const owner = ui.sessions.owner();
      if (owner.id !== shownOwner) {
        shownOwner = owner.id;
        receive();
      }
      const busy = pending || ui.sessions.busy();
      const jobs = queue?.jobs || [];
      const queued = jobs.find(job => job.kind === downloadKind && owns(job, owner));
      const slice = jobs.find(job => job.kind === 'slice' && owns(job, owner));
      offered = queued || slice || null;
      const paused = !!offered && !!queue.failed && (offered === queue.failed || offered.slice === queue.failed);
      retry.hidden = !paused;
      const saving = document.getElementById('btn-save-project-copy')?.getAttribute('aria-busy') === 'true';
      const hasLayout = ui.plate.total() > 0;
      const hasCode = !!ui.gcodePath() && !!ui.gcodeExportId();
      const wait = pending || saving ? t('A download is being prepared.', '準備緊下載。')
        : t('Finish the current layout edit or import first.', '請先完成目前嘅排版修改或匯入。');
      const set = (n, text) => { if (n.textContent !== text) n.textContent = text; };
      set(name, owner.label);
      if (paused) set(retryLabel, queue.failed.kind === 'slice' ? t('Retry slice', '重新切片') : t('Retry download', '重新下載'));
      layout.disabled = !!(busy || saving || !hasLayout);
      code.disabled = queued ? queued.cancelled : !!(busy || slice?.cancelled || (!slice && !hasCode));
      set(code.children[1], queued ? t('Cancel G-code download', '取消下載 G-code')
        : slice || queue?.blocker ? t('Queue G-code download', '將 G-code 下載加入佇列') : t('Download G-code', '下載 G-code'));
      set(layoutHint, busy || saving ? wait : !hasLayout ? t('Add a model in Prepare first.', '請先喺「準備」加入模型。')
        : t('Saves the current plates as a copy. Undo history stays here.', '將目前嘅打印板儲存為副本，復原記錄只會留喺呢度。'));
      if (offered) {
        const i = jobs.indexOf(offered);
        const place = paused ? t('Paused', '已暫停') : offered.cancelled ? t('Stopping', '停止中')
          : i === 0 ? t('Running', '進行中') : '#' + i + ' · ' + t('After ', '排喺呢份工作之後 ') + jobs[i - 1].label;
        set(codeHint, place + ' · ' + offered.label + (paused ? ' · ' + queue.failed.error : ''));
        return;
      }
      set(codeHint, busy ? wait : !hasCode ? t('Slice a plate or open a G-code file first.', '請先切片或者開啟 G-code 檔案。')
        : ui.gcodeFrom() === 'file' ? t('Exports the G-code file you opened.', '匯出已開啟嘅 G-code 檔案。')
          : t('Exports the current slice. Check the printer and material before use.', '匯出目前切片。使用前請核對打印機同物料。'));
    }
    async function run(kind) {
      const isLayout = kind === 'layout';
      const clicked = offered;
      sync();
      if ((isLayout ? layout : code).disabled || (!isLayout && clicked !== offered)) return;
      const owner = ui.sessions.owner();
      if (!isLayout && offered) {
        status.textContent = '';
        if (offered.kind === downloadKind) queue.cancel(offered);
        else enqueue(offered, owner);
        sync();
        return;
      }
      if (!isLayout) {
        ui.queuePreviewDownload();
        sync();
        return;
      }
      const current = () => owner.id === ui.sessions.current() && ui.sessions.valid(owner);
      pending = true;
      status.textContent = t('Preparing your download…', '準備緊下載…');
      sync();
      let result;
      try {
        result = await ui.plate.saveProjectCopy();
      } catch { result = null; }
      finally { pending = false; }
      let message;
      if (result?.cancelled || result?.canceled) message = t('Download cancelled.', '已取消下載。');
      else if (result?.busy) message = t('Another copy is being prepared. Try again shortly.', '準備緊另一份副本，請稍後再試。');
      else if (result?.stale && !result.ok) message = t('The active project or slice changed. Download again.', '目前嘅專案或切片有變，請重新下載。');
      else if (!result?.ok || !result.path) message = t('Could not prepare the file. Check the project and your connection.', '準備唔到檔案，請檢查專案同網絡。');
      else if (result.stale || !current()) message = t('The download uses the earlier version. Download again for the latest changes.', '下載嘅係之前嘅版本。要最新修改，請重新下載。');
      else message = t('Download requested. Check your browser’s downloads.', '已要求下載。請查看瀏覽器嘅下載記錄。');
      // A queued slice can finish while a layout copy is being written.
      // Preserve its actionable outcome separately from the latest transfer.
      if (result?.busy || !result) {
        const event = result?.cancelled || result?.canceled ? 'cancelled' : result?.ok ? 'done' : 'failed';
        const toast = section.isConnected ? null : ui.toast(message, { error: event === 'failed' });
        ui.transferNotice(owner, 'layout', event, message, toast);
      }
      sync();
      if (attention.textContent !== message) status.textContent = message;
    }
    sync();
    document.addEventListener('bsg:job-queue', sync);
    // Editor availability also changes independently of the engine queue.
    const timer = setInterval(() => {
      if (!section.isConnected) {
        panels.delete(section);
        document.removeEventListener('bsg:job-queue', sync);
        clearInterval(timer);
      } else sync();
    }, 600);
    return section;
  }

  const card = document.getElementById('cloud-card');
  const label = el('span', { text: title() });
  let expanded = null;
  const toggle = el('button', { id: 'continue-on-desktop', class: 'g-btn is-tonal', type: 'button',
    'aria-expanded': 'false', onclick: () => {
      if (expanded) { collapse(); return; }
      expanded = panel();
      card.append(expanded);
      toggle.setAttribute('aria-expanded', 'true');
      expanded.scrollIntoView({ block: 'nearest' });
    } }, icon('arrow', 18), label);
  function collapse() {
    expanded?.remove();
    expanded = null;
    toggle.setAttribute('aria-expanded', 'false');
  }
  card.querySelector('.g-ctl').append(toggle);
  new MutationObserver(() => {
    if (card.closest('[hidden]')) collapse();
  }).observe(document.getElementById('dv-hold'), { childList: true });
  new MutationObserver(() => { label.textContent = title(); }).observe(document.body, { attributes: true, attributeFilter: ['data-lang'] });
  ui.addCommand({ label: title, run: () => Kit.dialog({
    title: title(), body: panel(), actions: [{ label: t('Close', '關閉'), value: null }]
  }) });
})();

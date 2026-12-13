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
  let pending = false;
  function panel() {
    const status = el('p', { class: 'dh-status', role: 'status', 'aria-live': 'polite' });
    const name = el('strong', { dataset: { noWords: '' } });
    const layoutHint = el('p', { class: 'g-cap', id: 'dh-layout-hint' });
    const codeHint = el('p', { class: 'g-cap', id: 'dh-code-hint' });
    const download = (kind, label) => el('button', {
      type: 'button', class: 'g-btn is-tonal', 'aria-describedby': 'dh-' + kind + '-hint',
      onclick: () => run(kind)
    }, icon('download', 18), el('span', { text: label }));
    const layout = download('layout', t('Download 3MF layout', '下載 3MF 排版'));
    const code = download('code', t('Download G-code', '下載 G-code'));
    const section = el('section', { class: 'dh-panel', 'aria-label': title() },
      el('h3', { text: t('Take a copy of your work', '下載工作副本') }),
      name,
      el('div', { class: 'dh-export' }, layout, layoutHint),
      el('div', { class: 'dh-export' }, code, codeHint),
      status,
      el('h3', { text: t('On your computer', '喺電腦上繼續') }),
      el('p', { text: t('Open Bambu Studio Glass on Windows. Open the 3MF as a project and review the plates in Prepare. Check the local presets before slicing. A G-code file opens in Preview and cannot restore an editable layout.',
        '喺 Windows 開啟 Bambu Studio Glass。用專案方式開啟 3MF，再喺「準備」核對打印板同本機預設，然後先切片。G-code 只可以喺「預覽」檢視，唔可以還原可編輯嘅排版。') }),
      el('p', { text: t('For Bambu sign-in, open Device → More → Bambu account on desktop. Review the network plug-in terms there. Your hosted session and device access codes do not transfer.',
        '要登入 Bambu，請喺桌面版開啟「裝置」→「更多」→「Bambu 帳戶」，再閱讀網絡插件條款。主機登入狀態同裝置存取碼唔會轉移。') }),
      el('a', { class: 'g-btn is-tonal', href: releases, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' },
        icon('globe', 18), el('span', { text: t('Get Glass for Windows ↗', '下載 Windows 版 Glass ↗') })),
      el('p', { class: 'g-cap', text: t('The official releases page opens in a new tab. Choose the installer or portable desktop build. Verify the checksum before opening it.',
        '官方版本頁面會喺新分頁開啟。揀安裝程式或免安裝桌面版，開啟前請核對校驗碼。') }));
    function sync() {
      const owner = ui.sessions.owner();
      const busy = pending || ui.sessions.busy() || ui.sliceQueue?.owns(owner.id);
      const saving = document.getElementById('btn-save-project-copy')?.getAttribute('aria-busy') === 'true';
      const hasLayout = ui.plate.total() > 0;
      const hasCode = !!ui.gcodePath();
      const wait = t('Wait for the active operation to finish.', '請等目前嘅工作完成。');
      const set = (n, text) => { if (n.textContent !== text) n.textContent = text; };
      set(name, owner.label);
      layout.disabled = !!(busy || saving || !hasLayout);
      code.disabled = !!(busy || !hasCode);
      set(layoutHint, busy || saving ? wait : !hasLayout ? t('Add a model in Prepare first.', '請先喺「準備」加入模型。')
        : t('Saves the current plates as a copy. Undo history stays here.', '將目前嘅打印板儲存為副本，復原記錄只會留喺呢度。'));
      set(codeHint, busy ? wait : !hasCode ? t('Slice a plate or open a G-code file first.', '請先切片或者開啟 G-code 檔案。')
        : ui.gcodeFrom() === 'file' ? t('Exports the G-code file you opened.', '匯出已開啟嘅 G-code 檔案。')
          : t('Exports the current slice. Check the printer and material before use.', '匯出目前切片。使用前請核對打印機同物料。'));
    }
    async function run(kind) {
      const isLayout = kind === 'layout';
      sync();
      if (pending || (isLayout ? layout : code).disabled) return;
      const owner = ui.sessions.owner();
      const ref = ui.gcodePath();
      const current = () => owner.id === ui.sessions.current() && ui.sessions.valid(owner) && (isLayout || ui.gcodePath() === ref);
      pending = true;
      status.textContent = t('Preparing your download…', '準備緊下載…');
      sync();
      let result;
      try {
        result = isLayout ? await ui.plate.saveProjectCopy() : await api.exportGcode(ref, current);
      } catch { result = null; }
      finally { pending = false; }
      let message;
      if (result?.cancelled || result?.canceled) message = t('Download cancelled.', '已取消下載。');
      else if (result?.busy) message = t('Another copy is being prepared. Try again shortly.', '準備緊另一份副本，請稍後再試。');
      else if (result?.stale && !result.ok) message = t('The active project or slice changed. Download again.', '目前嘅專案或切片有變，請重新下載。');
      else if (!result?.ok || !result.path) message = t('Could not prepare the file. Check the project and your connection.', '準備唔到檔案，請檢查專案同網絡。');
      else if (result.stale || !current()) message = t('The download uses the earlier version. Download again for the latest changes.', '下載嘅係之前嘅版本。要最新修改，請重新下載。');
      else message = t('Download requested. Check your browser’s downloads.', '已要求下載。請查看瀏覽器嘅下載記錄。');
      status.textContent = message;
      if (!section.isConnected) ui.toast(message);
      sync();
    }
    sync();
    // While open, keep availability current when a queued job finishes in another workspace.
    const timer = setInterval(() => {
      if (!section.isConnected) clearInterval(timer);
      else sync();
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

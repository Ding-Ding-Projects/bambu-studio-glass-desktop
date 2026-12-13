// The terms for Bambu Lab services, the network plug-in's background download, and the account card.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const api = window.bsg.cloud;
  const ui = window.bsgUi;
  let st = null;
  const listeners = [];

  const PLUGIN_TEXT = { idle: 'Not downloaded.', checking: 'Checking Bambu Lab for the network plug-in.', downloading: 'Downloading the network plug-in in the background.', verifying: 'Checking the plug-in.', ready: 'Network plug-in ready.', error: 'The network plug-in could not be installed.' };

  function desktopNotice() {
    const mode = ui.wording?.mode();
    const en = 'Bambu sign-in needs the network plug-in in Glass desktop. Open the desktop edition and choose Device, then Bambu account. Discover works separately.';
    const zh = '登入 Bambu 要用 Glass 桌面版嘅網絡插件。請開啟桌面版，揀裝置，再揀 Bambu 帳戶。探索功能可獨立使用。';
    return mode === 'yue' ? zh : mode === 'both' ? en + ' / ' + zh : en;
  }

  function pluginText() {
    if (st?.available === false) return desktopNotice();
    if (!st) return 'Checking.';
    const p = st.plugin || {};
    if (!st.termsAccepted) return 'Off until the terms are accepted.';
    return `${p.version ? 'Version ' + p.version + '. ' : ''}${PLUGIN_TEXT[p.state] || ''}${p.error ? ' ' + p.error : ''}`.trim();
  }

  function render() {
    if (!st) return;
    const p = st.plugin || {};
    const btn = $('btn-cloud');
    if (st.available === false) {
      $('cloud-state').textContent = desktopNotice();
      $('btn-cloud-label').textContent = 'Discover';
      btn.disabled = false;
      btn.dataset.action = 'discover';
    } else if (!st.termsAccepted) {
      $('cloud-state').textContent = 'Bambu Lab services are off. Agree to the terms to use your Bambu account.';
      $('btn-cloud-label').textContent = 'Review terms'; btn.disabled = false; btn.dataset.action = 'terms';
    } else if (st.account && st.account.signedIn) {
      $('cloud-state').textContent = `Signed in${st.account.name ? ' as ' + st.account.name : ''}.`;
      $('btn-cloud-label').textContent = 'Sign out'; btn.disabled = false; btn.dataset.action = 'signout';
    } else if (p.state === 'ready') {
      $('cloud-state').textContent = 'Sign in to see your cloud printers.';
      $('btn-cloud-label').textContent = 'Sign in'; btn.disabled = false; btn.dataset.action = 'signin';
    } else if (p.state === 'error') {
      $('cloud-state').textContent = p.error || PLUGIN_TEXT.error;
      $('btn-cloud-label').textContent = 'Try again'; btn.disabled = false; btn.dataset.action = 'download';
    } else if (!st.autoPlugin && !p.version) {
      $('cloud-state').textContent = 'Automatic download is off.';
      $('btn-cloud-label').textContent = 'Download plug-in'; btn.disabled = false; btn.dataset.action = 'download';
    } else {
      $('cloud-state').textContent = PLUGIN_TEXT[p.state] || PLUGIN_TEXT.checking;
      $('btn-cloud-label').textContent = 'Sign in'; btn.disabled = true; btn.dataset.action = '';
    }
    for (const fn of listeners) fn(st);
  }

  let before = null;
  let reviewClose = null;
  function reviewTerms() {
    if (window.bsg.hosted || !st || st.available === false || !$('terms').hidden) return;
    const mode = ui.wording?.mode();
    const label = mode === 'both' ? 'Close without changes / 保持原設定並關閉'
      : mode === 'yue' ? '保持原設定並關閉' : 'Close without changes';
    reviewClose = window.Kit.el('button', {
      id: 'terms-review-close', type: 'button', class: 'g-btn is-tonal',
      onclick: () => showTerms(false)
    }, window.Kit.icon('x', 18), label);
    $('terms-decline').before(reviewClose);
    $('terms').classList.add('dc-terms-review');
    showTerms(true);
  }
  function showTerms(on) {
    if (on && st?.available === false) { ui.toast(desktopNotice()); return; }
    if (on) before = document.activeElement;
    $('terms').hidden = !on;
    // Reviewing from Discover starts on the neutral action. Keep the original choices intact.
    if (on && reviewClose) { reviewClose.focus(); return; }
    if (!on && reviewClose) {
      reviewClose.remove();
      reviewClose = null;
      $('terms').classList.remove('dc-terms-review');
    }
    if (on) $('terms-decline').focus(); else if (before && before.focus) before.focus();
  }
  const reload = async () => { st = await api.state(); render(); return st; };

  $('terms-accept').addEventListener('click', async () => { await api.acceptTerms(); showTerms(false); await reload(); });
  $('terms-decline').addEventListener('click', async () => { await api.declineTerms(); showTerms(false); await reload(); });
  $('terms').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && reviewClose) {
      e.preventDefault();
      e.stopPropagation();
      showTerms(false);
      return;
    }
    if (e.key === 'Escape' && st && (st.termsAccepted || st.termsDeclined)) showTerms(false);
    if (e.key === 'Tab') {
      const f = [...$('terms').querySelectorAll('a[href], button')];
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  $('btn-cloud').addEventListener('click', async () => {
    const a = $('btn-cloud').dataset.action;
    if (a === 'discover') ui.showWorkspace('discover');
    else if (a === 'terms') showTerms(true);
    else if (a === 'download') await api.downloadNow();
    else if (a === 'signin') { const r = await api.signIn(); if (!r.ok) ui.problems.report('signin-failed', { error: r.error }); else ui.problems.resolve('signin-failed'); }
    else if (a === 'signout') { st.account = await api.signOut(); render(); }
  });

  api.onPlugin((p) => {
    const was = st && st.plugin;
    if (st) st.plugin = p;
    render();
    // Non-blocking notices only; nothing here waits for a click.
    if (p.state === 'ready' && p.justInstalled && (!was || was.state !== 'ready')) ui.toast(`Bambu network plug-in ${p.version} installed.`);
    if (p.state === 'ready') ui.problems.resolve('plugin-failed');
    if (p.state === 'error' && (!was || was.state !== 'error')) ui.problems.report('plugin-failed', { error: p.error });
  });
  api.onAccount((a) => { if (st) st.account = a; if (a && a.signedIn) ui.problems.resolve('signin-failed'); render(); });
  api.onError((m) => ui.toast(m, { error: true }));

  // Shared with Preferences and Home.
  ui.cloud = {
    state: () => st,
    pluginText,
    showTerms: () => showTerms(true),
    reviewTerms,
    onChange: (fn) => listeners.push(fn),
    reload,
    decline: async () => { await api.declineTerms(); await reload(); },
    setAuto: async (on) => { await api.setAuto(on); await reload(); },
    setRegion: async (region, { quiet = false } = {}) => { await api.setRegion(region); await reload(); if (!quiet) ui.toast('The region applies the next time the plug-in starts.'); },
  };

  // First start decides when these terms are shown; see firststart.js.
  ui.cloud.ready = reload();
})();

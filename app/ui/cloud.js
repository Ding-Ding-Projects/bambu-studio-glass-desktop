// First-start terms, the Bambu network plugin's background download, and the account card.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const api = window.bsg.cloud;
  const ui = window.bsgUi;
  let st = null;

  const PLUGIN_TEXT = { idle: 'Not downloaded.', checking: 'Checking Bambu Lab for the network plugin.', downloading: 'Downloading the network plugin in the background.', verifying: 'Checking the plugin.', ready: 'Network plugin ready.', error: 'The network plugin could not be installed.' };

  function render() {
    if (!st) return;
    const p = st.plugin || {};
    $('set-autoplugin').checked = st.autoPlugin;
    $('set-region').value = st.region;
    $('plugin-info').textContent = `Bambu network plugin: ${p.version ? 'version ' + p.version + '. ' : ''}${PLUGIN_TEXT[p.state] || ''}${p.error ? ' ' + p.error : ''}`;
    const btn = $('btn-cloud');
    if (!st.termsAccepted) {
      $('cloud-state').textContent = 'Bambu Lab services are off. Agree to the terms to use your Bambu account.';
      btn.textContent = 'Review terms'; btn.disabled = false; btn.dataset.action = 'terms';
    } else if (st.account && st.account.signedIn) {
      $('cloud-state').textContent = `Signed in${st.account.name ? ' as ' + st.account.name : ''}.`;
      btn.textContent = 'Sign out'; btn.disabled = false; btn.dataset.action = 'signout';
    } else if (p.state === 'ready') {
      $('cloud-state').textContent = 'Sign in to see your cloud printers.';
      btn.textContent = 'Sign in'; btn.disabled = false; btn.dataset.action = 'signin';
    } else if (p.state === 'error') {
      $('cloud-state').textContent = p.error || PLUGIN_TEXT.error;
      btn.textContent = 'Try again'; btn.disabled = false; btn.dataset.action = 'download';
    } else if (!st.autoPlugin && !p.version) {
      $('cloud-state').textContent = 'Automatic download is off.';
      btn.textContent = 'Download plugin'; btn.disabled = false; btn.dataset.action = 'download';
    } else {
      $('cloud-state').textContent = PLUGIN_TEXT[p.state] || PLUGIN_TEXT.checking;
      btn.textContent = 'Sign in'; btn.disabled = true; btn.dataset.action = '';
    }
  }

  function showTerms(on) { $('terms').hidden = !on; if (on) $('terms-accept').focus(); }

  $('terms-accept').addEventListener('click', async () => { await api.acceptTerms(); showTerms(false); st = await api.state(); render(); });
  $('terms-decline').addEventListener('click', async () => { await api.declineTerms(); showTerms(false); st = await api.state(); render(); });
  $('set-autoplugin').addEventListener('change', async (e) => { await api.setAuto(e.target.checked); st = await api.state(); render(); });
  $('set-region').addEventListener('change', async (e) => { await api.setRegion(e.target.value); st = await api.state(); render(); ui.toast('The region applies the next time the plugin starts.'); });

  $('btn-cloud').addEventListener('click', async () => {
    const a = $('btn-cloud').dataset.action;
    if (a === 'terms') showTerms(true);
    else if (a === 'download') await api.downloadNow();
    else if (a === 'signin') { const r = await api.signIn(); if (!r.ok) ui.toast(r.error, { error: true }); }
    else if (a === 'signout') { st.account = await api.signOut(); render(); }
  });

  api.onPlugin((p) => {
    const was = st && st.plugin;
    if (st) st.plugin = p;
    render();
    // Non-blocking notices only; nothing here waits for a click.
    if (p.state === 'ready' && p.justInstalled && (!was || was.state !== 'ready')) ui.toast(`Bambu network plugin ${p.version} installed.`);
    if (p.state === 'error' && (!was || was.state !== 'error')) ui.toast(`Bambu network plugin: ${p.error}`, { error: true, ms: 9000 });
  });
  api.onAccount((a) => { if (st) st.account = a; render(); });
  api.onError((m) => ui.toast(m, { error: true }));

  api.state().then((s) => { st = s; render(); if (!s.termsAccepted && !s.termsDeclined) showTerms(true); });
})();

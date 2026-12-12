// Hosted owner approvals. This panel never opens a connection to the destination.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BsgApprovedDevices = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Parse only literal private IPv4 addresses. URL parsing on its own also accepts
  // numeric aliases, credentials and escaped hosts that the owner did not review.
  function privateAddress(value) {
    if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value)) return false;
    const [a, b, c, d] = value.split('.').map(Number);
    return b <= 255 && c <= 255 && d > 0 && d < 255 &&
      (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
  }

  function targetOf(kind, raw) {
    if (typeof raw !== 'string') return null;
    const value = raw.trim();
    if (kind === 'printer') return privateAddress(value) ? value : null;
    if (kind !== 'monitor') return null;
    const match = /^https:\/\/([0-9.]+)(?::([1-9]\d{0,4}))?\/?$/i.exec(value);
    if (!match || !privateAddress(match[1])) return null;
    const port = Number(match[2] || 443);
    return port <= 65535 ? 'https://' + match[1] + ':' + port : null;
  }

  function entriesFor(snapshot) {
    if (!snapshot || snapshot.ok === false || !Array.isArray(snapshot.printers) || !Array.isArray(snapshot.monitors)) return null;
    const rows = [];
    for (const [kind, entries] of [['printer', snapshot.printers], ['monitor', snapshot.monitors]]) {
      for (const entry of entries) {
        const target = targetOf(kind, kind === 'printer' ? entry?.address : entry?.url);
        if (!target) return null;
        rows.push({ kind, target, managed: entry.managed !== false });
      }
    }
    return rows;
  }

  function review(rows, action, kind, value) {
    const target = targetOf(kind, value);
    if (!target) return null;
    const found = rows.find((row) => row.target === target && row.kind === kind);
    if (action === 'save' ? !!found : action !== 'remove' || !found || found.managed) return null;
    return Object.freeze({ action, kind, target });
  }

  const messages = {
    'invalid-target': 'Choose a private address for another device on this network.',
    'approval-required': 'Owner confirmation is required.',
    'managed-target': 'The operator manages this address.',
    'target-busy': 'This destination is in use. Disconnect it and try again.',
    'management-off': 'Only the operator can change this list.',
  };

  function create({ bsg, Kit }, onBusy) {
    if (bsg.hosted !== true) return null;
    const api = bsg.targets;
    const { el, icon } = Kit;
    const button = (id, glyph, text, action, style = 'is-tonal') =>
      el('button', { id, type: 'button', class: 'g-btn ' + style, onclick: action }, icon(glyph, 18), el('span', { text }));
    const exact = (target) => el('code', { dir: 'ltr', 'data-no-words': true, text: target });
    const name = (kind) => kind === 'printer' ? 'Printer' : 'Door monitor';
    let kind = 'printer', rows = [], pending = null, busy = false, canManage = false, request = 0;
    const drafts = { printer: '', monitor: '' };
    let returnTo = null;

    const panel = el('section', { id: 'approved-devices', 'aria-label': 'Approved devices' });
    const body = el('div', { id: 'targets-body', hidden: true });
    const toggle = button('targets-toggle', 'shield', 'Approved devices', () => expand(body.hidden), 'is-text');
    toggle.setAttribute('aria-controls', body.id);
    toggle.setAttribute('aria-expanded', 'false');
    const reload = button('targets-refresh', 'refresh', 'Refresh', load, 'is-text');
    const status = el('p', { class: 'g-cap', role: 'status', 'aria-live': 'polite', tabindex: '-1' });
    const error = el('p', { class: 'g-pf-error', role: 'alert' });
    const list = el('ul', { class: 'g-target-list', 'aria-label': 'Approved destinations' });
    const kindButtons = ['printer', 'monitor'].map((k) =>
      button('target-' + k, k === 'printer' ? 'printer' : 'plug', name(k), () => choose(k), 'is-text'));
    const label = el('label', { for: 'target-address' });
    const input = el('input', { id: 'target-address', class: 'g-field', autocomplete: 'off', spellcheck: 'false',
      maxlength: '48', dir: 'ltr', 'aria-describedby': 'target-hint' });
    const hint = el('p', { id: 'target-hint', class: 'g-cap' });
    const inspect = button('target-review', 'arrow', 'Review address', () => begin('save', kind, input.value, inspect));
    const fields = el('div', { class: 'g-target-fields', hidden: true },
      el('div', { class: 'g-target-kind', role: 'group', 'aria-label': 'Device type' }, ...kindButtons),
      label, el('div', { class: 'g-target-input' }, input, inspect), hint);
    const confirmText = el('strong');
    const address = el('div');
    const consent = el('input', { type: 'checkbox', id: 'target-owner' });
    const cancel = button('target-cancel', 'x', 'Cancel', cancelReview, 'is-text');
    const confirm = button('target-confirm', 'check', 'Confirm approval', apply, 'is-filled');
    const summary = el('div', { id: 'target-summary', hidden: true, role: 'group', 'aria-labelledby': 'target-review-title' },
      confirmText, address,
      el('label', { class: 'g-target-consent' }, consent, el('span', { text: 'As owner, I confirm this change for the exact address shown.' })),
      el('div', { class: 'g-target-actions' }, cancel, confirm));
    confirmText.id = 'target-review-title';
    const help = el('p', { class: 'g-cap', text: 'Approval lets the workspace use this destination. Saving does not connect, send a job or change a saved printer.' });
    const controls = el('div', {}, fields, list);
    body.append(el('div', { class: 'g-target-head' }, help, reload), controls, summary, status, error);
    panel.append(toggle, body);

    function expand(open, focus = true) {
      if (busy) return;
      body.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (!open) { request++; cancelReview(); if (focus) toggle.focus(); return; }
      if (!drafts.printer && panel.closest('.g-dialog')) {
        drafts.printer = targetOf('printer', document.getElementById('pf-host').value) || '';
      }
      choose(kind);
      load();
    }

    function choose(next) {
      kind = next;
      kindButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.id === 'target-' + kind)));
      const printer = kind === 'printer';
      label.textContent = printer ? 'Private printer IPv4 address' : 'HTTPS monitor origin and port';
      input.placeholder = printer ? '192.168.1.40' : 'https://192.168.1.41:8443';
      input.inputMode = printer ? 'decimal' : 'url';
      input.value = drafts[kind];
      hint.textContent = printer ? 'Enter one private IPv4 address without a port.' :
        'Use a private IPv4 address and a trusted HTTPS certificate. The default port is 443.';
      error.textContent = '';
    }
    input.addEventListener('input', () => { drafts[kind] = input.value; error.textContent = ''; });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); inspect.click(); }
    });
    consent.addEventListener('change', () => { confirm.disabled = busy || !consent.checked; });

    function draw(snapshot) {
      const entries = entriesFor(snapshot);
      if (!entries) return false;
      rows = entries;
      canManage = snapshot.canManage === true && typeof api.save === 'function' && typeof api.remove === 'function';
      fields.hidden = !canManage;
      list.replaceChildren();
      rows.forEach((row, i) => {
        const line = el('li', {}, el('div', {}, el('strong', { text: name(row.kind) }), exact(row.target)));
        if (row.managed) line.append(el('span', { class: 'g-cap', text: 'Managed by operator' }));
        else if (canManage) {
          const remove = button('target-remove-' + i, 'trash', 'Remove approval', () => begin('remove', row.kind, row.target, remove), 'is-danger');
          const context = line.querySelector('code');
          context.id = 'target-destination-' + i;
          remove.setAttribute('aria-describedby', context.id);
          line.append(remove);
        }
        list.append(line);
      });
      status.textContent = !canManage ? messages['management-off'] : rows.length ? '' : 'No approved devices yet.';
      return true;
    }

    async function load() {
      if (busy || pending) return;
      const id = ++request;
      fields.hidden = true;
      list.replaceChildren();
      canManage = false;
      reload.disabled = true;
      error.textContent = '';
      if (typeof api?.list !== 'function') {
        status.textContent = 'This host does not support device approvals.';
        return;
      }
      status.textContent = 'Reading approved devices…';
      try {
        const snapshot = await api.list();
        if (id === request && !draw(snapshot)) throw new Error('Unavailable');
      } catch {
        if (id === request) status.textContent = 'Cannot read approved devices. Refresh to try again.';
      } finally {
        if (id === request) reload.disabled = false;
      }
    }

    function begin(action, type, value, source) {
      if (!canManage || pending || busy) return;
      pending = review(rows, action, type, value);
      if (!pending) {
        error.textContent = targetOf(type, value) ? 'This address is already approved.' :
          type === 'printer' ? 'Enter one private IPv4 address without a port.' : 'Enter an HTTPS origin with a private IPv4 address and a valid port.';
        input.focus();
        return;
      }
      returnTo = source;
      const removal = action === 'remove';
      confirmText.textContent = removal ? 'Remove approval for this device?' : 'Approve this device?';
      address.replaceChildren(el('span', { text: name(type) }), exact(pending.target));
      confirm.replaceChildren(icon(removal ? 'trash' : 'check', 18), el('span', { text: removal ? 'Confirm removal' : 'Confirm approval' }));
      confirm.className = 'g-btn ' + (removal ? 'is-danger' : 'is-filled');
      consent.checked = false;
      confirm.disabled = true;
      reload.disabled = true;
      controls.hidden = true;
      summary.hidden = false;
      error.textContent = status.textContent = '';
      consent.focus();
    }
    function cancelReview() {
      if (busy || !pending) return;
      pending = null;
      consent.checked = false;
      summary.hidden = true;
      controls.hidden = false;
      reload.disabled = false;
      error.textContent = '';
      returnTo?.focus();
    }

    async function apply() {
      if (!pending || busy || !canManage || !consent.checked) return;
      const { action, kind: type, target } = pending;
      busy = true;
      onBusy(true);
      toggle.disabled = cancel.disabled = consent.disabled = confirm.disabled = true;
      error.textContent = '';
      status.textContent = 'Updating approved devices…';
      status.focus();
      let updated = false;
      try {
        const result = await api[action]({ kind: type, target, confirmed: true });
        if (!result || result.ok === false) {
          error.textContent = messages[result?.error] || 'The change was not confirmed. Refresh the list before trying again.';
          return;
        }
        const entries = entriesFor(result);
        if (!entries || entries.some((e) => e.kind === type && e.target === target) !== (action === 'save')) {
          error.textContent = 'The change was not confirmed. Refresh the list before trying again.';
          return;
        }
        if (action === 'save') { drafts[type] = ''; input.value = ''; }
        draw(result);
        updated = true;
      } catch {
        error.textContent = 'The change was not confirmed. Refresh the list before trying again.';
      } finally {
        busy = false;
        onBusy(false);
        toggle.disabled = cancel.disabled = consent.disabled = false;
        confirm.disabled = true;
        consent.checked = false;
        status.textContent = '';
        if (updated) {
          cancelReview();
          status.textContent = action === 'save' ? 'Device approved. No connection was opened.' : 'Approval removed. Saved devices are unchanged.';
          (canManage ? input : reload).focus();
        } else consent.focus();
      }
    }

    // The kit closes an open dropdown before this listener runs.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || body.hidden || !panel.getClientRects().length || (!pending && !panel.contains(e.target))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (pending) cancelReview(); else expand(false);
    }, true);
    return { panel, busy: () => busy, collapse: () => expand(false, false) };
  }
  return { create, targetOf, entriesFor, review };
});

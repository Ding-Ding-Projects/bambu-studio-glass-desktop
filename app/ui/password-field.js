// Transient Device inputs. The button changes only the current field's display.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const { el, icon } = window.Kit;

  window.BsgPasswordField = (input, { label, show, hide }) => {
    const row = el('div', { class: 'g-row g-private-row' });
    input.closest('label')?.replaceWith(row);
    for (const [key, value] of Object.entries({
      autocomplete: 'off', autocorrect: 'off', autocapitalize: 'none', spellcheck: 'false',
      'data-1p-ignore': '', 'data-lpignore': 'true', 'data-bwignore': '',
    })) input.setAttribute(key, value);
    const caption = el('span');
    const toggle = el('button', { id: input.id + '-toggle', type: 'button', class: 'g-btn is-tonal g-private-toggle',
      'aria-controls': input.id }, icon('eye', 18), caption);
    const name = el('label', { for: input.id, text: label });
    row.append(name, el('div', { class: 'g-private-field' }, input, toggle));

    function reveal(visible) {
      input.type = visible ? 'text' : 'password';
      caption.textContent = visible ? 'Hide' : 'Show';
      toggle.setAttribute('aria-label', visible ? hide : show);
      toggle.setAttribute('aria-pressed', String(visible));
      toggle.title = visible ? hide : show;
    }
    function clear() {
      input.value = '';
      reveal(false);
    }
    function take() {
      const value = input.value;
      clear();
      return value;
    }
    function mask() { if (input.type !== 'password') reveal(false); }
    function onVisibility() { if (document.hidden) mask(); }
    function release() {
      clear();
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('blur', mask);
      document.removeEventListener('visibilitychange', onVisibility);
    }
    toggle.addEventListener('click', () => reveal(input.type === 'password'));
    row.addEventListener('focusout', (event) => { if (!row.contains(event.relatedTarget)) mask(); });
    window.addEventListener('pagehide', clear);
    window.addEventListener('blur', mask);
    document.addEventListener('visibilitychange', onVisibility);
    clear();
    function describe(next) {
      name.textContent = next.label;
      show = next.show;
      hide = next.hide;
      reveal(false);
    }
    return { row, input, clear, take, mask, release, describe };
  };
})();

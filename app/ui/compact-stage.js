// SPDX-License-Identifier: AGPL-3.0-only
// Adapt to the dock, including a split pane in a wide window. The real panels stay in place,
// retaining their controls, selections, scroll positions and event handlers.
(function () {
  'use strict';
  const { el, icon } = window.Kit;
  const byId = (id) => document.getElementById(id);
  const control = (label, symbol, props) => el('button', {
    type: 'button', class: 'g-btn is-tonal', title: label, 'aria-label': label, ...props,
  }, icon(symbol, 20), el('span', { text: label }));

  function attach(name, left, right) {
    const page = byId('ws-' + name), stage = byId(name + '-stage');
    if (!page || !stage) return;
    const bar = el('div', { class: 'stage-sections' });
    const shade = el('div', { class: 'stage-shade', hidden: true, 'aria-hidden': 'true' });
    const panels = [left, right].map(([id, label, symbol]) => {
      const panel = byId(id);
      const toggle = control(label, symbol, {
        id: 'toggle-' + id, 'aria-expanded': 'false', 'aria-controls': id, 'aria-haspopup': 'dialog',
      });
      const dismiss = control('Close', 'x', { class: 'g-btn is-text stage-dismiss', id: 'close-' + id });
      toggle.addEventListener('click', () => open(panel));
      dismiss.addEventListener('click', () => close(true));
      panel.prepend(dismiss);
      bar.append(toggle);
      return { panel, toggle, dismiss };
    });
    page.prepend(bar);
    stage.after(shade);
    let active = null;
    function close(returnFocus) {
      if (!active) return;
      const { panel, toggle } = active;
      active = null;
      toggle.setAttribute('aria-expanded', 'false');
      panel.removeAttribute('role');
      panel.removeAttribute('aria-modal');
      panel.classList.remove('stage-open');
      shade.hidden = true;
      stage.inert = bar.inert = false;
      if (returnFocus) toggle.focus({ preventScroll: true });
    }
    function open(panel) {
      if (!page.classList.contains('stage-compact')) return;
      close(false);
      active = panels.find((item) => item.panel === panel);
      active.toggle.setAttribute('aria-expanded', 'true');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      panel.classList.add('stage-open');
      shade.hidden = false;
      stage.inert = bar.inert = true;
      active.dismiss.focus({ preventScroll: true });
    }
    shade.addEventListener('click', () => close(true));
    page.addEventListener('keydown', (event) => {
      if (!active || event.defaultPrevented || !active.panel.contains(event.target)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      } else if (event.key === 'Tab') {
        const nodes = [...active.panel.querySelectorAll('button, input, textarea, select, a[href], [tabindex]')]
          .filter((node) => !node.disabled && node.tabIndex >= 0 && node.getClientRects().length);
        if (!nodes.length) return;
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (event.shiftKey && event.target === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && event.target === last) { event.preventDefault(); first.focus(); }
      }
    });
    const size = () => {
      const width = page.clientWidth, height = page.clientHeight;
      if (page.hidden || !width || !height) { close(false); return; }
      const compact = width < 1190;
      const narrow = width < 630;
      if (!compact) close(false);
      page.classList.toggle('stage-compact', compact);
      page.classList.toggle('stage-narrow', narrow);
      page.classList.toggle('stage-short', height < 540);
      if (name === 'prepare') {
        const rail = byId('tools-3d');
        rail.setAttribute('aria-orientation', narrow ? 'horizontal' : 'vertical');
        const canvas = byId('scene');
        const layout = narrow ? 'narrow' : compact ? 'compact' : 'wide';
        if (canvas.dataset.stageLayout !== layout) {
          canvas.dataset.stageLayout = layout;
          window.bsgUi.plateViewer?.draw();
        }
      }
    };
    new ResizeObserver(size).observe(page);
    new MutationObserver(size).observe(page, { attributes: true, attributeFilter: ['hidden'] });
    size();
  }
  attach('prepare', ['prep-objects', 'Objects', 'cube'], ['prep-settings', 'Properties', 'tune']);
  attach('preview', ['legend', 'Line types', 'layers'], ['pv-totals', 'Print time', 'clock']);

  // A directly reachable Open control avoids having to discover the totals sheet on an empty view.
  const preview = byId('ws-preview');
  if (preview) {
    const open = control('Open G-code', 'folder', { class: 'g-btn is-tonal stage-open-code' });
    open.addEventListener('click', () => byId('btn-open-gcode').click());
    preview.querySelector('.stage-sections').append(open);
  }
})();

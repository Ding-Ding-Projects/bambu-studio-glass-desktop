// The head of a page, as on the design boards: a small place line, a big title, one line on what
// the page is for, and the page's main actions on the right. Each action presses a button that is
// already on the page, so the head adds a shortcut and never a second way of doing something.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const { el, icon } = window.Kit;
  const ui = () => window.bsgUi || {};

  function greeting() {
    const h = new Date().getHours();
    return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }
  const selectedText = (id) => { const s = document.getElementById(id); return s && s.selectedIndex >= 0 && s.options[s.selectedIndex] ? s.options[s.selectedIndex].text.trim() : ''; };

  // sel: the page's own button. moves: see present() below. text: when several buttons match, the one whose words start so.
  // run: for actions that have no button on the page, the same call the page's own tile makes.
  const HEADS = {
    home: { crumb: 'Home', title: greeting, purpose: 'Pick up where you left off, start something new, or check on your printers.',
      actions: [{ label: 'Open a file', icon: 'folder', run: () => ui().pickModel && ui().pickModel() }, { label: 'Open a project', icon: 'box', primary: true, run: () => ui().pickProject && ui().pickProject() }] },
    prepare: { crumb: 'Prepare', title: 'Prepare', purpose: 'Place objects, pick the printer and Inks, then slice. Settings sit beside the plate.',
      actions: [{ sel: '#btn-open-model', label: 'Add objects', icon: 'plus' }, { sel: '#btn-slice', label: 'Slice this plate', icon: 'layers', primary: true }] },
    preview: { crumb: 'Preview', title: 'Preview', purpose: 'Check every layer and line type before printing. Notes from the slicer sit beside the view.',
      actions: [{ sel: '#btn-export', label: 'Export G-code', icon: 'download' }, { sel: '#btn-print-plate', label: 'Print plate', icon: 'printer', primary: true }] },
    device: { crumb: 'Device', title: () => selectedText('dv-printer') || 'Device', purpose: 'Watch the print, the temperatures and the Ink Dispenser. Controls that change a running print ask first.',
      actions: [{ sel: '#d-pause', moves: true, label: 'Pause', icon: 'pause' }, { sel: '#cam-toggle', label: 'Camera', icon: 'eye', primary: true }] },
    farm: { crumb: 'Multi-device', title: 'Printer farm', purpose: 'Every printer at a glance. Select some to pause, resume or send them the same plate.',
      actions: [{ sel: '#farm-pause', moves: true, label: 'Pause selected', icon: 'pause' }, { sel: '#farm-send', moves: true, label: 'Send plate', icon: 'upload', primary: true }] },
    project: { crumb: 'Project', title: 'Project', purpose: 'Plates, parts list, files and saved versions of this project.',
      actions: [{ sel: '#btn-open-project', label: 'Open a project', icon: 'folder' }, { sel: '#btn-project-prepare', label: 'Open in Prepare', icon: 'cube', primary: true }] },
    calib: { crumb: 'Calibration', title: 'Calibration', purpose: 'Print a test, pick the cleanest line, and the value is saved for that Ink on that printer.',
      actions: [{ sel: '#cal-back', label: 'Back', icon: 'undo' }, { sel: '#cal-next', label: 'Next', icon: 'arrow', primary: true }] },
    process: { crumb: 'Prepare', title: 'Process settings', purpose: 'Every slicer setting for this plate, grouped the way Bambu Studio groups them. Changed values glow.',
      actions: [{ sel: '#ps-saveas', moves: true, label: 'Save as preset', icon: 'download', primary: true }] },
    melodies: { crumb: 'Prepare', title: 'Print melodies', purpose: 'A tune for each stage of the print. Your picks are kept for the next project, and can be imported or exported.',
      actions: [{ sel: '#mel-fill-silent', label: 'Fill silent stages', icon: 'music' }, { sel: '#mel-save', label: 'Keep picks', icon: 'check', primary: true }] },
    melody: { crumb: 'Prepare', title: 'Melody creator', purpose: 'Write a tune note by note, hear it, then give it to any stage of a print.',
      actions: [{ sel: '#mc-preview', label: 'Play', icon: 'play' }, { sel: '#mc-save', label: 'Save melody', icon: 'download', primary: true }] },
    problems: { crumb: 'Problems', title: 'Problems', purpose: 'What needs attention now, with the fix beside each one, and the event log of this session.',
      actions: [{ sel: '#card-problem-focus button', text: 'Copy report', label: 'Copy report', icon: 'copy' }, { sel: '#problems-alarm', moves: true, label: 'Show full-screen alarm', icon: 'warn', primary: true }] },
    preferences: { crumb: 'Preferences', title: 'Preferences', purpose: 'How the app looks, behaves and what it keeps. Changes apply at once and can be undone.',
      actions: [{ sel: '#ws-preferences button', text: 'Change history', label: 'Change history', icon: 'history', primary: true }] },
  };

  function target(a, root) {
    if (!a.sel) return null;
    const all = [...(root || document).querySelectorAll(a.sel)];
    return a.text ? all.find((b) => b.textContent.trim().startsWith(a.text)) || null : all[0] || null;
  }
  const shown = (b) => !!b && !b.hidden && !b.closest('[hidden]') && b.getClientRects().length > 0;
  // An action marked moves takes the place of the page's own button on wide windows, so the same
  // button never shows twice on one screen. Narrow windows hide the head and show the page's button.
  const present = (b) => !!b && !b.hidden && !b.closest('[hidden]') && getComputedStyle(b).visibility !== 'hidden';

  function make(name, page) {
    const spec = HEADS[name];
    if (!spec) return null;
    const text = (v) => (typeof v === 'function' ? v() : v);
    const h1 = el('h1', { class: 'g-phd-title g-hero' });
    const crumb = el('div', { class: 'g-phd-crumb' });
    const buttons = spec.actions.map((a) => {
      const b = el('button', { type: 'button', class: 'g-btn g-phd-act' + (a.primary ? ' is-filled' : ' is-tonal') }, icon(a.icon, 18), el('span', {}, a.label));
      b.addEventListener('click', () => { if (a.run) return a.run(); const t = target(a, page); if (t && !t.disabled) t.click(); });
      return { a, b };
    });
    const head = el('header', { class: 'g-phd', 'aria-label': `${spec.title === greeting ? 'Home' : text(spec.title)} page` },
      el('div', { class: 'g-phd-text' }, crumb, h1, el('p', { class: 'g-phd-purpose', text: spec.purpose, title: spec.purpose })),
      el('div', { class: 'g-phd-acts' }, ...buttons.map((x) => x.b)));

    // The title and each action follow the page: an action whose button is hidden is hidden too,
    // and one whose button is off is off, with the same reason as its tooltip.
    let queued = false;
    function sync() {
      queued = false;
      const title = text(spec.title);
      if (h1.textContent !== title) h1.textContent = title;
      const place = name === 'device' && title !== 'Device' ? `Device / ${title}` : spec.crumb;
      if (crumb.textContent !== place) crumb.textContent = place;
      for (const { a, b } of buttons) {
        if (a.run) continue;
        const t = target(a, page);
        if (a.moves && t) t.classList.add('is-phd-moved');
        b.hidden = !(a.moves ? present(t) : shown(t));
        b.disabled = !t || !!t.disabled;
        const why = t && (t.title || t.getAttribute('aria-description'));
        if (why) b.title = why; else b.removeAttribute('title');
      }
      // The page's own big title says the same as the head, so the head's wins on wide windows.
      for (const dup of page.querySelectorAll('h1, h2')) {
        if (dup.closest('.g-phd') || dup.closest('dialog')) continue;
        dup.classList.toggle('is-phd-same', dup.textContent.trim() === title);
      }
    }
    const later = () => { if (!queued) { queued = true; requestAnimationFrame(sync); } };
    new MutationObserver(later).observe(page, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'hidden'] });
    setTimeout(sync, 0);
    setInterval(() => { if (!page.hidden) later(); }, 60000);
    head.sync = later;
    return head;
  }

  window.BsgPageHead = { make, names: Object.keys(HEADS) };
})();

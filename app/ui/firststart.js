// First start: six steps that collect answers and save nothing until the person finishes.
// The terms box is never ticked by the app, and the network plug-in's own terms are shown
// afterwards for the person to accept themselves.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const FS = window.BsgFirstStart;
  const Match = window.BsgMatch;

  let overlay = null;

  function open({ rerun = false } = {}) {
    if (overlay) return;
    const cloud = (ui.cloud && ui.cloud.state()) || {};
    const answers = rerun
      ? FS.fromSaved({ region: cloud.region, owned: ui.prefs().ownedPrinters, termsAccepted: cloud.termsAccepted, termsDeclined: cloud.termsDeclined })
      : FS.blank();
    if (!rerun && FS.REGIONS.some((r) => r.value === cloud.region)) answers.region = cloud.region;
    let at = 0;
    let busy = false;
    const prev = document.activeElement;
    const shell = [document.getElementById('titlebar'), document.querySelector('.g-body')];

    // ---------- Frame ----------
    const stepList = el('ol', { class: 'g-fs-steps', 'aria-label': 'Setup steps' });
    const pane = el('section', { class: 'g-fs-pane', 'aria-live': 'polite' });
    const bar = el('div');
    const hint = el('p', { class: 'g-cap g-fs-hint', role: 'status' });
    const back = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => go(at - 1) }, Kit.icon('undo', 18), 'Back');
    const nextLabel = el('span');
    const next = el('button', { type: 'button', class: 'g-btn is-filled', id: 'fs-next', dataset: { g: 'cta' }, onclick: () => (at === FS.STEPS.length - 1 ? finish('home') : go(at + 1)) }, nextLabel, Kit.icon('arrow', 18));
    const quit = el('button', { type: 'button', class: 'g-btn is-text', id: 'fs-quit', onclick: leave }, Kit.icon('x', 18), rerun ? 'Close without changes' : 'Quit setup');
    const pct = el('b', { class: 'g-fs-pct' });
    const stepOf = el('b');
    const dots = el('div', { class: 'g-fs-dots', 'aria-hidden': 'true' }, FS.STEPS.map(() => el('span')));
    const eyebrow = el('p', { class: 'g-fs-eyebrow' });
    // Two panels, as on the board: the steps on the left, the current step on the right.
    const box = el('div', { class: 'g-fs-box', dataset: { g: 'dialog' } },
      el('aside', { class: 'g-fs-side g-glass' },
        el('div', { class: 'g-fs-brand' },
          el('span', { class: 'g-logo g-fs-logo', 'aria-hidden': 'true' }),
          el('div', {}, el('strong', { text: 'Bambu Studio Glass' }), el('span', { class: 'g-cap', text: rerun ? 'Setup again' : 'First start, about two minutes' }))),
        el('div', { class: 'g-fs-head' }, el('h1', { id: 'fs-title', text: 'Set up in six steps' }), el('p', { class: 'g-cap', text: 'Every answer can be changed later in Preferences.' })),
        stepList,
        el('span', { class: 'g-spacer' }),
        el('div', { class: 'g-fs-meter' },
          el('div', { class: 'g-fs-meterline' }, stepOf, pct),
          el('div', { class: 'g-progress', role: 'progressbar', 'aria-label': 'Setup progress', 'aria-valuemin': '1', 'aria-valuemax': String(FS.STEPS.length) }, bar)),
        el('div', { class: 'g-fs-quit' }, quit)),
      el('section', { class: 'g-fs-main g-glass' },
        el('div', { class: 'g-fs-body' }, eyebrow, pane),
        el('footer', { class: 'g-fs-foot' },
          el('div', { class: 'g-fs-actions' }, hint, el('span', { class: 'g-spacer' }), dots, el('span', { class: 'g-spacer' }), back, next))));
    overlay = el('div', { class: 'g-fs', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'fs-title', dataset: { g: 'scrim' } }, box);

    // ---------- Steps ----------
    const head = (title, lead) => [el('h2', { text: title }), lead ? el('p', { class: 'g-fs-lead', text: lead }) : null];
    const point = (icon, title, text) => el('div', { class: 'g-fs-point' },
      el('span', { class: 'g-fs-pic' }, Kit.icon(icon, 20)), el('div', {}, el('strong', { text: title }), el('p', { class: 'g-cap', text })));
    // The board's drawing: a plate seen from above at an angle, a part on it and the nozzle over it.
    // The board's drawing: a plate seen at an angle, a part on it and the nozzle over it.
    const ART = '<svg viewBox="0 0 390 440" width="390" height="440"><ellipse class="g-fs-art-glow" cx="195" cy="300" rx="168" ry="68"></ellipse><g class="g-fs-art-grid"><path d="M195 210 L330 300 L195 390 L60 300 Z"></path><path d="M128 255 L263 345 M161 233 L296 323 M229 233 L94 323 M262 255 L127 345 M195 210 L195 390 M60 300 L330 300"></path></g><path class="g-fs-art-plate" d="M195 225 L305 300 L195 375 L85 300 Z"></path><g class="g-fs-art-part"><path class="is-top" d="M195 230 L255 266 L195 302 L135 266 Z"></path><path class="is-left" d="M135 266 L195 302 L195 330 L135 294 Z"></path><path class="is-right" d="M255 266 L195 302 L195 330 L255 294 Z"></path><path class="is-top" d="M135 205 L165 187 L195 205 L165 223 Z"></path><path class="is-left" d="M135 205 L165 223 L165 290 L135 272 Z"></path><path class="is-right" d="M195 205 L165 223 L165 290 L195 272 Z"></path></g><line class="g-fs-art-line" x1="195" y1="140" x2="195" y2="250"></line><circle class="g-fs-art-dot" cx="195" cy="140" r="5"></circle><circle class="g-fs-art-bead" cx="160" cy="226" r="7"></circle><rect class="g-fs-art-nozzle" x="175" y="88" width="40" height="34" rx="8"></rect><path class="g-fs-art-tip" d="M185 122 L205 122 L195 136 Z"></path></svg>';
    const welcomeArt = () => { const box = el('div', { class: 'g-fs-art', 'aria-hidden': 'true' }); box.innerHTML = ART; return box; };

    const STEP = {
      welcome: () => [
        el('div', { class: 'g-fs-hello' },
          el('div', { class: 'g-fs-hello-text' },
            el('h2', { class: 'g-fs-big', text: 'Welcome to Bambu Studio Glass' }),
            el('p', { class: 'g-fs-lead', text: 'A slicer for Bambu Lab printers that runs on this computer. Setup takes about two minutes, and you can change every answer later.' }),
            el('div', { class: 'g-fs-points' },
              point('cube', 'Slices on this computer', 'Models are sliced here. Nothing is uploaded to slice.'),
              point('plug', 'Prints over your own network', 'Printers you add are reached directly, with the access code shown on the printer screen.'),
              point('shield', 'Nothing leaves without you', 'No usage statistics. Bambu Lab services stay off unless you turn them on.'))),
          welcomeArt()),
      ],

      region: () => {
        const select = el('select', { id: 'fs-region', 'aria-label': 'Region' }, FS.REGIONS.map((r) => el('option', { value: r.value, text: r.label })));
        const help = el('p', { class: 'g-cap' });
        const show = () => { help.textContent = FS.REGIONS.find((r) => r.value === answers.region).help + ' Used only if you install the network plug-in.'; };
        const row = el('div', { class: 'g-row' }, el('span', { text: 'Region' }), select);
        Kit.dropdown(select);
        select.value = answers.region;
        select.addEventListener('change', () => { answers.region = select.value; show(); refresh(); });
        show();
        return [
          ...head('Where are you printing from?', 'This decides which Bambu Lab servers the network plug-in would talk to.'),
          el('div', { class: 'g-card', dataset: { g: 'card' } }, row, help),
          el('div', { class: 'g-card', dataset: { g: 'card' } },
            el('div', { class: 'g-row' }, el('span', { text: 'Units' }), el('strong', { text: 'Millimetres and degrees Celsius' })),
            el('p', { class: 'g-cap', text: 'This build works in these units only.' })),
        ];
      },

      terms: () => {
        const tick = el('input', { type: 'checkbox', id: 'fs-accept' });
        tick.checked = answers.accepted;
        tick.addEventListener('change', () => { answers.accepted = tick.checked; refresh(); });
        const part = (title, text) => el('div', { class: 'g-fs-term' }, el('h3', { text: title }), el('p', { text }));
        return [
          ...head('Read the terms, then accept them yourself'),
          el('div', { class: 'g-card g-fs-terms', tabindex: '0', role: 'group', 'aria-label': 'Terms of this app' },
            part('Licence', 'Bambu Studio Glass is free software under the GNU Affero General Public License 3.0. You may use, study, share and change it under that licence. It comes with no warranty.'),
            part('What the app does on this computer', 'It slices models, keeps your settings, recent files and saved printers in your user profile, and talks to the printers on your network that you add.'),
            part('What it downloads, and only if you say so', 'The network plug-in made by Bambu Lab, from Bambu Lab\'s servers. It is closed source. You choose in step 5, and its own terms are shown to you before anything is downloaded.'),
            part('What it never does', 'It never sends usage statistics, and it sends nothing to the makers of this app.')),
          el('label', { class: 'g-check g-fs-accept' }, tick, 'I have read these terms and I accept them'),
        ];
      },

      printers: () => {
        const count = el('span', { class: 'g-cap', 'aria-live': 'polite' });
        const list = el('div', { class: 'g-fs-models', role: 'group', 'aria-label': 'Printer models' });
        const search = Kit.search({ label: 'printer models', placeholder: 'Search printer models', onChange: render });
        function render() {
          const m = search.matcher();
          const shown = FS.MODELS.filter((p) => m.test(`${p.name} ${p.bedText} ${p.kind}`));
          count.textContent = Match.countText(shown.length, FS.MODELS.length);
          list.textContent = '';
          if (!shown.length) { list.append(el('div', { class: 'g-none', text: 'No printer model matches this search.' })); return; }
          for (const p of shown) {
            const on = answers.owned.includes(p.id);
            list.append(el('button', { type: 'button', class: 'g-fs-model', 'aria-pressed': String(on), dataset: { id: p.id }, onclick: () => {
              answers.owned = FS.toggleOwned(answers.owned, p.id);
              render(); refresh();
              const again = list.querySelector(`[data-id="${p.id}"]`);
              again && again.focus();
            } },
              el('span', { class: 'g-fs-tick' }, on ? Kit.icon('check', 16) : null),
              el('span', { class: 'g-fs-model-text' }, el('strong', { text: p.name }), el('small', { text: `${p.bedText} · ${p.kind}` }))));
          }
        }
        render();
        return [
          ...head('Which printers do you own?', 'Pick every model you have, or none. The first one sets the plate drawn in Prepare. Printers themselves are added on Device.'),
          el('div', { class: 'g-fs-searchline' }, search.el, count),
          list,
        ];
      },

      network: () => {
        const cards = el('div', { class: 'g-fs-choices', role: 'radiogroup', 'aria-label': 'Network choice' });
        const BULLETS = {
          plugin: ['Needed to sign in to a Bambu Lab account.', 'Closed source, made by Bambu Lab, downloaded from Bambu Lab\'s servers.', 'Its terms are shown when setup ends, for you to accept. Nothing is downloaded before that.', 'Cloud printing and the camera are not in this build yet.'],
          lan: ['Nothing is downloaded.', 'Slicing and the printers on your network work without it.', 'You can turn the plug-in on later in Preferences.'],
        };
        function render() {
          cards.textContent = '';
          for (const n of FS.NETWORK) {
            const on = answers.network === n.value;
            cards.append(el('button', { type: 'button', class: 'g-card g-fs-choice', role: 'radio', 'aria-checked': String(on), tabindex: on || (!answers.network && n === FS.NETWORK[0]) ? '0' : '-1', dataset: { v: n.value, g: 'card' },
              onclick: () => pick(n.value) },
              el('span', { class: 'g-fs-radio' }, on ? Kit.icon('check', 16) : null),
              el('span', { class: 'g-tile-ic' }, Kit.icon(n.value === 'plugin' ? 'cloud' : 'plug', 24)),
              el('strong', { text: n.label }),
              el('ul', {}, BULLETS[n.value].map((t) => el('li', { text: t })))));
          }
        }
        function pick(v) { answers.network = v; render(); refresh(); cards.querySelector(`[data-v="${v}"]`).focus(); }
        cards.addEventListener('keydown', (e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
          e.preventDefault();
          const i = FS.NETWORK.findIndex((n) => n.value === answers.network);
          const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
          pick(FS.NETWORK[(Math.max(0, i) + step + FS.NETWORK.length) % FS.NETWORK.length].value);
        });
        render();
        return [
          ...head('Cloud printing, or your own network only?', 'Nothing is downloaded during setup.'),
          cards,
        ];
      },

      ready: () => [
        ...head('You are ready to print', 'This is what will be saved when you leave setup.'),
        el('div', { class: 'g-card g-fs-summary', dataset: { g: 'card' } },
          FS.summary(answers).map((r) => el('div', { class: 'g-row' }, el('span', { class: 'g-cap', text: r.label }), el('strong', { text: r.text })))),
        el('div', { class: 'g-ctl' },
          el('button', { type: 'button', class: 'g-btn is-tonal', id: 'fs-open-model', onclick: () => finish('model') }, Kit.icon('folder', 18), 'Open a model'),
          el('button', { type: 'button', class: 'g-btn is-tonal', id: 'fs-add-printer', onclick: () => finish('printer') }, Kit.icon('printer', 18), 'Connect a printer')),
      ],
    };

    // ---------- Moving between steps ----------
    function refresh() {
      const step = FS.STEPS[at];
      const why = FS.blocked(step.id, answers);
      const reach = FS.reachable(answers);
      stepList.textContent = '';
      FS.STEPS.forEach((s, i) => {
        const done = i < at && i <= reach;
        stepList.append(el('li', {}, el('button', { type: 'button', class: 'g-fs-step' + (done ? ' is-done' : ''), 'aria-current': i === at ? 'step' : undefined, disabled: i > reach || busy,
          'aria-label': `Step ${i + 1} of ${FS.STEPS.length}: ${s.title}`, onclick: () => go(i) },
          el('span', { class: 'g-fs-num' }, done ? Kit.icon('check', 16) : String(i + 1)),
          el('span', {}, el('strong', { text: s.title }), el('small', { text: s.sub })))));
      });
      const done = Math.round((at / FS.STEPS.length) * 100);
      bar.style.width = `${done}%`;
      stepOf.textContent = `Step ${at + 1} of ${FS.STEPS.length}`;
      pct.textContent = `${done}%`;
      eyebrow.textContent = `Step ${at + 1} of ${FS.STEPS.length}`;
      [...dots.children].forEach((d, i) => d.classList.toggle('is-on', i === at));
      bar.parentNode.setAttribute('aria-valuenow', String(at + 1));
      hint.textContent = why || '';
      back.hidden = at === 0;
      nextLabel.textContent = at === FS.STEPS.length - 1 ? 'Open Bambu Studio Glass' : at === 0 ? 'Get started' : 'Next';
      next.disabled = !!why || busy;
      back.disabled = quit.disabled = busy;
    }
    function go(i) {
      if (busy || i < 0 || i >= FS.STEPS.length || i > FS.reachable(answers)) return;
      Kit.closePop();
      at = i;
      pane.textContent = '';
      const body = el('div', { class: 'g-fs-step-body g-swap', dataset: { step: FS.STEPS[at].id } });
      for (const part of STEP[FS.STEPS[at].id]()) if (part) body.append(part);
      pane.append(body);
      pane.scrollTop = 0;
      refresh();
      const first = body.querySelector('h2');
      first.tabIndex = -1; first.focus();
    }

    // ---------- Leaving ----------
    function close() {
      Kit.closePop();
      overlay.remove(); overlay = null;
      for (const n of shell) if (n) n.inert = false;
      prev && prev.focus && prev.focus();
    }
    async function leave() {
      if (busy) return;
      if (rerun) { close(); return; }
      const sure = await Kit.dialog({ title: 'Quit setup?', body: 'Setup opens again next time. Nothing has been saved yet.',
        dismissValue: false, actions: [{ label: 'Keep setting up', value: false }, { label: 'Quit the app', value: true, kind: 'tonal' }] });
      if (sure) api.close();
    }
    async function finish(dest) {
      if (busy || FS.STEPS.some((s) => FS.blocked(s.id, answers))) return;
      busy = true; refresh();
      const out = FS.outcome(answers);
      for (const [key, value] of out.settings) {
        const r = await ui.setPref(key, value);
        if (!r || !r.ok) { busy = false; refresh(); return; }
      }
      const st = ui.cloud.state() || {};
      try {
        if (st.region !== out.region) await ui.cloud.setRegion(out.region, { quiet: true });
        if (out.network === 'lan' && (st.termsAccepted || !st.termsDeclined)) await ui.cloud.decline();
      } catch (e) {
        Kit.toast('The network choice could not be saved. Set it in Preferences.', { error: true });
      }
      const bed = FS.bedFor(answers.owned);
      if (bed) {
        await ui.preparePanel.ready;
        if (ui.preparePanel.mode() === 'full') {
          if (!rerun) await ui.preparePanel.firstPrinter(answers.owned);
        } else if (ui.setBed) {
          ui.setBed(bed);
          document.getElementById('opt-bed').dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
      close();
      Kit.celebrate();
      Kit.toast('Setup is finished. Every answer can be changed in Preferences.');
      if (dest === 'model') { ui.showWorkspace('prepare'); ui.pickModel(); }
      else if (dest === 'printer') ui.device.openAdd();
      else ui.showWorkspace('home');
      // The plug-in is Bambu Lab's: its terms are shown now, and only the person can accept them.
      if (out.network === 'plugin' && !(ui.cloud.state() || {}).termsAccepted) ui.cloud.showTerms();
    }

    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); leave(); return; }
      if (e.key !== 'Tab') return;
      const f = [...box.querySelectorAll('button:not(:disabled), input, select, a[href], [tabindex="0"]')].filter((n) => !n.hidden && n.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });

    for (const n of shell) if (n) n.inert = true;
    document.body.append(overlay);
    go(0);
  }

  ui.firstStart = { open: () => open({ rerun: true }), isOpen: () => !!overlay };
  ui.addCommand({ label: 'Run first start again', when: () => !overlay, run: () => open({ rerun: true }) });

  // A new profile starts here. A settings file that could not be read is not a new profile:
  // the notice about it comes first, and setup waits for the next start.
  Promise.all([ui.ready, ui.cloud.ready]).then(([prefs]) => {
    if (!prefs.firstStartDone && !ui.prefState().damaged) open({ rerun: false });
  });
})();

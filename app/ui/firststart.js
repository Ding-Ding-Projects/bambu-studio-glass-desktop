// Native setup has six steps. Hosted setup keeps a browser-local draft until completion.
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

  const hosted = api.hosted === true;
  const draftKey = 'glass-first-start-v1';
  function readDraft(rerun) {
    const fallback = { owned: ui.prefs().ownedPrinters, language: ui.prefs().language };
    if (!rerun) {
      try {
        const saved = JSON.parse(localStorage.getItem(draftKey));
        if (saved) return FS.hostedDraft(saved);
        const language = localStorage.getItem('glass-access-language');
        if (language) fallback.language = language === 'zh-HK' ? 'yue' : language;
        else if (navigator.language.startsWith('zh')) fallback.language = 'yue';
      } catch { /* Browser storage is optional. */ }
    }
    return FS.hostedDraft(fallback);
  }

  function open({ rerun = false, draft } = {}) {
    if (overlay) return;
    const cloud = (ui.cloud && ui.cloud.state()) || {};
    const start = hosted && FS.hostedStart(draft || readDraft(rerun));
    const t = (en, yue) => !hosted || start.language === 'en' ? en : start.language === 'both' ? en + ' / ' + yue : yue;
    const steps = hosted ? FS.hostedSteps(t) : FS.STEPS;
    const answers = hosted ? start.answers : rerun
      ? FS.fromSaved({ region: cloud.region, owned: ui.prefs().ownedPrinters, termsAccepted: cloud.termsAccepted, termsDeclined: cloud.termsDeclined })
      : FS.blank();
    if (!rerun && FS.REGIONS.some((r) => r.value === cloud.region)) answers.region = cloud.region;
    let at = 0;
    let busy = false;
    let resume = hosted ? start.resume : 0;
    const reachable = () => hosted ? (answers.accepted ? steps.length - 1 : 1) : FS.reachable(answers);
    function saveDraft() {
      if (!hosted || rerun) return true;
      const saved = FS.hostedDraft({ step: steps[Math.max(at, resume)].id, language: start.language, owned: answers.owned });
      try { localStorage.setItem(draftKey, JSON.stringify(saved)); return true; }
      catch { return false; }
    }
    const prev = document.activeElement;
    const shell = [document.getElementById('titlebar'), document.querySelector('.g-body')];

    // ---------- Frame ----------
    const stepList = el('ol', { class: 'g-fs-steps', 'aria-label': t('Setup steps', '設定步驟') });
    const pane = el('section', { class: 'g-fs-pane', 'aria-live': 'polite' });
    const bar = el('div');
    const hint = el('p', { class: 'g-cap g-fs-hint', role: 'status' });
    const back = el('button', { type: 'button', class: 'g-btn is-text', onclick: () => go(at - 1) }, Kit.icon('undo', 18), t('Back', '上一步'));
    const nextLabel = el('span');
    const next = el('button', { type: 'button', class: 'g-btn is-filled', id: 'fs-next', dataset: { g: 'cta' }, onclick: () => (at === steps.length - 1 ? finish('home') : go(hosted && at === 1 && resume > at ? resume : at + 1)) }, nextLabel, Kit.icon('arrow', 18));
    const quit = el('button', { type: 'button', class: 'g-btn is-text', id: 'fs-quit', onclick: leave }, Kit.icon('x', 18), rerun ? t('Close without changes', '取消更改') : hosted ? t('Save and sign out', '儲存並登出') : 'Quit setup');
    const pct = el('b', { class: 'g-fs-pct' });
    const stepOf = el('b');
    const dots = el('div', { class: 'g-fs-dots', 'aria-hidden': 'true' }, steps.map(() => el('span')));
    const eyebrow = el('p', { class: 'g-fs-eyebrow' });
    // Two panels, as on the board: the steps on the left, the current step on the right.
    const box = el('div', { class: 'g-fs-box', dataset: { g: 'dialog' } },
      el('aside', { class: 'g-fs-side g-glass' },
        el('div', { class: 'g-fs-brand' },
          el('span', { class: 'g-logo g-fs-logo', 'aria-hidden': 'true' }),
          el('div', {}, el('strong', { text: 'Bambu Studio Glass' }), el('span', { class: 'g-cap', text: rerun ? t('Setup again', '重新設定') : t('First start, about two minutes', '首次設定，約需兩分鐘') }))),
        el('div', { class: 'g-fs-head' }, el('h1', { id: 'fs-title', text: hosted ? t('Set up your workspace', '設定工作區') : 'Set up in six steps' }), el('p', { class: 'g-cap', text: hosted ? t('Return to setup from Preferences.', '可以喺偏好設定重新開啟。') : 'Every answer can be changed later in Preferences.' })),
        stepList,
        el('span', { class: 'g-spacer' }),
        el('div', { class: 'g-fs-meter' },
          el('div', { class: 'g-fs-meterline' }, stepOf, pct),
          el('div', { class: 'g-progress', role: 'progressbar', 'aria-label': t('Setup progress', '設定進度'), 'aria-valuemin': '1', 'aria-valuemax': String(steps.length) }, bar)),
        el('div', { class: 'g-fs-quit' }, quit)),
      el('section', { class: 'g-fs-main g-glass' },
        el('div', { class: 'g-fs-body' }, eyebrow, pane),
        el('footer', { class: 'g-fs-foot' },
          el('div', { class: 'g-fs-actions' }, hint, el('span', { class: 'g-spacer' }), dots, el('span', { class: 'g-spacer' }), back, next))));
    overlay = el('div', { class: hosted ? 'g-fs g-fs-hosted' : 'g-fs', role: 'dialog', lang: hosted ? (start.language === 'yue' ? 'yue-HK' : 'en') : undefined, 'data-no-words': hosted, 'aria-modal': 'true', 'aria-labelledby': 'fs-title', dataset: { g: 'scrim' } }, box);

    // ---------- Steps ----------
    const head = (title, lead) => [el('h2', { text: title }), lead ? el('p', { class: 'g-fs-lead', text: lead }) : null];
    const point = (icon, title, text) => el('div', { class: 'g-fs-point' },
      el('span', { class: 'g-fs-pic' }, Kit.icon(icon, 20)), el('div', {}, el('strong', { text: title }), el('p', { class: 'g-cap', text })));
    // The board's drawing: a plate seen from above at an angle, a part on it and the nozzle over it.
    // The board's drawing: a plate seen at an angle, a part on it and the nozzle over it.
    const ART = '<svg viewBox="0 0 390 440" width="390" height="440"><ellipse class="g-fs-art-glow" cx="195" cy="300" rx="168" ry="68"></ellipse><g class="g-fs-art-grid"><path d="M195 210 L330 300 L195 390 L60 300 Z"></path><path d="M128 255 L263 345 M161 233 L296 323 M229 233 L94 323 M262 255 L127 345 M195 210 L195 390 M60 300 L330 300"></path></g><path class="g-fs-art-plate" d="M195 225 L305 300 L195 375 L85 300 Z"></path><g class="g-fs-art-part"><path class="is-top" d="M195 230 L255 266 L195 302 L135 266 Z"></path><path class="is-left" d="M135 266 L195 302 L195 330 L135 294 Z"></path><path class="is-right" d="M255 266 L195 302 L195 330 L255 294 Z"></path><path class="is-top" d="M135 205 L165 187 L195 205 L165 223 Z"></path><path class="is-left" d="M135 205 L165 223 L165 290 L135 272 Z"></path><path class="is-right" d="M195 205 L165 223 L165 290 L195 272 Z"></path></g><line class="g-fs-art-line" x1="195" y1="140" x2="195" y2="250"></line><circle class="g-fs-art-dot" cx="195" cy="140" r="5"></circle><circle class="g-fs-art-bead" cx="160" cy="226" r="7"></circle><rect class="g-fs-art-nozzle" x="175" y="88" width="40" height="34" rx="8"></rect><path class="g-fs-art-tip" d="M185 122 L205 122 L195 136 Z"></path></svg>';
    const welcomeArt = () => { const box = el('div', { class: 'g-fs-art', 'aria-hidden': 'true' }); box.innerHTML = ART; return box; };

    const STEP = {
      welcome: () => hosted ? [
        ...head(t('Welcome to Bambu Studio Glass', '歡迎使用 Bambu Studio Glass'),
          t('Prepare models in your browser. The host runs the slicer and stores your projects.', '用瀏覽器準備模型，由主機切片同儲存專案。')),
        el('div', { class: 'g-fs-language', role: 'group', 'aria-label': 'Language / 語言' },
          [['en', 'English'], ['yue', '廣東話'], ['both', 'Both / 雙語']].map(([language, label]) =>
            el('button', { type: 'button', class: 'g-btn is-tonal', 'aria-pressed': String(start.language === language), onclick: () => {
              if (language === start.language) return;
              close();
              open({ rerun, draft: { language, owned: answers.owned, step: 'welcome' } });
            } }, Kit.icon(start.language === language ? 'check' : 'globe', 18), label))),
        el('div', { class: 'g-fs-points' },
          point('folder', t('Your files', '你嘅檔案'), t('Files you open are uploaded to this host. Each file can be up to 64 MiB.', '開啟嘅檔案會上載到呢部主機，每個檔案上限係 64 MiB。')),
          point('printer', t('Local network', '本機網絡'), t('Choose models now or later. Connect devices on the host network from Device.', '可以而家或稍後揀型號。喺「裝置」連接主機網絡上嘅打印機。')),
          point('shield', t('Your choice', '由你決定'), t('Setup does not enable online catalogues. You can opt in from Discover.', '設定唔會啟用網上目錄。你可以喺「探索」自行開啟。')))
      ] : [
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
        if (hosted) return [
          ...head(t('Review the workspace terms', '閱讀工作區條款'), resume > 1
            ? t('Your choices are saved. Review the terms again to resume.', '已儲存你嘅選擇。請重新閱讀條款再繼續。') : null),
          el('div', { class: 'g-card g-fs-terms', role: 'group', 'aria-label': t('Workspace terms', '工作區條款') },
            part(t('Licence', '授權'), t('Glass is free software under the GNU Affero General Public License 3.0 and comes without warranty.', 'Glass 按 GNU Affero General Public License 3.0 授權，屬自由軟件，唔提供保證。')),
            part(t('Storage and network', '儲存同網絡'), t('The host stores uploads, settings, recent files and saved printers. Only use a host you trust. The browser keeps setup progress on this device.', '主機會儲存上載檔案、設定、最近開啟嘅檔案同已儲存嘅打印機。請只用可信嘅主機。瀏覽器會喺呢部裝置保留設定進度。')),
            part(t('Separate services', '其他服務'), t('These terms cover the Glass workspace. They do not sign you into Bambu Lab or accept any third-party terms.', '呢啲條款只適用於 Glass 工作區，唔會登入 Bambu Lab 或代你接受第三方條款。'))),
          el('label', { class: 'g-check g-fs-accept' }, tick, t('I have read and accept the workspace terms', '我已閱讀並接受工作區條款'))
        ];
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
        const list = el('div', { class: 'g-fs-models', role: 'group', 'aria-label': t('Printer models', '打印機型號') });
        const search = Kit.search({ label: t('printer models', '打印機型號'), placeholder: t('Search printer models', '搜尋打印機型號'), onChange: render });
        const kinds = { Enclosed: '密封式', 'Open frame': '開放式框架', 'Open bed': '開放式打印板', 'Enclosed, two nozzles': '密封式，雙噴嘴', 'Not in this list': '唔喺清單入面' };
        const name = p => p.id === 'other' ? t(p.name, '其他打印機') : p.name;
        const detail = p => (p.bed ? p.bedText : t(p.bedText, '喺「準備」設定打印板尺寸')) + ' · ' + t(p.kind, kinds[p.kind]);
        function render() {
          const m = search.matcher();
          const shown = FS.MODELS.filter((p) => m.test(`${name(p)} ${detail(p)}`));
          count.textContent = t(Match.countText(shown.length, FS.MODELS.length), `顯示 ${shown.length} / ${FS.MODELS.length} 款`);
          list.textContent = '';
          if (!shown.length) { list.append(el('div', { class: 'g-none', text: t('No printer model matches this search.', '搵唔到符合嘅打印機型號。') })); return; }
          for (const p of shown) {
            const on = answers.owned.includes(p.id);
            list.append(el('button', { type: 'button', class: 'g-fs-model', 'aria-pressed': String(on), dataset: { id: p.id }, onclick: () => {
              answers.owned = FS.toggleOwned(answers.owned, p.id);
              render(); refresh();
              const again = list.querySelector(`[data-id="${p.id}"]`);
              again && again.focus();
            } },
              el('span', { class: 'g-fs-tick' }, on ? Kit.icon('check', 16) : null),
              el('span', { class: 'g-fs-model-text' }, el('strong', { text: name(p) }), el('small', { text: detail(p) }))));
          }
        }
        render();
        return [
          ...head(t('Which printers do you own?', '你有邊款打印機？'), hosted
            ? t('Choose one or more, or skip this step. The first supported model sets your starting plate. This does not connect a printer.', '可以揀一款或多款，亦可以跳過。第一款支援嘅型號會設定初始打印板。呢一步唔會連接打印機。')
            : 'Pick every model you have, or none. The first one sets the plate drawn in Prepare. Printers themselves are added on Device.'),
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
        ...head(hosted ? t('Review your choices', '核對你嘅選擇') : 'You are ready to print',
          t('This is what will be saved when you leave setup.', '完成設定後就會儲存以下選擇。')),
        el('div', { class: 'g-card g-fs-summary', dataset: { g: 'card' } },
          (hosted ? hostedSummary() : FS.summary(answers)).map((r) => el('div', { class: 'g-row' }, el('span', { class: 'g-cap', text: r.label }), el('strong', { text: r.text })))),
        el('div', { class: 'g-ctl' },
          el('button', { type: 'button', class: 'g-btn is-tonal', id: 'fs-open-model', onclick: () => finish('model') }, Kit.icon('folder', 18), hosted ? t('Upload a model', '上載模型') : 'Open a model'),
          el('button', { type: 'button', class: 'g-btn is-tonal', id: 'fs-add-printer', onclick: () => finish('printer') }, Kit.icon('printer', 18), hosted ? t('Add a printer', '新增打印機') : 'Connect a printer')),
      ],
    };

    function hostedSummary() {
      const names = answers.owned.map(id => id === 'other' ? t('Another printer', '其他打印機') : FS.MODELS.find(p => p.id === id).name);
      const bed = FS.bedFor(answers.owned);
      return [
        { label: t('Language', '語言'), text: { en: 'English', yue: '廣東話', both: 'English / 廣東話' }[start.language] },
        { label: t('Workspace terms', '工作區條款'), text: t('Accepted by you', '你已接受') },
        { label: t('Printers', '打印機'), text: names.join(', ') || t('Add later on Device', '稍後喺「裝置」新增') },
        { label: t('Starting plate', '初始打印板'), text: bed ? FS.MODELS.find(p => p.bed === bed).bedText : t('Unchanged', '保持不變') },
        { label: t('Network', '網絡'), text: t('Host network. Discover is managed separately.', '使用主機網絡。「探索」另行設定。') }
      ];
    }

    // ---------- Moving between steps ----------
    function refresh() {
      const step = steps[at];
      const why = hosted && step.id === 'terms' && !answers.accepted
        ? t('Accept to continue or sign out.', '接受條款先可以繼續，或者登出。') : FS.blocked(step.id, answers);
      const progress = i => t(`Step ${i + 1} of ${steps.length}`, `第 ${i + 1} 步，共 ${steps.length} 步`);
      const reach = reachable();
      stepList.textContent = '';
      steps.forEach((s, i) => {
        const done = i < at && i <= reach;
        stepList.append(el('li', {}, el('button', { type: 'button', class: 'g-fs-step' + (done ? ' is-done' : ''), 'aria-current': i === at ? 'step' : undefined, disabled: i > reach || busy,
          'aria-label': progress(i) + ' · ' + s.title, onclick: () => go(i) },
          el('span', { class: 'g-fs-num' }, done ? Kit.icon('check', 16) : String(i + 1)),
          el('span', {}, el('strong', { text: s.title }), el('small', { text: s.sub })))));
      });
      const done = Math.round(((hosted ? at + 1 : at) / steps.length) * 100);
      bar.style.width = `${done}%`;
      stepOf.textContent = progress(at);
      pct.textContent = `${done}%`;
      eyebrow.textContent = progress(at);
      [...dots.children].forEach((d, i) => d.classList.toggle('is-on', i === at));
      bar.parentNode.setAttribute('aria-valuenow', String(at + 1));
      const saved = saveDraft();
      hint.textContent = why || (!saved ? t('Progress cannot be stored in this browser.', '呢個瀏覽器儲存唔到進度。') : '');
      back.hidden = at === 0;
      nextLabel.textContent = at === steps.length - 1 ? (hosted ? t('Save and open', '儲存並開啟') : 'Open Bambu Studio Glass')
        : at === 0 ? t('Get started', '開始') : hosted && step.id === 'printers' && !answers.owned.length ? t('Skip', '跳過') : t('Next', '下一步');
      next.disabled = !!why || busy;
      back.disabled = quit.disabled = busy;
    }
    function go(i) {
      if (busy || i < 0 || i >= steps.length || i > reachable()) return;
      Kit.closePop();
      at = i;
      if (at >= resume) resume = 0;
      pane.textContent = '';
      const body = el('div', { class: 'g-fs-step-body g-swap', dataset: { step: steps[at].id } });
      for (const part of STEP[steps[at].id]()) if (part) body.append(part);
      pane.append(body);
      pane.scrollTop = 0;
      refresh();
      const first = body.querySelector('h2');
      first.tabIndex = -1; first.focus();
    }

    // On a wide window setup is a page of the app, as on its board: the title bar and the rail stay
    // in view (inert until setup ends), and setup fills the place where pages show.
    function placeInShell() {
      if (!overlay) return;
      const body = document.body;
      const main = document.querySelector && document.querySelector('.g-main');
      const wide = !!(body && body.dataset && body.dataset.shell2 !== undefined && typeof matchMedia === 'function'
        && matchMedia('(min-width: 1101px) and (min-height: 700px)').matches);
      const r = wide && main ? main.getBoundingClientRect() : null;
      const fits = !!(r && r.width > 600 && r.height > 400);
      overlay.classList.toggle('is-inshell', fits);
      if (body && body.classList && body.classList.toggle) body.classList.toggle('g-fs-open', fits);
      if (!fits) return;
      for (const [k, v] of [['--fs-x', r.left], ['--fs-y', r.top], ['--fs-w', r.width], ['--fs-h', r.height]]) overlay.style.setProperty(k, `${Math.round(v)}px`);
    }

    // ---------- Leaving ----------
    function close() {
      Kit.closePop();
      if (window.removeEventListener) window.removeEventListener('resize', placeInShell);
      const b = document.body;
      if (b && b.classList && b.classList.remove) b.classList.remove('g-fs-open');
      overlay.remove(); overlay = null;
      for (const n of shell) if (n) n.inert = false;
      prev && prev.focus && prev.focus();
    }
    async function leave() {
      if (busy) return;
      if (rerun) { close(); return; }
      if (hosted) {
        const saved = saveDraft();
        const sure = await Kit.dialog({
          title: t('Sign out of this workspace?', '登出呢個工作區？'),
          body: saved ? t('Your progress is saved in this browser. You will review the terms again when you return.',
            '進度已經儲存喺呢個瀏覽器。返嚟嗰陣要重新閱讀條款。')
            : t('This browser could not save your progress. Signing out will discard these choices.', '呢個瀏覽器儲存唔到進度。登出就會放棄今次選擇。'),
          dismissValue: false, actions: [{ label: t('Keep setting up', '繼續設定'), value: false },
            { label: t('Sign out', '登出'), value: true, kind: 'tonal' }]
        });
        if (!sure) return;
        busy = true;
        refresh();
        try { if ((await api.logout())?.ok) return; } catch { /* Keep the setup session available for retry. */ }
        busy = false;
        refresh();
        hint.textContent = t('Could not sign out. Check the connection and retry.', '登出唔到，請檢查網絡再試。');
        return;
      }
      const sure = await Kit.dialog({ title: 'Quit setup?', body: 'Setup opens again next time. Nothing has been saved yet.',
        dismissValue: false, actions: [{ label: 'Keep setting up', value: false }, { label: 'Quit the app', value: true, kind: 'tonal' }] });
      if (sure) api.close();
    }
    async function finish(dest) {
      if (busy || steps.some((s) => FS.blocked(s.id, answers))) return;
      if (hosted) return finishHosted(dest);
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

    async function finishHosted(dest) {
      const settings = FS.hostedSettings(answers, start.language);
      if (!settings.length) return;
      busy = true;
      refresh();
      pane.inert = true;
      let model;
      function retry(text) {
        busy = false;
        pane.inert = false;
        refresh();
        hint.textContent = text;
        next.focus();
      }
      try {
        // Open the chooser directly from the click, before any asynchronous preference write.
        if (dest === 'model') {
          const file = await new Promise(resolve => {
            const chooser = el('input', { type: 'file', accept: '.stl,.obj' });
            chooser.onchange = () => resolve(chooser.files[0]);
            chooser.oncancel = () => resolve(null);
            chooser.click();
          });
          if (!file) return retry(t('No file selected.', '未揀檔案。'));
          if (!/\.(stl|obj)$/i.test(file.name) || !file.size || file.size > 64 * 1024 * 1024)
            return retry(t('Choose an STL or OBJ file up to 64 MiB.', '請揀 64 MiB 或以下嘅 STL 或 OBJ 檔案。'));
          const uploaded = await api.dropped(file);
          if (!uploaded?.path) return retry(t('Upload did not finish. Check the host and retry.', '上載未完成，請檢查主機再試。'));
          model = uploaded.path;
        }
        const save = async ([key, value]) => {
          if (!(await ui.setPref(key, value))?.ok) throw new Error('Setup setting was not saved');
        };
        // Mark setup complete only after the host and the active editor accept the choices.
        const completion = settings.pop();
        for (const setting of settings) await save(setting);
        const bed = FS.bedFor(answers.owned);
        if (bed && !rerun) {
          await ui.preparePanel.ready;
          if (ui.preparePanel.mode() === 'full') await ui.preparePanel.firstPrinter(answers.owned);
          else ui.setBed(bed);
          ui.sessions?.defaults();
        }
        await save(completion);
      } catch {
        return retry(t('Some settings could not be saved. Check the connection and retry.', '部分設定儲存唔到，請檢查網絡再試。'));
      }
      try { localStorage.removeItem(draftKey); } catch { /* No draft to remove when storage is unavailable. */ }
      close();
      Kit.celebrate();
      Kit.toast(t('Workspace settings saved.', '已儲存工作區設定。'));
      if (dest === 'printer') return ui.device.openAdd();
      if (model) return ui.openFile('model', model);
      ui.showWorkspace('home');
    }

    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); leave(); return; }
      if (e.key !== 'Tab') return;
      const f = [...box.querySelectorAll('button:not(:disabled), input, select, a[href], [tabindex="0"]')].filter((n) => !n.hidden && n.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || (hosted && !f.includes(document.activeElement)))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });

    for (const n of shell) if (n) n.inert = true;
    document.body.append(overlay);
    placeInShell();
    // The wide shell may finish its first layout just after setup opens.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(placeInShell);
    if (typeof setTimeout === 'function') setTimeout(placeInShell, 400);
    if (window.addEventListener) window.addEventListener('resize', placeInShell);
    go(hosted ? start.at : 0);
  }

  ui.firstStart = { open: () => open({ rerun: true }), isOpen: () => !!overlay };
  ui.addCommand({ label: 'Run first start again', when: () => !overlay, run: () => open({ rerun: true }) });

  // A new profile starts here. A settings file that could not be read is not a new profile:
  // the notice about it comes first, and setup waits for the next start.
  Promise.all([ui.ready, ui.cloud.ready]).then(([prefs]) => {
    if (!prefs.firstStartDone && !ui.prefState().damaged) open({ rerun: false });
  });
})();

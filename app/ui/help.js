// Help: articles carried inside the app (they open with no internet), What is new (every
// release from the repository's history) and Notes (release notes from GitHub, kept once read),
// all drawn by the one safe Markdown reader in lib/markdown.js. Home shows this copy's version
// and when it was built.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const MD = window.BsgMarkdown;
  const el = Kit.el;
  const api = window.bsg.help;
  const root = document.getElementById('ws-help');
  const REPO_URL = 'https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop';

  const pad = (n) => String(n).padStart(2, '0');
  // A time with seconds and a named time zone, on the 24-hour clock.
  function stamp(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'unknown';
    const zone = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${zone ? zone.value : ''}`.trim();
  }
  const day = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const openWeb = (url) => { if (/^https:\/\//.test(url)) window.open(url); };

  // ---------- Each release's dish and build time, read from the notes kept on this computer ----------
  const dsApi = window.bsg.dimsum || null;
  const school = () => !!(ui.inForce && ui.inForce().school);
  // School mode names a release by its version only: the dish after the dot is left out.
  const plainTitle = (t) => (school() ? String(t).replace(/ · .*$/, '') : t);
  function took(sec) {
    if (sec === null || sec === undefined) return '';
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
    return h ? `${h} h ${m} min` : m ? `${m} min ${x} s` : `${x} s`;
  }
  const facts = new Map();
  async function loadFacts() {
    if (!dsApi) return facts;
    try { for (const f of await dsApi.releases()) if (f && f.id) facts.set(f.id, f); } catch { /* none kept */ }
    return facts;
  }
  // Photos are asked for one at a time, and each only once.
  const photos = new Map();
  let photoQueue = Promise.resolve();
  function photoFor(id) {
    if (!photos.has(id)) photos.set(id, (photoQueue = photoQueue.then(() => dsApi.release(id)).catch(() => null)));
    return photos.get(id);
  }
  function dishPic(id, cls) {
    const box = el('span', { class: cls, 'aria-hidden': 'true' }, Kit.icon('image', 16));
    photoFor(id).then((r) => {
      if (r && r.dish && r.dish.picture) box.replaceChildren(el('img', { src: r.dish.picture, alt: '', loading: 'lazy', decoding: 'async' }));
      else box.classList.add('is-none');
    });
    return box;
  }
  function buildBar(f, all) {
    if (!f.build) return null;
    const longest = Math.max(1, ...[...all.values()].map((x) => (x.build && x.build.seconds) || 0));
    const share = f.build.seconds ? Math.max(4, Math.round((f.build.seconds / longest) * 100)) : 0;
    const times = [f.build.started && `started ${f.build.started}`, f.build.completed && `done ${f.build.completed}`].filter(Boolean).join(', ');
    return el('div', { class: 'g-help-build', role: 'group', 'aria-label': 'How long the build took' },
      el('span', { class: 'g-help-build-i' }, Kit.icon('clock', 18)),
      el('div', { class: 'g-grow' },
        el('b', { text: f.build.seconds !== null ? `The build took ${took(f.build.seconds)}` : 'The build time was not given' }),
        el('span', { class: 'g-cap', text: times ? `From the release notes: ${times}.` : 'The release notes give no start or end time.' }),
        share ? el('span', { class: 'g-help-build-bar', title: `Against the longest of the ${all.size} kept releases` }, el('i', { style: { width: `${share}%` } })) : null));
  }

  // ---------- Drawing Markdown blocks as nodes ----------
  function drawInline(kids, opts) {
    const out = [];
    for (const k of kids || []) {
      if (k.t === 'text') out.push(document.createTextNode(k.v));
      else if (k.t === 'code') out.push(el('code', { text: k.v }));
      else if (k.t === 'pic') out.push(el('span', { class: 'g-md-pic', title: 'Pictures are named, not shown, here' }, Kit.icon('eye', 14), k.v));
      else if (k.t === 'b') out.push(el('strong', {}, drawInline(k.kids, opts)));
      else if (k.t === 'i') out.push(el('em', {}, drawInline(k.kids, opts)));
      else if (k.t === 'link') {
        const a = el('a', { href: '#', class: `g-md-a is-${k.kind}` }, drawInline(k.kids, opts));
        if (k.kind === 'web') { a.title = k.href; a.addEventListener('click', (e) => { e.preventDefault(); openWeb(k.href); }); a.append(Kit.icon('arrow', 12)); }
        else if (k.kind === 'doc') a.addEventListener('click', (e) => { e.preventDefault(); opts.openDoc && opts.openDoc(k.doc, k.anchor); });
        else a.addEventListener('click', (e) => { e.preventDefault(); opts.jump && opts.jump(k.anchor); });
        out.push(a);
      }
    }
    return out;
  }
  function drawBlocks(blocks, opts = {}) {
    const box = el('div', { class: 'g-md' });
    for (const b of blocks) {
      if (b.t === 'h') box.append(el(`h${Math.min(4, b.level + 1)}`, { id: `md-${b.id}`, dataset: { level: String(b.level) } }, drawInline(b.kids, opts)));
      else if (b.t === 'p') box.append(el('p', {}, drawInline(b.kids, opts)));
      else if (b.t === 'ul' || b.t === 'ol') box.append(el(b.t, {}, b.items.map((it) => el('li', { style: { marginLeft: `${it.depth * 18}px` } }, drawInline(it.kids, opts)))));
      else if (b.t === 'quote') box.append(el('blockquote', {}, drawInline(b.kids, opts)));
      else if (b.t === 'code') box.append(el('div', { class: 'g-md-code' }, b.lang ? el('span', { class: 'g-md-lang', text: b.lang }) : null, el('pre', {}, el('code', { text: b.v }))));
      else if (b.t === 'hr') box.append(el('hr'));
      else if (b.t === 'table') {
        box.append(el('div', { class: 'g-md-table' }, el('table', {},
          el('thead', {}, el('tr', {}, b.head.map((c) => el('th', {}, drawInline(c, opts))))),
          el('tbody', {}, b.rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, drawInline(c, opts)))))))));
      }
    }
    return box;
  }

  // ---------- The page and its three parts ----------
  let part = 'help';
  const seg = el('div', { class: 'g-seg g-help-seg', role: 'tablist', 'aria-label': 'Help parts' });
  const PARTS = [['help', 'Help', 'info'], ['new', 'What is new', 'spark'], ['notes', 'Notes', 'file']];
  for (const [k, label, ic] of PARTS) seg.append(el('button', { type: 'button', role: 'tab', dataset: { v: k }, onclick: () => show(k) }, Kit.icon(ic, 16), label));
  const offline = el('span', { class: 'g-chip is-ok g-help-offline' }, Kit.icon('check', 14), 'Works offline');
  const body = el('div', { class: 'g-help-body' });
  root.append(el('div', { class: 'g-help' },
    el('header', { class: 'g-glass g-help-head', dataset: { g: 'panel' } },
      el('span', { class: 'g-help-badge' }, Kit.icon('info', 26)),
      el('div', { class: 'g-grow' }, el('h1', { text: 'Help' }), el('p', { class: 'g-cap', text: 'Help, About and What is new, carried inside this copy of the app.' })),
      offline, seg),
    body));

  const views = {};
  function show(k) {
    part = k;
    for (const b of seg.children) { const on = b.dataset.v === k; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-selected', String(on)); }
    offline.hidden = k === 'notes';
    body.textContent = '';
    if (!views[k]) views[k] = { help: helpView, new: newView, notes: notesView }[k]();
    body.append(views[k].el);
    views[k].shown && views[k].shown();
  }

  // ---------- Help articles ----------
  function helpView() {
    let list = [];
    let current = null;
    let size = 'm';
    const texts = new Map();
    const hits = el('span', { class: 'g-chip' });
    const listBox = el('div', { class: 'g-help-list', role: 'list', 'aria-label': 'Articles' });
    const none = el('p', { class: 'g-cap g-help-none', hidden: true, text: 'No article title or text matches. Try fewer words, or switch the regex builder off.' });
    const s = Kit.search({ label: 'Search Help', placeholder: 'Search every article', onChange: () => drawList() });
    const crumbs = el('div', { class: 'g-help-crumbs' });
    const article = el('article', { class: 'g-help-article', dataset: { size } });
    const onPage = el('nav', { class: 'g-help-toc', 'aria-label': 'On this page' });
    const related = el('div', { class: 'g-help-related' });
    const sizeSeg = el('div', { class: 'g-seg', role: 'radiogroup', 'aria-label': 'Text size' },
      [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']].map(([v, t]) => el('button', { type: 'button', role: 'radio', dataset: { v }, 'aria-pressed': String(v === size), onclick: () => {
        size = v; article.dataset.size = v;
        for (const b of sizeSeg.children) b.setAttribute('aria-pressed', String(b.dataset.v === v));
      } }, t)));
    const bundled = el('b', { class: 'g-help-big', text: '0' });
    const view = el('div', { class: 'g-help-grid' },
      el('aside', { class: 'g-glass g-panel g-help-side', dataset: { g: 'panel-l' } },
        el('div', { class: 'g-card-head' }, el('h2', { text: 'Articles' }), hits), s.el, listBox, none),
      el('section', { class: 'g-glass g-panel g-help-main', dataset: { g: 'panel' } }, crumbs,
        el('p', { class: 'g-cap g-help-note' }, Kit.icon('info', 14), 'Links between articles open here, in Help.'), article, related),
      el('aside', { class: 'g-glass g-panel g-help-right', dataset: { g: 'panel-r' } },
        el('span', { class: 'g-lbl', text: 'On this page' }), onPage,
        el('span', { class: 'g-lbl', text: 'Text size' }), sizeSeg,
        el('div', { class: 'g-card g-help-bundle', dataset: { g: 'card' } }, bundled, el('span', { text: 'articles bundled with this version' }),
          el('p', { class: 'g-cap', text: 'Built into the app when it is built, so Help works with no internet. The packaged app carries the same folders that are listed here.' }),
          el('p', { class: 'g-cap', text: 'Drawn by the same Markdown reader as release notes. Online articles on the website are separate.' }))));

    function drawList() {
      const m = s.matcher();
      listBox.textContent = '';
      let n = 0;
      let group = '';
      for (const a of list) {
        if (!m.empty && !m.test(`${a.title} ${a.sub} ${texts.get(a.id) || ''}`)) continue;
        n++;
        if (a.group !== group) { group = a.group; listBox.append(el('div', { class: 'g-help-group', text: group })); }
        listBox.append(el('button', { type: 'button', class: `g-help-item${current && current.id === a.id ? ' is-on' : ''}`, role: 'listitem', 'aria-current': String(!!(current && current.id === a.id)), onclick: () => open(a.id) },
          el('b', { text: a.title }), a.sub ? el('span', { class: 'g-cap', text: a.sub }) : null));
      }
      hits.textContent = m.empty ? count(list.length, 'article', 'articles') : `${n} of ${list.length}`;
      none.hidden = n > 0;
    }
    function jump(anchor) {
      const t = anchor && article.querySelector(`#md-${CSS.escape(anchor)}`);
      if (t) t.scrollIntoView({ behavior: document.body.classList.contains('bsg-anim') ? 'smooth' : 'auto', block: 'start' });
    }
    async function open(id, anchor) {
      const a = await api.get(id);
      if (!a) { Kit.toast('That article is not in this copy of Help.', { error: true }); return; }
      current = a;
      const r = MD.parse(a.text, { from: a.id, emoji: ui.look ? ui.look().emoji !== false : true });
      crumbs.textContent = '';
      crumbs.append(el('span', { text: 'Help' }), el('span', { class: 'g-sep', text: '/' }), el('span', { text: a.group }), el('span', { class: 'g-sep', text: '/' }), el('b', { text: a.title }));
      article.textContent = '';
      article.append(drawBlocks(r.blocks, { openDoc: (d, an) => open(d, an), jump }));
      article.scrollTop = 0;
      onPage.textContent = '';
      for (const h of r.headings.slice(0, 30)) onPage.append(el('button', { type: 'button', class: `g-help-toc-i is-l${h.level}`, onclick: () => jump(h.id), text: h.text }));
      if (!r.headings.length) onPage.append(el('span', { class: 'g-cap', text: 'This article has no sections.' }));
      related.textContent = '';
      const same = list.filter((x) => x.group === a.group && x.id !== a.id).slice(0, 4);
      if (same.length) related.append(el('span', { class: 'g-lbl', text: 'Related' }), el('div', { class: 'g-help-rel' }, same.map((x) => el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => open(x.id) }, Kit.icon('file', 16), x.title))));
      drawList();
      if (anchor) requestAnimationFrame(() => jump(anchor));
    }
    return {
      el: view,
      openArticle: open,
      async shown() {
        if (list.length) return;
        list = await api.list();
        bundled.textContent = String(list.length);
        drawList();
        if (list.length) await open(list[0].id);
        // The search covers every article's words, read once in the background.
        for (const a of list) { const full = await api.get(a.id); if (full) texts.set(a.id, full.text); }
      },
      search: s,
    };
  }

  // ---------- What is new: the changelog ----------
  function newView() {
    let data = { versions: [] };
    const kinds = new Set();
    const pick = new Set();
    const from = el('input', { class: 'g-field', type: 'date', 'aria-label': 'From' });
    const to = el('input', { class: 'g-field', type: 'date', 'aria-label': 'To' });
    const chips = el('div', { class: 'g-help-chips', role: 'group', 'aria-label': 'Change types' });
    const s = Kit.search({ label: 'Filter the changelog', placeholder: 'Filter the changelog', onChange: () => draw() });
    const summary = el('p', { class: 'g-cap' });
    const listBox = el('div', { class: 'g-help-versions' });
    const none = el('p', { class: 'g-cap g-help-none', hidden: true, text: 'No release in this range matches the search and change type. Widen the dates or clear the search.' });
    for (const i of [from, to]) i.addEventListener('change', () => draw());
    let shown = [];
    const copyBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: async () => { await navigator.clipboard.writeText(asMarkdown()); Kit.toast('Copied this view of the changelog.'); } }, Kit.icon('copy', 16), 'Copy this view');
    const exportBtn = el('button', { type: 'button', class: 'g-btn is-tonal', onclick: () => {
      const a = el('a', { href: URL.createObjectURL(new Blob([asMarkdown()], { type: 'text/markdown' })), download: 'bambu-studio-glass-changelog.md' });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } }, Kit.icon('download', 16), 'Export this view');
    const view = el('div', { class: 'g-help-grid is-two' },
      el('aside', { class: 'g-glass g-panel g-help-side', dataset: { g: 'panel-l' } },
        el('div', { class: 'g-card-head' }, el('h2', { text: 'Filter' })), s.el,
        el('span', { class: 'g-lbl', text: 'Change type' }), chips,
        el('span', { class: 'g-lbl', text: 'Date range' }), el('div', { class: 'g-help-dates' }, el('label', {}, el('span', { text: 'From' }), from), el('label', {}, el('span', { text: 'To' }), to)),
        el('button', { type: 'button', class: 'g-btn is-text', onclick: () => { from.value = ''; to.value = ''; pick.clear(); s.clear(); drawChips(); draw(); } }, Kit.icon('undo', 16), 'Show everything')),
      el('section', { class: 'g-glass g-panel g-help-main', dataset: { g: 'panel' } },
        el('div', { class: 'g-help-chead' }, el('div', { class: 'g-grow' }, el('h2', { text: 'Changelog' }), summary), copyBtn, exportBtn),
        listBox, none));

    function drawChips() {
      chips.textContent = '';
      for (const k of [...kinds].sort()) {
        chips.append(el('button', { type: 'button', class: 'g-chip g-help-kind', 'aria-pressed': String(pick.has(k)), dataset: { kind: k }, onclick: () => { if (pick.has(k)) pick.delete(k); else pick.add(k); drawChips(); draw(); } }, pick.has(k) ? Kit.icon('check', 14) : null, k));
      }
    }
    function draw() {
      const m = s.matcher();
      listBox.textContent = '';
      shown = [];
      for (const [n, v] of data.versions.entries()) {
        const d = day(v.date);
        if (from.value && d < from.value) continue;
        if (to.value && d > to.value) continue;
        const entries = v.entries.filter((e) => (!pick.size || pick.has(e.cat)) && (m.empty || m.test(`${v.ver} ${e.text} ${e.short} ${e.cat}`)));
        if (!entries.length) continue;
        shown.push({ v, entries });
        const byKind = {};
        for (const e of v.entries) byKind[e.cat] = (byKind[e.cat] || 0) + 1;
        const counts = Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${c} ${k}`).join(', ');
        listBox.append(el('section', { class: `g-card g-help-ver${n === 0 ? ' is-latest' : ''}`, dataset: { g: 'card' } },
          el('div', { class: 'g-help-vhead' },
            el('b', { class: 'g-help-vnum', text: v.unreleased ? v.ver : `Version ${v.ver}` }),
            v.tag && facts.get(v.tag) && facts.get(v.tag).dish && !school() ? el('span', { class: 'g-chip g-help-vdish', title: 'This release\'s code name, from its release notes' }, Kit.icon('spark', 12), el('span', { text: facts.get(v.tag).dish.en }), el('span', { lang: 'zh-HK', text: facts.get(v.tag).dish.zh })) : null,
            v.tag && facts.get(v.tag) && facts.get(v.tag).build && facts.get(v.tag).build.seconds !== null ? el('span', { class: 'g-chip', title: 'From its release notes' }, Kit.icon('clock', 12), `Built in ${took(facts.get(v.tag).build.seconds)}`) : null,
            el('span', { class: 'g-cap', text: stamp(v.date) }),
            n === 0 && !v.unreleased ? el('span', { class: 'g-chip is-ok', text: 'Latest' }) : null,
            v.unreleased ? el('span', { class: 'g-chip', text: 'On main' }) : null,
            el('span', { class: 'g-spacer' }),
            el('span', { class: 'g-cap', text: counts })),
          el('ul', { class: 'g-help-entries' }, entries.slice(0, 60).map((e) => el('li', {},
            el('span', { class: 'g-help-cat', dataset: { kind: e.cat }, text: e.cat }),
            el('span', { class: 'g-grow', text: e.text }),
            el('button', { type: 'button', class: 'g-help-sha', title: `${e.sha}: opens the commit in your browser`, 'aria-label': `Commit ${e.short}, opens in your browser`, onclick: () => openWeb(`${REPO_URL}/commit/${e.sha}`) }, el('code', { text: e.short }), Kit.icon('arrow', 12))))),
          entries.length > 60 ? el('p', { class: 'g-cap', text: `${entries.length - 60} more changes in this release are not listed here.` }) : null));
      }
      const changes = shown.reduce((t, x) => t + x.entries.length, 0);
      summary.textContent = data.error ? data.error : `${count(shown.length, 'release', 'releases')} and ${count(changes, 'change', 'changes')} shown, of ${count(data.versions.length, 'release', 'releases')}. Made from the repository's history when this copy was built.`;
      none.hidden = shown.length > 0 || !!data.error;
    }
    function asMarkdown() {
      return ['# Bambu Studio Glass changelog', '', ...shown.flatMap(({ v, entries }) => [`## ${v.unreleased ? v.ver : `Version ${v.ver}`} (${day(v.date)})`, '', ...entries.map((e) => `- ${e.cat}: ${e.text} (${e.short})`), ''])].join('\n');
    }
    return {
      el: view,
      async shown() {
        // Shown again: the kept release notes may have grown, so the dish names are read again.
        if (data.versions.length || data.error) { await loadFacts(); draw(); return; }
        data = await api.changelog();
        await loadFacts();
        for (const v of data.versions) for (const e of v.entries) kinds.add(e.cat);
        drawChips();
        draw();
      },
    };
  }

  // ---------- Notes: release notes, drawn safely ----------
  function notesView() {
    let saved = { notes: [], at: null };
    let current = null;
    let loadedAt = null;
    const extra = [];
    let emoji = ui.look ? ui.look().emoji !== false : true;
    let showBlocked = true;
    const s = Kit.search({ label: 'Search notes', placeholder: 'Search the notes', onChange: () => drawList() });
    const listBox = el('div', { class: 'g-help-list', role: 'list', 'aria-label': 'Notes' });
    const none = el('p', { class: 'g-cap g-help-none', hidden: true, text: 'Nothing matches this search.' });
    const when = el('p', { class: 'g-cap' });
    const getBtn = el('button', { type: 'button', class: 'g-btn is-filled', dataset: { g: 'cta' }, onclick: () => refresh() }, Kit.icon('download', 16), 'Get the newest notes');
    const head = el('div', { class: 'g-help-nhead' });
    const blockedBox = el('div', { class: 'g-help-blocked' });
    const noteBody = el('article', { class: 'g-help-article', dataset: { size: 'm' } });
    const region = el('input', { class: 'g-field', type: 'text', maxlength: '60', value: 'Release notes', 'aria-label': 'Region label for screen readers' });
    region.addEventListener('input', () => noteBody.setAttribute('aria-label', region.value.trim() || 'Release notes'));
    noteBody.setAttribute('role', 'region'); noteBody.setAttribute('aria-label', 'Release notes');
    const sw = (checked, label, fn) => { const i = el('input', { type: 'checkbox', role: 'switch', 'aria-label': label }); i.checked = checked; i.addEventListener('change', () => fn(i.checked)); return el('label', { class: 'g-switch' }, i, el('span')); };
    const view = el('div', { class: 'g-help-grid' },
      el('aside', { class: 'g-glass g-panel g-help-side', dataset: { g: 'panel-l' } },
        el('div', { class: 'g-card-head' }, el('h2', { text: 'Notes and reports' })), s.el, getBtn, when, listBox, none),
      el('section', { class: 'g-glass g-panel g-help-main', dataset: { g: 'panel' } }, head, blockedBox, noteBody),
      el('aside', { class: 'g-glass g-panel g-help-right', dataset: { g: 'panel-r' } },
        el('span', { class: 'g-lbl', text: 'How this text is shown' }),
        el('ul', { class: 'g-help-rules' }, [
          'Words are drawn as text, never as page code.',
          'Raw HTML stays visible as text.',
          'Only https links stay links, and open in your browser.',
          'Pictures are named, not loaded.',
          'Headings are made smaller, so a note cannot shout.',
        ].map((t) => el('li', {}, Kit.icon('check', 14), t))),
        el('label', { class: 'g-help-field' }, el('span', { text: 'Region label for screen readers' }), region),
        el('div', { class: 'g-help-row' }, el('div', { class: 'g-grow' }, el('b', { text: 'Draw emoji shortcodes' }), el('span', { class: 'g-cap', text: 'Off shows the shortcode text, such as :tada:. Follows the emoji switch in Preferences, Comfort and focus.' })), sw(emoji, 'Draw emoji shortcodes', (v) => { emoji = v; drawNote(); })),
        el('div', { class: 'g-help-row' }, el('div', { class: 'g-grow' }, el('b', { text: 'Show what was blocked' }), el('span', { class: 'g-cap', text: 'A list above the note of everything that was not drawn as written.' })), sw(showBlocked, 'Show what was blocked', (v) => { showBlocked = v; drawNote(); }))));

    // The release's code name with its dish photo. School mode leaves the dish out.
    function dishCard(f) {
      if (!f.dish || school()) return [];
      const pic = el('figure', { class: 'g-help-dish-pic' }, el('span', { class: 'g-help-dish-wait' }, Kit.icon('image', 26)));
      const jp = el('span', { class: 'g-cap', hidden: true });
      const src = el('span', { class: 'g-cap', text: 'Photo from the public dim sum catalogue, kept on this computer after the first time.' });
      const id = f.id;
      photoFor(id).then((r) => {
        if (!current || current.id !== id || !r || !r.dish) return;
        if (r.dish.picture) pic.replaceChildren(el('img', { src: r.dish.picture, alt: `${r.dish.en}, the dish this release is named after` }));
        else { pic.replaceChildren(el('span', { class: 'g-help-dish-wait is-none' }, Kit.icon('box', 26), el('b', { text: 'No picture' }))); src.textContent = r.dish.why || 'No photo could be shown.'; }
        if (r.dish.jyutping) { jp.textContent = `Cantonese: ${r.dish.jyutping}`; jp.hidden = false; }
      });
      return [el('div', { class: 'g-help-dish', role: 'group', 'aria-label': 'Code name' },
        pic,
        el('div', { class: 'g-grow' },
          el('span', { class: 'g-lbl', text: 'Code name' }),
          el('b', { class: 'g-help-dish-en', text: f.dish.en }),
          el('span', { class: 'g-help-dish-zh', lang: 'zh-HK', text: f.dish.zh }),
          jp, src))];
    }
    function drawList() {
      const m = s.matcher();
      listBox.textContent = '';
      let n = 0;
      for (const x of saved.notes) {
        if (!m.empty && !m.test(`${x.title} ${x.body}`)) continue;
        n++;
        const f = facts.get(x.id);
        const dish = f && f.dish && !school() ? f.dish : null;
        const words = el('span', { class: 'g-help-itxt' }, el('b', { text: plainTitle(x.title) }),
          el('span', { class: 'g-cap', text: `${x.kind}, by ${x.by}${x.date ? `, ${day(x.date)}` : ''}${f && f.build && f.build.seconds !== null ? `, built in ${took(f.build.seconds)}` : ''}` }));
        listBox.append(el('button', { type: 'button', class: `g-help-item${dish ? ' has-dish' : ''}${current && current.id === x.id ? ' is-on' : ''}`, role: 'listitem', onclick: () => { current = x; drawList(); drawNote(); } },
          dish ? dishPic(x.id, 'g-help-ithumb') : null, words));
      }
      none.hidden = n > 0 || !saved.notes.length;
      if (!saved.notes.length) listBox.append(el('p', { class: 'g-cap', text: 'No notes kept yet. Get the newest notes reads the project\'s public releases on GitHub once and keeps them on this computer.' }));
      when.textContent = saved.at ? `Read from GitHub at ${stamp(saved.at)}.${saved.error ? ` The last try failed: ${saved.error}.` : ''}` : (saved.error ? `Could not read GitHub: ${saved.error}.` : 'Nothing is read from the internet until you press the button.');
    }
    function drawNote() {
      head.textContent = ''; blockedBox.textContent = ''; noteBody.textContent = '';
      if (!current) { noteBody.append(el('p', { class: 'g-cap', text: 'Pick a note on the left.' })); return; }
      head.append(el('span', { class: 'g-chip', text: current.kind }), el('h2', { text: plainTitle(current.title) }), el('span', { class: 'g-cap', text: `By ${current.by}${current.date ? `, ${stamp(current.date)}` : ''}` }));
      const f = facts.get(current.id);
      const bar = f ? buildBar(f, facts) : null;
      if (f) head.append(...dishCard(f), ...(bar ? [bar] : []));
      if (!current.body.trim()) {
        noteBody.append(el('div', { class: 'g-help-empty' }, Kit.icon('file', 28), el('b', { text: 'No notes were provided with this release.' }), el('span', { class: 'g-cap', text: 'The publisher sent an empty text. Nothing is made up to fill the space.' })));
        return;
      }
      const r = MD.parse(current.body, { emoji });
      if (showBlocked && r.blocked.length) {
        const seen = new Map();
        for (const b of r.blocked) seen.set(b.text, (seen.get(b.text) || 0) + 1);
        blockedBox.append(el('div', { class: 'g-card g-help-blockcard', dataset: { g: 'card' } },
          el('b', {}, Kit.icon('shield', 16), `${count(r.blocked.length, 'thing was', 'things were')} not drawn as written`),
          el('ul', {}, [...seen].map(([t, n]) => el('li', { text: n > 1 ? `${t} (${n} times)` : t })))));
      }
      noteBody.append(drawBlocks(r.blocks, { jump: () => {} }));
    }
    async function refresh() {
      getBtn.disabled = true;
      const got = await api.notes({ refresh: true });
      saved = { ...got, notes: [...extra, ...got.notes] };
      await loadFacts();
      getBtn.disabled = false;
      if (saved.error) Kit.toast(`The notes could not be read: ${saved.error}`, { error: true });
      if (!current && saved.notes.length) current = saved.notes[0];
      drawList(); drawNote();
    }
    return {
      el: view,
      async shown() {
        // Read the kept notes each time the page is shown: another part of the app may have kept newer ones.
        loadedAt = (async () => {
          const got = await api.notes();
          saved = { ...got, notes: [...extra, ...got.notes] };
          await loadFacts();
          if (current && !saved.notes.some((n) => n.id === current.id)) current = null;
          if (!current && saved.notes.length) current = saved.notes[0];
          drawList(); drawNote();
        })();
        return loadedAt;
      },
      // Open one kept note by its release tag, such as from Home's code name.
      async select(id) {
        await (loadedAt || this.shown());
        const x = saved.notes.find((n) => n.id === id);
        if (x) { current = x; drawList(); drawNote(); }
      },
      // A note handed in by another part of the app (or a picture of this page), listed first.
      showNote(note) { extra.unshift(note); saved = { ...saved, notes: [note, ...saved.notes] }; current = note; drawList(); drawNote(); },
    };
  }

  ui.onShow('help', (detail) => {
    show((detail && detail.part) || part);
    if (detail && detail.note && part === 'notes') views.notes.select(String(detail.note));
  });

  // ---------- This copy's version on Home ----------
  let about = null;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function updated(iso) {
    const d = new Date(iso);
    const zone = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName');
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${zone ? zone.value : ''}`.trim();
  }
  async function provenance() {
    const head = document.querySelector('#ws-home .g-hm-head');
    if (!head || head.querySelector('.g-prov')) return;
    about = about || await api.about();
    // Packaged: the time the release build stamped. A checkout: its newest commit. Never this session's start or the clock.
    const when = about.builtAt || about.commitAt;
    const source = about.builtAt ? 'the time the release build was made' : 'the newest commit in this checkout';
    const missing = !about.version || !when;
    head.append(el('div', { class: `g-prov${missing ? ' is-missing' : ''}`, role: 'group', tabindex: '0', 'aria-label': 'This copy of the app. Shift+F10 for its menu.' },
      el('span', { class: 'g-prov-ver', title: about.packaged ? `Release build${about.run ? ` ${about.run}` : ''}` : 'Run from a checkout, not an installed release' },
        el('i', { class: 'g-prov-dot', 'aria-hidden': 'true' }), `Version ${about.version || 'unknown'}`),
      el('span', { class: 'g-prov-time', title: when ? `From ${source}. In UTC: ${new Date(when).toISOString().replace('.000', '')}` : 'No build time was stamped, so none is shown.' },
        when ? `Updated ${updated(when)}` : 'Update time unknown'),
      el('span', { class: 'g-prov-sha', title: 'The commit this copy was built from' }, about.commit ? `Build ${about.commit.slice(0, 7)}` : 'Build unknown'),
      el('button', { type: 'button', class: 'g-btn is-text g-prov-new', onclick: () => ui.showWorkspace('help', { part: 'new' }) }, Kit.icon('spark', 14), 'What is new')));
    // This copy's code name, when its release notes are kept on this computer. School mode leaves it out.
    const mine = dsApi && !school() ? await dsApi.mine().catch(() => null) : null;
    const prov = head.querySelector('.g-prov');
    if (mine && mine.dish && prov && !prov.querySelector('.g-prov-dish')) {
      prov.insertBefore(el('button', { type: 'button', class: 'g-prov-dish', title: 'This version\'s code name. Opens its release notes.', onclick: () => ui.showWorkspace('help', { part: 'notes', note: mine.id }) },
        Kit.icon('spark', 12), el('span', { text: mine.dish.en }), el('span', { lang: 'zh-HK', text: mine.dish.zh })), prov.querySelector('.g-prov-time'));
    }
  }
  // The build commit can be hidden on Home (Preferences, General, or the line's own menu). Pointing at the
  // version still shows it, and Copy the version line keeps it.
  const commitShown = () => !(ui.prefs && ui.prefs().homeCommit === false);
  function lineText() {
    if (!about) return '';
    const when = about.builtAt || about.commitAt;
    return [`Version ${about.version || 'unknown'}`, when ? `Updated ${updated(when)}` : 'Update time unknown', about.commit ? `Build ${about.commit.slice(0, 7)}` : 'Build unknown'].join(', ');
  }
  function applyCommit(animate) {
    const prov = document.querySelector('#ws-home .g-prov');
    if (!prov) return;
    const sha = prov.querySelector('.g-prov-sha');
    const ver = prov.querySelector('.g-prov-ver');
    const show = commitShown();
    if (ver && about) ver.title = `${about.packaged ? `Release build${about.run ? ` ${about.run}` : ''}` : 'Run from a checkout, not an installed release'}${show ? '' : `. Build ${about.commit ? about.commit.slice(0, 7) : 'unknown'}`}`;
    if (!sha || sha.hidden === !show) return;
    if (show) { sha.hidden = false; if (animate) sha.classList.add('is-back'); setTimeout(() => sha.classList.remove('is-back'), 700); return; }
    if (!animate) { sha.hidden = true; return; }
    sha.classList.add('is-leaving');
    setTimeout(() => { sha.classList.remove('is-leaving'); sha.hidden = !commitShown(); }, 420);
  }
  async function setCommit(on) {
    const r = await ui.setPref('homeCommit', on);
    if (r && r.ok) ui.settingToast(on ? 'The build commit shows on Home again.' : 'The build commit is hidden on Home. Point at the version to see it.', 'homeCommit');
  }
  function provMenu(x, y) {
    const shown = commitShown();
    Kit.menu(x, y, [
      { label: 'Copy the version line', icon: 'copy', run: async () => { await navigator.clipboard.writeText(lineText()).catch(() => {}); Kit.toast('The version line is copied.'); } },
      { label: shown ? 'Hide the build commit' : 'Show the build commit', icon: 'eye', run: () => setCommit(!shown) },
      { sep: true },
      { label: 'What is new', icon: 'spark', run: () => ui.showWorkspace('help', { part: 'new' }) },
    ], { label: 'This copy of the app' });
  }
  document.addEventListener('contextmenu', (e) => {
    const prov = e.target.closest && e.target.closest('#ws-home .g-prov');
    if (!prov || e.target.closest('button')) return;
    e.preventDefault();
    provMenu(e.clientX, e.clientY);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return;
    const prov = document.activeElement && document.activeElement.closest && document.activeElement.closest('#ws-home .g-prov');
    if (!prov) return;
    e.preventDefault();
    const r = prov.getBoundingClientRect();
    provMenu(r.left + 20, r.bottom);
  }, true);
  if (ui.onPrefs) ui.onPrefs(() => applyCommit(true));

  ui.onShow('home', () => { provenance().then(() => applyCommit(false)); });
  provenance().then(() => applyCommit(false));

  ui.help = { show: (k) => ui.showWorkspace('help', { part: k }), drawBlocks, stamp, views: () => views };
  ui.addCommand({ label: 'Open Help', key: 'F1', run: () => ui.showWorkspace('help', { part: 'help' }) });
  ui.addCommand({ label: 'What is new in this version', run: () => ui.showWorkspace('help', { part: 'new' }) });
  ui.addCommand({ label: 'Release notes', run: () => ui.showWorkspace('help', { part: 'notes' }) });
  document.addEventListener('keydown', (e) => { if (e.key === 'F1' && !e.ctrlKey && !e.altKey) { e.preventDefault(); ui.showWorkspace('help', { part: 'help' }); } });
})();

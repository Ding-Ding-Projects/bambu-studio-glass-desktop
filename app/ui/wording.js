// Language modes in the window: English, Cantonese, or both. Every text the app shows stays
// English in the code; this swaps what is drawn, using the wording file through lib/wording.js.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const api = window.bsg;
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const W = window.BsgWording;
  const C = window.BsgComfort;

  let words = null;
  let mode = 'en';
  let layout = 'under';
  const orig = new WeakMap();      // text node -> the English it held
  const drawn = new WeakMap();     // text node -> what this file put there
  const origAttr = new WeakMap();  // element -> { attribute: English }
  const hinted = new Set();        // elements given a Cantonese hover label
  const bi = new WeakSet();        // text nodes shown as English over Cantonese
  const ATTRS = ['placeholder', 'aria-label', 'title'];
  const SKIP = 'script, style, textarea, code, pre, [data-no-words], [contenteditable], .g-mono, canvas, svg';

  const skip = (node) => { const p = node.parentElement; return !p || !!p.closest(SKIP); };

  function textNode(node) {
    if (skip(node)) return;
    let en = orig.get(node);
    if (en === undefined || node.data !== drawn.get(node)) { en = node.data; orig.set(node, en); }
    const p = node.parentElement;
    // Playful wording and your own words change the English drawn, never the text looked up.
    const playEn = C.voiced(en, look.playfulEn, 'en');
    const display = C.useWords(ownWords, playEn ?? en);
    const yue = C.voiced(en, look.playfulYue, 'yue');
    // The rail is too narrow for side by side, so it always stacks the two languages.
    const out = W.show(words, en, mode, layout === 'beside' && p.closest('.g-rail') ? 'under' : layout, { display, yue: yue ?? undefined });
    if (out.text !== node.data) node.data = out.text;
    drawn.set(node, out.text);
    // Only a line this file split in two turns on line breaks; the page's own spacing is left alone.
    if (out.text !== en && out.text.includes('\n')) { bi.add(node); p.classList.add('g-bi'); }
    else if (bi.has(node)) { bi.delete(node); if (![...p.childNodes].some((c) => bi.has(c))) p.classList.remove('g-bi'); }
    if (out.hint) {
      if (!p.hasAttribute('title') || hinted.has(p)) { p.setAttribute('title', out.hint); p.dataset.yueHint = ''; hinted.add(p); }
    } else if (hinted.has(p)) { p.removeAttribute('title'); delete p.dataset.yueHint; hinted.delete(p); }
  }

  function attrs(elm) {
    if (elm.closest(SKIP)) return;
    let saved = origAttr.get(elm);
    for (const a of ATTRS) {
      if (a === 'title' && hinted.has(elm)) continue;
      const now = elm.getAttribute(a);
      if (now == null) continue;
      if (!saved) { saved = {}; origAttr.set(elm, saved); }
      const mine = saved[`~${a}`];
      if (saved[a] === undefined || now !== mine) saved[a] = now;
      let out = saved[a];
      if (mode !== 'en') {
        const y = W.yueOf(words, saved[a]);
        if (y != null) out = mode === 'yue' || a === 'aria-label' ? (mode === 'yue' ? y : `${saved[a]}, ${y}`) : `${saved[a]} · ${y}`;
      }
      saved[`~${a}`] = out;
      if (out !== now) elm.setAttribute(a, out);
    }
  }

  const FILTER = { acceptNode: (n) => (n.nodeType === 1 && n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) };
  function walk(rootNode) {
    if (rootNode.nodeType === 3) { textNode(rootNode); return; }
    if (rootNode.nodeType !== 1 || rootNode.matches(SKIP)) return;
    attrs(rootNode);
    const tw = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, FILTER);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { if (n.nodeType === 3) textNode(n); else attrs(n); }
  }

  // Changes from the app arrive in bursts; they are drawn again once per frame.
  const pending = new Set();
  let frame = 0;
  const inScope = (n) => { if (full) return true; const e = n.nodeType === 1 ? n : n.parentElement; return !!(e && e.closest('#toasts, .g-toast, .g-dialog')); };
  const observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') { if (m.target.data !== drawn.get(m.target) && inScope(m.target)) pending.add(m.target); }
      else if (m.type === 'attributes') { if (inScope(m.target)) pending.add(m.target); }
      else for (const n of m.addedNodes) if (inScope(n) || (n.nodeType === 1 && n.querySelector && n.querySelector('.g-toast, .g-dialog'))) pending.add(n);
    }
    if (!frame && pending.size) frame = requestAnimationFrame(flush);
  });
  function flush() {
    frame = 0;
    observer.disconnect();
    for (const n of pending) if (n.isConnected) walk(n);
    pending.clear();
    if (active) watch();
  }
  const watch = () => observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });

  // What the window draws now: the language in force (a schedule rule or School mode may change
  // it), the playful levels and your own words file.
  let look = {};
  let ownWords = null;
  let ownSrc = null;
  let full = false;     // every text on screen is redrawn
  let active = false;   // anything at all is redrawn; with only playful wording, notices and dialogs
  let state = '';
  function apply() {
    look = ui.look();
    if (look.wordsEntries !== ownSrc) { ownSrc = look.wordsEntries; ownWords = C.makeWords(ownSrc); state = ''; }
    let nextMode = W.MODES.includes(look.language) ? look.language : 'en';
    if (nextMode !== 'en' && !words) nextMode = 'en';
    const nextLayout = W.LAYOUTS.includes(look.languageLayout) ? look.languageLayout : 'under';
    const key = [nextMode, nextLayout, look.playfulEn, look.playfulYue, !!ownWords].join('|');
    if (key === state) return;
    state = key;
    const wasActive = active;
    mode = nextMode; layout = nextLayout;
    full = mode !== 'en' || !!ownWords;
    active = full || Number(look.playfulEn) !== 1;
    document.documentElement.lang = mode === 'yue' ? 'yue-HK' : 'en';
    document.body.dataset.lang = mode;
    observer.disconnect();
    if (active || wasActive) walk(document.body);
    if (active) watch();
  }

  // Counts the text on screen now and lists what has no Cantonese yet.
  function check() {
    const seen = new Set();
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n = tw.nextNode();
    while (n) {
      const p = n.parentElement;
      if (p && !p.closest(SKIP) && !p.closest('[hidden]') && p.getClientRects().length) {
        const en = (orig.get(n) ?? n.data).trim();
        if (en && /[A-Za-z]{2}/.test(en) && en.length <= 120) seen.add(en);
      }
      n = tw.nextNode();
    }
    return W.coverage(words, [...seen]);
  }
  async function wordingCheck() {
    if (!words) { Kit.toast('The Cantonese wording file could not be read, so only English shows.', { tone: 'warn' }); return; }
    const c = check();
    const pct = c.total ? Math.round((c.done / c.total) * 100) : 100;
    const search = Kit.search({ label: 'texts with no Cantonese', placeholder: 'Search English-only texts', onChange: () => draw() });
    const list = el('div', { class: 'g-wd-list', role: 'list' });
    const draw = () => {
      const m = search.matcher();
      list.textContent = '';
      const shown = c.missing.filter((t) => m.test(t)).sort();
      for (const t of shown.slice(0, 200)) list.append(el('div', { class: 'g-wd-row', role: 'listitem', dataset: { noWords: '' } }, Kit.icon('globe', 16), el('span', { text: t })));
      if (!shown.length) list.append(el('p', { class: 'g-cap', text: c.missing.length ? 'No English-only text matches this search.' : 'Every text on this screen has Cantonese.' }));
    };
    draw();
    const ring = el('div', { class: 'g-wd-ring', role: 'img', 'aria-label': `${pct} percent has Cantonese` }, el('b', { text: `${pct}%` }));
    ring.style.setProperty('--p', String(pct));
    await Kit.dialog({
      title: 'Wording on this screen', wide: true,
      body: [
        el('div', { class: 'g-wd-head', dataset: { noWords: '' } },
          ring,
          el('div', {}, el('h3', { text: `${c.done} of ${c.total} texts have Cantonese` }),
            el('p', { class: 'g-cap', text: 'The rest shows its English text. The wording lives in ui/i18n/yue-HK.json, apart from the code.' }))),
        search.el, list,
      ],
      actions: [{ label: 'Close', value: true, kind: 'tonal', icon: 'check' }],
    });
  }

  ui.onPrefs(() => apply());
  ui.wording = { check, wordingCheck, mode: () => mode, yueOf: (t) => W.yueOf(words, t) };
  ui.addCommand({ label: 'Language: English', when: () => mode !== 'en', run: () => ui.setPref('language', 'en') });
  ui.addCommand({ label: 'Language: Cantonese, 廣東話', when: () => mode !== 'yue', run: () => ui.setPref('language', 'yue') });
  ui.addCommand({ label: 'Language: Bilingual', when: () => mode !== 'both', run: () => ui.setPref('language', 'both') });
  ui.addCommand({ label: 'Check the wording on this screen', run: wordingCheck });

  api.wording().then((data) => {
    const r = W.load(data);
    if (r.ok) words = r.words;
    state = '';
    apply();
  }).catch(() => {});
})();

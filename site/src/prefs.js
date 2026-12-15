// Language, voice and comfort settings for the project website: three language modes,
// a playful level for English and one for Cantonese, emoji beside dialog titles, your own
// words file, School mode, the spoken narrator, settings on a schedule, five focus modes,
// the dim sum surprise, the clean-up reminder, a name of your own for the website, short
// action sounds, a words file dropped anywhere on the window, and a first-run setup guide. No dependencies; nothing is sent anywhere.
// Everything is kept in this browser (localStorage and sessionStorage) and works per visitor.
// Loads after site.js and uses window.BSG.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const B = window.BSG;
  if (!B || !window.BSG_CORE) return;
  const { $, $$, icon, esc, toast, wireCombo } = B;
  const root = document.documentElement;
  const DATA = window.BSG_WORDS || { yue: {}, patterns: [], voice: {}, voicePatterns: [] };
  const DISH = window.BSG_DIMSUM || { dishes: [] };
  const { SET_OPTS, HM, YMD, LIMIT, checkWords, validRule, ruleOn, weekBars, forceNow } = window.BSG_CORE;
  // the security key lock, loaded on the Settings page only
  const SK = () => window.BSG_SECKEY;
  const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const KEY = { prefs: 'bsg-site-prefs', school: 'bsg-school', words: 'bsg-words', wlock: 'bsg-words-lock', wopen: 'bsg-words-open', mess: 'bsg-mess', drawn: 'bsg-dimsum-drawn', momentum: 'bsg-momentum', visited: 'bsg-visited' };
  const SHIPPED_SCHOOL = 'School mode';
  const HOUR = 3600000;
  const LANGS = ['en', 'yue', 'both'];
  const DEF = {
    lang: 'en', funEn: 5, funYue: 5, emoji: true,
    narr: { on: false, lang: 'en', voiceEn: '', voiceYue: '', rate: 1, pitch: 1 },
    focus: { focus: false, low: false, time: false, one: false, momentum: false },
    mess: { on: true, quiet: false, from: '22:00', to: '07:00' },
    rules: [],
    name: '', names: [],
    sound: { on: true, vol: 0.5 },
  };


  // ---------------------------------------------------------------- storage
  const get = (k, store = localStorage) => { try { return JSON.parse(store.getItem(k) || 'null'); } catch { return null; } };
  const put = (k, v, store = localStorage) => { try { store.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const clamp = (n, lo, hi, d) => (Number.isFinite(Number(n)) ? Math.min(hi, Math.max(lo, Number(n))) : d);
  // A name of your own for this website: plain text, one line, at most 40 characters.
  const cleanName = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '');
  function loadPrefs() {
    const s = get(KEY.prefs) || {};
    const p = {
      lang: LANGS.includes(s.lang) ? s.lang : DEF.lang,
      funEn: Math.round(clamp(s.funEn, 1, 5, 5)), funYue: Math.round(clamp(s.funYue, 1, 5, 5)),
      emoji: s.emoji !== false,
      narr: Object.assign({}, DEF.narr, s.narr || {}),
      focus: Object.assign({}, DEF.focus, s.focus || {}),
      mess: Object.assign({}, DEF.mess, s.mess || {}),
      rules: Array.isArray(s.rules) ? s.rules.filter(validRule).slice(0, 50) : [],
      name: cleanName(s.name),
      names: Array.isArray(s.names) ? [...new Set(s.names.map(cleanName).filter(Boolean))].slice(0, 5) : [],
      sound: { on: s.sound?.on !== false, vol: clamp(s.sound?.vol, 0, 1, DEF.sound.vol) },
    };
    p.narr.rate = clamp(p.narr.rate, 0.5, 2, 1);
    p.narr.pitch = clamp(p.narr.pitch, 0, 2, 1);
    if (!LANGS.includes(p.narr.lang)) p.narr.lang = 'en';
    return p;
  }
  let prefs = loadPrefs();
  const savePrefs = (patch) => { prefs = Object.assign({}, prefs, patch); put(KEY.prefs, prefs); refresh(); };

  // School mode lives in its own record, shared by every tab of this website and watched live.
  function loadSchool() {
    const s = get(KEY.school);
    if (s === null) return { on: false, name: '', lock: null, unreadable: false };
    if (typeof s !== 'object' || Array.isArray(s)) return { on: false, name: '', lock: null, unreadable: true };
    return { on: s.on === true, name: typeof s.name === 'string' ? s.name.slice(0, 40) : '', lock: s.lock && typeof s.lock === 'object' ? s.lock : null, unreadable: false };
  }
  let school = loadSchool();
  const schoolName = () => school.name.trim() || SHIPPED_SCHOOL;
  const saveSchool = (patch) => { const was = school.on; school = Object.assign({}, school, patch, { unreadable: false }); put(KEY.school, { on: school.on, name: school.name, lock: school.lock }); if (was !== school.on) schoolWave(); refresh(); };
  // Turning it on or off here or in another tab sends a ripple down the page as the rows come back in.
  let waveTimer = 0;
  function schoolWave() {
    if (root.dataset.motion !== 'full') return;
    clearTimeout(waveTimer);
    root.classList.remove('schoolwave'); void root.offsetWidth; root.classList.add('schoolwave');
    waveTimer = setTimeout(() => root.classList.remove('schoolwave'), 1600);
  }

  // ---------------------------------------------------------------- your own words file
  // Schema 1: {"schemaVersion": 1, "entries": {"ordinary words": "your words", ...}}
  // At most 256 KiB of UTF-8, nesting depth 8, keys up to 160 characters, values up to 1000.
  let words = null; // { map, re } or null
  let wordsNote = '';
  function setWords(entries) {
    if (!entries) { words = null; return; }
    const lower = new Map();
    for (const [k, v] of Object.entries(entries)) { if (!lower.has(k.toLowerCase())) lower.set(k.toLowerCase(), v); }
    const keys = Object.keys(entries).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    words = { exact: entries, lower, re: new RegExp(`(?<![\\p{L}\\p{N}_])(?:${keys.join('|')})(?![\\p{L}\\p{N}_])`, 'giu') };
  }
  function loadWords() {
    const raw = localStorage.getItem(KEY.words);
    if (raw === null) { setWords(null); return; }
    try { setWords(checkWords(raw)); }
    catch { try { localStorage.removeItem(KEY.words); } catch { /* nothing to clear */ } setWords(null); wordsNote = 'corrupt'; }
  }
  loadWords();
  const fitCase = (found, to) => {
    if (found.length > 1 && found === found.toUpperCase() && found !== found.toLowerCase()) return to.toUpperCase();
    if (found[0] && found[0] !== found[0].toLowerCase()) return to.charAt(0).toUpperCase() + to.slice(1);
    return to;
  };
  // Words behind a lock: with a lock set, the words file shows only in a tab signed in to it.
  // The lock is kept like School mode's (a salted digest, or a security key's public half); the
  // tab's sign-in is a tag in sessionStorage, so it ends when the tab closes.
  const loadWlock = () => { const l = get(KEY.wlock); return l && typeof l === 'object' && !Array.isArray(l) && ['pin', 'password', 'key'].includes(l.kind) ? l : null; };
  let wlock = loadWlock();
  const wlTag = (l) => (l ? String(l.kind === 'key' ? l.id : l.salt) : '');
  const wordsOpen = () => !wlock || get(KEY.wopen, sessionStorage) === wlTag(wlock);
  let wlDraw = () => {};
  const useWords = (s) => (words && !school.on && wordsOpen() ? s.replace(words.re, (m) => (Object.prototype.hasOwnProperty.call(words.exact, m) ? words.exact[m] : fitCase(m, words.lower.get(m.toLowerCase()) ?? m))) : s);

  // ---------------------------------------------------------------- wording: language, playful level, words
  const lang = () => (school.on ? 'en' : (override.lang || prefs.lang));
  const fill = (tpl, m) => tpl.replace(/\{\$(\d)\}/g, (_, n) => yueOf(m[n] || '') || m[n] || '').replace(/\$(\d)/g, (_, n) => m[n] || '');
  function yueOf(core) {
    if (Object.prototype.hasOwnProperty.call(DATA.yue, core)) return DATA.yue[core];
    for (const p of DATA.patterns || []) { const m = new RegExp(p.re).exec(core); if (m) return fill(p.yue, m); }
    return null;
  }
  // Patterns marked anywhere voice page text too; the rest voice notices only, so a button never jokes.
  function voiced(core, l, notice = false) {
    if (school.on) return l === 'yue' ? null : null;
    const lvl = (l === 'en' ? prefs.funEn : prefs.funYue) - 1;
    const v = DATA.voice?.[core];
    // A voice marked notice is a reason a check gives; the same words shown in the page stay plain.
    if (v && v[l] && (notice || !v.notice)) return v[l][lvl] ?? null;
    for (const p of DATA.voicePatterns || []) {
      if (!notice && !p.anywhere) continue;
      const m = new RegExp(p.re).exec(core);
      if (m && p[l]) return fill(p[l][lvl], m).replace(/([.!?])\. /g, '$1 ').replace(/([。！？])。/g, '$1');
    }
    return null;
  }
  const SHIPPED_NAME = 'Bambu Studio Glass';
  const appName = () => (prefs.name && !school.on ? prefs.name : '');
  const renamed = (s) => {
    let o = school.name.trim() ? s.replace(/School mode/g, school.name.trim()).replace(/school mode/g, school.name.trim()).replace(/上學模式/g, school.name.trim()) : s;
    const n = appName();
    if (n && o.includes(SHIPPED_NAME)) o = o.split(SHIPPED_NAME).join(n);
    return o;
  };
  // One shipped English string in, what this visitor sees out: { main, second }.
  // Text that word() already changed is kept as it is, so a notice voiced before it was shown is never voiced twice.
  const made = new Set();
  const mark = (from, to) => { if (to !== from && made.size < 5000) made.add(to); return to; };
  function word(core, notice = false) {
    if (made.has(core)) return { main: core, second: '' };
    const en = renamed(useWords(voiced(core, 'en', notice) ?? core));
    const l = lang();
    if (l === 'en') return { main: en, second: '' };
    const y = voiced(core, 'yue', notice) ?? yueOf(core);
    const yue = y == null ? null : renamed(useWords(y));
    if (l === 'yue') return { main: yue ?? en, second: '' };
    return { main: en, second: yue && yue !== en ? yue : '' };
  }
  const say = (core) => mark(core, word(core).main);
  const sayBoth = (core) => { const w = word(core); return mark(core, w.second ? `${w.main} · ${w.second}` : w.main); };

  const SKIP = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'KBD', 'TEXTAREA', 'NOSCRIPT', 'SAMP', 'TIME']);
  const orig = new WeakMap();
  const origAttr = new WeakMap();
  const second = new WeakMap();
  const ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
  const skipped = (el) => !el || el.closest('.bi, [data-no-words], [translate="no"], code, pre, kbd, samp');
  function textNode(t) {
    const p = t.parentElement;
    if (!p || SKIP.has(p.tagName) || skipped(p)) return;
    if (!orig.has(t)) orig.set(t, t.data);
    const o = orig.get(t);
    const core = o.trim();
    if (!core || !/[A-Za-z㐀-鿿]/.test(core)) return;
    const w = word(core, !!p.closest('.toasts, .atext'));
    const lead = o.slice(0, o.indexOf(core));
    const next = lead + w.main + o.slice(lead.length + core.length);
    if (t.data !== next) t.data = next;
    let s = second.get(t);
    if (w.second && w.second !== w.main) {
      if (!s || !s.isConnected) { s = document.createElement('span'); s.className = 'bi'; s.lang = 'zh-HK'; t.after(s); second.set(t, s); }
      s.classList.toggle('long', core.length > 70);
      if (s.textContent !== w.second) s.textContent = w.second;
    } else if (s) { s.remove(); second.delete(t); }
  }
  function attrs(el) {
    let o = origAttr.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      if (!o) { o = {}; origAttr.set(el, o); }
      if (!(a in o)) o[a] = el.getAttribute(a);
      const core = o[a].trim();
      if (!core) continue;
      const w = word(core);
      const v = w.second ? `${w.main} · ${w.second}` : w.main;
      if (el.getAttribute(a) !== v) el.setAttribute(a, v);
    }
  }
  function paint(scope) {
    if (!scope) return;
    if (scope.nodeType === 3) { textNode(scope); return; }
    if (scope.nodeType !== 1 || skipped(scope)) return;
    const tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    const list = [];
    while (tw.nextNode()) list.push(tw.currentNode);
    list.forEach(textNode);
    if (scope.matches?.('[aria-label],[title],[placeholder],[alt]')) attrs(scope);
    $$('[aria-label],[title],[placeholder],[alt]', scope).forEach((el) => { if (!skipped(el)) attrs(el); });
  }
  let titleOrig = document.title;
  function paintAll() {
    paint(document.body);
    document.title = titleOrig.split(' · ').map(say).join(' · ');
    root.lang = lang() === 'yue' ? 'zh-HK' : 'en';
    root.dataset.lang = lang();
  }

  // ---------------------------------------------------------------- live regions: narrator and new nodes
  const live = (el) => el?.closest?.('[role="status"],[role="alert"],[aria-live]');
  const mo = new MutationObserver((recs) => {
    const regions = new Set();
    for (const r of recs) {
      for (const n of r.addedNodes) { if (n.nodeType === 1 && n.classList.contains('bi')) continue; paint(n); emojiIn(n); }
      const reg = live(r.target.nodeType === 1 ? r.target : r.target.parentElement);
      if (reg && [...r.addedNodes].some((n) => !(n.nodeType === 1 && n.classList.contains('bi')))) regions.add(reg);
    }
    mo.takeRecords();
    for (const reg of regions) narrateRegion(reg);
  });

  // ---------------------------------------------------------------- emoji beside dialog titles
  function emojiIn(scope) {
    const els = scope.nodeType === 1 ? [...(scope.matches?.('[data-emoji]') ? [scope] : []), ...$$('[data-emoji]', scope)] : [];
    for (const el of els) {
      let e = el.querySelector(':scope > .emo');
      if (prefs.emoji) {
        if (!e) { e = document.createElement('span'); e.className = 'emo'; e.setAttribute('aria-hidden', 'true'); el.prepend(e); }
        e.textContent = el.dataset.emoji;
      } else if (e) e.remove();
    }
  }

  // ---------------------------------------------------------------- narrator
  const synth = window.speechSynthesis;
  let voices = [];
  const enVoices = () => voices.filter((v) => /^en(-|_|$)/i.test(v.lang));
  const yueVoices = () => voices.filter((v) => /^(yue|zh-HK|zh_HK)/i.test(v.lang) || /cantonese|粵|廣東/i.test(v.name));
  const pickVoice = (list, uri) => (uri && list.find((v) => v.voiceURI === uri)) || list.find((v) => v.default) || list[0] || null;
  const queue = [];
  let speaking = false;
  const lastBy = new Map();
  function speakNext() {
    if (!synth || speaking || !queue.length) return;
    const { text, l } = queue.shift();
    const list = l === 'yue' ? yueVoices() : enVoices();
    const v = pickVoice(list, l === 'yue' ? prefs.narr.voiceYue : prefs.narr.voiceEn);
    if (!v && l === 'yue') { speakNext(); return; }
    const u = new SpeechSynthesisUtterance(text);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = l === 'yue' ? 'zh-HK' : 'en-GB';
    u.rate = prefs.narr.rate; u.pitch = prefs.narr.pitch;
    speaking = true;
    u.onend = u.onerror = () => { speaking = false; speakNext(); };
    synth.speak(u);
  }
  // Speaks one event, English then Cantonese when both are picked, one line at a time.
  // A newer line of the same kind replaces one that has not started yet.
  function narrate(en, yue, kind = 'event', urgent = false) {
    if (!synth || !prefs.narr.on) return;
    const now = Date.now();
    if (!urgent && now - (lastBy.get(kind) || 0) < 2500) {
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].kind === kind) queue.splice(i, 1);
    }
    lastBy.set(kind, now);
    const l = school.on ? 'en' : prefs.narr.lang;
    if (l !== 'yue') queue.push({ text: en, l: 'en', kind });
    if (l !== 'en' && yue) queue.push({ text: yue, l: 'yue', kind });
    while (queue.length > 4) queue.shift();
    speakNext();
  }
  function textIn(el, l) {
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const out = [];
    while (tw.nextNode()) {
      const t = tw.currentNode;
      if (t.parentElement?.closest('.bi, .emo, [aria-hidden="true"]')) continue;
      const core = (orig.get(t) ?? t.data).trim();
      if (!core) continue;
      if (l === 'en') out.push(renamed(useWords(voiced(core, 'en') ?? core)));
      else { const y = voiced(core, 'yue') ?? yueOf(core); out.push(y == null ? '' : renamed(useWords(y))); }
    }
    return out.filter(Boolean).join(' ');
  }
  function narrateRegion(reg) {
    if (!prefs.narr.on || reg.hidden || reg.closest('[hidden]')) return;
    const en = textIn(reg, 'en');
    if (!en) return;
    const yue = textIn(reg, 'yue');
    narrate(en, yue && yue !== en ? yue : '', reg.id || reg.className || 'region', reg.getAttribute('role') === 'alert');
  }

  // ---------------------------------------------------------------- schedule
  let override = {};
  // Later rules in the list win when two set the same thing. Base settings are never changed.
  function schedule() {
    const o = {};
    const on = [];
    for (const r of prefs.rules) if (ruleOn(r)) { o[r.setting] = r.value; on.push(r); }
    if (school.on) delete o.lang;
    if (prefs.focus.low) { const m = o.motion || (get('bsg-site-settings') || {}).motion || 'device'; if (m === 'full' || m === 'device') o.motion = 'reduced'; }
    const changed = JSON.stringify(o) !== JSON.stringify(override);
    override = o;
    window.BSG_OVERRIDE = Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'lang'));
    B.reapply?.();
    return { changed, on };
  }

  // ---------------------------------------------------------------- focus modes
  let clockEl = null;
  const pageStart = Date.now();
  function focusModes() {
    const f = prefs.focus;
    for (const k of Object.keys(DEF.focus)) { if (f[k]) root.dataset['f' + k[0].toUpperCase() + k.slice(1)] = '1'; else delete root.dataset['f' + k[0].toUpperCase() + k.slice(1)]; }
    // Time awareness: the time now and how long this page has been open.
    if (f.time && !clockEl) {
      clockEl = document.createElement('span');
      clockEl.className = 'clock glass';
      clockEl.setAttribute('role', 'timer');
      clockEl.setAttribute('aria-live', 'off');
      $('.top .grow')?.after(clockEl);
    } else if (!f.time && clockEl) { clockEl.remove(); clockEl = null; }
    tickClock();
    oneThing();
    momentum();
  }
  function tickClock() {
    if (!clockEl) return;
    const mins = Math.floor((Date.now() - pageStart) / 60000);
    const time = B.when(Date.now(), 'hm');
    clockEl.innerHTML = `${icon('clock', 's')}<span>${esc(time)}</span><span class="cap">${esc(say(mins < 1 ? 'Open under a minute' : mins === 1 ? 'Open 1 minute' : `Open ${mins} minutes`))}</span>`;
  }
  // One thing at a time: the parts of the page show one after another, with a bar to move on.
  let oneAt = 0;
  let oneBar = null;
  function parts() { const m = $('main'); return m ? [...m.children].filter((c) => !c.matches('.head, noscript, script, .onebar, .momentum')) : []; }
  function oneThing() {
    const ps = parts();
    const on = prefs.focus.one && ps.length > 1;
    if (!on) { ps.forEach((p) => p.classList.remove('one-off')); oneBar?.remove(); oneBar = null; return; }
    oneAt = Math.max(0, Math.min(ps.length - 1, oneAt));
    ps.forEach((p, n) => p.classList.toggle('one-off', n !== oneAt));
    if (!oneBar) {
      oneBar = document.createElement('div');
      oneBar.className = 'onebar glass';
      oneBar.setAttribute('role', 'navigation');
      oneBar.setAttribute('aria-label', 'Parts of this page');
      $('main').append(oneBar);
      oneBar.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.go === 'all') { savePrefs({ focus: Object.assign({}, prefs.focus, { one: false }) }); toast(sayBoth('Showing the whole page again. One thing at a time is off in Settings too.'), { el: fixRow('one'), ms: 12000 }); return; }
        oneAt += b.dataset.go === 'next' ? 1 : -1;
        oneThing();
        parts()[oneAt]?.scrollIntoView({ block: 'start', behavior: B.moving() ? 'smooth' : 'auto' });
      });
    }
    oneBar.innerHTML = `<button type="button" class="btn text" data-go="prev"${oneAt === 0 ? ' disabled' : ''}>${icon('back', 's')}<span>Previous part</span></button>` +
      `<span class="cap" role="status">Part ${oneAt + 1} of ${ps.length}</span>` +
      `<button type="button" class="btn tone" data-go="next"${oneAt === ps.length - 1 ? ' disabled' : ''}>${icon('right', 's')}<span>Next part</span></button>` +
      `<button type="button" class="btn text" data-go="all">${icon('max', 's')}<span>Show everything</span></button>`;
  }
  // Momentum: remembers where you were, so a later visit can pick it up in one step.
  let momentumEl = null;
  function momentum() {
    momentumEl?.remove(); momentumEl = null;
    if (!prefs.focus.momentum) return;
    const m = get(KEY.momentum);
    const here = location.pathname;
    const main = $('main');
    if (!main || !m || typeof m.url !== 'string' || typeof m.title !== 'string' || !m.url.startsWith('/') || m.url.startsWith('//')) return;
    momentumEl = document.createElement('div');
    momentumEl.className = 'momentum card';
    if (m.url === here && m.y > 400) {
      momentumEl.innerHTML = `${icon('history', 's')}<span>You were further down this page.</span><button type="button" class="btn tone">${icon('down', 's')}Jump back there</button>`;
      $('button', momentumEl).addEventListener('click', () => { window.scrollTo({ top: m.y, behavior: B.moving() ? 'smooth' : 'auto' }); momentumEl.remove(); });
    } else if (m.url !== here) {
      momentumEl.innerHTML = `${icon('history', 's')}<span>Pick up where you were:</span><a class="btn tone" href="${esc(m.url)}">${icon('right', 's')}<span data-no-words>${esc(m.title.slice(0, 80))}</span></a>`;
    } else { momentumEl = null; return; }
    main.prepend(momentumEl);
    paint(momentumEl);
  }
  let saveY = 0;
  addEventListener('scroll', () => {
    if (!prefs.focus.momentum) return;
    clearTimeout(saveY);
    saveY = setTimeout(() => put(KEY.momentum, { url: location.pathname, title: titleOrig.split(' · ')[0].slice(0, 80), y: Math.round(scrollY), at: Date.now() }), 400);
  }, { passive: true });
  addEventListener('pagehide', () => { if (prefs.focus.momentum) put(KEY.momentum, { url: location.pathname, title: titleOrig.split(' · ')[0].slice(0, 80), y: Math.round(scrollY), at: Date.now() }); });

  // ---------------------------------------------------------------- notices: clean-up reminder and dim sum
  const dock = (() => { const d = document.createElement('div'); d.className = 'notices'; d.setAttribute('aria-label', 'Notices'); document.body.append(d); return d; })();
  const quiet = (now = new Date()) => {
    if (!prefs.mess.quiet || !HM.test(prefs.mess.from) || !HM.test(prefs.mess.to)) return false;
    const t = hm(now); const { from, to } = prefs.mess;
    return from === to ? true : from < to ? t >= from && t < to : t >= from || t < to;
  };
  function notice({ cls, emoji, title, body, buttons, img }) {
    const n = document.createElement('section');
    n.className = `notice glass ${cls}`;
    n.setAttribute('role', 'status');
    n.setAttribute('aria-live', 'polite');
    n.innerHTML = `${img || ''}<div class="nb"><strong data-emoji="${esc(emoji)}">${esc(title)}</strong>${body}<div class="row">${buttons}</div></div>`;
    dock.append(n);
    requestAnimationFrame(() => n.classList.add('in'));
    return n;
  }
  const dismiss = (n) => { if (!n?.isConnected) return; n.classList.remove('in'); n.classList.add('out'); setTimeout(() => n.remove(), B.moving() ? 320 : 0); };

  let messEl = null;
  function messCheck(force = false) {
    if (!prefs.mess.on || messEl?.isConnected) return;
    const st = get(KEY.mess) || {};
    const now = Date.now();
    if (!force) {
      if (!Number.isFinite(st.last)) { put(KEY.mess, { last: now }); return; }
      if (now - st.last < 3 * HOUR || quiet()) return;
    }
    put(KEY.mess, { last: now });
    messEl = notice({
      cls: 'mess', emoji: '🧹', title: 'Did you clean the mess yet?',
      body: '<p>Your brother\'s expectations are sky high. Even an atom growing wrong will start a war!</p>',
      buttons: `<button type="button" class="btn tone" data-m="done">${icon('check', 's')}Dismiss</button><button type="button" class="btn text" data-m="later">${icon('clock', 's')}Remind me in an hour</button><button type="button" class="btn text" data-m="off">${icon('off', 's')}Turn it off</button>`,
    });
    messEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      if (b.dataset.m === 'later') put(KEY.mess, { last: Date.now() - 2 * HOUR });
      if (b.dataset.m === 'off') { savePrefs({ mess: Object.assign({}, prefs.mess, { on: false }) }); toast(sayBoth('Clean-up reminder turned off. You can turn it back on here or in Settings.'), { el: fixRow('mess'), ms: 12000 }); }
      dismiss(messEl);
    });
  }

  function showDimSum(force = false) {
    if (school.on || (!force && (prefs.focus.low || quiet() || messEl?.isConnected || document.querySelector('.twokey:not([hidden]), dialog[open]')))) return;
    const list = DISH.dishes || [];
    const pool = list.length ? list : (DISH.names || []);
    if (!pool.length) return;
    const d = pool[Math.floor(Math.random() * pool.length)];
    const base = root.dataset.root || '';
    const img = d.file ? `<img src="${esc(base)}img/dimsum/${esc(d.file)}" width="96" height="96" alt="${esc(lang() === 'yue' ? d.altYue || d.zh : d.alt || d.en)}" data-no-words>` : '';
    const n = notice({
      cls: 'dimsum', emoji: '🥟', title: 'A dim sum surprise',
      img,
      body: `<p class="dish" data-no-words><b>${esc(d.en)}</b> · <span lang="zh-HK">${esc(d.zh)}</span></p>${d.file ? '<p class="cap">Photo from the public dim sum catalogue.</p>' : '<p class="cap">No picture of this dish could be fetched for this website.</p>'}`,
      buttons: `<button type="button" class="btn text" data-close-notice>${icon('x', 's')}Close</button>`,
    });
    $('[data-close-notice]', n).addEventListener('click', () => dismiss(n));
    setTimeout(() => dismiss(n), 9000);
  }
  function dimSumDraw() {
    // At most once per visit (one browser tab session), a fresh one-in-ten draw.
    if (school.on || get(KEY.drawn, sessionStorage) || /404/.test(document.title)) return;
    put(KEY.drawn, true, sessionStorage);
    // never on a first visit: the first visit only notes that it happened
    if (!get(KEY.visited)) { put(KEY.visited, true); return; }
    if (Math.random() < 0.1) setTimeout(() => showDimSum(false), 1500);
  }

  // ---------------------------------------------------------------- School mode: omit, never only disable
  const parked = [];
  function schoolApply() {
    if (school.on) {
      for (const el of $$('[data-school-hide]')) {
        const mark = document.createComment('school');
        el.replaceWith(mark);
        parked.push([mark, el]);
      }
      for (const el of $$('[data-school-only]')) el.hidden = false;
      if (document.body.hasAttribute('data-school-page')) {
        const main = $('main');
        if (main && !main.dataset.parked) {
          main.dataset.parked = '1';
          parked.push(['main', main.innerHTML]);
          main.innerHTML = `<section class="card nf"><h1>This page is not here</h1><p>It is not part of this website while ${esc(schoolName())} is on.</p><a class="btn fill" href="${esc(root.dataset.root || '')}index.html">${icon('home', 's')}Home</a></section>`;
        }
      }
      if (window.BSG_INDEX && !window.BSG_INDEX_ALL) { window.BSG_INDEX_ALL = window.BSG_INDEX; window.BSG_INDEX = window.BSG_INDEX.filter((r) => !r.s); }
    } else {
      while (parked.length) {
        const [mark, el] = parked.pop();
        if (mark === 'main') { const main = $('main'); main.innerHTML = el; delete main.dataset.parked; continue; }
        if (mark.isConnected) mark.replaceWith(el);
      }
      for (const el of $$('[data-school-only]')) el.hidden = true;
      if (window.BSG_INDEX_ALL) { window.BSG_INDEX = window.BSG_INDEX_ALL; delete window.BSG_INDEX_ALL; }
    }
    root.dataset.school = school.on ? '1' : '';
    document.dispatchEvent(new CustomEvent('bsg:lists'));
  }
  async function digest(secret, salt) {
    if (!crypto?.subtle) throw new Error('This browser cannot check a lock here.');
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)), iterations: 150000 }, key, 256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
  }

  // ---------------------------------------------------------------- a name of your own
  // The brand in the side menu is two lines; it gets the chosen name as one line and its
  // shipped markup back when the name is cleared.
  function brandApply() {
    const n = appName();
    for (const b of $$('.brand')) {
      if (!('ship' in b.dataset)) b.dataset.ship = b.innerHTML;
      if (n) { if (b.textContent !== n) { b.textContent = n; b.classList.add('named'); } }
      else if (b.classList.contains('named')) { b.innerHTML = b.dataset.ship; b.classList.remove('named'); }
    }
  }
  function setName(next, how) {
    const before = prefs.name;
    const n = cleanName(next);
    if (n === before) { toast(sayBoth(n ? 'That is already the name' : 'The website already uses its shipped name'), { kind: 'info' }); return; }
    const names = [before, ...prefs.names].map(cleanName).filter((x) => x && x !== n);
    savePrefs({ name: n, names: [...new Set(names)].slice(0, 5) });
    sound(n ? 'celebrate' : 'saved');
    toast(n ? `${how || 'Renamed'}: this website now calls itself ${n}.` : `The shipped name ${SHIPPED_NAME} is back.`, {
      sound: false,
      actions: [{ label: 'Undo', icon: 'undo', run: () => { savePrefs({ name: before, names: [...new Set([n, ...prefs.names].filter((x) => x && x !== before))].slice(0, 5) }); toast(before ? `Back to ${before}.` : `Back to ${SHIPPED_NAME}.`, { kind: 'info' }); } }],
    });
  }

  // ---------------------------------------------------------------- forms that guide you
  // Each guided field gets a line under it that checks what is typed while it is typed:
  // ok (green), a note (blue), something to change (amber) or something that blocks (red).
  // The buttons keep their own final check; this only says it sooner.
  const guides = [];
  function guide(input, check, also = []) {
    if (!input) return;
    const host = input.closest('.tf') || input;
    const hint = document.createElement('span');
    hint.className = 'ghint';
    hint.id = `gh-${guides.length}`;
    hint.setAttribute('aria-live', 'polite');
    host.after(hint);
    const prev = input.getAttribute('aria-describedby');
    input.setAttribute('aria-describedby', prev ? `${prev} ${hint.id}` : hint.id);
    const run = () => {
      const r = check(input.value) || { s: '', t: '' };
      const t = r.t ? say(r.t) : '';
      if (hint.textContent !== t) hint.textContent = t;
      hint.dataset.s = r.s || '';
      if (r.s === 'bad') input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      host.dataset.g = r.s || '';
    };
    input.addEventListener('input', run);
    input.addEventListener('change', run);
    for (const el of also) el?.addEventListener('click', () => setTimeout(run));
    for (const el of also) el?.addEventListener('input', run);
    guides.push(run);
    run();
    return run;
  }
  const rerunGuides = () => guides.forEach((g) => g());
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function span(from, to) {
    const a = Number(from.slice(0, 2)) * 60 + Number(from.slice(3));
    let b = Number(to.slice(0, 2)) * 60 + Number(to.slice(3));
    if (b <= a) b += 1440;
    const m = b - a;
    return `${Math.floor(m / 60) ? plural(Math.floor(m / 60), 'hour', 'hours') : ''}${m % 60 ? `${Math.floor(m / 60) ? ' and ' : ''}${plural(m % 60, 'minute', 'minutes')}` : ''}`;
  }

  // ---------------------------------------------------------------- fix it right where it is mentioned
  // A message that names a setting carries that setting's own control and a Save button, so
  // nothing needs a trip to Settings. Save writes the same record Settings reads.
  const lookNow = () => Object.assign({ theme: 'device' }, get('bsg-site-settings') || {});
  const FIX = {
    mess: { label: 'Clean-up reminder', ic: 'clock', where: 'surprises', get: () => prefs.mess.on, set: (v) => savePrefs({ mess: Object.assign({}, prefs.mess, { on: v }) }) },
    one: { label: 'One thing at a time', ic: 'focusmode', where: 'focus', get: () => prefs.focus.one, set: (v) => savePrefs({ focus: Object.assign({}, prefs.focus, { one: v }) }) },
    low: { label: 'Low stimulation', ic: 'focusmode', where: 'focus', get: () => prefs.focus.low, set: (v) => savePrefs({ focus: Object.assign({}, prefs.focus, { low: v }) }) },
    sound: { label: 'Action sounds', ic: 'sound', where: 'sounds', get: () => prefs.sound.on, set: (v) => savePrefs({ sound: Object.assign({}, prefs.sound, { on: v }) }) },
    theme: { label: 'Theme', ic: 'moon', where: '', opts: [['device', 'Device', 'device'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']], get: () => lookNow().theme, set: (v) => B.set({ theme: v }) },
  };
  function fixRow(key) {
    const f = FIX[key];
    if (!f) return null;
    let want = f.get();
    const row = document.createElement('div');
    row.className = 'qfix';
    row.dataset.qfix = key;
    const ctl = f.opts
      ? `<div class="seg qf-ctl" role="group" aria-label="${esc(f.label)}">${f.opts.map(([v, l, i]) => `<button type="button" data-value="${v}" aria-pressed="${v === want}">${icon(i, 's')}<span>${esc(l)}</span></button>`).join('')}</div>`
      : `<button type="button" class="switch qf-ctl" role="switch" aria-checked="${want}" aria-label="${esc(f.label)}"><span class="thumb">${icon('check', 's')}</span></button>`;
    row.innerHTML = `<span class="qf-l">${icon(f.ic, 's')}<span>${esc(f.label)}</span></span>${ctl}<button type="button" class="btn tone qf-save" disabled>${icon('save', 's')}<span>Save</span></button>${S ? '' : `<a class="btn text qf-go" href="settings.html${f.where ? '#' + f.where : ''}">${icon('gear', 's')}<span>All settings</span></a>`}<span class="cap qf-ok" role="status"></span>`;
    const save = $('.qf-save', row);
    const ok = $('.qf-ok', row);
    const draw = () => {
      if (f.opts) for (const b of $$('.qf-ctl button', row)) b.setAttribute('aria-pressed', String(b.dataset.value === want));
      else $('.qf-ctl', row).setAttribute('aria-checked', String(want));
      save.disabled = want === f.get();
    };
    row.addEventListener('click', (e) => {
      const c = e.target.closest('.qf-ctl');
      if (c) {
        want = f.opts ? (e.target.closest('button[data-value]')?.dataset.value ?? want) : !want;
        ok.textContent = '';
        draw();
      }
      if (e.target.closest('.qf-save') && want !== f.get()) {
        f.set(want);
        sound('saved');
        ok.textContent = say('Saved. Settings shows the same choice.');
        draw();
        row.classList.remove('saved'); void row.offsetWidth; row.classList.add('saved');
      }
    });
    paint(row);
    return row;
  }

  // ---------------------------------------------------------------- action sounds
  // Made on the spot with the Web Audio API: no sound files, nothing downloaded.
  // One switch turns them all off. Low stimulation mode keeps them quiet too.
  const NOTES = {
    saved: [[784, 0, 0.09, 'sine'], [1175, 0.07, 0.14, 'sine']],
    problem: [[330, 0, 0.16, 'triangle'], [247, 0.13, 0.26, 'triangle']],
    confirm: [[523, 0, 0.1, 'sine'], [659, 0.08, 0.1, 'sine'], [784, 0.16, 0.22, 'sine']],
    celebrate: [[523, 0, 0.09, 'triangle'], [659, 0.07, 0.09, 'triangle'], [784, 0.14, 0.09, 'triangle'], [1047, 0.21, 0.32, 'sine'], [1568, 0.27, 0.28, 'sine']],
  };
  let actx = null;
  let lastSound = 0;
  const soundOn = () => prefs.sound.on && !prefs.focus.low && prefs.sound.vol > 0;
  function sound(kind, force = false) {
    const notes = NOTES[kind];
    if (!notes || (!force && !soundOn()) || document.hidden) return false;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    const now0 = performance.now();
    if (!force && now0 - lastSound < 120) return false; // one sound for a burst of actions
    lastSound = now0;
    try {
      actx = actx || new Ctx();
      if (actx.state === 'suspended') actx.resume();
      const t0 = actx.currentTime + 0.01;
      const peak = 0.22 * prefs.sound.vol;
      for (const [f, at, len, type] of notes) {
        const o = actx.createOscillator();
        const g = actx.createGain();
        o.type = type; o.frequency.setValueAtTime(f, t0 + at);
        g.gain.setValueAtTime(0.0001, t0 + at);
        g.gain.exponentialRampToValueAtTime(peak, t0 + at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
        o.connect(g).connect(actx.destination);
        o.start(t0 + at); o.stop(t0 + at + len + 0.02);
      }
      root.dataset.sound = kind;
      setTimeout(() => { if (root.dataset.sound === kind) delete root.dataset.sound; }, 700);
      return true;
    } catch { return false; }
  }
  window.BSG_SOUND = sound;

  // ---------------------------------------------------------------- drop a words file on the window
  // Any page: a .json words file dropped where no other drop area takes it is checked and used
  // at once, with Undo. Drop areas of their own (Tools, the media manager) keep their files.
  let veil = null;
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const showVeil = (on) => {
    if (on && !veil) {
      veil = document.createElement('div');
      veil.className = 'wdrop';
      veil.setAttribute('aria-hidden', 'true');
      veil.innerHTML = `<div class="wdrop-card">${icon('upload')}<strong>Drop your words file to use it</strong><span class="cap">A .json words file, at most 256 KiB. It stays in this browser.</span></div>`;
      paint(veil);
      document.body.append(veil);
      requestAnimationFrame(() => veil?.classList.add('in'));
    } else if (!on && veil) { const v = veil; veil = null; v.classList.remove('in'); setTimeout(() => v.remove(), B.moving() ? 260 : 0); }
  };
  addEventListener('dragenter', (e) => { if (hasFiles(e)) depth++; });
  addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; showVeil(false); } });
  addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    if (e.defaultPrevented) { showVeil(false); return; } // another drop area wants it
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    showVeil(true);
  });
  addEventListener('drop', (e) => {
    depth = 0; showVeil(false);
    if (e.defaultPrevented || !hasFiles(e)) return;
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f) useWordsFile(f, 'drop');
  });
  async function useWordsFile(f, how) {
    const bad = (why) => {
      sound('problem');
      const ws = cap('[data-words-status]');
      if (ws) { ws.textContent = `This file was not used, because ${why}. Nothing changed.`; ws.dataset.state = 'bad'; paint(ws); }
      toast(`${f.name || 'This file'} was not used, because ${why}. Nothing changed.`, { kind: 'warn', sound: false });
    };
    if (school.on) { bad(`${schoolName()} is on, and it leaves your words file out`); return; }
    if (!/\.json$/i.test(f.name || '') && !/json/.test(f.type || '')) { bad('only a words file ending in .json can be dropped here'); return; }
    let entries;
    try {
      if (f.size > LIMIT.bytes) throw new Error('it is larger than 256 KiB');
      entries = checkWords(await f.text());
    } catch (err) { bad(err.message); return; }
    const before = localStorage.getItem(KEY.words);
    try { localStorage.setItem(KEY.words, JSON.stringify({ schemaVersion: 1, entries })); }
    catch { bad('this browser has no room left to keep it'); return; }
    wordsNote = '';
    setWords(entries);
    refresh();
    const n = Object.keys(entries).length;
    sound(how === 'drop' ? 'celebrate' : 'saved');
    toast(`${sayBoth('Your words file is in use')} (${n} ${n === 1 ? 'entry' : 'entries'}).`, {
      sound: false,
      actions: [{ label: 'Undo', icon: 'undo', run: () => {
        try { if (before === null) localStorage.removeItem(KEY.words); else localStorage.setItem(KEY.words, before); } catch { /* storage refused */ }
        loadWords(); refresh(); toast(sayBoth(before === null ? 'The words file is gone again. The website shows its own wording.' : 'Your earlier words file is back.'), { kind: 'info' });
      } }],
    });
  }

  // ---------------------------------------------------------------- refresh everything
  let lastSchool = school.on;
  function refresh() {
    schedule();
    if (school.on !== lastSchool || school.on) { schoolApply(); lastSchool = school.on; }
    paintAll();
    brandApply();
    emojiIn(document.body);
    focusModes();
    syncSettings();
  }
  addEventListener('storage', (e) => {
    if (e.key === KEY.school) { const was = school.on; school = loadSchool(); if (was !== school.on) { lastSchool = !school.on; schoolWave(); } refresh(); }
    if (e.key === KEY.prefs) { prefs = loadPrefs(); refresh(); }
    if (e.key === KEY.words) { loadWords(); refresh(); }
    if (e.key === KEY.wlock) { wlock = loadWlock(); refresh(); }
  });
  setInterval(() => { const r = schedule(); if (r.changed) paintAll(); tickClock(); messCheck(); if (S) drawWeek(new Date()); }, 30000);

  // ---------------------------------------------------------------- the Settings page
  const S = $('[data-prefs]') ? true : false;
  const cap = (sel) => $(sel);
  function seg(group, value) { if (!group) return; for (const b of $$('button', group)) b.setAttribute('aria-pressed', String(b.dataset.value === String(value))); }
  function sw(el, on) { if (el) { el.setAttribute('aria-checked', String(Boolean(on))); } }
  function comboHTML(label, opts, current) {
    const cur = opts.find((o) => o.value === current) || opts[0];
    return `<button type="button" class="combo-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}">${icon(cur.icon || 'voice', 's')}<span>${esc(cur.label)}</span>${icon('chev')}</button>
  <div class="pop" hidden><div class="search" role="search"><div class="filter"><label class="field">${icon('search', 's')}<span class="vh">Filter ${esc(label.toLowerCase())} options</span><input type="search" placeholder="Filter options" autocomplete="off" spellcheck="false"></label><button type="button" class="rx" aria-pressed="false" aria-label="Search with a pattern (regular expression)" title="Search with a pattern">${icon('regex')}</button></div><div class="rxhelp" hidden></div></div>
  <div class="opts" role="listbox" aria-label="${esc(label)}">${opts.map((o) => `<button type="button" role="option" aria-selected="${o === cur}" data-value="${esc(o.value)}" data-label="${esc(o.label)}" data-icon="${o.icon || 'voice'}">${icon(o.icon || 'voice', 's')}<span${o.raw ? ' data-no-words' : ''}>${esc(o.label)}</span>${icon('check', 's tick')}</button>`).join('')}</div>
  <p class="empty" hidden>No option matches.</p></div>`;
  }
  function mountCombo(host, label, opts, current, onPick) {
    if (!host) return;
    host.innerHTML = comboHTML(label, opts, current);
    host.classList.add('combo');
    wireCombo(host, onPick);
    paint(host);
  }

  function voiceOpts(list) {
    return [{ value: '', label: 'Choose automatically', icon: 'spark' }, ...list.map((v) => ({ value: v.voiceURI, label: `${v.name} (${v.lang})${v.localService === false ? ', online' : ''}`, raw: true }))];
  }
  function voiceStatus(l) {
    if (!synth) return 'This browser has no speech voices, so the narrator cannot speak here.';
    const list = l === 'yue' ? yueVoices() : enVoices();
    const want = l === 'yue' ? prefs.narr.voiceYue : prefs.narr.voiceEn;
    if (!voices.length) return 'Looking for the voices on this device…';
    if (!list.length) return l === 'yue' ? 'No Cantonese voice is installed on this device, so the Cantonese half stays quiet.' : 'No English voice is installed on this device.';
    const chosen = want && list.find((v) => v.voiceURI === want);
    const v = pickVoice(list, want);
    const net = v.localService === false ? ' It is an online voice and goes quiet without a connection.' : '';
    if (want && !chosen) return `Your chosen voice is not installed on this device, so ${v.name} speaks for now. Your choice is kept.${net}`;
    return `${v.name} (${v.lang}) will speak.${net}`;
  }
  function drawVoices() {
    if (!S) return;
    mountCombo(cap('[data-voice="en"]'), 'English voice', voiceOpts(enVoices()), prefs.narr.voiceEn, (v) => savePrefs({ narr: Object.assign({}, prefs.narr, { voiceEn: v }) }));
    mountCombo(cap('[data-voice="yue"]'), 'Cantonese voice', voiceOpts(yueVoices()), prefs.narr.voiceYue, (v) => savePrefs({ narr: Object.assign({}, prefs.narr, { voiceYue: v }) }));
  }
  if (synth) {
    const read = () => { voices = synth.getVoices(); drawVoices(); syncSettings(); };
    read();
    synth.addEventListener?.('voiceschanged', read);
  }

  function ruleText(r) {
    const o = SET_OPTS[r.setting];
    const val = o.values.find(([v]) => v === r.value)[1];
    const days = r.days === 'every' ? 'every day' : r.days.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ');
    const span = r.from === r.to ? 'all day' : `${r.from} to ${r.to}${r.to < r.from ? ' (into the next day)' : ''}`;
    const dates = r.start || r.end ? `, ${r.start || 'any date'} to ${r.end || 'any date'}` : '';
    return { head: r.label || `${o.label}: ${val}`, line: `${o.label} ${val}, ${days}, ${span}${dates}` };
  }
  // The week as seven lanes, Monday first, as in the app: one band and colour per switched-on rule,
  // matching the number on its row, and a line for now on today's lane.
  function drawWeek(now) {
    const DAYN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const box = cap('[data-rule-week]');
    const force = cap('[data-rule-force]');
    if (force) { force.textContent = forceNow(prefs.rules, now, { school: school.on }); paint(force); }
    if (!box) return;
    const shown = prefs.rules.filter((r) => r.enabled !== false).length;
    box.hidden = !prefs.rules.length;
    if (!prefs.rules.length) { box.innerHTML = ''; delete box.dataset.key; return; }
    const band = shown > 4 ? 3 : shown > 2 ? 4 : 6;
    const pct = (m) => `${((m / 1440) * 100).toFixed(3)}%`;
    const nowM = now.getHours() * 60 + now.getMinutes();
    const key = JSON.stringify([prefs.rules, now.getDay(), nowM]);
    if (box.dataset.key === key) return;
    const first = !box.dataset.key;
    box.dataset.key = key;
    box.setAttribute('aria-label', `The week, Monday first, with ${shown} ${shown === 1 ? 'rule' : 'rules'} switched on`);
    box.innerHTML = `<span></span><div class="rwhours" aria-hidden="true">${['00:00', '06:00', '12:00', '18:00', '24:00'].map((h) => `<span>${h}</span>`).join('')}</div>` +
      weekBars(prefs.rules).map(({ day, bars }) => `<b aria-hidden="true">${DAYN[day]}</b><div class="rwlane${day === now.getDay() ? ' is-today' : ''}" style="height:${Math.max(14, 4 + shown * (band + 1))}px" aria-hidden="true">${bars.map((b) => {
        const r = prefs.rules[b.i];
        return `<i class="rwbar rc${b.i % 6}" title="${esc(`${b.i + 1}. ${ruleText(r).line}`)}" style="left:${pct(b.x)};width:${b.y - b.x < 9 ? '0.6%' : pct(b.y - b.x)};top:${2 + b.k * (band + 1)}px;height:${band}px"></i>`;
      }).join('')}${day === now.getDay() ? `<i class="rwnow" style="left:${pct(nowM)}"></i>` : ''}</div>`).join('');
    box.classList.toggle('is-new', first);
  }
  function drawRules() {
    const host = cap('[data-rules]');
    if (!host) return;
    const now = new Date();
    host.innerHTML = prefs.rules.length ? prefs.rules.map((r, n) => {
      const t = ruleText(r);
      const on = ruleOn(r, now);
      return `<li class="rule${on ? ' is-on' : ''}" data-id="${esc(r.id)}"><button type="button" class="switch" role="switch" aria-checked="${r.enabled !== false}" data-r="toggle" aria-label="Use this rule"><span class="thumb">${icon('check')}</span></button>
        <div><span class="rhead"><span class="rk rc${n % 6}" aria-hidden="true">${n + 1}</span><strong data-no-words>${esc(t.head)}</strong></span><span class="cap">${esc(t.line)}</span>${on ? `<span class="chip ok">${icon('okcircle', 's')}In effect now</span>` : ''}</div>
        <div class="combo rval" data-r-value></div>
        <span class="rbtns"><button type="button" class="ibtn" data-r="edit" aria-label="Change this rule in the form" title="Change this rule in the form">${icon('edit')}</button><button type="button" class="ibtn" data-r="up" aria-label="Move up"${n === 0 ? ' disabled' : ''}>${icon('up')}</button><button type="button" class="ibtn" data-r="down" aria-label="Move down"${n === prefs.rules.length - 1 ? ' disabled' : ''}>${icon('down')}</button><button type="button" class="ibtn" data-r="del" aria-label="Remove this rule">${icon('trash')}</button></span></li>`;
    }).join('') : `<li class="empty cap">No rule yet. Settings stay as you set them above.</li>`;
    paint(host);
    drawWeek(now);
    // each row carries the real control for the value it shows, with the same list of values as the form
    for (const li of $$('li[data-id]', host)) {
      const r = prefs.rules.find((x) => x.id === li.dataset.id);
      const o = r && SET_OPTS[r.setting];
      if (!o) continue;
      mountCombo($('[data-r-value]', li), `${o.label} while this rule runs`, o.values.map(([value, label]) => ({ value, label, icon: 'tune' })), r.value, (v) => {
        const next = prefs.rules.map((x) => (x.id === r.id ? Object.assign({}, x, { value: v }) : x));
        if (!next.every(validRule)) return;
        savePrefs({ rules: next });
        toast(sayBoth('Rule changed'));
      });
    }
  }

  function syncSettings() {
    if (!S) return;
    seg(cap('[data-pref="lang"]'), prefs.lang);
    for (const l of ['En', 'Yue']) {
      const r = cap(`[data-fun="${l}"]`);
      if (r) { r.value = String(prefs['fun' + l]); const o = cap(`[data-fun-out="${l}"]`); if (o) o.textContent = String(prefs['fun' + l]); r.setAttribute('aria-valuetext', `Level ${prefs['fun' + l]} of 5`); }
    }
    sw(cap('[data-pref="emoji"]'), prefs.emoji);
    // words
    const ws = cap('[data-words-status]');
    if (ws) {
      ws.textContent = words && !wordsOpen() ? 'Your words file is kept behind a lock. Sign in under Words behind a lock to use it in this tab.'
        : words ? (wlock ? 'Your words file is in use in this tab, which is signed in to it.' : 'Your words file is in use on every page of this website in this browser.')
        : wordsNote === 'corrupt' ? 'The saved words could not be read, so they were cleared and the website shows its own wording.'
        : 'No words file yet. The website shows its own wording.';
      ws.dataset.state = words ? 'loaded' : wordsNote === 'corrupt' ? 'bad' : 'empty';
      paint(ws);
    }
    const clear = cap('[data-words-clear]');
    if (clear) clear.hidden = !words;
    const pick = cap('[data-words-pick] span');
    if (pick) { pick.textContent = words ? 'Replace the words file' : 'Choose a words file'; paint(pick.parentElement); }
    // name
    const nmNow = cap('[data-name-now]');
    if (nmNow) nmNow.textContent = prefs.name || SHIPPED_NAME;
    const nmState = cap('[data-name-state]');
    if (nmState) { nmState.textContent = prefs.name ? (school.on ? `Your name ${prefs.name} is kept and comes back when ${schoolName()} is off.` : `Every page, the side menu and the browser tab use ${prefs.name}.`) : 'The shipped name is in use.'; paint(nmState); }
    const ship = cap('[data-name-ship]');
    if (ship) ship.disabled = !prefs.name;
    const rec = cap('[data-name-recent]');
    if (rec) {
      const key = prefs.names.join('\n');
      if (rec.dataset.key !== key) {
        rec.dataset.key = key;
        rec.innerHTML = prefs.names.length ? `<span class="cap">Earlier names:</span>${prefs.names.map((x) => `<button type="button" class="chip btnchip" data-name="${esc(x)}" data-no-words>${icon('history', 's')}${esc(x)}</button>`).join('')}` : '';
      }
      rec.hidden = !prefs.names.length;
    }
    // sounds
    sw(cap('[data-pref="sound"]'), prefs.sound.on);
    const sv = cap('[data-sound-vol]');
    if (sv && document.activeElement !== sv) sv.value = String(Math.round(prefs.sound.vol * 100));
    const so = cap('[data-sound-vol-out]');
    if (so) so.textContent = `${Math.round(prefs.sound.vol * 100)}%`;
    const ss = cap('[data-sound-state]');
    if (ss) { ss.textContent = !prefs.sound.on ? 'Off. The website makes no sound.' : prefs.focus.low ? 'On, but quiet while Low stimulation is on.' : prefs.sound.vol === 0 ? 'On, at volume 0, so nothing is heard.' : !(window.AudioContext || window.webkitAudioContext) ? 'On, but this browser cannot make sounds.' : 'On. Saving, a problem, a two-key confirmation and a finished build each have their own short sound.'; paint(ss); }
    // school
    const sn = cap('[data-school-name]');
    if (sn) { sn.textContent = schoolName(); }
    sw(cap('[data-school-switch]'), school.on);
    const st = cap('[data-school-state]');
    if (st) {
      st.textContent = school.unreadable ? 'The saved record for this mode could not be read, so it is treated as off.'
        : school.on ? 'On. English only; the language, playful levels, your words file and every dim sum part are left out until it is turned off.'
        : 'Off.';
      paint(st);
    }
    const sf = cap('[data-school-form]');
    if (sf && sf.dataset.mode && ((sf.dataset.mode === 'off') !== school.on)) { sf.hidden = true; delete sf.dataset.mode; }
    // narrator
    sw(cap('[data-pref="narr"]'), prefs.narr.on);
    seg(cap('[data-pref="narr-lang"]'), prefs.narr.lang);
    for (const k of ['rate', 'pitch']) {
      const r = cap(`[data-narr="${k}"]`);
      if (r) { r.value = String(prefs.narr[k]); const o = cap(`[data-narr-out="${k}"]`); if (o) o.textContent = prefs.narr[k].toFixed(1); }
    }
    for (const l of ['en', 'yue']) { const s = cap(`[data-voice-status="${l}"]`); if (s) { s.textContent = voiceStatus(l); paint(s); } }
    // focus
    for (const k of Object.keys(DEF.focus)) sw(cap(`[data-focus="${k}"]`), prefs.focus[k]);
    // reminders
    sw(cap('[data-pref="mess"]'), prefs.mess.on);
    sw(cap('[data-pref="quiet"]'), prefs.mess.quiet);
    const qf = cap('[data-quiet-from]'); const qt = cap('[data-quiet-to]');
    if (qf && document.activeElement !== qf) qf.value = prefs.mess.from;
    if (qt && document.activeElement !== qt) qt.value = prefs.mess.to;
    const ms = cap('[data-mess-state]');
    if (ms) {
      const st2 = get(KEY.mess) || {};
      ms.textContent = !prefs.mess.on ? 'Off.' : Number.isFinite(st2.last) ? `On. The next one can come after ${B.when(st2.last + 3 * HOUR, 'hm')} Eastern time${quiet() ? ', after quiet hours' : ''}.` : 'On. The first one comes 3 hours after your first visit.';
      paint(ms);
    }
    drawRules();
    const tz = cap('[data-tz]');
    if (tz) tz.textContent = Intl.DateTimeFormat().resolvedOptions().timeZone || 'this device';
    wlDraw();
    rerunGuides();
  }

  if (S) {
    const on = (sel, ev, fn) => { const el = cap(sel); if (el) el.addEventListener(ev, fn); return el; };
    on('[data-pref="lang"]', 'click', (e) => { const b = e.target.closest('button[data-value]'); if (b) { savePrefs({ lang: b.dataset.value }); toast(sayBoth('Language changed')); } });
    for (const l of ['En', 'Yue']) {
      on(`[data-fun="${l}"]`, 'input', (e) => savePrefs({ ['fun' + l]: Number(e.target.value) }));
      on(`[data-fun-reset="${l}"]`, 'click', () => { savePrefs({ ['fun' + l]: 5 }); toast(sayBoth('Playful level back to 5')); });
    }
    on('[data-pref="emoji"]', 'click', () => savePrefs({ emoji: !prefs.emoji }));
    // words file
    const input = cap('[data-words-file]');
    on('[data-words-pick]', 'click', () => input?.click());
    input?.addEventListener('change', () => {
      const f = input.files?.[0];
      input.value = '';
      if (f) useWordsFile(f, 'pick');
    });
    on('[data-words-clear]', 'click', () => { try { localStorage.removeItem(KEY.words); } catch { /* nothing stored */ } setWords(null); wordsNote = ''; refresh(); toast(sayBoth('Your words file was cleared. The website shows its own wording again.')); });
    // a name of your own
    const nm = cap('[data-name-new]');
    const nameGo = () => { const v = cleanName(nm?.value); if (!v) { toast('Type a name first. It can be up to 40 characters.', { kind: 'info' }); nm?.focus(); return; } setName(v); if (nm) nm.value = ''; };
    on('[data-name-save]', 'click', nameGo);
    nm?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); nameGo(); } });
    on('[data-name-ship]', 'click', () => setName(''));
    on('[data-name-recent]', 'click', (e) => { const b = e.target.closest('[data-name]'); if (b) setName(b.dataset.name, 'Name put back'); });
    // action sounds
    on('[data-pref="sound"]', 'click', () => { const on2 = !prefs.sound.on; savePrefs({ sound: Object.assign({}, prefs.sound, { on: on2 }) }); if (on2) sound('saved'); });
    on('[data-sound-vol]', 'input', (e) => savePrefs({ sound: Object.assign({}, prefs.sound, { vol: clamp(Number(e.target.value) / 100, 0, 1, 0.5) }) }));
    on('[data-sound-vol]', 'change', () => sound('saved', true));
    on('[data-sound-tests]', 'click', (e) => { const b = e.target.closest('[data-sound-test]'); if (b && !sound(b.dataset.soundTest, true)) toast('This browser cannot make sounds here.', { kind: 'info', sound: false }); });
    // School mode
    const form = cap('[data-school-form]');
    const ask = (mode) => {
      if (!form) return;
      form.hidden = false;
      form.dataset.mode = mode;
      const need = mode === 'on' && !school.lock;
      const keyOff = mode === 'off' && school.lock?.kind === 'key';
      $('[data-sf-kind]', form).hidden = !need;
      const kb = $('[data-sf-kind] [data-value="key"]', form);
      if (kb) kb.hidden = !SK()?.can();
      if (need && kb?.hidden && kb.getAttribute('aria-pressed') === 'true') seg($('[data-sf-kind]', form), 'pin');
      $('[data-sf-msg]', form).textContent = mode === 'on'
        ? (need ? (SK()?.can() ? 'Choose a PIN, a password or a security key. You need it to turn this off again.' : 'Choose a PIN or a password. You need it to turn this off again.') : 'Turns it on with the lock you set before.')
        : keyOff ? 'Touch or use the security key you set to turn it off.' : 'Type the PIN or password to turn it off.';
      $('[data-sf-go] span', form).textContent = mode === 'on' ? 'Turn on' : keyOff ? 'Use the security key' : 'Turn off';
      $('[data-sf-secret]', form).value = ''; $('[data-sf-secret2]', form).value = '';
      sfFields(need ? sfKind() : keyOff ? 'key' : 'pin', need, mode === 'off');
      paint(form);
      rerunGuides();
      ((need && sfKind() !== 'key') || (mode === 'off' && !keyOff) ? $('[data-sf-secret]', form) : $('[data-sf-go]', form)).focus();
    };
    const sfKind = () => $('[data-sf-kind] [aria-pressed="true"]', form)?.dataset.value || 'pin';
    // A security key needs no typed secret, so its fields go away while it is picked.
    const sfFields = (kind, need, off) => {
      $('[data-sf-one]', form).hidden = kind === 'key' || (!need && !off);
      $('[data-sf-again]', form).hidden = kind === 'key' || !need;
    };
    on('[data-school-switch]', 'click', () => ask(school.on ? 'off' : 'on'));
    on('[data-sf-kind]', 'click', (e) => { const b = e.target.closest('button[data-value]'); if (!b) return; seg(e.currentTarget, b.dataset.value); const i = $('[data-sf-secret]', form); i.inputMode = b.dataset.value === 'pin' ? 'numeric' : 'text'; sfFields(b.dataset.value, true, false); });
    on('[data-sf-cancel]', 'click', () => { form.hidden = true; delete form.dataset.mode; cap('[data-school-switch]')?.focus(); });
    on('[data-sf-go]', 'click', async () => {
      const msg = $('[data-sf-msg]', form);
      const secret = $('[data-sf-secret]', form).value;
      try {
        if (form.dataset.mode === 'on') {
          if (!school.lock && sfKind() === 'key') {
            if (!SK()?.can()) throw new Error('This browser cannot use a security key here.');
            msg.textContent = say('Touch or use your security key now.'); delete msg.dataset.state;
            let cred;
            try { cred = await navigator.credentials.create(SK().createOptions(schoolName(), crypto.getRandomValues(new Uint8Array(32)), crypto.getRandomValues(new Uint8Array(16)))); }
            catch (err) { throw new Error(err && err.name === 'NotAllowedError' ? 'The security key was not used, or the request was cancelled. Nothing changed.' : `The browser could not set the security key (${err && err.message || err}). Nothing changed.`); }
            saveSchool({ on: true, lock: SK().lockFrom(cred) });
          } else if (!school.lock) {
            const kind = sfKind();
            if (kind === 'pin' && !/^\d{4,8}$/.test(secret)) throw new Error('A PIN is 4 to 8 digits.');
            if (kind === 'password' && secret.length < 6) throw new Error('A password is at least 6 characters.');
            if (secret !== $('[data-sf-secret2]', form).value) throw new Error('The two do not match.');
            const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
            saveSchool({ on: true, lock: { kind, salt, hash: await digest(secret, salt) } });
          } else saveSchool({ on: true });
          toast(sayBoth(`${schoolName()} is on`));
        } else {
          if (school.lock?.kind === 'key') {
            if (!SK()?.can()) throw new Error('This browser cannot use a security key here. Clearing this browser’s site data for this website turns it off.');
            const challenge = crypto.getRandomValues(new Uint8Array(32));
            msg.textContent = say('Touch or use your security key now.'); delete msg.dataset.state;
            let answer;
            try { answer = await navigator.credentials.get(SK().getOptions(school.lock, challenge)); }
            catch (err) { throw new Error(err && err.name === 'NotAllowedError' ? 'The security key was not used, or it is not the one that was set. It stays on.' : `The browser could not ask the security key (${err && err.message || err}). It stays on.`); }
            if (!(await SK().verify(school.lock, answer, challenge, location.origin))) throw new Error('That key’s answer did not match the key that was set. It stays on.');
            saveSchool({ on: false }); toast(sayBoth(`${schoolName()} is off`));
          } else if (!school.lock || (await digest(secret, school.lock.salt)) === school.lock.hash) { saveSchool({ on: false }); toast(sayBoth(`${schoolName()} is off`)); }
          else throw new Error('That is not the PIN or password that was set.');
        }
        form.hidden = true; delete form.dataset.mode;
      } catch (err) { msg.textContent = say(err.message); msg.dataset.state = 'bad'; }
    });
    on('[data-school-rename]', 'click', () => {
      const v = cap('[data-school-newname]').value.trim().slice(0, 40);
      if (!v) return;
      saveSchool({ name: v });
      cap('[data-school-newname]').value = '';
      toast(sayBoth(`Renamed to ${v}`));
    });
    on('[data-school-unname]', 'click', () => { saveSchool({ name: '' }); toast(sayBoth('The shipped name is back')); });
    // ------------------------------------------------ Words behind a lock
    const WL = () => window.BSG_WORDLOCK;
    const wlSec = cap('#words-lock');
    if (wlSec) {
      const SAMPLE = { plate: 'baking tray', Slice: 'Cook', printer: 'Bertha', print: 'bake' };
      let pub = null;
      const PUB = () => { if (!pub && WL() && window.BSG_PUBLIC) { try { pub = WL().decodePublic(window.BSG_PUBLIC); } catch { pub = null; } } return pub; };
      const wlForm = cap('[data-wl-form]');
      const frameT = $$('[data-wl-t]', wlSec).map((el) => ({ el, o: el.textContent }));
      let view = 'out';
      let leak = null; // { word, plain } while a leak is simulated
      let lastScan = null;
      const entries = () => (words ? words.exact : SAMPLE);
      const visible = () => wordsOpen();
      const swapWith = (map, s) => {
        const keys = Object.keys(map).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        if (!keys.length) return s;
        const lower = new Map(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
        return s.replace(new RegExp(`(?<![\\p{L}\\p{N}_])(?:${keys.join('|')})(?![\\p{L}\\p{N}_])`, 'giu'), (m) => (Object.prototype.hasOwnProperty.call(map, m) ? map[m] : fitCase(m, lower.get(m.toLowerCase()) ?? m)));
      };
      const rows = () => { const P = PUB(); return P ? WL().classify(P, entries()) : Object.entries(entries()).map(([plain, mine]) => ({ plain, mine, pub: { on: false, page: null, how: 'none' }, onlyYours: true })); };
      const pageName = (i) => { const P = PUB(); return P && P.pages[i] ? P.pages[i][1] : ''; };
      function drawFrame() {
        const mine = view === 'in' && visible();
        for (const { el, o } of frameT) {
          let next = mine ? swapWith(entries(), o) : o;
          const lk = leak && !mine && o.includes(leak.plain) && el === frameT.find((f) => f.o.includes(leak.plain))?.el;
          if (lk) next = o.replace(leak.plain, leak.word);
          const was = el.dataset.shown || o;
          if (lk) el.innerHTML = esc(o).replace(esc(leak.plain), `<mark class="wlleak">${esc(leak.word)}</mark>`);
          else if (el.textContent !== next || el.querySelector('mark')) el.textContent = next;
          if (was !== next && root.dataset.motion === 'full') { el.classList.remove('wlswap'); void el.offsetWidth; el.classList.add('wlswap'); }
          el.dataset.shown = next;
        }
        const who = cap('[data-wl-who]');
        if (who) { who.className = `chip wlwho ${mine ? 'ok' : 'mute'}`; who.innerHTML = `${icon(mine ? 'unlock' : 'lock', 's')}<span>${mine ? 'Signed in, your words on' : 'Signed out'}</span>`; }
        const note = cap('[data-wl-note]');
        if (note) note.textContent = leak && !mine ? `Pretend copy: one of your words, ${leak.word}, was put on this signed-out page to try the gate.`
          : mine ? (words ? 'Signed in: your words file is used on this page.' : 'Signed in: the sample words are used, as your file would be.')
          : view === 'in' ? 'Locked: sign in to your words to see this page with them.' : 'Signed out: the website’s own words.';
        wlSec.querySelector('[data-wl-frame]').classList.toggle('mine', mine);
        wlSec.querySelector('[data-wl-frame]').classList.toggle('leaky', Boolean(leak) && !mine);
      }
      function drawList() {
        const ul = cap('[data-wl-list]');
        if (!ul) return;
        const show = visible();
        ul.innerHTML = rows().map((r, n) => {
          const chip = !show ? `<span class="chip mute">${icon('lock', 's')}Locked</span>`
            : r.onlyYours ? `<span class="chip acc">${icon('user', 's')}Only yours</span>`
            : `<span class="chip mute" title="${esc(r.pub.page != null ? `First on: ${pageName(r.pub.page)}` : 'The website uses these words too')}">${icon('eye', 's')}Also on the website</span>`;
          return `<li data-item data-text="${esc(r.plain)}${show ? ' ' + esc(r.mine) : ''}" style="--d:${Math.min(n, 12)}"><b>${esc(r.plain)}</b>${icon('right', 's')}<span class="wlmine${show ? '' : ' hid'}">${show ? esc(r.mine) : '••••'}</span>${chip}</li>`;
        }).join('');
        const src = cap('[data-wl-source]');
        if (src) src.textContent = words ? `${Object.keys(words.exact).length} words from your words file. Only yours means no signed-out page uses it.` : 'Sample words, made up for this page. Add your own words file under Your own words.';
        document.dispatchEvent(new Event('bsg:lists'));
      }
      function drawPages() {
        const ul = cap('[data-wl-pages]');
        const P = PUB();
        if (!ul || !P) { if (ul) ul.innerHTML = '<li class="cap">The list of signed-out pages could not be read on this page.</li>'; return; }
        const bad = lastScan && lastScan.state === 'blocked' ? lastScan.rows.filter((r) => r.hits.length) : [];
        const head = bad.map((r) => `<li data-item data-text="${esc(r.name)}" class="bad">${icon('warn', 's')}<span>${esc(r.name)}</span><span class="chip bad">${icon('error', 's')}${esc(r.hits[0].word)}</span></li>`).join('');
        const st = lastScan ? `<span class="chip ok">${icon('okcircle', 's')}Clear</span>` : `<span class="chip mute">${icon('time', 's')}Not scanned</span>`;
        ul.innerHTML = head + P.pages.map(([f, t]) => `<li data-item data-text="${esc(t)} ${esc(f)}">${icon(f.startsWith('screens/') ? 'eye' : f.startsWith('features/') ? 'grid' : f.startsWith('docs/') ? 'book' : 'file', 's')}<span><b>${esc(t)}</b><span class="cap">${esc(f)}</span></span>${st}</li>`).join('');
        document.dispatchEvent(new Event('bsg:lists'));
      }
      // This page as a signed-out visitor sees it: every text node's own words, before any words
      // file or language change, leaving out this section's word list and sample (the signed-in view).
      function signedOutText() {
        const parts = [titleOrig];
        const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (tw.nextNode()) {
          const t = tw.currentNode; const p = t.parentElement;
          if (!p || SKIP.has(p.tagName) || p.closest('[data-wl-list], [data-wl-frame], [data-wl-pages], [data-wl-gatemsg], [data-wl-status], [data-wl-msg], .toasts, .bi')) continue;
          parts.push(orig.has(t) ? orig.get(t) : t.data);
        }
        return parts.join(' ');
      }
      function scan(withLeak) {
        const P = PUB();
        const rs = rows();
        const only = rs.filter((r) => r.onlyYours).map((r) => r.mine);
        const surfaces = [{ name: 'This page, as a signed-out visitor sees it', text: signedOutText() }];
        if (withLeak) surfaces.push({ name: 'Sending a print (pretend copy)', text: frameT.map((f) => f.o).join(' ').replace(withLeak.plain, withLeak.word) });
        const g = WL().gate(surfaces, only);
        const onPublic = P ? only.filter((w) => WL().findPublic(P, w).on) : [];
        lastScan = { state: g.bad || onPublic.length ? 'blocked' : 'clear', rows: g.rows, pages: P ? P.pages.length : 0, only: only.length };
        const chip = cap('[data-wl-gatechip]');
        const box = cap('[data-wl-gate]');
        const blocked = lastScan.state === 'blocked';
        if (chip) { chip.className = `chip ${blocked ? 'bad' : 'ok'}`; chip.innerHTML = `${icon(blocked ? 'error' : 'verified', 's')}<span>${blocked ? 'Blocked' : 'Clear'}</span>`; }
        const msg = cap('[data-wl-gatemsg]');
        if (msg) {
          const hit = g.rows.find((r) => r.hits.length);
          msg.textContent = blocked ? `Blocked: ${hit ? `${hit.hits[0].word} reached ${hit.name.toLowerCase()}` : 'a word only you use is on a signed-out page'}. A release would stop here until it is taken out.`
            : `Clear: ${lastScan.pages} signed-out pages and this page as a signed-out visitor sees it use none of the ${plural(only.length, 'word', 'words')} only you use.`;
          msg.dataset.state = blocked ? 'bad' : 'loaded';
        }
        if (box && root.dataset.motion === 'full') { box.classList.remove('wlpass', 'wlblock'); void box.offsetWidth; box.classList.add(blocked ? 'wlblock' : 'wlpass'); }
        if (box) box.classList.toggle('blocked', blocked);
        drawPages();
        return lastScan;
      }
      wlDraw = () => {
        const open = wordsOpen();
        const chip = cap('[data-wl-chip]');
        if (chip) { chip.className = `chip wlstate ${!wlock ? 'mute' : open ? 'ok' : 'acc'}`; chip.innerHTML = `${icon(!wlock ? 'unlock' : open ? 'unlock' : 'lock', 's')}<span>${!wlock ? 'No lock' : open ? 'Signed in, this tab' : 'Locked'}</span>`; }
        sw(cap('[data-wl-switch]'), Boolean(wlock));
        const si = cap('[data-wl-signin]'); if (si) si.hidden = !wlock || open;
        const so = cap('[data-wl-signout]'); if (so) so.hidden = !wlock || !open;
        const st = cap('[data-wl-status]');
        if (st) {
          st.textContent = !wlock ? 'No lock. Your words file, if you add one, shows in every tab of this browser.'
            : open ? `Locked with a ${wlock.kind === 'key' ? 'security key' : wlock.kind === 'pin' ? 'PIN' : 'password'}. This tab is signed in until it closes or you sign out; other tabs show the website’s own words.`
            : `Locked with a ${wlock.kind === 'key' ? 'security key' : wlock.kind === 'pin' ? 'PIN' : 'password'}. This tab shows the website’s own words until you sign in.`;
          st.dataset.state = wlock ? (open ? 'loaded' : 'empty') : 'empty';
        }
        seg(cap('[data-wl-view]'), view);
        drawFrame(); drawList();
        if (!cap('[data-wl-pages] li')) drawPages();
      };
      const wlSay = (t, bad) => { const m = $('[data-wl-msg]', wlForm); m.textContent = say(t); if (bad) m.dataset.state = 'bad'; else delete m.dataset.state; };
      const wlKind = () => $('[data-wl-kind] [aria-pressed="true"]', wlForm)?.dataset.value || 'pin';
      const wlFields = (kind, mode) => {
        $('[data-wl-kind]', wlForm).hidden = mode !== 'set';
        $('[data-wl-one]', wlForm).hidden = kind === 'key';
        $('[data-wl-again]', wlForm).hidden = kind === 'key' || mode !== 'set';
      };
      const wlAsk = (mode) => {
        wlForm.hidden = false; wlForm.dataset.mode = mode;
        const kb = $('[data-wl-kind] [data-value="key"]', wlForm);
        if (kb) kb.hidden = !SK()?.can();
        if (kb?.hidden && wlKind() === 'key') seg($('[data-wl-kind]', wlForm), 'pin');
        const kind = mode === 'set' ? wlKind() : wlock?.kind;
        wlFields(kind, mode);
        wlSay(mode === 'set' ? 'Choose a PIN, a password or a security key. You need it to sign in to your words in a tab.'
          : kind === 'key' ? `Touch or use the security key you set to ${mode === 'in' ? 'sign in' : 'remove the lock'}.`
          : `Type the ${kind === 'pin' ? 'PIN' : 'password'} to ${mode === 'in' ? 'sign in to your words in this tab' : 'remove the lock'}.`);
        $('[data-wl-go] span', wlForm).textContent = mode === 'set' ? 'Set the lock' : kind === 'key' ? 'Use the security key' : mode === 'in' ? 'Sign in' : 'Remove the lock';
        $('[data-wl-secret]', wlForm).value = ''; $('[data-wl-secret2]', wlForm).value = '';
        $('[data-wl-secret]', wlForm).inputMode = kind === 'pin' ? 'numeric' : 'text';
        paint(wlForm);
        (kind === 'key' ? $('[data-wl-go]', wlForm) : $('[data-wl-secret]', wlForm)).focus();
      };
      const signIn = () => { put(KEY.wopen, wlTag(wlock), sessionStorage); refresh(); };
      const signOut = () => { try { sessionStorage.removeItem(KEY.wopen); } catch { /* nothing kept */ } refresh(); };
      async function wlCheck() {
        if (wlock.kind === 'key') {
          if (!SK()?.can()) throw new Error('This browser cannot use a security key here.');
          const challenge = crypto.getRandomValues(new Uint8Array(32));
          wlSay('Touch or use your security key now.');
          let answer;
          try { answer = await navigator.credentials.get(SK().getOptions(wlock, challenge)); }
          catch (err) { throw new Error(err && err.name === 'NotAllowedError' ? 'The security key was not used, or it is not the one that was set.' : `The browser could not ask the security key (${err && err.message || err}).`); }
          if (!(await SK().verify(wlock, answer, challenge, location.origin))) throw new Error('That key’s answer did not match the key that was set.');
          return;
        }
        if ((await digest($('[data-wl-secret]', wlForm).value, wlock.salt)) !== wlock.hash) throw new Error(`That is not the ${wlock.kind === 'pin' ? 'PIN' : 'password'} that was set.`);
      }
      on('[data-wl-switch]', 'click', () => wlAsk(wlock ? 'off' : 'set'));
      on('[data-wl-signin]', 'click', () => wlAsk('in'));
      on('[data-wl-signout]', 'click', () => { signOut(); toast(sayBoth('Signed out of your words in this tab')); });
      on('[data-wl-kind]', 'click', (e) => { const b = e.target.closest('button[data-value]'); if (!b) return; seg(e.currentTarget, b.dataset.value); $('[data-wl-secret]', wlForm).inputMode = b.dataset.value === 'pin' ? 'numeric' : 'text'; wlFields(b.dataset.value, 'set'); });
      on('[data-wl-cancel]', 'click', () => { wlForm.hidden = true; delete wlForm.dataset.mode; });
      on('[data-wl-view]', 'click', (e) => {
        const b = e.target.closest('button[data-value]'); if (!b) return;
        view = b.dataset.value;
        if (view === 'in' && !wordsOpen()) wlAsk('in');
        wlDraw();
      });
      on('[data-wl-go]', 'click', async () => {
        const mode = wlForm.dataset.mode;
        try {
          if (mode === 'set') {
            const kind = wlKind();
            if (kind === 'key') {
              if (!SK()?.can()) throw new Error('This browser cannot use a security key here.');
              wlSay('Touch or use your security key now.');
              let cred;
              try { cred = await navigator.credentials.create(SK().createOptions('Words behind a lock', crypto.getRandomValues(new Uint8Array(32)), crypto.getRandomValues(new Uint8Array(16)))); }
              catch (err) { throw new Error(err && err.name === 'NotAllowedError' ? 'The security key was not used, or the request was cancelled. Nothing changed.' : `The browser could not set the security key (${err && err.message || err}). Nothing changed.`); }
              wlock = SK().lockFrom(cred);
            } else {
              const secret = $('[data-wl-secret]', wlForm).value;
              if (kind === 'pin' && !/^\d{4,8}$/.test(secret)) throw new Error('A PIN is 4 to 8 digits.');
              if (kind === 'password' && secret.length < 6) throw new Error('A password is at least 6 characters.');
              if (secret !== $('[data-wl-secret2]', wlForm).value) throw new Error('The two do not match.');
              const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
              wlock = { kind, salt, hash: await digest(secret, salt) };
            }
            put(KEY.wlock, wlock);
            signIn();
            toast(sayBoth('Your words are behind a lock now. This tab stays signed in.'));
          } else if (mode === 'in') {
            await wlCheck();
            signIn(); view = 'in';
            toast(sayBoth('Signed in to your words in this tab'));
          } else if (mode === 'off') {
            await wlCheck();
            try { localStorage.removeItem(KEY.wlock); sessionStorage.removeItem(KEY.wopen); } catch { /* nothing kept */ }
            wlock = null; refresh();
            toast(sayBoth('The lock is gone. Your words file shows in every tab again.'));
          }
          wlForm.hidden = true; delete wlForm.dataset.mode;
          wlDraw();
        } catch (err) { wlSay(err.message, true); }
      });
      cap('[data-wl-secret]')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cap('[data-wl-go]').click(); } });
      on('[data-wl-scan]', 'click', () => { const r = scan(leak); toast(sayBoth(r.state === 'clear' ? 'Leak scan clear' : 'Leak scan blocked'), { kind: r.state === 'clear' ? 'ok' : 'problem' }); });
      on('[data-wl-leak]', 'click', () => {
        const r = rows().find((x) => x.onlyYours && frameT.some((f) => f.o.toLowerCase().includes(x.plain.toLowerCase()))) || rows().find((x) => x.onlyYours);
        if (!r) { toast('None of your words is only yours, so there is nothing that could leak.', { kind: 'info' }); return; }
        const f = frameT.find((t) => t.o.toLowerCase().includes(r.plain.toLowerCase()));
        const plain = f ? f.o.slice(f.o.toLowerCase().indexOf(r.plain.toLowerCase()), f.o.toLowerCase().indexOf(r.plain.toLowerCase()) + r.plain.length) : 'plate';
        leak = { word: r.mine, plain };
        view = 'out';
        cap('[data-wl-fix]').hidden = false;
        wlDraw(); scan(leak);
      });
      on('[data-wl-fix]', 'click', () => { leak = null; cap('[data-wl-fix]').hidden = true; wlDraw(); scan(null); });
      // The public word list loads after this script; draw again once every script has run.
      if (window.BSG_PUBLIC && WL()) { drawPages(); wlDraw(); } else document.addEventListener('DOMContentLoaded', () => { drawPages(); wlDraw(); });
    }
    // narrator
    on('[data-pref="narr"]', 'click', () => { savePrefs({ narr: Object.assign({}, prefs.narr, { on: !prefs.narr.on }) }); if (prefs.narr.on) narrate('The narrator is on.', yueOf('The narrator is on.') || '', 'narr', true); else synth?.cancel(); });
    on('[data-pref="narr-lang"]', 'click', (e) => { const b = e.target.closest('button[data-value]'); if (b) savePrefs({ narr: Object.assign({}, prefs.narr, { lang: b.dataset.value }) }); });
    for (const k of ['rate', 'pitch']) on(`[data-narr="${k}"]`, 'input', (e) => savePrefs({ narr: Object.assign({}, prefs.narr, { [k]: clamp(e.target.value, k === 'rate' ? 0.5 : 0, 2, 1) }) }));
    on('[data-narr-test]', 'click', () => {
      if (!synth) { toast(sayBoth('This browser has no speech voices, so the narrator cannot speak here.')); return; }
      const was = prefs.narr.on; prefs.narr.on = true;
      narrate('This is how the narrator sounds.', yueOf('This is how the narrator sounds.') || '', 'test', true);
      prefs.narr.on = was;
    });
    // schedule
    const rf = cap('[data-rule-form]');
    let rSetting = 'theme'; let rValue = 'dark';
    let rEditing = null;
    const drawSetting = () => mountCombo($('[data-rule-setting]', rf), 'Setting', Object.entries(SET_OPTS).filter(([k]) => !(school.on && k === 'lang')).map(([value, o]) => ({ value, label: o.label, icon: 'tune' })), rSetting, (v) => { rSetting = v; rValue = SET_OPTS[v].values[0][0]; drawValue(); });
    const editMode = (r) => {
      rEditing = r ? r.id : null;
      const add = $('[data-rule-add]', rf);
      add.innerHTML = r ? `${icon('check', 's')}Save the rule` : `${icon('plus', 's')}Add the rule`;
      $('[data-rule-cancel]', rf).hidden = !r;
      rf.classList.toggle('editing', !!r);
      const note = $('[data-rule-editing]', rf);
      note.hidden = !r;
      if (r) note.textContent = `Changing ${ruleText(r).head}. Save the rule keeps it in its place in the list.`;
      for (const li of $$('[data-rules] li[data-id]')) li.classList.toggle('is-editing', li.dataset.id === rEditing);
    };
    const loadRule = (r) => {
      rSetting = r.setting; rValue = r.value;
      drawSetting(); drawValue();
      $('[data-rule-from]', rf).value = r.from; $('[data-rule-to]', rf).value = r.to;
      const every = r.days === 'every';
      sw($('[data-rule-every]', rf), every);
      $('[data-rule-days]', rf).hidden = every;
      for (const b of $$('[data-day]', rf)) b.setAttribute('aria-pressed', String(!every && r.days.includes(Number(b.dataset.day))));
      $('[data-rule-start]', rf).value = r.start || ''; $('[data-rule-end]', rf).value = r.end || '';
      $('[data-rule-label]', rf).value = r.label || '';
      for (const f of $$('input', rf)) f.dispatchEvent(new Event('input'));
      $('[data-rule-msg]', rf).textContent = '';
      editMode(r);
      rf.scrollIntoView({ block: 'center', behavior: B.moving() ? 'smooth' : 'auto' });
      $('[data-rule-setting] button', rf)?.focus({ preventScroll: true });
    };
    const drawValue = () => mountCombo($('[data-rule-value]', rf), 'Value', SET_OPTS[rSetting].values.map(([value, label]) => ({ value, label, icon: 'tune' })), rValue, (v) => { rValue = v; });
    if (rf) {
      drawSetting();
      drawValue();
      on('[data-rule-every]', 'click', (e) => { const now = e.currentTarget.getAttribute('aria-checked') !== 'true'; sw(e.currentTarget, now); $('[data-rule-days]', rf).hidden = now; });
      on('[data-rule-days]', 'click', (e) => { const b = e.target.closest('button[data-day]'); if (b) b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); });
      on('[data-rule-add]', 'click', () => {
        const every = $('[data-rule-every]', rf).getAttribute('aria-checked') === 'true';
        const days = every ? 'every' : $$('[data-day][aria-pressed="true"]', rf).map((b) => Number(b.dataset.day));
        const r = { id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), enabled: true, label: $('[data-rule-label]', rf).value.trim().slice(0, 60), setting: rSetting, value: rValue,
          from: $('[data-rule-from]', rf).value, to: $('[data-rule-to]', rf).value, days, start: $('[data-rule-start]', rf).value || '', end: $('[data-rule-end]', rf).value || '' };
        const msg = $('[data-rule-msg]', rf);
        if (!every && !days.length) { msg.textContent = say('Pick at least one day, or Every day.'); return; }
        if (!HM.test(r.from) || !HM.test(r.to)) { msg.textContent = say('Fill in both times.'); return; }
        if (r.start && r.end && r.end < r.start) { msg.textContent = say('The last date is before the first date.'); return; }
        if (!validRule(r)) { msg.textContent = say('This rule cannot be used.'); return; }
        msg.textContent = '';
        const was = rEditing && prefs.rules.find((x) => x.id === rEditing);
        if (was) {
          r.id = was.id; r.enabled = was.enabled !== false;
          savePrefs({ rules: prefs.rules.map((x) => (x.id === was.id ? r : x)) });
          editMode(null);
          $('[data-rule-label]', rf).value = '';
          toast(sayBoth('Rule saved'));
          return;
        }
        savePrefs({ rules: [...prefs.rules, r].slice(0, 50) });
        $('[data-rule-label]', rf).value = '';
        toast(sayBoth('Rule added'));
      });
      on('[data-rule-cancel]', 'click', () => { editMode(null); $('[data-rule-label]', rf).value = ''; $('[data-rule-msg]', rf).textContent = ''; });
    }
    let undoRules = null;
    on('[data-rules]', 'click', (e) => {
      const b = e.target.closest('[data-r]');
      if (!b) return;
      const id = b.closest('[data-id]').dataset.id;
      const list = [...prefs.rules];
      const i = list.findIndex((r) => r.id === id);
      if (b.dataset.r === 'edit') { if (rf && list[i]) loadRule(list[i]); return; }
      if (b.dataset.r === 'toggle') list[i] = Object.assign({}, list[i], { enabled: list[i].enabled === false });
      if (b.dataset.r === 'up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
      if (b.dataset.r === 'down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
      if (b.dataset.r === 'del') { if (rEditing === id && rf) editMode(null); undoRules = prefs.rules; list.splice(i, 1); const u = cap('[data-rule-undo]'); if (u) u.hidden = false; }
      savePrefs({ rules: list });
    });
    on('[data-rule-undo]', 'click', (e) => { if (undoRules) savePrefs({ rules: undoRules }); undoRules = null; e.currentTarget.hidden = true; toast(sayBoth('Rule put back')); });
    // forms that guide you: checks while typing
    guide(nm, (v) => {
      const raw = v.trim();
      if (!raw) return { s: 'note', t: 'Up to 40 characters. Pick an idea below or type your own.' };
      const n = cleanName(v);
      if (/[<>\u0000-\u001f]/.test(v)) return { s: 'warn', t: `Angle brackets and line breaks are left out, so it will read ${n}.` };
      if (n === prefs.name) return { s: 'note', t: 'That is already the name.' };
      if (v.trim().length > 40) return { s: 'warn', t: 'Only the first 40 characters are kept.' };
      return { s: 'ok', t: `${n.length} of 40 characters. Press Use this name or Enter.` };
    });
    on('[data-name-ideas]', 'click', (e) => { const b = e.target.closest('[data-idea]'); if (b && nm) { nm.value = b.dataset.idea; nm.dispatchEvent(new Event('input')); nm.focus(); } });
    const sfKindEl = cap('[data-sf-kind]');
    const sfSecret = cap('[data-sf-secret]');
    const sfAgain = cap('[data-sf-secret2]');
    const kindNow = () => $('[aria-pressed="true"]', sfKindEl)?.dataset.value || 'pin';
    const sfNew = () => form?.dataset.mode === 'on' && !school.lock;
    guide(sfSecret, (v) => {
      if (!sfNew()) return v ? { s: 'note', t: 'Press the button to check it.' } : { s: '', t: '' };
      if (!v) return { s: 'note', t: kindNow() === 'pin' ? 'A PIN is 4 to 8 digits.' : 'A password is at least 6 characters.' };
      if (kindNow() === 'pin') {
        if (/\D/.test(v)) return { s: 'bad', t: 'A PIN has digits only. Pick Password for letters.' };
        if (v.length < 4) return { s: 'warn', t: `${plural(4 - v.length, 'more digit', 'more digits')} to go.` };
        if (v.length > 8) return { s: 'bad', t: 'A PIN is at most 8 digits.' };
        if (/^(\d)\1+$/.test(v) || '0123456789'.includes(v) || '9876543210'.includes(v)) return { s: 'warn', t: 'This PIN is easy to guess. It still works.' };
        return { s: 'ok', t: 'This PIN can be used.' };
      }
      if (v.length < 6) return { s: 'warn', t: `${plural(6 - v.length, 'more character', 'more characters')} to go.` };
      return { s: 'ok', t: v.length < 10 ? 'This password can be used. A longer one is harder to guess.' : 'This password can be used.' };
    }, [sfKindEl]);
    guide(sfAgain, (v) => {
      if (!sfNew() || !v) return { s: '', t: '' };
      if (v === sfSecret.value) return { s: 'ok', t: 'Both match.' };
      if (sfSecret.value.startsWith(v)) return { s: 'note', t: 'So far so good. Keep typing.' };
      return { s: 'bad', t: 'Not the same as the first one.' };
    }, [sfSecret]);
    const rf2 = cap('[data-rule-form]');
    if (rf2) {
      const rFrom = $('[data-rule-from]', rf2);
      const rTo = $('[data-rule-to]', rf2);
      const rStart = $('[data-rule-start]', rf2);
      const rEnd = $('[data-rule-end]', rf2);
      guide(rTo, () => {
        const a = rFrom.value; const b = rTo.value;
        if (!HM.test(a) || !HM.test(b)) return { s: 'bad', t: 'Fill in both times.' };
        if (a === b) return { s: 'note', t: 'The same time twice: the rule runs all day.' };
        const now = ruleOn({ enabled: true, from: a, to: b, days: 'every', start: '', end: '' }, new Date());
        return { s: 'ok', t: `Runs ${span(a, b)}${b < a ? ', into the next day' : ''}.${now ? ' It would be in effect right now.' : ''}` };
      }, [rFrom]);
      guide(rEnd, () => {
        const a = rStart.value; const b = rEnd.value;
        if (!a && !b) return { s: 'note', t: 'No dates: the rule keeps going.' };
        if (a && b && b < a) return { s: 'bad', t: 'The last date is before the first date.' };
        const d0 = new Date(); const today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
        if (b && b < today) return { s: 'warn', t: 'The last date has passed, so the rule would not run.' };
        return { s: 'ok', t: a && b ? `From ${a} to ${b}.` : a ? `From ${a} on.` : `Until ${b}.` };
      }, [rStart]);
    }
    // focus modes
    on('[data-focus-list]', 'click', (e) => { const b = e.target.closest('[data-focus]'); if (b) savePrefs({ focus: Object.assign({}, prefs.focus, { [b.dataset.focus]: !prefs.focus[b.dataset.focus] }) }); });
    // dim sum troll switch: it slides back on, because the surprise cannot be turned off
    on('[data-dimsum-switch]', 'click', (e) => {
      const s = e.currentTarget;
      s.setAttribute('aria-checked', 'false');
      s.classList.add('spring');
      setTimeout(() => { s.setAttribute('aria-checked', 'true'); s.classList.remove('spring'); }, B.moving() ? 650 : 0);
      const m = cap('[data-dimsum-msg]');
      if (m) { m.textContent = ''; setTimeout(() => { m.textContent = say('Nice try. The dim sum surprise cannot be turned off.'); }, 50); }
    });
    on('[data-dimsum-now]', 'click', () => showDimSum(true));
    on('[data-mess-now]', 'click', () => messCheck(true));
    // reminders
    on('[data-pref="mess"]', 'click', () => savePrefs({ mess: Object.assign({}, prefs.mess, { on: !prefs.mess.on }) }));
    on('[data-pref="quiet"]', 'click', () => savePrefs({ mess: Object.assign({}, prefs.mess, { quiet: !prefs.mess.quiet }) }));
    for (const [sel, k] of [['[data-quiet-from]', 'from'], ['[data-quiet-to]', 'to']]) on(sel, 'change', (e) => { if (HM.test(e.target.value)) savePrefs({ mess: Object.assign({}, prefs.mess, { [k]: e.target.value }) }); });
  }

  // lists re-count after School mode takes parts away or puts them back
  // (site.js listens for bsg:lists)

  // ---------------------------------------------------------------- the first-run setup guide
  // A few steps that really set this website up: language, look, comfort and a name. Each
  // choice applies the moment it is made and writes the same records Settings reads, so
  // there is nothing to undo when the guide is closed halfway. It can be skipped, paused at
  // any step and picked up again from that step, from the invite or from Settings.
  const SETUP = 'bsg-setup';
  const SETUP_ASKED = 'bsg-setup-asked';
  const SETUP_STEPS = [
    { id: 'lang', title: 'Pick a language', ic: 'translate', lead: 'Which language should this website speak? You can change it any time in Settings.' },
    { id: 'look', title: 'Choose a look', ic: 'palette', lead: 'Light or dark, an accent colour and a text size. The page behind this window changes as you pick.' },
    { id: 'comfort', title: 'Make it comfortable', ic: 'calm', lead: 'How much moves, how busy the screen is and whether actions make a short sound.' },
    { id: 'name', title: 'Give it a name', ic: 'label', lead: 'A name of your own for this website, shown in the side menu and the browser tab. Leave it empty to keep the shipped name.' },
    { id: 'done', title: 'All set', ic: 'okcircle', lead: 'These choices are saved in this browser and are never sent anywhere.' },
  ];
  const setupRec = () => {
    const r = get(SETUP);
    if (!r || typeof r !== 'object' || !['open', 'skipped', 'done'].includes(r.state)) return null;
    return { state: r.state, step: Math.round(clamp(r.step, 0, SETUP_STEPS.length - 1, 0)), at: Number(r.at) || 0 };
  };
  const setupSave = (state, step = 0) => { put(SETUP, { state, step, at: Date.now() }); syncSetup(); };
  const setupSteps = () => SETUP_STEPS.filter((s) => !(school.on && (s.id === 'lang' || s.id === 'name')));
  const lookAll = () => Object.assign({ theme: 'device', accent: 'charge', motion: 'device', glass: 'regular', text: 'regular' }, get('bsg-site-settings') || {});
  const segHTML = (key, label, opts, cur, attr = 'data-su-set') => `<div class="seg su-seg" role="group" aria-label="${esc(label)}" ${attr}="${key}">${opts.map(([v, l, i]) => `<button type="button" data-value="${v}" aria-pressed="${v === cur}">${icon(i, 's')}<span>${esc(l)}</span></button>`).join('')}</div>`;
  const swHTML = (key, label, on) => `<button type="button" class="switch" role="switch" aria-checked="${Boolean(on)}" aria-label="${esc(label)}" data-su-sw="${key}"><span class="thumb">${icon('check', 's')}</span></button>`;
  const suRow = (title, text, ctl) => `<div class="su-row"><div><strong>${esc(title)}</strong>${text ? `<p class="cap">${esc(text)}</p>` : ''}</div>${ctl}</div>`;
  const LANG_L = { en: 'English', yue: 'Cantonese', both: 'English and Cantonese' };
  const THEME_L = { device: 'follows this device', light: 'light', dark: 'dark' };
  const MOTION_L = { device: 'follows this device', full: 'full', reduced: 'reduced', off: 'off' };
  const TEXT_L = { regular: 'regular', large: 'large', larger: 'larger' };

  let setupDlg = null;
  let setupAt = 0;
  let setupMax = 0;
  let setupNameDraft = null;
  function setupBody(step) {
    const L = lookAll();
    if (step.id === 'lang') {
      return `<div class="su-langs" role="group" aria-label="Language" data-su-lang>${[['en', 'English', 'english', 'Everything in English.'], ['yue', 'Cantonese', 'translate', 'Everything in Cantonese.'], ['both', 'Both', 'both', 'The Cantonese under the English.']].map(([v, l, i, t]) => `<button type="button" class="su-pick" data-value="${v}" aria-pressed="${prefs.lang === v}"><span class="su-pic">${icon(i)}</span><strong>${l}</strong><span class="cap">${t}</span>${icon('okcircle', 's su-tick')}</button>`).join('')}</div>`;
    }
    if (step.id === 'look') {
      return `${suRow('Theme', '', segHTML('theme', 'Theme', [['device', 'Device', 'device'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']], L.theme))}
        ${suRow('Accent colour', '', `<div class="swatches su-swatches" role="group" aria-label="Accent colour" data-su-set="accent">${[['charge', 'Charge'], ['green', 'Green'], ['violet', 'Violet'], ['teal', 'Teal'], ['red', 'Red'], ['rainbow', 'Rainbow']].map(([v, l]) => `<button type="button" class="sw-${v}" data-value="${v}" aria-pressed="${L.accent === v}" aria-label="${l}" title="${l}">${icon('check', 's')}</button>`).join('')}</div>`)}
        ${suRow('Text size', '', segHTML('text', 'Text size', [['regular', 'Regular', 'text'], ['large', 'Large', 'plus'], ['larger', 'Larger', 'zoom']], L.text))}
        <div class="su-sample" aria-hidden="true"><span class="chip acc">Sample</span><strong>This is how a panel looks</strong><span class="btn fill shine">${icon('spark', 's')}A main button</span></div>`;
    }
    if (step.id === 'comfort') {
      return `${suRow('Motion', 'Reduced keeps short fades. Off stops every animation.', segHTML('motion', 'Motion', [['device', 'Device', 'device'], ['full', 'Full', 'motion'], ['reduced', 'Reduced', 'calm'], ['off', 'Off', 'off']], L.motion))}
        ${suRow('Low stimulation', 'Softer colours, no surprises and no sounds.', swHTML('low', 'Low stimulation', prefs.focus.low))}
        ${suRow('Action sounds', 'A short sound when something is saved or goes wrong.', `<span class="su-swrow">${swHTML('sound', 'Action sounds', prefs.sound.on)}<button type="button" class="btn text" data-su-hear>${icon('play', 's')}<span>Hear one</span></button></span>`)}`;
    }
    if (step.id === 'name') {
      const v = setupNameDraft ?? prefs.name;
      return `<div class="su-name"><label class="tf">${icon('label', 's')}<span class="vh">Name for this website</span><input type="text" maxlength="40" autocomplete="off" spellcheck="false" data-su-name placeholder="${esc(SHIPPED_NAME)}" value="${esc(v)}"></label></div>
        <div class="namerecent nameideas"><span class="cap">Ideas:</span>${['Print Room', 'Ink Lab', 'My Printers', 'Layer by Layer'].map((x) => `<button type="button" class="chip btnchip" data-su-idea="${x}">${icon('spark', 's')}${x}</button>`).join('')}</div>`;
    }
    const L2 = lookAll();
    const rows = [
      ...(school.on ? [] : [['translate', 'Language', LANG_L[prefs.lang]]]),
      ['palette', 'Look', `${THEME_L[L2.theme] || L2.theme}, ${L2.accent} accent, ${TEXT_L[L2.text] || L2.text} text`],
      ['calm', 'Motion', MOTION_L[L2.motion] || L2.motion],
      ['focusmode', 'Low stimulation', prefs.focus.low ? 'on' : 'off'],
      ['sound', 'Action sounds', prefs.sound.on ? 'on' : 'off'],
      ...(school.on ? [] : [['label', 'Name', prefs.name || `${SHIPPED_NAME} (the shipped name)`]]),
    ];
    return `<div class="su-burst" aria-hidden="true">${Array.from({ length: 18 }, (_, n) => `<i style="--n:${n}"></i>`).join('')}</div>
      <ul class="su-sum">${rows.map(([i, k, v], n) => `<li style="--d:${n}">${icon(i, 's')}<span class="cap">${esc(k)}</span><strong data-no-words>${esc(v)}</strong></li>`).join('')}</ul>`;
  }
  function setupDraw(dir = 1) {
    const steps = setupSteps();
    setupAt = Math.min(Math.max(0, setupAt), steps.length - 1);
    setupMax = Math.max(setupMax, setupAt);
    const step = steps[setupAt];
    const last = setupAt === steps.length - 1;
    const d = setupDlg;
    $('[data-su-n]', d).textContent = last ? 'Setup finished' : `Step ${setupAt + 1} of ${steps.length - 1}`;
    $('[data-su-h]', d).textContent = step.title;
    $('[data-su-lead]', d).textContent = step.lead;
    $('[data-su-ic]', d).innerHTML = icon(step.ic);
    $('[data-su-bar]', d).style.setProperty('--p', String(setupAt / (steps.length - 1)));
    $('[data-su-dots]', d).innerHTML = steps.map((s, n) => `<li><button type="button" data-su-go="${n}" aria-label="${esc(s.title)}${n === setupAt ? ', this step' : ''}"${n === setupAt ? ' aria-current="step"' : ''}${n > setupMax || last ? ' disabled' : ''} class="${n !== setupAt && n <= setupMax ? 'did' : ''}">${n !== setupAt && n <= setupMax ? icon('check', 's') : icon(s.ic, 's')}</button></li>`).join('');
    const body = $('[data-su-body]', d);
    body.innerHTML = setupBody(step);
    body.dataset.step = step.id;
    body.classList.remove('su-in-l', 'su-in-r');
    void body.offsetWidth;
    body.classList.add(dir < 0 ? 'su-in-l' : 'su-in-r');
    $('[data-su=back]', d).hidden = setupAt === 0 || last;
    $('[data-su=skip]', d).hidden = last;
    $('[data-su=later]', d).hidden = last;
    $('[data-su=settings]', d).hidden = !last || S;
    const next = $('[data-su=next]', d);
    next.innerHTML = last ? `${icon('check', 's')}<span>Close</span>` : setupAt === steps.length - 2 ? `${icon('check', 's')}<span>Finish</span>` : `<span>Next</span>${icon('arrow', 's')}`;
    d.classList.toggle('is-done', last);
    if (step.id === 'name') {
      const inp = $('[data-su-name]', d);
      guide(inp, (v) => {
        const n = cleanName(v);
        if (!v.trim()) return { s: 'note', t: `Empty keeps the shipped name, ${SHIPPED_NAME}.` };
        if (n !== v.trim()) return { s: 'warn', t: `Some characters are left out: it will read ${n}.` };
        return { s: 'ok', t: `Pages and the browser tab will read ${n}.` };
      });
      inp.addEventListener('input', () => { setupNameDraft = inp.value; });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); setupNext(); } });
    }
    if (last) { setupSave('done', 0); sound('celebrate'); }
    else setupSave('open', setupAt);
    paint(d);
    emojiIn(d);
  }
  function setupNext() {
    const steps = setupSteps();
    if (setupAt === steps.length - 1) { setupClose(); return; }
    if (steps[setupAt].id === 'name' && setupNameDraft !== null) {
      const n = cleanName(setupNameDraft);
      if (n !== prefs.name) {
        const names = [prefs.name, ...prefs.names].map(cleanName).filter((x) => x && x !== n);
        savePrefs({ name: n, names: [...new Set(names)].slice(0, 5) });
      }
      setupNameDraft = null;
    }
    setupAt += 1;
    setupDraw(1);
  }
  function setupClose() {
    if (!setupDlg) return;
    const d = setupDlg;
    setupDlg = null;
    if (d.open) d.close();
    d.remove();
  }
  function setupLater() {
    const at = setupAt;
    const total = setupSteps().length - 1;
    setupSave('open', at);
    setupClose();
    toast(`Setup paused at step ${at + 1} of ${total}. Pick it up any time${S ? ' below' : ' from Settings'}.`, { kind: 'info', actions: [{ label: 'Pick it up now', icon: 'wand', run: () => openSetup(at) }] });
  }
  function setupSkip() {
    setupSave('skipped', setupAt);
    setupClose();
    toast('Setup skipped. The website keeps its defaults and anything you already picked.', { kind: 'info', actions: [{ label: 'Run it now', icon: 'wand', run: () => openSetup(0) }] });
  }
  function openSetup(from) {
    document.querySelector('.notice.setupask')?.remove();
    if (setupDlg) setupClose();
    const rec = setupRec();
    setupAt = Number.isFinite(from) ? from : rec?.state === 'open' ? rec.step : 0;
    setupNameDraft = null;
    setupMax = setupAt;
    const d = document.createElement('dialog');
    d.className = 'setup glass';
    d.setAttribute('aria-labelledby', 'su-h');
    d.setAttribute('aria-describedby', 'su-lead');
    d.innerHTML = `<div class="su-top"><span class="su-ic" data-su-ic aria-hidden="true"></span><div class="su-t"><span class="lbl" data-su-n></span><h2 id="su-h" data-su-h></h2></div><button type="button" class="ibtn su-x" data-su="later" aria-label="Finish later" title="Finish later">${icon('x')}</button></div>
      <div class="su-bar" data-su-bar aria-hidden="true"><i></i></div>
      <ol class="su-dots" data-su-dots aria-label="Steps"></ol>
      <p class="su-lead" id="su-lead" data-su-lead></p>
      <div class="su-body" data-su-body aria-live="polite"></div>
      <div class="su-foot"><button type="button" class="btn text" data-su="skip">${icon('off', 's')}<span>Skip setup</span></button><span class="su-sp"></span><a class="btn text" data-su="settings" href="${esc(root.dataset.root || '')}settings.html">${icon('gear', 's')}<span>All settings</span></a><button type="button" class="btn tone" data-su="back">${icon('back', 's')}<span>Back</span></button><button type="button" class="btn fill shine" data-su="next"></button></div>`;
    document.body.append(d);
    setupDlg = d;
    d.addEventListener('cancel', (e) => { e.preventDefault(); if (d.classList.contains('is-done')) setupClose(); else setupLater(); });
    d.addEventListener('click', (e) => {
      const t = e.target;
      const act = t.closest('[data-su]');
      if (act) {
        const a = act.dataset.su;
        if (a === 'next') setupNext();
        else if (a === 'back') { setupAt -= 1; setupDraw(-1); }
        else if (a === 'later') { if (d.classList.contains('is-done')) setupClose(); else setupLater(); }
        else if (a === 'skip') setupSkip();
        return;
      }
      const go = t.closest('[data-su-go]');
      if (go && !go.disabled) { const n = Number(go.dataset.suGo); const dir = n < setupAt ? -1 : 1; setupAt = n; setupDraw(dir); return; }
      const lb = t.closest('[data-su-lang] [data-value]');
      if (lb) { savePrefs({ lang: lb.dataset.value }); for (const b of $$('[data-su-lang] [data-value]', d)) b.setAttribute('aria-pressed', String(b === lb)); lb.classList.remove('su-pop'); void lb.offsetWidth; lb.classList.add('su-pop'); return; }
      const sb = t.closest('[data-su-set] [data-value]');
      if (sb) {
        const g = sb.closest('[data-su-set]');
        B.set({ [g.dataset.suSet]: sb.dataset.value });
        for (const b of $$('[data-value]', g)) b.setAttribute('aria-pressed', String(b === sb));
        const s = $('.su-sample', d); if (s) { s.classList.remove('su-flash'); void s.offsetWidth; s.classList.add('su-flash'); }
        return;
      }
      const swb = t.closest('[data-su-sw]');
      if (swb) {
        const k = swb.dataset.suSw;
        if (k === 'low') savePrefs({ focus: Object.assign({}, prefs.focus, { low: !prefs.focus.low }) });
        if (k === 'sound') { savePrefs({ sound: Object.assign({}, prefs.sound, { on: !prefs.sound.on }) }); sound('saved'); }
        swb.setAttribute('aria-checked', String(k === 'low' ? prefs.focus.low : prefs.sound.on));
        return;
      }
      if (t.closest('[data-su-hear]')) { sound('saved', true); return; }
      const idea = t.closest('[data-su-idea]');
      if (idea) { const inp = $('[data-su-name]', d); inp.value = idea.dataset.suIdea; setupNameDraft = inp.value; inp.dispatchEvent(new Event('input')); inp.focus(); }
    });
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    setupDraw(1);
    $('[data-su=next]', d).focus();
    return d;
  }
  function setupInvite() {
    if (S || school.on || /404/.test(document.title) || $('dialog[open]')) return; // Settings has its own Setup guide row
    const rec = setupRec();
    const again = rec?.state === 'open';
    if (rec && !again) return;
    if (again && get(SETUP_ASKED, sessionStorage)) return;
    put(SETUP_ASKED, true, sessionStorage);
    const total = setupSteps().length - 1;
    const n = notice({
      cls: 'setupask', emoji: '✨', title: again ? 'Pick up where you left off?' : 'Set up this website in a few steps',
      body: `<p>${again ? `Setup is paused at step ${rec.step + 1} of ${total}.` : `${total} short steps: language, look, comfort and a name. Every choice applies at once.`}</p><div class="su-mini" aria-hidden="true">${setupSteps().slice(0, -1).map((s, i) => `<i class="${again && i < rec.step ? 'did' : ''}">${icon(s.ic, 's')}</i>`).join('')}</div>`,
      buttons: `<button type="button" class="btn fill shine" data-sa="go">${icon('wand', 's')}<span>${again ? `Pick up at step ${rec.step + 1}` : 'Start'}</span></button><button type="button" class="btn text" data-sa="no">${icon('x', 's')}<span>Not now</span></button>`,
    });
    n.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sa]');
      if (!b) return;
      if (b.dataset.sa === 'go') { dismiss(n); openSetup(again ? rec.step : 0); }
      else { if (!again) setupSave('skipped', 0); dismiss(n); toast('Setup can be run any time from Settings.', { kind: 'info', sound: false }); }
    });
  }
  function syncSetup() {
    if (!S) return;
    const st = cap('[data-setup-state]');
    const run = cap('[data-setup-run]');
    if (!st || !run) return;
    const rec = setupRec();
    const total = setupSteps().length - 1;
    const when = rec?.at ? B.when(rec.at, 'date') : '';
    st.textContent = !rec ? 'Not run yet in this browser.'
      : rec.state === 'done' ? `Finished${when ? ` on ${when}` : ''}. Running it again starts from step 1 and shows your current choices.`
      : rec.state === 'open' ? `Paused at step ${rec.step + 1} of ${total}.`
      : 'Skipped. Nothing was changed by skipping it.';
    st.dataset.s = rec?.state || '';
    const label = rec?.state === 'open' ? `Pick up at step ${rec.step + 1}` : rec?.state === 'done' ? 'Run it again' : 'Run setup';
    const sp = $('span', run);
    if (sp && sp.textContent !== label) sp.textContent = label;
    const fresh = cap('[data-setup-fresh]');
    if (fresh) fresh.hidden = rec?.state !== 'open';
    paint(st);
  }
  if (S) {
    cap('[data-setup-run]')?.addEventListener('click', () => { const r = setupRec(); openSetup(r?.state === 'open' ? r.step : 0); });
    cap('[data-setup-fresh]')?.addEventListener('click', () => openSetup(0));
  }
  addEventListener('storage', (e) => { if (e.key === SETUP) syncSetup(); });
  syncSetup();
  setTimeout(setupInvite, 1200);

  // ---------------------------------------------------------------- start
  refresh();
  mo.observe(document.body, { childList: true, subtree: true });
  messCheck();
  dimSumDraw();
  window.BSG_PREFS = Object.freeze({
    say, sayBoth, word, checkWords, ruleOn, narrate, sound, setName, useWordsFile, fixRow, guide, setup: (step) => openSetup(Number.isFinite(step) ? step : undefined), showDimSum: () => showDimSum(true), showReminder: () => messCheck(true),
    state: () => ({ setup: setupRec(), name: prefs.name, sound: Object.assign({}, prefs.sound), lang: lang(), funEn: prefs.funEn, funYue: prefs.funYue, school: school.on, words: Boolean(words), override: Object.assign({}, override) }),
  });
})();

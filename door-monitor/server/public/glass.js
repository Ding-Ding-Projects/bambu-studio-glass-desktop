// Printer Door Monitor: the glass layer over the page.
// It gives every dropdown the house dropdown (a filter field with its own regex builder),
// gives every search with a regex switch the house regex builder, adds the command search
// (Ctrl+Shift+F), and plays the big moments: a door that opens or closes, a chime that plays,
// a cool down that finishes, a print that is done, setup that is finished, a wrong password.
// It changes no data and calls no API: the page script (app.js) does all of that.
// SPDX-License-Identifier: AGPL-3.0-only
import { pair, t } from './i18n.js';

const Kit = window.Kit;
const Match = window.BsgMatch;
const root = document.getElementById('root');
const fx = document.getElementById('fx');
const el = Kit.el;

function moving() {
  return document.body.classList.contains('bsg-anim') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ---------- House dropdown ----------
function dropdowns(scope) {
  for (const select of scope.querySelectorAll('select:not([data-g-done])')) {
    if (!select.getAttribute('aria-label') && select.id) {
      const label = document.querySelector(`label[for="${CSS.escape(select.id)}"]`);
      if (label) select.setAttribute('aria-label', label.textContent.trim());
    }
    Kit.dropdown(select);
  }
}

// ---------- House regex builder beside every search that has a regex switch ----------
const BLOCK_KEYS = { '.': 'rxAny', '\\d+': 'rxDigits', '\\w+': 'rxWord', '\\s': 'rxSpace', '^': 'rxStart', '$': 'rxEnd', '|': 'rxEither', '?': 'rxOptional' };
function builders(scope) {
  for (const rx of scope.querySelectorAll('button.rx:not([data-g-done])')) {
    rx.dataset.gDone = '1';
    const control = rx.closest('.control');
    const input = control && control.querySelector('input');
    if (!input) continue;
    rx.replaceChildren(Kit.icon('regex', 18));
    const strip = el('div', { class: 'g-rx-strip g-swap rx-build', hidden: true },
      el('strong', { text: t('kitRegexOn') }), el('span', { class: 'g-kbd', text: 'ECMAScript' }), el('span', { class: 'g-kbd', text: 'i' }),
      el('span', { class: 'g-spacer' }),
      Match.BLOCKS.map((b) => el('button', { type: 'button', title: b.token, text: BLOCK_KEYS[b.token] ? t(BLOCK_KEYS[b.token]) : b.label, onclick: () => {
        const r = Match.insertToken(input.value, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, b.token);
        input.value = r.text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
        input.setSelectionRange(r.cursor, r.cursor);
      } })));
    control.after(strip);
    const sync = () => { strip.hidden = rx.getAttribute('aria-pressed') !== 'true'; };
    new MutationObserver(sync).observe(rx, { attributes: true, attributeFilter: ['aria-pressed'] });
    sync();
  }
}

// ---------- The kit's own words, in the language of the page ----------
const KIT_WORDS = { 'Regex on': 'kitRegexOn', 'Nothing matches this filter.': 'kitNone', 'Any character': 'rxAny', Digits: 'rxDigits', 'Letters or digits': 'rxWord', Space: 'rxSpace', 'Starts with': 'rxStart', 'Ends with': 'rxEnd', Either: 'rxEither', Optional: 'rxOptional' };
function words(node) {
  const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walk.nextNode()) texts.push(walk.currentNode);
  for (const n of texts) {
    const s = n.nodeValue;
    const shown = /^(\d+) of (\d+) shown$/.exec(s);
    const bad = /^This pattern is not valid: (.*)$/.exec(s);
    let next = s;
    if (KIT_WORDS[s]) next = t(KIT_WORDS[s]);
    else if (shown) next = t('kitShown', { n: shown[1], total: shown[2] });
    else if (bad) next = `${t('kitBad')}: ${bad[1]}`;
    if (next !== s) n.nodeValue = next; // only when it differs, so the observer settles
  }
  for (const input of node.querySelectorAll('input[placeholder="Filter"]')) input.placeholder = t('kitFilter');
  for (const b of node.querySelectorAll('.g-rx[title="Regex builder"]')) b.title = t('kitBuilder');
}
new MutationObserver((list) => {
  for (const m of list) {
    const host = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    const pop = host && host.closest('.g-pop');
    if (pop) words(pop);
    for (const n of m.addedNodes) if (n.nodeType === 1 && n.matches('.g-pop')) words(n);
  }
}).observe(document.body, { childList: true, subtree: true, characterData: true });

// ---------- Command search: pages, and every action on the page in view ----------
const PAGES = [['monitor', 'navMonitor'], ['log', 'navLog'], ['queue', 'navQueue'], ['history', 'navHistory'], ['settings', 'navSettings']];
function labelOf(b) {
  return (b.getAttribute('aria-label') || b.textContent || '').replace(/\s+/g, ' ').trim();
}
function commandSearch() {
  const items = [];
  if (!document.getElementById('nav').hidden) {
    for (const [id, key] of PAGES) items.push({ label: t('cmdGo', { page: t(key) }), run: () => { location.hash = id; } });
  }
  const seen = new Set();
  const here = [];
  for (const b of root.querySelectorAll('button, summary, a[href]')) {
    if (b.disabled || b.closest('[hidden]') || b.closest('.g-combo') || b.closest('.g-rx-strip')) continue;
    const label = labelOf(b);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    here.push({ label: t('cmdHere', { what: label }), run: () => { b.scrollIntoView({ block: 'center' }); b.focus(); b.click(); } });
  }
  for (const s of root.querySelectorAll('.g-combo-btn')) {
    const label = s.getAttribute('aria-label');
    if (!label || seen.has(label)) continue;
    seen.add(label);
    here.push({ label: t('cmdHere', { what: label }), run: () => { s.scrollIntoView({ block: 'center' }); s.focus(); s.click(); } });
  }
  if (items.length && here.length) items.push({ sep: true });
  items.push(...here);
  const out = document.getElementById('sign-out');
  if (!out.hidden) items.push({ sep: true }, { label: t('signOut'), run: () => out.click() });
  const list = Kit.choiceList({ label: t('cmdSearch'), role: 'menu', items, onPick: (it) => { Kit.closePop(); it.run(); } });
  list.el.classList.add('cmd-pop');
  list.search.input.placeholder = t('cmdSearch');
  const btn = document.getElementById('cmd');
  const rect = btn.getBoundingClientRect();
  Kit.showPop(list.el, { point: { x: Math.max(8, rect.right - 560), y: rect.bottom + 6 }, owner: btn });
  words(list.el);
  list.search.input.placeholder = t('cmdSearch');
  list.search.focus();
}
document.getElementById('cmd').addEventListener('click', commandSearch);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); commandSearch(); }
});

// ---------- Effects ----------
function spot(node) {
  const r = node ? node.getBoundingClientRect() : null;
  return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: innerWidth / 2, y: innerHeight / 3 };
}
function put(node, ms) { fx.append(node); setTimeout(() => node.remove(), ms); }
function flash(tone) {
  for (const old of fx.querySelectorAll('.fx-flash')) old.remove();
  const f = el('div', { class: 'fx-flash' });
  f.style.setProperty('--tone', tone);
  put(f, 1200);
}
function ring(at, tone, delay = 0) {
  const r = el('div', { class: 'fx-ring', style: { left: `${at.x}px`, top: `${at.y}px`, animationDelay: `${delay}ms` } });
  r.style.setProperty('--tone', tone);
  put(r, 1300 + delay);
}
function word(text, tone) {
  const w = el('div', { class: 'fx-word', text });
  w.style.setProperty('--tone', tone);
  put(w, 2700);
}
function notes(at) {
  const glyphs = ['♪', '♫', '♪', '♬', '♫'];
  glyphs.forEach((g, i) => {
    const n = el('div', { class: 'fx-note', text: g, style: { left: `${at.x - 10}px`, top: `${at.y - 10}px`, animationDelay: `${i * 140}ms` } });
    n.style.setProperty('--dx', `${(i - 2) * 34}px`);
    put(n, 2000 + i * 140);
  });
}

const Glass = {
  // A door opened or closed: the whole window answers, then the tile and the bell.
  door(ev) {
    if (!moving()) return;
    const tone = ev.open ? 'var(--danger)' : 'var(--acc)';
    flash(tone);
    word(t(ev.open ? 'doorOpened' : 'doorClosed', { door: pair(ev.door) }), tone);
    requestAnimationFrame(() => {
      const tiles = document.querySelectorAll('#doors .door');
      const tile = tiles[['front', 'top', 'left', 'right'].indexOf(ev.door)];
      const at = spot(tile);
      ring(at, tone); ring(at, tone, 180);
      if (typeof ev.chime === 'string' && ev.chime.startsWith('played:')) notes(spot(document.querySelector('.a-chime .badge-ico') || tile));
    });
  },
  // A job in the print queue changed state.
  job(state) {
    if (!moving()) return;
    if (state === 'done') Kit.celebrate();
    else if (state === 'failed') flash('var(--danger)');
  },
};
window.Glass = Glass;

// ---------- What the page shows decides the rest ----------
let celebrated = false;
let cooled = false;
function moments() {
  // Setup finished: the last step of the first-run setup is on screen.
  const lastStep = root.querySelector('.stepper li:nth-child(4).on');
  if (lastStep && !celebrated) { celebrated = true; if (moving()) Kit.celebrate(innerWidth / 2, innerHeight / 3); }
  if (!lastStep) celebrated = false;
  // A wrong password, or any other error under a form: the card shakes once.
  for (const err of root.querySelectorAll('.err')) {
    const has = Boolean(err.textContent);
    if (has && err.dataset.shown !== err.textContent) {
      const card = err.closest('.card');
      if (card && moving()) { card.classList.remove('g-shake'); void card.offsetWidth; card.classList.add('g-shake'); setTimeout(() => card.classList.remove('g-shake'), 800); }
    }
    err.dataset.shown = err.textContent;
  }
  // Cool down finished.
  const panel = root.querySelector('.cool-panel');
  const now = Boolean(panel && panel.classList.contains('cooled'));
  if (now && !cooled && moving()) { const at = spot(panel.querySelector('.ring')); ring(at, 'var(--acc)'); ring(at, 'var(--acc2)', 200); }
  cooled = now;
}

let queued = false;
function refresh() {
  queued = false;
  dropdowns(root);
  builders(root);
  moments();
}
new MutationObserver(() => { if (!queued) { queued = true; queueMicrotask(refresh); } }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'], characterData: true });
refresh();

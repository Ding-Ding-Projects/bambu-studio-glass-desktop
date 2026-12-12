/* The script of a page made with the web app builder on the Tools page. The website never runs this file:
   the build keeps it as plain text in tools.html, and the builder writes it into each project as app.js.
   It reads the data files again every refresh and keeps a sent form on the screen. */
'use strict';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TONES = {"accent":"#1fa84f","second":"#0aa6a6","amber":"#e09b00"};
const pct = (v) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
function cards(bind, rows, tone) {
  if (bind === 'printers') return rows.map((r) => '<article class="wa-card" data-state="' + esc(r.state) + '"><div class="wa-card-top"><span class="wa-dot"></span><strong>' + esc(r.name) + '</strong></div><p>' + esc(r.status) + '</p><div class="wa-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct(r.progress) + '" aria-label="' + esc(r.name) + '"><span style="width:' + pct(r.progress) + '%;background:' + (TONES[tone] || TONES.accent) + '"></span></div></article>').join('');
  return rows.map((r) => '<article class="wa-card"><strong>' + esc(Object.values(r)[0]) + '</strong><p>' + Object.entries(r).slice(1).map(([k, v]) => esc(k) + ': ' + esc(v)).join(', ') + '</p></article>').join('');
}
function table(rows) {
  if (!rows.length) return '<p>No rows yet.</p>';
  const keys = Object.keys(rows[0]);
  return '<table><thead><tr>' + keys.map((k) => '<th scope="col">' + esc(k[0].toUpperCase() + k.slice(1)) + '</th>').join('') + '</tr></thead><tbody>' + rows.map((r) => '<tr>' + keys.map((k) => '<td>' + esc(r[k]) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
}
for (const el of document.querySelectorAll('[data-bind]')) {
  const bind = el.dataset.bind;
  if (bind === 'none') continue;
  const load = async () => {
    try {
      const res = await fetch('data/' + bind + '.json', { cache: 'no-store' });
      if (!res.ok) return;
      const rows = await res.json();
      if (!Array.isArray(rows)) return;
      el.innerHTML = el.classList.contains('wa-table') ? table(rows) : cards(bind, rows, el.dataset.tone);
    } catch (e) { /* keep what is shown */ }
  };
  setInterval(load, Number(el.dataset.refresh || 10) * 1000);
}
for (const f of document.querySelectorAll('[data-form]')) f.addEventListener('submit', (e) => { e.preventDefault(); f.querySelector('.wa-note').hidden = false; });

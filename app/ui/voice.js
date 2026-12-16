// Sound and voice in the window: the display name, action sound cues, the spoken narrator
// and the clean-up reminder. The rules live in lib/voice.js; this file plays and shows them.
// SPDX-License-Identifier: AGPL-3.0-only
(function () {
  'use strict';
  const ui = window.bsgUi;
  const Kit = window.Kit;
  const el = Kit.el;
  const V = window.BsgVoice;

  // ---------- Display name ----------
  let shownName = '';
  function applyName(p) {
    const name = V.nameOf(p.displayName);
    if (name === shownName) return;
    shownName = name;
    document.title = name;   // the title bar of the taskbar and the window switcher
    for (const n of document.querySelectorAll('.g-appname')) n.textContent = name;
    document.body.dataset.renamed = name === V.SHIPPED_NAME ? '' : 'yes';
  }

  // ---------- Action sounds ----------
  const PRIORITY = ['saved', 'notice', 'reminder', 'confirm', 'celebrate', 'problem'];
  let actx = null;
  let pending = null;
  let pendingTimer = 0;
  let muted = 0;          // the cue check plays its own cues
  const last = { kind: '', at: 0 };

  function playNow(kind, vol) {
    const notes = V.NOTES[kind];
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!notes || !Ctx || !(vol > 0)) return false;
    try {
      actx = actx || new Ctx();
      if (actx.state === 'suspended') actx.resume();
      const t0 = actx.currentTime + 0.01;
      const peak = 0.22 * vol;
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
      last.kind = kind; last.at = Date.now();
      document.body.dataset.sound = kind;
      setTimeout(() => { if (document.body.dataset.sound === kind) delete document.body.dataset.sound; }, 700);
      return true;
    } catch { return false; }
  }

  // Several cues in one burst (a notice and a celebration together) play once, the strongest one.
  function cue(kind, force = false) {
    if (!V.NOTES[kind]) return;
    if (!force && muted) return;
    const vol = force ? Math.max(0.3, (ui.prefs().soundVolume || 60) / 100) : V.cueVolume(ui.look(), new Date());
    if (!(vol > 0)) return;
    if (!pending || PRIORITY.indexOf(kind) > PRIORITY.indexOf(pending.kind)) pending = { kind, vol };
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => { const p = pending; pending = null; if (p) playNow(p.kind, p.vol); }, 60);
  }

  // Every notice already shows on screen and screen readers hear it; the cue joins it.
  Kit.onToast(({ text, tone }) => {
    cue(V.toneCue(tone));
    narrate(text, tone === 'danger' ? 'problem' : 'notice', tone === 'danger');
  });
  const celebrate = Kit.celebrate;
  Kit.celebrate = (...a) => { cue('celebrate'); return celebrate(...a); };
  const confirmTwoKey = Kit.confirmTwoKey;
  Kit.confirmTwoKey = async (...a) => { const yes = await confirmTwoKey(...a); if (yes) cue('confirm'); return yes; };

  // The cue check: every cue in order, each with the signal you would see.
  async function cueCheck() {
    muted++;
    const vol = Math.max(0.3, (ui.prefs().soundVolume || 60) / 100);
    try {
      let n = 0;
      for (const c of V.CUES) {
        n++;
        playNow(c.sound, vol);
        Kit.toast(`Cue ${n} of ${V.CUES.length}: ${c.label}. You also see: ${c.signal}.`, { tone: c.sound === 'problem' ? 'danger' : c.sound === 'notice' ? 'warn' : 'ok', ms: 2600 });
        await new Promise((r) => setTimeout(r, Math.max(900, V.cueLength(c.sound) * 1000 + 600)));
      }
    } finally { muted--; }
    const on = ui.look().sounds;
    Kit.toast(`Cue check finished: ${V.CUES.length} cues, each with a visible signal.${on ? '' : ' Action sounds are off, so only the check made sound.'}`);
  }

  // ---------- Spoken narrator ----------
  const synth = window.speechSynthesis || null;
  let queue = [];
  let speaking = false;
  const lastBy = new Map();
  function speakNext() {
    if (!synth || speaking || !queue.length) return;
    const line = queue.shift();
    const p = ui.prefs();
    const u = new SpeechSynthesisUtterance(line.text);
    u.lang = 'en-GB';
    const v = synth.getVoices().find((x) => /^en/i.test(x.lang) && x.default) || synth.getVoices().find((x) => /^en/i.test(x.lang));
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = p.narrateRate || 1; u.pitch = p.narratePitch || 1;
    speaking = true;
    document.body.dataset.speaking = 'yes';
    u.onend = u.onerror = () => { speaking = false; delete document.body.dataset.speaking; speakNext(); };
    synth.speak(u);
  }
  function narrate(text, kind = 'notice', urgent = false, force = false) {
    if (!synth || !text || (!force && (!ui.prefs().narrate || muted))) return false;
    queue = V.queueLine(queue, { text, kind, urgent }, Date.now(), lastBy);
    speakNext();
    return true;
  }
  function sayTest() {
    if (!synth) { Kit.toast('This computer has no speech voices, so the narrator cannot speak here.', { tone: 'warn' }); return; }
    const name = V.nameOf(ui.look().displayName);
    narrate(`This is the narrator in ${name}. Problems are always read first.`, 'test', true, true);
  }

  // ---------- Clean-up reminder ----------
  let messCard = null;
  // Notes what was chosen on the card showing now in today's list (lib/voice.js logAnswer).
  const answer = (a) => ui.setPref('messLog', V.logAnswer(ui.prefs().messLog, a, Date.now()));
  function closeMess(why) {
    if (!messCard) return;
    if (why) answer(why);
    const n = messCard; messCard = null;
    n.classList.add('is-out');
    setTimeout(() => n.remove(), document.body.classList.contains('bsg-anim') ? 360 : 0);
  }
  function showMess(force = false) {
    if (messCard && messCard.isConnected) return;
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const act = (id, icon, label, run, cta) => {
      const b = el('button', { type: 'button', class: `g-btn ${cta ? 'is-tonal' : 'is-text'} is-small`, dataset: cta ? { g: 'cta', m: id } : { m: id }, onclick: run }, Kit.icon(icon, 16), label);
      return b;
    };
    messCard = el('aside', { class: 'g-mess', role: 'status', 'aria-live': 'polite', 'aria-label': 'Clean-up reminder', dataset: { g: 'card' } },
      el('span', { class: 'g-mess-ic', 'aria-hidden': 'true' }, el('i', { class: 'g-mess-sparkle' }), el('i', { class: 'g-mess-sparkle is-b' }), Kit.icon('bell', 24)),
      el('div', { class: 'g-mess-text' },
        el('span', { class: 'g-eyebrow', text: `Reminder, ${time}` }),
        el('h3', { text: 'Did you clean the mess yet?' }),
        el('p', { text: 'Your brother\'s expectations are sky high. Even an atom growing wrong will start a war!' })),
      el('button', { type: 'button', class: 'g-ibtn g-mess-x', 'aria-label': 'Close the reminder', onclick: () => closeMess('closed') }, Kit.icon('x', 16)),
      el('div', { class: 'g-mess-acts' },
          act('done', 'check', 'Done', () => { closeMess('done'); Kit.toast('Nice and tidy. The next reminder waits its full interval.'); }, true),
          act('later', 'clock', 'Remind me in 1 hour', async () => { closeMess('later'); await ui.setPref('messLast', V.remindLater(ui.prefs(), Date.now())); Kit.toast('The reminder comes back in one hour.'); }),
          act('off', 'x', 'Turn off', async () => {
            closeMess('off');
            await ui.setPref('messReminder', false);
            // The notice carries the Clean-up reminder switch, so it can be turned back on right here.
            ui.settingToast('The clean-up reminder is off.', 'messReminder');
          })));
    document.body.append(messCard);
    requestAnimationFrame(() => messCard && messCard.classList.add('is-in'));
    cue('reminder', force && ui.prefs().sounds);
    narrate('Reminder. Did you clean the mess yet?', 'reminder');
    if (!force) ui.setPref('messLast', Date.now());
    ui.setPref('messLog', V.logShown(ui.prefs().messLog, Date.now(), !!force));
  }

  // Today's reminders, for the row in Preferences, Reminders: the next one counting down,
  // a count of what was chosen, and each card shown today.
  const TONE = { done: ['check', 'Done', 'is-ok'], later: ['clock', 'Remind me in 1 hour', 'is-acc'], off: ['bell', 'Turned off', 'is-bad'],
    closed: ['x', 'Closed', 'is-dim'], shown: ['bell', 'No answer yet', 'is-acc'] };
  function todayPanel() {
    const box = el('div', { class: 'g-mt' });
    let timer = 0;
    const draw = () => {
      if (!box.isConnected && timer) { clearInterval(timer); timer = 0; }
      const p = ui.look();
      const now = Date.now();
      const next = V.nextMess(p, p.messLast, now);
      const list = V.messToday(p.messLog, now);
      const n = V.messSummary(list);
      box.textContent = '';
      const quiet = next && V.inQuiet(new Date(next), p.quietStart, p.quietEnd);
      box.append(el('div', { class: `g-mt-next${next ? '' : ' is-off'}` },
        el('span', { class: 'g-mt-clock', 'aria-hidden': 'true' }, Kit.icon(next ? 'clock' : 'bell', 22)),
        el('div', { class: 'g-mt-when' }, el('span', { class: 'g-eyebrow', text: 'Next reminder' }),
          el('b', { text: next ? `${V.clock(next)}, ${V.untilText(next, now)}` : 'Off' }),
          quiet ? el('small', { text: 'That is in quiet hours, so it waits until they end.' }) : null),
        el('span', { class: 'g-chip', text: next ? `Every ${Math.max(3, Number(p.messEvery) || 3)} hours` : 'Turned off' })));
      if (!list.length) {
        box.append(el('p', { class: 'g-cap g-mt-none' }, Kit.icon('check', 16), 'No reminder has shown today yet.'));
        return;
      }
      const pill = (k, text) => (n[k] ? el('span', { class: 'g-chip', text }) : null);
      box.append(el('div', { class: 'g-mt-sum' }, el('span', { class: 'g-chip is-ok', text: `${n.shown} shown today` }),
        pill('done', `${n.done} done`), pill('later', `${n.later} put off`), pill('closed', `${n.closed} closed`), pill('off', `${n.off} turned off`)));
      box.append(el('div', { class: 'g-mt-list', role: 'list', 'aria-label': 'Reminders shown today, newest first' }, list.map((e, i) => {
        const [icon, label, tone] = TONE[e.a];
        const note = e.a === 'later' ? `Put off until ${V.clock(e.back)}` : e.a === 'closed' ? 'Closed with the cross, no answer' : e.a === 'off' ? 'The reminder was turned off here'
          : e.a === 'done' ? 'Marked as cleaned' : 'Still on screen or left open';
        return el('div', { class: `g-mt-row ${tone}${i === 0 ? ' is-newest' : ''}`, role: 'listitem', style: { '--i': String(Math.min(i, 12)) } },
          el('b', { class: 'g-mt-time', text: V.clock(e.t) }),
          el('span', { class: 'g-mt-ic', 'aria-hidden': 'true' }, Kit.icon(icon, 16)),
          el('div', { class: 'g-mt-text' }, el('b', { text: label }), el('small', { text: e.test ? `${note}. Shown with Show it now.` : note })));
      })));
    };
    draw();
    timer = setInterval(draw, 30 * 1000);
    return { node: box, set: draw, wide: true };
  }
  function messTick() {
    const p = ui.look();
    const r = V.messDue(p, p.messLast, Date.now());
    if (r.why === 'first') ui.setPref('messLast', r.note);
    else if (r.due) showMess(false);
  }

  ui.onPrefs(() => applyName(ui.look()));
  applyName(ui.look());
  // The first check waits until the saved settings have arrived.
  ui.ready.then(() => { applyName(ui.look()); messTick(); setInterval(messTick, 60 * 1000); });

  ui.voice = { cue, cueCheck, narrate, sayTest, showMess, closeMess, todayPanel, name: () => V.nameOf(ui.look().displayName) };
  ui.addCommand({ label: 'Run the sound cue check', run: cueCheck });
  ui.addCommand({ label: 'Hear the narrator', run: sayTest });
  ui.addCommand({ label: 'Show the clean-up reminder now', run: () => showMess(true) });
  ui.addCommand({ label: 'Turn action sounds off', when: () => ui.prefs().sounds, run: () => ui.setPref('sounds', false) });
  ui.addCommand({ label: 'Turn action sounds on', when: () => !ui.prefs().sounds, run: () => ui.setPref('sounds', true) });
  ui.addCommand({ label: 'Turn the spoken narrator on', when: () => !ui.prefs().narrate, run: () => ui.setPref('narrate', true) });
  ui.addCommand({ label: 'Turn the spoken narrator off', when: () => ui.prefs().narrate, run: () => ui.setPref('narrate', false) });
})();

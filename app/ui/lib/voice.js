// Sound and voice: the shipped name and the display name, the action sound cues, quiet hours
// and the clean-up reminder's timing. No window or audio here, so the tests can run it.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgVoice = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Crash reports, support logs and the door monitor always use this name.
  const SHIPPED_NAME = 'Bambu Studio Glass';
  const NAME_MAX = 40;
  const HOUR = 3600 * 1000;

  // A display name: one line, at most 40 characters, no markup characters. Empty means the shipped name.
  function cleanName(v) {
    if (typeof v !== 'string') return { ok: false, error: 'The name must be text.' };
    const s = v.replace(/\s+/g, ' ').trim();
    if (s.length > NAME_MAX) return { ok: false, error: `The name can be at most ${NAME_MAX} characters.` };
    if (/[<>{}\\`]/.test(s) || /[\u0000-\u001f\u007f]/.test(s)) return { ok: false, error: 'The name cannot hold < > { } \\ or ` characters.' };
    return { ok: true, value: s };
  }
  const nameOf = (displayName) => (cleanName(displayName || '').ok && String(displayName || '').trim() ? cleanName(displayName).value : SHIPPED_NAME);

  // Each cue: notes as [frequency, start second, length, wave]. Every cue also has a visible signal.
  const NOTES = {
    saved: [[784, 0, 0.09, 'sine'], [1175, 0.07, 0.14, 'sine']],
    notice: [[659, 0, 0.1, 'sine'], [587, 0.09, 0.16, 'sine']],
    problem: [[330, 0, 0.16, 'triangle'], [247, 0.13, 0.26, 'triangle']],
    confirm: [[523, 0, 0.1, 'sine'], [659, 0.08, 0.1, 'sine'], [784, 0.16, 0.22, 'sine']],
    celebrate: [[523, 0, 0.09, 'triangle'], [659, 0.07, 0.09, 'triangle'], [784, 0.14, 0.09, 'triangle'], [1047, 0.21, 0.32, 'sine'], [1568, 0.27, 0.28, 'sine']],
    reminder: [[880, 0, 0.12, 'sine'], [1109, 0.12, 0.12, 'sine'], [1319, 0.24, 0.3, 'sine']],
  };
  // The cue map: what each action plays and what you see at the same moment.
  const CUES = [
    { id: 'done', label: 'An action finished', sound: 'saved', signal: 'A green notice at the bottom right' },
    { id: 'warn', label: 'Something needs a look', sound: 'notice', signal: 'An amber notice at the bottom right' },
    { id: 'problem', label: 'Something went wrong', sound: 'problem', signal: 'A red notice, read out by screen readers at once' },
    { id: 'confirm', label: 'A two-key confirmation went through', sound: 'confirm', signal: 'The keys turn and the slider bursts' },
    { id: 'celebrate', label: 'A big finish, like a slice or a sent print', sound: 'celebrate', signal: 'Confetti and a ring, when motion is on' },
    { id: 'reminder', label: 'The clean-up reminder', sound: 'reminder', signal: 'A small card at the bottom right' },
  ];
  const cueLength = (kind) => (NOTES[kind] || []).reduce((m, [, at, len]) => Math.max(m, at + len), 0);
  const toneCue = (tone) => (tone === 'danger' ? 'problem' : tone === 'warn' ? 'notice' : 'saved');

  // Quiet hours run from start to end, whole hours on a 24 hour clock; they may cross midnight.
  function inQuiet(date, start, end) {
    const h = date.getHours();
    const s = Number(start), e = Number(end);
    if (s === e) return false;
    return s < e ? h >= s && h < e : h >= s || h < e;
  }
  // How loud a cue plays now, from 0 to 1. 0 means silent.
  function cueVolume(prefs, date) {
    if (!prefs || !prefs.sounds || !(prefs.soundVolume > 0)) return 0;
    const v = Math.min(100, prefs.soundVolume) / 100;
    if (inQuiet(date, prefs.quietStart, prefs.quietEnd)) return prefs.quietSound === 'soft' ? v / 2 : 0;
    return v;
  }

  // The clean-up reminder: never more than once every three hours, never in quiet hours.
  // last is when it last showed (or was put off from); a first ever start only notes the time.
  function messDue(prefs, last, now) {
    if (!prefs || !prefs.messReminder) return { due: false, why: 'off' };
    if (!Number.isFinite(last) || last <= 0) return { due: false, why: 'first', note: now };
    const every = Math.max(3, Number(prefs.messEvery) || 3) * HOUR;
    if (now - last < every) return { due: false, why: 'early', next: last + every };
    if (inQuiet(new Date(now), prefs.quietStart, prefs.quietEnd)) return { due: false, why: 'quiet' };
    return { due: true };
  }
  // "Remind me in 1 hour": sets the last time so the next one is due an hour from now.
  const remindLater = (prefs, now) => now - (Math.max(3, Number(prefs.messEvery) || 3) - 1) * HOUR;
  // After quiet hours end, the first reminder waits a full interval.
  function nextMess(prefs, last, now) {
    const r = messDue(prefs, last, now);
    if (r.why === 'off') return null;
    if (r.due) return now;
    if (r.next) return r.next;
    return now + Math.max(3, Number(prefs.messEvery) || 3) * HOUR;
  }

  // Today's reminders: each card shown, newest last, with what was chosen on it. Kept for today
  // and yesterday only, at most MESS_LOG_MAX entries. A shows the card was answered with:
  // done, later (Remind me in 1 hour), off (Turn off), closed (the cross), or shown (no answer yet).
  const MESS_LOG_MAX = 40;
  const MESS_ANSWERS = ['shown', 'done', 'later', 'off', 'closed'];
  const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const keepRecent = (log, now) => (Array.isArray(log) ? log : []).filter((e) => e && e.t >= dayStart(now) - 24 * HOUR && e.t <= now + HOUR);
  function logShown(log, now, test = false) {
    const e = { t: now, a: 'shown' };
    if (test) e.test = true;
    return [...keepRecent(log, now), e].slice(-MESS_LOG_MAX);
  }
  function logAnswer(log, a, now) {
    const list = keepRecent(log, now);
    if (!MESS_ANSWERS.includes(a) || !list.length) return list;
    const last = list[list.length - 1];
    if (last.a !== 'shown') return list;
    const e = { ...last, a };
    if (a === 'later') e.back = now + HOUR;
    return [...list.slice(0, -1), e];
  }
  // Today's entries, newest first, and how they were answered.
  const messToday = (log, now) => keepRecent(log, now).filter((e) => e.t >= dayStart(now)).sort((x, y) => y.t - x.t);
  function messSummary(list) {
    const n = { shown: list.length, done: 0, later: 0, off: 0, closed: 0, open: 0 };
    for (const e of list) { if (e.a === 'shown') n.open += 1; else n[e.a] += 1; }
    return n;
  }
  const clock = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  // "in 42 minutes", "in 2 hours 5 minutes", or "now".
  function untilText(t, now) {
    const m = Math.round((t - now) / 60000);
    if (m <= 0) return 'now';
    const h = Math.floor(m / 60), r = m % 60;
    const part = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    return `in ${h ? part(h, 'hour') + (r ? ' ' + part(r, 'minute') : '') : part(r, 'minute')}`;
  }

  // The narrator reads a notice once; repeats inside 2.5 seconds of the same kind replace the waiting one.
  function queueLine(queue, line, now, last = new Map()) {
    const q = queue.slice();
    if (!line.urgent && now - (last.get(line.kind) || 0) < 2500) {
      for (let i = q.length - 1; i >= 0; i--) if (q[i].kind === line.kind) q.splice(i, 1);
    }
    last.set(line.kind, now);
    q.push(line);
    while (q.length > 4) {
      const drop = q.findIndex((x) => !x.urgent);
      q.splice(drop >= 0 ? drop : 0, 1);
    }
    return q;
  }

  const hh = (h) => `${String(Number(h)).padStart(2, '0')}:00`;

  return { SHIPPED_NAME, NAME_MAX, HOUR, cleanName, nameOf, NOTES, CUES, cueLength, toneCue, inQuiet, cueVolume, messDue, remindLater, nextMess, queueLine, hh,
    MESS_LOG_MAX, MESS_ANSWERS, logShown, logAnswer, messToday, messSummary, clock, untilText };
});

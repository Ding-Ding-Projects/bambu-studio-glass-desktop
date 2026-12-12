// The drumroll on the Download page when GitHub Actions is turned off for the account.
// The roll builds up on screen, a cymbal flashes and the account's name lands. Sound plays
// only when the visitor presses Play: it is made here with the Web Audio API, no sound files.
// With reduced motion the name shows at once and nothing shakes.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const box = document.querySelector('[data-drumroll]');
  if (!box) return;
  const ROLL = 3600;
  const account = box.dataset.account || 'this account';
  const live = box.querySelector('[data-dr-live]');
  const reduced = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0;
  let timer = 0;
  let ctx = null;

  function setAmp(v) { box.style.setProperty('--amp', v.toFixed(3)); }

  function finish() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    setAmp(0);
    box.classList.remove('dr-rolling');
    box.classList.add('dr-done');
    if (live) live.textContent = `GitHub Actions is turned off for ${account}.`;
  }

  function roll(withSound) {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    box.classList.remove('dr-done', 'dr-rolling');
    if (live) live.textContent = 'Drumroll';
    if (withSound) play();
    if (reduced()) { finish(); return; }
    void box.offsetWidth; // start the entrance again
    box.classList.add('dr-rolling');
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / ROLL);
      setAmp(p * p);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    timer = setTimeout(finish, ROLL);
  }

  // ---- sound: a snare roll that speeds up and swells, then a crash and a low hit
  function play() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { if (ctx) ctx.close(); } catch { /* already closed */ }
    ctx = new AC();
    const ac = ctx;
    const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    const master = ac.createGain();
    master.gain.value = 0.55;
    master.connect(ac.destination);
    const t0 = ac.currentTime + 0.05;
    const len = ROLL / 1000;
    const hit = (at, level) => {
      const src = ac.createBufferSource();
      src.buffer = noise;
      const band = ac.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1700 + Math.random() * 500;
      band.Q.value = 0.7;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(level, at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
      src.connect(band).connect(g).connect(master);
      src.start(at, Math.random() * 0.8, 0.12);
    };
    for (let t = 0; t < len;) {
      const p = t / len;
      hit(t0 + t, 0.08 + 0.6 * p * p);
      t += (0.12 - 0.08 * p) * (0.85 + Math.random() * 0.3);
    }
    const end = t0 + len;
    const crash = ac.createBufferSource();
    crash.buffer = noise;
    crash.loop = true;
    const high = ac.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 4500;
    const cg = ac.createGain();
    cg.gain.setValueAtTime(0.0001, end);
    cg.gain.exponentialRampToValueAtTime(0.9, end + 0.01);
    cg.gain.exponentialRampToValueAtTime(0.0001, end + 2.4);
    crash.connect(high).connect(cg).connect(master);
    crash.start(end);
    crash.stop(end + 2.5);
    const kick = ac.createOscillator();
    const kg = ac.createGain();
    kick.frequency.setValueAtTime(130, end);
    kick.frequency.exponentialRampToValueAtTime(38, end + 0.45);
    kg.gain.setValueAtTime(0.0001, end);
    kg.gain.exponentialRampToValueAtTime(1, end + 0.01);
    kg.gain.exponentialRampToValueAtTime(0.0001, end + 0.6);
    kick.connect(kg).connect(master);
    kick.start(end);
    kick.stop(end + 0.7);
    setTimeout(() => { try { ac.close(); } catch { /* closed */ } }, ROLL + 3200);
  }

  box.querySelector('[data-dr-play]')?.addEventListener('click', () => roll(true));
  box.querySelector('[data-dr-again]')?.addEventListener('click', () => roll(false));
  window.BSG_DRUMROLL = { roll, finish };
  // The roll runs once by itself, silent: browsers only allow sound after a press.
  roll(false);
})();

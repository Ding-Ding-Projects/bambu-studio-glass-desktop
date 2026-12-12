// The parts of the slice service's web page that need no page to run:
// wording, sorting and what a search looks through. Loaded by the page and by the tests.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SliceLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function fmtBytes(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v < 0) return '';
    if (v < 1024) return `${v} B`;
    if (v < 1048576) return `${(v / 1024).toFixed(v < 10240 ? 1 : 0)} KB`;
    if (v < 1073741824) return `${(v / 1048576).toFixed(v < 10485760 ? 1 : 0)} MB`;
    return `${(v / 1073741824).toFixed(1)} GB`;
  }

  function fmtAgo(then, now) {
    const s = Math.max(0, Math.round((now - then) / 1000));
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
  }

  // "20m 31s, 3.7 g of Ink, 100 layers": what the engine reported for a sliced file.
  function resultLine(result) {
    if (!result || typeof result !== 'object') return '';
    const parts = [];
    if (result.estimated_time) parts.push(`Prints in ${result.estimated_time}`);
    if (typeof result.filament_g === 'number') parts.push(`${result.filament_g.toFixed(1)} g of Ink`);
    if (typeof result.layers === 'number') parts.push(`${result.layers} layers`);
    return parts.join(', ');
  }

  const isBusy = (job) => job.state === 'waiting' || job.state === 'slicing' || job.state === 'sending';

  // Slicing now: oldest first, so the list reads in the order things finish.
  // Sliced files: newest first. A failed slice stays in the sliced list so it can be tried again or removed.
  function splitJobs(jobs) {
    const list = Array.isArray(jobs) ? jobs : [];
    return {
      now: list.filter(isBusy).sort((a, b) => a.created - b.created),
      done: list.filter((j) => !isBusy(j)).sort((a, b) => (b.finished || b.created) - (a.finished || a.created)),
    };
  }

  // Everything a search of the sliced files list looks through.
  function jobText(job) {
    return [job.gcodeName, job.name, job.printer, job.process, (job.inks || []).join(' '),
      job.state === 'done' ? 'sliced' : job.state, job.error].filter(Boolean).join(' ');
  }

  function stateWords(job) {
    if (job.state === 'sending') return `Sending ${Math.round(job.percent || 0)}%`;
    if (job.state === 'waiting') return 'Waiting for a free slot';
    if (job.state === 'slicing') return `${job.text || 'Slicing'} ${Math.round(job.percent || 0)}%`;
    if (job.state === 'done') return 'Sliced';
    if (job.state === 'failed') return 'Could not be sliced';
    return job.state;
  }

  function modelAllowed(name, exts) {
    const n = String(name || '').toLowerCase();
    return (exts || ['.stl', '.obj']).some((e) => n.endsWith(e));
  }

  // The job settings travel in one header as base64url of UTF-8 JSON, so any
  // file or preset name survives the trip.
  function encodeJob(settings) {
    const json = JSON.stringify(settings);
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') return Buffer.from(json, 'utf8').toString('base64url');
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // Ids of slices that were busy at the last look and are sliced now.
  function newlySliced(before, after) {
    const was = new Map((before || []).map((j) => [j.id, j.state]));
    return (after || []).filter((j) => j.state === 'done' && was.has(j.id) && was.get(j.id) !== 'done').map((j) => j.id);
  }

  return { fmtBytes, fmtAgo, resultLine, splitJobs, jobText, stateWords, modelAllowed, encodeJob, newlySliced, isBusy };
});

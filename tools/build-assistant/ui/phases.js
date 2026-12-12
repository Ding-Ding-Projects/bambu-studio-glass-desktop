// Reads the build scripts' own output as it streams in and tells the steps apart.
// The scripts print "== Step name" when a step starts, "   took 1.2s" when the one before it ended,
// and "FAILED: what" when the build stops. Nothing here guesses a step that the scripts did not print.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BaPhases = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // What kind of line this is, for colouring the log.
  function kindOf(line) {
    if (/^== /.test(line)) return 'phase';
    if (/^FAILED: /.test(line)) return 'failed';
    if (/^> /.test(line)) return 'command';
    if (/^\s+took \d/.test(line)) return 'took';
    return 'plain';
  }

  function createPhases() {
    let rest = '';
    let list = [];
    let failure = null;

    function line(text) {
      const kind = kindOf(text);
      if (kind === 'phase') {
        const now = list[list.length - 1];
        if (now && now.state === 'now') now.state = 'done';
        const name = text.slice(3).trim();
        list.push({ name, state: name === 'Done' ? 'done' : 'now', took: null });
      } else if (kind === 'took') {
        const now = list[list.length - 1];
        const m = /took ([\d.,]+)s/.exec(text);
        if (now && m) now.took = `${m[1]} s`;
      } else if (kind === 'failed') {
        failure = text.slice(8).trim();
        const now = list[list.length - 1];
        if (now) now.state = 'failed';
      }
      return { text, kind };
    }

    return {
      // Takes a chunk of output, which can end in the middle of a line, and returns the whole lines in it.
      feed(chunk) {
        const parts = (rest + String(chunk).replace(/\r\n?/g, '\n')).split('\n');
        rest = parts.pop();
        return parts.map(line);
      },
      // The build ended: the last line may have had no line break, and a step that was running is over.
      end({ ok }) {
        const out = rest ? [line(rest)] : [];
        rest = '';
        const now = list[list.length - 1];
        if (now && now.state === 'now') now.state = ok ? 'done' : 'failed';
        return out;
      },
      reset() { rest = ''; list = []; failure = null; },
      list: () => list.map((p) => ({ ...p })),
      failure: () => failure,
    };
  }

  // "12 s", "1 min 05 s", "1 h 02 min".
  function elapsed(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
    return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  }

  return { createPhases, kindOf, elapsed };
});

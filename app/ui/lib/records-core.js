// Discussion records, the parts shared by the page and the main process: the coverage check of the
// feature records, and a simulated new build that moves the app's pin and leaves the project's pin.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  /** Coverage of the feature records: every feature has exactly one record, and no two share a title. */
  function coverage(data) {
    const feat = data.recs.filter((r) => r.c === 3);
    const ids = new Map(); for (const r of feat) ids.set(r.id, (ids.get(r.id) || 0) + 1);
    const missing = data.features.filter((id) => !ids.has(id));
    const twice = [...ids].filter(([, n]) => n > 1).map(([id]) => id);
    const titles = new Set(); const sameTitle = feat.filter((r) => (titles.has(r.t) ? true : (titles.add(r.t), false))).map((r) => r.t);
    return { ok: !missing.length && !twice.length && !sameTitle.length, have: data.features.length - missing.length, total: data.features.length, records: feat.length, missing, twice, sameTitle };
  }

  /** A simulated new build: a new announcement takes the app's pin; the project's own pin stays. Nothing is posted. */
  function simulateBuild(data, at = Math.floor(Date.now() / 1000)) {
    const top = data.recs.find((r) => r.c === 1 && r.k.startsWith('rel-'));
    const m = top && top.t.match(/(\d+)\.(\d+)\.(\d+)(?:-ci\.(\d+))?/);
    const next = m ? `${m[1]}.${m[2]}.${+m[3] + 1}${m[4] ? `-ci.${+m[4] + 1}` : ''}` : 'next';
    const sha = String(data.head || '').slice(0, 7) || 'unknown';
    return {
      unpinned: top ? top.t : '',
      rec: { k: 'sim-build', c: 1, sim: true, t: `Build ${next} changelog (simulated)`, u: at, p: 'app', n: 1,
        m: [['upload', `Pushed ${sha}, the commit this folder is on`, at, ''], ['check', 'Release workflow: would publish one normal release for this push', at, ''], ['download', `Release v${next}, simulated`, at, '']] },
    };
  }

  const api = { coverage, simulateBuild };
  globalThis.BSG_RECORDS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

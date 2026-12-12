// The same screens as plan.cjs, all in one theme and at one window size, for looking every screen
// over. BSG_REVIEW_THEME is light or dark; BSG_REVIEW_SIZE is a width and height such as 1040x700.
// Run it with BSG_SHOTS_PLAN=review.cjs. The pictures are for looking at, not for docs/screenshots.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const plan = require('./plan.cjs');

const theme = process.env.BSG_REVIEW_THEME || '';
const [w, h] = (process.env.BSG_REVIEW_SIZE || '').split('x').map(Number);
const size = w && h ? { width: w, height: h } : null;
const themed = (run) => (theme && run ? run.replace(/setPref\("theme", "(dark|light)"\)/g, `setPref("theme", ${JSON.stringify(theme)})`) : run);

module.exports = {
  ...plan,
  size: size || plan.size,
  steps: [
    ...(theme ? [{ run: `await window.bsgUi.setPref("theme", ${JSON.stringify(theme)});`, wait: 300 }] : []),
    ...plan.steps.map((s) => ({ ...s, run: themed(s.run), after: themed(s.after), ...(size && s.size ? { size } : {}) })),
  ],
};

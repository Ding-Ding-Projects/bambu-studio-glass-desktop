// How long a person would take to write some code, by the basic COCOMO model (Boehm, 1981),
// organic mode: effort in person-months = 2.4 x (thousands of lines) ^ 1.05, with 152 working
// hours in a person-month. It is a rough guide from line counts, not a measure of this project.
// SPDX-License-Identifier: AGPL-3.0-only

export const METHOD = 'basic COCOMO, organic mode: 2.4 x (thousands of lines) ^ 1.05 person-months, 152 working hours a month';
export const HOURS_PER_MONTH = 152;

/** Working hours a person would take for this many lines of code. */
export function personHours(lines) {
  const n = Number(lines);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return 2.4 * Math.pow(n / 1000, 1.05) * HOURS_PER_MONTH;
}

const round1 = (x) => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x));
const unit = (x, one, many) => `${round1(x)} ${round1(x) === 1 ? one : many}`;

/** "about 3 working hours", "about 4 working days", "about 6 working weeks", "about 14 person-months", "about 3.2 person-years". */
export function humanTime(hours) {
  const h = Number(hours);
  if (!Number.isFinite(h) || h <= 0) return 'no time';
  if (h < 1) return 'under an hour';
  if (h < 8) return `about ${unit(h, 'working hour', 'working hours')}`;
  if (h < 40) return `about ${unit(h / 8, 'working day', 'working days')}`;
  if (h < HOURS_PER_MONTH) return `about ${unit(h / 40, 'working week', 'working weeks')}`;
  const months = h / HOURS_PER_MONTH;
  if (months < 24) return `about ${unit(months, 'person-month', 'person-months')}`;
  return `about ${unit(months / 12, 'person-year', 'person-years')}`;
}

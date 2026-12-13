// Display times in Toronto without changing persisted timestamps or quiet hours.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgTime = factory();
})(this, function () {
  'use strict';
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  });
  function stamp(value, seconds = false, part = 'both') {
    if (value == null || value === '') return '';
    if (typeof value === 'string') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
      if (/^\d{4}-\d{2}-\d{2}[T ]\d\d:\d\d/.test(value) && !/(?:Z|[+-]\d\d:?\d\d)$/i.test(value)) {
        return value + ' (zone unknown)';
      }
    }
    const instant = new Date(value);
    if (!Number.isFinite(instant.getTime())) return '';
    const t = Object.fromEntries(formatter.formatToParts(instant).map(p => [p.type, p.value]));
    const date = t.year + '-' + t.month + '-' + t.day;
    const time = t.hour + ':' + t.minute + (seconds ? ':' + t.second : '') + ' ' + t.timeZoneName;
    return part === 'time' ? time : part === 'date' ? date : date + ' ' + time;
  }
  return { stamp, day: value => stamp(value, false, 'date'), clock: (value, seconds) => stamp(value, seconds, 'time') };
});

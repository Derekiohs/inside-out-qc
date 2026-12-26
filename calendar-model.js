/* Inside Out — calendar-model: date math and bar layout for the calendar.
   Pure functions (window.IOCal, and a CommonJS module for the node tests).
   Dates are 'YYYY-MM-DD' strings in the phone's local time. Weeks start on Sunday. */
(function (root) {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fromKey(k) { var p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(k, n) { var d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d); }
  function diffDays(a, b) { return Math.round((fromKey(b) - fromKey(a)) / 864e5); }
  function weekStart(k) { var d = fromKey(k); d.setDate(d.getDate() - d.getDay()); return toKey(d); }

  // A job's first and last day. No finish date = a one-day job. No start = not scheduled.
  function span(job) {
    if (!job.startDate) return null;
    var end = job.dueDate && job.dueDate >= job.startDate ? job.dueDate : job.startDate;
    return { start: job.startDate, end: end };
  }
  function onDay(job, k) { var s = span(job); return !!s && s.start <= k && s.end >= k; }

  // The weeks (each a Sunday key) that cover a month, 4 to 6 rows.
  function monthWeeks(year, month) {
    var first = toKey(new Date(year, month, 1)), last = toKey(new Date(year, month + 1, 0));
    var out = [], w = weekStart(first);
    while (w <= last) { out.push(w); w = addDays(w, 7); }
    return out;
  }

  // Bars for one week row: each job that touches the week gets a lane so bars never overlap.
  // col: 0 = Sunday. Longer and earlier jobs get the top lanes.
  function layoutWeek(jobs, wk) {
    var wEnd = addDays(wk, 6);
    var items = (jobs || []).map(function (j) { return { job: j, s: span(j) }; })
      .filter(function (x) { return x.s && x.s.start <= wEnd && x.s.end >= wk; })
      .sort(function (a, b) {
        return a.s.start < b.s.start ? -1 : a.s.start > b.s.start ? 1 : diffDays(b.s.start, b.s.end) - diffDays(a.s.start, a.s.end);
      });
    var lanes = [];
    return items.map(function (x) {
      var from = x.s.start < wk ? wk : x.s.start, to = x.s.end > wEnd ? wEnd : x.s.end;
      var c0 = diffDays(wk, from), c1 = diffDays(wk, to);
      var lane = 0;
      while (lanes[lane] !== undefined && lanes[lane] >= c0) lane++;
      lanes[lane] = c1;
      return { job: x.job, startCol: c0, endCol: c1, lane: lane, continuesLeft: x.s.start < wk, continuesRight: x.s.end > wEnd };
    });
  }

  // Days in [from, to] with more than `limit` jobs that aren't finished.
  function busyDays(jobs, from, to, limit) {
    var out = [];
    for (var k = from; k <= to; k = addDays(k, 1)) {
      var on = (jobs || []).filter(function (j) { return j.status !== 'done' && onDay(j, k); });
      if (on.length > limit) out.push({ day: k, jobs: on });
    }
    return out;
  }

  // Move a job so it starts on newStart, keeping its length.
  function shiftTo(job, newStart) {
    var s = span(job);
    if (!s) return { startDate: newStart, dueDate: newStart };
    var len = diffDays(s.start, s.end);
    return { startDate: newStart, dueDate: addDays(newStart, len) };
  }

  // Status used for the bar color.
  function barStatus(job, today) {
    if (job.status === 'done') return 'done';
    if (job.status === 'paused') return 'paused';
    var s = span(job);
    if (s && s.end < today) return 'late';
    return 'active';
  }

  var api = { toKey: toKey, fromKey: fromKey, addDays: addDays, diffDays: diffDays, weekStart: weekStart,
    span: span, onDay: onDay, monthWeeks: monthWeeks, layoutWeek: layoutWeek, busyDays: busyDays,
    shiftTo: shiftTo, barStatus: barStatus };
  root.IOCal = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

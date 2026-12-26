/* Inside Out — calendar-ui: month and week views of the job schedule.
   Owner: Month view with each job as a bar from start to finish, tap a day to see it or
   start a job there, tap a bar to open, move or re-date the job.
   Field lead: the same calendar, read-only, opening on the week. */
(function (root) {
  'use strict';
  var IO = root.IO, esc = IO.esc, C = root.IOCal;
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var STATUS_LABEL = { active: 'Scheduled', late: 'Past finish date', paused: 'Paused', done: 'Finished' };
  IO.calMove = null; // job id waiting for a new start day

  function owner() { return IO.canManageJobs(); }
  function limit() { return Number(IOStore.settings().maxJobsPerDay) || 2; }
  function niceDay(k, long) {
    var d = C.fromKey(k);
    return d.toLocaleDateString([], long ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function scheduled() { return IOStore.jobs().filter(function (j) { return j.startDate; }); }

  IO.views.calendar = {
    title: 'Calendar', nav: 'calendar',
    render: function (p) {
      var today = IO.today();
      var mode = p.mode || (owner() ? 'month' : 'week');
      var html = '<div class="seg">' + ['month', 'week'].map(function (m) {
        return '<button class="' + (m === mode ? 'active' : '') + '" data-action="cal-mode" data-mode="' + m + '">' + (m === 'month' ? 'Month' : 'Week') + '</button>';
      }).join('') + '</div>';
      if (IO.calMove) {
        var mj = IOStore.job(IO.calMove);
        html += '<div class="card cal-move spread"><span><b>Moving:</b> ' + esc(mj ? mj.name : '') + '<br/><span class="small">Tap the day it should start.</span></span>' +
          '<button class="btn sm" data-action="cal-move-cancel">Cancel</button></div>';
      }
      html += mode === 'month' ? month(p, today) : week(p, today);
      var unsched = IOStore.jobs().filter(function (j) { return !j.startDate && j.status !== 'done'; });
      if (unsched.length) {
        html += '<h3>Not on the calendar yet</h3>' + unsched.map(function (j) {
          return '<div class="card tap" data-action="cal-job" data-job="' + esc(j.id) + '"><b>' + esc(j.name) + '</b><div class="small muted">No start date. Tap to set one.</div></div>';
        }).join('');
      }
      return html;
    }
  };

  function month(p, today) {
    var ym = (p.month || today.slice(0, 7)).split('-');
    var y = +ym[0], m = +ym[1] - 1;
    var weeks = C.monthWeeks(y, m);
    var first = C.toKey(new Date(y, m, 1)), last = C.toKey(new Date(y, m + 1, 0));
    var jobs = scheduled();
    var busy = C.busyDays(jobs, first, last, limit());
    var busySet = {};
    busy.forEach(function (b) { busySet[b.day] = b.jobs.length; });
    var html = '<div class="spread cal-head"><button class="btn sm" data-action="cal-month" data-month="' + C.toKey(new Date(y, m - 1, 1)).slice(0, 7) + '" aria-label="Previous month">&#8249;</button>' +
      '<b class="cal-title">' + MONTHS[m] + ' ' + y + '</b>' +
      '<button class="btn sm" data-action="cal-month" data-month="' + C.toKey(new Date(y, m + 1, 1)).slice(0, 7) + '" aria-label="Next month">&#8250;</button></div>' +
      '<div class="row" style="justify-content:center;margin-bottom:8px"><button class="btn sm" data-action="cal-month" data-month="' + today.slice(0, 7) + '">Today</button>' +
      (owner() ? '<button class="btn sm primary" data-action="cal-new" data-day="' + (today.slice(0, 7) === y + '-' + (m < 9 ? '0' : '') + (m + 1) ? today : first) + '">+ New job</button>' : '') + '</div>';
    if (busy.length) {
      html += '<div class="card small cal-busy">&#9888; ' + busy.length + ' day' + (busy.length > 1 ? 's' : '') + ' this month ' + (busy.length > 1 ? 'have' : 'has') +
        ' more than ' + limit() + ' jobs going at once. They have a red number below.</div>';
    }
    html += '<div class="cal' + (IO.calMove ? ' picking' : '') + '"><div class="cal-dow">' + DOW.map(function (d) { return '<span>' + d.charAt(0) + '</span>'; }).join('') + '</div>';
    weeks.forEach(function (wk) {
      var bars = C.layoutWeek(jobs, wk);
      var lanes = bars.reduce(function (n, b) { return Math.max(n, b.lane + 1); }, 0);
      var rows = Math.max(lanes, 2);
      html += '<div class="cal-week" style="grid-template-rows:26px repeat(' + rows + ',24px)">';
      for (var i = 0; i < 7; i++) {
        var k = C.addDays(wk, i);
        var cls = 'cal-day' + (k.slice(0, 7) !== first.slice(0, 7) ? ' out' : '') + (k === today ? ' today' : '') + (busySet[k] ? ' busy' : '') + (k < today ? ' past' : '');
        html += '<button class="' + cls + '" style="grid-column:' + (i + 1) + ';grid-row:1 / span ' + (rows + 1) + '" data-action="cal-day" data-day="' + k + '" aria-label="' + esc(niceDay(k, true)) + (busySet[k] ? ', ' + busySet[k] + ' jobs' : '') + '">' +
          '<span class="n">' + +k.slice(8) + '</span>' + (busySet[k] ? '<span class="busy-n">' + busySet[k] + '</span>' : '') + '</button>';
      }
      bars.forEach(function (b) {
        var st = C.barStatus(b.job, today);
        html += '<button class="cal-bar ' + st + (b.continuesLeft ? ' cl' : '') + (b.continuesRight ? ' cr' : '') + (IO.calMove === b.job.id ? ' moving' : '') + '" ' +
          'style="grid-column:' + (b.startCol + 1) + ' / ' + (b.endCol + 2) + ';grid-row:' + (b.lane + 2) + '" data-action="cal-job" data-job="' + esc(b.job.id) + '" ' +
          'aria-label="' + esc(b.job.name + ', ' + STATUS_LABEL[st]) + '">' + esc(b.job.name) + '</button>';
      });
      html += '</div>';
    });
    html += '</div><div class="cal-legend">' + ['active', 'late', 'paused', 'done'].map(function (s) {
      return '<span><i class="cal-bar ' + s + '"></i>' + STATUS_LABEL[s] + '</span>';
    }).join('') + '</div>';
    return html;
  }

  function week(p, today) {
    var wk = p.week || C.weekStart(today);
    var jobs = scheduled();
    var html = '<div class="spread cal-head"><button class="btn sm" data-action="cal-week" data-week="' + C.addDays(wk, -7) + '" aria-label="Previous week">&#8249;</button>' +
      '<b class="cal-title">' + esc(niceDay(wk)) + ' – ' + esc(niceDay(C.addDays(wk, 6))) + '</b>' +
      '<button class="btn sm" data-action="cal-week" data-week="' + C.addDays(wk, 7) + '" aria-label="Next week">&#8250;</button></div>' +
      '<div class="row" style="justify-content:center;margin-bottom:10px"><button class="btn sm" data-action="cal-week" data-week="' + C.weekStart(today) + '">This week</button></div>';
    for (var i = 0; i < 7; i++) {
      var k = C.addDays(wk, i);
      var on = jobs.filter(function (j) { return C.onDay(j, k); });
      var open = on.filter(function (j) { return j.status !== 'done'; }).length;
      html += '<div class="cal-wday' + (k === today ? ' today' : '') + '"><div class="spread"><b>' + esc(niceDay(k, true)) + (k === today ? ' <span class="pill photo">Today</span>' : '') + '</b>' +
        (open > limit() ? '<span class="pill bad">' + open + ' jobs at once</span>' : '') + '</div>';
      if (!on.length) {
        html += '<div class="small muted" style="margin-top:4px">Nothing scheduled' +
          (IO.calMove ? ' · <a href="#" data-action="cal-day" data-day="' + k + '">Start it here</a>' : owner() ? ' · <a href="#" data-action="cal-new" data-day="' + k + '">+ New job</a>' : '') + '</div>';
      }
      on.forEach(function (j) {
        var s = C.span(j), n = C.diffDays(s.start, k) + 1, len = C.diffDays(s.start, s.end) + 1;
        var st = C.barStatus(j, today), next = IOJobs.nextSteps(j, Date.now()).next;
        html += '<div class="cal-wjob ' + st + '" data-action="cal-job" data-job="' + esc(j.id) + '">' +
          '<div class="spread"><b>' + esc(j.name) + '</b><span class="tiny">' + (len > 1 ? 'Day ' + n + ' of ' + len : 'One day') + '</span></div>' +
          (j.address ? '<div class="tiny">' + esc(j.address) + '</div>' : '') + IO.progressHtml(j) +
          (next && k === today ? '<div class="small" style="margin-top:4px"><span class="tiny">Next:</span> ' + esc(next.text) + '</div>' : '') + '</div>';
      });
      html += '</div>';
    }
    return html;
  }

  // ── Taps ──────────────────────────────────────────────────────────────────
  function keep(extra) { return Object.assign({}, IO.state.params, extra); }
  IO.actions['cal-mode'] = function (el) { IO.go('calendar', keep({ mode: el.getAttribute('data-mode') }), { replace: true }); };
  IO.actions['cal-month'] = function (el) { IO.go('calendar', keep({ mode: 'month', month: el.getAttribute('data-month') }), { replace: true }); };
  IO.actions['cal-week'] = function (el) { IO.go('calendar', keep({ mode: 'week', week: el.getAttribute('data-week') }), { replace: true }); };
  IO.actions['cal-new'] = function (el) { if (!IO.canManageJobs()) return; IO.closeSheet(); IO.go('jobForm', { start: el.getAttribute('data-day') }); };
  IO.actions['cal-move-cancel'] = function () { IO.calMove = null; IO.render(true); };

  IO.actions['cal-day'] = function (el) {
    var k = el.getAttribute('data-day');
    if (IO.calMove) { moveTo(IO.calMove, k); return; }
    var on = scheduled().filter(function (j) { return C.onDay(j, k); });
    IO.openSheet('<h3 style="margin-top:0">' + esc(niceDay(k, true)) + '</h3>' +
      (on.length ? on.map(function (j) {
        var st = C.barStatus(j, IO.today());
        return '<div class="cal-wjob ' + st + '" data-action="cal-job" data-job="' + esc(j.id) + '"><b>' + esc(j.name) + '</b>' +
          '<div class="tiny">' + esc(STATUS_LABEL[st]) + ' · ' + esc(dates(j)) + '</div>' + IO.progressHtml(j) + '</div>';
      }).join('') : '<p class="muted">Nothing scheduled this day.</p>') +
      (on.filter(function (j) { return j.status !== 'done'; }).length > limit() ? '<div class="pill bad" style="margin:8px 0">More than ' + limit() + ' jobs going this day</div>' : '') +
      '<div class="btn-row" style="margin-top:14px">' + (owner() ? '<button class="btn primary" data-action="cal-new" data-day="' + k + '">+ New job starting this day</button>' : '') +
      '<button class="btn" data-action="close-sheet">Close</button></div>');
  };

  function dates(j) {
    var s = C.span(j);
    if (!s) return 'No dates yet';
    return s.start === s.end ? niceDay(s.start) : niceDay(s.start) + ' to ' + niceDay(s.end);
  }

  IO.actions['cal-job'] = function (el) {
    var j = IOStore.job(el.getAttribute('data-job')); if (!j) return;
    var id = esc(j.id), st = C.barStatus(j, IO.today());
    var html = '<div class="tiny">' + esc(STATUS_LABEL[st]) + '</div><h3 style="margin:2px 0 6px">' + esc(j.name) + '</h3>' +
      '<div class="small muted">' + esc(dates(j)) + (j.address ? ' · ' + esc(j.address) : '') + '</div>' + IO.progressHtml(j) +
      '<button class="btn primary block" style="margin-top:14px" data-action="open-job" data-job="' + id + '">Open job</button>';
    if (owner()) {
      html += '<hr/><b>Reschedule</b>' +
        '<div class="btn-row" style="margin-top:8px"><button class="btn" data-action="cal-shift" data-job="' + id + '" data-n="-1">&#8592; 1 day earlier</button>' +
        '<button class="btn" data-action="cal-shift" data-job="' + id + '" data-n="1">1 day later &#8594;</button></div>' +
        '<button class="btn block" style="margin-top:8px" data-action="cal-pick" data-job="' + id + '">Move: tap a new start day on the calendar</button>' +
        '<div class="row" style="gap:10px;margin-top:8px"><div style="flex:1"><label class="f" for="cj-start">Start</label><input class="input" type="date" id="cj-start" value="' + esc(j.startDate || '') + '"/></div>' +
        '<div style="flex:1"><label class="f" for="cj-due">Finish</label><input class="input" type="date" id="cj-due" value="' + esc(j.dueDate || '') + '"/></div></div>' +
        '<button class="btn navy block" style="margin-top:10px" data-action="cal-save-dates" data-job="' + id + '">Save dates</button>';
    }
    html += '<button class="btn block" style="margin-top:10px" data-action="close-sheet">Close</button>';
    IO.openSheet(html);
  };

  function saveDates(id, fields, msg) {
    return IOStore.updateJob(id, fields).then(function () {
      IO.closeSheet(); IO.toast(msg || 'Dates saved'); IO.render(true);
    }, IO.fail);
  }
  function moveTo(id, k) {
    var j = IOStore.job(id); IO.calMove = null;
    if (!j) { IO.render(true); return; }
    var f = C.shiftTo(j, k);
    saveDates(id, f, 'Moved: ' + niceDay(f.startDate) + (f.dueDate !== f.startDate ? ' to ' + niceDay(f.dueDate) : ''));
  }
  IO.actions['cal-shift'] = function (el) { if (!IO.canManageJobs()) return;
    var j = IOStore.job(el.getAttribute('data-job')), n = +el.getAttribute('data-n');
    if (!j.startDate) { IO.toast('Set a start date first', true); return; }
    var f = C.shiftTo(j, C.addDays(j.startDate, n));
    saveDates(j.id, f, 'Moved ' + (n < 0 ? 'a day earlier' : 'a day later'));
  };
  IO.actions['cal-pick'] = function (el) { if (!IO.canManageJobs()) return;
    IO.calMove = el.getAttribute('data-job');
    IO.closeSheet();
    if (IO.state.view !== 'calendar') IO.go('calendar', { mode: 'month' }, { root: true }); else IO.render(true);
    IO.toast('Tap the day it should start');
  };
  IO.actions['cal-save-dates'] = function (el) { if (!IO.canManageJobs()) return;
    var s = document.getElementById('cj-start').value, d = document.getElementById('cj-due').value;
    if (!s) { IO.toast('Pick a start date', true); return; }
    if (d && d < s) { IO.toast('The finish date is before the start date', true); return; }
    saveDates(el.getAttribute('data-job'), { startDate: s, dueDate: d || s });
  };
})(window);

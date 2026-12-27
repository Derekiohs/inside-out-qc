/* Inside Out — field-ui: the middle brother's "Today" screen.
   One card per active job with the next step and a big button to do it. */
(function (root) {
  'use strict';
  var IO = root.IO, esc = IO.esc;

  IO.views.today = {
    title: 'Today',
    nav: 'today',
    render: function () {
      var now = Date.now(), plan = IOJobs.workflow(IOStore.jobs(), now, false, IOStore.mode === 'firebase');
      var current = plan.current, upcoming = plan.upcoming;
      var nm = IOStore.mode === 'firebase' ? (IOStore.user && IOStore.user.name) : IOStore.settings().fieldName;
      var hr = new Date().getHours();
      var html = '<h2>' + (hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening') + (nm && nm !== 'Field lead' ? ', ' + esc(nm) : '') + '</h2>';
      if (IO.canManageJobs()) html += '<button class="btn primary block" style="margin-bottom:12px" data-action="new-job">+ New project</button>';
      if (IOStore.pending) html += '<div class="card small"><span class="pill warn">' + IOStore.pending + ' waiting to upload</span> They are saved on this phone and will upload when there is signal.</div>';
      if (IOStore.mode === 'firebase' && !IOStore.jobsReady) return html + '<div class="empty">Loading assigned projects…</div>';
      html += '<div class="workflow-metrics"><div class="card"><strong>' + current.length + '</strong><span>Current projects</span></div><div class="card"><strong>' + plan.current.filter(function (r) { return r.attention; }).length + '</strong><span>Need attention</span></div></div><h3>Today’s priorities</h3>';
      if (!current.length) {
        html += '<div class="empty"><div class="big">&#128203;</div>No jobs for today.</div>';
      }
      current.forEach(function (row) {
        var job = row.job, ns = row, next = row.next;
        html += '<div class="card next">' +
          '<div class="spread"><div><b style="font-size:17px">' + esc(job.name) + '</b>' +
          (job.address ? '<div class="small"><a target="_blank" rel="noopener" href="' + IO.mapsLink(job.address) + '">' + esc(job.address) + '</a></div>' : '') +
          '</div><button class="btn sm" data-action="open-job" data-job="' + esc(job.id) + '">All steps</button></div>' +
          (row.reasons.length ? '<div class="workflow-reasons">' + row.reasons.map(function (reason) { return '<span class="pill warn">' + esc(reason) + '</span>'; }).join('') + '</div>' : '') +
          (job.dueDate ? '<div class="tiny">Target finish: ' + esc(job.dueDate) + '</div>' : '') + IO.progressHtml(job);
        if (row.punch.rows.length) {
          html += '<div class="small muted">Punch list: ' + row.punch.open + ' open · ' + row.punch.pending + ' awaiting sync · ' + row.punch.ready + ' ready for review · ' + row.punch.approved + ' approved</div>';
          var correction = row.punch.rows.find(function (r) { return r.open; });
          if (correction && (!next || next.id !== correction.step.id)) html += '<div class="tip"><b>' + (correction.overdue || correction.high || correction.dueToday ? 'Priority correction' : 'Open correction') + ':</b> ' + esc(correction.step.text) + '<div><button class="btn sm" data-action="open-step" data-job="' + esc(job.id) + '" data-step="' + esc(correction.step.id) + '">Open correction</button></div></div>';
        }
        if (next) {
          html += '<div style="margin-top:12px"><div class="label">Next · ' + esc(next.phase) + '</div>' +
            '<div class="step-text">' + esc(next.text) + '</div>' + IO.proofPill(next) +
            (next.tip ? '<div class="tip"><b>What good looks like:</b> ' + esc(next.tip) + '</div>' : '') +
            (next.proof === 'check'
              ? '<div class="btn-row" style="margin-top:10px"><button class="btn big primary" style="flex:2" data-action="check-step" data-job="' + esc(job.id) + '" data-step="' + esc(next.id) + '">&#10003; Done</button>' +
                '<button class="btn big" data-action="open-step" data-job="' + esc(job.id) + '" data-step="' + esc(next.id) + '">Details</button></div>'
              : '<button class="btn big block primary" style="margin-top:10px" data-action="open-step" data-job="' + esc(job.id) + '" data-step="' + esc(next.id) + '">Do this step</button>') + '</div>';
        } else if (row.ready) {
          html += '<div style="margin-top:12px"><span class="pill done">Awaiting PM sign-off</span> <button class="btn sm" data-action="open-job" data-job="' + esc(job.id) + '">Review project</button></div>';
        } else if (!row.progress.total) {
          html += '<div class="small muted" style="margin-top:12px">Open the project to review its checklist.</div>';
        }
        ns.waiting.forEach(function (w) {
          html += '<div class="small" style="margin-top:10px"><span class="pill videoPair">Waiting</span> ' + esc(w.step.text.split(':')[0]) +
            ': end video in ' + IO.fmtLeft(w.unlockAt - now) + ' (' + esc(IO.fmtWhen(w.unlockAt)) + ')</div>';
        });
        html += '</div>';
      });
      if (upcoming.length) {
        html += '<h3>Coming up</h3>' + upcoming.map(function (row) {
          var j = row.job;
          return '<div class="card tap" data-action="open-job" data-job="' + esc(j.id) + '"><b>' + esc(j.name) + '</b><div class="small muted">Starts ' + esc(j.startDate) + '</div>' + (row.reasons.length ? '<div class="workflow-reasons">' + row.reasons.map(function (reason) { return '<span class="pill warn">' + esc(reason) + '</span>'; }).join('') + '</div>' : '') + '</div>';
        }).join('');
      }
      return html;
    }
  };
})(window);



/* Owner-only team dashboard. Uses real membership and job assignments, not presence. */
(function (root) {
  'use strict';
  var IO = root.IO, esc = IO.esc, directory = null, pending = false, failed = false;
  var identity = '', generation = 0, fetchedAt = 0;
  var TTL = 60000;

  function ownerUid() {
    return IO.role() === 'owner' && IOStore.mode === 'firebase' && IOStore.user && IOStore.user.uid || '';
  }
  function syncIdentity() {
    var uid = ownerUid();
    if (uid !== identity) {
      identity = uid; generation++; directory = null; pending = false; failed = false; fetchedAt = 0;
    }
    return uid;
  }
  IOStore.onChange(syncIdentity);

  function loadDirectory() {
    var uid = syncIdentity();
    if (!uid || pending || failed || (directory && Date.now() - fetchedAt < TTL)) return;
    var token = ++generation;
    pending = true;
    IOStore.teamDirectory().then(function (members) {
      if (generation !== token || ownerUid() !== uid) return;
      pending = false; fetchedAt = Date.now(); directory = members;
      if (IO.state.view === 'team') IO.render(false);
    }, function () {
      if (generation !== token || ownerUid() !== uid) return;
      pending = false; failed = true; directory = null;
      if (IO.state.view === 'team') IO.render(false);
    });
  }
  function roleName(m) { return m.role === 'supervisor' ? 'Field Supervisor' : 'Field Employee'; }
  function assignments(j) { return Array.isArray(j.assignedUids) ? j.assignedUids : []; }
  function isActive(j) { return (j.status || 'active') === 'active'; }
  function isOverdue(j, today) { return j.status !== 'done' && j.dueDate && j.dueDate < today; }
  function statistics(jobs, flags, today) {
    var total = 0, done = 0, active = 0, overdue = 0;
    jobs.forEach(function (j) {
      var p = IOJobs.progress(j);
      total += p.total; done += p.done;
      if (isActive(j)) active++;
      if (isOverdue(j, today)) overdue++;
    });
    return { active: active, total: total, done: done, overdue: overdue, flags: flags.length };
  }
  function statLine(x) {
    return '<div class="small muted">' + x.active + ' active · ' + x.done + '/' + x.total +
      ' QC steps · ' + x.flags + ' flags · ' + x.overdue + ' overdue</div>';
  }
  function memberCard(m, jobs, flags, today) {
    var mine = jobs.filter(function (j) { return assignments(j).indexOf(m.uid) !== -1; });
    var mineIds = new Set(mine.map(function (j) { return j.id; }));
    return '<button class="card tap block" style="width:100%;text-align:left;color:inherit" data-action="team-member" data-uid="' + esc(m.uid) + '">' +
      '<div class="spread"><b>' + esc(m.name) + '</b><span class="pill">' + (m.active ? 'Active account' : 'Inactive account') + '</span></div>' +
      '<div class="small muted">' + roleName(m) + ' · ' + mine.length + ' assigned projects</div>' +
      statLine(statistics(mine, flags.filter(function (f) { return mineIds.has(f.job.id); }), today)) +
      (root.IOActivity ? root.IOActivity.memberHtml(m.uid, m.active, false) : '') + '</button>';
  }
  function jobCard(j, flags, today, now) {
    var next = IOJobs.nextSteps(j, now).next, last = IOJobs.lastActivity(j);
    var status = { active: 'Active', paused: 'Paused', done: 'Finished' }[j.status || 'active'] || 'Other';
    return '<div class="card"><div class="spread"><b>' + esc(j.name || 'Unnamed project') + '</b><span class="pill">' + status + '</span></div>' +
      (j.dueDate ? '<div class="small ' + (isOverdue(j, today) ? '' : 'muted') + '">' + (isOverdue(j, today) ? 'Overdue · ' : 'Due ') + esc(j.dueDate) + '</div>' : '<div class="tiny">No deadline set</div>') +
      IO.progressHtml(j) +
      (next && j.status !== 'done' ? '<div class="small" style="margin-top:6px"><span class="tiny">Next QC:</span> ' + esc(next.text) + '</div>' : '') +
      '<div class="tiny" style="margin-top:6px">' + (last ? 'Last QC update: ' + esc(IO.fmtWhen(last)) : 'No QC updates yet') + '</div>' +
      flags.map(function (f) { return '<div class="small flag ' + (f.level === 'high' ? 'high' : 'medium') + '" style="padding:4px 8px;margin-top:6px">' + esc(f.text) + '</div>'; }).join('') +
      '<div class="btn-row" style="margin-top:10px"><button class="btn sm" data-action="open-job" data-job="' + esc(j.id) + '">Open project</button>' +
      '<button class="btn sm" data-action="assign-team" data-job="' + esc(j.id) + '">Manage assignment</button></div></div>';
  }
  function sorted(jobs) {
    return jobs.slice().sort(function (a, b) {
      return Number(isActive(b)) - Number(isActive(a)) ||
        String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')) ||
        String(a.name || '').localeCompare(String(b.name || ''));
    });
  }
  IO.views.team = {
    title: 'Team', nav: 'team',
    render: function (p) {
      if (!syncIdentity()) return '<div class="empty">The team directory is available to the signed-in company owner.</div>';
      var header = '<div class="spread" style="margin-bottom:12px"><span class="small muted">Project accountability</span>' +
        '<button class="btn sm" data-action="team-refresh">Refresh</button></div>';
      if (failed) return header + '<div class="empty">Unable to load the staff directory. Check your connection and tap Refresh.</div>';
      if (!directory || !IOStore.jobsReady) return header + '<div class="empty">Loading verified staff and projects…</div>';
      var jobs = IOStore.jobs(), now = Date.now(), today = IOJobs.dayKey(now), flags = IOJobs.flags(jobs, now);
      var note = '<p class="small muted">QC progress is shared across assigned projects, not individual completion. ' +
        (root.IOActivity && root.IOActivity.enabled ? 'Activity estimates are foreground app use, not hours worked.' : 'Live app activity tracking is not enabled.') + '</p>';
      if (p.uid) {
        var member = directory.find(function (m) { return m.uid === p.uid; });
        if (!member) return header + '<button class="btn sm" data-action="team-all">Back to team</button><div class="empty">Staff member not available.</div>';
        var mine = sorted(jobs.filter(function (j) { return assignments(j).indexOf(member.uid) !== -1; }));
        var ids = new Set(mine.map(function (j) { return j.id; }));
        var myFlags = flags.filter(function (f) { return ids.has(f.job.id); });
        return header + '<button class="btn sm" data-action="team-all" style="margin-bottom:12px">Back to team</button>' +
          '<div class="card"><div class="spread"><h3>' + esc(member.name) + '</h3><span class="pill">' + (member.active ? 'Active account' : 'Inactive account') + '</span></div>' +
          '<div class="small muted">' + roleName(member) + ' · ' + mine.length + ' assigned projects</div>' + statLine(statistics(mine, myFlags, today)) +
          (root.IOActivity ? root.IOActivity.memberHtml(member.uid, member.active, true) : '') +
          '<p class="small" style="margin-top:8px">' + (member.role === 'supervisor' ? 'Responsibilities: project creation, field coordination, QC documentation and assigned project follow-through.' : 'Responsibilities: assigned project QC, checklists and proof documentation.') + '</p></div>' +
          note + '<h3>Assigned projects</h3>' + (mine.length ? mine.map(function (j) { return jobCard(j, myFlags.filter(function (f) { return f.job.id === j.id; }), today, now); }).join('') : '<div class="empty">No assigned projects yet.</div>');
      }
      var members = directory.slice().sort(function (a,b) { return Number(b.active) - Number(a.active) || a.name.localeCompare(b.name); });
      var eligible = new Set(members.filter(function (m) { return m.active; }).map(function (m) { return m.uid; }));
      var unassigned = sorted(jobs.filter(function (j) { return j.status !== 'done' && !assignments(j).some(function (uid) { return eligible.has(uid); }); }));
      return header + note + (root.IOActivity && root.IOActivity.reportHtml ? root.IOActivity.reportHtml() : '') + '<h3>Employees</h3>' + (members.length ? members.map(function (m) { return memberCard(m, jobs, flags, today); }).join('') : '<div class="empty">No employee accounts yet.</div>') +
        '<h3>Projects without active employee assignment (' + unassigned.length + ')</h3>' +
        (unassigned.length ? unassigned.map(function (j) { return jobCard(j, flags.filter(function (f) { return f.job.id === j.id; }), today, now); }).join('') : '<div class="empty">All open projects have an active employee assigned.</div>');
    },
    after: function () { loadDirectory(); if (root.IOActivity) root.IOActivity.watchTeam(); }
  };
  IO.actions['team-refresh'] = function () {
    if (!syncIdentity()) return;
    generation++; pending = false; failed = false; directory = null; fetchedAt = 0;
    if (root.IOActivity) root.IOActivity.refreshTeam(); IO.render(false);
  };
  IO.actions['team-member'] = function (el) {
    if (!syncIdentity() || !directory) return;
    var uid = el.getAttribute('data-uid');
    if (directory.some(function (m) { return m.uid === uid; })) IO.go('team', { uid: uid }, { replace: true });
  };
  IO.actions['team-all'] = function () { if (syncIdentity()) IO.go('team', {}, { replace: true }); };
})(window);

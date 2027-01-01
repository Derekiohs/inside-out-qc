/* Inside Out — owner-ui: the older brother's tracking screens (feed, red flags),
   plus the job list, new/edit job form and settings that both brothers use.
   No approvals anywhere: the owner watches, and calls if something looks off. */
(function (root) {
  'use strict';
  var IO = root.IO, esc = IO.esc;

  function contactButtons(job, step) {
    var s = IOStore.settings();
    var phone = IO.role() === 'owner' ? s.fieldPhone : s.ownerPhone;
    if (!phone) return '';
    var body = 'About ' + job.name + (step ? ': ' + step.text.slice(0, 80) : '');
    return '<div class="btn-row" style="margin-top:8px"><a class="btn sm" href="tel:' + esc(phone) + '">Call</a>' +
      '<a class="btn sm" href="sms:' + esc(phone) + '?&body=' + encodeURIComponent(body) + '">Text</a></div>';
  }
  IO.contactButtons = contactButtons;

  IO.views.overview = {
    title: 'Project overview', nav: 'overview',
    render: function () {
      if (IO.role() !== 'owner') return '<div class="empty">Project manager access required.</div>';
      var html = '<div class="workflow-header"><h2>Project overview</h2><div class="btn-row"><button class="btn primary" data-action="new-job">+ New project</button><button class="btn" data-action="nav" data-view="feed">Activity feed</button></div></div>';
      html += root.IOPush?.notificationsHtml?.() || '';
      if (IOStore.mode === 'firebase' && IOStore.crm) html += '<div class="card crm-overview"><div><b>Client relationships & sales</b><p class="small muted">Manage inquiries, follow-ups and Google review invitations.</p></div><div class="btn-row"><button class="btn primary" data-action="crm-quick-lead">+ Quick lead</button><button class="btn" data-action="nav" data-view="crm">Open CRM</button></div></div>';
      if (IOStore.mode === 'firebase' && !IOStore.jobsReady) return html + '<div class="empty">Loading projects…</div>';
      var jobs = IOStore.jobs(), plan = IOJobs.workflow(jobs, Date.now(), IOStore.mode === 'firebase', IOStore.mode === 'firebase');
      html += '<div class="workflow-metrics"><button class="card" data-action="nav" data-view="jobs"><strong>' + plan.active + '</strong><span>Active projects</span></button>' +
        '<div class="card"><strong>' + plan.attention.length + '</strong><span>Need attention</span></div>' +
        '<div class="card"><strong>' + plan.ready.length + '</strong><span>Ready for sign-off</span></div></div>';
      function project(r) {
        var j = r.job;
        return '<div class="card workflow-project"><div class="spread"><b>' + esc(j.name) + '</b><button class="btn sm" data-action="open-job" data-job="' + esc(j.id) + '">Open project</button></div>' +
          (r.reasons.length ? '<div class="workflow-reasons">' + r.reasons.map(function (reason) { return '<span class="pill warn">' + esc(reason) + '</span>'; }).join('') + '</div>' : '') +
          (r.future ? '<div class="tiny">Starts ' + esc(j.startDate) + '</div>' : '') +
          (j.dueDate ? '<div class="tiny">Target finish: ' + esc(j.dueDate) + '</div>' : '') + IO.progressHtml(j) +
          (r.punch.rows.length ? '<div class="small muted">Punch list: ' + r.punch.open + ' open · ' + r.punch.pending + ' awaiting sync · ' + r.punch.ready + ' ready for review · ' + r.punch.approved + ' approved</div>' : '') +
          (r.ready ? '<div class="small"><span class="pill done">Ready for sign-off</span></div>' : r.next ? '<div class="small"><b>Next QC step:</b> ' + esc(r.next.text) + '</div>' : r.waiting.length ? '<div class="small muted">Waiting for timed proof</div>' : '') + '</div>';
      }
      function section(label, rows, empty) {
        return '<h3>' + label + '</h3>' + (rows.length ? '<div class="workflow-projects">' + rows.map(project).join('') + '</div>' : '<div class="card small muted">' + empty + '</div>');
      }
      var review = [];
      plan.current.concat(plan.upcoming).forEach(function (r) { r.punch.rows.forEach(function (item) { if (item.status === 'ready') review.push({job:r.job,item:item}); }); });
      if (review.length) html += '<h3>Corrections ready for review (' + review.length + ')</h3><div class="workflow-projects">' + review.slice(0,5).map(function (r) {
        return '<div class="card"><b>' + esc(r.item.step.text) + '</b><div class="small muted">' + esc(r.job.name) + ' · ' + esc(r.item.meta.location) + '</div><button class="btn sm" style="margin-top:8px" data-action="open-step" data-job="' + esc(r.job.id) + '" data-step="' + esc(r.item.step.id) + '">Review photo</button></div>';
      }).join('') + '</div>' + (review.length > 5 ? '<button class="btn block" data-action="nav" data-view="jobs">See all projects</button>' : '');
      html += section('Needs attention', plan.attention, 'No projects flagged for attention.') +
        section('Ready for sign-off', plan.ready.filter(function (r) { return !r.attention; }), 'No projects ready for sign-off.') +
        section('In progress', plan.current.filter(function (r) { return !r.attention && !r.ready; }), 'No other current projects.') +
        section('Upcoming', plan.upcoming.filter(function (r) { return !r.attention; }), 'No other upcoming projects.') +
        '<div class="btn-row workflow-links"><button class="btn" data-action="nav" data-view="team">Team & assignments</button><button class="btn" data-action="nav" data-view="flags">QC flags</button><button class="btn" data-action="nav" data-view="calendar">Calendar</button></div>';
      return html;
    }
  };

  // ── Feed ──────────────────────────────────────────────────────────────────
  IO.views.feed = {
    title: 'Activity feed', nav: 'overview',
    render: function (p) {
      var range = p.range || 'today', jobFilter = p.job || '';
      var now = Date.now();
      var since = range === 'today' ? new Date(new Date().setHours(0, 0, 0, 0)).getTime() : range === 'week' ? now - 7 * 864e5 : 0;
      var jobs = IOStore.jobs();
      var html = '<button class="btn sm" data-action="nav" data-view="overview" style="margin-bottom:12px">Project overview</button><div class="seg">' + ['today', 'week', 'all'].map(function (r) {
        return '<button class="' + (r === range ? 'active' : '') + '" data-action="feed-range" data-range="' + r + '">' + { today: 'Today', week: '7 days', all: 'All' }[r] + '</button>';
      }).join('') + '</div>';

      if (range === 'today') {
        var sum = IOJobs.daySummary(jobs, now).filter(function (r) { return r.job.status === 'active' || r.stepsDone; });
        if (sum.length) {
          html += '<h3 style="margin-top:4px">End-of-day summary</h3>';
          sum.forEach(function (r) {
            html += '<div class="card tap" data-action="open-job" data-job="' + esc(r.job.id) + '">' +
              '<div class="spread"><b>' + esc(r.job.name) + '</b><span class="tiny">' + (r.last ? 'last ' + esc(IO.fmtTime(r.last)) : 'nothing yet') + '</span></div>' +
              '<div class="small muted">' + r.stepsDone + ' steps · ' + r.photos + ' photos · ' + r.videos + ' videos today' +
              (r.phases.length ? ' · ' + esc(r.phases.join(', ')) : '') + '</div>' +
              IO.progressHtml(r.job) +
              (r.next ? '<div class="small" style="margin-top:6px"><span class="tiny">Up next:</span> ' + esc(r.next.text) + '</div>' : '') + '</div>';
          });
        }
      }

      html += '<div class="spread"><h3>Photos, videos & check-offs</h3></div>' +
        '<select class="input" data-change="feed-job" style="margin-bottom:12px"><option value="">All jobs</option>' +
        jobs.map(function (j) { return '<option value="' + esc(j.id) + '"' + (j.id === jobFilter ? ' selected' : '') + '>' + esc(j.name) + '</option>'; }).join('') + '</select>';
      var items = IOJobs.feed(jobs, { since: since, jobId: jobFilter || null, limit: 150 });
      if (!items.length) return html + '<div class="empty"><div class="big">&#128247;</div>Nothing yet' + (range === 'today' ? ' today' : '') + '.<br/>Photos and videos show up here as soon as they are taken.</div>';
      var lastDay = '';
      items.forEach(function (it) {
        var day = IO.fmtDay(it.at);
        if (range !== 'today' && day !== lastDay) { html += '<div class="tiny" style="margin:14px 0 6px;font-weight:700">' + esc(day) + '</div>'; lastDay = day; }
        var thumb = it.proof ? IO.thumbHtml(it.job, it.step, it.index, it.proof) : '<div class="thumb check">&#10003;</div>';
        html += '<div class="card"><div class="feed-item">' + thumb + '<div style="flex:1;min-width:0">' +
          '<div class="tiny"><a href="#" data-action="open-job" data-job="' + esc(it.job.id) + '">' + esc(it.job.name) + '</a> · ' + esc(IO.fmtTime(it.at)) + (it.by ? ' · ' + esc(it.by) : '') + '</div>' +
          '<div style="font-weight:600;margin:3px 0">' + esc(it.step.text) + '</div>' +
          '<div class="row" style="flex-wrap:wrap">' +
          (it.proof && it.proof.role ? '<span class="pill videoPair">' + (it.proof.role === 'start' ? 'Start video' : 'End video') + '</span>' : '') +
          (it.proof && it.proof.stale ? '<span class="pill warn">Old file: may be from camera roll</span>' : '') +
          (it.proof && !it.proof.lat ? '<span class="tiny">no location</span>' : '') +
          (it.sub ? '<span class="tiny">Sub: ' + esc(it.sub) + '</span>' : '') + '</div>' +
          (it.note ? '<div class="small muted" style="margin-top:4px">“' + esc(it.note) + '”</div>' : '') +
          '</div></div>' + contactButtons(it.job, it.step) + '</div>';
      });
      return html;
    }
  };
  IO.actions['feed-range'] = function (el) { IO.go('feed', Object.assign({}, IO.state.params, { range: el.getAttribute('data-range') }), { replace: true }); };
  IO.changes = IO.changes || {};
  IO.changes['feed-job'] = function (el) { IO.go('feed', Object.assign({}, IO.state.params, { job: el.value }), { replace: true }); };

  // ── Red flags ─────────────────────────────────────────────────────────────
  IO.views.flags = {
    title: 'Red flags', nav: 'flags',
    render: function () {
      var fl = IOJobs.flags(IOStore.jobs(), Date.now());
      if (!fl.length) return '<div class="empty"><div class="big">&#9989;</div>No red flags right now.</div>';
      return '<p class="small muted" style="margin-bottom:12px">Checked automatically from the photos and check-offs. Nothing here stops the crew; it is just what is worth a call.</p>' +
        fl.map(function (f) {
          return '<div class="card flag ' + f.level + '"><div class="tiny">' + esc(f.job.name) + '</div>' +
            '<div style="font-weight:700;margin:2px 0">' + esc(f.text) + '</div>' +
            (f.steps && f.type === 'skipped' ? '<div class="small muted">' + f.steps.slice(0, 4).map(function (s) { return '• ' + esc(s.text.length > 70 ? s.text.slice(0, 68) + '…' : s.text); }).join('<br/>') + (f.steps.length > 4 ? '<br/>…' : '') + '</div>' : '') +
            '<div class="btn-row" style="margin-top:8px"><button class="btn sm" data-action="open-job" data-job="' + esc(f.job.id) + '">Open job</button></div>' +
            contactButtons(f.job, f.steps && f.steps[0]) + '</div>';
        }).join('');
    }
  };

  // ── Jobs list ─────────────────────────────────────────────────────────────
  IO.views.jobs = {
    title: 'Jobs', nav: 'jobs',
    render: function (p) {
      var tab = p.tab || 'active';
      var jobs = IOStore.jobs().filter(function (j) { return (j.status || 'active') === tab; });
      var html = (IO.canManageJobs() ? '<button class="btn primary block" data-action="new-job" style="margin-bottom:12px">+ New job</button>' : '') +
        '<div class="seg">' + ['active', 'paused'].map(function (t) {
          return '<button class="' + (t === tab ? 'active' : '') + '" data-action="jobs-tab" data-tab="' + t + '">' + { active: 'Active', paused: 'Paused', done: 'Finished' }[t] + '</button>';
        }).join('') + '</div>';
      if (!jobs.length) return html + '<div class="empty">No ' + { active: 'active', paused: 'paused', done: 'finished' }[tab] + ' jobs.</div>';
      return html + jobs.map(function (j) {
        var last = IOJobs.lastActivity(j);
        return '<div class="card tap" data-action="open-job" data-job="' + esc(j.id) + '"><div class="spread"><b>' + esc(j.name) + '</b>' +
          '<span class="tiny">' + (last ? esc(IO.fmtWhen(last)) : 'not started') + '</span></div>' +
          '<div class="small muted">' + esc([j.client, j.address].filter(Boolean).join(' · ')) + '</div>' +
          (j.dueDate ? '<div class="tiny">Due ' + esc(j.dueDate) + '</div>' : '') + IO.progressHtml(j) + '</div>';
      }).join('');
    }
  };
  IO.actions['jobs-tab'] = function (el) { IO.go('jobs', { tab: el.getAttribute('data-tab') }, { replace: true }); };
  IO.actions['new-job'] = function () { if (IO.canManageJobs()) IO.go('jobForm', {}); };
  IO.actions['edit-job'] = function (el) { if (IO.canManageJobs()) IO.go('jobForm', { id: el.getAttribute('data-job') }); };

  // ── New / edit job ────────────────────────────────────────────────────────
  IO.views.jobForm = {
    form: true,
    title: function (p) { return p.id ? 'Edit job' : 'New job'; },
    render: function (p) {
      if (!IO.canManageJobs()) return '<div class="empty">Not authorized to manage projects.</div>';
      var j = p.id ? IOStore.job(p.id) : {};
      if (p.id && !j) return '<div class="empty">Job not found.</div>';
      if (j.status === 'done') return '<div class="empty">The project manager must reopen this project before editing.</div>';
      function field(id, label, val, type, ph) {
        return '<label class="f" for="jf-' + id + '">' + label + '</label><input class="input" id="jf-' + id + '" type="' + (type || 'text') + '" value="' + esc(val || '') + '" placeholder="' + esc(ph || '') + '"/>';
      }
      var html = '<div class="card">' +
        field('name', 'Job name *', j.name, 'text', 'e.g. Smith master bath') +
        field('client', 'Homeowner', j.client) +
        field('phone', 'Homeowner phone', j.phone, 'tel') +
        field('address', 'Address', j.address) +
        '<div class="row" style="gap:10px"><div style="flex:1">' + field('start', 'Start date', j.startDate || p.start || IO.today(), 'date') + '</div>' +
        '<div style="flex:1">' + field('due', 'Target finish', j.dueDate || '', 'date') + '</div></div>' +
        '<label class="f" for="jf-notes">Notes for the crew</label><textarea class="input" id="jf-notes" placeholder="Gate code, dog, where to park, selections…">' + esc(j.notes || '') + '</textarea>' +
        (p.id ? '<label class="f" for="jf-status">Status</label><select class="input" id="jf-status">' + ['active', 'paused'].map(function (s) {
          return '<option value="' + s + '"' + (j.status === s ? ' selected' : '') + '>' + { active: 'Active', paused: 'Paused', done: 'Finished' }[s] + '</option>';
        }).join('') + '</select>' : '') + '</div>';
      if (!p.id) {
        html += '<div class="card"><b>What work is on this job?</b><div class="small muted">Pick every template that applies. Tools, protection and clean-up steps are combined so they only show once.</div>' +
          IO.templatePickerHtml(p.preselect || []) + '<div id="jf-count" class="small muted" style="margin-top:10px"></div></div>';
      }
      html += '<button class="btn primary big block" data-action="save-job" data-job="' + esc(p.id || '') + '">' + (p.id ? 'Save changes' : 'Create job') + '</button>';
      return html;
    },
    after: function (el, p) {
      if (p.id || !IO.canManageJobs()) return;
      function count() {
        var ids = IO.pickedTemplates(el);
        var n = ids.length ? IOTemplates.buildJobSteps(ids, IO.templates()).length : 0;
        el.querySelector('#jf-count').textContent = ids.length ? n + ' steps on this job' : 'No templates picked yet';
      }
      el.addEventListener('change', function (e) { if (e.target.name === 'tpl') count(); });
      count();
    }
  };
  IO.actions['save-job'] = function (el) {
    if (!IO.canManageJobs()) return;
    var id = el.getAttribute('data-job');
    function v(k) { var e = document.getElementById('jf-' + k); return e ? e.value.trim() : ''; }
    var data = { name: v('name'), client: v('client'), phone: v('phone'), address: v('address'), startDate: v('start'), dueDate: v('due'), notes: v('notes') };
    if (!data.name) { IO.toast('Give the job a name', true); return; }
    if (data.startDate && data.dueDate && data.dueDate < data.startDate) { IO.toast('Target finish must be on or after start date', true); return; }
    if (el.disabled) return;
    function busy(label) { el.disabled = true; el.textContent = label; el.setAttribute('aria-busy', 'true'); }
    function failed(error) { el.disabled = false; el.textContent = id ? 'Save changes' : 'Create job'; el.removeAttribute('aria-busy'); IO.fail(error); }
    if (id) {
      data.status = v('status') || 'active';
      busy('Saving…');
      return IOStore.updateJob(id, data).then(function () { IO.toast('Saved'); IO.back(); }, failed);
    }
    var ids = IO.pickedTemplates(document.getElementById('view'));
    if (!ids.length) { IO.toast('Pick at least one template', true); return; }
    data.templateIds = ids;
    data.steps = IOTemplates.buildJobSteps(ids, IO.templates());
    data.createdBy = IO.me();
    busy('Creating…');
    return IOStore.createJob(data).then(function (job) {
      IO.toast('Job created: ' + data.steps.length + ' steps');
      IO.go('job', { id: job.id }, { replace: true });
    }, failed);
  };

  // Project assignment: supervisors may manage only active field employees on their own jobs.
  IO.actions['assign-team'] = function (el) {
    if (!IO.canManageJobs() || IOStore.mode !== 'firebase') return;
    var jobId = el.getAttribute('data-job'), job = IOStore.job(jobId), sessionUid = IOStore.user && IOStore.user.uid;
    if (!job) return;
    IOStore.staffMembers().then(function (members) {
      if (!IOStore.user || IOStore.user.uid !== sessionUid || !IO.canManageJobs() || !IOStore.job(jobId)) return;
      var selected = IOStore.job(jobId).assignedUids || [], supervisor = IO.role() === 'supervisor';
      var unknown = selected.filter(function (uid) {
        return !(supervisor && uid === sessionUid) && !members.some(function (m) { return m.uid === uid; });
      });
      if (supervisor && (unknown.length || selected.length > 5)) {
        IO.toast('The owner must manage existing assignments for this project.', true); return;
      }
      var html = '<h3>Assign project team</h3>' +
        (supervisor ? '<p class="small muted">You remain assigned. Select up to four active field employees.</p>' :
          '<p class="small muted">Select active field supervisors and employees.</p>') +
        (members.length ? members.map(function (m) {
          return '<label class="check-row"><input type="checkbox" name="team-member" value="' + esc(m.uid) + '"' +
            (selected.indexOf(m.uid) !== -1 ? ' checked' : '') + '/><span>' + esc(m.name) +
            ' <span class="tiny">' + (m.role === 'supervisor' ? 'Supervisor' : 'Field employee') + '</span></span></label>';
        }).join('') : '<p class="muted">No eligible staff accounts yet.</p>') +
        (unknown.length ? '<p class="small muted">Inactive or unavailable assignments will be removed when saved.</p>' : '') +
        '<div class="btn-row" style="margin-top:12px"><button class="btn" data-action="close-sheet">Cancel</button>' +
        '<button class="btn primary" data-action="save-team" data-job="' + esc(jobId) + '">Save team</button></div>';
      IO.openSheet(html);
    }, IO.fail);
  };
  IO.actions['save-team'] = function (el) {
    if (!IO.canManageJobs()) return;
    var ids = Array.from(document.querySelectorAll('#sheet input[name="team-member"]:checked')).map(function (e) { return e.value; });
    el.disabled = true;
    IOStore.assignJob(el.getAttribute('data-job'), ids).then(function () {
      IO.closeSheet(); IO.toast('Project team saved'); IO.render(true);
    }, function (err) { el.disabled = false; IO.fail(err); });
  };

  // ── Settings ──────────────────────────────────────────────────────────────
  IO.views.settings = {
    form: true, title: 'Settings', nav: 'settings',
    render: function () {
      var s = IOStore.settings(), owner = IO.role() === 'owner', u = IOStore.user || {};
      function f(id, label, val, type) {
        return '<label class="f" for="set-' + id + '">' + label + '</label><input class="input" id="set-' + id + '" type="' + (type || 'text') + '" value="' + esc(val || '') + '"/>';
      }
      // Phone and desktop setup remains here; the live inbox is on Overview.
      var push = owner && root.IOPush;
      return ((owner || IOStore.mode === 'local') ? '<div class="card"><b>People</b><div class="small muted">Names show on photos and check-offs. Phone numbers power the Call and Text buttons.</div>' +
        f('ownerName', 'Owner name', s.ownerName) + f('ownerPhone', 'Owner phone', s.ownerPhone, 'tel') +
        f('fieldName', 'Field lead name', s.fieldName) + f('fieldPhone', 'Field lead phone', s.fieldPhone, 'tel') +
        (owner ? f('maxJobsPerDay', 'Calendar warning: more than this many jobs on one day', s.maxJobsPerDay || 2, 'number') : '') +
        '<button class="btn navy block" style="margin-top:14px" data-action="save-settings">Save</button></div>' : '') +
        (owner && IOStore.mode === 'local' ? IO.loginsCardHtml() : '') +
        (push && push.phoneAlertsHtml ? push.phoneAlertsHtml() : '') +
        (owner ? '<div class="card"><b>Backup</b><div class="small muted">Download every job, template edit and setting as a file, or load one back in.</div>' +
          '<div class="btn-row" style="margin-top:10px"><button class="btn" data-action="export">Download backup</button><button class="btn" data-action="import">Load backup</button></div></div>' : '') +
        '<div class="card"><b>This phone</b><dl class="kv" style="margin-top:8px">' +
        '<dt>Signed in as</dt><dd>' + esc(owner ? 'Owner / Project Manager' : IO.role() === 'supervisor' ? 'Field Supervisor' : 'Field employee') + (u.email ? ' (' + esc(u.email) + ')' : '') + '</dd>' +
        '<dt>Data</dt><dd>' + (IOStore.mode === 'firebase' ? 'Shared (Firebase), syncs live' : 'Local only: this device. See README to share between phones.') + '</dd>' +
        '<dt>Uploads waiting</dt><dd>' + IOStore.pending + '</dd></dl>' +
        '<div class="btn-row" style="margin-top:12px"><button class="btn" data-action="app-check-update">Check for update</button><button class="btn" data-action="sign-out">Log out</button></div></div>' +
        '<div style="text-align:center;margin-top:20px"><img src="logo-color.png" alt="Inside Out Home Solutions LLC" style="width:200px;height:auto"/><p class="tiny">Inside Out QC · build 40</p></div>';
    }
  };
  // Local mode: the owner sets the logins kept on this device
  IO.loginsCardHtml = function () {
    var ls = IOStore.logins();
    function row(role, label) {
      var u = ls.filter(function (x) { return x.role === role; })[0];
      return '<label class="f">' + label + (u ? ' <span class="tiny">(now: ' + esc(u.email) + ')</span>' : ' <span class="tiny">(not set up yet)</span>') + '</label>' +
        '<input class="input" id="lg-' + role + '-email" type="email" placeholder="Email" value="' + esc(u ? u.email : '') + '"/>' +
        '<input class="input" id="lg-' + role + '-pass" type="password" autocomplete="new-password" placeholder="' + (u ? 'New password' : 'Password') + '" style="margin-top:6px"/>' +
        '<button class="btn sm" style="margin-top:6px" data-action="save-login" data-role="' + role + '">' + (u ? 'Update login' : 'Create login') + '</button>';
    }
    return '<div class="card"><b>Logins on this device</b><div class="small muted">Local mode keeps logins on this phone only. With Firebase set up, logins are managed in the Firebase console instead.</div>' +
      row('field', 'Field lead login') + row('owner', 'Owner login') + '</div>';
  };
  IO.actions['save-login'] = function (el) {
    var role = el.getAttribute('data-role');
    IOStore.setLogin(role, document.getElementById('lg-' + role + '-email').value, document.getElementById('lg-' + role + '-pass').value)
      .then(function () { IO.toast((role === 'owner' ? 'Owner' : 'Field lead') + ' login saved'); IO.render(true); }, IO.fail);
  };
  IO.actions['save-settings'] = function () {
    var keys = ['ownerName', 'ownerPhone', 'fieldName', 'fieldPhone'], s = {};
    keys.forEach(function (k) { s[k] = document.getElementById('set-' + k).value.trim(); });
    var mx = document.getElementById('set-maxJobsPerDay');
    if (mx) s.maxJobsPerDay = Math.max(1, parseInt(mx.value, 10) || 2);
    IOStore.saveSettings(s).then(function () { IO.toast('Saved'); }, IO.fail);
  };
  IO.actions['sign-out'] = function () { IOStore.signOut().then(function () { IO.boot(); }); };
  IO.actions.export = function () {
    var blob = new Blob([JSON.stringify(IOStore.exportAll(), null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'inside-out-backup-' + IO.today() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
  };
  IO.actions.import = function () {
    var input = document.getElementById('import-file');
    input.value = '';
    input.onchange = function () {
      var file = input.files[0]; if (!file) return;
      file.text().then(function (t) {
        var data = JSON.parse(t);
        if (!confirm('Load ' + (data.jobs || []).length + ' jobs and ' + (data.templates || []).length + ' template edits? Matching jobs and templates are replaced.')) return;
        return IOStore.importAll(data).then(function () { IO.toast('Backup loaded'); IO.render(true); });
      }).catch(IO.fail);
    };
    input.click();
  };
})(window);





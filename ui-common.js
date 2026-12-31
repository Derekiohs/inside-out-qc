/* Inside Out — ui-common: helpers, navigation, the job screen and the step sheet
   (both brothers use these). Classic script; shared global window.IO. */
(function (root) {
  'use strict';

  var IO = root.IO = root.IO || {};
  IO.views = {};
  IO.actions = {};
  IO.state = { view: null, params: {}, stack: [] };

  // ── Small helpers ─────────────────────────────────────────────────────────
  IO.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var esc = IO.esc;
  IO.fmtTime = function (ts) { return ts ? new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''; };
  IO.fmtDay = function (ts) {
    if (!ts) return '';
    var d = new Date(ts), t = new Date(), y = new Date(Date.now() - 864e5);
    if (d.toDateString() === t.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  };
  IO.fmtWhen = function (ts) { return ts ? IO.fmtDay(ts) + ' ' + IO.fmtTime(ts) : ''; };
  IO.fmtLeft = function (ms) {
    if (ms <= 0) return 'now';
    var h = Math.floor(ms / 36e5), m = Math.ceil((ms % 36e5) / 6e4);
    if (m === 60) { h++; m = 0; }
    return (h ? h + 'h ' : '') + m + 'm';
  };
  IO.today = function () { return IOJobs.dayKey(Date.now()); };
  IO.role = function () { return IOStore.user && IOStore.user.role; };
  IO.canManageJobs = function () { return IO.role() === 'owner' || IO.role() === 'supervisor'; };
  IO.me = function () {
    var s = IOStore.settings();
    if (IO.role() === 'owner') return s.ownerName || 'Owner';
    if (IOStore.mode === 'firebase' && IOStore.user) return IOStore.user.name || IOStore.user.email || 'Field employee';
    return s.fieldName || (IOStore.user && IOStore.user.email) || 'Field lead';
  };
  IO.templates = function () { return IOTemplates.mergeTemplates(root.IO_TEMPLATES || [], IOStore.templateOverrides()); };
  IO.template = function (id) { return IO.templates().filter(function (t) { return t.id === id; })[0] || null; };
  IO.findStep = function (job, stepId) { return (job.steps || []).filter(function (s) { return s.id === stepId; })[0] || null; };

  IO.toast = function (msg, isErr) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
    clearTimeout(IO._toastT);
    IO._toastT = setTimeout(function () { t.hidden = true; }, isErr ? 4500 : 2200);
  };
  IO.fail = function (e) { console.error(e); IO.toast((e && e.message) || 'Something went wrong', true); };

  IO.progressHtml = function (job) {
    var p = IOJobs.progress(job);
    return '<div class="spread small muted" style="margin:8px 0 4px"><span>' + p.done + ' of ' + p.total + ' steps</span><b>' + p.pct + '%</b></div>' +
      '<div class="progress"><i style="width:' + p.pct + '%"></i></div>';
  };
  var PROOF_LABEL = { check: 'Checkbox', photo: 'Photo', video: 'Video', videoPair: 'Start + end video' };
  IO.proofPill = function (step) {
    var label = PROOF_LABEL[step.proof] || step.proof;
    if (step.proof === 'videoPair') label = 'Start + end video (' + (step.minHours || 24) + 'h)';
    return '<span class="pill ' + step.proof + '">' + esc(label) + '</span>';
  };
  IO.mapsLink = function (addr) { return addr ? 'https://maps.google.com/?q=' + encodeURIComponent(addr) : ''; };

  // ── Navigation ────────────────────────────────────────────────────────────
  IO.go = function (view, params, opts) {
    opts = opts || {};
    if (IO.state.view && !opts.replace && !opts.root) IO.state.stack.push({ view: IO.state.view, params: IO.state.params });
    if (opts.root) IO.state.stack = [];
    IO.state.view = view; IO.state.params = params || {};
    IO.render(true);
  };
  IO.back = function () {
    var prev = IO.state.stack.pop();
    if (!prev) return;
    IO.state.view = prev.view; IO.state.params = prev.params;
    IO.render(true);
  };

  // Re-render the current view. Views marked "form" are not redrawn by live
  // database updates, so nobody loses what they are typing.
  IO.render = function (force) {
    var v = IO.views[IO.state.view];
    if (!v) return;
    var stableView = IO.state.view === 'settings' || IO.state.view === 'overview';
    if (!force && (v.form || (stableView && root.IOPush?.deferRender?.()))) return;
    var el = document.getElementById('view');
    var y = force ? 0 : window.scrollY;
    document.getElementById('title').textContent = typeof v.title === 'function' ? v.title(IO.state.params) : (v.title || 'Inside Out');
    document.getElementById('back').hidden = !IO.state.stack.length;
    document.getElementById('topbar').hidden = IO.state.view === 'signin';
    var html = v.render(IO.state.params);
    // Overview and Settings receive frequent background updates. Do not
    // rebuild unchanged cards or cancel a touch/accessibility focus.
    if (!force && stableView && el._ioSettingsHtml === html) {
      if (IO.renderNav) IO.renderNav();
      return;
    }
    el._ioSettingsHtml = stableView ? html : null;
    el.innerHTML = html;
    if (v.after) v.after(el, IO.state.params);
    IO.hydrateThumbs(el);
    if (IO.renderNav) IO.renderNav();
    window.scrollTo(0, y);
  };

  // ── Sheet (bottom modal) ──────────────────────────────────────────────────
  IO.openSheet = function (html, onRender) {
    var sh = document.getElementById('sheet');
    var card = sh.querySelector('.sheet-card');
    card.innerHTML = '<div class="grab"></div>' + html;
    sh.hidden = false;
    document.body.style.overflow = 'hidden';
    IO.hydrateThumbs(card);
    if (onRender) onRender(card);
  };
  IO.closeSheet = function () {
    var sh = document.getElementById('sheet');
    sh.hidden = true; sh.querySelector('.sheet-card').innerHTML = '';
    document.body.style.overflow = '';
    IO.sheetCtx = null; IO.checklistCtx = null;
  };

  // ── Photo and video thumbnails (loaded after render) ──────────────────────
  // <button class="thumb" data-thumb="jobId|stepId|index">
  IO.thumbHtml = function (job, step, i, proof) {
    return '<button class="thumb" data-action="view-proof" data-thumb="' + esc(job.id + '|' + step.id + '|' + i) + '" aria-label="Open ' + esc(proof.type) + '">' +
      (proof.type === 'video' ? '<span class="play">&#9654;</span>' : '') + '</button>';
  };
  IO.hydrateThumbs = function (scope) {
    scope.querySelectorAll('[data-thumb]').forEach(function (el) {
      if (el._done) return; el._done = true;
      var p = el.getAttribute('data-thumb').split('|');
      var job = IOStore.job(p[0]); if (!job) return;
      var proof = ((job.state[p[1]] || {}).proofs || [])[+p[2]]; if (!proof) return;
      IOStore.mediaUrl(proof).then(function (url) {
        if (!url) { el.insertAdjacentHTML('afterbegin', '<span class="play" style="font-size:12px;color:#555;text-shadow:none">Uploading…</span>'); return; }
        if (proof.type === 'video') {
          el.insertAdjacentHTML('afterbegin', '<video src="' + esc(url) + '#t=0.5" muted playsinline preload="metadata"></video>');
        } else {
          el.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
        }
      });
    });
  };

  IO.actions['view-proof'] = function (el) {
    var p = el.getAttribute('data-thumb').split('|');
    var job = IOStore.job(p[0]); if (!job) return;
    var step = IO.findStep(job, p[1]);
    var st = job.state[p[1]] || {};
    var proof = (st.proofs || [])[+p[2]]; if (!proof) return;
    var back = IO.sheetCtx && IO.sheetCtx.stepId ? IO.sheetCtx : null;
    IO.openSheet(
      '<div class="viewer" id="viewer"><div class="empty">Loading…</div></div>' +
      '<b>' + esc(step ? step.text : '') + '</b>' +
      '<div class="small muted" style="margin:6px 0">' + esc(job.name) + ' · ' + esc(IO.fmtWhen(proof.at)) + (proof.by ? ' · ' + esc(proof.by) : '') +
      (proof.role ? ' · ' + (proof.role === 'start' ? 'Start video' : 'End video') : '') + '</div>' +
      (proof.stale ? '<div class="pill warn">This file was ' + Math.round((proof.at - proof.takenAt) / 6e4) + ' min old when attached. It may be from the camera roll.</div>' : '') +
      (proof.lat ? '<div class="small" style="margin-top:6px"><a target="_blank" rel="noopener" href="https://maps.google.com/?q=' + proof.lat + ',' + proof.lng + '">Where it was taken' + (proof.acc ? ' (within ' + proof.acc + ' m)' : '') + '</a></div>' : '<div class="tiny">No location on this one.</div>') +
      '<div class="btn-row" style="margin-top:14px">' + (back ? '<button class="btn" data-action="open-step" data-job="' + esc(back.jobId) + '" data-step="' + esc(back.stepId) + '">Back to step</button>' : '') +
      '<button class="btn" data-action="download-proof" data-proof-ref="' + esc(p.join('|')) + '" disabled>Download file</button>' +
      '<button class="btn" data-action="close-sheet">Close</button></div><div id="proof-download-status" class="small muted" role="status"></div>',
      function (card) {
        IOStore.mediaUrl(proof).then(function (url) {
          var v = card.querySelector('#viewer');
          if (!url) { v.innerHTML = '<div class="empty" style="color:#fff">Still uploading from the other phone.</div>'; return; }
          v.innerHTML = proof.type === 'video'
            ? '<video src="' + esc(url) + '" controls playsinline autoplay></video>'
            : '<img src="' + esc(url) + '" alt="Proof photo"/>';
          var download=card.querySelector('[data-action="download-proof"]');if(download)download.disabled=false;
          var status=card.querySelector('#proof-download-status'),media=v.querySelector('img,video');
          if(media)media.addEventListener('error',function(){v.innerHTML='<div class="empty" style="color:#fff">Preview unavailable on this device. Download the original file.</div>';});
          if(status&&/^(https:\/\/firebasestorage\.googleapis\.com\/|blob:)/.test(url))status.innerHTML='<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Open file in browser</a>';
        });
      });
  };
  IO.actions['download-proof'] = function(el){
    var p=el.getAttribute('data-proof-ref').split('|'),job=IOStore.job(p[0]);if(!job)return;
    var proof=(((job.state||{})[p[1]]||{}).proofs||[])[+p[2]];if(!proof)return;
    el.disabled=true;IOStore.mediaBlob(proof).then(function(blob){
      if(!blob)throw new Error('File is not available');
      var ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif','image/gif':'gif','video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm'})[blob.type]||'bin';
      var a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download='IOHS-proof-'+String(proof.at||Date.now())+'.'+ext;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},60000);
    }).catch(function(){IO.toast('Download unavailable. Use Open file in browser, then Save or Share.');}).finally(function(){el.disabled=false;});
  };
  IO.actions['close-sheet'] = function () { IO.closeSheet(); };

  // ── Job screen (shared) ───────────────────────────────────────────────────
  IO.punchStatusLabel = function (status) {
    return {open:'Open', 'needs-photo':'Correction photo needed', uploading:'Awaiting upload', local:'Photo saved on this device', ready:'Ready for PM review', approved:'PM approved', returned:'Returned for correction', legacy:'Legacy item completed'}[status] || 'Open';
  };
  IO.punchListHtml = function (job, now, manager) {
    var summary = IOJobs.punchSummary(job, now, IOStore.mode === 'firebase');
    if (!summary.rows.length && !manager) return '';
    return '<div class="card"><div class="spread"><b>Punch list</b>' +
      (manager && job.status !== 'done' ? '<button class="btn sm primary" data-action="add-punch" data-job="' + esc(job.id) + '">+ Report deficiency</button>' : '') + '</div>' +
      '<div class="small muted" style="margin:8px 0">' + summary.open + ' open · ' + summary.pending + ' awaiting sync · ' + summary.ready + ' ready for review · ' + summary.approved + ' approved</div>' +
      (summary.rows.length ? summary.rows.map(function (r) {
        return '<div class="step" style="align-items:flex-start"><div class="st"><div class="t">' + esc(r.step.text) + '</div>' +
          (r.structured ? '<div class="small muted">' + esc(r.meta.location) + ' · ' + esc(r.meta.responsible) + ' · Due ' + esc(r.meta.dueDate) + '</div>' : '') +
          '<div class="meta"><span class="pill ' + (r.overdue || r.open || r.status === 'uploading' ? 'warn' : '') + '">' + esc(IO.punchStatusLabel(r.status)) + '</span>' +
          (r.overdue ? '<span class="pill warn">Overdue</span>' : r.dueToday ? '<span class="pill warn">Due today</span>' : '') +
          (r.high ? '<span class="pill warn">High priority</span>' : '') + '</div>' +
          (r.review && r.review.decision === 'returned' ? '<div class="small"><b>Last PM feedback:</b> ' + esc(r.review.reason) + '</div>' : '') +
          '<button class="btn sm" style="margin-top:6px" data-action="open-step" data-job="' + esc(job.id) + '" data-step="' + esc(r.step.id) + '">' + (r.status === 'ready' ? 'Review photo' : 'Open correction') + '</button></div></div>';
      }).join('') : '<div class="small muted">No deficiencies reported.</div>') + '</div>';
  };

  IO.views.job = {
    title: function (p) { var j = IOStore.job(p.id); return j ? j.name : 'Job'; },
    render: function (p) {
      var job = IOStore.job(p.id);
      if (!job) return '<div class="empty">This job was removed.</div>';
      var now = Date.now(), ns = IOJobs.nextSteps(job, now);
      var nextId = ns.next && ns.next.id;
      var owner = IO.role() === 'owner', manager = IO.canManageJobs() && job.status !== 'done';
      var phases = IOTemplates.groupByPhase(job.steps.filter(function (s) { return !IOJobs.isPunchStep(s); }));
      var html = '<div class="card">' +
        '<div class="spread"><div><b style="font-size:18px">' + esc(job.name) + '</b>' +
        (job.client ? '<div class="small muted">' + esc(job.client) + '</div>' : '') + '</div>' +
        '<span class="pill ' + (job.status === 'done' ? 'done' : job.status === 'paused' ? 'warn' : '') + '">' + esc(job.status) + '</span></div>' +
        (job.address ? '<div class="small" style="margin-top:6px"><a target="_blank" rel="noopener" href="' + IO.mapsLink(job.address) + '">' + esc(job.address) + '</a></div>' : '') +
        (job.phone ? '<div class="small"><a href="tel:' + esc(job.phone) + '">' + esc(job.phone) + '</a></div>' : '') +
        (job.notes ? '<div class="small muted" style="margin-top:6px;white-space:pre-wrap">' + esc(job.notes) + '</div>' : '') +
        IO.progressHtml(job) + '</div>' + IO.punchListHtml(job, now, manager);
      if (job.status === 'done') html += '<div class="card small"><b>' + (job.qcCloseout ? 'PM signed off' : 'Previously finished · no recorded PM sign-off') + '</b><div>Project is read-only until reopened by the project manager.</div></div>';
      else if (IOStore.mode === 'firebase') {
        var blockers = IOJobs.closeoutBlockers(job, now, true);
        html += '<div class="card small"><b>QC closeout</b><div class="muted">' + (blockers.length ? blockers.map(esc).join(' ') : 'All required checks complete. Awaiting project manager sign-off.') + '</div></div>';
      }
      ns.waiting.forEach(function (w) {
        html += '<div class="card small"><span class="pill videoPair">Waiting</span> ' + esc(w.step.text.split(':')[0]) +
          ': end video unlocks ' + esc(IO.fmtWhen(w.unlockAt)) + ' (in ' + IO.fmtLeft(w.unlockAt - now) + ')</div>';
      });
      if (owner && job.status !== 'done') html += '<button class="btn block" style="margin-bottom:12px" data-action="edit-project-checklist" data-job="' + esc(job.id) + '">Edit project checklist</button>';
      phases.forEach(function (ph) {
        var done = ph.steps.filter(function (s) { return IOJobs.isDone(job, s); }).length;
        var open = ph.steps.some(function (s) { return s.id === nextId; }) || p.open === ph.name;
        html += '<details class="phase"' + (open ? ' open' : '') + '><summary>' +
          (done === ph.steps.length ? '<span class="pill done">Done</span>' : '') + esc(ph.name) +
          '<span class="count">' + done + '/' + ph.steps.length + '</span></summary>';
        ph.steps.forEach(function (s) {
          var st = IOJobs.stepState(job, s.id), ps = IOJobs.pairStage(s, st, now);
          var cls = 'step' + (st.done ? ' done' : '') + (ps && ps.stage === 'waiting' ? ' waiting' : '') + (s.id === nextId ? ' is-next' : '');
          var n = (st.proofs || []).length;
          var stale = (st.proofs || []).some(function (x) { return x.stale; });
          html += '<div class="' + cls + '" data-action="open-step" data-job="' + esc(job.id) + '" data-step="' + esc(s.id) + '">' +
            '<div class="box"' + (s.proof === 'check' && job.status !== 'done' ? ' data-action="quick-check" data-job="' + esc(job.id) + '" data-step="' + esc(s.id) + '" role="checkbox" aria-checked="' + !!st.done + '" aria-label="Check off"' : '') + '>' +
            (st.done ? '&#10003;' : ps && ps.stage === 'waiting' ? '&#9201;' : '') + '</div>' +
            '<div class="st"><div class="t">' + esc(s.text) + '</div><div class="meta">' + IO.proofPill(s) +
            (s.id === nextId ? '<span class="pill warn">Next</span>' : '') +
            (n ? '<span class="tiny">' + n + ' file' + (n > 1 ? 's' : '') + '</span>' : '') +
            (stale ? '<span class="pill warn">Check photo</span>' : '') +
            (st.sub ? '<span class="tiny">Sub: ' + esc(st.sub) + '</span>' : '') +
            (st.done && st.doneAt ? '<span class="tiny">' + esc(IO.fmtWhen(st.doneAt)) + '</span>' : '') +
            '</div></div></div>';
        });
        html += '</details>';
      });
      html += '<div class="stack" style="margin-top:16px">' +
        (manager ? '<button class="btn block" data-action="add-extra-step" data-job="' + esc(job.id) + '">+ Add extra QC step</button>' +
        '<button class="btn block" data-action="add-template-to-job" data-job="' + esc(job.id) + '">+ Add steps from another template</button>' +
        '<button class="btn block" data-action="edit-job" data-job="' + esc(job.id) + '">Edit job details</button>' : '') +
        (owner && IOStore.mode === 'firebase' ? '<button class="btn block primary" data-action="job-status" data-job="' + esc(job.id) + '">' + (job.status === 'done' ? 'Reopen project' : 'Review project closeout') + '</button>' : '') +
        (manager && IOStore.mode === 'firebase' ? '<button class="btn block" data-action="assign-team" data-job="' + esc(job.id) + '">Assign project team</button>' : '') +
        (owner && job.status !== 'done' ? '<button class="btn block danger" data-action="delete-job" data-job="' + esc(job.id) + '">Delete job</button>' : '') +
        '</div>';
      return html;
    }
  };
  IO.actions['open-job'] = function (el) { IO.go('job', { id: el.getAttribute('data-job') }); };

  // Explicit tap targets avoid relying on a small native checkbox inside a scrolling sheet.
  function checklistSelection(ctx) {
    var summary = document.getElementById('qc-removal-summary');
    var save = document.getElementById('qc-save-checklist');
    var n = ctx.removed.size;
    if (summary) summary.textContent = n ? n + ' task' + (n === 1 ? '' : 's') + ' selected for removal. Undo any selection before saving.' : 'No tasks selected for removal.';
    if (save) save.textContent = n ? 'Save changes (' + n + ' removal' + (n === 1 ? '' : 's') + ')' : 'Save changes';
  }
  IO.actions['edit-project-checklist'] = function(el) {
    var job = IOStore.job(el.getAttribute('data-job'));
    if (IO.role() !== 'owner' || !job || job.status === 'done') return IO.toast('An open project and project manager access are required.', true);
    var editable = (job.steps || []).filter(function(s) { return IOJobs.canEditChecklistStep(job, s); });
    var phases = IOTemplates.groupByPhase((job.steps || []).filter(function(s) { return !IOJobs.isPunchStep(s) && s.phase !== 'Punch list'; }));
    IO.checklistCtx = {jobId:job.id, expected:IOJobs.checklistToken(job), steps:editable, removed:new Set(), confirmPending:null, saving:false};
    IO.openSheet('<h3 style="margin-top:0">Edit project checklist</h3><b>' + esc(job.name) + '</b>' +
      '<p class="small muted">Tap Remove from project for unused tasks, or edit their wording. Nothing changes until you save. Recorded work and deficiencies are protected. Make sure field uploads have synced first.</p>' +
      '<div class="qc-checklist-toolbar"><p id="qc-removal-summary" class="small" role="status" aria-live="polite">No tasks selected for removal.</p>' +
      '<div class="btn-row"><button type="button" class="btn" data-action="close-sheet">Cancel</button>' +
      (editable.length ? '<button type="button" id="qc-save-checklist" class="btn primary" data-action="save-project-checklist" data-job="' + esc(job.id) + '">Save changes</button>' : '') + '</div></div>' +
      phases.map(function(ph) {
        return '<details class="phase" open><summary>' + esc(ph.name) + '<span class="count">' + ph.steps.length + '</span></summary>' +
          ph.steps.map(function(s) {
            var ix = editable.indexOf(s);
            if (ix < 0) return '<div class="card small">' + esc(s.text) + '<div class="muted">Locked · recorded work</div></div>';
            return '<div class="card" id="qc-task-' + ix + '"><b>' + esc(s.text) + '</b>' +
              '<button type="button" class="btn danger block qc-remove-task" data-action="toggle-project-task-removal" data-job="' + esc(job.id) + '" data-index="' + ix + '" aria-pressed="false" aria-label="Remove ' + esc(s.text) + ' from project">Remove from project</button>' +
              '<details><summary class="small">Edit task wording</summary><label class="f" for="qc-text-' + ix + '">Task</label><textarea class="input" maxlength="500" id="qc-text-' + ix + '">' + esc(s.text) + '</textarea>' +
              '<label class="f" for="qc-tip-' + ix + '">Instructions</label><textarea class="input" maxlength="1000" id="qc-tip-' + ix + '">' + esc(s.tip || '') + '</textarea>' +
              '<div class="small muted">Proof requirement: ' + IO.proofPill(s) + '</div></details></div>';
          }).join('') + '</details>';
      }).join('') + (editable.length ? '' : '<p class="small muted">No unused tasks are available to edit.</p>'));
  };
  IO.actions['toggle-project-task-removal'] = function(el) {
    var ctx = IO.checklistCtx, ix = Number(el.getAttribute('data-index'));
    if (IO.role() !== 'owner' || !ctx || ctx.saving || ctx.jobId !== el.getAttribute('data-job') || !Number.isInteger(ix) || ix < 0 || ix >= ctx.steps.length) return;
    var selected = !ctx.removed.has(ix);
    if (selected) ctx.removed.add(ix); else ctx.removed.delete(ix);
    ctx.confirmPending = null;
    el.setAttribute('aria-pressed', String(selected));
    el.setAttribute('aria-label', selected ? 'Undo removal of ' + ctx.steps[ix].text : 'Remove ' + ctx.steps[ix].text + ' from project');
    el.textContent = selected ? 'Undo removal' : 'Remove from project';
    document.getElementById('qc-task-' + ix).classList.toggle('qc-remove-selected', selected);
    checklistSelection(ctx);
  };
  IO.actions['save-project-checklist'] = function(el) {
    var ctx = IO.checklistCtx;
    if (el.disabled || IO.role() !== 'owner' || !ctx || ctx.saving || ctx.jobId !== el.getAttribute('data-job')) return;
    var changes = [], removed = 0;
    ctx.steps.forEach(function(s, i) {
      if (ctx.removed.has(i)) { changes.push({id:s.id,remove:true}); removed++; return; }
      var text = document.getElementById('qc-text-' + i).value, tip = document.getElementById('qc-tip-' + i).value;
      if (text !== s.text || tip !== (s.tip || '')) changes.push({id:s.id,text:text,tip:tip});
    });
    if (!changes.length) { IO.closeSheet(); return IO.toast('No checklist changes.'); }
    try { IOJobs.editChecklist(IOStore.job(ctx.jobId), ctx.expected, changes); } catch(err) { ctx.confirmPending = null; checklistSelection(ctx); return IO.fail(err); }
    // In-sheet confirmation works in standalone iPhone web apps without a native confirm dialog.
    var signature = JSON.stringify(changes);
    if (removed && ctx.confirmPending !== signature) {
      ctx.confirmPending = signature;
      document.getElementById('qc-removal-summary').textContent = 'Confirm removal of ' + removed + ' unused task' + (removed === 1 ? '' : 's') + ' from this project only. The master template stays unchanged.';
      el.textContent = 'Confirm removal (' + removed + ')';
      return;
    }
    ctx.saving = true; el.disabled = true; el.textContent = 'Saving…';
    return IOStore.editChecklist(ctx.jobId, ctx.expected, changes).then(function() {
      if (IO.checklistCtx === ctx) IO.closeSheet();
      IO.toast('Checklist updated' + (removed ? ' · ' + removed + ' removed' : '')); IO.render(true);
    }, function(err) {
      ctx.saving = false; ctx.confirmPending = null;
      if (IO.checklistCtx === ctx) { el.disabled = false; checklistSelection(ctx); }
      IO.fail(err);
    });
  };

  IO.actions['job-status'] = function (el) {
    if (IO.role() !== 'owner' || IOStore.mode !== 'firebase') return IO.toast('Project manager access required.', true);
    var job = IOStore.job(el.getAttribute('data-job')); if (!job) return;
    var reopen = job.status === 'done', blockers = reopen ? [] : IOJobs.closeoutBlockers(job, Date.now(), true);
    IO.closeoutCtx = {jobId:job.id, expected:IOJobs.closeoutToken(job), reopen:reopen};
    IO.openSheet('<h3 style="margin-top:0">' + (reopen ? 'Reopen project' : 'Final QC sign-off') + '</h3><b>' + esc(job.name) + '</b>' +
      (blockers.length ? '<p class="small">Complete these items before signing off:</p><ul>' + blockers.map(function(r){return '<li>' + esc(r) + '</li>';}).join('') + '</ul>' :
      '<p>' + (reopen ? 'Reopen this project for additional work. The prior closeout will no longer be current.' : 'All checklist steps and required correction reviews are complete. By signing off, you confirm the final quality review and lock this project.') + '</p>') +
      '<div class="btn-row"><button class="btn" data-action="close-sheet">Close</button>' + (!blockers.length ? '<button class="btn primary" data-action="confirm-closeout" data-job="' + esc(job.id) + '">' + (reopen ? 'Reopen project' : 'Sign off &amp; close') + '</button>' : '') + '</div>');
  };
  IO.actions['confirm-closeout'] = function (el) {
    if (el.disabled || IO.role() !== 'owner' || IOStore.mode !== 'firebase') return;
    var ctx = IO.closeoutCtx;
    if (!ctx || ctx.jobId !== el.getAttribute('data-job')) return IO.toast('Open the latest closeout review first.', true);
    el.disabled = true; el.textContent = 'Saving…';
    return IOStore.signOffJob(ctx.jobId, ctx.expected, ctx.reopen).then(function () {
      IO.closeoutCtx = null; IO.closeSheet(); IO.toast(ctx.reopen ? 'Project reopened' : 'Project signed off and closed'); IO.render(true);
    }, function(err) { el.disabled = false; el.textContent = ctx.reopen ? 'Reopen project' : 'Sign off & close'; IO.fail(err); });
  };
  IO.actions['review-correction'] = function (el) {
    if (el.disabled || IO.role() !== 'owner' || IOStore.mode !== 'firebase') return;
    var ctx=IO.sheetCtx, jobId=el.getAttribute('data-job'), stepId=el.getAttribute('data-step'), decision=el.getAttribute('data-decision');
    if (!ctx || ctx.jobId !== jobId || ctx.stepId !== stepId || !ctx.reviewToken) return IO.toast('Open the latest correction photo first.', true);
    var reason=document.getElementById('qc-return-reason'), feedback=reason ? reason.value.trim() : '';
    if (decision === 'returned' && !feedback) return IO.toast('Enter the reason this correction needs more work.', true);
    el.disabled=true; el.textContent='Saving…';
    return IOStore.reviewCorrection(jobId,stepId,ctx.reviewToken,decision,feedback).then(function(){
      IO.closeSheet(); IO.toast(decision === 'approved' ? 'Correction approved' : 'Correction returned'); IO.render(true);
    },function(err){ el.disabled=false; el.textContent=decision==='approved'?'Approve correction':'Return for correction'; IO.fail(err); });
  };
  IO.actions['delete-job'] = function (el) {
    var job = IOStore.job(el.getAttribute('data-job'));
    if (!confirm('Delete "' + job.name + '" and its checklist? Photos already uploaded stay in storage. This cannot be undone.')) return;
    IOStore.deleteJob(job.id).then(function () { IO.toast('Job deleted'); IO.back(); }, IO.fail);
  };
  IO.actions['add-punch'] = function (el) {
    if (!IO.canManageJobs()) return IO.toast('Project manager or supervisor access required.', true);
    var job = IOStore.job(el.getAttribute('data-job'));
    if (!job || job.status === 'done') return IO.toast('Reopen the project before adding a correction.', true);
    IO.openSheet('<h3 style="margin-top:0">Report deficiency</h3>' +
      '<label class="f" for="pc-text">What needs correction</label><textarea class="input" id="pc-text" maxlength="500" placeholder="e.g. Repair chipped tile edge" required></textarea>' +
      '<label class="f" for="pc-location">Room / location</label><input class="input" id="pc-location" maxlength="120" placeholder="e.g. Primary bath" required>' +
      '<label class="f" for="pc-responsible">Responsible trade or person</label><input class="input" id="pc-responsible" maxlength="120" placeholder="e.g. Tile contractor" required>' +
      '<label class="f" for="pc-dueDate">Due date</label><input class="input" id="pc-dueDate" type="date" required>' +
      '<label class="f" for="pc-priority">Priority</label><select class="input" id="pc-priority"><option value="normal">Normal</option><option value="high">High</option></select>' +
      '<p class="small muted">A correction photo is required before this item is ready for review.</p>' +
      '<div class="btn-row"><button class="btn" data-action="close-sheet">Cancel</button><button class="btn primary" data-action="save-punch" data-job="' + esc(job.id) + '">Add correction</button></div>');
  };
  IO.actions['save-punch'] = function (el) {
    if (el.disabled) return;
    if (!IO.canManageJobs()) return IO.toast('Project manager or supervisor access required.', true);
    var job = IOStore.job(el.getAttribute('data-job'));
    if (!job || job.status === 'done') return IO.toast('Reopen the project before adding a correction.', true);
    var data = {};
    ['text','location','responsible','dueDate','priority'].forEach(function (k) { data[k] = document.getElementById('pc-' + k).value; });
    try { data = IOJobs.punchInput(data); } catch (err) { return IO.toast(err.message, true); }
    var step = Object.assign({id:IOTemplates.newStepId(),kind:'walkout',phase:'Punch list',proof:'photo',tip:'Capture the completed correction clearly.',minHours:0,custom:true,addedBy:IO.me(),addedAt:Date.now()}, data);
    el.disabled = true; el.textContent = 'Adding…';
    return IOStore.appendPunchStep(job.id, step).then(function () { IO.closeSheet(); IO.toast('Correction added'); IO.render(true); }, function (err) { el.disabled = false; el.textContent = 'Add correction'; IO.fail(err); });
  };
  IO.actions['add-extra-step'] = function (el) {
    if (!IO.canManageJobs()) return IO.toast('Project manager or supervisor access required.', true);
    var jobId = el.getAttribute('data-job');
    IO.openSheet('<h3 style="margin-top:0">Add a step</h3>' +
      '<label class="f">What needs to be done</label><textarea class="input" id="pn-text" placeholder="e.g. Touch up paint on the hallway corner"></textarea>' +
      '<label class="f">Proof required</label><select class="input" id="pn-proof"><option value="photo">Photo</option><option value="video">Video</option><option value="check">Checkbox</option></select>' +
      '<label class="f">Section</label><select class="input" id="pn-phase"><option value="Extra steps">Extra steps</option>' +
      IOTemplates.groupByPhase(IOStore.job(jobId).steps).filter(function (ph) { return ph.name !== 'Punch list'; }).map(function (ph) { return '<option>' + esc(ph.name) + '</option>'; }).join('') + '</select>' +
      '<div class="btn-row" style="margin-top:16px"><button class="btn" data-action="close-sheet">Cancel</button>' +
      '<button class="btn primary" data-action="save-extra-step" data-job="' + esc(jobId) + '">Add step</button></div>');
  };
  IO.actions['save-extra-step'] = function (el) {
    if (!IO.canManageJobs()) return IO.toast('Project manager or supervisor access required.', true);
    var job = IOStore.job(el.getAttribute('data-job'));
    var text = document.getElementById('pn-text').value.trim();
    if (!text) { IO.toast('Type what needs to be done', true); return; }
    var phase = document.getElementById('pn-phase').value;
    var step = { id: IOTemplates.newStepId(), kind: phase === 'Punch list' ? 'walkout' : 'work', phase: phase, text: text, tip: '',
      proof: document.getElementById('pn-proof').value, minHours: 0, custom: true, addedBy: IO.me(), addedAt: Date.now() };
    var steps = job.steps.slice();
    var lastIdx = -1;
    steps.forEach(function (s, i) { if (s.phase === phase) lastIdx = i; });
    if (lastIdx === -1) steps.push(step); else steps.splice(lastIdx + 1, 0, step);
    IOStore.extendChecklist(job.id, IOJobs.checklistToken(job), { steps: steps }).then(function () { IO.closeSheet(); IO.toast('Step added'); IO.render(true); }, IO.fail);
  };
  IO.actions['add-template-to-job'] = function (el) {
    if (!IO.canManageJobs()) return IO.toast('Project manager or supervisor access required.', true);
    var jobId = el.getAttribute('data-job');
    IO.openSheet('<h3 style="margin-top:0">Add steps from a template</h3><p class="small muted">The new steps are added to this job. Tools, protection and clean-up steps already on the job are not repeated.</p>' +
      IO.templatePickerHtml([]) +
      '<div class="btn-row" style="margin-top:16px"><button class="btn" data-action="close-sheet">Cancel</button>' +
      '<button class="btn primary" data-action="save-add-template" data-job="' + esc(jobId) + '">Add steps</button></div>');
  };
  IO.actions['save-add-template'] = function (el) {
    if (!IO.canManageJobs()) return IO.toast('Project manager or supervisor access required.', true);
    var job = IOStore.job(el.getAttribute('data-job'));
    var ids = IO.pickedTemplates(document.getElementById('sheet'));
    if (!ids.length) { IO.toast('Pick at least one template', true); return; }
    var added = IOTemplates.buildJobSteps(ids, IO.templates());
    var have = {};
    job.steps.forEach(function (s) { have[s.kind + '|' + s.text.toLowerCase()] = 1; });
    added = added.filter(function (s) { return s.kind === 'work' || !have[s.kind + '|' + s.text.toLowerCase()]; });
    var order = { tools: 0, protect: 1, work: 2, cleanup: 3, walkout: 4 };
    var steps = job.steps.concat(added).map(function (s, i) { return { s: s, i: i }; })
      .sort(function (a, b) { return (order[a.s.kind] - order[b.s.kind]) || (a.i - b.i); }).map(function (x) { return x.s; });
    var tids = (job.templateIds || []).concat(ids.filter(function (id) { return (job.templateIds || []).indexOf(id) === -1; }));
    IOStore.extendChecklist(job.id, IOJobs.checklistToken(job), { steps: steps, templateIds: tids }).then(function () {
      IO.closeSheet(); IO.toast(added.length + ' steps added'); IO.render(true);
    }, IO.fail);
  };

  // Template picker (used by new job and "add steps")
  IO.templatePickerHtml = function (selected) {
    var ts = IO.templates();
    return IOTemplates.categories(ts).map(function (cat) {
      return '<h3>' + esc(cat) + '</h3>' + ts.filter(function (t) { return t.category === cat; }).map(function (t) {
        return '<label class="check-row"><input type="checkbox" name="tpl" value="' + esc(t.id) + '"' + (selected.indexOf(t.id) !== -1 ? ' checked' : '') + '/>' +
          '<span><b>' + esc(t.name) + '</b> <span class="tiny">' + IOTemplates.countSteps(t) + ' steps' + (t.includes.length ? ' + included' : '') + '</span>' +
          (t.description ? '<div class="small muted">' + esc(t.description) + '</div>' : '') + '</span></label>';
      }).join('');
    }).join('');
  };
  IO.pickedTemplates = function (scope) {
    return Array.prototype.map.call(scope.querySelectorAll('input[name=tpl]:checked'), function (i) { return i.value; });
  };

  // ── Step sheet: where proof gets taken ────────────────────────────────────
  IO.actions['open-step'] = function (el) { IO.openStep(el.getAttribute('data-job'), el.getAttribute('data-step')); };

  IO.openStep = function (jobId, stepId) {
    var job = IOStore.job(jobId); if (!job) return;
    var step = IO.findStep(job, stepId); if (!step) return;
    if (job.status !== 'done') IOMedia.warmGps();
    IO.sheetCtx = { jobId: jobId, stepId: stepId };
    var now = Date.now(), st = IOJobs.stepState(job, stepId), ps = IOJobs.pairStage(step, st, now);
    var proofs = st.proofs || [];
    var correction = step.punch && IOJobs.punchRows(job, now, IOStore.mode === 'firebase').find(function (r) { return r.step.id === stepId; });
    if (correction) IO.sheetCtx.reviewToken = correction.token;
    var action = '';
    var a = 'data-job="' + esc(jobId) + '" data-step="' + esc(stepId) + '"';
    if (step.proof === 'check') {
      action = st.done ? '<button class="btn big block" data-action="uncheck-step" ' + a + '>Mark not done</button>'
        : '<button class="btn big block primary" data-action="check-step" ' + a + '>&#10003; Mark done</button>';
    } else if (step.proof === 'videoPair') {
      if (ps.stage === 'start') action = '<button class="btn big block primary" data-action="capture" ' + a + '>&#9679; Record START video</button>';
      else if (ps.stage === 'waiting') action = '<button class="btn big block" disabled>End video unlocks ' + esc(IO.fmtWhen(ps.unlockAt)) + '</button>' +
        '<div class="small muted" style="text-align:center;margin-top:6px">' + IO.fmtLeft(ps.unlockAt - now) + ' to go. Keep working on other steps.</div>';
      else if (ps.stage === 'end') action = '<button class="btn big block primary" data-action="capture" ' + a + '>&#9679; Record END video</button>';
      else action = '<button class="btn block" data-action="uncheck-step" ' + a + '>Mark not done</button>';
    } else {
      var word = step.proof === 'video' ? 'video' : 'photo';
      action = st.done
        ? '<div class="btn-row"><button class="btn" data-action="capture" ' + a + '>+ Add another ' + word + '</button><button class="btn" data-action="uncheck-step" ' + a + '>' + (correction ? 'Reopen correction' : 'Mark not done') + '</button></div>'
        : '<button class="btn big block primary" data-action="capture" ' + a + '>' + (word === 'video' ? '&#9679; Record video' : '&#128247; Take photo') + '</button>';
    }
    if(step.proof==='photo')action+='<button class="btn block" style="margin-top:8px" data-action="capture" data-library="true" '+a+'>Upload existing photo</button>';
    if (job.status === 'done') action = '<div class="small muted">Closed project · read-only evidence</div>';
    else if (correction && correction.review && correction.review.decision === 'returned') action = '<div class="tip"><b>Last PM feedback:</b> ' + esc(correction.review.reason) + '</div>' + action;
    if (correction && correction.status === 'ready' && job.status !== 'done' && IO.role() === 'owner' && IOStore.mode === 'firebase') {
      action += '<div class="card" style="margin-top:12px"><b>Project manager review</b><label class="f" for="qc-return-reason">Feedback (required if returning)</label><textarea class="input" maxlength="500" id="qc-return-reason"></textarea><div class="btn-row"><button class="btn" data-action="review-correction" data-decision="returned" ' + a + '>Return for correction</button><button class="btn primary" data-action="review-correction" data-decision="approved" ' + a + '>Approve correction</button></div></div>';
    }
    var idx = job.steps.indexOf(step);
    IO.openSheet(
      '<div class="tiny">' + esc(step.phase) + ' · step ' + (idx + 1) + ' of ' + job.steps.length + '</div>' +
      '<h3 style="margin:4px 0 8px;font-size:19px">' + esc(step.text) + '</h3>' +
      '<div class="row">' + IO.proofPill(step) + (correction ? '<span class="pill warn">' + esc(IO.punchStatusLabel(correction.status)) + '</span>' : st.done ? '<span class="pill done">Done ' + esc(IO.fmtWhen(st.doneAt)) + (st.by ? ' · ' + esc(st.by) : '') + '</span>' : '') + '</div>' +
      (correction ? '<div class="small muted">' + esc(correction.meta.location) + ' · ' + esc(correction.meta.responsible) + ' · Due ' + esc(correction.meta.dueDate) + '</div>' : '') +
      (step.tip ? '<div class="tip"><b>What good looks like:</b> ' + esc(step.tip) + '</div>' : '') +
      (proofs.length ? '<div class="proofs">' + proofs.map(function (p, i) { return IO.thumbHtml(job, step, i, p); }).join('') + '</div>' : '') +
      (proofs.some(function (p) { return p.stale; }) ? '<div class="pill warn" style="margin-bottom:8px">A file here was old when attached. Take a fresh one on site.</div>' : '') +
      '<div style="margin-top:12px">' + action + '</div>' +
      (job.status === 'done' ? '' : '<label class="f">Sub who did this work (optional)</label><input class="input" id="st-sub" value="' + esc(st.sub || '') + '" placeholder="e.g. Ramirez Tile"/>' +
      '<label class="f">Note (optional)</label><textarea class="input" id="st-note" placeholder="Anything the owner should know">' + esc(st.note || '') + '</textarea>') +
      '<div class="btn-row" style="margin-top:14px">' +
      '<button class="btn" data-action="close-sheet">Close</button>' +
      (job.status === 'done' ? '' : '<button class="btn navy" data-action="next-step" ' + a + '>Next step &#8250;</button>') + '</div>',
      function (card) {
        ['st-sub', 'st-note'].forEach(function (id) {
          var input = card.querySelector('#' + id); if (!input) return; input.addEventListener('change', function () { IO.saveStepText(jobId, stepId); });
        });
      });
  };

  IO.saveStepText = function (jobId, stepId) {
    var job = IOStore.job(jobId); if (!job || job.status === 'done') return Promise.resolve();
    var subEl = document.getElementById('st-sub'), noteEl = document.getElementById('st-note');
    if (!subEl) return Promise.resolve();
    var st = Object.assign({ proofs: [] }, IOJobs.stepState(job, stepId));
    var sub = subEl.value.trim(), note = noteEl.value.trim();
    if ((st.sub || '') === sub && (st.note || '') === note) return Promise.resolve();
    st.sub = sub; st.note = note;
    return IOStore.setStepState(jobId, stepId, st).catch(IO.fail);
  };

  IO.afterStepChange = function (jobId, stepId, msg) {
    IO.toast(msg || 'Saved');
    IO.render();
    if (IO.sheetCtx && IO.sheetCtx.stepId === stepId) IO.openStep(jobId, stepId);
  };

  IO.actions['check-step'] = function (el) {
    var jobId = el.getAttribute('data-job'), stepId = el.getAttribute('data-step');
    IO.saveStepText(jobId, stepId).then(function () {
      var job = IOStore.job(jobId);
      var st = IOJobs.applyCheck(IOJobs.stepState(job, stepId), true, Date.now(), IO.me());
      return IOStore.setStepState(jobId, stepId, st);
    }).then(function () { IO.afterStepChange(jobId, stepId, 'Done ✓'); }, IO.fail);
  };
  // Tap the box on a checkbox step in the job list to tick it without opening it
  IO.actions['quick-check'] = function (el) {
    var jobId = el.getAttribute('data-job'), stepId = el.getAttribute('data-step');
    var job = IOStore.job(jobId), cur = IOJobs.stepState(job, stepId);
    var st = IOJobs.applyCheck(cur, !cur.done, Date.now(), IO.me());
    IOStore.setStepState(jobId, stepId, st).then(function () { IO.toast(st.done ? 'Done ✓' : 'Unchecked'); IO.render(); }, IO.fail);
  };
  IO.actions['uncheck-step'] = function (el) {
    var jobId = el.getAttribute('data-job'), stepId = el.getAttribute('data-step');
    var job = IOStore.job(jobId);
    var st = IOJobs.applyCheck(IOJobs.stepState(job, stepId), false, Date.now(), IO.me());
    var step = IO.findStep(job, stepId);
    if (step.proof === 'videoPair') st.proofs = []; // start the timed test over
    IOStore.setStepState(jobId, stepId, st).then(function () { IO.afterStepChange(jobId, stepId, 'Marked not done'); }, IO.fail);
  };
  IO.actions['next-step'] = function (el) {
    var jobId = el.getAttribute('data-job'), stepId = el.getAttribute('data-step');
    IO.saveStepText(jobId, stepId).then(function () {
      var job = IOStore.job(jobId);
      var ns = IOJobs.nextSteps(job, Date.now()).next;
      if (!ns) { IO.closeSheet(); IO.toast('Every step on this job is done 🎉'); return; }
      IO.openStep(jobId, ns.id);
    });
  };

  // Take the photo or video, save it on the phone, mark the step, upload in the background.
  IO.actions.capture = function (el) {
    var jobId = el.getAttribute('data-job'), stepId = el.getAttribute('data-step');
    var job = IOStore.job(jobId); if (!job || job.status === 'done') return IO.toast('This project is closed.', true);
    var step = IO.findStep(job, stepId);
    var kind = step.proof === 'video' || step.proof === 'videoPair' ? 'video' : 'photo';
    IOMedia.warmGps();
    IOMedia.pick(kind,el.getAttribute('data-library')==='true').then(function (file) {
      if (!file) return;
      if (kind === 'video' && IOMedia.videoTooBig(file) &&
        !confirm('This video is over ' + IOMedia.VIDEO_WARN_MB + ' MB and will be slow to upload. Keep it anyway? (Shorter clips work better.)')) return;
      IO.toast('Saving…');
      var takenAt = file.lastModified || Date.now();
      var p = kind === 'photo' ? IOMedia.shrinkPhoto(file) : Promise.resolve(file);
      return p.then(function (blob) { return IOStore.addMedia(jobId, stepId, blob, kind); }).then(function (key) {
        return IO.saveStepText(jobId, stepId).then(function () {
          var fresh = IOStore.job(jobId);
          var proof = { type: kind, localKey: key, takenAt: takenAt, at: Date.now(), by: IO.me() };
          var fix = IOMedia.gps();
          if (fix) { proof.lat = fix.lat; proof.lng = fix.lng; proof.acc = fix.acc; }
          var st = IOJobs.applyProof(step, IOJobs.stepState(fresh, stepId), proof, Date.now());
          return IOStore.setStepState(jobId, stepId, st).then(function () {
            var msg = step.proof === 'videoPair' && st.proofs.length === 1
              ? 'Start video saved. End video unlocks in ' + (step.minHours || 24) + 'h' : 'Saved ✓';
            IO.afterStepChange(jobId, stepId, msg);
          });
        });
      });
    }).catch(IO.fail);
  };
})(window);




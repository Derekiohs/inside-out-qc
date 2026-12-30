/* Inside Out — jobs-model
   Pure functions for job progress, proof rules, the owner's feed, red flags and
   the end-of-day summary. No DOM, no database, no AI.
   Classic script (window.IOJobs) and a CommonJS module for the node tests.

   Job shape (one document per job):
   { id, name, client, phone, address, notes, templateIds: [],
     steps: [{ id, kind, phase, text, tip, proof, minHours, templateId, custom? }],
     state: { <stepId>: { done, doneAt, by, note, sub, proofs: [proof] } },
     status: 'active' | 'paused' | 'done', startDate, dueDate, createdAt, updatedAt }
   proof: { type: 'photo'|'video', role?: 'start'|'end', at, takenAt, lat, lng, acc,
            url?, path?, localKey?, stale? } */
(function (root) {
  'use strict';

  var HOUR = 3600 * 1000;
  var STALE_MS = 15 * 60 * 1000;        // file older than this when attached = maybe from the camera roll
  var QUIET_HOUR = 11;                   // no proof on an active job by 11 am = red flag
  var OVERDUE_GRACE = 4 * HOUR;          // end video this late after it unlocks = red flag

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function stepState(job, id) { return (job.state && job.state[id]) || {}; }
  function isDone(job, step) { return !!stepState(job, step.id).done; }

  function pairStage(step, st, now) {
    if (step.proof !== 'videoPair') return null;
    var proofs = (st && st.proofs) || [];
    var start = proofs.filter(function (p) { return p.role === 'start'; })[0];
    var end = proofs.filter(function (p) { return p.role === 'end'; })[0];
    if (end) return { stage: 'done', start: start, end: end };
    if (!start) return { stage: 'start' };
    var unlockAt = start.at + (step.minHours || 24) * HOUR;
    return { stage: now < unlockAt ? 'waiting' : 'end', start: start, unlockAt: unlockAt };
  }

  function isStale(proof) {
    return !!(proof && proof.takenAt && proof.at && proof.at - proof.takenAt > STALE_MS);
  }

  // Add a photo or video to a step. Returns the step's new state (never mutates).
  function applyProof(step, st, proof, now) {
    st = Object.assign({ proofs: [] }, st || {});
    var p = Object.assign({}, proof, { at: proof.at || now });
    p.stale = isStale(p);
    var proofs = (st.proofs || []).slice();
    if (step.proof === 'videoPair') {
      var ps = pairStage(step, st, now);
      if (ps.stage === 'waiting') throw new Error('The end video unlocks at ' + new Date(ps.unlockAt).toLocaleString());
      if (ps.stage === 'done') throw new Error('This step already has its start and end videos');
      p.role = ps.stage === 'start' ? 'start' : 'end';
      proofs.push(p);
      return Object.assign(st, { proofs: proofs, done: p.role === 'end', doneAt: p.role === 'end' ? now : null, by: p.by || st.by });
    }
    proofs.push(p);
    return Object.assign(st, { proofs: proofs, done: true, doneAt: st.doneAt || now, by: p.by || st.by });
  }

  // Checkbox steps, and "undo" on any step. Undo keeps the proofs (history).
  function applyCheck(st, checked, now, by) {
    st = Object.assign({ proofs: [] }, st || {});
    return Object.assign(st, { done: !!checked, doneAt: checked ? now : null, by: checked ? by : st.by });
  }

  function progress(job) {
    var total = (job.steps || []).length, done = 0;
    (job.steps || []).forEach(function (s) { if (isDone(job, s)) done++; });
    return { done: done, total: total, pct: total ? Math.round(done * 100 / total) : 0 };
  }

  // Next thing to do, skipping steps that are waiting on a timer.
  function nextSteps(job, now) {
    var next = null, waiting = [];
    (job.steps || []).forEach(function (s) {
      if (isDone(job, s)) return;
      var ps = pairStage(s, stepState(job, s.id), now);
      if (ps && ps.stage === 'waiting') { waiting.push({ step: s, unlockAt: ps.unlockAt }); return; }
      if (!next) next = s;
    });
    return { next: next, waiting: waiting };
  }

  // Steps left undone before the furthest completed step (walk-out steps excluded).
  function skippedSteps(job, now) {
    var steps = job.steps || [], lastDone = -1;
    steps.forEach(function (s, i) { if (isDone(job, s)) lastDone = i; });
    if (lastDone < 1) return [];
    return steps.slice(0, lastDone).filter(function (s) {
      if (s.kind === 'walkout' || isDone(job, s)) return false;
      var ps = pairStage(s, stepState(job, s.id), now || Date.now());
      return !(ps && ps.stage !== 'start');
    });
  }

  function lastActivity(job) {
    var last = 0;
    Object.keys(job.state || {}).forEach(function (id) {
      var st = job.state[id];
      if (st.doneAt && st.doneAt > last) last = st.doneAt;
      (st.proofs || []).forEach(function (p) { if (p.at > last) last = p.at; });
    });
    return last;
  }

  // Every photo, video and checkbox, newest first.
  function feed(jobs, opts) {
    opts = opts || {};
    var items = [];
    (jobs || []).forEach(function (job) {
      var byId = {};
      (job.steps || []).forEach(function (s) { byId[s.id] = s; });
      Object.keys(job.state || {}).forEach(function (id) {
        var st = job.state[id], step = byId[id];
        if (!step) return;
        (st.proofs || []).forEach(function (p, i) {
          items.push({ job: job, step: step, proof: p, index: i, at: p.at, by: p.by || st.by, note: st.note, sub: st.sub, kind: p.type });
        });
        if (step.proof === 'check' && st.done && st.doneAt) {
          items.push({ job: job, step: step, proof: null, at: st.doneAt, by: st.by, note: st.note, sub: st.sub, kind: 'check' });
        }
      });
    });
    if (opts.since) items = items.filter(function (it) { return it.at >= opts.since; });
    if (opts.jobId) items = items.filter(function (it) { return it.job.id === opts.jobId; });
    items.sort(function (a, b) { return b.at - a.at; });
    return opts.limit ? items.slice(0, opts.limit) : items;
  }

  function isActiveToday(job, now) {
    if (job.status !== 'active') return false;
    return !job.startDate || job.startDate <= dayKey(now);
  }

  // Red flags: rules only. level: 'high' | 'medium'
  function flags(jobs, now) {
    var out = [], today = dayKey(now), hour = new Date(now).getHours();
    (jobs || []).forEach(function (job) {
      if (job.status === 'done') return;
      var pr = progress(job);
      if (isActiveToday(job, now)) {
        var last = lastActivity(job);
        var newToday = job.createdAt && dayKey(job.createdAt) === today;
        if (hour >= QUIET_HOUR && !newToday && (!last || dayKey(last) !== today)) {
          out.push({ job: job, level: 'high', type: 'quiet', text: 'No photos or check-offs yet today' });
        }
      }
      var skipped = skippedSteps(job, now);
      if (skipped.length) {
        out.push({ job: job, level: 'medium', type: 'skipped', steps: skipped,
          text: skipped.length + ' step' + (skipped.length > 1 ? 's' : '') + ' skipped (later steps are already done)' });
      }
      (job.steps || []).forEach(function (s) {
        var ps = pairStage(s, stepState(job, s.id), now);
        if (ps && ps.stage === 'end' && now - ps.unlockAt > OVERDUE_GRACE) {
          out.push({ job: job, level: 'high', type: 'pair-overdue', steps: [s], text: 'End video overdue: ' + s.text.split(':')[0] });
        }
        (stepState(job, s.id).proofs || []).forEach(function (p) {
          if (p.stale && dayKey(p.at) === today) {
            out.push({ job: job, level: 'medium', type: 'stale', steps: [s], proof: p, text: 'Photo may be from the camera roll: ' + (s.text.length > 60 ? s.text.slice(0, 58) + '…' : s.text) });
          }
        });
      });
      if (job.dueDate && job.dueDate < today && pr.pct < 100) {
        out.push({ job: job, level: 'high', type: 'late', text: 'Past due date (' + job.dueDate + '), ' + pr.pct + '% done' });
      } else if (job.startDate && job.dueDate && job.startDate <= today && job.status === 'active') {
        var span = Date.parse(job.dueDate) - Date.parse(job.startDate);
        var gone = Date.parse(today) - Date.parse(job.startDate);
        if (span > 0) {
          var expected = Math.min(100, Math.round(gone * 100 / span));
          if (expected - pr.pct >= 25) {
            out.push({ job: job, level: 'medium', type: 'behind', text: 'Behind schedule: ' + pr.pct + '% done, about ' + expected + '% expected by today' });
          }
        }
      }
    });
    var rank = { high: 0, medium: 1 };
    out.sort(function (a, b) { return rank[a.level] - rank[b.level]; });
    return out;
  }

  // End-of-day summary per job for the given day.
  function daySummary(jobs, now) {
    var today = dayKey(now);
    return (jobs || []).map(function (job) {
      var stepsDone = 0, photos = 0, videos = 0, last = 0, phases = {};
      var byId = {};
      (job.steps || []).forEach(function (s) { byId[s.id] = s; });
      Object.keys(job.state || {}).forEach(function (id) {
        var st = job.state[id];
        if (st.done && st.doneAt && dayKey(st.doneAt) === today) {
          stepsDone++;
          if (byId[id]) phases[byId[id].phase] = 1;
          if (st.doneAt > last) last = st.doneAt;
        }
        (st.proofs || []).forEach(function (p) {
          if (dayKey(p.at) !== today) return;
          if (p.type === 'video') videos++; else photos++;
          if (p.at > last) last = p.at;
        });
      });
      return { job: job, stepsDone: stepsDone, photos: photos, videos: videos, last: last,
        phases: Object.keys(phases), progress: progress(job), next: nextSteps(job, now).next };
    }).filter(function (r) { return r.job.status !== 'done' || r.stepsDone; });
  }

  // Structured deficiencies reuse existing QC steps and evidence. Legacy
  // custom punch-list steps remain readable, without inventing approval data.
  function isPunchStep(step) { return !!(step && step.custom && step.phase === 'Punch list'); }
  function punchInput(data) {
    function required(key, label, max) {
      var value = String(data[key] || '').trim();
      if (!value || value.length > max) throw Error(label + ' is required (up to ' + max + ' characters).');
      return value;
    }
    var text = required('text', 'Deficiency', 500), location = required('location', 'Location', 120),
      responsible = required('responsible', 'Responsible party', 120), dueDate = required('dueDate', 'Due date', 10);
    var date = new Date(dueDate + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dueDate)
      throw Error('Choose a valid due date.');
    return { text: text, punch: { location: location, responsible: responsible, dueDate: dueDate, priority: data.priority === 'high' ? 'high' : 'normal' } };
  }
  // Canonical snapshots make a review valid only for the evidence the PM saw.
  function stable(value) {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(function (k) { return JSON.stringify(k) + ':' + stable(value[k]); }).join(',') + '}';
    return JSON.stringify(value == null ? null : value);
  }
  // Assigned checklist changes never mutate the reusable master template.
  function checklistToken(job) { return stable(job.steps || []); }
  function canEditChecklistStep(job, step) {
    if (!job || job.status === 'done' || !step || isPunchStep(step) || step.phase === 'Punch list') return false;
    var st = stepState(job, step.id);
    return !st.done && !st.doneAt && !st.by && !st.note && !st.sub &&
      !(st.proofs || []).length && !(job.qcReviews || {})[step.id];
  }
  function editChecklist(job, expected, changes) {
    if (job.status === 'done') throw Error('Reopen the project before editing its checklist.');
    if (checklistToken(job) !== expected) throw Error('The checklist changed. Close the editor and reopen the latest checklist.');
    var steps = job.steps || [], edits = new Map();
    if (!Array.isArray(changes)) throw Error('Invalid checklist changes.');
    changes.forEach(function (change) {
      var step = steps.find(function(s) { return s.id === change.id; });
      if (!step || edits.has(change.id) || !canEditChecklistStep(job, step))
        throw Error('A selected task is missing or has recorded work. Reopen the latest checklist.');
      if (change.remove === true) { edits.set(change.id, null); return; }
      var text = String(change.text || '').trim(), tip = String(change.tip || '').trim();
      if (!text || text.length > 500 || tip.length > 1000) throw Error('Enter a task (up to 500 characters) and instructions (up to 1,000).');
      edits.set(change.id, Object.assign({}, step, {text:text, tip:tip}));
    });
    var next = steps.map(function(s) { return edits.has(s.id) ? edits.get(s.id) : s; }).filter(Boolean);
    if (!next.some(function(s) { return !isPunchStep(s) && s.phase !== 'Punch list'; }))
      throw Error('Keep at least one QC task. Add a new task first if necessary.');
    return next;
  }
  function linkedProof(job, step, proof) {
    var prefix = 'jobs/' + job.id + '/' + step.id + '/';
    return !!(proof && typeof proof.path === 'string' && proof.path.indexOf(prefix) === 0 &&
      proof.path.length > prefix.length && proof.path.slice(prefix.length).indexOf('/') === -1 && typeof proof.url === 'string' && proof.url.indexOf('https://') === 0);
  }
  function reviewToken(step, latest, st) {
    return stable({step:step, proof:latest, doneAt:st.doneAt || null});
  }
  function correctionReview(job, stepId, now, remote, expected, decision, reason) {
    if (job.status === 'done') throw Error('Reopen the project before reviewing corrections.');
    var row = punchRows(job, now, remote).find(function (r) { return r.step.id === stepId; });
    if (!row || !row.structured || row.status !== 'ready' || row.token !== expected) throw Error('Correction evidence changed or is not ready. Open the latest photo and review again.');
    if (decision !== 'approved' && decision !== 'returned') throw Error('Invalid review decision.');
    reason = String(reason || '').trim();
    if (reason.length > 500 || (decision === 'returned' && !reason)) throw Error('Enter a return reason (up to 500 characters).');
    return {decision:decision, token:row.token, photoPath:row.latest.path, reason:reason};
  }
  function closeoutBlockers(job, now, remote) {
    var reasons = [], steps = job.steps || [];
    if (!steps.length) reasons.push('Add a QC checklist.');
    var missing = steps.filter(function (step) {
      var st = stepState(job, step.id);
      if (!st.done) return true;
      if (step.proof === 'check') return false;
      var proofs = st.proofs || [];
      function valid(p) { return remote ? linkedProof(job, step, p) : !!(p.localKey || linkedProof(job, step, p)); }
      if (proofs.some(function (p) { return !valid(p); })) return true;
      if (step.proof === 'videoPair') {
        var start = proofs.find(function(p){return p.type==='video' && p.role==='start' && valid(p);});
        var end = proofs.find(function(p){return p.type==='video' && p.role==='end' && valid(p);});
        return !start || !end || !Number.isFinite(start.at) || !Number.isFinite(end.at) || end.at < start.at + (step.minHours || 24) * HOUR;
      }
      return !proofs.some(function (p) { return p.type === step.proof && valid(p); });
    }).length;
    if (missing) reasons.push(missing + ' QC step' + (missing === 1 ? '' : 's') + ' incomplete or missing uploaded evidence.');
    var unapproved = punchRows(job, now, remote).filter(function(r){return r.structured && r.status !== 'approved';}).length;
    if (unapproved) reasons.push(unapproved + ' correction' + (unapproved === 1 ? '' : 's') + ' awaiting PM approval.');
    return reasons;
  }
  function closeoutToken(job) {
    return stable({status:job.status || 'active',steps:job.steps || [],state:job.state || {},reviews:job.qcReviews || {}});
  }
  function punchRows(job, now, remote) {
    var today = dayKey(now);
    return (job.steps || []).filter(isPunchStep).map(function (step) {
      var meta = step.punch || {}, st = stepState(job, step.id), status = 'open', latest = null;
      var structured = !!step.punch;
      if (st.done) {
        if (!structured) status = 'legacy';
        else {
          // Use the last submitted correction photo, not an earlier photo retained
          // after a correction was reopened. Remote readiness requires a linked upload.
          (st.proofs || []).forEach(function (p) {
            if (p.type === 'photo') latest = p;
          });
          if (!latest) status = 'needs-photo';
          else if (linkedProof(job, step, latest)) status = 'ready';
          else if (latest.localKey) status = remote ? 'uploading' : 'local';
          else status = 'needs-photo';
        }
      }
      var token = latest && reviewToken(step, latest, st), review = (job.qcReviews || {})[step.id];
      if (status === 'ready' && review) {
        if (review.decision === 'approved' && review.token === token) status = 'approved';
        else if (review.decision === 'returned' && review.photoPath === latest.path) status = 'returned';
      }
      var open = status === 'open' || status === 'needs-photo' || status === 'returned';
      return { step: step, meta: meta, structured: structured, status: status, latest: latest, token: token, review: review,
        open: open, overdue: !!(open && meta.dueDate && meta.dueDate < today),
        dueToday: !!(open && meta.dueDate === today), high: open && meta.priority === 'high' };
    }).sort(function (a, b) {
      function rank(r) { return r.overdue ? 0 : r.high || r.dueToday ? 1 : r.open ? 2 : r.status === 'uploading' || r.status === 'local' ? 3 : r.status === 'ready' ? 4 : 5; }
      return rank(a) - rank(b) || (a.meta.dueDate || '9999').localeCompare(b.meta.dueDate || '9999') ||
        String(a.step.id).localeCompare(String(b.step.id));
    });
  }
  function punchSummary(job, now, remote) {
    var rows = punchRows(job, now, remote);
    return { rows: rows, open: rows.filter(function (r) { return r.open; }).length,
      pending: rows.filter(function (r) { return r.status === 'uploading' || r.status === 'local'; }).length,
      ready: rows.filter(function (r) { return r.status === 'ready'; }).length, approved: rows.filter(function (r) { return r.status === 'approved'; }).length };
  }

  // Role dashboards use the same cached job data and QC rules as the existing views.
  function workflow(jobs, now, checkAssignment, remote) {
    var today = dayKey(now), active = (jobs || []).filter(function (j) { return (j.status || 'active') === 'active'; });
    var byJob = Object.create(null);
    flags(active, now).forEach(function (f) {
      // A daily inactivity reminder is not useful once the checklist is complete.
      if (f.type === 'quiet') {
        var p = progress(f.job);
        if (p.total && p.done === p.total) return;
      }
      (byJob[f.job.id] || (byJob[f.job.id] = [])).push(f);
    });
    var rows = active.map(function (j) {
      var p = progress(j), ns = nextSteps(j, now), future = !!(j.startDate && j.startDate > today);
      var punch = punchSummary(j, now, remote !== false);
      var blockers = closeoutBlockers(j, now, remote !== false);
      var ready = !blockers.length, reasons = [], rank = 4;
      var overdue = !future && !ready && j.dueDate && j.dueDate < today;
      var unassigned = checkAssignment && (!Array.isArray(j.assignedUids) || !j.assignedUids.length);
      var fl = future ? [] : (byJob[j.id] || []);
      if (overdue) { reasons.push('Past target date'); rank = 0; }
      if (fl.some(function (f) { return f.level === 'high'; })) { reasons.push('QC flag'); rank = 0; }
      if (unassigned) { reasons.push('No team assigned'); rank = Math.min(rank, 1); }
      if (!p.total) { reasons.push('No checklist yet'); rank = Math.min(rank, 1); }
      if (!future && !ready && j.dueDate === today) { reasons.push('Due today'); rank = Math.min(rank, 1); }
      if (!future && punch.rows.some(function (r) { return r.overdue; })) { reasons.push('Overdue correction'); rank = 0; }
      else if (!future && punch.rows.some(function (r) { return r.high || r.dueToday; })) { reasons.push('Priority correction'); rank = Math.min(rank, 1); }
      if (fl.some(function (f) { return f.level === 'medium'; })) { reasons.push('QC follow-up'); rank = Math.min(rank, 2); }
      var attention = reasons.length > 0;
      if (!attention) rank = ready ? 3 : ns.next ? 4 : 5;
      return { job: j, progress: p, next: ns.next, waiting: ns.waiting, punch: punch, ready: ready, blockers: blockers,
        future: future, reasons: reasons, flags: fl, attention: attention, rank: rank };
    });
    function compare(a, b) {
      return a.rank - b.rank || (a.job.dueDate || '9999').localeCompare(b.job.dueDate || '9999') ||
        (a.job.name || '').localeCompare(b.job.name || '') || String(a.job.id).localeCompare(String(b.job.id));
    }
    var current = rows.filter(function (r) { return !r.future; }).sort(compare);
    var upcoming = rows.filter(function (r) { return r.future; }).sort(function (a, b) { return a.job.startDate.localeCompare(b.job.startDate) || compare(a, b); });
    return { active: rows.length, current: current, upcoming: upcoming,
      attention: rows.filter(function (r) { return r.attention; }).sort(compare),
      ready: current.filter(function (r) { return r.ready; }) };
  }

  var api = {
    dayKey: dayKey, stepState: stepState, isDone: isDone, pairStage: pairStage, isStale: isStale,
    applyProof: applyProof, applyCheck: applyCheck, progress: progress, nextSteps: nextSteps,
    skippedSteps: skippedSteps, lastActivity: lastActivity, feed: feed, flags: flags,
    daySummary: daySummary, workflow: workflow, isPunchStep: isPunchStep, punchInput: punchInput, punchRows: punchRows, punchSummary: punchSummary, correctionReview: correctionReview, closeoutBlockers: closeoutBlockers, closeoutToken: closeoutToken, checklistToken: checklistToken, canEditChecklistStep: canEditChecklistStep, editChecklist: editChecklist, HOUR: HOUR, STALE_MS: STALE_MS
  };
  root.IOJobs = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);



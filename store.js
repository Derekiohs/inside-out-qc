/* Inside Out — store (the data layer)
   Two modes, same API:
   - local:    no setup. Everything stays on this phone/computer (localStorage + IndexedDB).
               Good for trying the app. Nothing syncs between the two brothers.
   - firebase: fill in scripts/firebase-config.js. Jobs and templates live in Firestore,
               photos and videos in Firebase Storage, and both phones see the same jobs live.
   Photos and videos are always saved on the phone first (IndexedDB) and uploaded after,
   so a bad signal on site never loses proof. */
(function (root) {
  'use strict';

  var SDK = 'https://www.gstatic.com/firebasejs/10.12.0/';
  var listeners = [];
  var cache = { jobs: [], templates: [], settings: {} };
  var fb = null;              // { app, auth, db, storage, m: modules }
  var objectUrls = {};
  var uploading = false;
  var sessionVersion = 0;

  function remoteUser() { return api.user && api.user.uid ? api.user.uid : null; }
  function ownerOnly() {
    return api.mode === 'local' || (api.user && api.user.role === 'owner');
  }
  function supervisorOnly() { return api.mode === 'firebase' && api.user && api.user.role === 'supervisor'; }
  function manageJobs() { return ownerOnly() || supervisorOnly(); }
  function canUseRemoteJob(id) {
    var job = api.job(id);
    return !!(remoteUser() && job && (api.user.role === 'owner' ||
      (Array.isArray(job.assignedUids) && job.assignedUids.indexOf(remoteUser()) !== -1)));
  }
  function clearSessionData() {
    sessionVersion++;
    if (root.IOCRMUI) root.IOCRMUI.reset();
    if (root.IOInventory) root.IOInventory.reset();
    Object.keys(objectUrls).forEach(function (key) { URL.revokeObjectURL(objectUrls[key].url); });
    objectUrls = {};
    cache = { jobs: [], templates: [], settings: Object.assign({}, DEFAULT_SETTINGS) };
    api.user = null;
    api.jobsReady = false;
    api.pending = 0;
    api.legacyPending = 0;
  }
  function denied() { return Promise.reject(new Error('You do not have permission for this action.')); }

  var DEFAULT_SETTINGS = {
    companyName: 'Inside Out Home Solutions',
    ownerName: 'Owner', ownerPhone: '',
    fieldName: 'Field lead', fieldPhone: ''
  };

  function emit() { listeners.forEach(function (fn) { try { fn(); } catch (e) { console.warn(e); } }); }
  function now() { return Date.now(); }
  function uid(prefix) { return (prefix || '') + now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // ── IndexedDB for photos and videos ───────────────────────────────────────
  var _idb = null;
  function idb() {
    if (_idb) return _idb;
    _idb = new Promise(function (resolve, reject) {
      var req = indexedDB.open('inside-out-media', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('media'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return _idb;
  }
  function idbOp(mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('media', mode);
        var r = fn(tx.objectStore('media'));
        tx.oncomplete = function () { resolve(r && r.result); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function mediaPut(key, rec) { return idbOp('readwrite', function (s) { return s.put(rec, key); }); }
  function mediaGet(key) { return idbOp('readonly', function (s) { return s.get(key); }); }
  function mediaAll() {
    return idb().then(function (db) {
      return new Promise(function (resolve) {
        var out = [], tx = db.transaction('media', 'readonly');
        tx.objectStore('media').openCursor().onsuccess = function (e) {
          var c = e.target.result;
          if (c) { out.push({ key: c.key, rec: c.value }); c.continue(); } else resolve(out);
        };
      });
    });
  }

  // ── Local mode ────────────────────────────────────────────────────────────
  var LS = { jobs: 'io_jobs', templates: 'io_templates', settings: 'io_settings', session: 'io_session', users: 'io_users' };

  // Local-mode logins: email + password, stored on this device as a salted SHA-256 hash.
  // (In Firebase mode, Firebase Authentication handles logins instead.)
  function hashPass(pass, salt) {
    if (!(root.crypto && crypto.subtle)) return Promise.reject(new Error('Open the app over https to sign in'));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pass)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }
  function normEmail(e) { return String(e || '').trim().toLowerCase(); }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { localStorage.setItem(k, JSON.stringify(v)); }

  var local = {
    init: function () {
      cache.jobs = lsGet(LS.jobs, []);
      cache.templates = lsGet(LS.templates, []);
      cache.settings = Object.assign({}, DEFAULT_SETTINGS, lsGet(LS.settings, {}));
      var sess = lsGet(LS.session, null);
      var u = sess && lsGet(LS.users, []).filter(function (x) { return x.email === sess.email; })[0];
      api.user = u ? { email: u.email, role: u.role } : null;
      return Promise.resolve();
    },
    persist: function () { lsSet(LS.jobs, cache.jobs); lsSet(LS.templates, cache.templates); lsSet(LS.settings, cache.settings); emit(); return Promise.resolve(); },
    signIn: function (email, pass) {
      email = normEmail(email);
      var u = lsGet(LS.users, []).filter(function (x) { return x.email === email; })[0];
      if (!u) return Promise.reject(new Error('No login with that email'));
      return hashPass(pass, u.salt).then(function (h) {
        if (h !== u.hash) throw new Error('Wrong password');
        lsSet(LS.session, { email: email }); api.user = { email: u.email, role: u.role }; emit();
      });
    },
    signOut: function () { localStorage.removeItem(LS.session); api.user = null; emit(); return Promise.resolve(); },
    // Create or replace the login for a role (one owner, one field lead on this device).
    setLogin: function (role, email, pass) {
      email = normEmail(email);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Promise.reject(new Error('Enter a valid email'));
      if (String(pass).length < 6) return Promise.reject(new Error('Password needs at least 6 characters'));
      var users = lsGet(LS.users, []);
      if (users.some(function (x) { return x.email === email && x.role !== role; })) return Promise.reject(new Error('That email is already used by the other login'));
      var salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
      return hashPass(pass, salt).then(function (h) {
        users = users.filter(function (x) { return x.role !== role; });
        users.push({ email: email, role: role, salt: salt, hash: h });
        lsSet(LS.users, users);
      });
    },
    logins: function () { return lsGet(LS.users, []).map(function (u) { return { email: u.email, role: u.role }; }); },
    putJob: function (job) {
      var i = cache.jobs.findIndex(function (j) { return j.id === job.id; });
      if (i === -1) cache.jobs.unshift(job); else cache.jobs[i] = job;
      return local.persist();
    },
    deleteJob: function (id) { cache.jobs = cache.jobs.filter(function (j) { return j.id !== id; }); return local.persist(); },
    setStepState: function (jobId, stepId, st) {
      var job = api.job(jobId); if (!job) return Promise.reject(new Error('Job not found'));
      job.state = job.state || {}; job.state[stepId] = st; job.updatedAt = now();
      return local.persist();
    },
    putTemplate: function (t) {
      var i = cache.templates.findIndex(function (x) { return x.id === t.id; });
      if (i === -1) cache.templates.push(t); else cache.templates[i] = t;
      return local.persist();
    },
    deleteTemplate: function (id) { cache.templates = cache.templates.filter(function (t) { return t.id !== id; }); return local.persist(); },
    putSettings: function (s) { cache.settings = Object.assign({}, cache.settings, s); return local.persist(); },
    upload: function () { return Promise.resolve(null); } // local mode keeps media on the device
  };

  // ── Firebase mode ─────────────────────────────────────────────────────────
  var remote = {
    init: function (conf) {
      return Promise.all([
        import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'),
        import(SDK + 'firebase-firestore.js'), import(SDK + 'firebase-storage.js')
      ]).then(function (mods) {
        var m = { app: mods[0], auth: mods[1], fs: mods[2], st: mods[3] };
        var app = m.app.initializeApp(conf.firebase);
        var db;
        try {
          db = m.fs.initializeFirestore(app, { localCache: m.fs.persistentLocalCache({ tabManager: m.fs.persistentMultipleTabManager() }) });
        } catch (e) { db = m.fs.getFirestore(app); }
        fb = { app: app, m: m, auth: m.auth.getAuth(app), db: db, storage: m.st.getStorage(app), conf: conf };
        return new Promise(function (resolve) {
          var first = true;
          m.auth.onAuthStateChanged(fb.auth, function (u) {
            remote.stopListening();
            if (remote._membershipUnsub) { remote._membershipUnsub(); remote._membershipUnsub = null; }
            clearSessionData();
            // Do not trust a locally cached email configuration or membership.
            // An active staff document must be confirmed by the server.
            if (u) remote.watchMembership(u);
            emit();
            if (first) { first = false; resolve(); }
          });
        });
      });
    },
    _unsub: [],
    _membershipUnsub: null,
    _authVersion: 0,
    stopListening: function () { remote._unsub.forEach(function (f) { f(); }); remote._unsub = []; },
    watchMembership: function (u) {
      var m = fb.m.fs, version = ++remote._authVersion;
      function current() {
        return version === remote._authVersion && fb.auth.currentUser && fb.auth.currentUser.uid === u.uid;
      }
      function rejectMembership(err) {
        if (!current()) return;
        remote.stopListening();
        clearSessionData();
        api.accessError = err || 'Your account is not an active IOHS staff member.';
        emit();
        // Keep authenticated but unauthorized sessions out of the app.
        remote.signOut().catch(function (e) { console.warn('sign out failed', e); });
      }
      remote._membershipUnsub = m.onSnapshot(m.doc(fb.db, 'staff', u.uid), { includeMetadataChanges: true }, function (snap) {
        if (!current() || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        var staff = snap.exists() ? snap.data() : null;
        if (!staff || staff.active !== true || ['owner', 'field', 'supervisor'].indexOf(staff.role) === -1) {
          rejectMembership('Your account is not an active IOHS staff member.');
          return;
        }
        if (api.user && api.user.uid === u.uid && api.user.role === staff.role) return;
        remote.stopListening();
        clearSessionData();
        api.accessError = null;
        api.user = { email: u.email, uid: u.uid, role: staff.role, name: typeof staff.name === 'string' ? staff.name : '' };
        remote.listen();
        api.countPending();
        emit();
      }, function (err) { rejectMembership(err.message || 'Unable to verify staff access.'); });
    },
    listen: function () {
      var m = fb.m.fs, db = fb.db, version = sessionVersion, user = api.user;
      if (!user) return;
      var jobs = m.collection(db, 'jobs');
      if (user.role !== 'owner') jobs = m.query(jobs, m.where('assignedUids', 'array-contains', user.uid));
      // Wait for a server snapshot before showing any cached data in a new
      // session. Subsequent snapshots can support the current session offline.
      function subscribe(target, apply, label) {
        var verified = false;
        remote._unsub.push(m.onSnapshot(target, { includeMetadataChanges: true }, function (snap) {
          if (version !== sessionVersion || !api.user || api.user.uid !== user.uid) return;
          if (!verified && snap.metadata.fromCache) return;
          verified = true;
          apply(snap);
          emit();
          if (label === 'jobs') api.flushUploads();
        }, function (err) {
          if (version !== sessionVersion) return;
          console.warn(label + ' listener', err);
          // Avoid leaving previously visible data on screen after loss of access.
          remote.stopListening();
          clearSessionData();
          api.accessError = err.message || 'Access to IOHS data could not be verified.';
          emit();
          remote.signOut().catch(function (e) { console.warn('sign out failed', e); });
        }));
      }
      subscribe(jobs, function (snap) {
        api.jobsReady = true;
        cache.jobs = snap.docs.map(function (d) { return Object.assign({}, d.data(), { id: d.id }); })
          .filter(function (j) { return user.role === 'owner' ||
            (Array.isArray(j.assignedUids) && j.assignedUids.indexOf(user.uid) !== -1); })
          .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
        Object.keys(objectUrls).forEach(function (key) {
          if (!canUseRemoteJob(objectUrls[key].jobId)) {
            URL.revokeObjectURL(objectUrls[key].url); delete objectUrls[key];
          }
        });
      }, 'jobs');
      subscribe(m.collection(db, 'templates'), function (snap) {
        cache.templates = snap.docs.map(function (d) { return Object.assign({}, d.data(), { id: d.id }); });
      }, 'templates');
      subscribe(m.doc(db, 'config', 'settings'), function (d) {
        cache.settings = Object.assign({}, DEFAULT_SETTINGS, d.exists() ? d.data() : {});
      }, 'settings');
    },
    signIn: function (email, pass) {
      api.accessError = null;
      return fb.m.auth.signInWithEmailAndPassword(fb.auth, email, pass).then(function (cred) {
        var u = cred.user, m = fb.m.fs;
        return m.getDocFromServer(m.doc(fb.db, 'staff', u.uid)).then(function (snap) {
          var staff = snap.exists() ? snap.data() : null;
          if (!staff || staff.active !== true || ['owner', 'field', 'supervisor'].indexOf(staff.role) === -1) {
            throw new Error('Your account is not an active IOHS staff member.');
          }
          return cred;
        }).catch(function (err) {
          if (fb.auth.currentUser && fb.auth.currentUser.uid === u.uid) {
            remote.stopListening();
            clearSessionData();
            api.accessError = err.message;
            emit();
            return remote.signOut().then(function () { throw err; }, function () { throw err; });
          }
          throw err;
        });
      });
    },
    signOut: function () {
      remote._authVersion++;
      remote.stopListening();
      if (remote._membershipUnsub) { remote._membershipUnsub(); remote._membershipUnsub = null; }
      clearSessionData();
      emit();
      return fb.m.auth.signOut(fb.auth);
    },
    resetPassword: function (email) { return fb.m.auth.sendPasswordResetEmail(fb.auth, email); },
    putJob: function (job) {
      if (!manageJobs()) return denied();
      var d = clone(job); delete d.id;
      if (!Array.isArray(d.assignedUids)) d.assignedUids = [];
      return fb.m.fs.setDoc(fb.m.fs.doc(fb.db, 'jobs', job.id), d);
    },
    patchJob: function (id, fields) {
      if (!manageJobs() || !canUseRemoteJob(id)) return denied();
      if (api.job(id).status === 'done' || fields.status === 'done' || 'qcReviews' in fields || 'qcCloseout' in fields || 'qcLastReviewId' in fields) return denied();
      var d = clone(fields); delete d.id;
      return fb.m.fs.updateDoc(fb.m.fs.doc(fb.db, 'jobs', id), d);
    },
    appendPunchStep: function (id, step) {
      if (!manageJobs() || !canUseRemoteJob(id)) return denied();
      var job = api.job(id);
      if (!job || job.status === 'done') return Promise.reject(Error('Reopen the project before adding a correction.'));
      // Atomic append avoids overwriting another manager's new checklist item.
      return fb.m.fs.updateDoc(fb.m.fs.doc(fb.db, 'jobs', id), {
        steps: fb.m.fs.arrayUnion(clone(step)), updatedAt: now()
      });
    },
    editChecklist: function (id, expected, changes) {
      if (!ownerOnly() || !canUseRemoteJob(id)) return denied();
      var uid = remoteUser(), version = sessionVersion, m = fb.m.fs, ref = m.doc(fb.db, 'jobs', id);
      return m.runTransaction(fb.db, function(tx) {
        return tx.get(ref).then(function(snap) {
          if (!snap.exists() || !ownerOnly() || remoteUser() !== uid || version !== sessionVersion) throw Error('Project or PM session changed.');
          var job = Object.assign({id:id}, snap.data());
          var steps = root.IOJobs.editChecklist(job, expected, changes);
          tx.update(ref, {steps:steps, updatedAt:now()});
        });
      });
    },
    // Protect checklist edits from an older screen's whole-array addition.
    extendChecklist: function(id, expected, fields) {
      if (!manageJobs() || !canUseRemoteJob(id)) return denied();
      var uid = remoteUser(), version = sessionVersion, m = fb.m.fs, ref = m.doc(fb.db, 'jobs', id);
      return m.runTransaction(fb.db, function(tx) {
        return tx.get(ref).then(function(snap) {
          if (!snap.exists() || !manageJobs() || remoteUser() !== uid || version !== sessionVersion) throw Error('Project or staff session changed.');
          var job = Object.assign({id:id}, snap.data());
          if (job.status === 'done' || root.IOJobs.checklistToken(job) !== expected) throw Error('Project checklist changed. Close and reopen the project before adding tasks.');
          if (!ownerOnly() && (job.assignedUids || []).indexOf(uid) < 0) throw Error('Project assignment changed.');
          var patch = {steps:clone(fields.steps),updatedAt:now()};
          if (fields.templateIds) patch.templateIds = Array.from(new Set((job.templateIds || []).concat(fields.templateIds)));
          tx.update(ref, patch);
        });
      });
    },
    reviewCorrection: function (id, stepId, expected, decision, reason) {
      if (!ownerOnly()) return denied();
      var uid = remoteUser(), m = fb.m.fs, ref = m.doc(fb.db, 'jobs', id);
      return m.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          if (!snap.exists() || !ownerOnly() || remoteUser() !== uid) throw Error('Project or PM session changed.');
          var job = Object.assign({id:id}, snap.data()), reviews = Object.assign({}, job.qcReviews || {});
          reviews[stepId] = Object.assign(root.IOJobs.correctionReview(job, stepId, now(), true, expected, decision, reason), {uid:uid, at:m.serverTimestamp()});
          tx.update(ref, {qcReviews:reviews, qcLastReviewId:stepId, updatedAt:now()});
        });
      });
    },
    signOffJob: function (id, expected, reopen) {
      if (!ownerOnly()) return denied();
      var uid = remoteUser(), m = fb.m.fs, ref = m.doc(fb.db, 'jobs', id);
      return m.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          if (!snap.exists() || !ownerOnly() || remoteUser() !== uid) throw Error('Project or PM session changed.');
          var job = Object.assign({id:id}, snap.data());
          if (root.IOJobs.closeoutToken(job) !== expected) throw Error('Project changed. Review the latest checklist and try again.');
          if (reopen) {
            if (job.status !== 'done') throw Error('Project is already open.');
            tx.update(ref, {status:'active',qcCloseout:m.deleteField(),updatedAt:now()});
          } else {
            if (job.status === 'done') throw Error('Project is already closed.');
            var reasons = root.IOJobs.closeoutBlockers(job, now(), true);
            if (reasons.length) throw Error(reasons.join(' '));
            tx.update(ref, {status:'done',qcCloseout:{uid:uid,signedAt:m.serverTimestamp()},updatedAt:now()});
          }
        });
      });
    },
    deleteJob: function (id) { return ownerOnly() ? fb.m.fs.deleteDoc(fb.m.fs.doc(fb.db, 'jobs', id)) : denied(); },
    setStepState: function (jobId, stepId, st) {
      if (!canUseRemoteJob(jobId) || api.job(jobId).status === 'done') return denied();
      // Use an explicit FieldPath rather than interpreting the step ID as a dotted path.
      return fb.m.fs.updateDoc(fb.m.fs.doc(fb.db, 'jobs', jobId),
        new fb.m.fs.FieldPath('state', stepId), clone(st), 'updatedAt', now());
    },
    putTemplate: function (t) { if (!ownerOnly()) return denied(); var d = clone(t); delete d.id; return fb.m.fs.setDoc(fb.m.fs.doc(fb.db, 'templates', t.id), d); },
    deleteTemplate: function (id) { return ownerOnly() ? fb.m.fs.deleteDoc(fb.m.fs.doc(fb.db, 'templates', id)) : denied(); },
    putSettings: function (s) { return ownerOnly() ? fb.m.fs.setDoc(fb.m.fs.doc(fb.db, 'config', 'settings'), s, { merge: true }) : denied(); },
    upload: function (key, rec) {
      var ext = rec.type === 'video' ? (rec.blob.type.indexOf('quicktime') !== -1 ? 'mov' : 'mp4') : 'jpg';
      var path = 'jobs/' + rec.jobId + '/' + rec.stepId + '/' + key + '.' + ext;
      var ref = fb.m.st.ref(fb.storage, path);
      return fb.m.st.uploadBytesResumable(ref, rec.blob, { contentType: rec.blob.type || (rec.type === 'video' ? 'video/mp4' : 'image/jpeg') })
        .then(function () { return fb.m.st.getDownloadURL(ref); },function(error){
          // Recover a previously created object after an interrupted response; never overwrite.
          if(error.code==='storage/unauthorized')return fb.m.st.getDownloadURL(ref);
          throw error;
        })
        .then(function (url) { return { url: url, path: path }; });
    }
  };

  // ── Public API ────────────────────────────────────────────────────────────
  var impl = local;
  var api = {
    mode: 'local',
    user: null,
    jobsReady: false,
    pending: 0,
    legacyPending: 0,
    accessError: null,
    init: function () {
      var conf = root.IO_CONFIG || {};
      var hasFb = conf.firebase && conf.firebase.apiKey && conf.firebase.projectId;
      if (hasFb) { api.mode = 'firebase'; impl = remote; }
      return impl.init(conf).then(function () {
        window.addEventListener('online', api.flushUploads);
        api.countPending();
      });
    },
    onChange: function (fn) { listeners.push(fn); },
    signIn: function (a, b) { return impl.signIn(a, b); },
    signOut: function () { return impl.signOut(); },
    // Local mode only: logins stored on this device
    needsSetup: function () { return api.mode === 'local' && !local.logins().some(function (u) { return u.role === 'owner'; }); },
    logins: function () { return api.mode === 'local' ? local.logins() : []; },
    setLogin: function (role, email, pass) { return api.mode === 'local' ? local.setLogin(role, email, pass) : denied(); },
    resetPassword: function (email) { return api.mode === 'firebase' ? remote.resetPassword(email) : Promise.reject(new Error('Ask the owner to reset it in Settings')); },
    jobs: function () { return cache.jobs; },
    job: function (id) { return cache.jobs.filter(function (j) { return j.id === id; })[0] || null; },
    templateOverrides: function () { return cache.templates; },
    settings: function () { return cache.settings; },
    newId: uid,
    createJob: function (job) {
      job = Object.assign({ id: uid('j'), status: 'active', state: {}, createdAt: now() }, job, { updatedAt: now() });
      if (job.status === 'done' || 'qcReviews' in job || 'qcCloseout' in job || 'qcLastReviewId' in job) return denied();
      if (supervisorOnly()) {
        job.id = uid('j'); job.assignedUids = [remoteUser()]; job.createdAt = now();
      } else if (api.mode === 'firebase' && !Array.isArray(job.assignedUids)) job.assignedUids = [];
      return impl.putJob(job).then(function () { return job; });
    },
    updateJob: function (id, fields) {
      var job = api.job(id); if (!job) return Promise.reject(new Error('Job not found'));
      if (job.status === 'done' || fields.status === 'done' || 'qcReviews' in fields || 'qcCloseout' in fields || 'qcLastReviewId' in fields) return denied();
      if (supervisorOnly() && Object.prototype.hasOwnProperty.call(fields, 'assignedUids')) return denied();
      if (api.mode === 'firebase') return remote.patchJob(id, Object.assign({}, fields, { updatedAt: now() }));
      var next = Object.assign({}, job, fields, { updatedAt: now() });
      return impl.putJob(next);
    },
    appendPunchStep: function (id, step) {
      var job = api.job(id);
      if (!manageJobs() || !job) return denied();
      if (job.status === 'done') return Promise.reject(Error('Reopen the project before adding a correction.'));
      if (api.mode === 'firebase') return remote.appendPunchStep(id, step);
      return api.updateJob(id, { steps: (job.steps || []).concat([step]) });
    },
    editChecklist: function(id, expected, changes) {
      var job = api.job(id);
      if (!job || !api.user || api.user.role !== 'owner') return denied();
      if (api.mode === 'firebase') return remote.editChecklist(id, expected, changes);
      return Promise.resolve().then(function() {
        return api.updateJob(id, {steps:root.IOJobs.editChecklist(api.job(id), expected, changes)});
      });
    },
    extendChecklist: function(id, expected, fields) {
      if (!manageJobs() || !api.job(id)) return denied();
      if (api.mode === 'firebase') return remote.extendChecklist(id, expected, fields);
      if (root.IOJobs.checklistToken(api.job(id)) !== expected) return Promise.reject(Error('Checklist changed. Reopen the project.'));
      return api.updateJob(id, fields);
    },
    // Directory is owner-only; unlike the assignment picker, includes inactive employees.
    teamDirectory: function () {
      if (api.mode !== 'firebase' || !ownerOnly()) return denied();
      var version = sessionVersion, userId = remoteUser(), m = fb.m.fs;
      return m.getDocsFromServer(m.collection(fb.db, 'staff')).then(function (snap) {
        if (version !== sessionVersion || remoteUser() !== userId || !ownerOnly()) throw new Error('Staff session changed.');
        return snap.docs.map(function (d) {
          var data = d.data();
          return { uid: d.id, role: data.role, active: data.active === true,
            name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Unnamed staff (' + d.id.slice(0, 6) + ')' };
        }).filter(function (m) { return m.role === 'field' || m.role === 'supervisor'; });
      });
    },
    staffMembers: function () {
      if (api.mode !== 'firebase' || !manageJobs()) return denied();
      var version = sessionVersion, m = fb.m.fs, target = m.collection(fb.db, 'staff');
      if (supervisorOnly()) target = m.query(target, m.where('role', '==', 'field'), m.where('active', '==', true));
      return m.getDocsFromServer(target).then(function (snap) {
        if (version !== sessionVersion || !manageJobs()) throw new Error('Staff session changed.');
        return snap.docs.map(function (d) {
          var data = d.data();
          return { uid: d.id, role: data.role, active: data.active === true,
            name: typeof data.name === 'string' ? data.name : d.id };
        }).filter(function (m) { return m.active && (m.role === 'field' || (ownerOnly() && m.role === 'supervisor')); });
      });
    },
    assignJob: function (id, uids) {
      if (api.mode !== 'firebase' || !manageJobs() || !canUseRemoteJob(id)) return denied();
      if (!Array.isArray(uids) || uids.some(function (u) { return typeof u !== 'string' || !u; })) {
        return Promise.reject(new Error('Invalid staff assignment.'));
      }
      var unique = Array.from(new Set(uids)), version = sessionVersion, supervisor = supervisorOnly(), me = remoteUser();
      return api.staffMembers().then(function (staff) {
        if (version !== sessionVersion || !manageJobs() || !canUseRemoteJob(id)) throw new Error('Staff session changed.');
        function activeField(u) { return staff.some(function (m) { return m.uid === u && m.role === 'field'; }); }
        if (supervisor) {
          var old = api.job(id).assignedUids || [];
          if (old.length > 5 || old.some(function (u) { return u !== me && !activeField(u); })) {
            throw new Error('The owner must manage this job’s existing assignments.');
          }
          unique = [me].concat(unique.filter(function (u) { return u !== me; }));
          if (unique.length > 5 || unique.some(function (u) { return u !== me && !activeField(u); })) {
            throw new Error('Assign up to four active field staff alongside yourself.');
          }
        } else if (unique.some(function (u) { return !staff.some(function (member) { return member.uid === u; }); })) {
          throw new Error('Only active field staff or supervisors can be assigned.');
        }
        return remote.patchJob(id, { assignedUids: unique, updatedAt: now() });
      });
    },
    reviewCorrection: function (id, stepId, expected, decision, reason) {
      if (!api.user || api.user.role !== 'owner' || api.mode !== 'firebase') return denied();
      return remote.reviewCorrection(id, stepId, expected, decision, reason);
    },
    signOffJob: function (id, expected, reopen) {
      if (!api.user || api.user.role !== 'owner' || api.mode !== 'firebase') return denied();
      return remote.signOffJob(id, expected, reopen);
    },
    deleteJob: function (id) { return impl.deleteJob(id); },
    setStepState: function (jobId, stepId, st) { return !api.job(jobId) || api.job(jobId).status === 'done' ? denied() : impl.setStepState(jobId, stepId, st); },
    saveTemplate: function (t) { return impl.putTemplate(Object.assign({}, t, { updatedAt: now() })); },
    removeTemplateOverride: function (id) { return impl.deleteTemplate(id); },
    saveSettings: function (s) { return impl.putSettings(s); },

    // Save a photo or video on the device and queue the upload. Returns the localKey.
    addMedia: function (jobId, stepId, blob, type) {
      if (!api.job(jobId) || api.job(jobId).status === 'done' || !(api.job(jobId).steps || []).some(function(s) { return s.id === stepId; }) || (api.mode === 'firebase' && !canUseRemoteJob(jobId))) return denied();
      var key = uid('m');
      return mediaPut(key, { blob: blob, jobId: jobId, stepId: stepId, type: type, ownerUid: remoteUser(), uploaded: api.mode === 'local', at: now() })
        .then(function () { api.countPending(); setTimeout(api.flushUploads, 50); return key; });
    },
    mediaUrl: function (proof) {
      if (!proof || (api.mode === 'firebase' && !remoteUser())) return Promise.resolve(null);
      if (proof.url) {
        if (api.mode === 'firebase' && proof.path) {
          var parts = proof.path.split('/');
          if (parts.length !== 4 || parts[0] !== 'jobs' || !canUseRemoteJob(parts[1])) return Promise.resolve(null);
        }
        return Promise.resolve(proof.url);
      }
      if (!proof.localKey) return Promise.resolve(null);
      var existing = objectUrls[proof.localKey];
      if (existing && (api.mode === 'local' || canUseRemoteJob(existing.jobId))) return Promise.resolve(existing.url);
      var version = sessionVersion;
      return mediaGet(proof.localKey).then(function (rec) {
        if (!rec || version !== sessionVersion || (api.mode === 'firebase' &&
          (rec.ownerUid !== remoteUser() || !canUseRemoteJob(rec.jobId)))) return null;
        var url = URL.createObjectURL(rec.blob);
        objectUrls[proof.localKey] = { url: url, jobId: rec.jobId };
        return url;
      }).catch(function () { return null; });
    },
    // Authenticated blob download; no new public links. Local evidence stays session-scoped.
    mediaBlob: function(proof){
      if(!proof||(api.mode==='firebase'&&!remoteUser()))return Promise.resolve(null);
      var version=sessionVersion,uid=remoteUser();
      function same(){return version===sessionVersion&&(api.mode==='local'||remoteUser()===uid);}
      if(proof.path&&api.mode==='firebase'){
        var parts=proof.path.split('/');if(parts.length!==4||parts[0]!=='jobs'||!canUseRemoteJob(parts[1]))return Promise.resolve(null);
        return fb.m.st.getBlob(fb.m.st.ref(fb.storage,proof.path),300*1024*1024).then(function(b){return same()&&canUseRemoteJob(parts[1])?b:null;});
      }
      if(!proof.localKey)return Promise.resolve(null);
      return mediaGet(proof.localKey).then(function(rec){return rec&&same()&&(api.mode==='local'||(rec.ownerUid===uid&&canUseRemoteJob(rec.jobId)))?rec.blob:null;});
    },
    countPending: function () {
      var version = sessionVersion, userId = remoteUser();
      return mediaAll().then(function (all) {
        if (version !== sessionVersion) return;
        api.pending = all.filter(function (x) { return !x.rec.uploaded &&
          (api.mode === 'local' || (userId && x.rec.ownerUid === userId)); }).length;
        // Unattributed older evidence is retained, never silently uploaded under
        // another account. A trusted recovery process must associate it later.
        api.legacyPending = api.mode === 'firebase' && userId ?
          all.filter(function (x) { return !x.rec.uploaded && !x.rec.ownerUid; }).length : 0;
        emit();
      }).catch(function () {});
    },
    // Upload anything still on the phone, then write its URL into the job.
    flushUploads: function () {
      if (api.mode !== 'firebase' || uploading || !api.user || !navigator.onLine) return;
      uploading = true;
      var version = sessionVersion, userId = remoteUser();
      function sameSession() { return version === sessionVersion && remoteUser() === userId; }
      mediaAll().then(function (all) {
        var todo = all.filter(function (x) { return !x.rec.uploaded && x.rec.ownerUid === userId; });
        return todo.reduce(function (p, item) {
          return p.then(function () {
            if (!sameSession() || !canUseRemoteJob(item.rec.jobId)) return;
            var job = api.job(item.rec.jobId);
            var step = (job.state || {})[item.rec.stepId];
            if (!step || !(step.proofs || []).some(function (pf) { return pf.localKey === item.key; })) return;
            return remote.upload(item.key, item.rec).then(function (res) {
              if (!sameSession() || !canUseRemoteJob(item.rec.jobId)) return;
              var latest = api.job(item.rec.jobId);
              var st = clone((latest.state || {})[item.rec.stepId] || { proofs: [] });
              var matched = false;
              (st.proofs || []).forEach(function (pf) {
                if (pf.localKey === item.key) { pf.url = res.url; pf.path = res.path; matched = true; }
              });
              // Do not mark evidence uploaded unless a matching proof was linked.
              if (!matched) return;
              return api.setStepState(item.rec.jobId, item.rec.stepId, st).then(function () {
                item.rec.uploaded = true; return mediaPut(item.key, item.rec);
              });
            }).catch(function (e) { console.warn('upload failed, will retry', e); });
          });
        }, Promise.resolve());
      }).then(function () { uploading = false; api.countPending(); }, function () { uploading = false; });
    },
    exportAll: function () {
      if (!ownerOnly()) throw new Error('Only the owner may export company data.');
      return { exportedAt: new Date().toISOString(), jobs: cache.jobs, templates: cache.templates, settings: cache.settings };
    },
    importAll: function (data) {
      if (!ownerOnly()) return denied();
      // A generic backup must never overwrite a PM review or re-create signed jobs.
      if ((data.jobs || []).some(function(j) {
        var current = api.job(j.id);
        function protectedJob(x) { return x && (x.status === 'done' || 'qcReviews' in x || 'qcCloseout' in x || 'qcLastReviewId' in x); }
        return protectedJob(j) || protectedJob(current);
      })) return Promise.reject(Error('This backup contains reviewed or closed projects. A controlled restore is required to preserve QC sign-off history.'));
      var ps = [];
      (data.templates || []).forEach(function (t) { ps.push(impl.putTemplate(t)); });
      (data.jobs || []).forEach(function (j) { ps.push(impl.putJob(j)); });
      if (data.settings) ps.push(impl.putSettings(data.settings));
      return Promise.all(ps);
    }
  };

  // Inventory REST requests share verified membership, without exposing the
  // Firebase object or placing inventory documents in the persistent QC cache.
  api.inventorySession = function () {
    if (!fb || api.mode !== 'firebase' || !manageJobs() || !remoteUser() || !fb.auth.currentUser) return null;
    var uid = remoteUser(), version = sessionVersion, user = fb.auth.currentUser, role = api.user.role;
    function valid() { return version === sessionVersion && manageJobs() && remoteUser() === uid &&
      fb.auth.currentUser === user && user.uid === uid && api.user.role === role; }
    return { uid: uid, role: role, projectId: fb.conf.firebase.projectId, valid: valid, getToken: function () {
      if (!valid()) return denied(); return user.getIdToken();
    }};
  };

  // CRM requests use the existing verified staff session, but not the
  // persistent Firestore SDK cache used by the field QC workflow.
  if (root.IOCRMStore) api.crm = root.IOCRMStore.create({
    session: function () {
      if (!fb || api.mode !== 'firebase' || !ownerOnly() || !remoteUser() || !fb.auth.currentUser) return null;
      var uid = remoteUser(), version = sessionVersion, user = fb.auth.currentUser;
      function valid() { return version === sessionVersion && ownerOnly() && remoteUser() === uid && fb.auth.currentUser === user && user.uid === uid; }
      return { uid: uid, projectId: fb.conf.firebase.projectId, valid: valid, getToken: function () {
        if (!valid()) return denied();
        return user.getIdToken();
      }};
    },
    fetch: function (url, opts) { return root.fetch(url, opts); }
  });

  setInterval(function () { api.flushUploads(); }, 60 * 1000);
  root.IOStore = api;
})(window);



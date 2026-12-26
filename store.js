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
            if (u) {
              var owners = (conf.ownerEmails || []).map(function (e) { return e.toLowerCase(); });
              api.user = { email: u.email, uid: u.uid, role: owners.indexOf((u.email || '').toLowerCase()) !== -1 ? 'owner' : 'field' };
              remote.listen();
            } else { api.user = null; cache.jobs = []; cache.templates = []; }
            emit();
            if (first) { first = false; resolve(); }
          });
        });
      });
    },
    _unsub: [],
    stopListening: function () { remote._unsub.forEach(function (f) { f(); }); remote._unsub = []; },
    listen: function () {
      var m = fb.m.fs, db = fb.db;
      remote._unsub.push(m.onSnapshot(m.collection(db, 'jobs'), function (snap) {
        cache.jobs = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); })
          .sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
        emit(); api.flushUploads();
      }, function (e) { console.warn('jobs listener', e); }));
      remote._unsub.push(m.onSnapshot(m.collection(db, 'templates'), function (snap) {
        cache.templates = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
        emit();
      }, function (e) { console.warn('templates listener', e); }));
      remote._unsub.push(m.onSnapshot(m.doc(db, 'config', 'settings'), function (d) {
        cache.settings = Object.assign({}, DEFAULT_SETTINGS, d.exists() ? d.data() : {});
        emit();
      }, function (e) { console.warn('settings listener', e); }));
    },
    signIn: function (email, pass) { return fb.m.auth.signInWithEmailAndPassword(fb.auth, email, pass); },
    signOut: function () { return fb.m.auth.signOut(fb.auth); },
    resetPassword: function (email) { return fb.m.auth.sendPasswordResetEmail(fb.auth, email); },
    putJob: function (job) { var d = clone(job); delete d.id; return fb.m.fs.setDoc(fb.m.fs.doc(fb.db, 'jobs', job.id), d); },
    deleteJob: function (id) { return fb.m.fs.deleteDoc(fb.m.fs.doc(fb.db, 'jobs', id)); },
    setStepState: function (jobId, stepId, st) {
      var patch = {}; patch['state.' + stepId] = clone(st); patch.updatedAt = now();
      var job = api.job(jobId);
      if (job) { job.state = job.state || {}; job.state[stepId] = st; emit(); } // show it at once
      return fb.m.fs.updateDoc(fb.m.fs.doc(fb.db, 'jobs', jobId), patch);
    },
    putTemplate: function (t) { var d = clone(t); delete d.id; return fb.m.fs.setDoc(fb.m.fs.doc(fb.db, 'templates', t.id), d); },
    deleteTemplate: function (id) { return fb.m.fs.deleteDoc(fb.m.fs.doc(fb.db, 'templates', id)); },
    putSettings: function (s) { return fb.m.fs.setDoc(fb.m.fs.doc(fb.db, 'config', 'settings'), s, { merge: true }); },
    upload: function (key, rec) {
      var ext = rec.type === 'video' ? (rec.blob.type.indexOf('quicktime') !== -1 ? 'mov' : 'mp4') : 'jpg';
      var path = 'jobs/' + rec.jobId + '/' + rec.stepId + '/' + key + '.' + ext;
      var ref = fb.m.st.ref(fb.storage, path);
      return fb.m.st.uploadBytes(ref, rec.blob, { contentType: rec.blob.type || (rec.type === 'video' ? 'video/mp4' : 'image/jpeg') })
        .then(function () { return fb.m.st.getDownloadURL(ref); })
        .then(function (url) { return { url: url, path: path }; });
    }
  };

  // ── Public API ────────────────────────────────────────────────────────────
  var impl = local;
  var api = {
    mode: 'local',
    user: null,
    pending: 0,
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
    setLogin: function (role, email, pass) { return local.setLogin(role, email, pass); },
    resetPassword: function (email) { return api.mode === 'firebase' ? remote.resetPassword(email) : Promise.reject(new Error('Ask the owner to reset it in Settings')); },
    jobs: function () { return cache.jobs; },
    job: function (id) { return cache.jobs.filter(function (j) { return j.id === id; })[0] || null; },
    templateOverrides: function () { return cache.templates; },
    settings: function () { return cache.settings; },
    newId: uid,
    createJob: function (job) {
      job = Object.assign({ id: uid('j'), status: 'active', state: {}, createdAt: now() }, job, { updatedAt: now() });
      return impl.putJob(job).then(function () { return job; });
    },
    updateJob: function (id, fields) {
      var job = api.job(id); if (!job) return Promise.reject(new Error('Job not found'));
      var next = Object.assign({}, job, fields, { updatedAt: now() });
      return impl.putJob(next);
    },
    deleteJob: function (id) { return impl.deleteJob(id); },
    setStepState: function (jobId, stepId, st) { return impl.setStepState(jobId, stepId, st); },
    saveTemplate: function (t) { return impl.putTemplate(Object.assign({}, t, { updatedAt: now() })); },
    removeTemplateOverride: function (id) { return impl.deleteTemplate(id); },
    saveSettings: function (s) { return impl.putSettings(s); },

    // Save a photo or video on the device and queue the upload. Returns the localKey.
    addMedia: function (jobId, stepId, blob, type) {
      var key = uid('m');
      return mediaPut(key, { blob: blob, jobId: jobId, stepId: stepId, type: type, uploaded: api.mode === 'local', at: now() })
        .then(function () { api.countPending(); setTimeout(api.flushUploads, 50); return key; });
    },
    mediaUrl: function (proof) {
      if (!proof) return Promise.resolve(null);
      if (proof.url) return Promise.resolve(proof.url);
      if (!proof.localKey) return Promise.resolve(null);
      if (objectUrls[proof.localKey]) return Promise.resolve(objectUrls[proof.localKey]);
      return mediaGet(proof.localKey).then(function (rec) {
        if (!rec) return null;
        objectUrls[proof.localKey] = URL.createObjectURL(rec.blob);
        return objectUrls[proof.localKey];
      }).catch(function () { return null; });
    },
    countPending: function () {
      return mediaAll().then(function (all) {
        api.pending = all.filter(function (x) { return !x.rec.uploaded; }).length;
        emit();
      }).catch(function () {});
    },
    // Upload anything still on the phone, then write its URL into the job.
    flushUploads: function () {
      if (api.mode !== 'firebase' || uploading || !api.user || !navigator.onLine) return;
      uploading = true;
      mediaAll().then(function (all) {
        var todo = all.filter(function (x) { return !x.rec.uploaded; });
        return todo.reduce(function (p, item) {
          return p.then(function () {
            return remote.upload(item.key, item.rec).then(function (res) {
              var job = api.job(item.rec.jobId);
              if (job) {
                var st = clone((job.state || {})[item.rec.stepId] || { proofs: [] });
                (st.proofs || []).forEach(function (pf) { if (pf.localKey === item.key) { pf.url = res.url; pf.path = res.path; } });
                return api.setStepState(item.rec.jobId, item.rec.stepId, st).then(function () {
                  item.rec.uploaded = true; return mediaPut(item.key, item.rec);
                });
              }
              item.rec.uploaded = true; return mediaPut(item.key, item.rec);
            }).catch(function (e) { console.warn('upload failed, will retry', e); });
          });
        }, Promise.resolve());
      }).then(function () { uploading = false; api.countPending(); }, function () { uploading = false; });
    },
    exportAll: function () {
      return { exportedAt: new Date().toISOString(), jobs: cache.jobs, templates: cache.templates, settings: cache.settings };
    },
    importAll: function (data) {
      var ps = [];
      (data.templates || []).forEach(function (t) { ps.push(impl.putTemplate(t)); });
      (data.jobs || []).forEach(function (j) { ps.push(impl.putJob(j)); });
      if (data.settings) ps.push(impl.putSettings(data.settings));
      return Promise.all(ps);
    }
  };

  setInterval(function () { api.flushUploads(); }, 60 * 1000);
  root.IOStore = api;
})(window);

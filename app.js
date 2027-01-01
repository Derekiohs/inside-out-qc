/* Inside Out — app: start-up, sign-in, bottom navigation, tap handling. */
(function (root) {
  'use strict';
  var IO = root.IO, esc = IO.esc;

  var NAV = {
    field: [
      { view: 'today', icon: '&#9745;', label: 'Today' },
      { view: 'calendar', icon: '&#128197;', label: 'Week' },
      { view: 'jobs', icon: '&#128203;', label: 'Jobs' },
      { view: 'settings', icon: '&#9881;', label: 'Settings' }
    ],
    owner: [
      { view: 'overview', icon: '&#8962;', label: 'Overview', badge: function () { return root.IOPush?.unread?.()||0; } },
      { view: 'crm', icon: '&#128196;', label: 'CRM' },
      { view: 'flags', icon: '&#9873;', label: 'Flags', badge: function () { return IOJobs.flags(IOStore.jobs(), Date.now()).length; } },
      { view: 'jobs', icon: '&#128203;', label: 'Jobs' },
      { view: 'team', icon: '&#128101;', label: 'Team' },
      { view: 'calendar', icon: '&#128197;', label: 'Calendar' },
      { view: 'templates', icon: '&#9776;', label: 'Templates' },
      { view: 'inventory', label: 'Inventory' },
      { view: 'settings', icon: '&#9881;', label: 'Settings' }
    ]
  };
  NAV.supervisor = NAV.field.concat([{ view:'inventory', label:'Inventory' }]);

  // Four spacious owner destinations on phones; the remaining destinations
  // share one disclosure. Desktop keeps every destination directly visible.
  var SECONDARY = ['calendar', 'flags', 'team', 'inventory', 'templates', 'settings'];
  var SUPERVISOR_SECONDARY = ['inventory', 'settings'];
  var ICONS = {
    overview:'<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',
    crm:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M5.5 16a3.5 3.5 0 0 1 7 0M15 9h3m-3 4h3"/>',
    jobs:'<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M9 6V3h6v3M3 12h18m-11 0v2h4v-2"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h2m4 0h2m4 0h1"/>',
    flags:'<path d="M5 21V4m0 1c5-4 9 4 14 0v11c-5 4-9-4-14 0"/>',
    team:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-15a3 3 0 0 1 0 6m1 4a5 5 0 0 1 3 5"/>',
    templates:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h6"/>',
    inventory:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M8 5V3h8v2m-7 9h6m-3 0v3"/>',
    settings:'<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="17" r="2" fill="currentColor"/>',
    today:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',
    more:'<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>'
  };
  function navIcon(name) {
    return '<span class="ni" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg></span>';
  }
  function badge(n) {
    return n ? '<span class="badge">' + (n > 99 ? '99+' : n) + '</span>' : '';
  }
  var menuOpen = false;
  function setMenu(open, restoreFocus) {
    var nav = document.getElementById('nav'), trigger = nav.querySelector?.('[data-action="nav-more"]');
    menuOpen = !!open && !!trigger;
    nav.classList?.toggle('menu-open', menuOpen);
    if (trigger) {
      trigger.setAttribute('aria-expanded', String(menuOpen));
      if (restoreFocus) trigger.focus();
    }
  }
  IO.renderNav = function () {
    var nav = document.getElementById('nav'), role = IO.role();
    document.getElementById('app').classList.toggle('signed-in', !!role);
    document.getElementById('view').dataset.screen = IO.state.view || '';
    if (!role) { setMenu(false); nav.hidden = true; return; }
    var cur = (IO.views[IO.state.view] || {}).nav;
    if (!cur && IO.state.stack.length) cur = (IO.views[IO.state.stack[0].view] || {}).nav;
    nav.hidden = false;
    var items = (NAV[role] || (role === 'supervisor' ? NAV.field : [])).filter(function(n) {
      return (n.view !== 'crm' || (IOStore.mode === 'firebase' && IOStore.crm)) && (n.view !== 'inventory' || (IOStore.mode === 'firebase' && IOStore.inventory));
    }).map(function(n) { return Object.assign({}, n, {count:n.badge ? n.badge() : 0}); });
    function button(n) {
      return '<button class="' + (cur === n.view ? 'active' : '') + '"' + (cur === n.view ? ' aria-current="page"' : '') + ' data-action="nav" data-view="' + n.view + '">' +
        navIcon(n.view) + '<span class="nav-label">' + n.label + '</span>' + badge(n.count) + '</button>';
    }
    var hasInventory=items.some(function(n){return n.view==='inventory';});
    var secondaryKeys=role==='owner'?SECONDARY:role==='supervisor'&&hasInventory?SUPERVISOR_SECONDARY:[];
    var primary = items.filter(function(n){return !secondaryKeys.includes(n.view);});
    var secondary = secondaryKeys.map(function(v){return items.find(function(n){return n.view === v;});}).filter(Boolean);
    var activeMore = secondary.some(function(n){return n.view === cur;});
    var more = secondary.length ? '<button class="nav-more' + (activeMore ? ' active' : '') + '" data-action="nav-more" aria-expanded="false" aria-controls="nav-overflow">' +
      navIcon('more') + '<span class="nav-label">More</span>' + badge(secondary.reduce(function(sum,n){return sum+n.count;},0)) + '</button>' +
      '<div id="nav-overflow" class="nav-overflow" role="group" aria-label="More navigation">' + secondary.map(button).join('') + '</div>' : '';
    var html = '<div class="nav-brand"><img src="iohs-horizontal.webp" alt="Inside Out Home Solutions"/><span>Quality control</span></div><div class="nav-inner">' + primary.map(button).join('') + more + '</div>';
    // Background sync should not close the disclosure or steal a focused control.
    if (nav._ioNavHtml !== html) {
      var focused = document.activeElement, focusView = focused?.getAttribute('data-view'), focusMore = focused?.getAttribute('data-action') === 'nav-more';
      var restore = focused && nav.contains?.(focused);
      nav.innerHTML = html; nav._ioNavHtml = html;
      if (restore) {
        var next = nav.querySelector(focusMore ? '[data-action="nav-more"]' : '[data-view="' + focusView + '"]');
        if (next) next.focus({preventScroll:true});
      }
    }
    setMenu((role === 'owner' || role === 'supervisor') && menuOpen);
    var sync = document.getElementById('sync');
    sync.className = 'sync' + (IOStore.pending || !navigator.onLine ? ' warn' : '');
    sync.textContent = !navigator.onLine ? 'Offline' : IOStore.pending ? IOStore.pending + ' uploading' : IOStore.mode === 'firebase' ? 'Synced' : 'Local';
  };
  IO.actions['nav-more'] = function () { setMenu(!menuOpen); };
  IO.actions.nav = function (el) {
    var fromMore = menuOpen && !!el.closest('#nav-overflow');
    setMenu(false);
    var destination=el.getAttribute('data-view');
    if(destination==='inventory')root.IOInventoryUI?.enter();
    IO.go(destination, {}, { root: true });
    if (fromMore) document.getElementById('view').focus({preventScroll:true});
  };
  document.addEventListener('keydown', function(e) {
    if (menuOpen && e.key === 'Escape') { e.preventDefault(); setMenu(false, true); }
  });
  if (window.matchMedia) {
    var desktopNav = window.matchMedia('(min-width:960px)');
    desktopNav.addEventListener?.('change', function() { setMenu(false); });
  }
  IO.actions.back = function () { IO.back(); };

  // ── Sign-in ───────────────────────────────────────────────────────────────
  var HERO = '<div class="signin-hero"><img src="iohs-horizontal.webp" alt="Inside Out Home Solutions"/>' +
    '<div class="tag">Turning Dreams into Reality</div><div class="app">Quality control</div></div>';

  IO.views.signin = {
    form: true, title: 'Inside Out',
    render: function () {
      if (IOStore.needsSetup()) {
        return '<div class="signin">' + HERO + '<div class="card"><b>Set up the owner login</b>' +
          '<div class="small muted">First time on this device. You can add the field lead\'s login in Settings after.</div>' +
          '<label class="f" for="su-email">Owner email</label><input class="input" id="su-email" type="email" autocomplete="username"/>' +
          '<label class="f" for="su-pass">Password</label><input class="input" id="su-pass" type="password" autocomplete="new-password"/>' +
          '<label class="f" for="su-pass2">Password again</label><input class="input" id="su-pass2" type="password" autocomplete="new-password"/>' +
          '<button class="btn primary big block" style="margin-top:16px" data-action="do-setup">Create login</button></div></div>';
      }
      return '<div class="signin">' + HERO + '<form class="card" id="si-form" onsubmit="return false">' +
        '<label class="f" for="si-email" style="margin-top:0">Email</label><input class="input" id="si-email" type="email" autocomplete="username" autocapitalize="off"/>' +
        '<label class="f" for="si-pass">Password</label><input class="input" id="si-pass" type="password" autocomplete="current-password"/>' +
        '<button type="submit" class="btn primary big block" style="margin-top:16px" id="si-submit" data-action="do-signin">Log in</button><p id="si-status" class="small muted" role="status" aria-live="polite"></p>' +
        '<div style="text-align:center;margin-top:12px"><a href="#" class="small" data-action="forgot">Forgot password?</a></div></form></div>';
    }
  };
  IO.actions['do-setup'] = function (el) {
    var e = document.getElementById('su-email').value, p1 = document.getElementById('su-pass').value, p2 = document.getElementById('su-pass2').value;
    if (p1 !== p2) { IO.toast('The two passwords don\'t match', true); return; }
    el.disabled = true;
    IOStore.setLogin('owner', e, p1).then(function () { return IOStore.signIn(e, p1); })
      .then(function () { IO.toast('Owner login created'); }, function (err) { el.disabled = false; IO.fail(err); });
  };
  function loginMessage(error) {
    var code = error && error.code || '';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found' || code === 'auth/invalid-email') return 'Login failed: check the email and password.';
    if (code === 'auth/too-many-requests') return 'Too many login attempts. Wait a few minutes before retrying.';
    if (code === 'auth/network-request-failed' || code === 'unavailable' || code === 'deadline-exceeded') return 'Unable to reach the sign-in service. Check your connection and try again.';
    if (code === 'auth/user-disabled') return 'This login is disabled. Contact your IOHS administrator.';
    if (code === 'permission-denied' || IOStore.accessError) return 'Your staff access could not be verified. Contact your IOHS administrator.';
    return 'Unable to sign in. Try again or contact your IOHS administrator.';
  }
  function showLoginError(message) {
    var status = document.getElementById('si-status'), button = document.getElementById('si-submit');
    if (status) status.textContent = message;
    if (button) button.disabled = false;
    IO.toast(message, true);
  }
  IO.actions['do-signin'] = function (el) {
    var email = document.getElementById('si-email').value.trim(), pass = document.getElementById('si-pass').value;
    if (!email || !pass) { IO.toast('Enter your email and password', true); return; }
    el.disabled = true;
    var status = document.getElementById('si-status');
    if (status) status.textContent = 'Signing in…';
    IOStore.signIn(email, pass).then(function () { if (!IO.role()) { el.disabled = false; if (status && !IOStore.accessError) status.textContent = 'Verifying staff access…'; } },
      function (e) { el.disabled = false; console.warn(e); showLoginError(loginMessage(e)); });
  };
  IO.actions.forgot = function () {
    var email = (document.getElementById('si-email') || {}).value || '';
    if (IOStore.mode !== 'firebase') { IO.toast('Ask the owner to set a new password in Settings', true); return; }
    if (!email) { IO.toast('Type your email first, then tap Forgot password', true); return; }
    IOStore.resetPassword(email.trim()).then(function () { IO.toast('Password reset email sent'); }, IO.fail);
  };

  IO.boot = function () {
    IO.state.stack = [];
    IO.calMove = null;
    var role = IO.role();
    if (!role) { IO.state.view = 'signin'; IO.state.params = {}; IO.render(true); IO.renderNav(); return; }
    IO.go(role === 'owner' ? 'overview' : 'today', {}, { root: true });
  };

  // ── Tap and change handling (one listener for the whole app) ──────────────
  document.addEventListener('click', function (e) {
    if (menuOpen && !e.target.closest('#nav')) setMenu(false);
    var el = e.target.closest('[data-action]');
    if (!el) {
      if (e.target.id === 'sheet') IO.closeSheet(); // tap outside the sheet
      return;
    }
    var fn = IO.actions[el.getAttribute('data-action')];
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') { if (el.tagName === 'A') e.preventDefault(); return; }
    if (typeof fn !== 'function') return;
    // One short, consistent press indicator for every enabled delegated action.
    el.classList.add('io-action-pressed');
    clearTimeout(el._ioPressTimer);
    el._ioPressTimer = setTimeout(function () { el.classList.remove('io-action-pressed'); }, 240);
    if (el.tagName === 'A') e.preventDefault();
    e.stopPropagation();
    // Leaving a step sheet for another screen: close it first
    if (el.closest('#sheet') && /^(open-job|nav)$/.test(el.getAttribute('data-action'))) IO.closeSheet();
    try {
      var result = fn(el, e);
      if (result && typeof result.then === 'function') Promise.resolve(result).catch(IO.fail);
    } catch (err) { IO.fail(err); }
  });
  document.addEventListener('change', function (e) {
    var el = e.target.closest('[data-change]');
    if (el && IO.changes && IO.changes[el.getAttribute('data-change')]) IO.changes[el.getAttribute('data-change')](el, e);
  });
  window.addEventListener('online', function () { IO.renderNav(); });
  window.addEventListener('offline', function () { IO.renderNav(); });

  // ── Start ─────────────────────────────────────────────────────────────────
  var lastRole = null, lastAccessError = null;
  IOStore.onChange(function () {
    var role = IO.role();
    var roleChanged = role !== lastRole;
    if (roleChanged) { lastRole = role; if (IO.state.view) IO.boot(); }
    if (!role && IOStore.accessError && IOStore.accessError !== lastAccessError) {
      lastAccessError = IOStore.accessError;
      showLoginError(loginMessage());
    } else if (role || !IOStore.accessError) { lastAccessError = null; }
    if (roleChanged) return;
    IO.render(false);
    IO.renderNav();
  });
  IOStore.init().then(function () { lastRole = IO.role(); IO.boot(); }, function (e) {
    console.error(e);
    document.getElementById('view').innerHTML = '<div class="empty">Could not start: ' + esc(e.message || e) + '</div>';
  });
  // Keep countdowns and "today" fresh
  setInterval(function () { if (document.visibilityState === 'visible') IO.render(false); }, 60 * 1000);

  // Check the installed shell when the home-screen app returns to the foreground.
  // Never reload automatically: unsaved form changes and pending uploads are protected.
  var registration=null, lastCheck=0, checking=null, hadController=false;
  function showUpdate(){var bar=document.getElementById('app-update');if(bar)bar.hidden=false;}
  function checkUpdate(force){
    if(!registration||!navigator.onLine)return Promise.resolve(false);
    if(checking)return checking;
    if(!force&&Date.now()-lastCheck<60000)return Promise.resolve(false);
    lastCheck=Date.now();
    checking=registration.update().then(function(){if(registration.waiting)showUpdate();return true;}).finally(function(){checking=null;});
    return checking;
  }
  IO.actions['app-check-update']=function(el){
    if(!navigator.onLine){IO.toast('Connect to the internet to check for updates.',true);return;}
    el.disabled=true;
    return checkUpdate(true).then(function(checked){showUpdate();IO.toast(checked?'Update check complete. Save your work, then tap Refresh app.':'Save your work, then tap Refresh app to reload the latest version.');},function(){IO.toast('Could not check for updates. Please try again.',true);}).finally(function(){el.disabled=false;});
  };
  IO.actions['app-reload']=function(){
    if(!navigator.onLine){IO.toast('Connect to the internet before refreshing.',true);return;}
    if(root.IOInventoryUI?.saving()){IO.toast('Wait for the inventory save to finish before refreshing.',true);return;}
    if(IOStore.pending||IOStore.legacyPending){IO.toast('Wait until pending uploads have finished before refreshing.',true);return;}
    var sheet=document.getElementById('sheet');
    if(sheet&&!sheet.hidden){IO.toast('Close the open panel and save any changes first.',true);return;}
    if(!root.confirm('Refresh the app? Ensure all open forms and changes are saved.'))return;
    root.location.reload();
  };
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    hadController=!!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange',function(){if(hadController)showUpdate();hadController=true;});
    navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(function(reg){
      registration=reg;
      if(reg.waiting&&hadController)showUpdate();
      return checkUpdate(true);
    }).catch(function(){});
    document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')checkUpdate(false).catch(function(){});});
    root.addEventListener('pageshow',function(){checkUpdate(false).catch(function(){});});
    root.addEventListener('online',function(){checkUpdate(false).catch(function(){});});
  }
})(window);





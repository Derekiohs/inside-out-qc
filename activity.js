/* Inside Out QC — activity: foreground-only, server-measured staff sessions.
   No keystrokes, GPS, screenshots or device browsing history are collected. */
(function(root){
  'use strict';
  var IO=root.IO, esc=IO.esc, SDK='https://www.gstatic.com/firebasejs/10.12.0/';
  var idleMs=5*60*1000, beatMs=30*1000, staleMs=90*1000;
  var sdk=null, loading=null, userKey='', generation=0, currentRole=null, clientId=null;
  var lastInput=0, lastPulse=0, active=false, sending=false, queuedStop=null, timer=null, signingOut=false;
  var subscriptions=[], people=[], daily=[], events=[], eventSeen=new Set(), eventInitial=false, problem='';
  var dayFmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
  function dayKey(ms){var p={};dayFmt.formatToParts(new Date(ms)).forEach(function(x){p[x.type]=x.value;});return p.year+'-'+p.month+'-'+p.day;}
  function duration(ms){var min=Math.floor(Math.max(0,Number(ms)||0)/60000);return Math.floor(min/60)+'h '+(min%60)+'m';}
  function at(ms){return ms?new Date(ms).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—';}
  function openSdk(){
    if(sdk)return Promise.resolve(sdk);
    if(!loading)loading=Promise.all([import(SDK+'firebase-app.js'),import(SDK+'firebase-firestore.js'),import(SDK+'firebase-functions.js')])
      .then(function(m){var app=m[0].getApp();sdk={app:app,fs:m[1],db:m[1].getFirestore(app),fn:m[2],functions:m[2].getFunctions(app,'us-central1')};return sdk;})
      .catch(function(e){loading=null;throw e;});
    return loading;
  }
  function call(name,data){return openSdk().then(function(s){return s.fn.httpsCallable(s.functions,name)(data||{});}).then(function(x){return x.data;});}
  function draw(){if(IO.role()==='owner'&&IO.state&&(IO.state.view==='feed'||IO.state.view==='activity'))IO.render(false);}
  function resetData(){subscriptions.forEach(function(f){f();});subscriptions=[];people=[];daily=[];events=[];eventSeen=new Set();eventInitial=false;problem='';}
  function trackedRole(r){return r==='field'||r==='supervisor';}
  function fieldEligible(){return !signingOut&&trackedRole(currentRole)&&IOStore.mode==='firebase'&&IOStore.user&&trackedRole(IOStore.user.role)&&document.visibilityState==='visible'&&navigator.onLine&&Date.now()-lastInput<idleMs;}
  function recordError(e){problem=(e&&e.message)||'Activity service unavailable';draw();}
  function pulse(force){
    if(!fieldEligible()||sending||queuedStop||(!force&&Date.now()-lastPulse<beatMs))return;
    var version=generation,id=clientId;sending=true;lastPulse=Date.now();
    call('activityPulse',{clientId:id}).then(function(r){if(version===generation){active=!!r.active;problem='';}},recordError)
      .finally(function(){sending=false;if(queuedStop){var reason=queuedStop;queuedStop=null;stop(reason);}else if(version===generation&&!fieldEligible())stop('hidden');});
  }
  function stop(reason){
    if(!trackedRole(currentRole)||!clientId)return Promise.resolve();
    if(sending){queuedStop=reason;return Promise.resolve();}
    if(!active)return Promise.resolve();
    active=false;lastPulse=0;
    if(!navigator.onLine)return Promise.resolve(); // server expires stale heartbeat
    var version=generation,id=clientId;sending=true;
    return call('activityStop',{clientId:id,reason:reason}).catch(recordError).finally(function(){
      sending=false;
      if(version===generation&&fieldEligible()&&!queuedStop&&reason!=='logout'&&reason!=='closed')pulse(true);
      queuedStop=null;
    });
  }
  function input(){if(trackedRole(currentRole)&&document.visibilityState==='visible'){lastInput=Date.now();if(!active)pulse(true);}}
  function tick(){
    if(trackedRole(currentRole)){
      if(fieldEligible())pulse(false);else if(active)stop(document.visibilityState==='visible'?'idle':'hidden');
    }
    if(currentRole==='owner'){
      // Re-query the day at the Katy midnight boundary.
      if(dayKey(Date.now())!==watchedDay)watchOwner(generation);
      else draw();
    }
  }
  var watchedDay='';
  function watchOwner(version){
    resetData();watchedDay=dayKey(Date.now());
    openSdk().then(function(s){
      if(version!==generation||currentRole!=='owner')return;
      var fs=s.fs,db=s.db;
      function sub(query,cb){subscriptions.push(fs.onSnapshot(query,{includeMetadataChanges:true},function(snap){
        if(version!==generation||currentRole!=='owner'||snap.metadata.fromCache)return;
        cb(snap.docs.map(function(d){return Object.assign({id:d.id},d.data());}));draw();
      },recordError));}
      sub(fs.collection(db,'activity'),function(rows){people=rows;problem='';});
      sub(fs.query(fs.collection(db,'activityDaily'),fs.where('day','==',watchedDay)),function(rows){daily=rows;});
      sub(fs.query(fs.collection(db,'activityEvents'),fs.orderBy('at','desc'),fs.limit(30)),function(rows){
        var fresh=rows.filter(function(r){return !eventSeen.has(r.id);});
        rows.forEach(function(r){eventSeen.add(r.id);});
        if(eventSeen.size>500)eventSeen=new Set(rows.map(function(r){return r.id;}));
        if(eventInitial&&document.visibilityState==='visible'&&fresh.length){
          IO.toast(fresh.length===1?fresh[0].text:(fresh.length+' new employee activity updates'));
        }
        eventInitial=true;events=rows;
      });
    }).catch(recordError);
  }
  function syncUser(){
    var u=IOStore.user,key=IOStore.mode==='firebase'&&u&&u.uid?u.uid+':'+u.role:'';
    if(key===userKey)return;
    generation++;userKey=key;currentRole=key?u.role:null;signingOut=false;active=false;queuedStop=null;lastPulse=0;lastInput=Date.now();
    resetData();
    if(trackedRole(currentRole)){
      clientId=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():('tab_'+Date.now()+'_'+Math.random().toString(36).slice(2));
      pulse(true);
    }else if(currentRole==='owner'){clientId=null;watchOwner(generation);}
    else{clientId=null;}
  }
  function currentUsers(){return people.filter(function(p){return p.active&&Date.now()-p.lastSeenAt<staleMs;});}
  function card(){
    if(IOStore.mode!=='firebase')return '';
    var online=currentUsers(),total=daily.reduce(function(n,d){return n+(Number(d.activeMs)||0);},0);
    return '<div class="card"><div class="spread"><b>Employee activity</b><span class="pill '+(online.length?'done':'')+'">'+online.length+' active</span></div>'+
      '<p class="small muted" style="margin:8px 0">Today: '+esc(duration(total))+' recorded app activity (Katy time).</p>'+
      (problem?'<p class="small muted">'+esc(problem)+'</p>':'')+
      '<button class="btn navy block" data-action="activity-open">View employee activity</button></div>';
  }
  function activityHtml(){
    var byUid=new Map(daily.map(function(d){return [d.uid,d];})),online=new Set(currentUsers().map(function(p){return p.uid;}));
    return '<div class="card"><b>Employee activity</b><p class="small muted">Foreground activity only, not verified hours worked. Idle after 5 minutes; an interrupted session expires about 90 seconds after its last heartbeat. Disconnected gaps cannot be measured reliably; small gaps may be estimated.</p>'+
      (problem?'<p class="small muted" role="status">'+esc(problem)+'</p>':'')+
      '<button class="btn primary block" data-action="activity-push-enable">Enable phone push alerts</button>'+
      '<button class="btn block" style="margin-top:8px" data-action="activity-push-disable">Disable push on this device</button>'+
      '<p class="tiny">SMS + daily and weekly reports are configured by the Firebase administrator.</p></div>'+
      (people.length?people.map(function(p){var day=byUid.get(p.uid),isOnline=online.has(p.uid);return '<div class="card"><div class="spread"><b>'+esc(p.name||'Field employee')+'</b><span class="pill '+(isOnline?'done':'')+'">'+(isOnline?'Active':'Not active')+'</span></div>'+
        '<dl class="kv"><dt>Session started</dt><dd>'+esc(at(p.startedAt))+'</dd><dt>Last heartbeat</dt><dd>'+esc(at(p.lastSeenAt))+'</dd><dt>Session activity</dt><dd>'+esc(duration(p.activeMs))+'</dd><dt>Today</dt><dd>'+esc(duration(day&&day.activeMs))+'</dd></dl></div>';}).join(''):'<div class="card small muted">No recorded employee activity yet.</div>')+
      '<h3>Activity and reports</h3>'+(events.length?events.map(function(e){return '<div class="card"><div class="tiny">'+esc(at(e.at))+'</div><div>'+esc(e.text||e.type)+'</div></div>';}).join(''):'<div class="empty">No activity alerts yet.</div>');
  }
  IO.views.activity={title:'Employee activity',nav:'feed',render:function(){return IO.role()==='owner'?activityHtml():'<div class="empty">Not authorized.</div>';}};
  IO.actions['activity-open']=function(){if(IO.role()==='owner')IO.go('activity',{});};
  var origFeed=IO.views.feed.render;
  IO.views.feed.render=function(p){return (IO.role()==='owner'?card():'')+origFeed.call(this,p);};
  var origToday=IO.views.today.render;
  IO.views.today.render=function(p){return (IOStore.mode==='firebase'?'<div class="card small muted"><b>Activity tracking:</b> IOHS records when this app is visible and recently used, and approximate session duration. No keystroke content or background location is recorded.</div>':'')+origToday.call(this,p);};
  function pushKey(){return 'io_activity_push_'+(IOStore.user&&IOStore.user.uid||'');}
  function getSavedToken(){try{return localStorage.getItem(pushKey());}catch(e){return null;}}
  function saveToken(t){try{if(t)localStorage.setItem(pushKey(),t);else localStorage.removeItem(pushKey());}catch(e){}}
  IO.actions['activity-push-enable']=function(el){
    if(IO.role()!=='owner'||typeof Notification==='undefined'||!('serviceWorker' in navigator))return IO.toast('Phone push is not supported on this device; install the app if required.',true);
    el.disabled=true;
    // Request directly from the user gesture (required by browsers).
    Notification.requestPermission().then(function(permission){
      if(permission!=='granted')throw new Error('Notification permission was not granted.');
      return Promise.all([openSdk(),import(SDK+'firebase-messaging.js'),call('activityPushConfig'),navigator.serviceWorker.ready]);
    }).then(function(m){
      return m[1].isSupported().then(function(ok){
        if(!ok)throw new Error('Web push is not supported on this device.');
        return m[1].getToken(m[1].getMessaging(m[0].app),{vapidKey:m[2].vapidKey,serviceWorkerRegistration:m[3]});
      });
    }).then(function(token){
      if(!token)throw new Error('Unable to register phone push.');
      var previous=getSavedToken();
      return call('activityRegisterPush',{token:token}).then(function(){
        saveToken(token);
        if(previous&&previous!==token)return call('activityRemovePush',{token:previous});
      });
    }).then(function(){IO.toast('Push notifications enabled on this device.');},function(e){IO.fail(e);}).finally(function(){el.disabled=false;});
  };
  function disablePush(){
    var token=getSavedToken();
    if(!token)return Promise.resolve();
    // Remove the local browser subscription even if the server cannot be reached.
    var local=navigator.serviceWorker.ready.then(function(reg){return reg.pushManager.getSubscription();}).then(function(sub){return sub?sub.unsubscribe():true;});
    var remote=call('activityRemovePush',{token:token});
    return Promise.allSettled([local,remote]).then(function(results){
      if(results[0].status==='fulfilled'||results[1].status==='fulfilled'){saveToken(null);return;}
      throw new Error('Could not disable push. Check connectivity and try again.');
    });
  }
  IO.actions['activity-push-disable']=function(el){if(IO.role()!=='owner')return;el.disabled=true;disablePush().then(function(){IO.toast('Push notifications disabled on this device.');},IO.fail).finally(function(){el.disabled=false;});};
  var origSignOut=IO.actions['sign-out'];
  IO.actions['sign-out']=function(){
    signingOut=true;
    var cleanup=trackedRole(currentRole)?stop('logout'):currentRole==='owner'?disablePush():Promise.resolve();
    Promise.race([cleanup.catch(function(){}),new Promise(function(r){setTimeout(r,1800);})]).then(function(){origSignOut();});
  };
  document.addEventListener('pointerdown',input,{passive:true});
  document.addEventListener('keydown',input,{passive:true});
  document.addEventListener('touchstart',input,{passive:true});
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'){if(trackedRole(currentRole)){lastInput=Date.now();pulse(true);}}else stop('hidden');});
  window.addEventListener('pagehide',function(){stop('closed');});
  window.addEventListener('online',function(){if(fieldEligible())pulse(true);});
  window.addEventListener('offline',function(){if(trackedRole(currentRole))active=false;});
  IOStore.onChange(syncUser);
  timer=setInterval(tick,5000);
})(window);

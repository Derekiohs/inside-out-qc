/* Phase 1: opt-in rollout of disclosed foreground app activity.
   Never touches auth, sign-in, sign-out, media, project writes, or push/SMS. */
(function(root){
  'use strict';
  var IO=root.IO, esc=IO.esc, enabled=!!(root.IO_CONFIG&&root.IO_CONFIG.activityTrackingEnabled===true);
  var api=root.IOActivity={enabled:enabled,memberHtml:function(){return '';},reportHtml:function(){return '';},watchTeam:function(){},refreshTeam:function(){}};
  if(!enabled)return; // no network imports, listeners or timers during disabled rollout

  var SDK='https://www.gstatic.com/firebasejs/10.12.0/', IDLE=300000, BEAT=180000, STALE=240000;
  var sdk=null, loading=null, ctx=null, ownerWatch=null, presence=new Map(), daily=new Map();
  var readyPeople=false, readyDaily=false, error=false, lastDraw=0, weekly=null;
  var dayFmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
  function dayKey(ms){var p={};dayFmt.formatToParts(new Date(ms)).forEach(function(x){p[x.type]=x.value;});return p.year+'-'+p.month+'-'+p.day;}
  function duration(ms){var min=Math.floor(Math.max(0,Number(ms)||0)/60000);return Math.floor(min/60)+'h '+min%60+'m';}
  function time(ms){return ms?new Date(ms).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—';}
  function user(){return IOStore.mode==='firebase'&&IOStore.user&&IOStore.user.uid?IOStore.user:null;}
  function tracked(u){return u&&(u.role==='field'||u.role==='supervisor');}
  function matches(c){var u=user();return !!(c&&ctx===c&&u&&u.uid===c.uid&&u.role===c.role);}
  function owner(){var u=user();return !!(u&&u.role==='owner');}
  function teamVisible(){return owner()&&IO.state.view==='team'&&document.visibilityState==='visible';}
  function drawTeam(){if(teamVisible()){lastDraw=Date.now();IO.render(false);}}
  function openSdk(){
    if(sdk)return Promise.resolve(sdk);
    if(!loading)loading=Promise.all([import(SDK+'firebase-app.js'),import(SDK+'firebase-firestore.js')]).then(function(m){
      var app=m[0].getApp();sdk={fs:m[1],db:m[1].getFirestore(app)};return sdk;
    }).catch(function(e){loading=null;throw e;});
    return loading;
  }
  function call(c,name,data){
    return openSdk().then(function(s){
      if(!matches(c))throw new Error('Session changed');
      // No public callable endpoint; own UID only, with server-side membership checks.
      var action=name==='activityPulse'?'pulse':'stop';
      var signal={action:action,clientId:data.clientId,createdAt:s.fs.serverTimestamp(),sentAt:Date.now()};
      if(action==='stop')signal.reason=data.reason;
      return s.fs.setDoc(s.fs.doc(s.db,'activitySignals',c.uid),signal).then(function(){return {active:action==='pulse'};});
    });
  }
  function ackKey(c){return 'iohs_activity_notice_v1_'+c.uid;}
  function readAck(c){try{return localStorage.getItem(ackKey(c))==='yes';}catch(e){return false;}}
  function eligible(c){return matches(c)&&tracked(c)&&c.ack&&document.visibilityState==='visible'&&navigator.onLine&&Date.now()-c.lastInput<IDLE;}
  function pulse(c,force){
    if(!eligible(c)||c.pending||c.stopReason||Date.now()<c.retryAt||(!force&&Date.now()-c.lastPulse<BEAT))return;
    c.pending=true;c.lastPulse=Date.now();
    call(c,'activityPulse',{clientId:c.clientId}).then(function(r){
      if(matches(c)){c.active=!!r.active;c.retryAt=0;c.failures=0;}
    },function(e){
      if(matches(c)){
        c.failures++; // Stop retrying an explicitly disabled or unauthorized feature until reload/sign-in.
        c.retryAt=/^(functions\/)?(failed-precondition|unauthenticated)$/.test(e&&e.code||'')?Infinity:Date.now()+Math.min(300000,30000*Math.pow(2,Math.min(c.failures-1,4)));
      }
    }).finally(function(){
      c.pending=false;if(!matches(c))return;
      if(c.stopReason){var reason=c.stopReason;c.stopReason=null;stop(c,reason);}
      else if(!eligible(c)&&c.active)stop(c,'hidden');
    });
  }
  function stop(c,reason){
    if(!matches(c)||!tracked(c))return;
    if(c.pending){c.stopReason=reason;return;}
    if(!c.active)return;
    c.active=false;c.lastPulse=0;
    if(!navigator.onLine)return; // server expires at last credited heartbeat
    c.pending=true;
    call(c,'activityStop',{clientId:c.clientId,reason:reason}).catch(function(){}).finally(function(){
      c.pending=false;c.stopReason=null;
      if(matches(c)&&eligible(c)&&reason!=='closed')pulse(c,true);
    });
  }
  function clearWatch(){
    var w=ownerWatch;ownerWatch=null;if(w)w.unsub.forEach(function(f){f();});
    presence=new Map();daily=new Map();readyPeople=false;readyDaily=false;error=false;weekly=null;
  }
  function validWatch(w){return ownerWatch===w&&matches(w.ctx)&&teamVisible();}
  function watchTeam(){
    if(!teamVisible()||!ctx||!matches(ctx))return;
    var day=dayKey(Date.now());
    if(ownerWatch&&ownerWatch.day===day)return;
    clearWatch();var w=ownerWatch={ctx:ctx,day:day,unsub:[]};
    function fail(){if(!validWatch(w))return;error=true;readyPeople=false;readyDaily=false;presence=new Map();daily=new Map();drawTeam();}
    openSdk().then(function(s){
      if(!validWatch(w))return;
      var fs=s.fs;
      function sub(target,cb){w.unsub.push(fs.onSnapshot(target,{includeMetadataChanges:true},function(snap){
        if(!validWatch(w)||error||snap.metadata.fromCache)return;
        cb(new Map(snap.docs.map(function(d){var data=d.data();return [data.uid,data];})));drawTeam();
      },fail));}
      sub(fs.collection(s.db,'activity'),function(rows){presence=rows;readyPeople=true;});
      sub(fs.query(fs.collection(s.db,'activityDaily'),fs.where('day','==',day)),function(rows){daily=rows;readyDaily=true;});
    }).catch(fail);
  }
  function syncUser(){
    var u=user();if(ctx&&matches(ctx))return;
    clearWatch();ctx=u?{uid:u.uid,role:u.role,ack:false,clientId:null,lastInput:0,lastPulse:0,retryAt:0,failures:0,pending:false,active:false,stopReason:null}:null;
    if(!ctx)return;
    if(tracked(ctx)){
      ctx.ack=readAck(ctx);
      ctx.clientId=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():'tab_'+Date.now()+'_'+Math.random().toString(36).slice(2);
      // Wait for a visible interaction/notice acknowledgement instead of background sign-in.
    }
  }
  function input(){var c=ctx;if(tracked(c)&&matches(c)&&c.ack&&document.visibilityState==='visible'){c.lastInput=Date.now();pulse(c,!c.active);}}
  function tick(){
    var c=ctx;
    if(tracked(c)&&matches(c)){if(eligible(c))pulse(c,false);else if(c.active)stop(c,document.visibilityState==='visible'?'idle':'hidden');}
    if(owner()){
      if(teamVisible()){watchTeam();if(Date.now()-lastDraw>30000)drawTeam();}
      else if(ownerWatch)clearWatch();
    }
  }
  function previousWeek(){
    var day=new Date(dayKey(Date.now())+'T12:00:00Z');day.setUTCDate(day.getUTCDate()-((day.getUTCDay()+6)%7)-7);
    var first=day.toISOString().slice(0,10);day.setUTCDate(day.getUTCDate()+6);return {first:first,last:day.toISOString().slice(0,10)};
  }
  function reportRows(rows){
    var people=new Map();rows.forEach(function(d){if(typeof d.uid!=='string')return;var p=people.get(d.uid)||{name:d.name||'Employee',ms:0,sessions:0};p.ms+=Math.max(0,Number(d.activeMs)||0);p.sessions+=Math.max(0,Number(d.sessions)||0);people.set(d.uid,p);});
    return Array.from(people.values()).sort(function(a,b){return String(a.name).localeCompare(String(b.name));});
  }
  function reportList(rows){return rows.length?rows.map(function(p){return '<div class="spread small" style="margin-top:6px"><span>'+esc(p.name)+'</span><span>'+esc(duration(p.ms))+' · '+esc(p.sessions)+' starts</span></div>';}).join(''):'<p class="small muted">No recorded activity for this period.</p>';}
  api.reportHtml=function(){
    if(!teamVisible())return '';
    var html='<div class="card"><h3>Employee activity</h3><div class="small muted">Today · '+esc(dayKey(Date.now()))+'</div>';
    html+=error||!navigator.onLine?'<p class="small muted">Activity unavailable</p>':!readyDaily?'<p class="small muted">Loading activity…</p>':reportList(reportRows(Array.from(daily.values())));
    html+='<div class="spread" style="margin-top:14px"><b>Previous week</b><button class="btn sm" data-action="activity-weekly"'+(weekly&&weekly.pending?' disabled':'')+'>'+(weekly&&weekly.rows?'Refresh report':'View report')+'</button></div>';
    if(weekly){html+='<div class="small muted">'+esc(weekly.first)+' – '+esc(weekly.last)+'</div>'+(weekly.pending?'<p class="small muted">Loading report…</p>':weekly.error?'<p class="small muted">Unable to load report. Try again when connected.</p>':reportList(weekly.rows)+(weekly.truncated?'<p class="small muted">Report is incomplete: result limit reached.</p>':''));}
    return html+'<p class="tiny muted" style="margin-top:8px">Estimated foreground app activity, not hours worked.</p></div>';
  };
  IO.actions['activity-weekly']=function(){
    if(!teamVisible()||!ctx||!navigator.onLine||(weekly&&weekly.pending))return;
    var c=ctx,range=previousWeek(),request=weekly={first:range.first,last:range.last,pending:true};drawTeam();
    function valid(){return weekly===request&&matches(c)&&teamVisible();}
    openSdk().then(function(s){if(!valid())return null;var fs=s.fs;return fs.getDocsFromServer(fs.query(fs.collection(s.db,'activityDaily'),fs.where('day','>=',range.first),fs.where('day','<=',range.last),fs.limit(1000)));}).then(function(snap){if(!snap||!valid())return;request.pending=false;request.rows=reportRows(snap.docs.map(function(d){return d.data();}));request.truncated=snap.docs.length>=1000;drawTeam();},function(){if(valid()){request.pending=false;request.error=true;drawTeam();}});
  };
  api.watchTeam=watchTeam;
  api.refreshTeam=function(){if(teamVisible()){clearWatch();watchTeam();}};
  api.memberHtml=function(uid,accountActive,detailed){
    if(!teamVisible())return '';
    if(!accountActive)return '<div class="small muted" style="margin-top:6px">Inactive staff account</div>';
    if(error||!navigator.onLine)return '<div class="small muted" style="margin-top:6px">Activity unavailable</div>';
    if(!readyPeople||!readyDaily)return '<div class="small muted" style="margin-top:6px">Loading activity…</div>';
    var p=presence.get(uid),d=daily.get(uid);
    var active=!!(p&&p.active&&Date.now()-p.lastSeenAt<STALE);
    var label=active?'Active now':p?'Not active':'No recorded session';
    var html='<div class="spread" style="margin-top:8px"><span class="pill '+(active?'done':'')+'">'+label+'</span><span class="tiny">Today: '+esc(duration(d&&d.activeMs))+'</span></div>';
    if(detailed&&p)html+='<dl class="kv" style="margin-top:8px"><dt>Session started</dt><dd>'+esc(time(p.startedAt))+'</dd><dt>Last observed</dt><dd>'+esc(time(p.lastSeenAt))+'</dd><dt>Session activity</dt><dd>'+esc(duration(p.activeMs))+'</dd><dt>Session ended</dt><dd>'+esc(active?'In progress':time(p.endedAt||p.lastSeenAt))+'</dd></dl>';
    return html;
  };
  var originalToday=IO.views.today.render;
  IO.views.today.render=function(p){
    var c=ctx,notice='';
    if(tracked(c)&&matches(c)){
      notice='<div class="card small"><b>App activity notice</b><p class="muted">IOHS estimates time spent using this app while visible and recently used. Idle after 5 minutes; no background location, typed contents or other apps are tracked. This is not a payroll time clock.</p>'+
        (!c.ack?'<button class="btn sm" style="margin-top:8px" data-action="ack-activity">Acknowledge notice</button>':'')+'</div>';
    }
    return notice+originalToday.call(this,p);
  };
  IO.actions['ack-activity']=function(){
    var c=ctx;if(!tracked(c)||!matches(c))return;c.ack=true;
    try{localStorage.setItem(ackKey(c),'yes');}catch(e){}
    c.lastInput=Date.now();pulse(c,true);IO.render(false);
  };
  document.addEventListener('pointerdown',input,{passive:true});
  document.addEventListener('keydown',input,{passive:true});
  document.addEventListener('touchstart',input,{passive:true});
  document.addEventListener('visibilitychange',function(){if(document.visibilityState!=='visible'){stop(ctx,'hidden');if(ownerWatch)clearWatch();}else if(teamVisible())watchTeam();});
  window.addEventListener('pagehide',function(){stop(ctx,'closed');});
  window.addEventListener('offline',function(){if(ctx)ctx.active=false;});
  IOStore.onChange(syncUser);syncUser();
  setInterval(tick,10000);
})(window);


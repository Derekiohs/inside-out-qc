/* Owner opt-in web push. Independent of sign-in and photo processing. */
(function(root){
  'use strict';
  var IO=root.IO,enabled=root.IO_CONFIG&&root.IO_CONFIG.activityPushEnabled===true;
  var api=root.IOPush={settingsHtml:function(){return '';},unread:function(){return 0;}};if(!enabled)return;
  var SDK='https://www.gstatic.com/firebasejs/10.12.0/',KEY='iohs_push_owner_v1',sdk=null,loading=null,unsubscribe=null,busy=false,status='',lastOwner='',inbox={items:[]};
  function uid(){return IOStore.mode==='firebase'&&IOStore.user&&IOStore.user.role==='owner'?IOStore.user.uid:'';}
  function marker(){try{return JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){return null;}}
  function save(value){try{if(value)localStorage.setItem(KEY,JSON.stringify(value));else localStorage.removeItem(KEY);}catch(e){}}
  function capable(){return !!(root.isSecureContext&&root.Notification&&navigator.serviceWorker&&root.PushManager);}
  function installed(){return !!(navigator.standalone||(root.matchMedia&&root.matchMedia('(display-mode: standalone)').matches));}
  function appleMobile(){return /iPhone|iPad|iPod/.test(navigator.userAgent||'')||(/Mac/.test(navigator.platform||'')&&navigator.maxTouchPoints>1);}
  function refresh(){if(uid()&&IO.state.view==='settings')IO.render(false);else if(uid()&&IO.renderNav)IO.renderNav();}
  api.unread=function(){return uid()&&marker()?.uid===uid()&&root.IOBadge?root.IOBadge.count(inbox):0;};
  async function syncBadge(action,payload){
    var user=uid();if(!root.IOBadge||(!user&&action!=='reset'))return;
    try{var s=await root.IOBadge.update(action,payload);
      if(uid()!==user)return;inbox=s;await root.IOBadge.badge(api.unread());refresh();
    }catch(e){/* Do not interrupt push or login if local storage is unavailable. */}
  }
  function alertsHtml(){
    if(marker()?.uid!==uid())return '';
    var n=api.unread(),items=inbox.items.slice(0,25);
    return '<div class="card"><div class="spread"><b>Notifications'+(n?' ('+n+' unread)':'')+'</b><button class="btn sm" data-action="alerts-read"'+(!n?' disabled':'')+'>Mark all read</button></div>'+
      '<p class="small muted">Alerts received on this device. Home Screen count clears when marked read; supported devices only.</p>'+
      (items.length?items.map(function(x){return '<div class="spread small" style="margin-top:10px"><span>'+(!x.read?'● ':'')+IO.esc(x.title)+'</span><span class="tiny muted">'+IO.esc(new Date(x.at).toLocaleString())+'</span></div>';}).join(''):'<p class="small muted">No alerts received yet.</p>')+'</div>';
  }
  IO.actions['alerts-read']=function(){if(uid())syncBadge('read');};
  function openAlerts(){if(uid()&&marker()?.uid===uid())IO.go('settings',{}, {root:true});}
  if(navigator.serviceWorker)navigator.serviceWorker.addEventListener('message',function(e){
    if(e.data?.type==='iohs-alert-updated'&&uid())syncBadge('readState');
    if(e.data?.type==='iohs-open-alerts')openAlerts();
  });
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&uid())syncBadge('readState');});
  function openSdk(){
    if(sdk)return Promise.resolve(sdk);if(!loading)loading=Promise.all([import(SDK+'firebase-app.js'),import(SDK+'firebase-messaging.js'),import(SDK+'firebase-firestore.js')]).then(async function(m){
      if(!await m[1].isSupported())throw new Error('Push is not supported in this browser.');
      var app=m[0].getApp();sdk={m:m[1],messaging:m[1].getMessaging(app),f:m[2],db:m[2].getFirestore(app)};return sdk;
    }).catch(function(e){loading=null;throw e;});return loading;
  }
  // Private authenticated Firestore queue. Observe only this request, then clean up.
  async function command(s,user,action,token){
    if(uid()!==user)throw Error('Sign in first.');
    var payload={uid:user,action:action,createdAt:s.f.serverTimestamp()};
    if(token!==undefined)payload.token=token;
    var ref=await s.f.addDoc(s.f.collection(s.db,'activityPushRequests'),payload);
    return new Promise(function(resolve,reject){
      var stop=null,done=false;
      var timer=setTimeout(function(){finish(Error('Alert setup timed out. Try again online.'));},65000);
      function finish(error,result,terminal){
        if(done)return;done=true;clearTimeout(timer);if(stop)stop();
        if(terminal&&uid()===user)s.f.deleteDoc(ref).catch(function(){});
        if(error)reject(error);else resolve(result);
      }
      stop=s.f.onSnapshot(ref,function(snap){
        if(uid()!==user){finish(Error('Sign in first.'));return;}
        var d=snap.data();if(!d)return;
        if(d.status==='succeeded')finish(null,d.result,true);
        else if(d.status==='failed'){var e=Error('Alert request could not be completed.');e.code='functions/'+d.errorCode;finish(e,null,true);}
      },function(e){finish(e);});
      if(done&&stop)stop();
    });
  }
  async function worker(){
    var reg=await navigator.serviceWorker.register('./activity-push-sw.js',{scope:'./activity-push/'});if(reg.active)return reg;
    var w=reg.installing||reg.waiting;if(!w)throw Error('Push worker unavailable.');
    await new Promise(function(resolve,reject){
      var timer=setTimeout(function(){w.removeEventListener('statechange',change);reject(Error('Push worker setup timed out.'));},15000);
      function change(){if(w.state==='activated'||w.state==='redundant'){clearTimeout(timer);w.removeEventListener('statechange',change);if(w.state==='activated')resolve();else reject(Error('Push worker setup failed.'));}}
      w.addEventListener('statechange',change);change();
    });return reg;
  }
  function detach(){if(unsubscribe)unsubscribe();unsubscribe=null;}
  function attach(s,reg,user){detach();unsubscribe=s.m.onMessage(s.messaging,function(payload){
    if(uid()!==user||marker()?.uid!==user||payload.data?.activity!=='1')return;
    syncBadge('add',payload.data);
    reg.showNotification(String(payload.data.title||'IOHS activity').slice(0,100),{body:payload.data.title==='TEST: Photo uploaded'?'Synthetic sample received. No client project was changed.':payload.data.title==='Photo uploaded'?'Open Inside Out QC to view the project photo.':'Open Inside Out QC to view employee activity.',icon:new URL('./icon-192.png',root.location.href).href,tag:'io-activity-'+String(payload.data.eventId||'alert').slice(0,120),data:{activity:true}}).catch(function(){});
  });}
  api.settingsHtml=function(){
    if(!uid())return '';var registered=marker()?.uid===uid(),active=registered&&root.Notification?.permission==='granted';
    var help=appleMobile()&&!installed()?'On iPhone or iPad, add Inside Out QC to your Home Screen, open it from there, then enable alerts.':!capable()?'Alerts require a supported browser, HTTPS and notification permission.':'Receive employee activity alerts on this device over Wi-Fi or mobile data.';
    return '<div class="card"><b>Phone &amp; desktop alerts</b><p class="small muted">'+IO.esc(help)+'</p><div class="small" role="status">'+IO.esc(status||(active?'Enabled on this device (last registration confirmed)':'Not enabled on this device'))+'</div><div class="btn-row" style="margin-top:10px"><button class="btn" data-action="push-enable"'+(busy||!capable()||(appleMobile()&&!installed())?' disabled':'')+'>'+(active?'Refresh alerts':'Enable alerts')+'</button>'+(active?'<button class="btn" data-action="push-test-photo"'+(busy?' disabled':'')+'>Send test photo alert</button>':'')+(registered?'<button class="btn" data-action="push-disable"'+(busy?' disabled':'')+'>Disable alerts</button>':'')+'</div></div>'+alertsHtml();
  };
  IO.actions['push-enable']=async function(){
    var user=uid();if(!user||busy||!capable()||(appleMobile()&&!installed()))return;busy=true;status='Setting up alerts…';
    try{
      // Permission request must originate directly from the user's tap.
      var permission=root.Notification.permission==='granted'?'granted':await root.Notification.requestPermission();
      if(permission!=='granted')throw Error('Notification permission was not granted. Check device settings.');
      if(uid()!==user)return;refresh();var s=await openSdk(),reg=await worker();if(uid()!==user)return;
      var cfg=await command(s,user,'config');if(uid()!==user)return;
      var token=await s.m.getToken(s.messaging,{vapidKey:cfg.vapidKey,serviceWorkerRegistration:reg});
      if(!token||uid()!==user){if(token)await s.m.deleteToken(s.messaging);return;}
      await command(s,user,'register',token);
      if(uid()!==user){await s.m.deleteToken(s.messaging);return;}
      var old=marker();save({uid:user,token:token});attach(s,reg,user);syncBadge('readState');status='Alerts enabled on this device.';
      if(old?.uid===user&&old.token!==token)await command(s,user,'remove',old.token).catch(function(){});
    }catch(e){status=e.code==='functions/failed-precondition'?'Alerts are not configured on the server yet.':String(e.message||'Unable to enable alerts.');}
    finally{busy=false;refresh();}
  };
  IO.actions['push-test-photo']=async function(){
    var user=uid();if(!user||busy||marker()?.uid!==user)return;busy=true;status='Uploading labeled test photo…';refresh();
    try{var s=await openSdk();if(uid()!==user)return;await command(s,user,'test');if(uid()===user)status='Sample uploaded. Check your phone or desktop for the TEST alert.';}
    catch(e){status=e.code==='functions/resource-exhausted'?'Wait five minutes between test photos.':e.code==='functions/failed-precondition'?'Enable photo alerts first.':'Unable to upload the test photo.';}
    finally{busy=false;refresh();}
  };
  IO.actions['push-disable']=async function(){var user=uid(),m=marker();if(!user||busy||m?.uid!==user)return;busy=true;
    try{var s=await openSdk();if(uid()!==user)return;await command(s,user,'remove',m.token);await s.m.deleteToken(s.messaging);save(null);detach();await syncBadge('reset');status='Alerts disabled.';}catch(e){status='Could not disable alerts. Try again online or revoke notification permission in browser settings.';}finally{busy=false;refresh();}
  };
  function changed(){var user=uid();if(user===lastOwner)return;var previous=lastOwner;lastOwner=user;status='';detach();var m=marker();
    if(m?.uid&&((previous&&previous!==user&&m.uid===previous)||(user&&m.uid!==user))){save(null);inbox={items:[]};syncBadge('reset');if(sdk)sdk.m.deleteToken(sdk.messaging).catch(function(){});return;}
    if(user&&m?.uid===user&&root.Notification?.permission==='granted'&&capable())openSdk().then(async function(s){var reg=await worker();if(uid()===user){attach(s,reg,user);syncBadge('readState');if(new URLSearchParams(root.location.search).get('alerts')==='1')openAlerts();}}).catch(function(){});
  }
  IOStore.onChange(changed);changed();
})(window);


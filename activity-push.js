/* Owner opt-in web push. Independent of sign-in and photo processing. */
(function(root){
  'use strict';
  var IO=root.IO,enabled=root.IO_CONFIG&&root.IO_CONFIG.activityPushEnabled===true;
  var api=root.IOPush={settingsHtml:function(){return '';},notificationsHtml:function(){return '';},phoneAlertsHtml:function(){return '';},unread:function(){return 0;}};if(!enabled)return;
  var SDK='https://www.gstatic.com/firebasejs/10.12.0/',KEY='iohs_push_owner_v1',sdk=null,loading=null,unsubscribe=null,busy=false,status='',lastOwner='',inbox={items:[]},inboxReg=null,lastInboxSync=0,inboxPending=null,inboxStatus='',badgeStatus='',readBusy=false,badgeQueue=Promise.resolve(),ownerEpoch=0,alertFilter='unread',alertLimit=5,holdTap=false,holdTimer;
  function uid(){return IOStore.mode==='firebase'&&IOStore.user&&IOStore.user.role==='owner'?IOStore.user.uid:'';}
  function marker(){try{return JSON.parse(localStorage.getItem(KEY)||'null');}catch(e){return null;}}
  function save(value){try{if(value)localStorage.setItem(KEY,JSON.stringify(value));else localStorage.removeItem(KEY);}catch(e){}}
  function capable(){return !!(root.isSecureContext&&root.Notification&&navigator.serviceWorker&&root.PushManager);}
  function installed(){return !!(navigator.standalone||(root.matchMedia&&root.matchMedia('(display-mode: standalone)').matches));}
  function appleMobile(){return /iPhone|iPad|iPod/.test(navigator.userAgent||'')||(/Mac/.test(navigator.platform||'')&&navigator.maxTouchPoints>1);}
  api.deferRender=function(){return holdTap;};
  function refresh(){
    if(!uid())return;
    // Update the inbox on Overview and setup controls in Settings independently.
    // Preserve project cards, input fields and active touches.
    if((IO.state.view==='overview'||IO.state.view==='settings')&&!holdTap){
      function updatePanel(id,html){
        var panel=document.getElementById?.(id);
        if(panel&&panel._ioPushHtml!==html){panel._ioPushHtml=html;panel.innerHTML=html;}
      }
      updatePanel('iohs-notification-panel',alertsHtml());
      updatePanel('iohs-push-panel',phoneAlertsBody());
    }
    if(IO.renderNav)IO.renderNav();
  }
  function holdControl(e){
    if(e.target?.closest?.('#iohs-notification-panel button, #iohs-push-panel button')){clearTimeout(holdTimer);holdTap=true;holdTimer=setTimeout(releaseControl,1500);}
  }
  function releaseControl(){
    if(!holdTap)return;clearTimeout(holdTimer);
    holdTimer=setTimeout(function(){holdTap=false;refresh();},100);
  }
  document.addEventListener('pointerdown',holdControl,true);
  document.addEventListener('pointerup',releaseControl,true);
  document.addEventListener('pointercancel',releaseControl,true);
  document.addEventListener('touchstart',holdControl,{capture:true,passive:true});
  document.addEventListener('touchend',releaseControl,{capture:true,passive:true});
  document.addEventListener('touchcancel',releaseControl,{capture:true,passive:true});
  api.unread=function(){return uid()&&root.IOBadge?root.IOBadge.count(inbox):0;};
  function inboxKey(user){return 'iohs_alert_mirror_v2_'+user;}
  function mirror(user){try{return JSON.parse(localStorage.getItem(inboxKey(user))||'null');}catch(e){return null;}}
  function saveMirror(user,state){try{if(user){localStorage.setItem(inboxKey(user),JSON.stringify(state));return true;}}catch(e){}return false;}
  // Serialize local badge updates and merge the latest in-memory acknowledgement
  // before publishing. A refresh started before Mark all read cannot undo it.
  function syncBadge(action,payload){
    var user=uid(),epoch=ownerEpoch;
    if(!root.IOBadge||(!user&&action!=='reset'))return Promise.resolve(false);
    var run=async function(){
      if(uid()!==user||epoch!==ownerEpoch)return false;
      var prior=action==='reset'?null:root.IOBadge.mutate(inbox,'readState',null,mirror(user)),s,stored=true;
      try{s=await root.IOBadge.update(action,payload,prior);}
      catch(e){stored=false;s=root.IOBadge.mutate(prior,action,payload);}
      if(uid()!==user||epoch!==ownerEpoch)return false;
      inbox=action==='reset'?s:root.IOBadge.mutate(s,'readState',null,inbox);
      // Preserve only the owner-local acknowledgement metadata when alerts are
      // disabled. Do not keep another owner's notification contents in memory.
      if(action==='reset'&&user){var metadata=mirror(user);inbox=root.IOBadge.mutate(inbox,'readState',null,{items:[],deleted:metadata?.deleted||[],readThrough:metadata?.readThrough||0});}
      var mirrored=saveMirror(user,inbox);refresh();
      var supported=await inboxDeadline(root.IOBadge.badge(api.unread()),2500).catch(function(){return false;});
      if(uid()===user&&epoch===ownerEpoch){badgeStatus=supported?'':'Home Screen badges may be disabled or unavailable on this device.';refresh();}
      return stored||mirrored;
    };
    var result=badgeQueue.then(run,run);
    badgeQueue=result.catch(function(){});
    return result;
  }
  function inboxDeadline(promise,ms){
    var timer;
    return Promise.race([promise,new Promise(function(_,reject){timer=setTimeout(function(){reject(Error('Inbox operation timed out'));},ms||15000);})]).finally(function(){clearTimeout(timer);});
  }
  // Recover recent server alerts even when the phone delivered the banner
  // but the background worker did not persist it. No polling or new rules.
  async function syncInbox(force){
    var user=uid();if(!user)return;
    if(inboxPending)return inboxPending;
    var queryDue=force||Date.now()-lastInboxSync>=60000;
    var task=(async function(){
      var events=[];
      try{
        // Recover phone notifications independently of Firebase Messaging support.
        try{
          var reg=inboxReg||await navigator.serviceWorker?.getRegistration(new URL('./activity-push/',root.location.href).href);
          if(uid()!==user)return;
          if(reg){inboxReg=reg;events=await root.IOBadge.notifications(reg);}
          if(events.length)await syncBadge('merge',events);
        }catch(e){}
        if(uid()!==user)return;
        if(!navigator.onLine){inboxStatus='Offline · reconnect and retry.';if(force)IO.toast('Offline — inbox not refreshed.',true);return;}
        if(!queryDue)return;
        var previousSync=lastInboxSync;lastInboxSync=Date.now();
        var modules=await Promise.all([import(SDK+'firebase-app.js'),import(SDK+'firebase-firestore.js')]);
        var s={f:modules[1],db:modules[1].getFirestore(modules[0].getApp())};
        var names={active:'Employee active',ended:'Employee session ended',daily:'Daily activity summary',weekly:'Weekly activity report',photo:'Photo uploaded',photoTest:'TEST: Photo uploaded'};
        var from=Math.max(Date.now()-7*86400000,force||!previousSync?0:previousSync-120000);
        var q=s.f.query(s.f.collection(s.db,'activityEvents'),s.f.where('at','>=',from),s.f.orderBy('at','desc'),s.f.limit(100));
        var result=await inboxDeadline(s.f.getDocsFromServer(q));
        if(uid()!==user)return;
        events=result.docs.map(function(doc){var d=doc.data();return {eventId:doc.id,title:names[d.type],at:d.at};}).filter(function(d){return !!d.title;});
        await syncBadge('merge',events);
        if(uid()!==user)return;
        inboxStatus='Refreshed at '+new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit',second:'2-digit'})+(force?' · '+events.length+' recent alert'+(events.length===1?'':'s'):'');
        if(force)IO.toast('Inbox refreshed.');
      }catch(e){if(uid()===user){lastInboxSync=0;inboxStatus='Refresh failed · tap to retry.';if(force)IO.toast('Could not refresh inbox. Try again.',true);}}
      finally{if(uid()===user)refresh();}
    })();
    inboxPending=task;refresh();
    try{await task;}finally{if(inboxPending===task){inboxPending=null;if(uid()===user)refresh();}}
  }
  function alertsHtml(){
    if(!uid())return '';
    var n=api.unread(),all=inbox.items,matching=alertFilter==='unread'?all.filter(x=>!x.read):all,items=matching.slice(0,alertLimit);
    return '<div class="card" id="iohs-notifications"><div class="spread"><b>Notifications · '+n+' unread</b><button type="button" class="btn sm" data-action="alerts-read"'+(readBusy?' disabled aria-busy="true"':'')+'>'+(readBusy?'Marking…':'Mark all read')+'</button></div>'+
      '<div class="alert-tabs" role="group" aria-label="Filter notifications"><button type="button" class="btn sm'+(alertFilter==='unread'?' primary':'')+'" data-action="alerts-filter" data-filter="unread" aria-pressed="'+(alertFilter==='unread')+'">Unread ('+n+')</button><button type="button" class="btn sm'+(alertFilter==='all'?' primary':'')+'" data-action="alerts-filter" data-filter="all" aria-pressed="'+(alertFilter==='all')+'">All alerts ('+all.length+')</button></div>'+
      '<p class="small muted">Read and deleted status applies to this device. Deleted alerts stay out of your inbox.</p><div class="spread small"><span role="status" aria-live="polite">'+IO.esc(inboxPending?'Refreshing inbox…':inboxStatus||'')+'</span><button type="button" class="btn sm" data-action="alerts-refresh"'+(inboxPending?' disabled aria-busy="true"':'')+'>'+(inboxPending?'Refreshing…':'Refresh inbox')+'</button></div>'+
      (badgeStatus?'<p class="tiny muted">'+IO.esc(badgeStatus)+'</p>':'')+
      (items.length?items.map(function(x){return '<div class="alert-row"><div class="alert-content"><b class="small">'+IO.esc(x.title)+'</b><span class="tiny muted">'+IO.esc(new Date(x.at).toLocaleString())+' · '+(x.read?'Read':'Unread')+'</span></div><button type="button" class="btn sm alert-delete" data-action="alerts-delete" data-id="'+IO.esc(x.id)+'" aria-label="Delete notification">Delete</button></div>';}).join(''):'<p class="small muted">'+(alertFilter==='unread'?'No unread notifications. View All alerts for read history.':'No notifications.')+'</p>')+
      (matching.length>items.length?'<button type="button" class="btn sm block" data-action="alerts-more">Show more</button>':'')+
      (alertFilter==='all'&&all.some(x=>x.read)?'<button type="button" class="btn sm block" data-action="alerts-delete-read">Delete all read notifications</button>':'')+'</div>';
  }
  IO.actions['alerts-refresh']=function(){return syncInbox(true);};
  IO.actions['alerts-filter']=function(el){
    alertFilter=el.getAttribute('data-filter')==='all'?'all':'unread';alertLimit=5;holdTap=false;clearTimeout(holdTimer);refresh();
  };
  IO.actions['alerts-more']=function(){alertLimit+=10;holdTap=false;clearTimeout(holdTimer);refresh();};
  // Local acknowledgement is applied synchronously, before any storage/OS work.
  // Also store a cutoff so server recovery cannot resurrect older unread alerts.
  async function changeAlerts(action,payload,success){
    var user=uid(),epoch=ownerEpoch;if(!user||!root.IOBadge)return;
    holdTap=false;clearTimeout(holdTimer);
    inbox=root.IOBadge.mutate(inbox,action,payload,mirror(user));
    var mirrored=saveMirror(user,inbox);refresh();
    var selected=new Set(action==='readThrough'?payload.ids:payload),cutoff=action==='readThrough'?payload.at:0;
    // Let the phone clear the badge and banners independently of the storage queue.
    inboxDeadline(root.IOBadge.badge(api.unread()),2500).catch(function(){});
    var cleanup=(async function(){
      try{
        var reg=inboxReg||await inboxDeadline(Promise.resolve(navigator.serviceWorker?.getRegistration(new URL('./activity-push/',root.location.href).href)),2500);
        if(uid()!==user||epoch!==ownerEpoch||!reg)return;
        reg.active?.postMessage({type:'iohs-inbox-change',action:action,payload:payload});
        for(var n of await inboxDeadline(reg.getNotifications(),2500)){
          if(uid()!==user||epoch!==ownerEpoch)break;
          var item=root.IOBadge.notificationEvent(n);if(item&&(selected.has(item.eventId)||(cutoff&&item.at<=cutoff)))n.close();
        }
      }catch(e){}
    })();
    var saved=false;
    try{saved=await syncBadge(action,payload);}catch(e){}
    if(uid()===user&&epoch===ownerEpoch)IO.toast(saved||mirrored?success:'Changed for now; device storage is unavailable.',!(saved||mirrored));
    await cleanup;
  }
  IO.actions['alerts-read']=async function(){
    if(!uid()||readBusy||!root.IOBadge)return;
    var epoch=ownerEpoch,ids=inbox.items.filter(x=>!x.read).map(x=>x.id);
    // Even when the count is already zero, respond to the tap and clear stale OS badges.
    readBusy=true;alertFilter='unread';alertLimit=5;
    try{await changeAlerts('readThrough',{ids:ids,at:Date.now()},ids.length?'All notifications marked read.':'No unread notifications.');}
    finally{if(epoch===ownerEpoch){readBusy=false;refresh();}}
  };
  IO.actions['alerts-delete']=function(el){
    var id=el.getAttribute('data-id');
    if(!inbox.items.some(x=>x.id===id))return;
    return changeAlerts('deleteIds',[id],'Notification deleted.');
  };
  IO.actions['alerts-delete-read']=function(){
    var ids=inbox.items.filter(x=>x.read).map(x=>x.id);
    if(ids.length&&root.confirm('Delete '+ids.length+' read notification'+(ids.length===1?'':'s')+' from this device?'))return changeAlerts('deleteIds',ids,'Read notifications deleted.');
  };
  function openAlerts(){if(uid()){alertFilter='unread';alertLimit=5;IO.go('overview',{}, {root:true});}}
  if(navigator.serviceWorker)navigator.serviceWorker.addEventListener('message',function(e){
    if(e.data?.type==='iohs-alert-updated'&&uid()){syncBadge(e.data.event?'add':'readState',e.data.event);}
    if(e.data?.type==='iohs-open-alerts'&&uid()){if(e.data.event)syncBadge('add',e.data.event);openAlerts();}
  });
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&uid()){syncBadge('readState');syncInbox(false);}});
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
    var reg=await navigator.serviceWorker.register('./activity-push-sw.js?v=4',{scope:'./activity-push/',updateViaCache:'none'});if(reg.active)return reg;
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
    reg.showNotification(String(payload.data.title||'IOHS activity').slice(0,100),{body:payload.data.title==='TEST: Photo uploaded'?'Synthetic sample received. No client project was changed.':payload.data.title==='Photo uploaded'?'Open Inside Out QC to view the project photo.':'Open Inside Out QC to view employee activity.',icon:new URL('./icon-192.png',root.location.href).href,tag:'io-activity-'+String(payload.data.eventId||'alert').slice(0,120),data:{activity:true,eventId:String(payload.data.eventId||''),at:Date.now()}}).catch(function(){});
  });}
  function phoneAlertsBody(){
    if(!uid())return '';var registered=marker()?.uid===uid(),active=registered&&root.Notification?.permission==='granted';
    var help=appleMobile()&&!installed()?'On iPhone or iPad, add Inside Out QC to your Home Screen, open it from there, then enable alerts.':!capable()?'Alerts require a supported browser, HTTPS and notification permission.':'Receive employee activity alerts on this device over Wi-Fi or mobile data.';
    return '<div class="card"><b>Phone &amp; desktop alerts</b><p class="small muted">'+IO.esc(help)+'</p><div class="small" role="status">'+IO.esc(status||(active?'Enabled on this device (last registration confirmed)':'Not enabled on this device'))+'</div><div class="btn-row" style="margin-top:10px"><button class="btn" data-action="push-enable"'+(busy||!capable()||(appleMobile()&&!installed())?' disabled':'')+'>'+(active?'Refresh alerts':'Enable alerts')+'</button>'+(active?'<button class="btn" data-action="push-test-photo"'+(busy?' disabled':'')+'>Send test photo alert</button>':'')+(registered?'<button class="btn" data-action="push-disable"'+(busy?' disabled':'')+'>Disable alerts</button>':'')+'</div></div>';
  }
  api.notificationsHtml=function(){return uid()?'<div id="iohs-notification-panel">'+alertsHtml()+'</div>':'';};
  api.phoneAlertsHtml=function(){return uid()?'<div id="iohs-push-panel">'+phoneAlertsBody()+'</div>':'';};
  // Compatibility with older cached Settings layouts.
  api.settingsHtml=function(){return api.notificationsHtml()+api.phoneAlertsHtml();};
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
      var old=marker();save({uid:user,token:token});attach(s,reg,user);inboxReg=reg;syncBadge('readState');syncInbox(true);status='Alerts enabled on this device.';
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
    try{var s=await openSdk();if(uid()!==user)return;await command(s,user,'remove',m.token);await s.m.deleteToken(s.messaging);save(null);detach();await syncBadge('reset');try{inboxReg?.active?.postMessage({type:'iohs-reset-inbox'});}catch(e){}status='Alerts disabled.';}catch(e){status='Could not disable alerts. Try again online or revoke notification permission in browser settings.';}finally{busy=false;refresh();}
  };
  function changed(){var user=uid();if(user===lastOwner)return;var previous=lastOwner;lastOwner=user;ownerEpoch++;readBusy=false;alertFilter='unread';alertLimit=5;holdTap=false;clearTimeout(holdTimer);status='';lastInboxSync=0;inbox={items:[]};inboxStatus='';detach();var m=marker();
    if(m?.uid&&((previous&&previous!==user&&m.uid===previous)||(user&&m.uid!==user))){save(null);inbox={items:[]};var prior=mirror(m.uid);saveMirror(m.uid,{items:[],deleted:prior?.deleted||[],readThrough:prior?.readThrough||0});try{inboxReg?.active?.postMessage({type:'iohs-reset-inbox'});}catch(e){}syncBadge('reset');if(sdk)sdk.m.deleteToken(sdk.messaging).catch(function(){});return;}
    if(!user){if(previous)syncBadge('reset');return;}
    syncBadge('readState');syncInbox(false);
    if(user&&m?.uid===user&&root.Notification?.permission==='granted'&&capable())openSdk().then(async function(s){var reg=await worker();if(uid()===user){attach(s,reg,user);inboxReg=reg;syncBadge('readState');syncInbox(false);if(new URLSearchParams(root.location.search).get('alerts')==='1')openAlerts();}}).catch(function(){});
  }
  IOStore.onChange(changed);changed();
})(window);








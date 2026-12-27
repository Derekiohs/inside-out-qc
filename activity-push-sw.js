// Independent FCM worker (scope ./activity-push/). Never caches project data.
self.addEventListener('install',function(event){event.waitUntil(self.skipWaiting());});
async function updateBadge(action,payload){
  try{var s=await self.IOBadge.update(action,payload);await self.IOBadge.badge(self.IOBadge.count(s));}
  catch(e){
    // On devices where background IndexedDB is unavailable, use OS notifications.
    var current=await self.IOBadge.notifications(self.registration);
    await self.IOBadge.badge(action==='read'||action==='reset'?0:new Set(current.map(x=>x.eventId)).size);
  }
}
async function inform(type,event){
  var clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  clients.forEach(function(c){c.postMessage({type:type,event:event});});
}
self.addEventListener('message',function(event){
  if(!['iohs-mark-read','iohs-mark-read-items','iohs-reset-inbox','iohs-inbox-change'].includes(event.data?.type))return;
  event.waitUntil((async function(){
    var type=event.data.type,action=type==='iohs-mark-read-items'?'readIds':type==='iohs-mark-read'?'read':type==='iohs-reset-inbox'?'reset':event.data.action;
    if(!['readIds','readThrough','deleteIds','read','reset'].includes(action))return;
    if(type==='iohs-inbox-change'&&!['readThrough','deleteIds'].includes(action))return;
    var raw=type==='iohs-inbox-change'?(action==='readThrough'?event.data.payload?.ids:event.data.payload):event.data.ids;
    var ids=Array.isArray(raw)?raw.filter(id=>typeof id==='string'&&id.length>0&&id.length<=150).slice(0,999):[];
    var cutoff=action==='readThrough'?Math.min(Number(event.data.payload?.at)||0,Date.now()):0,selected=new Set(ids);
    try{for(var n of await self.registration.getNotifications()){
      var item=self.IOBadge.notificationEvent(n);
      if(n.data?.activity===true&&(action==='read'||action==='reset'||(item&&(selected.has(item.eventId)||(cutoff&&item.at<=cutoff)))))n.close();
    }}catch(e){}
    await updateBadge(action,action==='readThrough'?{ids:ids,at:cutoff}:ids);
    if(action==='readIds'||action==='readThrough'||action==='deleteIds')await inform('iohs-alert-updated');
  })());
});
self.addEventListener('notificationclick',function(event){
  if(!event.notification.data?.activity)return;
  var item=self.IOBadge.notificationEvent(event.notification);
  event.notification.close();var home=new URL('../',self.registration.scope).href;
  event.waitUntil((async function(){
    if(item)await updateBadge('add',item);
    var clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    var client=clients.find(function(c){return c.url.startsWith(home);});
    if(client){client.postMessage({type:'iohs-open-alerts',event:item});return client.focus();}
    return self.clients.openWindow(home+'?alerts=1');
  })());
});
// Public app configuration and official Firebase Messaging worker SDK.
importScripts('./activity-badge.js?v=4','./firebase-config.js','https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js','https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');
firebase.initializeApp(self.IO_CONFIG.firebase);
firebase.messaging().onBackgroundMessage(async function(payload){
  var d=payload.data;if(!d||d.activity!=='1')return;
  var item={eventId:String(d.eventId||''),title:String(d.title||'IOHS activity'),at:Date.now()};
  // Keep banner delivery independent of local inbox and badge compatibility.
  await self.registration.showNotification(item.title.slice(0,100),{
    body:d.title==='TEST: Photo uploaded'?'Synthetic sample received. No client project was changed.':d.title==='Photo uploaded'?'Open Inside Out QC to view the project photo.':'Open Inside Out QC to view employee activity.',icon:new URL('../icon-192.png',self.registration.scope).href,
    tag:'io-activity-'+String(d.eventId||'alert').slice(0,120),data:{activity:true,eventId:item.eventId,at:item.at}
  });
  await Promise.all([updateBadge('add',item).catch(function(){}),inform('iohs-alert-updated',item).catch(function(){})]);
});



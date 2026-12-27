// Independent FCM worker (scope ./activity-push/). Never caches project data.
self.addEventListener('install',function(event){event.waitUntil(self.skipWaiting());});
self.addEventListener('notificationclick',function(event){
  if(!event.notification.data?.activity)return;
  event.notification.close();var home=new URL('../',self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(clients){
    var client=clients.find(function(c){return c.url.startsWith(home);});if(client){client.postMessage({type:'iohs-open-alerts'});return client.focus();}return self.clients.openWindow(home+'?alerts=1');
  }));
});
// Public app configuration and official Firebase Messaging worker SDK.
importScripts('./activity-badge.js','./firebase-config.js','https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js','https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');
firebase.initializeApp(self.IO_CONFIG.firebase);
firebase.messaging().onBackgroundMessage(function(payload){
  var d=payload.data;if(!d||d.activity!=='1')return;
  return Promise.all([self.IOBadge.update('add',d).then(async function(s){
    await self.IOBadge.badge(self.IOBadge.count(s));
    var clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    clients.forEach(function(c){c.postMessage({type:'iohs-alert-updated'});});
  }).catch(function(){}),self.registration.showNotification(String(d.title||'IOHS activity').slice(0,100),{
    body:d.title==='TEST: Photo uploaded'?'Synthetic sample received. No client project was changed.':d.title==='Photo uploaded'?'Open Inside Out QC to view the project photo.':'Open Inside Out QC to view employee activity.',icon:new URL('../icon-192.png',self.registration.scope).href,
    tag:'io-activity-'+String(d.eventId||'alert').slice(0,120),data:{activity:true}
  })]);
});


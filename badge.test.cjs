const {test}=require('node:test'),assert=require('node:assert/strict');
require('./activity-badge.js');
const B=globalThis.IOBadge;
test('counts only unique received events, clears unread without replaying old alerts',()=>{
 const a={eventId:'a',title:'Photo uploaded'},b={eventId:'b',title:'Employee active'};
 let s=B.mutate(null,'add',a);s=B.mutate(s,'add',a);s=B.mutate(s,'add',b);
 assert.equal(B.count(s),2);assert.equal(s.items[0].title,'Employee active');
 s=B.mutate(s,'read');assert.equal(B.count(s),0);
 s=B.mutate(s,'add',a);assert.equal(B.count(s),0);
 s=B.mutate(s,'add',{eventId:'c',title:'private project address'});assert.equal(B.count(s),1);assert.equal(s.items[0].title,'IOHS activity');
 assert.equal(B.count(B.mutate(s,'reset')),0);
});
test('bounded local inbox and invalid event rejection',()=>{
 let s;for(let i=0;i<1010;i++)s=B.mutate(s,'add',{eventId:'id'+i,title:'Photo uploaded'});
 assert.equal(B.count(s),999);assert.equal(B.count(B.mutate(s,'add',{eventId:''})),999);
});
test('server and notification center recovery preserve an existing read marker',()=>{
 const a={eventId:'a',title:'Photo uploaded',at:100},b={eventId:'b',title:'Employee active',at:200},c={eventId:'c',title:'Employee session ended',at:300};
 let s=B.mutate(null,'merge',[a,b]);assert.equal(B.count(s),2);
 s=B.mutate(s,'read');assert.equal(B.count(s),0);
 s=B.mutate(null,'merge',[a,b,c],s);assert.equal(B.count(s),1);assert.equal(s.items[0].id,'c');
 assert.equal(B.notificationEvent({tag:'io-activity-a',title:'Photo uploaded',timestamp:100,data:{activity:true}}).eventId,'a');
 assert.equal(B.notificationEvent({tag:'other',data:{activity:true}}),null);
 assert.equal(B.notificationEvent({tag:'io-activity-a',data:{activity:false}}),null);
});
test('background banner, badge fallback, and foreground message when local storage fails',async()=>{
 const vm=require('node:vm'),fs=require('node:fs');let handler,shown=[],counts=[],messages=[],eventHandlers={};
 const self={addEventListener:(n,f)=>eventHandlers[n]=f,registration:{scope:'https://example.test/inside-out-qc/activity-push/',showNotification:async(title,opts)=>shown.push({title,...opts}),getNotifications:async()=>shown},
 clients:{matchAll:async()=>[{postMessage:m=>messages.push(m)}]},IO_CONFIG:{firebase:{}},IOBadge:{
 update:async()=>{throw Error('IndexedDB unavailable')},notifications:async(reg)=>(await reg.getNotifications()).map(B.notificationEvent),badge:async(n)=>counts.push(n),count:B.count,notificationEvent:B.notificationEvent}};
 vm.runInNewContext(fs.readFileSync('activity-push-sw.js','utf8'),{self,URL,Date,Set,Promise,importScripts(){},firebase:{initializeApp(){},messaging(){return {onBackgroundMessage:f=>handler=f}}}});
 await handler({data:{activity:'1',eventId:'a',title:'Photo uploaded'}});
 await handler({data:{activity:'1',eventId:'b',title:'Employee active'}});
 assert.deepEqual(counts,[1,2]);assert.equal(shown.length,2);assert.equal(messages[1].event.eventId,'b');
});

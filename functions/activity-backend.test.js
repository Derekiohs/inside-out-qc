'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),M=require('./activity-model');
function mock(){
 const docs=new Map([['activityConfig/main',{trackingEnabled:true}]]);let now=Date.parse('2026-12-26T14:00:00Z'),seq=0,calls=[];
 const ref=(key)=>({key,async get(){return snap(key);},async set(data,o){write(key,data,o?.merge);},async update(data){write(key,data,true);},async delete(){docs.delete(key);}});
 function snap(key){return {id:key.split('/').at(-1),ref:ref(key),exists:docs.has(key),data:()=>{const d=structuredClone(docs.get(key));if(d&&typeof d.createdAt==='number'){const ms=d.createdAt;d.createdAt={toMillis:()=>ms};}return d;}};}
 function write(key,data,merge){const prev=merge?docs.get(key)||{}:{},next={...prev};for(const [k,v] of Object.entries(data))next[k]=v&&v.increment!==undefined?(next[k]||0)+v.increment:v;docs.set(key,structuredClone(next));}
 function col(name,filters=[]){return {doc:id=>ref(name+'/'+id),where:(k,op,v)=>col(name,[...filters,[k,op,v]]),limit:()=>col(name,filters),async get(){return {docs:[...docs.keys()].filter(k=>k.startsWith(name+'/')&&filters.every(([f,op,v])=>op==='=='?docs.get(k)[f]===v:docs.get(k)[f]<=v)).map(snap)};}}}
 const db={collection:col,async runTransaction(fn){const writes=[];const tx={get:r=>Promise.resolve(snap(r.key)),create:(r,d)=>writes.push(()=>{if(docs.has(r.key))throw Error('exists');write(r.key,d,false);}),set:(r,d,o)=>writes.push(()=>write(r.key,d,o?.merge)),update:(r,d)=>writes.push(()=>write(r.key,d,true)),delete:r=>writes.push(()=>docs.delete(r.key))};const result=await fn(tx);writes.forEach(w=>w());return result;}};
 class MockError extends Error{constructor(code,message){super(message);this.code=code;}}
 class Clock extends Date{static now(){return now;}}
 const stub={
  'firebase-admin/app':{initializeApp(){}},
  'firebase-admin/firestore':{getFirestore:()=>db,FieldValue:{increment:n=>({increment:n})}},
  'firebase-admin/storage':{getStorage:()=>({bucket:()=>({file:name=>({save:async (data)=>{calls.push(['photo',name,data.length]);}})})})},
  'firebase-functions/v2/storage':{onObjectFinalized:(o,f)=>f},
  'firebase-admin/messaging':{getMessaging:()=>({sendEachForMulticast:async m=>{calls.push(['push',m]);return {successCount:m.tokens.length,failureCount:0,responses:m.tokens.map(()=>({success:true}))};}})},
  'firebase-functions/v2/https':{onCall:(o,f)=>f,HttpsError:MockError},
  'firebase-functions/v2/firestore':{onDocumentCreated:(o,f)=>f,onDocumentWritten:(o,f)=>f},
  'firebase-functions/v2/scheduler':{onSchedule:(o,f)=>f},
  'firebase-functions/params':{defineSecret:n=>({value:()=>n.endsWith('SID')?'AC'+'a'.repeat(32):n.endsWith('FROM')?'+15550000000':'fake'})},
  'node:crypto':{randomUUID:()=>String(++seq),createHash:require('node:crypto').createHash},
  './activity-model':M
 };
 const exports={};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'index.js'),'utf8'),{exports,require:n=>{if(!stub[n])throw Error('Unexpected module '+n);return stub[n];},Date:Clock,Promise,Buffer,URLSearchParams,AbortSignal,console:{warn(){}},fetch:async(url,opts)=>{calls.push(['sms',opts.body.get('To')]);return {ok:true};}});
 return {api:exports,docs,calls,now:()=>now,tick:ms=>now+=ms,req:(uid,id='test-tab-1')=>({auth:{uid},data:{clientId:id}})};
}
test('active staff only; one start, bounded heartbeats, explicit end and no duplicate stop',async()=>{
 const h=mock();h.docs.set('staff/f',{active:true,role:'field',name:'Synthetic'});h.docs.set('staff/o',{active:true,role:'owner'});
 await assert.rejects(h.api.activityPulse(h.req('o')),e=>e.code==='permission-denied');
 await assert.rejects(h.api.activityPulse(h.req('unknown')),e=>e.code==='permission-denied');
 const start=await h.api.activityPulse(h.req('f'));assert.equal(start.active,true);
 h.tick(30000);await h.api.activityPulse(h.req('f'));
 assert.equal(h.docs.get('activity/f').activeMs,0); // redundant early request does not write
 h.tick(150000);await h.api.activityPulse(h.req('f'));
 h.tick(15000);await h.api.activityStop({...h.req('f'),data:{clientId:'test-tab-1',reason:'hidden'}});
 assert.equal(h.docs.get('activity/f').active,false);
 assert.equal(h.docs.get('activity/f').activeMs,195000);
 assert.equal(h.docs.get('activityDaily/2026-12-26_f').activeMs,195000);
 await h.api.activityStop(h.req('f'));assert.equal([...h.docs.keys()].filter(k=>k.startsWith('activityEvents/')).length,2);
});
test('expired session is ended at last heartbeat and next session opens separately',async()=>{
 const h=mock();h.docs.set('staff/f',{active:true,role:'field'});
 await h.api.activityPulse(h.req('f'));h.tick(180000);await h.api.activityPulse(h.req('f'));
 const last=h.docs.get('activity/f').lastSeenAt;h.tick(239999);await h.api.activityExpire();assert.equal(h.docs.get('activity/f').active,true);
 h.tick(1);await h.api.activityExpire();
 assert.equal(h.docs.get('activity/f').endedAt,last);assert.equal(h.docs.get('activity/f').activeMs,180000);
 await h.api.activityPulse(h.req('f'));assert.equal(h.docs.get('activity/f').activeMs,0);
 h.docs.set('staff/f',{active:false,role:'field'});await assert.rejects(h.api.activityPulse(h.req('f')),e=>e.code==='permission-denied');
});
test('daily report is idempotent; free push sends once and SMS stays disabled even if configured',async()=>{
 const h=mock();h.docs.set('staff/o',{active:true,role:'owner'});
 h.docs.set('activityDaily/2026-12-26_f',{uid:'f',name:'Synthetic',day:'2026-12-26',activeMs:120000,sessions:1});
 await h.api.activityDailyReport();await h.api.activityDailyReport();
 const eventId='daily_2026-12-26',event=h.docs.get('activityEvents/'+eventId);
 assert.equal(event.activeMs,120000);assert.equal(event.people.length,1);
 const trigger={params:{eventId},data:{data:()=>event}};
 await h.api.activityNotify(trigger);assert.equal(h.calls.length,0);
 h.docs.set('activityConfig/main',{recipientUid:'o',smsEnabled:true,pushEnabled:true,smsTo:'+15550000001'});
 h.docs.set('activityPushTokens/t',{uid:'o',token:'synthetic token'});
 await h.api.activityNotify(trigger);await h.api.activityNotify(trigger);
 assert.equal(h.calls.filter(x=>x[0]==='sms').length,0);assert.equal(h.calls.filter(x=>x[0]==='push').length,1);
 assert.equal(h.docs.has('activityDelivery/'+eventId+'_sms'),false);
});

test('supervisor is tracked as staff but cannot register owner push',async()=>{
 const h=mock();h.docs.set('staff/s',{active:true,role:'supervisor',name:'Synthetic Supervisor'});
 await h.api.activityPulse(h.req('s'));h.tick(30000);await h.api.activityStop(h.req('s'));
 assert.equal(h.docs.get('activity/s').activeMs,30000);
 await assert.rejects(h.api.activityPushConfig(h.req('s')),e=>e.code==='permission-denied');
 h.docs.set('staff/s',{active:false,role:'supervisor'});
 await assert.rejects(h.api.activityPulse(h.req('s')),e=>e.code==='permission-denied');
});

test('tracking fails closed unless a trusted administrator enables it; stop can still close a session',async()=>{
 const h=mock();h.docs.set('staff/s',{active:true,role:'supervisor'});
 h.docs.delete('activityConfig/main');
 await assert.rejects(h.api.activityPulse(h.req('s')),e=>e.code==='failed-precondition');
 assert.equal(h.docs.has('activity/s'),false);
 h.docs.set('activityConfig/main',{trackingEnabled:true});await h.api.activityPulse(h.req('s'));
 h.docs.set('activityConfig/main',{trackingEnabled:false});h.tick(12000);
 await assert.rejects(h.api.activityPulse(h.req('s')),e=>e.code==='failed-precondition');
 await h.api.activityStop(h.req('s'));assert.equal(h.docs.get('activity/s').active,false);
});

test('new photo upload event is gated, file-type filtered and deduplicated',async()=>{
 const h=mock(),e={data:{name:'jobs/a/s/one.jpg',contentType:'image/jpeg',generation:'1'}};
 await h.api.activityPhotoUploaded(e);assert.equal([...h.docs.keys()].filter(k=>k.startsWith('activityEvents/')).length,0);
 h.docs.set('activityConfig/main',{pushEnabled:true,photoPushEnabled:true,recipientUid:'o'});
 await h.api.activityPhotoUploaded({data:{name:'jobs/a/s/clip.mov',contentType:'video/quicktime'}});
 await h.api.activityPhotoUploaded({data:{name:'activity-tests/sample.jpg',contentType:'image/jpeg'}});
 await h.api.activityPhotoUploaded(e);await h.api.activityPhotoUploaded(e);
 const ev=[...h.docs.entries()].filter(([k])=>k.startsWith('activityEvents/'));assert.equal(ev.length,1);assert.equal(ev[0][1].type,'photo');
});
test('owner test photo is synthetic, rate limited and delivered through normal push pipeline',async()=>{
 const h=mock();h.docs.set('staff/o',{active:true,role:'owner'});h.docs.set('staff/f',{active:true,role:'field'});
 h.docs.set('activityConfig/main',{pushEnabled:true,photoPushEnabled:true,recipientUid:'o'});
 await assert.rejects(h.api.activityTestPhoto(h.req('f')),e=>e.code==='permission-denied');
 await assert.rejects(h.api.activityTestPhoto(h.req('o')),e=>e.code==='failed-precondition');
 h.docs.set('activityPushTokens/t',{uid:'o',token:'synthetic token'});
 const result=await h.api.activityTestPhoto(h.req('o'));assert.equal(result.ok,true);
 assert.match(h.calls[0][1],/^activity-tests\/sample-/);assert.ok(h.calls[0][2]>0);
 const event=h.docs.get('activityEvents/'+result.eventId);assert.equal(event.type,'photoTest');
 assert.equal([...h.docs.keys()].filter(k=>k.startsWith('jobs/')).length,0);
 await h.api.activityNotify({data:{data:()=>event},params:{eventId:result.eventId}});
 assert.equal(h.calls[1][0],'push');assert.equal(h.calls[1][1].data.title,'TEST: Photo uploaded');
 await assert.rejects(h.api.activityTestPhoto(h.req('o')),e=>e.code==='resource-exhausted');
});

test('private notification action enforces designated owner and claims once',async()=>{
 const h=mock();h.docs.set('staff/o',{active:true,role:'owner'});h.docs.set('staff/s',{active:true,role:'supervisor'});h.docs.set('staff/x',{active:true,role:'owner'});
 h.docs.set('activityConfig/main',{recipientUid:'o',pushEnabled:true,photoPushEnabled:true,vapidKey:'test-key'});
 for(const [id,uid] of [['one','o'],['two','s'],['three','x']]){
  h.docs.set('activityPushRequests/'+id,{uid,action:'config'});
  await h.api.activityPushRequest({params:{requestId:id}});
 }
 assert.equal(h.docs.get('activityPushRequests/one').status,'succeeded');
 assert.equal(h.docs.get('activityPushRequests/one').result.vapidKey,'test-key');
 assert.equal(h.docs.get('activityPushRequests/two').errorCode,'permission-denied');
 assert.equal(h.docs.get('activityPushRequests/three').errorCode,'failed-precondition');
 h.docs.set('activityPushRequests/r',{uid:'o',action:'register',token:'synthetic-push-token-01234567890123456789'});
 await h.api.activityPushRequest({params:{requestId:'r'}});
 assert.equal(h.docs.get('activityPushRequests/r').status,'succeeded');
 assert.equal(h.docs.get('activityPushRequests/r').token,null);
 h.docs.set('activityPushRequests/t',{uid:'o',action:'test'});
 await h.api.activityPushRequest({params:{requestId:'t'}});
 await h.api.activityPushRequest({params:{requestId:'t'}});
 assert.equal(h.docs.get('activityPushRequests/t').status,'succeeded');
 assert.equal(h.calls.filter(x=>x[0]==='photo').length,1);
 h.docs.set('activityPushRequests/bad',{uid:'o',action:'constructor'});
 await h.api.activityPushRequest({params:{requestId:'bad'}});
 assert.equal(h.docs.get('activityPushRequests/bad').errorCode,'invalid-argument');
});

test('private signal validates current document, rejects replay and revoked staff',async()=>{
 const h=mock();h.docs.set('staff/s',{active:true,role:'supervisor',name:'Synthetic'});
 const emit=async(action,at=h.now(),save=true)=>{
   const signal={action,clientId:'test-tab-1',createdAt:at,reason:'hidden'};
   if(save)h.docs.set('activitySignals/s',signal);
   await h.api.activitySignal({params:{uid:'s'},data:{after:{data:()=>({...signal,createdAt:{toMillis:()=>at}})}}});
 };
 await emit('pulse');const started=h.now();
 h.tick(180000);await emit('pulse');assert.equal(h.docs.get('activity/s').activeMs,180000);
 await emit('pulse',started,false);assert.equal(h.docs.get('activity/s').activeMs,180000);
 h.tick(15000);await emit('stop');assert.equal(h.docs.get('activity/s').active,false);
 assert.equal(h.docs.get('activity/s').activeMs,195000);
 await emit('pulse',started,false);assert.equal(h.docs.get('activity/s').active,false);
 h.docs.set('staff/s',{active:false,role:'supervisor'});h.tick(180000);await emit('pulse');
 assert.equal(h.docs.get('activity/s').active,false);
});

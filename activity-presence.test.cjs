const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync('activity-presence.js','utf8').replaceAll('import(SDK+','__import(SDK+');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function harness(enabled,role,pulseError){
 let now=Date.parse('2026-12-26T15:00:00Z'),callbacks=[],docEvents={},winEvents={},calls=[],subs=[],queries=[],imports=0,intervals=[];
 let storage=new Map(),doc={visibilityState:'visible',addEventListener:(n,f)=>docEvents[n]=f},nav={onLine:true};
 class Clock extends Date {static now(){return now;}}
 const store={mode:'firebase',user:role?{uid:role+'-uid',role}:null,onChange:f=>callbacks.push(f)};
 const IO={esc:s=>String(s??'').replaceAll('<','&lt;'),role:()=>store.user?.role,views:{today:{render:()=>'<p>Today</p>'}},state:{view:role==='owner'?'team':'today'},actions:{},render(){}};
 const win={IO,IO_CONFIG:{activityTrackingEnabled:enabled},addEventListener:(n,f)=>winEvents[n]=f};
 const fakeModules={
  'firebase-app.js':{getApp:()=>({})},
  'firebase-firestore.js':{getFirestore:()=>({}),collection:(d,n)=>({name:n}),query:(x,...filters)=>({...x,filters}),where:(...args)=>args,limit:n=>n,getDocsFromServer:async q=>{queries.push(q);return {docs:[{data:()=>({uid:'s',name:'David <test>',activeMs:120000,sessions:1})},{data:()=>({uid:'s',name:'David <test>',activeMs:180000,sessions:2})}]};},onSnapshot:(target,opts,next,fail)=>{let s={target,next,fail,dead:false};subs.push(s);return()=>s.dead=true;}},
  'firebase-functions.js':{getFunctions:()=>({}),httpsCallable:(f,name)=>async data=>{calls.push({name,data,role:store.user?.role});if(name==='activityPulse'&&pulseError)throw pulseError;return {data:{active:name==='activityPulse'}};}}
 };
 vm.runInNewContext(code,{window:win,IOStore:store,document:doc,navigator:nav,Date:Clock,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},crypto:{randomUUID:()=> 'synthetic-client-id'},setInterval:f=>intervals.push(f),__import:async url=>{imports++;return fakeModules[url.split('/').at(-1)];}});
 function setUser(u){store.user=u;callbacks.forEach(f=>f());}
 setUser(store.user);
 function snapshot(name,rows,cache=false){let s=subs.filter(s=>s.target.name===name&&!s.dead).at(-1);assert.ok(s);s.next({metadata:{fromCache:cache},docs:rows.map(r=>({data:()=>r}))});}
 return {api:win.IOActivity,IO,doc,nav,store,setUser,calls,subs,queries,docEvents,winEvents,intervals,imports:()=>imports,clock:ms=>now+=ms,snapshot};
}
test('disabled rollout registers no listeners, network imports or timer',()=>{
 let h=harness(false,'supervisor');assert.equal(h.api.enabled,false);assert.equal(h.imports(),0);
 assert.equal(Object.keys(h.docEvents).length,0);assert.equal(h.intervals.length,0);assert.equal(h.api.memberHtml('x',true,true),'');
});
test('staff tracking requires notice acknowledgment, records foreground pulses, and stops on hiding',async()=>{
 let h=harness(true,'supervisor');
 assert.match(h.IO.views.today.render({}),/Acknowledge notice/);
 h.docEvents.pointerdown();await flush();assert.equal(h.calls.length,0);
 h.IO.actions['ack-activity']();await flush();assert.equal(h.calls[0].name,'activityPulse');
 h.clock(30000);h.intervals[0]();await flush();assert.equal(h.calls.filter(x=>x.name==='activityPulse').length,1);
 h.clock(30000);h.intervals[0]();await flush();assert.equal(h.calls.filter(x=>x.name==='activityPulse').length,2);
 h.doc.visibilityState='hidden';h.docEvents.visibilitychange();await flush();assert.equal(h.calls.at(-1).name,'activityStop');
 h.clock(60000);h.intervals[0]();await flush();assert.equal(h.calls.filter(x=>x.name==='activityPulse').length,2);
});
test('staff inactivity stops the session; logout never intercepts normal authentication',async()=>{
 let h=harness(true,'field');h.IO.actions['ack-activity']();await flush();
 h.clock(301000);h.intervals[0]();await flush();assert.equal(h.calls.at(-1).data.reason,'idle');
 h.setUser(null);assert.equal(h.IO.actions['sign-out'],undefined);
 h.docEvents.pointerdown();await flush();assert.equal(h.calls.length,2);
});
test('owner receives verified snapshots only, status is role gated and stale is not active',async()=>{
 let h=harness(true,'owner');h.api.watchTeam();await flush();
 assert.equal(h.calls.length,0);assert.match(h.api.memberHtml('s',true,true),/Loading/);
 h.snapshot('activity',[{uid:'s',active:true,startedAt:Date.parse('2026-12-26T14:59:00Z'),lastSeenAt:Date.parse('2026-12-26T15:00:00Z'),activeMs:60000}],true);
 h.snapshot('activityDaily',[{uid:'s',activeMs:120000}]);assert.match(h.api.memberHtml('s',true,true),/Loading/);
 h.snapshot('activity',[{uid:'s',active:true,startedAt:Date.parse('2026-12-26T14:59:00Z'),lastSeenAt:Date.parse('2026-12-26T15:00:00Z'),activeMs:60000}]);
 assert.match(h.api.memberHtml('s',true,true),/Active now/);assert.match(h.api.memberHtml('s',true,true),/Today: 0h 2m/);
 h.clock(120000);assert.match(h.api.memberHtml('s',true,true),/Not active/);
 h.nav.onLine=false;assert.match(h.api.memberHtml('s',true,true),/unavailable/);
 h.setUser({uid:'worker',role:'field'});assert.equal(h.api.memberHtml('s',true,true),'');assert.ok(h.subs.every(s=>s.dead));
});
test('late SDK result never sends a former employee session under a new login',async()=>{
 let h=harness(true,'field');h.IO.actions['ack-activity']();h.setUser({uid:'other',role:'supervisor'});await flush();assert.equal(h.calls.length,0);
});

test('owner dashboard releases both subscriptions immediately when hidden and reopens when visible',async()=>{
 let h=harness(true,'owner');h.api.watchTeam();await flush();assert.equal(h.subs.length,2);
 h.doc.visibilityState='hidden';h.docEvents.visibilitychange();assert.ok(h.subs.every(s=>s.dead));
 h.intervals[0]();await flush();assert.equal(h.subs.length,2);
 h.doc.visibilityState='visible';h.docEvents.visibilitychange();await flush();assert.equal(h.subs.filter(s=>!s.dead).length,2);
});
test('server-disabled tracking stops retries; transient failures back off for five minutes',async()=>{
 let denied=harness(true,'field',{code:'functions/failed-precondition'});
 denied.IO.actions['ack-activity']();await flush();
 denied.clock(120000);denied.docEvents.pointerdown();await flush();assert.equal(denied.calls.length,1);
 denied.clock(600000);denied.docEvents.pointerdown();await flush();assert.equal(denied.calls.length,1);
 let transient=harness(true,'field',{code:'functions/unavailable'});
 transient.IO.actions['ack-activity']();await flush();
 transient.clock(299000);transient.docEvents.pointerdown();await flush();assert.equal(transient.calls.length,1);
 transient.clock(1000);transient.docEvents.pointerdown();await flush();assert.equal(transient.calls.length,2);
 transient.clock(599000);transient.docEvents.pointerdown();await flush();assert.equal(transient.calls.length,2);
});

test('owner report reuses daily snapshot; weekly report only queries on demand and clears on role change',async()=>{
 const h=harness(true,'owner');h.api.watchTeam();await flush();assert.equal(h.queries.length,0);
 h.snapshot('activityDaily',[{uid:'s',name:'David <test>',activeMs:120000,sessions:1}]);
 assert.match(h.api.reportHtml(),/David &lt;test>/);assert.match(h.api.reportHtml(),/0h 2m/);
 h.IO.actions['activity-weekly']();await flush();assert.equal(h.queries.length,1);
 assert.deepEqual(Array.from(h.queries[0].filters[0]),['day','>=','2026-12-14']);
 assert.deepEqual(Array.from(h.queries[0].filters[1]),['day','<=','2026-12-20']);
 assert.match(h.api.reportHtml(),/0h 5m · 3 starts/);
 h.intervals[0]();await flush();assert.equal(h.queries.length,1);
 h.setUser({uid:'worker',role:'field'});assert.equal(h.api.reportHtml(),'');
 h.IO.actions['activity-weekly']();await flush();assert.equal(h.queries.length,1);
});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
require('./activity-badge.js');
const B=globalThis.IOBadge, tick=()=>new Promise(r=>setImmediate(r));
const alert=(id,title='Photo uploaded')=>({eventId:id,title,at:Date.now()});
const banner=(id,closed)=>({title:'Photo uploaded',data:{activity:true,eventId:id,at:Date.now()},close:()=>closed.push(id)});
test('mark read is immediate, durable, replay-safe and preserves concurrently arriving alerts',async()=>{
 let state=B.mutate(null,'add',alert('a')),hold,started,events={},closed=[],messages=[],toasts=[],badges=[],memory=new Map(),change;
 const IO={esc:String,actions:{},state:{view:'settings'},render(){},toast:(m,e)=>toasts.push([m,!!e])};
 const IOStore={mode:'firebase',user:null,onChange:f=>change=f};
 const Bmock={...B,async update(action,payload,prior){
   if(action==='readThrough'){await new Promise(r=>{hold=r;started=true});}
   state=B.mutate(state,action,payload,prior);return state;
 },badge:async n=>(badges.push(n),true)};
 const oldTime=Date.now()-10000,newTime=Date.now()+10000;
 const reg={active:{postMessage:m=>messages.push(m)},getNotifications:async()=>[{...banner('a',closed),data:{activity:true,eventId:'a',at:oldTime}},{...banner('b',closed),data:{activity:true,eventId:'b',at:newTime}}]};
 // Prevent automatic OS recovery of b before the click; deliver it while the save is pending.
 let recover=false;Bmock.notifications=async()=>recover?[alert('a'),alert('b')]:[];
 const root={IO,IO_CONFIG:{activityPushEnabled:true},IOBadge:Bmock,location:{href:'https://example.test/inside-out-qc/'}};
 const navigator={onLine:false,serviceWorker:{getRegistration:async()=>reg,addEventListener:(n,f)=>events[n]=f}};
 const ctx={window:root,IOStore,navigator,document:{addEventListener(){}},localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)},URL,Date,Promise,Set,setTimeout,clearTimeout,console};
 vm.runInNewContext(fs.readFileSync('activity-push.js','utf8'),ctx);
 IOStore.user={role:'owner',uid:'owner'};change();await tick();await tick();
 assert.equal(root.IOPush.unread(),1);assert.match(root.IOPush.settingsHtml(),/Mark all read/);
 const pending=IO.actions['alerts-read']();assert.equal(root.IOPush.unread(),0);assert.match(root.IOPush.settingsHtml(),/Marking…/);
 await tick();assert.equal(started,true);
 events.message({data:{type:'iohs-alert-updated',event:{...alert('b'),at:newTime}}});
 await IO.actions['alerts-read']();hold();await pending;await tick();await tick();
 assert.deepEqual(closed,['a']);assert.equal(messages[0].type,'iohs-inbox-change');assert.deepEqual(Array.from(messages[0].payload.ids),['a']);
 assert.equal(root.IOPush.unread(),1);assert.match(root.IOPush.settingsHtml(),/Mark all read/);
 assert.equal(state.items.find(x=>x.id==='a').read,true);
 assert.equal(state.items.find(x=>x.id==='b').read,false);
 recover=true;await IO.actions['alerts-refresh']();await tick();
 assert.equal(root.IOPush.unread(),1);assert.equal(badges.at(-1),1);
 const second=IO.actions['alerts-read']();await tick();hold();await second;
 assert.equal(root.IOPush.unread(),0);assert.match(root.IOPush.settingsHtml(),/No unread notifications/);assert.equal(badges.at(-1),0);
 assert.deepEqual(toasts.at(-1),['All notifications marked read.',false]);
 assert.equal(B.count(JSON.parse(memory.get('iohs_alert_mirror_v2_owner'))),0);
 IO.actions['alerts-filter']({getAttribute:()=> 'all'});assert.match(root.IOPush.settingsHtml(),/data-id="a"/);
 const deleting=IO.actions['alerts-delete']({getAttribute:()=> 'a'});
 assert.doesNotMatch(root.IOPush.settingsHtml(),/data-id="a"/);await deleting;
 await IO.actions['alerts-refresh']();await tick();assert.doesNotMatch(root.IOPush.settingsHtml(),/data-id="a"/);
 assert.ok(JSON.parse(memory.get('iohs_alert_mirror_v2_owner')).deleted.includes('a'));
 assert.deepEqual(toasts.filter(x=>x[0]==='Notification deleted.'),[['Notification deleted.',false]]);
});
test('background worker closes only selected items and keeps badge for other alerts',async()=>{
 const handlers={},closed=[],counts=[],messages=[];
 let state=B.mutate(null,'merge',[alert('a'),alert('b')]);
 const self={addEventListener:(n,f)=>handlers[n]=f,registration:{getNotifications:async()=>[banner('a',closed),banner('b',closed)]},clients:{matchAll:async()=>[{postMessage:m=>messages.push(m)}]},IO_CONFIG:{firebase:{}},IOBadge:{...B,update:async(action,payload)=>(state=B.mutate(state,action,payload)),badge:async n=>counts.push(n)}};
 vm.runInNewContext(fs.readFileSync('activity-push-sw.js','utf8'),{self,URL,Set,Date,Promise,importScripts(){},firebase:{initializeApp(){},messaging(){return{onBackgroundMessage(){}}}}});
 let done;handlers.message({data:{type:'iohs-mark-read-items',ids:['a']},waitUntil:p=>done=p});await done;
 assert.deepEqual(closed,['a']);assert.deepEqual(counts,[1]);assert.equal(messages[0].type,'iohs-alert-updated');
 assert.equal(state.items.find(e=>e.id==='a').read,true);assert.equal(state.items.find(e=>e.id==='b').read,false);
});
test('read cutoff handles delayed recovery and deletion markers win across stale storage and restart',()=>{
 const now=Date.now(),old={eventId:'old',title:'Photo uploaded',at:now-1000},late={eventId:'late',title:'Photo uploaded',at:now-500},fresh={eventId:'fresh',title:'Employee active',at:now+1000};
 let state=B.mutate(null,'add',old);state=B.mutate(state,'readThrough',{at:now,ids:['old']});
 state=B.mutate(state,'merge',[late,fresh]);assert.equal(B.count(state),1);
 const stale=JSON.parse(JSON.stringify(state));
 state=B.mutate(state,'deleteIds',['old','fresh']);assert.deepEqual(state.items.map(x=>x.id),['late']);assert.equal(B.count(state),0);
 state=B.mutate(stale,'merge',[old,fresh],JSON.parse(JSON.stringify(state)));assert.deepEqual(state.items.map(x=>x.id),['late']);
 assert.deepEqual(state.deleted,['old','fresh']);
});
test('background delete removes one banner, leaves new alert and suppresses replay',async()=>{
 const handlers={},closed=[],counts=[];
 let state=B.mutate(null,'merge',[alert('a'),alert('b')]);
 const self={addEventListener:(n,f)=>handlers[n]=f,registration:{getNotifications:async()=>[banner('a',closed),banner('b',closed)]},clients:{matchAll:async()=>[]},IO_CONFIG:{firebase:{}},IOBadge:{...B,update:async(action,payload)=>(state=B.mutate(state,action,payload)),badge:async n=>counts.push(n)}};
 vm.runInNewContext(fs.readFileSync('activity-push-sw.js','utf8'),{self,URL,Set,Date,Promise,importScripts(){},firebase:{initializeApp(){},messaging(){return{onBackgroundMessage(){}}}}});
 let done;handlers.message({data:{type:'iohs-inbox-change',action:'deleteIds',payload:['a']},waitUntil:p=>done=p});await done;
 assert.deepEqual(closed,['a']);assert.deepEqual(counts,[1]);assert.deepEqual(B.mutate(state,'add',alert('a')).items.map(e=>e.id),['b']);
});
test('live settings refresh does not replace a control during a touch, nor rebuild identical settings',()=>{
 let writes=0,html='',held=false;const view={set innerHTML(v){writes++;html=v;},get innerHTML(){return html;}};
 const elements={view,title:{},back:{},topbar:{}};
 const window={scrollY:0,scrollTo(){},IOPush:{deferRender:()=>held}};
 vm.runInNewContext(fs.readFileSync('ui-common.js','utf8'),{window,document:{getElementById:id=>elements[id]},console});
 const IO=window.IO;IO.state.view='settings';let text='a';IO.views.settings={title:'Settings',render:()=>text};IO.hydrateThumbs=()=>{};
 IO.render(true);assert.equal(writes,1);
 IO.render(false);assert.equal(writes,1);
 held=true;text='b';IO.render(false);assert.equal(writes,1);assert.equal(html,'a');
 held=false;IO.render(false);assert.equal(writes,2);assert.equal(html,'b');
});
test('notification touch handlers hold the actual settings renderer until the tap has ended',async()=>{
 const handlers={},timers=new Map();let serial=0;
 const IO={esc:String,actions:{},state:{view:'settings'},render(){}},root={IO,IO_CONFIG:{activityPushEnabled:true},IOBadge:B};
 const ctx={window:root,IOStore:{mode:'firebase',user:null,onChange(){}},navigator:{},document:{addEventListener:(n,f)=>handlers[n]=f},Date,Promise,Set,console,setTimeout:f=>(timers.set(++serial,f),serial),clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(fs.readFileSync('activity-push.js','utf8'),ctx);
 handlers.pointerdown({target:{closest:()=>({})}});assert.equal(root.IOPush.deferRender(),true);
 handlers.pointerup();assert.equal(root.IOPush.deferRender(),true);
 for(const fn of [...timers.values()])fn();
 assert.equal(root.IOPush.deferRender(),false);
});

test('real Overview inbox appears before project metrics, opens history and deletes; Settings keeps its independent protected setup form',async()=>{
 // Use the production router, notification script and Settings view together.
 // The real Settings form intentionally ignores non-forced whole-view renders.
 let writes=0,panelWrites=0,phoneWrites=0,screen='',panelHtml='',phoneHtml='',change,navRenders=0;
 const panel={set innerHTML(v){panelWrites++;panelHtml=v;},get innerHTML(){return panelHtml;}};
 const phone={set innerHTML(v){phoneWrites++;phoneHtml=v;},get innerHTML(){return phoneHtml;}};
 const view={set innerHTML(v){writes++;screen=v;
   const n=v.indexOf('<div id="iohs-notification-panel">'),people=v.indexOf('<div class="card"><b>People'),p=v.indexOf('<div id="iohs-push-panel">'),backup=v.indexOf('<div class="card"><b>Backup'),device=v.indexOf('<div class="card"><b>This phone');
   if(n>=0){
     const metrics=v.indexOf('<div class="workflow-metrics">');
     assert.ok(n<metrics&&people<0&&p<0,'inbox above dashboard metrics');
     panelHtml=v.slice(n+'<div id="iohs-notification-panel">'.length,metrics-6);delete panel._ioPushHtml;
   }else{
     assert.ok(people>=0&&people<p&&p<backup&&backup<device,'Settings keeps requested remaining order');
     phoneHtml=v.slice(p+'<div id="iohs-push-panel">'.length,backup-6);delete phone._ioPushHtml;
   }
 },get innerHTML(){return screen;}};
 const input={value:'Unsaved typed name'};
 const elements={view,title:{},back:{},topbar:{},'iohs-notification-panel':panel,'iohs-push-panel':phone,'set-ownerName':input,toast:{}};
 const document={getElementById:id=>id==='iohs-notification-panel'&&!screen.includes('id="iohs-notification-panel"')?undefined:id==='iohs-push-panel'&&!screen.includes('id="iohs-push-panel"')?undefined:elements[id],addEventListener(){}};
 const eventTime=Date.now()-1000;
 let persisted=B.mutate(null,'merge',[{eventId:'a',title:'Photo uploaded',at:eventTime},{eventId:'b',title:'Employee active',at:eventTime}]);
 const memory=new Map();
 const IOStore={mode:'firebase',user:{uid:'owner',role:'owner'},pending:0,jobsReady:true,jobs:()=>[],settings:()=>({ownerName:'Saved owner'}),onChange:f=>change=f};
 const window={IO_CONFIG:{activityPushEnabled:true},IOBadge:{...B,update:async(a,p,prior)=>(persisted=B.mutate(persisted,a,p,prior)),badge:async()=>true},scrollY:0,scrollTo(){},location:{href:'https://example.test/inside-out-qc/'}};
 const swEvents={};const ctx={window,document,IOStore,IOJobs:require('./jobs-model.js'),navigator:{onLine:false,serviceWorker:{addEventListener:(n,f)=>swEvents[n]=f,getRegistration:async()=>null}},localStorage:{getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)},Date,Promise,Set,URL,setTimeout,clearTimeout,console};
 vm.runInNewContext(fs.readFileSync('ui-common.js','utf8'),ctx);
 vm.runInNewContext(fs.readFileSync('owner-ui.js','utf8'),ctx);
 vm.runInNewContext(fs.readFileSync('activity-push.js','utf8'),ctx);
 const IO=window.IO;IO.hydrateThumbs=()=>{};IO.renderNav=()=>navRenders++;IO.toast=()=>{};
 IO.go('overview',{}, {root:true});await tick();await tick();
 assert.equal(IO.views.settings.form,true);assert.equal(writes,1);
 IOStore.jobsReady=false;assert.match(IO.views.overview.render(),/iohs-notification-panel[\s\S]*Loading projects/);IOStore.jobsReady=true;
 assert.match(panelHtml,/All alerts \(2\)/);assert.equal(window.IOPush.unread(),2);
 assert.doesNotMatch(panelHtml,/Phone &amp; desktop alerts/);assert.equal(phoneWrites,0);
 IO.actions['alerts-filter']({getAttribute:()=> 'all'});
 assert.match(panelHtml,/data-filter="all" aria-pressed="true"/);
 assert.match(panelHtml,/data-id="a"/);
 const mark=IO.actions['alerts-read']();assert.match(panelHtml,/No unread notifications/);await mark;
 assert.match(panelHtml,/Notifications · 0 unread/);
 IO.actions['alerts-filter']({getAttribute:()=> 'all'});assert.match(panelHtml,/data-id="a"/);
 await IO.actions['alerts-delete']({getAttribute:()=> 'a'});
 assert.doesNotMatch(panelHtml,/data-id="a"/);assert.match(panelHtml,/All alerts \(1\)/);
 await IO.actions['alerts-refresh']();assert.doesNotMatch(panelHtml,/data-id="a"/);
 assert.equal(writes,1);assert.equal(input.value,'Unsaved typed name');assert.ok(panelWrites>3);assert.ok(navRenders>1);assert.equal(phoneWrites,0,'dashboard actions do not rebuild phone controls');
 IO.go('settings',{}, {root:true});assert.equal(writes,2);assert.doesNotMatch(screen,/iohs-notification-panel/);assert.match(phoneHtml,/Phone &amp; desktop alerts/);
 const phoneInitialWrites=phoneWrites;IO.render(false);assert.equal(writes,2);assert.equal(input.value,'Unsaved typed name');
 // A delivered-notification click must route the owner to the dashboard.
 swEvents.message({data:{type:'iohs-open-alerts'}});assert.equal(IO.state.view,'overview');assert.equal(writes,3);assert.equal(phoneWrites,phoneInitialWrites);
 assert.match(panelHtml,/All alerts \(1\)/);
 IOStore.user={uid:'field',role:'supervisor'};const field=IO.views.settings.render();assert.match(IO.views.overview.render(),/access required/);assert.match(field,/This phone/);assert.doesNotMatch(field,/iohs-notification-panel|iohs-push-panel|<b>People<\/b>|<b>Backup<\/b>/);
});


test('overview displays five recent alerts initially, loads more on demand and routes its unread badge to Overview',async()=>{
 const events=Array.from({length:7},(_,i)=>({eventId:'item-'+i,title:'Photo uploaded',at:Date.now()-1000-i}));
 const persisted=B.mutate(null,'merge',events);
 const IO={esc:String,actions:{},views:{overview:{nav:'overview'}},state:{view:'overview',stack:[]},role:()=> 'owner',render(){},toast(){}};
 const nav={innerHTML:''},view={dataset:{}},app={classList:{toggle(){}}},sync={};
 const nodes={nav,view,app,sync};
 const root={IO,IO_CONFIG:{activityPushEnabled:true},IOBadge:{...B,update:async(a,p,prior)=>B.mutate(persisted,a,p,prior),badge:async()=>true},addEventListener(){},location:{href:'https://example.test/inside-out-qc/'}};
 const IOStore={mode:'firebase',user:{uid:'owner',role:'owner'},onChange(){},jobs:()=>[],init:()=>new Promise(()=>{})};
 const ctx={window:root,IOStore,IOJobs:{flags:()=>[]},navigator:{onLine:false},document:{getElementById:id=>nodes[id],addEventListener(){}},localStorage:{getItem:()=>null,setItem(){}},Date,Promise,Set,URL,setTimeout,clearTimeout,setInterval(){},console};
 vm.runInNewContext(fs.readFileSync('activity-push.js','utf8'),ctx);vm.runInNewContext(fs.readFileSync('app.js','utf8'),ctx);
 await tick();await tick();const html=root.IOPush.notificationsHtml();
 assert.equal((html.match(/data-action="alerts-delete"/g)||[]).length,5);assert.match(html,/Show more/);
 IO.actions['alerts-more']();assert.equal((root.IOPush.notificationsHtml().match(/data-action="alerts-delete"/g)||[]).length,7);
 IO.renderNav();assert.match(nav.innerHTML,/data-view="overview">[\s\S]*?Overview<\/span><span class="badge">7<\/span>/);
 assert.doesNotMatch(nav.innerHTML,/data-view="settings">[\s\S]*?Settings<\/span><span class="badge">/);
});

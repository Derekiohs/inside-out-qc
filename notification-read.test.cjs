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

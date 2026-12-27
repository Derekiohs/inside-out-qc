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
   if(action==='readIds'){await new Promise(r=>{hold=r;started=true});}
   state=B.mutate(state,action,payload,prior);return state;
 },badge:async n=>(badges.push(n),true)};
 const reg={active:{postMessage:m=>messages.push(m)},getNotifications:async()=>[banner('a',closed),banner('b',closed)]};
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
 events.message({data:{type:'iohs-alert-updated',event:alert('b')}});
 await IO.actions['alerts-read']();hold();await pending;await tick();await tick();
 assert.deepEqual(closed,['a']);assert.equal(messages[0].type,'iohs-mark-read-items');assert.deepEqual(Array.from(messages[0].ids),['a']);
 assert.equal(root.IOPush.unread(),1);assert.match(root.IOPush.settingsHtml(),/Mark all read/);
 assert.equal(state.items.find(x=>x.id==='a').read,true);
 assert.equal(state.items.find(x=>x.id==='b').read,false);
 recover=true;await IO.actions['alerts-refresh']();await tick();
 assert.equal(root.IOPush.unread(),1);assert.equal(badges.at(-1),1);
 const second=IO.actions['alerts-read']();await tick();hold();await second;
 assert.equal(root.IOPush.unread(),0);assert.match(root.IOPush.settingsHtml(),/All read/);assert.equal(badges.at(-1),0);
 assert.deepEqual(toasts.at(-1),['All notifications marked read.',false]);
 assert.equal(B.count(JSON.parse(memory.get('iohs_alert_mirror_v2_owner'))),0);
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

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=p=>fs.readFileSync(p,'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
test('all literal UI action identifiers are registered, and change handlers resolve',()=>{
 const files=['app.js','ui-common.js','field-ui.js','owner-ui.js','team-ui.js','calendar-ui.js','templates-ui.js','crm-ui.js','activity-presence.js','activity-push.js','index.html'];
 const joined=files.map(source).join('\n');
 const refs=new Set([...joined.matchAll(/data-action="([\w-]+)"/g)].map(m=>m[1]));
 const defs=new Set([...joined.matchAll(/IO\.actions(?:\[\s*['"]([\w-]+)['"]\s*\]|\.([\w-]+))\s*=/g)].map(m=>m[1]||m[2]));
 assert.ok(refs.size>=68);assert.deepEqual([...refs].filter(x=>!defs.has(x)),[]);
 const changeRefs=[...joined.matchAll(/data-change="([\w-]+)"/g)].map(m=>m[1]);
 const changeDefs=new Set([...joined.matchAll(/IO\.changes(?:\[\s*['"]([\w-]+)['"]\s*\]|\.([\w-]+))\s*=/g)].map(m=>m[1]||m[2]));
 assert.ok(changeRefs.every(x=>changeDefs.has(x)));
});
test('shared dispatch provides press feedback, rejects disabled controls and reports errors',async()=>{
 const events={},failures=[],timers=[],IO={esc:String,actions:{},views:{},fail:e=>failures.push(e.message)};
 const root={IO,addEventListener(){}};
 vm.runInNewContext(source('app.js'),{window:root,document:{addEventListener:(n,f)=>events[n]=f},navigator:{},IOStore:{onChange(){},init:()=>new Promise(()=>{})},setTimeout:f=>(timers.push(f),timers.length),clearTimeout(){},setInterval(){},Promise,console});
 let calls=0;IO.actions.demo=()=>calls++;
 function click(disabled=false,aria='false'){
  const pressed=new Set(),el={disabled,tagName:'BUTTON',getAttribute:n=>n==='data-action'?'demo':n==='aria-disabled'?aria:null,closest:()=>null,classList:{add:x=>pressed.add(x),remove:x=>pressed.delete(x)}};
  events.click({target:{closest:()=>el},stopPropagation(){},preventDefault(){}});
  return pressed;
 }
 const pressed=click();assert.equal(calls,1);assert.ok(pressed.has('io-action-pressed'));
 timers.at(-1)();assert.equal(pressed.size,0);
 assert.equal(click(true).size,0);assert.equal(click(false,'true').size,0);assert.equal(calls,1);
 IO.actions.demo=()=>Promise.reject(Error('asynchronous failure'));click();await tick();assert.deepEqual(failures,['asynchronous failure']);
});
test('inbox refresh shows pending, completion, failure and offline results',async()=>{
 let change,resolveQuery,rejectQuery,queries=0,notifications=[];
 const IO={esc:String,actions:{},state:{view:'settings'},render(){},toast:(m,err)=>notifications.push([m,!!err])};
 const IOStore={mode:'firebase',user:null,onChange:f=>change=f};
 const fsdk={getFirestore:()=>({}),query:()=>({}),collection:()=>({}),where:()=>({}),orderBy:()=>({}),limit:()=>({}),getDocsFromServer:()=>{queries++;return new Promise((r,j)=>{resolveQuery=r;rejectQuery=j;});}};
 const root={IO,IO_CONFIG:{activityPushEnabled:true},IOBadge:{mutate:s=>s||{items:[]},update:async()=>({items:[]}),count:()=>0,badge:async()=>true,notifications:async()=>[]},location:{href:'https://example.test/inside-out-qc/'}};
 const navigator={onLine:true,serviceWorker:{getRegistration:async()=>null,addEventListener(){}}};
 const ctx={window:root,IOStore,navigator,document:{addEventListener(){}},localStorage:{getItem:()=>null,setItem(){}},URL,Date,Promise,setTimeout,clearTimeout,console,mockImport:async u=>u.endsWith('firebase-app.js')?{getApp:()=>({})}:fsdk};
 // Replace only browser SDK imports with stubs; exercise the actual refresh state machine.
 vm.runInNewContext(source('activity-push.js').replaceAll('import(SDK+','mockImport(SDK+'),ctx);
 IOStore.user={uid:'owner-test',role:'owner'};change();await tick();await tick();
 assert.match(root.IOPush.settingsHtml(),/Refreshing inbox…/);assert.match(root.IOPush.settingsHtml(),/disabled aria-busy="true"/);
 resolveQuery({docs:[]});await tick();await tick();assert.match(root.IOPush.settingsHtml(),/Refreshed at /);
 const p=IO.actions['alerts-refresh']();await tick();assert.match(root.IOPush.settingsHtml(),/Refreshing…/);
 const duplicate=IO.actions['alerts-refresh']();await tick();assert.equal(queries,2);
 resolveQuery({docs:[]});await Promise.all([p,duplicate]);assert.match(root.IOPush.settingsHtml(),/Refreshed at /);assert.match(root.IOPush.settingsHtml(),/0 recent alerts/);assert.deepEqual(notifications.at(-1),['Inbox refreshed.',false]);
 const f=IO.actions['alerts-refresh']();await tick();rejectQuery(Error('network'));await f;
 assert.match(root.IOPush.settingsHtml(),/Refresh failed/);assert.deepEqual(notifications.at(-1),['Could not refresh inbox. Try again.',true]);
 navigator.onLine=false;await IO.actions['alerts-refresh']();assert.match(root.IOPush.settingsHtml(),/Offline · reconnect/);assert.equal(queries,3);
});

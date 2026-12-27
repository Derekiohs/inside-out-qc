const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const mediaCode=fs.readFileSync('media.js','utf8');
function mediaHarness({decode=true,encode=true}={}){
  let size,closed=false,clicked=[];
  const input={files:[{name:'synthetic.jpg'}],click(){clicked.push(this.id);this.onchange();}};
  const canvas={getContext:()=>({fillRect(){},drawImage(){size=[canvas.width,canvas.height];}}),toBlob(cb,type){cb(encode?new Blob(['test'],{type}):null);}};
  const w={createImageBitmap:async()=>{if(!decode)throw Error('unsupported');return {width:4000,height:3000,close(){closed=true;}}}};
  class Img{set src(x){this.onerror();}}
  vm.runInNewContext(mediaCode,{window:w,createImageBitmap:w.createImageBitmap,document:{createElement:()=>canvas,getElementById:id=>({...input,id})},Image:Img,URL,navigator:{}});
  return {api:w.IOMedia,size:()=>size,closed:()=>closed,clicked};
}
test('photo normalization produces a portable JPEG and bounds dimensions',async()=>{
  const h=mediaHarness();const jpeg=await h.api.shrinkPhoto(new Blob(['png'],{type:'image/png'}));
  assert.equal(jpeg.type,'image/jpeg');assert.deepEqual(h.size(),[1600,1200]);assert.equal(h.closed(),true);
  await h.api.pick('photo',true);assert.equal(h.clicked[0],'library-photo');await h.api.pick('photo');assert.equal(h.clicked[1],'cam-photo');
});
test('unsupported photo and failed encoder reject rather than creating unreadable proof',async()=>{
  await assert.rejects(mediaHarness({decode:false}).api.shrinkPhoto(new Blob(['bad'],{type:'image/heic'})),/cannot be converted/);
  await assert.rejects(mediaHarness({encode:false}).api.shrinkPhoto(new Blob(['png'],{type:'image/png'})),/cannot be converted/);
});
const pushCode=fs.readFileSync('activity-push.js','utf8').replaceAll('import(SDK+','__mockImport(SDK+');
function pushHarness({enabled=true,role='owner',apple=false,installed=false,permission='granted'}={}){
  let imports=0,requests=0,callbacks=[],calls=[],alerts=[],foreground,tokenDeletes=0;
  const storage=new Map(),localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const reg={active:true,showNotification:async(t,o)=>alerts.push([t,o])};
  const IO={actions:{},state:{view:'settings'},esc:String,render(){}};
  const store={mode:'firebase',user:{role,uid:'u'},onChange:cb=>callbacks.push(cb)};
  const win={IO,IO_CONFIG:{activityPushEnabled:enabled},Notification:{permission:'default',requestPermission:async()=>{requests++;win.Notification.permission=permission;return permission;}},PushManager:function(){},isSecureContext:true,location:{href:'https://app.example/index.html'},matchMedia:()=>({matches:installed})};
  const nav={userAgent:apple?'iPhone':'Android',serviceWorker:{register:async()=>reg}};
  const fn={getFirestore:()=>({}),serverTimestamp:()=>({}),collection:()=>({}),addDoc:async(c,data)=>{calls.push([data.action,data]);return {data};},onSnapshot:(ref,cb)=>{queueMicrotask(()=>cb({data:()=>({status:'succeeded',result:{vapidKey:'synthetic'}})}));return ()=>{};},deleteDoc:async()=>{}};
  const messaging={isSupported:async()=>true,getMessaging:()=>({}),getToken:async()=> 'synthetic-token',onMessage:(m,cb)=>{foreground=cb;return ()=>foreground=null;},deleteToken:async()=>{tokenDeletes++;}};
  vm.runInNewContext(pushCode,{window:win,IOStore:store,navigator:nav,localStorage,URL,setTimeout,clearTimeout,__mockImport:async u=>{imports++;return u.includes('firebase-app')?{getApp:()=>({})}:u.includes('firebase-messaging')?messaging:fn;}});
  return {api:win.IOPush,IO,store,calls,alerts,requests:()=>requests,imports:()=>imports,tokenDeletes:()=>tokenDeletes,change:()=>callbacks.forEach(cb=>cb()),receive:p=>foreground?.(p)};
}
test('disabled push keeps SDK off; non-owner and uninstalled iPhone cannot register',async()=>{
  const off=pushHarness({enabled:false});assert.equal(off.api.settingsHtml(),'');assert.equal(off.imports(),0);assert.equal(off.IO.actions['push-enable'],undefined);
  const field=pushHarness({role:'field'});await field.IO.actions['push-enable']();assert.equal(field.calls.length,0);
  const iphone=pushHarness({apple:true});assert.match(iphone.api.settingsHtml(),/Home Screen/);await iphone.IO.actions['push-enable']();assert.equal(iphone.requests(),0);assert.equal(iphone.imports(),0);
});
test('owner opt-in, foreground privacy, and disable; no provider calls on permission denial',async()=>{
  const denied=pushHarness({permission:'denied'});await denied.IO.actions['push-enable']();assert.equal(denied.imports(),0);
  const h=pushHarness({apple:true,installed:true});await h.IO.actions['push-enable']();
  assert.equal(h.requests(),1);assert.deepEqual(h.calls.map(c=>c[0]),['config','register']);
  assert.match(h.api.settingsHtml(),/Alerts enabled/);
  h.receive({data:{activity:'1',title:'Employee active',body:'private employee details',eventId:'event1'}});
  assert.equal(h.alerts.length,1);assert.doesNotMatch(h.alerts[0][1].body,/private employee/);
  await h.IO.actions['push-disable']();assert.equal(h.calls.at(-1)[0],'remove');assert.equal(h.tokenDeletes(),1);
});
test('owner role loss detaches foreground notifications without intercepting authentication',async()=>{
  const h=pushHarness();await h.IO.actions['push-enable']();h.store.user={uid:'worker',role:'field'};h.change();
  assert.equal(h.api.settingsHtml(),'');h.receive({data:{activity:'1',title:'Employee active'}});assert.equal(h.alerts.length,0);assert.equal(h.tokenDeletes(),1);
});
test('background worker handles data events and opens the actual app scope',async()=>{
  let background,click,notification,opened;
  const self={IO_CONFIG:{firebase:{}},registration:{scope:'https://app.example/qc/activity-push/',showNotification:async(title,options)=>notification={title,options}},addEventListener:(type,fn)=>{if(type==='notificationclick')click=fn;},clients:{matchAll:async()=>[],openWindow:async u=>opened=u}};
  vm.runInNewContext(fs.readFileSync('activity-push-sw.js','utf8'),{self,URL,importScripts(){},firebase:{initializeApp(){},messaging:()=>({onBackgroundMessage:cb=>background=cb})}});
  await background({data:{activity:'1',title:'Employee active',body:'private details',eventId:'e'}});
  assert.equal(notification.title,'Employee active');assert.doesNotMatch(notification.options.body,/private details/);
  let pending;click({notification:{data:{activity:true},close(){}},waitUntil:p=>pending=p});await pending;assert.equal(opened,'https://app.example/qc/');
});

test('registered owner can request a labeled test photo without modifying a project',async()=>{
 const h=pushHarness();await h.IO.actions['push-enable']();assert.match(h.api.settingsHtml(),/Send test photo alert/);
 await h.IO.actions['push-test-photo']();assert.equal(h.calls.at(-1)[0],'test');assert.match(h.api.settingsHtml(),/Sample uploaded/);
 h.receive({data:{activity:'1',title:'TEST: Photo uploaded',eventId:'sample'}});assert.match(h.alerts[0][1].body,/Synthetic sample/);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const src = fs.readFileSync('store.js', 'utf8').replaceAll('import(SDK +', '__mockImport(SDK +');
function harness() {
  const auth = {currentUser:null}, callbacks=[], subs=[], writes=[], staff=new Map(), records=new Map(), blobReads=[];
  let docs=[];
  function notify(u) { auth.currentUser=u; callbacks.forEach(fn=>fn(u)); }
  function snapshot(value, cached=false) { return {metadata:{fromCache:cached,hasPendingWrites:false},exists:()=>value!==undefined,data:()=>value}; }
  const m = {
    app: {initializeApp:()=>({})},
    auth: {getAuth:()=>auth,onAuthStateChanged:(a,fn)=>{callbacks.push(fn);fn(a.currentUser);},
      signInWithEmailAndPassword:async(a,email)=>{const u={uid:email.split('@')[0],email};notify(u);return {user:u};},
      signOut:async()=>notify(null),sendPasswordResetEmail:async()=>{}},
    fs: {initializeFirestore:()=>({}),persistentLocalCache:()=>({}),persistentMultipleTabManager:()=>({}),
      collection:(db,name)=>({name}),doc:(db,name,id)=>({name,id}),
      query:(base,where)=>({...base,where}),where:(...args)=>args,
      onSnapshot:(target,opts,fn,error)=>{const sub={target,fn,error,active:true};subs.push(sub);return ()=>{sub.active=false;};},
      getDocFromServer:async(t)=>snapshot(staff.get(t.id)),
      getDocsFromServer:async()=>({docs}),
      FieldPath:class {constructor(...segments){this.segments=segments}},
      updateDoc:async(...args)=>{writes.push(['update',...args]);},
      setDoc:async(...args)=>{writes.push(['set',...args]);},deleteDoc:async(...args)=>{writes.push(['delete',...args]);}},
    st:{getStorage:()=>({}),ref:(storage,path)=>path,getBlob:async(path)=>{blobReads.push(path);return new Blob(['synthetic'],{type:'image/jpeg'});}}
  };
  // In-memory IndexedDB mock: no real files, customer media or network calls.
  const indexedDB={open:()=>{
    const req={result:{transaction:()=>{
      const tx={objectStore:()=>({
        put:(rec,key)=>{records.set(key,rec);queueMicrotask(()=>tx.oncomplete?.());return {result:key};},
        get:(key)=>{queueMicrotask(()=>tx.oncomplete?.());return {result:records.get(key)};},
        openCursor:()=>{
          const request={}, items=[...records.entries()];let i=0;
          function next(){const item=items[i++];request.onsuccess?.({target:{result:item?
            {key:item[0],value:item[1],continue:()=>queueMicrotask(next)}:null}});}
          queueMicrotask(next);return request;
        }
      })};return tx;
    }}};
    queueMicrotask(()=>req.onsuccess?.());return req;
  }};
  const win={IO_CONFIG:{firebase:{apiKey:'synthetic',projectId:'demo-only'},ownerEmails:['imposter@example.invalid']},addEventListener:()=>{}};
  vm.runInNewContext(src,{window:win,navigator:{onLine:false},setInterval:()=>{},setTimeout:()=>{},console:{warn:()=>{}},URL,indexedDB,
    __mockImport:async(url)=>m[url.includes('firebase-app.js')?'app':url.includes('firebase-auth.js')?'auth':url.includes('firebase-firestore.js')?'fs':'st']});
  const api=win.IOStore;
  function publish(name,value,cached=false,id) {
    const sub=subs.filter(s=>s.active&&s.target.name===name&&(!id||s.target.id===id)).at(-1);
    assert.ok(sub, 'active '+name+' listener');
    if(Array.isArray(value))sub.fn({metadata:{fromCache:cached},docs:value.map(d=>({id:d.id,data:()=>d.data}))});
    else sub.fn(snapshot(value,cached));
    return sub;
  }
  async function login(id,role) {
    staff.set(id,{role,active:true});
    await api.signIn(id+'@example.invalid','synthetic');
    publish('staff',staff.get(id),false,id);
  }
  return {api,auth,subs,writes,staff,login,publish,notify,setDocs:d=>{docs=d;},snapshot,records,blobReads};
}
test('no email based owner fallback; deny nonstaff and no cached-only membership access',async()=>{
  const h=harness();await h.api.init();
  await assert.rejects(h.api.signIn('imposter@example.invalid','synthetic'),/not an active/);
  assert.equal(h.api.user,null);
  h.staff.set('field',{role:'field',active:true});
  await h.api.signIn('field@example.invalid','synthetic');
  h.publish('staff', h.staff.get('field'),true,'field');
  assert.equal(h.api.user,null);
  h.publish('staff', h.staff.get('field'),false,'field');
  assert.equal(h.api.user.role,'field');
});
test('field query, cached snapshot gate, per-job write, denied admin operations',async()=>{
  const h=harness();await h.api.init();await h.login('field','field');
  const sub=h.subs.find(s=>s.active&&s.target.name==='jobs');
  assert.deepEqual(JSON.parse(JSON.stringify(sub.target.where)),['assignedUids','array-contains','field']);
  const records=[{id:'a',data:{assignedUids:['field'],state:{}}},{id:'b',data:{assignedUids:['other'],state:{}}}];
  h.publish('jobs',records,true);assert.equal(h.api.jobs().length,0);
  h.publish('jobs',records,false);assert.equal(h.api.jobs().length,1);assert.equal(h.api.jobs()[0].id,'a');
  await assert.rejects(h.api.setStepState('b','s',{done:true}),/permission/);
  await assert.rejects(h.api.updateJob('a',{status:'done'}),/permission/);
  await assert.rejects(h.api.createJob({name:'unauthorized'}),/permission/);
  await assert.rejects(h.api.saveSettings({companyName:'unauthorized'}),/permission/);
  await assert.rejects(h.api.staffMembers(),/permission/);
  await assert.rejects(h.api.importAll({}),/permission/);
  assert.throws(()=>h.api.exportAll(),/owner/);
  await h.api.setStepState('a','step.id',{done:true});
  assert.equal(h.writes.length,1);assert.equal(h.writes[0][0],'update');
  assert.deepEqual(JSON.parse(JSON.stringify(h.writes[0][2].segments)),['state','step.id']);
  assert.equal(await h.api.mediaUrl({path:'jobs/b/s/file.jpg',url:'https://example.invalid/file'}),null);
  // Assignment removal prevents subsequent updates even within the same session.
  h.publish('jobs',[],false);await assert.rejects(h.api.setStepState('a','s',{done:true}),/permission/);
});
test('owner assignment API validates active field members and updates only the relevant fields',async()=>{
  const h=harness();await h.api.init();await h.login('owner','owner');
  h.publish('jobs',[{id:'a',data:{assignedUids:[],state:{}}}],false);
  h.setDocs([{id:'field',data:()=>({role:'field',active:true,name:'Synthetic field'})},{id:'disabled',data:()=>({role:'field',active:false})},{id:'owner',data:()=>({role:'owner',active:true})}]);
  const staff=await h.api.staffMembers();assert.equal(staff.length,1);assert.equal(staff[0].uid,'field');
  await assert.rejects(h.api.assignJob('a',['disabled']),/active field/);
  await h.api.assignJob('a',['field','field']);assert.equal(h.writes.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.writes[0][2].assignedUids)),['field']);
  assert.deepEqual(Object.keys(h.writes[0][2]).sort(),['assignedUids','updatedAt']);
  await h.api.updateJob('a',{name:'new'});assert.deepEqual(Object.keys(h.writes[1][2]).sort(),['name','updatedAt']);
  const newJob=await h.api.createJob({name:'new job'});assert.equal(newJob.assignedUids.length,0);
});
test('revocation clears data immediately and ignores stale listener callbacks',async()=>{
  const h=harness();await h.api.init();await h.login('field','field');
  const jobSnap=h.publish('jobs',[{id:'a',data:{assignedUids:['field']}}],false);
  h.publish('staff',{role:'field',active:false},false,'field');
  assert.equal(h.api.user,null);assert.equal(h.api.jobs().length,0);
  jobSnap.fn({metadata:{fromCache:false},docs:[{id:'a',data:()=>({assignedUids:['field']})}]});
  assert.equal(h.api.jobs().length,0);
  assert.equal(await h.api.mediaUrl({url:'https://example.invalid/file'}),null);
});
test('sign-out prevents prior account callbacks from populating a new session',async()=>{
  const h=harness();await h.api.init();await h.login('owner','owner');
  const old=h.publish('jobs',[{id:'secret',data:{assignedUids:['other']}}],false);
  await h.api.signOut();await h.login('field','field');assert.equal(h.api.jobs().length,0);
  old.fn({metadata:{fromCache:false},docs:[{id:'secret',data:()=>({})}]});
  assert.equal(h.api.jobs().length,0);
  h.publish('jobs',[{id:'mine',data:{assignedUids:['field']}}],false);assert.equal(h.api.jobs()[0].id,'mine');
});
test('device media queue belongs to the capturing UID and legacy evidence is retained',async()=>{
  const h=harness();await h.api.init();await h.login('field','field');
  h.publish('jobs',[{id:'a',data:{assignedUids:['field','other'],state:{}}}],false);
  const key=await h.api.addMedia('a','step',new Blob(['synthetic'],{type:'image/jpeg'}),'photo');
  await h.api.countPending();assert.equal(h.api.pending,1);
  assert.equal(h.records.get(key).ownerUid,'field');
  assert.ok((await h.api.mediaUrl({localKey:key})).startsWith('blob:'));
  h.records.set('legacy',{blob:new Blob(['legacy']),jobId:'a',uploaded:false});
  await h.api.countPending();assert.equal(h.api.legacyPending,1);
  await h.api.signOut();await h.login('other','field');
  h.publish('jobs',[{id:'a',data:{assignedUids:['field','other'],state:{}}}],false);
  await h.api.countPending();assert.equal(h.api.pending,0);
  assert.equal(await h.api.mediaUrl({localKey:key}),null);
  assert.equal(await h.api.mediaUrl({localKey:'legacy'}),null);
  assert.equal(h.records.has(key),true);assert.equal(h.records.has('legacy'),true);
});

test('supervisor can create and manage assigned projects but not administer company',async()=>{
  const h=harness(); await h.api.init(); await h.login('supervisor','supervisor');
  const q=h.subs.find(s=>s.active&&s.target.name==='jobs');
  assert.deepEqual(JSON.parse(JSON.stringify(q.target.where)),['assignedUids','array-contains','supervisor']);
  const created=await h.api.createJob({name:'new',id:'chosen-by-client',assignedUids:['other']});
  assert.notEqual(created.id,'chosen-by-client'); assert.deepEqual(JSON.parse(JSON.stringify(created.assignedUids)),['supervisor']);
  h.publish('jobs',[{id:'mine',data:{assignedUids:['supervisor'],state:{}}},{id:'other',data:{assignedUids:['other'],state:{}}}],false);
  assert.equal(h.api.jobs().length,1);
  await h.api.updateJob('mine',{name:'renamed'});
  await assert.rejects(h.api.updateJob('other',{name:'unauthorized'}),/Job not found/);
  await assert.rejects(h.api.updateJob('mine',{assignedUids:['other']}),/permission/);
  await assert.rejects(h.api.deleteJob('mine'),/permission/);
  await assert.rejects(h.api.saveSettings({companyName:'bad'}),/permission/);
  await assert.rejects(h.api.saveTemplate({id:'secret'}),/permission/);
  assert.throws(()=>h.api.exportAll(),/owner/);
  h.setDocs([{id:'worker',data:()=>({role:'field',active:true,name:'Worker'})},{id:'another-supervisor',data:()=>({role:'supervisor',active:true})},{id:'inactive',data:()=>({role:'field',active:false})}]);
  const eligible=await h.api.staffMembers();assert.equal(eligible.length,1);
  await h.api.assignJob('mine',['worker']);assert.deepEqual(JSON.parse(JSON.stringify(h.writes.at(-1)[2].assignedUids)),['supervisor','worker']);
  await assert.rejects(h.api.assignJob('mine',['another-supervisor']),/active field/);
  await assert.rejects(h.api.assignJob('mine',['inactive']),/active field/);
  h.publish('jobs',[{id:'mine',data:{assignedUids:['supervisor','another-supervisor']}}],false);
  await assert.rejects(h.api.assignJob('mine',['worker']),/owner must manage/);
});
test('owner can assign supervisors; staff cannot promote themselves',async()=>{
  const h=harness();await h.api.init();await h.login('owner','owner');
  h.publish('jobs',[{id:'mine',data:{assignedUids:[]}}],false);
  h.setDocs([{id:'supervisor',data:()=>({role:'supervisor',active:true,name:'Supervisor'})}]);
  await h.api.assignJob('mine',['supervisor']);
  assert.deepEqual(JSON.parse(JSON.stringify(h.writes.at(-1)[2].assignedUids)),['supervisor']);
});

test('team directory is owner-only, includes inactive employees, and excludes owners', async()=>{
  const h=harness();await h.api.init();await h.login('owner','owner');
  h.setDocs([
    {id:'worker',data:()=>({role:'field',active:true,name:'Worker'})},
    {id:'supervisor',data:()=>({role:'supervisor',active:true,name:'Supervisor'})},
    {id:'inactive',data:()=>({role:'field',active:false})},
    {id:'owner',data:()=>({role:'owner',active:true})}
  ]);
  assert.equal(h.api.jobsReady,false);
  h.publish('jobs',[],true); assert.equal(h.api.jobsReady,false);
  h.publish('jobs',[],false); assert.equal(h.api.jobsReady,true);
  const rows=await h.api.teamDirectory();
  assert.equal(rows.length,3);
  assert.equal(rows.find(x=>x.uid==='inactive').active,false);
  assert.equal(rows.find(x=>x.uid==='supervisor').name,'Supervisor');
  const stale=h.api.teamDirectory(); await h.api.signOut();
  await assert.rejects(stale,/session changed/);
  assert.equal(h.api.jobsReady,false);
  await h.login('supervisor','supervisor');
  await assert.rejects(h.api.teamDirectory(),/permission/);
  await h.api.signOut(); await h.login('worker','field');
  await assert.rejects(h.api.teamDirectory(),/permission/);
});

test('authenticated downloads honor job assignment and local ownership',async()=>{
 const h=harness();await h.api.init();await h.login('field','field');
 h.publish('jobs',[{id:'a',data:{assignedUids:['field'],state:{}}}],false);
 assert.equal((await h.api.mediaBlob({path:'jobs/a/s/file.jpg'})).type,'image/jpeg');
 assert.equal(await h.api.mediaBlob({path:'jobs/other/s/file.jpg'}),null);assert.equal(h.blobReads.length,1);
 const key=await h.api.addMedia('a','s',new Blob(['synthetic'],{type:'image/jpeg'}),'photo');
 assert.equal((await h.api.mediaBlob({localKey:key})).type,'image/jpeg');
 h.publish('jobs',[],false);assert.equal(await h.api.mediaBlob({path:'jobs/a/s/file.jpg'}),null);assert.equal(await h.api.mediaBlob({localKey:key}),null);
 await h.api.signOut();assert.equal(await h.api.mediaBlob({path:'jobs/a/s/file.jpg'}),null);
});

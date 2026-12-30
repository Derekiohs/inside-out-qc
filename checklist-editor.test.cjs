'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const J=require('./jobs-model.js');
const master=[{id:'a',phase:'Prep',kind:'protect',text:'Cover flooring',tip:'Use protection',proof:'photo'},{id:'b',phase:'Work',kind:'work',text:'Check trim',proof:'check'},{id:'c',phase:'Work',kind:'work',text:'Check finish',proof:'photo'}];
const make=()=>({id:'j',name:'Test project',status:'active',assignedUids:['supervisor'],steps:master.map(s=>({...s})).concat([{id:'p',phase:'Punch list',custom:true,text:'Repair a defect',proof:'photo'}]),state:{c:{done:true,proofs:[{localKey:'proof'}]}}});
test('assigned edit changes only selected unused tasks and keeps recorded progress and master intact',()=>{
 const j=make(), token=J.checklistToken(j), before=JSON.stringify(j), next=J.editChecklist(j,token,[{id:'a',remove:true},{id:'b',text:'Check baseboards',tip:'Use level'}]);
 assert.deepEqual(next.map(s=>s.id),['b','c','p']);assert.equal(next[0].text,'Check baseboards');assert.equal(next[0].proof,'check');assert.equal(next[0].tip,'Use level');
 assert.equal(next[1],j.steps[2]);assert.equal(JSON.stringify(j),before);assert.equal(master[0].text,'Cover flooring');
 assert.equal(J.progress({...j,steps:next}).total,3);
});
test('completed, proof, note, subcontractor, prior check and punch records are protected',()=>{
 const j=make();for(const id of ['p','c'])assert.throws(()=>J.editChecklist(j,J.checklistToken(j),[{id,remove:true}]),/recorded work/);
 for(const state of [{proofs:[{localKey:'pending'}]},{note:'work noted'},{sub:'Painter'},{by:'David'},{doneAt:1},{done:true}]){
  j.state.a=state;assert.equal(J.canEditChecklistStep(j,j.steps[0]),false);
 }
 j.state.a={};j.qcReviews={a:{decision:'approved'}};assert.equal(J.canEditChecklistStep(j,j.steps[0]),false);
});
test('stale and closed edits, duplicate IDs, blank labels and deleting the last QC task fail safely',()=>{
 const j=make(),token=J.checklistToken(j);
 assert.throws(()=>J.editChecklist({...j,status:'done'},token,[{id:'a',remove:true}]),/Reopen/);
 j.steps.push({id:'new',phase:'Extra',text:'Added by supervisor'});assert.throws(()=>J.editChecklist(j,token,[{id:'a',remove:true}]),/changed/);j.steps.pop();
 j.state.a={note:'New field activity'};assert.throws(()=>J.editChecklist(j,token,[{id:'a',remove:true}]),/recorded work/);delete j.state.a;
 assert.throws(()=>J.editChecklist(j,token,[{id:'a',remove:true},{id:'a',remove:true}]),/recorded work/);
 assert.throws(()=>J.editChecklist(j,token,[{id:'b',text:' '}]),/Enter a task/);
 const single={...j,steps:[j.steps[0],j.steps[3]]};
 assert.throws(()=>J.editChecklist(single,J.checklistToken(single),[{id:'a',remove:true}]),/at least one/);
});
test('actual editor is PM-only, batches changes and shows pending feedback',async()=>{
 const j=make(),window={},inputs={},calls=[];let html='',role='supervisor',done;
 const IOStore={job:()=>j,editChecklist:(...args)=>{calls.push(args);return new Promise(r=>done=r)}};
 const ctx={window,IOStore,IOJobs:J,IOTemplates:{groupByPhase:steps=>[{name:'Tasks',steps}]},document:{getElementById:id=>inputs[id]},console,confirm:()=>true};
 vm.runInNewContext(fs.readFileSync('ui-common.js','utf8'),ctx);
 const IO=window.IO;Object.assign(IO,{role:()=>role,openSheet:h=>html=h,toast(){},closeSheet(){},render(){},fail:e=>{throw e}});
 const button={disabled:false,getAttribute:()=>j.id};
 IO.actions['edit-project-checklist'](button);assert.equal(html,'');
 role='owner';IO.actions['edit-project-checklist'](button);assert.match(html,/Locked · recorded work/);assert.match(html,/qc-remove-0/);assert.doesNotMatch(html,/Repair a defect/);
 Object.assign(inputs,{'qc-remove-0':{checked:true},'qc-remove-1':{checked:false},'qc-text-1':{value:'Check baseboards'},'qc-tip-1':{value:'Use level'}});
 const pending=IO.actions['save-project-checklist'](button);assert.equal(button.disabled,true);assert.equal(button.textContent,'Saving…');
 IO.actions['save-project-checklist'](button);assert.equal(calls.length,1);assert.equal(JSON.stringify(calls[0][2]),JSON.stringify([{id:'a',remove:true},{id:'b',text:'Check baseboards',tip:'Use level'}]));
 done();await pending;
});
test('Firestore transaction reads fresh checklist and field state, writes only steps and update time',async()=>{
 let j=make(),writes=[],role='owner';
 const window={IOJobs:J},db={},m={doc:()=>({}),runTransaction:async(db,fn)=>fn({get:async()=>({exists:()=>true,data:()=>j}),update:(ref,data)=>writes.push(data)})};
 const src=fs.readFileSync('store.js','utf8').replace('root.IOStore = api;','root.IOStore = api; root.setupTest = function(job, role, fs) { api.mode="firebase"; api.user={uid:"owner",role:role}; cache.jobs=[job]; fb={db:{},m:{fs:fs}}; };');
 vm.runInNewContext(src,{window,setInterval(){},console});
 window.setupTest(j,role,m);const token=J.checklistToken(j);
 await window.IOStore.editChecklist('j',token,[{id:'a',remove:true}]);assert.equal(writes.length,1);assert.deepEqual(Object.keys(writes[0]).sort(),['steps','updatedAt']);
 j.state.a={proofs:[{localKey:'new'}]};await assert.rejects(window.IOStore.editChecklist('j',token,[{id:'a',remove:true}]),/recorded work/);
 window.setupTest(j,'supervisor',m);await assert.rejects(window.IOStore.editChecklist('j',token,[{id:'b',remove:true}]),/permission/);assert.equal(writes.length,1);
 j.steps.push({id:'new',phase:'Work',text:'New'});window.setupTest(j,'owner',m);await assert.rejects(window.IOStore.extendChecklist('j',token,{steps:master}),/changed/);
});

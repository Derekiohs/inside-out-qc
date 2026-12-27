'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const J=require('./jobs-model.js'),now=new Date(2026,11,27).getTime();
const step={id:'p',custom:true,phase:'Punch list',proof:'photo',text:'Touch up paint',punch:{location:'Hallway',responsible:'Painter',dueDate:'2026-12-28',priority:'normal'}};
const photo=(n)=>({type:'photo',at:n,path:'jobs/j/p/'+n+'.jpg',url:'https://example.invalid/'+n});
const make=()=>({id:'j',status:'active',steps:[step],state:{p:{done:true,doneAt:1,proofs:[photo(1)]}}});
const row=j=>J.punchRows(j,now,true)[0];
function review(j,decision,reason){j.qcReviews={p:J.correctionReview(j,'p',now,true,row(j).token,decision,reason)};}
test('a correction must be reviewed and approval binds to the exact evidence and deficiency',()=>{
 let j=make();assert.equal(row(j).status,'ready');assert.match(J.closeoutBlockers(j,now,true).join(' '),/awaiting PM approval/);
 review(j,'approved','');assert.equal(row(j).status,'approved');assert.deepEqual(J.closeoutBlockers(j,now,true),[]);
 j.state.p.proofs.push(photo(2));assert.equal(row(j).status,'ready');assert.ok(J.closeoutBlockers(j,now,true).length);
 review(j,'approved','');j.steps=[{...step,text:'A different deficiency'}];assert.equal(row(j).status,'ready');
});
test('return requires feedback, remains open, and requires newly submitted evidence',()=>{
 let j=make(),token=row(j).token;
 assert.throws(()=>J.correctionReview(j,'p',now,true,token,'returned',' '),/return reason/);
 review(j,'returned','Paint still uneven');assert.equal(row(j).status,'returned');assert.ok(row(j).open);
 j.state.p.proofs.push({type:'photo',at:2,localKey:'pending'});assert.equal(row(j).status,'uploading');
 j.state.p.proofs[1]=photo(2);assert.equal(row(j).status,'ready');
 assert.throws(()=>J.correctionReview(j,'p',now,true,token,'approved',''),/changed/);
});
test('closeout blocks incomplete, empty, pending, wrong-path and timed-proof checklists',()=>{
 const j=make();review(j,'approved','');j.steps.push({id:'q',proof:'check'});assert.ok(J.closeoutBlockers(j,now,true).length);
 j.state.q={done:true};assert.deepEqual(J.closeoutBlockers(j,now,true),[]);
 j.steps.push({id:'v',proof:'videoPair'});j.state.v={done:true,proofs:[{type:'video',role:'start',at:1,path:'jobs/j/v/start.mp4',url:'https://example.invalid/start'}]};
 assert.ok(J.closeoutBlockers(j,now,true).length);
 j.state.v.proofs.push({type:'video',role:'end',localKey:'offline'});assert.ok(J.closeoutBlockers(j,now,true).length);
 j.state.v.proofs[1]={type:'video',role:'end',at:86400001,path:'jobs/j/v/end.mp4',url:'https://example.invalid/end'};assert.deepEqual(J.closeoutBlockers(j,now,true),[]);
 assert.ok(J.closeoutBlockers({...j,steps:[]},now,true).length);
 const before=J.closeoutToken(j);j.state.q.done=false;assert.notEqual(J.closeoutToken(j),before);
});
test('real UI only exposes sign-off to PM and blocks until correction is approved',async()=>{
 let j=make(),role='field',sheet='',calls=0;
 const window={},IOStore={mode:'firebase',job:()=>j,signOffJob:async(id,token,reopen)=>{calls++;assert.equal(token,J.closeoutToken(j));assert.equal(reopen,false)}};
 vm.runInNewContext(fs.readFileSync('ui-common.js','utf8'),{window,IOStore,IOJobs:J,console,document:{}});
 const IO=window.IO;Object.assign(IO,{role:()=>role,openSheet:h=>sheet=h,toast(){},closeSheet(){},render(){},fail:e=>{throw e}});
 const el={disabled:false,getAttribute:()=>j.id};
 IO.actions['job-status'](el);assert.equal(sheet,'');
 role='owner';IO.actions['job-status'](el);assert.match(sheet,/awaiting PM approval/);assert.doesNotMatch(sheet,/data-action="confirm-closeout"/);
 review(j,'approved','');IO.actions['job-status'](el);assert.match(sheet,/data-action="confirm-closeout"/);
 await IO.actions['confirm-closeout'](el);assert.equal(calls,1);await IO.actions['confirm-closeout'](el);assert.equal(calls,1);
});

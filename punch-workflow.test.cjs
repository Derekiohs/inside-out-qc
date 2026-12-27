'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm');
const J=require('./jobs-model.js');
const now=new Date(2026,11,27,9).getTime(), meta={text:'Repair chipped tile',location:'Primary bath',responsible:'Tile contractor',dueDate:'2026-12-26',priority:'high'};
const step=(id,overrides={})=>({id,custom:true,phase:'Punch list',proof:'photo',...J.punchInput(meta),...overrides});
const job=(steps,state={})=>({id:'j',name:'Kitchen',status:'active',assignedUids:['staff'],steps,state});
const photo=(step,at,extra={})=>({at,type:'photo',path:'jobs/j/'+step+'/' + at + '.jpg',url:'https://example.invalid/photo',...extra});
test('requires actionable deficiency and valid due date',()=>{
 assert.equal(J.punchInput(meta).punch.responsible,'Tile contractor');
 for(const k of ['text','location','responsible','dueDate'])assert.throws(()=>J.punchInput({...meta,[k]:'  '}));
 assert.throws(()=>J.punchInput({...meta,dueDate:'2026-02-31'}));
 assert.throws(()=>J.punchInput({...meta,text:'x'.repeat(501)}));
});
test('latest correction must have a linked photo; pending, reopened and legacy remain distinct',()=>{
 const j=job([step('ready'),step('pending'),step('missing'),step('wrong'),step('open'),{id:'old',custom:true,phase:'Punch list',proof:'check',text:'Legacy'}],{
 ready:{done:true,proofs:[photo('ready',1)]},
 pending:{done:true,proofs:[photo('pending',1),{type:'photo',at:2,localKey:'x'}]},
 missing:{done:true,proofs:[]},wrong:{done:true,proofs:[photo('different',1)]},open:{done:false,proofs:[photo('open',1)]},old:{done:true}});
 const rows=Object.fromEntries(J.punchRows(j,now,true).map(r=>[r.step.id,r]));
 assert.equal(rows.ready.status,'ready'); assert.equal(rows.pending.status,'uploading');assert.equal(rows.missing.status,'needs-photo');assert.equal(rows.wrong.status,'needs-photo');assert.equal(rows.open.status,'open');assert.equal(rows.old.status,'legacy');assert.ok(rows.open.overdue);
 assert.equal(J.punchRows(j,now,false).find(r=>r.step.id==='pending').status,'local');
 assert.equal(J.punchSummary(j,now,true).open,3);
});
test('dashboard prioritizes overdue deficiencies and does not call pending uploads complete',()=>{
 const p=job([step('p')],{p:{done:true,proofs:[{type:'photo',at:1,localKey:'x'}]}});
 assert.equal(J.workflow([p],now,true,true).current[0].ready,false);
 p.state={}; assert.ok(J.workflow([p],now,true,true).current[0].reasons.includes('Overdue correction'));
 p.state={p:{done:true,proofs:[photo('p',1)]}};assert.equal(J.workflow([p],now,true,true).current[0].punch.ready,1);
});
test('real correction form denies field-only access, validates input and suppresses duplicate saves',async()=>{
 let permitted=false,calls=0,resolve,submitted; const errors=[];const values={...meta}, j=job([]);
 const window={}, IOStore={mode:'firebase',job:()=>j,appendPunchStep:(id,s)=>{calls++;submitted=s;return new Promise(r=>resolve=r)}};
 const ctx={window,IOStore,IOJobs:J,IOTemplates:{newStepId:()=> 'p'},document:{getElementById:id=>({value:values[id.slice(3)]})},console};
 vm.runInNewContext(fs.readFileSync('ui-common.js','utf8'),ctx);
 const IO=window.IO;Object.assign(IO,{canManageJobs:()=>permitted,toast:m=>errors.push(m),me:()=> 'David',closeSheet(){},render(){},fail:e=>{throw e}});
 const b={disabled:false,getAttribute:()=> 'j'};
 IO.actions['save-punch'](b);assert.equal(calls,0);
 permitted=true;values.location='';IO.actions['save-punch'](b);assert.equal(calls,0);assert.match(errors.at(-1),/Location/);
 values.location=meta.location;const pending=IO.actions['save-punch'](b);assert.equal(b.disabled,true);IO.actions['save-punch'](b);assert.equal(calls,1);
 assert.equal(submitted.proof,'photo');assert.equal(submitted.punch.responsible,meta.responsible);resolve();await pending;
});
test('actual dashboard surfaces ready photos and field dashboard offers correction action',()=>{
 const j=job([{id:'qc',text:'Normal QC',proof:'check',phase:'Work'},step('p'),step('r')],{r:{done:true,proofs:[photo('r',1)]}});
 const IO={esc:String,views:{},actions:{},role:()=> 'owner',canManageJobs:()=>true,progressHtml:()=>'',proofPill:()=>'',fmtLeft:()=>'',fmtWhen:()=>''};
 const IOStore={mode:'firebase',jobsReady:true,jobs:()=>[j],user:{name:'David'}};
 const ctx={window:{IO},IOStore,IOJobs:J,console,Date};
 for(const p of ['owner-ui.js','field-ui.js'])vm.runInNewContext(fs.readFileSync(p,'utf8'),ctx);
 assert.match(IO.views.overview.render(),/Corrections ready for review \(1\)/);assert.match(IO.views.overview.render(),/Review photo/);
 assert.match(IO.views.today.render(),/Open correction/);
});

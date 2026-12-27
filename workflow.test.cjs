'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const J=require('./jobs-model.js');
const now=new Date(2026,11,27,9).getTime();
const job=(id,fields={})=>({id,name:id,status:'active',steps:[{id:'s',text:'Verify finish',phase:'Finish',proof:'check'}],state:{},assignedUids:['staff'],...fields});
test('prioritizes overdue, unassigned, due today, then checklist complete; excludes paused and finished',()=>{
 const jobs=[job('regular'),job('due',{dueDate:'2026-12-27'}),job('late',{dueDate:'2026-12-25'}),job('unassigned',{assignedUids:[]}),job('done',{state:{s:{done:true}}}),job('empty',{steps:[]}),job('paused',{status:'paused'}),job('closed',{status:'done'}),job('future',{startDate:'2026-12-29'}),job('sooner',{startDate:'2026-12-28'})];
 const p=J.workflow(jobs,now,true);
 assert.equal(p.active,8);assert.equal(p.current[0].job.id,'late');assert.deepEqual(p.upcoming.map(r=>r.job.id),['sooner','future']);
 assert.deepEqual(p.ready.map(r=>r.job.id),['done']);assert.equal(p.attention.length,4);
 assert.ok(p.current.find(r=>r.job.id==='empty').reasons.includes('No checklist yet'));
 assert.ok(!J.workflow(jobs,now,false).current.find(r=>r.job.id==='unassigned').attention);
 assert.deepEqual(jobs.map(j=>j.id),['regular','due','late','unassigned','done','empty','paused','closed','future','sooner']);
});
test('waiting video is not complete, and completed checklist is not flagged for inactivity',()=>{
 const waiting=job('waiting',{steps:[{id:'s',text:'Timed proof',proof:'videoPair',minHours:24}],state:{s:{proofs:[{role:'start',at:now}]}}});
 const complete=job('complete',{state:{s:{done:true}}});
 const p=J.workflow([waiting,complete],now+4*3600000,false);
 assert.equal(p.current.find(r=>r.job.id==='waiting').waiting.length,1);
 assert.deepEqual(p.ready.map(r=>r.job.id),['complete']);assert.ok(!p.ready[0].attention);
});
test('owner dashboard protects access, prioritizes jobs, and field view exposes next action not false completion',()=>{
 let role='owner';
 const IO={esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),views:{},actions:{},role:()=>role,canManageJobs:()=>true,progressHtml:()=>'',proofPill:()=>'',fmtLeft:()=>'',fmtWhen:()=>''};
 const jobs=[job('regular'),job('urgent',{dueDate:'2020-01-01'}),job('empty',{steps:[]})];
 const IOStore={mode:'firebase',jobsReady:true,jobs:()=>jobs,user:{name:'David'}};
 const ctx={window:{IO},IOJobs:J,IOStore,Date,console};
 vm.runInNewContext(fs.readFileSync('owner-ui.js','utf8'),ctx);vm.runInNewContext(fs.readFileSync('field-ui.js','utf8'),ctx);
 let html=IO.views.overview.render(); assert.match(html,/Activity feed/);assert.ok(html.indexOf('urgent')<html.indexOf('regular'));assert.match(html,/Team & assignments/);
 role='supervisor';assert.match(IO.views.overview.render(),/access required/);
 html=IO.views.today.render();assert.ok(html.indexOf('urgent')<html.indexOf('regular'));assert.match(html,/data-action="check-step"/);assert.match(html,/No checklist yet/);assert.doesNotMatch(html,/QC checklist complete/);
 IOStore.jobsReady=false;assert.match(IO.views.today.render(),/Loading assigned projects/);
});
test('project form validates dates, suppresses duplicate saves and offers retry on failure',async()=>{
 let calls=0,reject;const values={name:'Kitchen',start:'2026-12-29',due:'2026-12-28'};const errors=[];
 const IO={esc:String,views:{},actions:{},canManageJobs:()=>true,pickedTemplates:()=>['x'],templates:()=>[],me:()=> 'David',toast:m=>errors.push(m),fail:e=>errors.push(e.message)};
 const IOStore={createJob:()=>{calls++;return new Promise((_,r)=>reject=r)}};
 const ctx={window:{IO},IOStore,IOTemplates:{buildJobSteps:()=>[{id:'s'}]},document:{getElementById:id=>({value:values[id.slice(3)]||''})},console};
 vm.runInNewContext(fs.readFileSync('owner-ui.js','utf8'),ctx);
 const btn={disabled:false,getAttribute:()=>'',setAttribute(){},removeAttribute(){}};
 IO.actions['save-job'](btn);assert.equal(calls,0);assert.match(errors[0],/Target finish/);
 values.due='2026-12-31';const p=IO.actions['save-job'](btn);assert.equal(btn.disabled,true);assert.equal(btn.textContent,'Creating…');
 IO.actions['save-job'](btn);assert.equal(calls,1);reject(Error('offline'));await p;assert.equal(btn.disabled,false);assert.equal(btn.textContent,'Create job');assert.equal(errors.at(-1),'offline');
});

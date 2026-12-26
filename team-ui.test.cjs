const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const IOJobs=require('./jobs-model.js');
const code=fs.readFileSync('team-ui.js','utf8');
function harness(activity){
  const callbacks=[];
  const jobs=[
    {id:'a',name:'Assigned <project>',status:'active',dueDate:'2000-01-01',assignedUids:['s'],steps:[{id:'x',text:'Inspect',proof:'check'}],state:{}},
    {id:'b',name:'Other employee job',status:'active',assignedUids:['w'],steps:[],state:{}},
    {id:'c',name:'Unassigned project',status:'active',assignedUids:['disabled'],steps:[],state:{}}
  ];
  const staff=[{uid:'s',name:'Supervisor <script>',role:'supervisor',active:true},{uid:'w',name:'Worker',role:'field',active:true},{uid:'disabled',name:'Inactive worker',role:'field',active:false}];
  const store={user:{uid:'owner',role:'owner'},mode:'firebase',jobsReady:true,jobs:()=>jobs,onChange:fn=>callbacks.push(fn),teamDirectory:async()=>staff};
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const IO={esc,views:{},actions:{},state:{view:'team',params:{}},role:()=>store.user?.role,progressHtml:j=>String(IOJobs.progress(j).total)+' steps',fmtWhen:()=> 'recent',go:(v,p)=>{IO.state.view=v;IO.state.params=p;},render:()=>{}};
  vm.runInNewContext(code,{window:{IO,IOActivity:activity},IOStore:store,IOJobs});
  const view=IO.views.team;
  return {IO,view,store,staff,callbacks};
}
test('owner dashboard displays actual members and unassigned projects, escapes names',async()=>{
  const h=harness(); assert.match(h.view.render({}),/Loading verified/);
  h.view.after(); await Promise.resolve();
  const html=h.view.render({});
  assert.match(html,/Supervisor &lt;script&gt;/);
  assert.match(html,/Inactive account/);assert.match(html,/Unassigned project/);
  assert.match(html,/Projects without active employee assignment \(1\)/);
  assert.match(html,/Live app activity tracking is not enabled/);
  const details=h.view.render({uid:'s'});
  assert.match(details,/Assigned &lt;project&gt;/);assert.match(details,/Next QC:/);
  assert.match(details,/Manage assignment/);assert.match(details,/Overdue/);
  assert.doesNotMatch(details,/Other employee job|Unassigned project/);
  assert.match(h.view.render({uid:'missing'}),/Staff member not available/);
});
test('non-owner and local-mode sessions never request or display staff',async()=>{
  const h=harness();let requests=0;h.store.teamDirectory=async()=>{requests++;return h.staff;};
  h.store.user.role='supervisor'; h.callbacks.forEach(fn=>fn());h.view.after();
  assert.equal(requests,0);assert.doesNotMatch(h.view.render({}),/Supervisor &lt;/);
  h.store.user.role='owner';h.store.mode='local';h.callbacks.forEach(fn=>fn());h.view.after();
  assert.equal(requests,0);
});
test('late directory response is discarded on signout; new session needs server data',async()=>{
  const h=harness();let resolve;h.store.teamDirectory=()=>new Promise(r=>resolve=r);
  h.view.after(); h.store.user=null; h.callbacks.forEach(fn=>fn());
  resolve(h.staff);await Promise.resolve();
  assert.doesNotMatch(h.view.render({}),/Supervisor &lt;/);
  h.store.user={uid:'new-owner',role:'owner'};h.callbacks.forEach(fn=>fn());
  assert.match(h.view.render({}),/Loading verified/);
});
test('directory error stays safe and refresh allows retry',async()=>{
  const h=harness();let requests=0;h.store.teamDirectory=async()=>{requests++;throw Error('denied');};
  h.view.after();await Promise.resolve();h.view.after();assert.equal(requests,1);
  assert.match(h.view.render({}),/Unable to load/);
  h.IO.actions['team-refresh'](); h.view.after();await Promise.resolve();assert.equal(requests,2);
});

test('Team integrates the report only on the owner overview',async()=>{
 const h=harness({enabled:true,memberHtml:()=>'',watchTeam:()=>{},reportHtml:()=>'<div>Weekly report test</div>'});
 h.view.after();await Promise.resolve();
 assert.match(h.view.render({}),/Weekly report test/);
 assert.doesNotMatch(h.view.render({uid:'s'}),/Weekly report test/);
 h.store.user.role='field';h.callbacks.forEach(fn=>fn());
 assert.doesNotMatch(h.view.render({}),/Weekly report test/);
});

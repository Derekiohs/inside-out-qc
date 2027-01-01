'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
if(!/^(127\.0\.0\.1|localhost):[0-9]+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local emulator required.');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,serverTimestamp,deleteField,Timestamp}=require('firebase/firestore');
const {createMockUserToken}=require('@firebase/util');
const crm=require('./crm-store');
test('CRM REST and rules integrate with verified owner; adversarial writes and role isolation are denied', async()=>{
 const projectId='demo-iohs-crm';
 const env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});
 try{
  await env.withSecurityRulesDisabled(async c=>{
   for(const [uid,role,active] of [['pm','owner',true],['supervisor','supervisor',true],['field','field',true],['other','owner',true],['inactive','owner',false]])await setDoc(doc(c.firestore(),'staff',uid),{role,active});
  });
  const db=u=>env.authenticatedContext(u).firestore(), ref=(u,col,id,owner='pm')=>doc(db(u),'crmPrivate',owner,col,id);
  const endpoint='http://'+process.env.FIRESTORE_EMULATOR_HOST;
  const now=Date.now(),token=createMockUserToken({sub:'pm',iat:Math.floor(now/1000)},projectId);
  let active=true;
  const api=crm.create({session:()=>({projectId,uid:'pm',valid:()=>active,getToken:async()=>token}),fetch:(url,opts)=>{
   assert.ok(url.startsWith('https://firestore.googleapis.com/v1/projects/demo-iohs-crm/')); assert.equal(opts.cache,'no-store');
   return fetch(url.replace('https://firestore.googleapis.com',endpoint),opts);
  }});
  let start=await api.load();assert.equal(start.clients.length,0);assert.equal(start.settings.link,'https://search.google.com/local/writereview?placeid=ChIJ6TbERmFHw2wRPK-w4mePDsw');
  const client={id:'client1',name:'Synthetic Client',email:'client@example.invalid',phone:'',address:'',createdAt:now,updatedAt:now};
  await api.createClient(client);
  let data=await api.load(),c=data.clients[0];assert.equal(c.name,client.name);assert.ok(c._version);
  const lead={id:'lead1',clientId:'client1',name:'Synthetic renovation',scope:'Whole home',stage:'new',source:'referral',estimatedCents:25000000,followUp:'2027-01-02',archived:false,createdAt:now,updatedAt:now};
  await api.createLead(lead);data=await api.load();let l=data.leads[0];assert.equal(l.followUp,'2027-01-02');assert.equal(l.estimatedCents,25000000);
  await api.saveClient({...c,name:'Updated client'});await assert.rejects(api.saveClient({...c,name:'Stale edit'}));
  data=await api.load();c=data.clients[0];assert.equal(c.name,'Updated client');
  await api.saveReviewLink('https://g.page/r/ExampleReview/review',null);data=await api.load();assert.equal(data.settings.link,'https://g.page/r/ExampleReview/review');
  assert.match(crm.draft(c,data.settings.link),/honest feedback/);assert.equal(c.reviewRequestedAt,null);
  await api.markReview(c);data=await api.load();c=data.clients[0];assert.ok(c.reviewRequestedAt);
  await api.stage(l,'proposal');data=await api.load();l=data.leads[0];assert.equal(l.stage,'proposal');
  await api.saveLead({...l,scope:'Updated scope',estimatedCents:null,followUp:''});data=await api.load();l=data.leads[0];assert.equal(l.estimatedCents,null);
  await api.stage(l,'won');data=await api.load();l=data.leads[0];assert.equal(l.stage,'won');
  await api.reopen(l);data=await api.load();l=data.leads[0];assert.equal(l.stage,'qualified');
  await api.archive(l,true);data=await api.load();l=data.leads[0];assert.ok(l.archived);await api.archive(l,false);
  const caller={...client,id:'caller1',name:'Synthetic caller',phone:'555-0101',email:''};
  const inquiry={...lead,id:'inquiry1',clientId:caller.id,name:'New phone inquiry',scope:'Test call',estimatedCents:null,followUp:'',source:'other'};
  await api.quickLead(caller,inquiry);
  data=await api.load();
  assert.equal(data.clients.find(x=>x.id==='caller1').phone,'555-0101');
  assert.equal(data.leads.find(x=>x.id==='inquiry1').clientId,'caller1');
  await api.quickLead(null,{...inquiry,id:'inquiry2'});
  await assert.rejects(api.quickLead({...caller,id:'caller2'},{...inquiry,clientId:'caller2'})); // duplicate lead: whole commit fails
  data=await api.load();assert.ok(!data.clients.some(x=>x.id==='caller2'));assert.equal(data.leads.filter(x=>x.clientId==='caller1').length,2);
  await assert.rejects(api.quickLead(null,{...inquiry,id:'inquiry3',clientId:'does-not-exist'})); // no orphan allowed
  const clientRef=ref('pm','clients','client1'),leadRef=ref('pm','opportunities','lead1');
  await assertSucceeds(getDoc(clientRef));await assertSucceeds(getDocs(collection(db('pm'),'crmPrivate','pm','clients')));
  for(const u of ['supervisor','field','other','inactive']){
   await assertFails(getDoc(ref(u,'clients','client1')));
   await assertFails(getDocs(collection(db(u),'crmPrivate','pm','clients')));
   await assertFails(updateDoc(ref(u,'clients','client1'),{name:'Unauthorized',updatedAt:serverTimestamp()}));
  }
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'crmPrivate','pm','clients','client1')));
  await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(),'crmPrivate','pm','clients')));
  await assertFails(setDoc(ref('field','clients','fake','field'),{name:'Escalate'}));
  await assertFails(updateDoc(doc(db('field'),'staff','field'),{role:'owner'}));
  await assertFails(updateDoc(clientRef,{name:'x'.repeat(151),updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(clientRef,{name:7,updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(clientRef,{name:deleteField(),updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(clientRef,{role:'owner',updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(clientRef,{createdAt:Timestamp.fromMillis(1),updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(clientRef,{reviewRequestedAt:Timestamp.fromMillis(1),updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(clientRef,{reviewRequestedAt:deleteField(),updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(clientRef,{reviewRequestedAt:serverTimestamp(),name:'not a review-only update',updatedAt:serverTimestamp()}));
  await assertFails(deleteDoc(clientRef));
  await assertFails(updateDoc(leadRef,{clientId:'fake',updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(leadRef,{estimatedCents:-1,updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(leadRef,{estimatedCents:10000000001,updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(leadRef,{followUp:'not a timestamp',updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(leadRef,{stage:'admin',updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(leadRef,{stage:'won',name:'unexpected simultaneous edit',updatedAt:serverTimestamp()}));
  await assertFails(deleteDoc(leadRef));
  await assertFails(setDoc(ref('pm','opportunities','orphan'),{...lead,clientId:'orphan',followUp:null,createdAt:serverTimestamp(),updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(ref('pm','settings','reviews'),{link:'https://malicious.example/review',updatedAt:serverTimestamp()}));
  active=false;await assert.rejects(async()=>api.load(),/active project manager/);
 } finally {await env.cleanup();}
});

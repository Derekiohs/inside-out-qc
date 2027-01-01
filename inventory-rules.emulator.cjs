'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
if(!/^(127\.0\.0\.1|localhost):[0-9]+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local emulator required.');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,serverTimestamp,deleteField,Timestamp}=require('firebase/firestore');
const {createMockUserToken}=require('@firebase/util'),inventory=require('./inventory-store');
test('inventory REST integration: role isolation, transfer, stale write, required fields and timestamps',async()=>{
 const projectId='demo-iohs-inventory';
 const env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});
 try{
  await env.withSecurityRulesDisabled(async c=>{
   for(const [uid,role,active] of [['pm','owner',true],['david','supervisor',true],['field','field',true],['inactive','supervisor',false]])await setDoc(doc(c.firestore(),'staff',uid),{role,active});
  });
  const db=u=>env.authenticatedContext(u).firestore(),ref=(u,id='drill')=>doc(db(u),'inventoryItems',id),coll=u=>collection(db(u),'inventoryItems');
  function api(uid,role){return inventory.create({session:()=>({projectId,uid,role,valid:()=>true,getToken:async()=>createMockUserToken({sub:uid,iat:Math.floor(Date.now()/1000)},projectId)}),fetch:(url,opts)=>{
   assert.ok(url.startsWith('https://firestore.googleapis.com/v1/projects/demo-iohs-inventory/'));assert.equal(opts.cache,'no-store');
   return fetch(url.replace('https://firestore.googleapis.com','http://'+process.env.FIRESTORE_EMULATOR_HOST),opts);
  }});}
  const pm=api('pm','owner'),david=api('david','supervisor');
  const sample={id:'drill',name:'Example drill',model:'EX-1',category:'power',condition:'ready',truckQty:1,trailerQty:3,truckMin:2,trailerMin:0,truckSpot:'Truck bin',trailerSpot:'Shelf',notes:'',archived:false};
  assert.equal((await david.load()).items.length,0);
  await david.save(sample);
  const old=(await pm.load()).items[0];assert.equal(old.createdBy,'david');assert.equal(old.truckQty,1);
  await pm.save(inventory.transfer(old,'trailer',1));
  let updated=(await david.load()).items[0];assert.deepEqual([updated.truckQty,updated.trailerQty],[2,2]);assert.equal(updated.updatedBy,'pm');assert.equal(updated.createdBy,'david');
  await assert.rejects(david.save({...old,truckQty:9}));
  await assertSucceeds(getDoc(ref('pm')));await assertSucceeds(getDocs(coll('david')));
  const unauth=env.unauthenticatedContext().firestore();await assertFails(getDocs(collection(unauth,'inventoryItems')));
  await assertFails(getDoc(doc(unauth,'inventoryItems','drill')));
  for(const u of ['field','inactive','unknown']){
   await assertFails(getDoc(ref(u)));await assertFails(getDocs(coll(u)));
   await assertFails(updateDoc(ref(u),{truckQty:5,updatedAt:serverTimestamp(),updatedBy:u}));
   await assertFails(setDoc(ref(u,'new'),{...inventory.normalize(sample),createdAt:serverTimestamp(),updatedAt:serverTimestamp(),createdBy:u,updatedBy:u}));
  }
  const pmRef=ref('pm'),stamp={updatedAt:serverTimestamp(),updatedBy:'pm'};
  for(const bad of [{name:deleteField()},{name:'x'.repeat(121)},{name:7},{model:'x'.repeat(101)},{notes:'x'.repeat(501)},{truckQty:-1},{trailerQty:1.5},{truckMin:100000},{category:'role'},{condition:'invalid'},{createdBy:'pm'},{createdAt:Timestamp.fromMillis(1)},{updatedBy:'david'},{updatedAt:Timestamp.fromMillis(1)},{extraData:true},{archived:true},{truckSpot:['bad']}]){
   await assertFails(updateDoc(pmRef,{...stamp,...bad}));
  }
  await assertFails(setDoc(ref('pm','spoof'),{...inventory.normalize(sample),createdAt:serverTimestamp(),updatedAt:serverTimestamp(),createdBy:'david',updatedBy:'pm'}));
  const missingName=inventory.normalize(sample);delete missingName.name;
  await assertFails(setDoc(ref('pm','bad'),{...missingName,createdAt:serverTimestamp(),updatedAt:serverTimestamp(),createdBy:'pm',updatedBy:'pm'}));
  await assertFails(updateDoc(doc(db('david'),'staff','david'),{role:'owner'}));
  await assertFails(deleteDoc(pmRef));await assertFails(deleteDoc(ref('david')));
  await david.save({...updated,truckQty:0,trailerQty:0});
  updated=(await david.load()).items[0];await david.save({...updated,archived:true});
  await assertFails(updateDoc(pmRef,{...stamp,name:'Archived edit'}));
  updated=(await pm.load()).items[0];await pm.save({...updated,archived:false});
  assert.equal((await david.load()).items[0].archived,false);
  // More privilege in inventory must not unlock owner-only CRM.
  await assertFails(getDocs(collection(db('david'),'crmPrivate','pm','clients')));
 }finally{await env.cleanup();}
});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
if(!/^(127\.0\.0\.1|localhost):[0-9]+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local emulator required.');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,serverTimestamp,deleteField,Timestamp}=require('firebase/firestore');
const {createMockUserToken}=require('@firebase/util'),inv=require('./inventory-store');
test('pending imports stay separate, immutable receipt facts, authenticated atomic verification, replay protection',async()=>{
  const projectId='demo-iohs-purchases';
  const env=await initializeTestEnvironment({projectId,firestore:{rules:fs.readFileSync('firestore.rules','utf8')}});
  try{
    await env.withSecurityRulesDisabled(async c=>{for(const [uid,role,active] of [['pm','owner',true],['david','supervisor',true],['field','field',true],['inactive','supervisor',false]])await setDoc(doc(c.firestore(),'staff',uid),{role,active});});
    function api(uid,role){return inv.create({session:()=>({projectId,uid,role,valid:()=>true,getToken:async()=>createMockUserToken({sub:uid,iat:Math.floor(Date.now()/1000)},projectId)}),fetch:(url,opts)=>{
      assert.ok(url.startsWith('https://firestore.googleapis.com/v1/projects/demo-iohs-purchases/'));
      return fetch(url.replace('https://firestore.googleapis.com','http://'+process.env.FIRESTORE_EMULATOR_HOST),opts);
    }});}
    const pm=api('pm','owner'),david=api('david','supervisor');
    const rows=process.env.IOHS_PRIVATE_IMPORT_CSV?inv.csvRows(fs.readFileSync(process.env.IOHS_PRIVATE_IMPORT_CSV,'utf8')):[
      {name:'Example drill',model:'EX-1',category:'power',vendor:'Example',date:'2026-01-01',receipt:'R1',purchasedQty:5,unit:'kit'},
      {name:'Example shelf',model:'EX-2',category:'other',vendor:'Example',date:'2026-01-01',receipt:'R1',purchasedQty:3,unit:'shelf'},
      {name:'Example brush',model:'EX-3',category:'hand',vendor:'Example',date:'2026-01-01',receipt:'R2',purchasedQty:1,unit:'item'}
    ];
    assert.deepEqual(await pm.importPurchases(rows),{imported:rows.length,skipped:0});
    assert.deepEqual(await pm.importPurchases(rows),{imported:0,skipped:rows.length});
    assert.equal((await pm.load()).items.length,0);
    const pending=(await david.loadPurchases()).items;
    assert.equal(pending.length,rows.length);assert.ok(pending.every(r=>r.status==='pending'&&!r.inventoryId));
    await assert.rejects(david.importPurchases(rows));
    const db=u=>env.authenticatedContext(u).firestore(),ref=(u,id=pending[0].id)=>doc(db(u),'inventoryPurchases',id);
    const unauth=env.unauthenticatedContext().firestore();await assertFails(getDocs(collection(unauth,'inventoryPurchases')));
    for(const u of ['field','inactive','unknown']){
      await assertFails(getDoc(ref(u)));await assertFails(getDocs(collection(db(u),'inventoryPurchases')));
      await assertFails(updateDoc(ref(u),{status:'not_found',reviewNote:'x',reviewedBy:u,updatedBy:u,updatedAt:serverTimestamp()}));
    }
    const old=pending[0],stamp={updatedAt:serverTimestamp(),updatedBy:'david',reviewedBy:'david',status:'not_found',reviewNote:'Not present'};
    for(const bad of [{createdBy:'david'},{createdAt:Timestamp.fromMillis(0)},{purchasedQty:100000},{name:deleteField()},{model:'x'.repeat(101)},{reviewNote:'x'.repeat(301)},{reviewedBy:'pm'},{extraData:'bad'},{productKey:'m_'+'a'.repeat(64)},{status:'verified',inventoryId:'purchase_'+old.productKey},{status:'pending'},{updatedAt:Timestamp.fromMillis(1)}]){
      await assertFails(updateDoc(ref('david'),{...stamp,...bad}));
    }
    await assertFails(deleteDoc(ref('pm')));
    await assertFails(setDoc(ref('david','p_'+'a'.repeat(64)),{...inv.purchase(old),productKey:old.productKey,status:'pending',reviewNote:'',inventoryId:'',reviewedBy:'',createdAt:serverTimestamp(),updatedAt:serverTimestamp(),createdBy:'david',updatedBy:'david'}));
    await assertFails(setDoc(ref('pm','p_'+'b'.repeat(64)),{...inv.purchase(old),productKey:old.productKey,status:'pending',reviewNote:'',inventoryId:'',reviewedBy:'',createdAt:serverTimestamp(),updatedAt:serverTimestamp(),createdBy:'david',updatedBy:'pm'}));
    const actual={truckQty:0,trailerQty:2,truckSpot:'',trailerSpot:'Shelf A',condition:'ready',notes:'Physically counted'};
    await assert.rejects(david.review(old,'verified',{...actual,trailerQty:0}));
    await david.review(old,'verified',actual);
    let stock=(await pm.load()).items;assert.equal(stock.length,1);assert.equal(stock[0].trailerQty,2);assert.equal(stock[0].truckQty,0);
    assert.equal(stock[0].id,'purchase_'+old.productKey);
    assert.equal((await pm.loadPurchases()).items.find(r=>r.id===old.id).status,'verified');
    await assert.rejects(david.review(old,'verified',actual));
    await assert.rejects(david.review(pending[1],'not_found',{notes:''}));
    await david.review(pending[1],'not_found',{notes:'Not in trailer'});
    await david.review(pending[2],'already_recorded',{notes:'Existing record checked'});
    assert.equal((await pm.load()).items.length,1);
    assert.equal((await pm.loadPurchases()).items.filter(r=>r.status==='pending').length,rows.length-3);
    await assertFails(updateDoc(ref('david',old.id),stamp));
    await assertFails(getDocs(collection(db('david'),'crmPrivate','pm','clients')));
    const repeated={...inv.purchase(old),receipt:'SYNTHETIC-DUPLICATE-TEST'};
    await pm.importPurchases([repeated]);
    const second=(await david.loadPurchases()).items.find(r=>r.id!==old.id&&r.receipt===repeated.receipt);
    assert.equal(second.productKey,old.productKey);
    await assert.rejects(david.review(second,'verified',actual),/already matches/);
    await david.review(second,'already_recorded',{notes:'Physical count already recorded'});
    assert.equal((await pm.load()).items.length,1);
    console.log('STAGING DATASET: '+rows.length+' imported, '+rows.length+' duplicate rows skipped, no stock until physical count.');
  }finally{await env.cleanup();}
});

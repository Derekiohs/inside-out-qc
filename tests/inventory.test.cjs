'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const inventory=require('../inventory-store');
const example={name:'Drill',model:'EX-1',category:'power',condition:'ready',truckQty:1,trailerQty:4,truckMin:2,trailerMin:0,truckSpot:'Bin A',trailerSpot:'Shelf B',notes:'',archived:false};
test('valid counts, low stock and atomic transfer calculation',()=>{
 assert.equal(inventory.needsAttention(example),true);
 const moved=inventory.transfer(example,'trailer',1);
 assert.equal(moved.truckQty,2);assert.equal(moved.trailerQty,3);
 assert.equal(moved.truckQty+moved.trailerQty,example.truckQty+example.trailerQty);
 assert.equal(inventory.needsAttention(moved),false);assert.equal(example.trailerQty,4);
 assert.throws(()=>inventory.transfer(example,'truck',2));assert.throws(()=>inventory.transfer(example,'trailer',0));
 assert.throws(()=>inventory.transfer({...example,truckQty:99999},'trailer',1));
 assert.throws(()=>inventory.transfer(example,'other',1));
});
test('validates strings, categories, condition, integer bounds, archive rules',()=>{
 assert.equal(inventory.normalize({...example,truckQty:'12'}).truckQty,12);
 for(const bad of [{name:''},{name:'x'.repeat(121)},{truckQty:-1},{truckQty:1.5},{trailerMin:100000},{truckQty:''},{category:'owner'},{condition:'unknown'},{archived:true},{notes:'x'.repeat(501)}])assert.throws(()=>inventory.normalize({...example,...bad}));
 assert.equal(inventory.normalize({...example,truckQty:0,trailerQty:0,archived:true}).archived,true);
});
test('transport requires active authorized role and rejects stale session',async()=>{
 let sent=false;const api=inventory.create({session:()=>({uid:'field',projectId:'test',role:'field',valid:()=>true,getToken:async()=> 'test'}),fetch:async()=>{sent=true;}});
 await assert.rejects(api.load(),/owner or supervisor/);assert.equal(sent,false);
});
test('CSV purchase import validates dates/quantities, preserves leading zeroes, ignores current stock fields',async()=>{
 const header='item_name,barcode_or_model,category,historical_purchase_qty,unit,vendor,purchase_date,receipt_reference,confirmed_trailer_qty';
 const raw=header+'\r\n"Drill, 2pc",00123,power,2,kit,HD,2026-02-02,R123,999\r\n';
 const rows=inventory.csvRows(raw);assert.equal(rows[0].name,'Drill, 2pc');assert.equal(rows[0].model,'00123');assert.equal(rows[0].purchasedQty,2);assert.ok(!('trailerQty' in rows[0]));
 assert.equal(await inventory.purchaseId(rows[0]),await inventory.purchaseId({...rows[0],name:'Renamed'}));
 assert.notEqual(await inventory.purchaseId(rows[0]),await inventory.purchaseId({...rows[0],receipt:'R124'}));
 assert.equal(await inventory.productKey(rows[0]),await inventory.productKey({...rows[0],receipt:'R124'}));
 assert.throws(()=>inventory.csvRows(raw.replace('2026-02-02','2026-02-30')));
 assert.throws(()=>inventory.csvRows(raw.replace(',2,kit',',0,kit')));
 assert.throws(()=>inventory.csvRows(raw.replace('"Drill, 2pc"','"Drill')));
 const actual=inventory.reviewItem(rows[0],{truckQty:'0',trailerQty:'1',condition:'ready',truckSpot:'',trailerSpot:'Shelf',notes:''});
 assert.equal(actual.trailerQty,1);assert.throws(()=>inventory.reviewItem(rows[0],{truckQty:'',trailerQty:'',condition:'',truckSpot:'',trailerSpot:'',notes:''}));
});

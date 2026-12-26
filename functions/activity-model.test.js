'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),M=require('./activity-model');
test('server credit bounded and stale sessions get no credit',()=>{
 assert.equal(M.credit(1000,31000),30000);
 assert.equal(M.credit(1000,121000),120000);
 assert.equal(M.credit(1000,210000),150000);
 assert.equal(M.credit(1000,242000),0);
 assert.equal(M.credit(1000,900),0);
});
test('Katy-local midnight split attributes activity to the right days',()=>{
 const end=Date.parse('2026-12-27T06:00:15Z'); // 12:00:15 AM CST
 assert.equal(M.dayKey(end),'2026-12-27');
 assert.deepEqual(M.splitCredit(end,30000),[{day:'2026-12-26',ms:15000},{day:'2026-12-27',ms:15000}]);
 assert.deepEqual(M.splitCredit(end,0),[]);
});
test('Houston summertime midnight and prior Monday-Sunday',()=>{
 const now=Date.parse('2026-07-06T12:00:00Z');
 assert.deepEqual(M.weekDays(now),['2026-06-29','2026-06-30','2026-07-01','2026-07-02','2026-07-03','2026-07-04','2026-07-05']);
 assert.equal(M.dayKey(Date.parse('2026-07-05T04:59:59Z')),'2026-07-04');
});
test('name sanitization and approximate displayed duration',()=>{
 assert.equal(M.safeName({name:'Test\nEmployee'}),'Test Employee');
 assert.equal(M.safeName({}),'Field employee');assert.equal(M.duration(3660000),'1h 1m');
});

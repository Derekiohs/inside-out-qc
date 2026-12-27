const {test}=require('node:test'),assert=require('node:assert/strict');
require('./activity-badge.js');
const B=globalThis.IOBadge;
test('counts only unique received events, clears unread without replaying old alerts',()=>{
 const a={eventId:'a',title:'Photo uploaded'},b={eventId:'b',title:'Employee active'};
 let s=B.mutate(null,'add',a);s=B.mutate(s,'add',a);s=B.mutate(s,'add',b);
 assert.equal(B.count(s),2);assert.equal(s.items[0].title,'Employee active');
 s=B.mutate(s,'read');assert.equal(B.count(s),0);
 s=B.mutate(s,'add',a);assert.equal(B.count(s),0);
 s=B.mutate(s,'add',{eventId:'c',title:'private project address'});assert.equal(B.count(s),1);assert.equal(s.items[0].title,'IOHS activity');
 assert.equal(B.count(B.mutate(s,'reset')),0);
});
test('bounded local inbox and invalid event rejection',()=>{
 let s;for(let i=0;i<1010;i++)s=B.mutate(s,'add',{eventId:'id'+i,title:'Photo uploaded'});
 assert.equal(B.count(s),999);assert.equal(B.count(B.mutate(s,'add',{eventId:''})),999);
});

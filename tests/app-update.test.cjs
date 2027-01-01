'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function harness(){
 const handlers={}, calls=[],records=new Map(),cache={addAll:async req=>calls.push(['precache',req]),put:async(k,v)=>{records.set(k.url||k,v)},match:async(k,opts)=>records.get(k.url||k)||((opts||{}).ignoreSearch?records.get((k.url||k).split('?')[0]):undefined)};
 const response={ok:true,clone(){return this}};
 let offline=false;
 const ctx={
   URL,Request:class {constructor(url,opts){this.url=url;this.opts=opts}},Response:{error:()=>({error:true})},
   location:{origin:'https://example.invalid'},
   self:{addEventListener:(n,f)=>handlers[n]=f,skipWaiting:async()=>calls.push(['skip']),clients:{claim:async()=>calls.push(['claim'])}},
   caches:{open:async n=>(calls.push(['open',n]),cache),keys:async()=>['io-shell-v38','io-shell-v39','io-shell-v40','unrelated-worker'],delete:async n=>calls.push(['delete',n]),match:async k=>cache.match(k)},
   fetch:async(req,opts)=>{calls.push(['fetch',req.url,opts]);if(offline)throw Error('offline');return response},
   Promise
 };
 vm.runInNewContext(fs.readFileSync('sw.js','utf8'),ctx);
 function event(n){let result;handlers[n]({waitUntil:p=>result=p});return result}
 function request(url,mode='navigate',method='GET'){let result;handlers.fetch({request:{url,mode,method},respondWith:p=>result=p});return result}
 return {calls,records,event,request,setOffline:()=>offline=true,response};
}
test('fresh app shell precache bypasses stale HTTP cache and activates without clearing other app caches',async()=>{
 const h=harness();await h.event('install');const req=h.calls.find(x=>x[0]==='precache')[1];
 assert.ok(req.some(x=>x.url==='./crm-ui.js'));assert.ok(req.some(x=>x.url==='./inventory-ui.js'));assert.ok(req.some(x=>x.url==='./inventory-store.js'));assert.ok(req.every(x=>x.opts.cache==='reload'));
 await h.event('activate');assert.deepEqual(h.calls.filter(x=>x[0]==='delete').map(x=>x[1]),['io-shell-v38','io-shell-v39','io-shell-v40']);assert.ok(h.calls.some(x=>x[0]==='claim'));
});
test('same-origin shell uses a fresh network response; offline navigation falls back to cached shell, not fake JavaScript',async()=>{
 const h=harness();assert.equal(await h.request('https://example.invalid/inside-out-qc/'),h.response);
 assert.ok(h.calls.some(x=>x[0]==='fetch'&&x[2].cache==='no-store'));
 h.setOffline();h.records.set('./index.html',{offline:true});
 assert.equal(await h.request('https://example.invalid/inside-out-qc/?new=1'),h.response);
 assert.equal((await h.request('https://example.invalid/inside-out-qc/unseen')).offline,true);
 assert.deepEqual(await h.request('https://example.invalid/inside-out-qc/unavailable.js','script'),{error:true});
});
test('service worker does not intercept CRM database, auth or POST traffic',()=>{
 const h=harness();assert.equal(h.request('https://firestore.googleapis.com/v1/projects/example','cors'),undefined);
 assert.equal(h.request('https://example.invalid/inside-out-qc/','navigate','POST'),undefined);
 assert.equal(h.calls.length,0);
});

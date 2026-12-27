/* Device-local unread alerts, shared by the foreground app and push worker. */
(function(root){
  'use strict';
  var dbPromise;
  function db(){
    if(!dbPromise)dbPromise=new Promise(function(resolve,reject){
      var r=root.indexedDB.open('iohs-alert-inbox-v1',1);
      r.onupgradeneeded=function(){r.result.createObjectStore('state');};
      r.onsuccess=function(){resolve(r.result);};r.onerror=function(){reject(r.error);};
    }).catch(function(e){dbPromise=null;throw e;});
    return dbPromise;
  }
  function count(s){return s.items.reduce(function(n,x){return n+(!x.read?1:0);},0);}
  function mutate(s,action,payload){
    s=s||{items:[]};
    if(action==='add'&&payload&&typeof payload.eventId==='string'&&payload.eventId.length<=150&&payload.eventId.length>0&&!s.items.some(function(x){return x.id===payload.eventId;})){
      var titles=['Employee active','Employee session ended','Daily activity summary','Weekly activity report','Photo uploaded','TEST: Photo uploaded'];
      s.items.unshift({id:payload.eventId,title:titles.includes(payload.title)?payload.title:'IOHS activity',at:Date.now(),read:false});
      s.items=s.items.slice(0,999);
    }
    if(action==='read')s.items.forEach(function(x){x.read=true;});
    if(action==='reset')s.items=[];
    return s;
  }
  async function update(action,payload){
    var d=await db();
    return new Promise(function(resolve,reject){
      var tx=d.transaction('state','readwrite'),store=tx.objectStore('state'),r=store.get('inbox'),s;
      r.onsuccess=function(){s=mutate(r.result,action,payload);store.put(s,'inbox');};
      tx.oncomplete=function(){resolve(s);};tx.onabort=tx.onerror=function(){reject(tx.error);};
    });
  }
  async function badge(n){
    try{if(n>0&&root.navigator.setAppBadge)await root.navigator.setAppBadge(n);
      else if(n===0&&root.navigator.clearAppBadge)await root.navigator.clearAppBadge();
    }catch(e){/* OS may not support or permit badges. Inbox still works. */}
  }
  root.IOBadge={update:update,count:count,badge:badge,mutate:mutate};
})(globalThis);

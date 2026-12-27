/* Unread activity: local persistence plus recovery from the owner-only activity feed. */
(function(root){
  'use strict';
  var dbPromise;
  var titles=['Employee active','Employee session ended','Daily activity summary','Weekly activity report','Photo uploaded','TEST: Photo uploaded'];
  function db(){
    if(!dbPromise)dbPromise=new Promise(function(resolve,reject){
      var r=root.indexedDB.open('iohs-alert-inbox-v1',1),timer=setTimeout(function(){reject(Error('Inbox storage unavailable'));},2500);
      r.onupgradeneeded=function(){r.result.createObjectStore('state');};
      r.onsuccess=function(){clearTimeout(timer);resolve(r.result);};r.onerror=r.onblocked=function(){clearTimeout(timer);reject(r.error||Error('Inbox storage blocked'));};
    }).catch(function(e){dbPromise=null;throw e;});
    return dbPromise;
  }
  function count(s){return (s.items||[]).reduce(function(n,x){return n+(!x.read?1:0);},0);}
  function title(t){return titles.includes(t)?t:'IOHS activity';}
  function validId(id){return typeof id==='string'&&id.length>0&&id.length<=150;}
  // Keep acknowledgements and deletion markers separate from visible items.
  // The server only recovers seven days of alerts; allow ample replay history.
  function merge(s,prior){
    var byId=new Map(),deleted=new Set(),through=Math.max(0,Number(s?.readThrough)||0,Number(prior?.readThrough)||0);
    for(var id of [...(s?.deleted||[]),...(prior?.deleted||[])])if(validId(id))deleted.add(id);
    var markers=[...deleted].slice(-10000);deleted=new Set(markers);
    for(var x of [...(s?.items||[]),...(prior?.items||[])]){
      if(!validId(x?.id)||deleted.has(x.id))continue;
      var old=byId.get(x.id),at=Number.isFinite(x.at)?x.at:Date.now();
      byId.set(x.id,{id:x.id,title:title(x.title),at:at,read:!!x.read||!!old?.read||at<=through});
    }
    return {items:[...byId.values()].sort((a,b)=>b.at-a.at).slice(0,999),deleted:markers,readThrough:through};
  }
  function mutate(s,action,payload,prior){
    s=merge(s,prior);
    if(action==='add'||action==='merge'){
      var incoming=action==='add'?[payload]:payload||[];
      var known=new Set([...s.items.map(x=>x.id),...s.deleted]);
      for(var d of incoming){
        if(!validId(d?.eventId)||known.has(d.eventId))continue;
        var at=Number.isFinite(d.at)&&d.at>0?d.at:Date.now();
        known.add(d.eventId);s.items.unshift({id:d.eventId,title:title(d.title),at:at,read:at<=s.readThrough});
      }
      s.items.sort((a,b)=>b.at-a.at);s.items=s.items.slice(0,999);
    }
    if(action==='read')s.items.forEach(function(x){x.read=true;});
    if(action==='readIds'){var ids=new Set(Array.isArray(payload)?payload:[]);s.items.forEach(function(x){if(ids.has(x.id))x.read=true;});}
    if(action==='readThrough'){
      var cutoff=Number(payload?.at),selected=new Set(Array.isArray(payload?.ids)?payload.ids:[]);
      if(Number.isFinite(cutoff)&&cutoff>0)s.readThrough=Math.max(s.readThrough,Math.min(cutoff,Date.now()));
      s.items.forEach(function(x){if(selected.has(x.id)||x.at<=s.readThrough)x.read=true;});
    }
    if(action==='deleteIds'){
      var removed=new Set(Array.isArray(payload)?payload.filter(validId):[]);
      s.items=s.items.filter(x=>!removed.has(x.id));
      s.deleted=[...new Set([...s.deleted,...removed])].slice(-10000);
    }
    if(action==='reset')s={items:[],deleted:[],readThrough:0};
    return s;
  }
  async function update(action,payload,prior){
    var d=await db();
    return new Promise(function(resolve,reject){
      var tx=d.transaction('state','readwrite'),store=tx.objectStore('state'),r=store.get('inbox'),s;
      var timer=setTimeout(function(){try{tx.abort();}catch(e){}reject(Error('Inbox storage timed out'));},2500);
      r.onsuccess=function(){s=mutate(r.result,action,payload,prior);store.put(s,'inbox');};
      tx.oncomplete=function(){clearTimeout(timer);resolve(s);};tx.onabort=tx.onerror=function(){clearTimeout(timer);reject(tx.error||Error('Inbox storage failed'));};
    });
  }
  // The OS notification center offers a second recovery source when a worker's
  // IndexedDB is unavailable. Older alerts use existing tags as their event IDs.
  function notificationEvent(n){
    var prefix='io-activity-',id=n?.data?.eventId||((n?.tag||'').startsWith(prefix)?n.tag.slice(prefix.length):'');
    if(n?.data?.activity!==true||!validId(id))return null;
    return {eventId:id,title:title(n.title),at:Number(n.data.at||n.timestamp)||Date.now()};
  }
  async function notifications(reg){
    try{return (await reg.getNotifications()).map(notificationEvent).filter(Boolean);}catch(e){return [];}
  }
  async function badge(n){
    try{
      if(n>0&&root.navigator.setAppBadge){await root.navigator.setAppBadge(n);return true;}
      if(n===0&&root.navigator.clearAppBadge){try{await root.navigator.clearAppBadge();return true;}catch(e){/* fall back to setAppBadge(0) */}}
      if(n===0&&root.navigator.setAppBadge){await root.navigator.setAppBadge(0);return true;}
    }catch(e){/* OS may not support or permit badges. Inbox still works. */}
    return false;
  }
  root.IOBadge={update:update,count:count,badge:badge,mutate:mutate,notifications:notifications,notificationEvent:notificationEvent};
})(globalThis);



/* Inventory: online-only, shared by verified IOHS owner and supervisors.
   All updates use document versions; no local persistent stock cache. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.IOInventoryStore=factory();
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  var CATEGORIES=['power','hand','qc','safety','consumables','other'];
  var CONDITIONS=['ready','service','damaged'];
  function text(v,max,label,required){
    if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim()))throw Error('Enter a valid '+label+'.');
    return v.trim();
  }
  function qty(v){
    if(typeof v==='string'&&/^\d{1,5}$/.test(v))v=Number(v);
    if(!Number.isInteger(v)||v<0||v>99999)throw Error('Quantities must be whole numbers from 0 to 99,999.');
    return v;
  }
  function ident(v){if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v))throw Error('Invalid inventory identifier.');return v;}
  function normalize(x){
    if(!CATEGORIES.includes(x.category)||!CONDITIONS.includes(x.condition)||typeof x.archived!=='boolean')throw Error('Choose a valid category and condition.');
    var r={name:text(x.name,120,'item name',true),model:text(x.model,100,'model or SKU'),
      category:x.category,condition:x.condition,truckQty:qty(x.truckQty),trailerQty:qty(x.trailerQty),
      truckMin:qty(x.truckMin),trailerMin:qty(x.trailerMin),truckSpot:text(x.truckSpot,100,'truck location'),
      trailerSpot:text(x.trailerSpot,100,'trailer location'),notes:text(x.notes,500,'notes'),archived:x.archived};
    if(r.archived&&(r.truckQty||r.trailerQty))throw Error('Set both counts to zero before archiving.');
    return r;
  }
  function transfer(item,from,amount){
    if(item.archived||!['truck','trailer'].includes(from))throw Error('Choose an active item and a source location.');
    var n=qty(amount),r=Object.assign({},item),to=from==='truck'?'trailer':'truck';
    if(!n||n>r[from+'Qty'])throw Error('Enter a quantity available at the source.');
    r[from+'Qty']-=n;r[to+'Qty']+=n;normalize(r);return r;
  }
  function needsAttention(r){return !r.archived&&(r.truckQty<r.truckMin||r.trailerQty<r.trailerMin||r.condition!=='ready');}
  function newId(){var bytes=new Uint8Array(16);crypto.getRandomValues(bytes);return Array.from(bytes,function(b){return b.toString(16).padStart(2,'0');}).join('');}
  function encode(v){if(typeof v==='string')return {stringValue:v};if(typeof v==='boolean')return {booleanValue:v};return {integerValue:String(v)};}
  function decode(doc){
    var data={};Object.keys(doc.fields||{}).forEach(function(k){
      var v=doc.fields[k];
      if('stringValue'in v)data[k]=v.stringValue;
      else if('integerValue'in v)data[k]=Number(v.integerValue);
      else if('booleanValue'in v)data[k]=v.booleanValue;
      else if('timestampValue'in v)data[k]=v.timestampValue;
      else throw Error('Invalid inventory data.');
    });
    return Object.assign(normalize(data),{id:ident(doc.name.split('/').pop()),_version:doc.updateTime,
      updatedAt:data.updatedAt,updatedBy:data.updatedBy,createdAt:data.createdAt,createdBy:data.createdBy});
  }
  function create(options){
    function start(){
      var s=options.session();
      if(!s||!s.valid()||!['owner','supervisor'].includes(s.role))throw Error('Verified owner or supervisor access is required.');
      ident(s.projectId);ident(s.uid);return s;
    }
    function base(s){return 'projects/'+s.projectId+'/databases/(default)/documents';}
    async function send(s,suffix,method,body){
      if(!s.valid())throw Error('Your inventory session changed.');
      var token=await s.getToken();if(!s.valid()||!token)throw Error('Sign in again to use Inventory.');
      var opts={method:method||'GET',cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token}};
      if(body){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
      var res=await options.fetch('https://firestore.googleapis.com/v1/'+base(s)+suffix,opts);
      if(!s.valid())throw Error('Your inventory session changed.');
      if(!res.ok){
        var status='';try{status=(await res.json()).error.status;}catch(e){}
        if(res.status===401||res.status===403)throw Error('Inventory access is unavailable. Check staff access and database setup.');
        if(res.status===409||res.status===412||status==='FAILED_PRECONDITION'||status==='ABORTED')throw Error('This item changed on another device. Refresh the inventory before editing again.');
        throw Error('Inventory request failed. Refresh to verify the latest counts before retrying.');
      }
      var data=await res.json();if(!s.valid())throw Error('Your inventory session changed.');return data;
    }
    async function list(){
      var s=start(),rows=[],seen=new Set(),token='';
      do {
        var res=await send(s,'/inventoryItems?pageSize='+Math.min(100,1000-rows.length)+(token?'&pageToken='+encodeURIComponent(token):''));
        for(var d of (res.documents||[])){if(!seen.has(d.name)){seen.add(d.name);rows.push(decode(d));}}
        if(res.nextPageToken&&res.nextPageToken===token)throw Error('Inventory list could not be fully loaded.');
        token=res.nextPageToken||'';
      }while(token&&rows.length<1000);
      return {items:rows,truncated:!!token};
    }
    async function save(item){
      var s=start(),data=normalize(item),existing=!!item._version,id=ident(item.id||newId());
      if(existing&&!item.id)throw Error('Refresh before editing.');
      if(!existing&&data.archived)throw Error('New items must be active.');
      data.updatedBy=s.uid;if(!existing)data.createdBy=s.uid;
      var fields={};Object.keys(data).forEach(function(k){fields[k]=encode(data[k]);});
      var w={update:{name:base(s)+'/inventoryItems/'+id,fields:fields},
        currentDocument:existing?{updateTime:item._version}:{exists:false},
        updateTransforms:(existing?['updatedAt']:['createdAt','updatedAt']).map(function(k){return {fieldPath:k,setToServerValue:'REQUEST_TIME'};})};
      if(existing)w.updateMask={fieldPaths:Object.keys(fields)};
      await send(s,':commit','POST',{writes:[w]});
      return id;
    }
    return Object.freeze({load:list,save:save});
  }
  return Object.freeze({create:create,normalize:normalize,transfer:transfer,needsAttention:needsAttention,newId:newId,CATEGORIES:CATEGORIES,CONDITIONS:CONDITIONS});
});

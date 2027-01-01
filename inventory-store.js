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
  // CSV imports contain purchase facts only. No prices, personal details or receipt files.
  // A durable review ID derives from vendor/date/receipt/item code, not the file name.
  function purchase(x){
    var d={name:text(x.name,120,'item name',true),model:text(x.model,100,'model or SKU',true),
      category:x.category,vendor:text(x.vendor,60,'vendor',true),date:text(x.date,10,'purchase date',true),
      receipt:text(x.receipt,120,'receipt reference',true),purchasedQty:qty(x.purchasedQty),unit:text(x.unit,30,'unit',true)};
    if(!CATEGORIES.includes(d.category)||!d.purchasedQty||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||
      !Number.isFinite(Date.parse(d.date))||new Date(d.date).toISOString().slice(0,10)!==d.date)throw Error('Invalid purchase category, date or quantity.');
    return d;
  }
  function csvRows(data){
    if(typeof data!=='string'||data.length>1000000)throw Error('Choose a CSV under 1 MB.');
    data=data.replace(/^\uFEFF/,'');var rows=[],row=[],field='',quoted=false,closed=false;
    for(var i=0;i<data.length;i++){
      var c=data[i];
      if(quoted){if(c==='"'){if(data[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
      if(c==='"'){if(field||closed)throw Error('Invalid CSV quoting.');quoted=true;continue;}
      if(c===','||c==='\n'||c==='\r'){row.push(field);field='';closed=false;if(c!==','){if(c==='\r'&&data[i+1]==='\n')i++;if(row.some(Boolean))rows.push(row);row=[];}continue;}
      if(closed)throw Error('Invalid CSV quoting.');
      field+=c;
    }
    if(quoted)throw Error('Unclosed CSV quote.');
    row.push(field);if(row.some(Boolean))rows.push(row);
    if(rows.length<2||rows.length>501)throw Error('Import 1–500 purchase rows at a time.');
    var header=rows.shift(),mapping={name:'item_name',model:'barcode_or_model',category:'category',vendor:'vendor',date:'purchase_date',receipt:'receipt_reference',purchasedQty:'historical_purchase_qty',unit:'unit'};
    if(new Set(header).size!==header.length||Object.values(mapping).some(k=>!header.includes(k)))throw Error('CSV is missing required purchase columns.');
    return rows.map(function(r,i){if(r.length!==header.length)throw Error('CSV row '+(i+2)+' has the wrong number of columns.');var o={};Object.keys(mapping).forEach(k=>o[k]=r[header.indexOf(mapping[k])]);return purchase(o);});
  }
  async function hashKey(key){var hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');}
  function canonical(v){return v.toLowerCase().replace(/\s+/g,' ').trim();}
  async function purchaseId(x){var r=purchase(x);return 'p_'+await hashKey(JSON.stringify([r.vendor,r.date,r.receipt,r.model].map(canonical)));}
  async function productKey(x){return 'm_'+await hashKey(canonical(purchase(x).model));}
  function matchesPurchase(p,r){return p.model.trim().toLowerCase()===r.model.trim().toLowerCase()||p.name.trim().toLowerCase()===r.name.trim().toLowerCase();}
  function reviewItem(p,x){
    return normalize({name:p.name,model:p.model,category:p.category,condition:x.condition,truckQty:x.truckQty,trailerQty:x.trailerQty,
      truckMin:0,trailerMin:0,truckSpot:x.truckSpot,trailerSpot:x.trailerSpot,
      notes:'Purchase: '+p.vendor+' · '+p.date+' · '+p.purchasedQty+' '+p.unit+'(s) historically purchased. '+(x.notes||''),archived:false});
  }
  function decodePurchase(doc){
    var data={};Object.keys(doc.fields||{}).forEach(k=>{var v=doc.fields[k];data[k]='stringValue'in v?v.stringValue:'integerValue'in v?Number(v.integerValue):v.timestampValue;});
    return Object.assign(purchase(data),{id:ident(doc.name.split('/').pop()),_version:doc.updateTime,status:data.status,reviewNote:data.reviewNote,
      inventoryId:data.inventoryId,productKey:data.productKey,reviewedBy:data.reviewedBy,updatedAt:data.updatedAt});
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
    async function loadPurchases(){
      var s=start(),rows=[],token='';
      do{var res=await send(s,'/inventoryPurchases?pageSize=100'+(token?'&pageToken='+encodeURIComponent(token):''));
        rows.push(...(res.documents||[]).map(decodePurchase));
        if(res.nextPageToken&&res.nextPageToken===token)throw Error('Purchase list could not be fully loaded.');
        token=res.nextPageToken||'';
      }while(token&&rows.length<2000);
      return {items:rows,truncated:!!token};
    }
    function fieldsFor(data){var fields={};Object.keys(data).forEach(k=>fields[k]=encode(data[k]));return fields;}
    function stamp(existing){return (existing?['updatedAt']:['createdAt','updatedAt']).map(k=>({fieldPath:k,setToServerValue:'REQUEST_TIME'}));}
    async function importPurchases(records){
      var s=start();if(s.role!=='owner')throw Error('Only the owner can import purchases.');
      if(!Array.isArray(records)||!records.length||records.length>500)throw Error('Import 1–500 purchase rows at a time.');
      var map=new Map();
      for(var raw of records){var r=purchase(raw),id=await purchaseId(r);
        if(map.has(id)&&JSON.stringify(map.get(id))!==JSON.stringify(r))throw Error('Conflicting duplicate purchase rows. Correct the CSV.');
        map.set(id,r);
      }
      var existing=await loadPurchases();if(existing.truncated)throw Error('Purchase list is incomplete. Contact the administrator.');
      var prior=new Set(existing.items.map(r=>r.id)),writes=[];
      for(var [id,r] of map){if(prior.has(id))continue;var data=Object.assign({},r,{productKey:await productKey(r),status:'pending',reviewNote:'',inventoryId:'',reviewedBy:'',createdBy:s.uid,updatedBy:s.uid});
        writes.push({update:{name:base(s)+'/inventoryPurchases/'+id,fields:fieldsFor(data)},currentDocument:{exists:false},updateTransforms:stamp(false)});
      }
      var imported=0;
      for(var i=0;i<writes.length;i+=10){
        try{await send(s,':commit','POST',{writes:writes.slice(i,i+10)});imported+=writes.slice(i,i+10).length;}
        catch(e){throw Error('Import stopped. '+imported+' rows confirmed saved in this attempt. Refresh and re-import the same CSV safely. '+e.message);}
      }
      return {imported:imported,skipped:records.length-imported};
    }
    async function review(p,status,values){
      var s=start();if(p.status!=='pending'||!p._version||!p.id)throw Error('Refresh pending purchases before reviewing.');
      var id=ident(p.id),note=text(values.notes||'',300,'review note'),inventoryId='',writes=[];
      if(status==='verified'){
        var data=reviewItem(p,values);if(data.truckQty+data.trailerQty===0)throw Error('Enter a positive physical count, or choose Not found.');
        var current=await list();if(current.truncated)throw Error('Inventory list is incomplete. Refresh before confirming.');
        if(current.items.some(r=>matchesPurchase(p,r)))throw Error('An inventory item already matches. Check its counts and mark this purchase Already recorded.');
        inventoryId='purchase_'+await productKey(p);if(p.productKey!==inventoryId.slice(9))throw Error('Purchase product identity does not match. Refresh.');
        writes.push({update:{name:base(s)+'/inventoryItems/'+inventoryId,fields:fieldsFor(Object.assign({},data,{createdBy:s.uid,updatedBy:s.uid}))},
          currentDocument:{exists:false},updateTransforms:stamp(false)});
      }else if(!['not_found','already_recorded'].includes(status)||!note)throw Error('Enter a reason to close without adding stock.');
      var change={status:status,reviewNote:note,inventoryId:inventoryId,reviewedBy:s.uid,updatedBy:s.uid};
      writes.push({update:{name:base(s)+'/inventoryPurchases/'+id,fields:fieldsFor(change)},updateMask:{fieldPaths:Object.keys(change)},
        currentDocument:{updateTime:p._version},updateTransforms:stamp(true)});
      await send(s,':commit','POST',{writes:writes});
    }
    return Object.freeze({load:list,save:save,loadPurchases:loadPurchases,importPurchases:importPurchases,review:review});

  }
  return Object.freeze({create:create,normalize:normalize,transfer:transfer,needsAttention:needsAttention,newId:newId,purchase:purchase,csvRows:csvRows,purchaseId:purchaseId,productKey:productKey,matchesPurchase:matchesPurchase,reviewItem:reviewItem,CATEGORIES:CATEGORIES,CONDITIONS:CONDITIONS});
});

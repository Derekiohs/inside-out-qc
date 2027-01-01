/* CRM transport uses the signed-in Firebase ID token and Firestore REST, not the
   QC SDK's persistent IndexedDB cache. No customer records in localStorage,
   service-worker caches, or logs. The backend rules authorize every request. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./crm-model'));
  else root.IOCRMStore=factory(root.IOCRM);
})(typeof window!=='undefined'?window:globalThis,function(model){
  'use strict';
  var LIMIT=1000;
  var DEFAULT_REVIEW_LINK='https://search.google.com/local/writereview?placeid=ChIJ6TbERmFHw2wRPK-w4mePDsw';
  function safeId(v){if(typeof v!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v))throw Error('Invalid CRM identifier');return v;}
  function reviewLink(input){
    var raw=String(input||'').trim();
    if(!raw)return '';
    if(raw.length>500||!/^https:\/\//.test(raw))throw Error('Enter the HTTPS review link from your Google Business Profile.');
    var u;
    try{u=new URL(raw);}catch(e){throw Error('Invalid Google review link.');}
    if(u.username||u.password||u.port||u.hash)throw Error('Invalid Google review link.');
    if(u.hostname==='g.page'&&/^\/(?:r\/)?[A-Za-z0-9_-]+\/review\/?$/.test(u.pathname)&&!u.search)return u.origin+u.pathname;
    if(u.hostname==='search.google.com'&&u.pathname==='/local/writereview'&&/^[A-Za-z0-9_-]{1,250}$/.test(u.searchParams.get('placeid')||'')&&Array.from(u.searchParams.keys()).join(',')==='placeid')return 'https://search.google.com/local/writereview?placeid='+u.searchParams.get('placeid');
    throw Error('Use the direct Google review link, not a general Maps or website URL.');
  }
  function draft(client,link){
    link=reviewLink(link);if(!link)throw Error('Set up the official Google review link first.');
    return 'Hi '+client.name+', thank you for choosing Inside Out Home Solutions. We appreciate the opportunity to work with you. If you have a moment, we would value your honest feedback about your experience on Google: '+link+'\n\nThank you,\nDerek\nInside Out Home Solutions';
  }
  function toField(value){
    if(value===null)return {nullValue:null};
    if(typeof value==='string')return {stringValue:value};
    if(typeof value==='boolean')return {booleanValue:value};
    if(Number.isSafeInteger(value))return {integerValue:String(value)};
    throw Error('Invalid CRM field.');
  }
  function fields(data){var out={};Object.keys(data).forEach(function(k){out[k]=toField(data[k]);});return out;}
  function fromField(v){
    if(Object.prototype.hasOwnProperty.call(v,'nullValue'))return null;
    if(typeof v.stringValue==='string')return v.stringValue;
    if(Object.prototype.hasOwnProperty.call(v,'booleanValue'))return v.booleanValue;
    if(Object.prototype.hasOwnProperty.call(v,'integerValue'))return Number(v.integerValue);
    if(typeof v.timestampValue==='string')return v.timestampValue;
    throw Error('Unexpected CRM data type.');
  }
  function decode(doc,kind){
    var v={};Object.keys(doc.fields||{}).forEach(function(k){v[k]=fromField(doc.fields[k]);});
    var id=safeId(doc.name.split('/').pop());
    if(kind==='settings')return {link:reviewLink(v.link),_version:doc.updateTime};
    var raw=Object.assign({},v,{id:id,createdAt:Date.parse(v.createdAt),updatedAt:Date.parse(v.updatedAt)});
    if(kind==='opportunities')raw.followUp=v.followUp?v.followUp.slice(0,10):'';
    var result=kind==='clients'?model.client(raw):model.lead(raw);
    if(kind==='clients')result.reviewRequestedAt=v.reviewRequestedAt?Date.parse(v.reviewRequestedAt):null;
    result._version=doc.updateTime;
    return result;
  }
  function create(options){
    function start(){
      var s=options.session();
      if(!s||!s.valid()||!s.projectId||!s.uid)throw Error('An active project manager connection is required.');
      safeId(s.projectId);safeId(s.uid);
      return s;
    }
    function base(s){return 'projects/'+s.projectId+'/databases/(default)/documents';}
    function path(s,kind,id){return '/crmPrivate/'+s.uid+'/'+kind+(id?'/'+safeId(id):'');}
    function send(s,suffix,method,body,missing){
      return Promise.resolve().then(function(){
        if(!s.valid())throw Error('Your CRM session changed.');
        return s.getToken();
      }).then(function(token){
        if(!s.valid())throw Error('Your CRM session changed.');
        if(typeof token!=='string'||!token)throw Error('Sign in again to use CRM.');
        var opts={method:method||'GET',cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token}};
        if(body){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
        return options.fetch('https://firestore.googleapis.com/v1/'+base(s)+suffix,opts);
      }).then(function(res){
        if(!s.valid())throw Error('Your CRM session changed.');
        if(res.status===404&&missing)return null;
        if(!res.ok){
          if(res.status===401||res.status===403)throw Error('CRM access is unavailable. Verify your staff account and CRM database setup.');
          if(res.status===409||res.status===412)throw Error('This record changed on another device. Refresh before editing again.');
          throw Error('CRM could not complete the request ('+res.status+'). Refresh before retrying.');
        }
        return res.json();
      }).then(function(data){if(!s.valid())throw Error('Your CRM session changed.');return data;});
    }
    function list(s,kind){
      var records=[],seen=new Set();
      function page(token){
        var size=Math.min(100,LIMIT-records.length);
        if(size<=0)return Promise.resolve({records:records,truncated:!!token});
        var q='?pageSize='+size+(token?'&pageToken='+encodeURIComponent(token):'');
        return send(s,path(s,kind)+q).then(function(res){
          (res.documents||[]).forEach(function(d){if(!seen.has(d.name)){seen.add(d.name);records.push(decode(d,kind));}});
          if(!res.nextPageToken)return {records:records,truncated:false};
          if(records.length>=LIMIT)return {records:records,truncated:true};
          if(res.nextPageToken===token)throw Error('CRM returned an invalid page token.');
          return page(res.nextPageToken);
        });
      }
      return page('');
    }
    function getSettings(s){
      return send(s,path(s,'settings','reviews'),'GET',null,true).then(function(d){return d?decode(d,'settings'):{link:DEFAULT_REVIEW_LINK,_version:null};});
    }
    function makeWrite(s,kind,id,data,existing,transforms,custom){
      var f=fields(data);Object.keys(custom||{}).forEach(function(k){f[k]=custom[k];});
      var w={update:{name:base(s)+path(s,kind,id),fields:f},currentDocument:existing?{updateTime:existing}:{exists:false},
        updateTransforms:transforms.map(function(k){return {fieldPath:k,setToServerValue:'REQUEST_TIME'};})};
      if(existing)w.updateMask={fieldPaths:Object.keys(f)};
      return w;
    }
    function write(s,kind,id,data,existing,transforms,custom){return send(s,':commit','POST',{writes:[makeWrite(s,kind,id,data,existing,transforms,custom)]});}
    function createClient(input){var s=start(),r=model.client(input);if(input._version)throw Error('Use edit for an existing client.');
      return write(s,'clients',r.id,{name:r.name,email:r.email,phone:r.phone,address:r.address},null,['createdAt','updatedAt']);
    }
    function saveClient(input){var s=start(),r=model.client(input);if(!input._version)throw Error('Refresh before editing.');
      return write(s,'clients',r.id,{name:r.name,email:r.email,phone:r.phone,address:r.address},input._version,['updatedAt']);
    }
    function leadContent(r){return {name:r.name,scope:r.scope,source:r.source,estimatedCents:r.estimatedCents};}
    function followUp(r){return {followUp:r.followUp?{timestampValue:r.followUp+'T12:00:00Z'}:{nullValue:null}};}
    return Object.freeze({
      load: function(){var s=start();return Promise.all([list(s,'clients'),list(s,'opportunities'),getSettings(s)]).then(function(x){
        return {clients:x[0].records,leads:x[1].records,settings:x[2],truncated:x[0].truncated||x[1].truncated};
      });},
      createClient:createClient,saveClient:saveClient,
      quickLead:function(inputClient,inputLead){
        var s=start(),l=model.lead(inputLead),c=inputClient?model.client(inputClient):null;
        if(l.stage!=='new'||l.archived||inputLead._version||(c&&(inputClient._version||l.clientId!==c.id)))throw Error('Invalid new inquiry.');
        var writes=[];
        if(c)writes.push(makeWrite(s,'clients',c.id,{name:c.name,email:c.email,phone:c.phone,address:c.address},null,['createdAt','updatedAt']));
        writes.push(makeWrite(s,'opportunities',l.id,Object.assign(leadContent(l),{clientId:l.clientId,stage:l.stage,archived:false}),null,['createdAt','updatedAt'],followUp(l)));
        return send(s,':commit','POST',{writes:writes});
      },
      createLead:function(input){var s=start(),r=model.lead(input);if(r.stage!=='new'||r.archived||input._version)throw Error('New leads must start in New inquiry.');
        return write(s,'opportunities',r.id,Object.assign(leadContent(r),{clientId:r.clientId,stage:r.stage,archived:false}),null,['createdAt','updatedAt'],followUp(r));},
      saveLead:function(input){var s=start(),r=model.lead(input);if(r.archived||!input._version)throw Error('Restore the lead or refresh before editing.');
        return write(s,'opportunities',r.id,leadContent(r),input._version,['updatedAt'],followUp(r));},
      stage:function(record,next){var s=start(),r=model.changeStage(record,next,Math.max(Date.now(),record.updatedAt));if(!record._version)throw Error('Refresh before editing.');
        return write(s,'opportunities',r.id,{stage:r.stage},record._version,['updatedAt']);},
      reopen:function(record){var s=start(),r=model.lead(record);if(r.archived||!record._version||['won','lost'].indexOf(r.stage)<0)throw Error('Only a closed, unarchived lead can reopen.');
        return write(s,'opportunities',r.id,{stage:'qualified'},record._version,['updatedAt']);},
      archive:function(record,archived){var s=start(),r=model.lead(record);if(!record._version||typeof archived!=='boolean'||archived===r.archived)throw Error('Refresh before editing.');
        return write(s,'opportunities',r.id,{archived:archived},record._version,['updatedAt']);},
      saveReviewLink:function(link,version){var s=start();return write(s,'settings','reviews',{link:reviewLink(link)},version||null,version?['updatedAt']:['createdAt','updatedAt']);},
      markReview:function(client){var s=start(),r=model.client(client);if(!client._version)throw Error('Refresh before marking as sent.');
        // The owner confirms the message was actually sent; opening a draft never calls this.
        var w={update:{name:base(s)+path(s,'clients',r.id),fields:{}},updateMask:{fieldPaths:[]},currentDocument:{updateTime:client._version},updateTransforms:['reviewRequestedAt','updatedAt'].map(function(k){return {fieldPath:k,setToServerValue:'REQUEST_TIME'};})};
        // A same-value name patch avoids ambiguity in an empty update mask.
        w.update.fields.name={stringValue:r.name};w.updateMask.fieldPaths=['name'];
        return send(s,':commit','POST',{writes:[w]});}
    });
  }
  return Object.freeze({create:create,reviewLink:reviewLink,draft:draft,decode:decode});
});

/* IOHS CRM domain model. Pure functions; no network, storage, or QC mutation. */
(function(root,factory){
  var model = factory();
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.IOCRM = model;
})(typeof window !== 'undefined' ? window : globalThis,function(){
  'use strict';
  var STAGES = Object.freeze(['new','qualified','consultation','estimating','proposal','won','lost']);
  var SOURCES = Object.freeze(['referral','website','google','designer','architect','social','repeat','other']);
  var ACTIVE = STAGES.slice(0,5);
  function string(value,label,max,required){
    if (value == null) value = '';
    if (typeof value !== 'string') throw new Error(label+' must be text');
    var s=value.trim();
    if ((required && !s) || s.length>max) throw new Error('Invalid '+label);
    return s;
  }
  function id(value,label){ var s=string(value,label,128,true); if(!/^[a-zA-Z0-9_-]+$/.test(s)) throw new Error('Invalid '+label); return s; }
  function timestamp(n){ if(!Number.isSafeInteger(n)||n<0||n>8640000000000000) throw new Error('Invalid timestamp'); return n; }
  function date(value){
    if(value==null||value==='') return '';
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid follow-up date');
    var t=Date.parse(value+'T00:00:00Z');
    if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==value) throw new Error('Invalid follow-up date');
    return value;
  }
  function amount(n){
    if(n==null||n==='') return null;
    if(!Number.isSafeInteger(n)||n<0||n>10000000000) throw new Error('Invalid estimated value in cents');
    return n;
  }
  function memberOf(value,list,label){ if(list.indexOf(value)===-1) throw new Error('Invalid '+label);return value; }
  function client(input){
    var email=string(input.email,'email',254,false);
    var phone=string(input.phone,'phone',40,false);
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid email');
    if(!email&&!phone) throw new Error('Enter a phone or email');
    return {id:id(input.id,'client ID'),name:string(input.name,'client name',150,true),email:email,phone:phone,address:string(input.address,'address',300,false),createdAt:timestamp(input.createdAt),updatedAt:timestamp(input.updatedAt)};
  }
  function lead(input){
    return {id:id(input.id,'lead ID'),clientId:id(input.clientId,'client ID'),name:string(input.name,'project name',180,true),scope:string(input.scope,'scope',2000,false),stage:memberOf(input.stage,STAGES,'stage'),source:memberOf(input.source,SOURCES,'source'),estimatedCents:amount(input.estimatedCents),followUp:date(input.followUp),archived:input.archived===true,createdAt:timestamp(input.createdAt),updatedAt:timestamp(input.updatedAt)};
  }
  function changeStage(record,next,at){
    var current=lead(record);
    memberOf(next,STAGES,'stage');
    if(current.archived) throw new Error('Restore archived opportunity first');
    if(ACTIVE.indexOf(current.stage)===-1 && next!==current.stage) throw new Error('Closed opportunity requires an explicit reopen');
    if(timestamp(at)<current.updatedAt) throw new Error('Stale update');
    return lead(Object.assign({},current,{stage:next,updatedAt:at}));
  }
  function summary(records,today){
    today=date(today);if(!today)throw new Error('Today is required');
    var out={activeCount:0,pipelineCents:0,proposalCents:0,wonCents:0,unknownValueCount:0,overdueCount:0,dueTodayCount:0,byStage:{}};
    STAGES.forEach(function(s){out.byStage[s]={count:0,knownCents:0};});
    records.forEach(function(data){
      var r=lead(data); if(r.archived) return;
      var group=out.byStage[r.stage], value=r.estimatedCents;
      group.count++; if(value!==null)group.knownCents+=value;
      if(r.stage==='won'&&value!==null)out.wonCents+=value;
      if(ACTIVE.indexOf(r.stage)===-1)return;
      out.activeCount++;
      if(value===null)out.unknownValueCount++;else out.pipelineCents+=value;
      if(r.stage==='proposal'&&value!==null)out.proposalCents+=value;
      if(r.followUp&&r.followUp<today)out.overdueCount++;
      if(r.followUp===today)out.dueTodayCount++;
    });
    return out;
  }
  return Object.freeze({STAGES:STAGES,SOURCES:SOURCES,client:client,lead:lead,changeStage:changeStage,summary:summary});
});

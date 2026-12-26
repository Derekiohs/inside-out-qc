'use strict';
const {initializeApp}=require('firebase-admin/app');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {getMessaging}=require('firebase-admin/messaging');
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {onDocumentCreated}=require('firebase-functions/v2/firestore');
const {onSchedule}=require('firebase-functions/v2/scheduler');
const {defineSecret}=require('firebase-functions/params');
const {createHash,randomUUID}=require('node:crypto');
const M=require('./activity-model');
initializeApp();
const db=getFirestore(), REGION='us-central1';
const SID=defineSecret('ACTIVITY_TWILIO_SID'), AUTH=defineSecret('ACTIVITY_TWILIO_AUTH'), FROM=defineSecret('ACTIVITY_TWILIO_FROM');
const coll=name=>db.collection(name);
async function role(req,expected){
  const uid=req.auth?.uid;
  if(!uid)throw new HttpsError('unauthenticated','Sign in first.');
  const snap=await coll('staff').doc(uid).get(),staff=snap.data();
  if(!staff||staff.active!==true||(expected==='field'?!['field','supervisor'].includes(staff.role):staff.role!==expected))throw new HttpsError('permission-denied','Active '+expected+' account required.');
  return {uid,staff};
}
function client(req){
  const id=req.data?.clientId;
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{8,100}$/.test(id))throw new HttpsError('invalid-argument','Invalid session identifier.');
  return id;
}
function event(tx,id,type,uid,name,at,text,ms=0){
  tx.create(coll('activityEvents').doc(id),{type,uid,name,at,text,activeMs:ms});
}
function addCredit(tx,uid,name,now,ms){
  for(const piece of M.splitCredit(now,ms)){
    tx.set(coll('activityDaily').doc(piece.day+'_'+uid),{
      uid,name,day:piece.day,activeMs:FieldValue.increment(piece.ms)
    },{merge:true});
  }
}
function closeState(tx,ref,state,at,ms,reason){
  tx.update(ref,{active:false,endedAt:at,lastSeenAt:at,activeMs:ms,endReason:reason});
  tx.set(coll('activitySessions').doc(state.sessionId),{endedAt:at,activeMs:ms,endReason:reason},{merge:true});
  event(tx,'end_'+state.sessionId,'ended',state.uid,state.name,at,
    state.name+' ended an app session ('+M.duration(ms)+').',ms);
}
exports.activityPulse=onCall({region:REGION,maxInstances:5},async req=>{
  const {uid,staff}=await role(req,'field'),clientId=client(req),name=M.safeName(staff),ref=coll('activity').doc(uid);
  return db.runTransaction(async tx=>{
    // Read membership in the transaction so revocation cannot race a write.
    const [membership,snap,config]=await Promise.all([tx.get(coll('staff').doc(uid)),tx.get(ref),tx.get(coll('activityConfig').doc('main'))]);
    const authorized=membership.data();
    if(authorized?.active!==true||!['field','supervisor'].includes(authorized.role))throw new HttpsError('permission-denied','Staff access revoked.');
    if(config.data()?.trackingEnabled!==true)throw new HttpsError('failed-precondition','Activity tracking is not enabled.');
    const old=snap.data(),now=Date.now();
    if(old?.active&&now-old.lastSeenAt<=M.STALE_MS){
      if(now-old.lastSeenAt<M.MIN_HEARTBEAT_MS)return {active:true,sessionId:old.sessionId};
      const delta=M.credit(old.lastSeenAt,now),total=old.activeMs+delta;
      tx.update(ref,{clientId,lastSeenAt:now,activeMs:total});
      tx.set(coll('activitySessions').doc(old.sessionId),{lastSeenAt:now,activeMs:total},{merge:true});
      addCredit(tx,uid,name,now,delta);
      return {active:true,sessionId:old.sessionId};
    }
    if(old?.active)closeState(tx,ref,old,old.lastSeenAt,old.activeMs,'heartbeat expired');
    const sessionId=randomUUID(),state={uid,name,clientId,sessionId,active:true,startedAt:now,lastSeenAt:now,activeMs:0,endedAt:null};
    tx.set(ref,state);
    tx.create(coll('activitySessions').doc(sessionId),{uid,name,startedAt:now,lastSeenAt:now,activeMs:0,endedAt:null});
    event(tx,'start_'+sessionId,'active',uid,name,now,name+' is active in Inside Out QC.');
    addCredit(tx,uid,name,now,0);
    // Include zero-minute sessions in daily/weekly reporting.
    tx.set(coll('activityDaily').doc(M.dayKey(now)+'_'+uid),{uid,name,day:M.dayKey(now),activeMs:FieldValue.increment(0),sessions:FieldValue.increment(1)},{merge:true});
    return {active:true,sessionId};
  });
});
exports.activityStop=onCall({region:REGION,maxInstances:5},async req=>{
  const {uid}=await role(req,'field'),clientId=client(req),ref=coll('activity').doc(uid);
  const reason=['hidden','idle','logout','closed'].includes(req.data?.reason)?req.data.reason:'closed';
  return db.runTransaction(async tx=>{
    const [membership,snap]=await Promise.all([tx.get(coll('staff').doc(uid)),tx.get(ref)]);
    if(membership.data()?.active!==true||!['field','supervisor'].includes(membership.data()?.role))throw new HttpsError('permission-denied','Staff access revoked.');
    const state=snap.data(),now=Date.now();
    if(!state?.active||state.clientId!==clientId)return {active:false};
    const delta=M.credit(state.lastSeenAt,now),end=now-state.lastSeenAt>M.STALE_MS?state.lastSeenAt:now;
    addCredit(tx,uid,state.name,end,delta);
    closeState(tx,ref,state,end,state.activeMs+delta,reason);
    return {active:false};
  });
});
// A closed browser cannot reliably send a final request. Expire stale heartbeats.
exports.activityExpire=onSchedule({schedule:'* * * * *',timeZone:M.ZONE,region:REGION,maxInstances:1},async()=>{
  const stale=await coll('activity').where('active','==',true).get();
  for(const doc of stale.docs){
    if(!doc.data().active)continue;
    await db.runTransaction(async tx=>{
      const s=(await tx.get(doc.ref)).data();
      if(s?.active&&Date.now()-s.lastSeenAt>=M.STALE_MS)closeState(tx,doc.ref,s,s.lastSeenAt,s.activeMs,'heartbeat expired');
    });
  }
});
async function report(type,days){
  const id=type+'_'+days[0],ref=coll('activityEvents').doc(id),rows=new Map();
  const snaps=await Promise.all(days.map(day=>coll('activityDaily').where('day','==',day).get()));
  for(const snap of snaps)for(const doc of snap.docs){
    const d=doc.data(),row=rows.get(d.uid)||{uid:d.uid,name:d.name,activeMs:0,sessions:0};
    row.activeMs+=Number(d.activeMs)||0;row.sessions+=Number(d.sessions)||0;rows.set(d.uid,row);
  }
  const people=[...rows.values()].sort((a,b)=>b.activeMs-a.activeMs);
  const total=people.reduce((n,p)=>n+p.activeMs,0);
  const label=type==='daily'?'Daily activity summary':'Weekly activity report';
  const text=label+' ('+days[0]+(days.length>1?' to '+days.at(-1):'')+'): '+M.duration(total)+' total app activity; '+
    (people.length?people.slice(0,8).map(p=>p.name+': '+M.duration(p.activeMs)).join('; '):'No tracked activity.')+
    (people.length>8?'; additional employees in dashboard.':'');
  await db.runTransaction(async tx=>{
    if((await tx.get(ref)).exists)return;
    tx.create(ref,{type,at:Date.now(),text,activeMs:total,days,people});
  });
}
// Daily snapshot at 7 PM Katy local time; weekly previous Mon–Sun at 7 AM Monday.
exports.activityDailyReport=onSchedule({schedule:'0 19 * * *',timeZone:M.ZONE,region:REGION},()=>report('daily',[M.dayKey(Date.now())]));
exports.activityWeeklyReport=onSchedule({schedule:'0 7 * * 1',timeZone:M.ZONE,region:REGION},()=>report('weekly',M.weekDays(Date.now())));
exports.activityPushConfig=onCall({region:REGION},async req=>{
  const {uid}=await role(req,'owner'),c=(await coll('activityConfig').doc('main').get()).data();
  if(c?.recipientUid!==uid||c.pushEnabled!==true||typeof c.vapidKey!=='string')throw new HttpsError('failed-precondition','Push setup is not configured.');
  return {vapidKey:c.vapidKey};
});
exports.activityRegisterPush=onCall({region:REGION},async req=>{
  const {uid}=await role(req,'owner'),c=(await coll('activityConfig').doc('main').get()).data();
  if(c?.recipientUid!==uid||c.pushEnabled!==true)throw new HttpsError('failed-precondition','Push setup is not configured.');
  const token=req.data?.token;
  if(typeof token!=='string'||token.length<30||token.length>4096)throw new HttpsError('invalid-argument','Invalid push token.');
  const id=createHash('sha256').update(token).digest('hex');
  await coll('activityPushTokens').doc(id).set({uid,token,updatedAt:Date.now()});
  return {ok:true};
});
exports.activityRemovePush=onCall({region:REGION},async req=>{
  const {uid}=await role(req,'owner'),token=req.data?.token;
  if(typeof token!=='string'||token.length<30||token.length>4096)throw new HttpsError('invalid-argument','Invalid push token.');
  const ref=coll('activityPushTokens').doc(createHash('sha256').update(token).digest('hex'));
  await db.runTransaction(async tx=>{const d=await tx.get(ref);if(d.data()?.uid===uid)tx.delete(ref);});
  return {ok:true};
});
// Each channel is claimed before contacting a provider. Unknown outcomes are
// deliberately not retried automatically, to avoid duplicate paid SMS.
async function deliver(eventId,channel,fn){
  const ref=coll('activityDelivery').doc(eventId+'_'+channel);
  const claimed=await db.runTransaction(async tx=>{
    if((await tx.get(ref)).exists)return false;
    tx.create(ref,{eventId,channel,status:'processing',at:Date.now()});return true;
  });
  if(!claimed)return;
  try { const result=await fn();await ref.update({status:result||'sent',finishedAt:Date.now()}); }
  catch(e){console.warn('Activity delivery failed',channel,e.code||e.name);await ref.update({status:'failed',finishedAt:Date.now()});}
}
exports.activityNotify=onDocumentCreated({document:'activityEvents/{eventId}',region:REGION,secrets:[SID,AUTH,FROM],maxInstances:3},async e=>{
  const data=e.data?.data();if(!data||!['active','ended','daily','weekly'].includes(data.type))return;
  const c=(await coll('activityConfig').doc('main').get()).data();
  if(!c||typeof c.recipientUid!=='string')return;
  const owner=(await coll('staff').doc(c.recipientUid).get()).data();
  if(owner?.active!==true||owner.role!=='owner')return;
  const title={active:'Employee active',ended:'Employee session ended',daily:'Daily activity summary',weekly:'Weekly activity report'}[data.type];
  const body=String(data.text||title).slice(0,600);
  await Promise.all([
    deliver(e.params.eventId,'push',async()=>{
      if(c.pushEnabled!==true)return 'disabled';
      const snap=await coll('activityPushTokens').where('uid','==',c.recipientUid).limit(100).get();
      const tokens=snap.docs.map(d=>d.data().token).filter(t=>typeof t==='string');
      if(!tokens.length)return 'no registered device';
      const result=await getMessaging().sendEachForMulticast({tokens,data:{activity:'1',title,body:body.slice(0,240),eventId:e.params.eventId},webpush:{headers:{TTL:'3600'}}});
      const bad=new Set(['messaging/registration-token-not-registered','messaging/invalid-registration-token']);
      await Promise.all(result.responses.flatMap((r,i)=>!r.success&&bad.has(r.error?.code)?
        [coll('activityPushTokens').doc(createHash('sha256').update(tokens[i]).digest('hex')).delete()]:[]));
      return result.failureCount?(result.successCount?'partial failure':'failed'):'sent';
    }),
    deliver(e.params.eventId,'sms',async()=>{
      if(c.smsEnabled!==true)return 'disabled';
      // Guard paid SMS against repeated start/end churn. Dashboard and push
      // still record every event; report messages are never subject to this cap.
      if(data.uid && (data.type==='active'||data.type==='ended')){
        const limitRef=coll('activityDeliveryLimits').doc(data.uid+'_'+data.type);
        const permitted=await db.runTransaction(async tx=>{
          const previous=(await tx.get(limitRef)).data();
          const now=Date.now();
          if(previous&&now-previous.lastAttemptAt<120000)return false;
          tx.set(limitRef,{lastAttemptAt:now});return true;
        });
        if(!permitted)return 'throttled';
      }
      if(!/^\+[1-9]\d{7,14}$/.test(c.smsTo||''))throw new Error('Invalid configured recipient');
      const sid=SID.value(),auth=AUTH.value(),from=FROM.value();
      if(!/^AC[0-9a-fA-F]{32}$/.test(sid)||!auth||!/^\+[1-9]\d{7,14}$/.test(from))throw new Error('SMS provider not configured');
      const form=new URLSearchParams({To:c.smsTo,From:from,Body:'IOHS: '+body});
      const res=await fetch('https://api.twilio.com/2010-04-01/Accounts/'+sid+'/Messages.json',{
        method:'POST',headers:{Authorization:'Basic '+Buffer.from(sid+':'+auth).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:form,signal:AbortSignal.timeout(15000)
      });
      if(!res.ok)throw new Error('SMS provider failure');
      return 'accepted'; // Carrier delivery is not guaranteed by request acceptance.
    })
  ]);
});

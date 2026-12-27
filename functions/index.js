'use strict';
const {initializeApp}=require('firebase-admin/app');
const {getFirestore,FieldValue}=require('firebase-admin/firestore');
const {getMessaging}=require('firebase-admin/messaging');
const {getStorage}=require('firebase-admin/storage');
const {onObjectFinalized}=require('firebase-functions/v2/storage');
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {onDocumentCreated,onDocumentWritten}=require('firebase-functions/v2/firestore');
const {onSchedule}=require('firebase-functions/v2/scheduler');
const {createHash,randomUUID}=require('node:crypto');
const M=require('./activity-model');
initializeApp();
const db=getFirestore(), REGION='us-central1';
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
async function pulse(req,signal){
  const uid=req.auth?.uid;if(!uid)throw new HttpsError('unauthenticated','Sign in first.');
  const clientId=client(req),ref=coll('activity').doc(uid);
  return db.runTransaction(async tx=>{
    if(signal&&!await currentSignal(tx,uid,signal))return {active:false};
    // Read membership in the transaction so revocation cannot race a write.
    const [membership,snap,config]=await Promise.all([tx.get(coll('staff').doc(uid)),tx.get(ref),tx.get(coll('activityConfig').doc('main'))]);
    const authorized=membership.data();
    if(authorized?.active!==true||!['field','supervisor'].includes(authorized.role))throw new HttpsError('permission-denied','Staff access revoked.');
    if(config.data()?.trackingEnabled!==true)throw new HttpsError('failed-precondition','Activity tracking is not enabled.');
    const name=M.safeName(authorized),old=snap.data(),now=signal?signal.createdAt.toMillis():Date.now();
    if(signal&&old?.lastSeenAt>=now)return {active:!!old.active};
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
}
exports.activityPulse=onCall({region:REGION,minInstances:0,maxInstances:2,timeoutSeconds:20},req=>pulse(req));
async function stop(req,signal){
  const uid=req.auth?.uid;if(!uid)throw new HttpsError('unauthenticated','Sign in first.');
  const clientId=client(req),ref=coll('activity').doc(uid);
  const reason=['hidden','idle','logout','closed'].includes(req.data?.reason)?req.data.reason:'closed';
  return db.runTransaction(async tx=>{
    if(signal&&!await currentSignal(tx,uid,signal))return {active:false};
    const [membership,snap]=await Promise.all([tx.get(coll('staff').doc(uid)),tx.get(ref)]);
    if(membership.data()?.active!==true||!['field','supervisor'].includes(membership.data()?.role))throw new HttpsError('permission-denied','Staff access revoked.');
    const state=snap.data(),now=signal?signal.createdAt.toMillis():Date.now();
    if(!state?.active||state.clientId!==clientId||(signal&&state.lastSeenAt>now))return {active:false};
    const delta=M.credit(state.lastSeenAt,now),end=now-state.lastSeenAt>M.STALE_MS?state.lastSeenAt:now;
    addCredit(tx,uid,state.name,end,delta);
    closeState(tx,ref,state,end,state.activeMs+delta,reason);
    return {active:false};
  });
}
exports.activityStop=onCall({region:REGION,minInstances:0,maxInstances:2,timeoutSeconds:20},req=>stop(req));
// One authenticated signal document per employee; server verifies current signal
// in the same transaction as activity state. Delayed/duplicate events cannot reopen sessions.
async function currentSignal(tx,uid,signal){
  const latest=(await tx.get(coll('activitySignals').doc(uid))).data();
  const at=signal.createdAt?.toMillis?.();
  return Number.isFinite(at)&&Date.now()-at<=M.STALE_MS&&latest?.createdAt?.toMillis?.()===at
    && latest.action===signal.action&&latest.clientId===signal.clientId;
}
exports.activitySignal=onDocumentWritten({document:'activitySignals/{uid}',region:REGION,minInstances:0,maxInstances:2,timeoutSeconds:30},async e=>{
  const signal=e.data?.after?.data(),uid=e.params.uid;
  if(!signal||!['pulse','stop'].includes(signal.action))return;
  const req={auth:{uid},data:{clientId:signal.clientId,reason:signal.reason}};
  try{await (signal.action==='pulse'?pulse:stop)(req,signal);}
  catch(err){if(!['permission-denied','failed-precondition','invalid-argument'].includes(err?.code))throw err;}
});
// A closed browser cannot reliably send a final request. Expire stale heartbeats.
exports.activityExpire=onSchedule({schedule:'*/5 * * * *',timeZone:M.ZONE,region:REGION,minInstances:0,maxInstances:1,timeoutSeconds:60},async()=>{
  const stale=await coll('activity').where('active','==',true).get();
  for(const doc of stale.docs){
    const observed=doc.data();
    if(!observed.active||Date.now()-observed.lastSeenAt<M.STALE_MS)continue; // no transaction read for fresh sessions
    await db.runTransaction(async tx=>{
      const s=(await tx.get(doc.ref)).data();
      if(s?.active&&Date.now()-s.lastSeenAt>=M.STALE_MS)closeState(tx,doc.ref,s,s.lastSeenAt,s.activeMs,'heartbeat expired');
    });
  }
});
async function report(type,days){
  if((await coll('activityConfig').doc('main').get()).data()?.trackingEnabled!==true)return;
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
exports.activityDailyReport=onSchedule({schedule:'0 19 * * *',timeZone:M.ZONE,region:REGION,minInstances:0,maxInstances:1,timeoutSeconds:60},()=>report('daily',[M.dayKey(Date.now())]));
exports.activityWeeklyReport=onSchedule({schedule:'0 7 * * 1',timeZone:M.ZONE,region:REGION,minInstances:0,maxInstances:1,timeoutSeconds:60},()=>report('weekly',M.weekDays(Date.now())));
async function pushConfig(req){
  const {uid}=await role(req,'owner'),c=(await coll('activityConfig').doc('main').get()).data();
  if(c?.recipientUid!==uid||c.pushEnabled!==true||typeof c.vapidKey!=='string')throw new HttpsError('failed-precondition','Push setup is not configured.');
  return {vapidKey:c.vapidKey};
}
exports.activityPushConfig=onCall({region:REGION},pushConfig);
async function registerPush(req){
  const {uid}=await role(req,'owner'),c=(await coll('activityConfig').doc('main').get()).data();
  if(c?.recipientUid!==uid||c.pushEnabled!==true)throw new HttpsError('failed-precondition','Push setup is not configured.');
  const token=req.data?.token;
  if(typeof token!=='string'||token.length<30||token.length>4096)throw new HttpsError('invalid-argument','Invalid push token.');
  const id=createHash('sha256').update(token).digest('hex');
  await coll('activityPushTokens').doc(id).set({uid,token,updatedAt:Date.now()});
  return {ok:true};
}
exports.activityRegisterPush=onCall({region:REGION},registerPush);
async function removePush(req){
  const {uid}=await role(req,'owner'),token=req.data?.token;
  if(typeof token!=='string'||token.length<30||token.length>4096)throw new HttpsError('invalid-argument','Invalid push token.');
  const ref=coll('activityPushTokens').doc(createHash('sha256').update(token).digest('hex'));
  await db.runTransaction(async tx=>{const d=await tx.get(ref);if(d.data()?.uid===uid)tx.delete(ref);});
  return {ok:true};
}
exports.activityRemovePush=onCall({region:REGION},removePush);

// Successful image uploads: no polling, no additional client writes, no job details on lock screen.
const PHOTO_BUCKET='inside-out-qc.firebasestorage.app';
exports.activityPhotoUploaded=onObjectFinalized({bucket:PHOTO_BUCKET,region:REGION,minInstances:0,maxInstances:1,timeoutSeconds:30},async e=>{
  const o=e.data||{},name=o.name||'';
  if(!/^jobs\/[^/]+\/[^/]+\/[^/]+$/.test(name)||!/^image\//.test(o.contentType||''))return;
  const c=(await coll('activityConfig').doc('main').get()).data();
  if(c?.pushEnabled!==true||c.photoPushEnabled!==true)return;
  const id='photo_'+createHash('sha256').update(name+'|'+String(o.generation||'')).digest('hex');
  await db.runTransaction(async tx=>{
    const ref=coll('activityEvents').doc(id);
    if((await tx.get(ref)).exists)return;
    tx.create(ref,{type:'photo',at:Date.now(),text:'A project photo was uploaded.',activeMs:0});
  });
});
// Owner-only synthetic upload to an admin-only path, never a real project or proof.
const TEST_PHOTO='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jI4APtT5vDd6J1jtgsweGGRSzLGXaSJZNignLEbwMDJPHHOK1JfFNkypqH2Rmvxq91fxRiUhYS4iKbvl+cblPAwfl7ZpkXjWSKCGNILmPyVj2iG9aNWdYkiy4UZZSIlOMgjnnmgDDs9IvtQhaW2hDop2jMiqXbGdqgkFjjsMmpLjQdStbT7VNAqxeVHMcTIzCNwNrFQcgHcOcdTjrU+la6mnQ26yWhmks7k3Vq4l2hJCFHzDB3DKIcZHQ880k2u+d9s/0fH2rT7ey+/nb5Xk/N05z5PTtu6nHIAmpeHryw1O5s0HnJC84WXIUOsTMrNjPH3TweeRjORnPtLWa+vIbO2TzJ7iRY40yBuZjgDJ46mt7UfEMN5p2pMqhJ9RvXlWLcWMCOQ0gLYAO5kjxjsGz15y9P1e4s9V06+meS5XT5o5I4nkOAFYNtBOdo49KAHt4e1NZEQwR4YMd4njKLtxu3Nu2qRkZBIPI9RTI9D1GW6mthAqyQkB/MlRFBP3fmJAOe2Dz2qzZa6ltpP9mT2jTQO0xlKy7GYP5JGDg4IaBTnnOcYp7a/BcPcx3dg0lrMYCkUc+xk8lCiDdtOflJB4GevFAEUvh+6S3idFkkle2894ggBj/wBIaDacnJO4DoM/NjHGajXw9qkl1FbRwJJJMJCnlzxsp2Lucbg2AQOSCc9PUVetPFTWSwNBZKssFuIUJkJUYuhcqcEZ6gr198+pP4paW5jkEd1IkcFzGBc3rTMDNGYyQSAABkHGMnHJ9ACovhy98m8klaCMWtqLoHz0YSoZAnysGweSemeRjqQKda+Gr64064vCoQRwpLHGGVnk3yoijbncoO/IJGDj3oTXVGnfYntSy/2cbLcJMHP2gzh+nrgY7jPIzxatvE9tCheXShPcSW9vbyl5v3bpE8bAbNvdYlU8+/tQBXi8Lak/2pWEKvBbi4VROjecDII8KQ2CdxI47jHUgVn32nXWmypHdIql03oUkV1YZIyGUkHkEdeoNbx8XQNdpJJpjzwpaLbGOe4DF8XHngsdgGMgKRgcelZmu6wusSWjJDJEttB5I82USM37x3ySFUfx4xjtQBl0UUUgCiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA//9k=';
async function testPhoto(req){
  const {uid}=await role(req,'owner'),c=(await coll('activityConfig').doc('main').get()).data();
  if(c?.recipientUid!==uid||c.pushEnabled!==true||c.photoPushEnabled!==true)throw new HttpsError('failed-precondition','Photo alerts are not configured.');
  const tokens=await coll('activityPushTokens').where('uid','==',uid).limit(1).get();
  if(!tokens.docs.length)throw new HttpsError('failed-precondition','Enable alerts on your device first.');
  const id=randomUUID(),now=Date.now(),limit=coll('activityConfig').doc('testPhotoLimit');
  await db.runTransaction(async tx=>{
    const previous=(await tx.get(limit)).data();
    if(previous&&now-previous.at<300000)throw new HttpsError('resource-exhausted','Please wait five minutes between test photos.');
    tx.set(limit,{at:now});
  });
  // Only the generated tiny JPEG is written, without exposing a public URL or touching projects.
  const file=getStorage().bucket(PHOTO_BUCKET).file('activity-tests/sample-'+id+'.jpg');
  await file.save(Buffer.from(TEST_PHOTO,'base64'),{metadata:{contentType:'image/jpeg'},resumable:false,preconditionOpts:{ifGenerationMatch:0}});
  const ref=coll('activityEvents').doc('photo_test_'+id);
  await db.runTransaction(async tx=>{if(!(await tx.get(ref)).exists)tx.create(ref,{type:'photoTest',at:now,text:'Test photo uploaded — synthetic sample only.',activeMs:0});});
  return {ok:true,eventId:'photo_test_'+id};
}
exports.activityTestPhoto=onCall({region:REGION,minInstances:0,maxInstances:1,timeoutSeconds:30},testPhoto);

// Authenticated Firestore request transport; no public HTTP invocation required.
// A single owner request creates one event. Claim before processing to prevent duplicates.
exports.activityPushRequest=onDocumentCreated({document:'activityPushRequests/{requestId}',region:REGION,minInstances:0,maxInstances:1,timeoutSeconds:60},async e=>{
  const ref=coll('activityPushRequests').doc(e.params.requestId);
  const request=await db.runTransaction(async tx=>{
    const d=(await tx.get(ref)).data();
    if(!d||d.status)return null;
    tx.update(ref,{status:'processing'});
    return d;
  });
  if(!request)return;
  const {uid,action,token}=request;
  // Only explicitly supported actions; never return an arbitrary document or token.
  const methods={config:pushConfig,register:registerPush,remove:removePush,test:testPhoto};
  try{
    if(typeof uid!=='string'||!Object.prototype.hasOwnProperty.call(methods,action))throw new HttpsError('invalid-argument','Invalid request.');
    const {uid:ownerUid}=await role({auth:{uid}},'owner');
    const cfg=(await coll('activityConfig').doc('main').get()).data();
    if(cfg?.recipientUid!==ownerUid||cfg.pushEnabled!==true)throw new HttpsError('failed-precondition','Push setup is not configured.');
    const result=await methods[action]({auth:{uid},data:{token}});
    await ref.update({status:'succeeded',result,token:null,finishedAt:Date.now()});
  }catch(err){
    const code=['permission-denied','unauthenticated','invalid-argument','failed-precondition','resource-exhausted'].includes(err?.code)?err.code:'internal';
    await ref.update({status:'failed',errorCode:code,token:null,finishedAt:Date.now()});
  }
});

// Claim once before contacting the free push provider; do not retry unknown outcomes.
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
exports.activityNotify=onDocumentCreated({document:'activityEvents/{eventId}',region:REGION,minInstances:0,maxInstances:1,timeoutSeconds:60},async e=>{
  const data=e.data?.data();if(!data||!['active','ended','daily','weekly','photo','photoTest'].includes(data.type))return;
  const c=(await coll('activityConfig').doc('main').get()).data();
  if(!c||c.pushEnabled!==true||typeof c.recipientUid!=='string')return; // SMS is never sent by this build
  const owner=(await coll('staff').doc(c.recipientUid).get()).data();
  if(owner?.active!==true||owner.role!=='owner')return;
  const title={active:'Employee active',ended:'Employee session ended',daily:'Daily activity summary',weekly:'Weekly activity report',photo:'Photo uploaded',photoTest:'TEST: Photo uploaded'}[data.type];
  const body=data.type==='photoTest'?'Synthetic sample received. No client project was changed.':data.type==='photo'?'Open Inside Out QC to view the project photo.':'Open Inside Out QC to view employee activity.'; // privacy on lock screens
  await deliver(e.params.eventId,'push',async()=>{
      const snap=await coll('activityPushTokens').where('uid','==',c.recipientUid).limit(100).get();
      const tokens=snap.docs.map(d=>d.data().token).filter(t=>typeof t==='string');
      if(!tokens.length)return 'no registered device';
      const result=await getMessaging().sendEachForMulticast({tokens,data:{activity:'1',title,body:body.slice(0,240),eventId:e.params.eventId},webpush:{headers:{TTL:'3600'}}});
      const bad=new Set(['messaging/registration-token-not-registered','messaging/invalid-registration-token']);
      await Promise.all(result.responses.flatMap((r,i)=>!r.success&&bad.has(r.error?.code)?
        [coll('activityPushTokens').doc(createHash('sha256').update(tokens[i]).digest('hex')).delete()]:[]));
      return result.failureCount?(result.successCount?'partial failure':'failed'):'sent';
  });
});


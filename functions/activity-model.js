'use strict';
// Server-derived, approximate foreground activity (not a payroll clock).
const ZONE = 'America/Chicago';
const STALE_MS = 240_000;
const MAX_CREDIT_MS = 195_000;
const MIN_HEARTBEAT_MS = 150_000;
const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year:'numeric', month:'2-digit', day:'2-digit' });
function dayKey(ms) {
  const parts = Object.fromEntries(dayFmt.formatToParts(new Date(ms)).map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
function shiftDay(day,n) {const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function duration(ms) {const min=Math.floor(Math.max(0,ms)/60000);return Math.floor(min/60)+'h '+(min%60)+'m';}
function credit(last,now) {const delta=now-last;return delta>0&&delta<=STALE_MS?Math.min(delta,MAX_CREDIT_MS):0;}
function splitCredit(end,ms) {
  if (!(ms>0)) return [];
  const start=end-ms,a=dayKey(start),b=dayKey(end-1);
  if(a===b) return [{day:a,ms}];
  let lo=start,hi=end;
  while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(dayKey(mid)===a)lo=mid;else hi=mid;}
  return [{day:a,ms:hi-start},{day:b,ms:end-hi}].filter(x=>x.ms>0);
}
function weekDays(now) {
  const current=dayKey(now),d=new Date(current+'T12:00:00Z');
  const monday=shiftDay(current,-((d.getUTCDay()+6)%7)-7);
  return Array.from({length:7},(_,i)=>shiftDay(monday,i));
}
function safeName(staff,nameFallback='Field employee') {
  const name=typeof staff?.name==='string'?staff.name.replace(/[\r\n\t]/g,' ').trim().slice(0,60):'';
  return name||nameFallback;
}
module.exports={ZONE,STALE_MS,MAX_CREDIT_MS,MIN_HEARTBEAT_MS,dayKey,shiftDay,duration,credit,splitCredit,weekDays,safeName};


'use strict';
const DAY=86400000, WINDOW=30*DAY, FRESH=7*DAY;
const LIMIT={simple:7500,advanced:1500}, IDLE=3200, UNIT={simple:24,advanced:5};
const int=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const obj=o=>o&&typeof o==='object'&&!Array.isArray(o);
const fresh=()=>({snapshot:null,days:[]});
function valid(s){return obj(s)&&(s.snapshot===null||obj(s.snapshot)&&int(s.snapshot.at,Number.MAX_SAFE_INTEGER)&&int(s.snapshot.simple,1000000000)&&int(s.snapshot.advanced,1000000000))&&Array.isArray(s.days)&&s.days.length<=31&&s.days.every(d=>obj(d)&&int(d.day,Math.floor(Number.MAX_SAFE_INTEGER/DAY))&&int(d.runs,10000))&&new Set(s.days.map(d=>d.day)).size===s.days.length;}
function prune(s,now){s.days=s.days.filter(d=>d.day*DAY+DAY>now-WINDOW);return s;}
function setSnapshot(s,b,now){if(b.confirm!==true||Object.keys(b).some(k=>!['action','confirm','simple','advanced'].includes(k))||!int(b.simple,1000000000)||!int(b.advanced,1000000000))return false;s.snapshot={at:now,simple:b.simple,advanced:b.advanced};return true;}
function view(s,now){
 const runs=s.days.reduce((n,d)=>n+d.runs,0),snapshot=s.snapshot,stale=!snapshot||snapshot.at>now||now-snapshot.at>FRESH;
 // Conservative: retain all rolling reservations even if the latest provider snapshot includes them.
 const reserved={simple:runs*UNIT.simple,advanced:runs*UNIT.advanced};
 const projected={simple:(snapshot?.simple||0)+IDLE+reserved.simple,advanced:(snapshot?.advanced||0)+reserved.advanced};
 const ready=!stale&&projected.simple+UNIT.simple<=LIMIT.simple&&projected.advanced+UNIT.advanced<=LIMIT.advanced;
 return {snapshot,stale,ready,runs,reserved,projected,limit:{...LIMIT},provider_limit:{simple:10000,advanced:2000},idle_read_allowance:IDLE,per_run:{...UNIT},forecast_30d:{simple:IDLE+120*UNIT.simple,advanced:120*UNIT.advanced},reason:stale?'snapshot_required':ready?'ready':'budget_limit'};
}
function reserve(s,now){prune(s,now);if(!view(s,now).ready)return false;const day=Math.floor(now/DAY);let d=s.days.find(x=>x.day===day);if(!d){d={day,runs:0};s.days.push(d);}d.runs++;return true;}
module.exports={fresh,valid,prune,setSnapshot,view,reserve};

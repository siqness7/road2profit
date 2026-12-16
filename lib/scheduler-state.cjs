'use strict';
const {createHash}=require('node:crypto');
const TASKS=['observe','diagnostics'], INTERVALS=[15,60,360,1440], MAX_SEEN=1000, MAX_HISTORY=50, LEASE_MS=120000;
const err=code=>Object.assign(new Error(code),{schedulerCode:code});
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const obj=o=>o&&typeof o==='object'&&!Array.isArray(o);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fresh=()=>({enabled:false,intervals:{observe:15,diagnostics:360},last:{observe:null,diagnostics:null},cursor:null,seen:[],lease:null,history:[]});
function valid(s){
 return obj(s)&&typeof s.enabled==='boolean'&&obj(s.intervals)&&TASKS.every(k=>INTERVALS.includes(s.intervals[k]))&&obj(s.last)&&TASKS.every(k=>s.last[k]===null||int(s.last[k],0,Number.MAX_SAFE_INTEGER))&&
 (s.cursor===null||typeof s.cursor==='string'&&s.cursor.length>0&&s.cursor.length<=2048)&&Array.isArray(s.seen)&&s.seen.length<=MAX_SEEN&&s.seen.every(e=>obj(e)&&hash(e.key)&&int(e.expires,0,Number.MAX_SAFE_INTEGER))&&new Set(s.seen.map(e=>e.key)).size===s.seen.length&&
 (s.lease===null||obj(s.lease)&&typeof s.lease.id==='string'&&s.lease.id.length===36&&TASKS.includes(s.lease.task)&&['manual','scheduled'].includes(s.lease.source)&&int(s.lease.at,0,Number.MAX_SAFE_INTEGER))&&
 Array.isArray(s.history)&&s.history.length<=MAX_HISTORY&&s.history.every(h=>obj(h)&&TASKS.includes(h.task)&&['manual','scheduled'].includes(h.source)&&['ok','partial','error','interrupted'].includes(h.status)&&int(h.at,0,Number.MAX_SAFE_INTEGER)&&int(h.new_events,0,10)&&int(h.duplicates,0,10)&&int(h.unreadable,0,10)&&(h.duration_ms===undefined||int(h.duration_ms,0,300000))&&(h.diagnostic===null||obj(h.diagnostic)&&['managed','unregistered','external','unavailable'].includes(h.diagnostic.webhook)&&typeof h.diagnostic.storage==='boolean'&&typeof h.diagnostic.model_configured==='boolean'&&typeof h.diagnostic.publishing_disabled==='boolean'&&typeof h.diagnostic.delivery_error==='boolean'));
}
function hist(s,h){s.history=[...s.history,h].slice(-MAX_HISTORY);}
function baseHistory(lease,status){return {at:lease.at,task:lease.task,source:lease.source,status,new_events:0,duplicates:0,unreadable:0,diagnostic:null};}
function cancel(s){if(s.lease){hist(s,baseHistory(s.lease,'interrupted'));s.lease=null;}}
function normalize(s,now){
 s.seen=s.seen.filter(e=>e.expires>now);
 if(s.lease&&s.lease.at+LEASE_MS<=now)cancel(s);
 return s;
}
function observerChecks(env){return {production:env.VERCEL_ENV==='production',environment_enabled:env.AGENT_SCHEDULER_ENABLED==='true',history_reviewed:env.AGENT_OBSERVER_HISTORY_REVIEWED==='true',credential_valid:typeof env.CRON_SECRET==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(env.CRON_SECRET)&&env.CRON_SECRET!==env.AGENT_CONTROL_SECRET&&env.CRON_SECRET!==env.TELEGRAM_CONTROL_SECRET&&env.CRON_SECRET!==env.TELEGRAM_WEBHOOK_SECRET,publishing_disabled:env.TELEGRAM_ENABLE_SEND==='false'};}
function armed(env){return Object.values(observerChecks(env)).every(Boolean);}
function view(s,g,env,now){return {enabled:s.enabled,armed:armed(env),observer_checks:observerChecks(env),recommended:{observe:15,diagnostics:360},effective:s.enabled&&armed(env)&&!g.stopped&&g.mode===1&&g.permissions.memory,mode:g.mode,stopped:g.stopped,intervals:{...s.intervals},last:{...s.last},next_due:Object.fromEntries(TASKS.map(k=>[k,s.last[k]===null?now:(Math.floor(s.last[k]/(s.intervals[k]*60000))+1)*s.intervals[k]*60000])),seen_count:s.seen.length,seen_capacity:MAX_SEEN,scan_continues:!!s.cursor,running:s.lease?{task:s.lease.task,source:s.lease.source,at:s.lease.at}:null,history:[...s.history].reverse(),ai_requests:0,publishing:false};}
function canRun(g,s,env,source){
 if(g.stopped)throw err('scheduler_stopped');
 if(env.TELEGRAM_ENABLE_SEND!=='false')throw err('scheduler_publishing_not_disabled');
 if(source==='scheduled'&&(!s.enabled||!armed(env)||g.mode!==1||!g.permissions.memory))throw err('scheduler_disabled');
}
function canTask(g,task){if(task==='observe'&&!g.permissions.memory)throw err('scheduler_denied');}
function settings(body,s,g,env){
 if(body.confirm!==true||Object.keys(body).some(k=>!['action','confirm','enabled','intervals'].includes(k))||typeof body.enabled!=='boolean'||!obj(body.intervals)||Object.keys(body.intervals).length!==2||!TASKS.every(k=>INTERVALS.includes(body.intervals[k])))throw err('invalid_scheduler_input');
 if(body.enabled&&body.intervals.diagnostics<360)throw err('resource_budget_blocked');
 if(body.enabled&&(!armed(env)||g.stopped||g.mode!==1||!g.permissions.memory))throw err('scheduler_disabled');
 cancel(s);s.enabled=body.enabled;s.intervals={...body.intervals};
}
function due(s,now,only){return TASKS.filter(k=>(!only||k===only)&&(s.last[k]===null||Math.floor(s.last[k]/(s.intervals[k]*60000))<Math.floor(now/(s.intervals[k]*60000)))).sort((a,b)=>(s.last[a]??-1)-(s.last[b]??-1))[0]||null;}
function eventKey(channel,id){return createHash('sha256').update(channel+':'+id).digest('hex');}
function complete(s,lease,result,now){
 const h=baseHistory(lease,result.error?'error':'ok');
 h.duration_ms=Math.max(0,Math.min(300000,now-lease.at));
 if(!result.error&&lease.task==='observe'){
  const seen=new Set(s.seen.map(e=>e.key));let capacity=false;
  for(const item of result.items){
   if(item.expires<=now)continue;
   if(seen.has(item.key)){h.duplicates++;continue;}
   if(s.seen.length>=MAX_SEEN){capacity=true;continue;}
   s.seen.push(item);seen.add(item.key);h.new_events++;
  }
  h.unreadable=result.unreadable;
  if(h.unreadable||capacity){h.status='partial';}
  else s.cursor=result.next_cursor;
 }else if(!result.error&&lease.task==='diagnostics'){
  h.diagnostic=result.diagnostic;
  if(h.diagnostic.webhook!=='managed'||!h.diagnostic.storage||!h.diagnostic.publishing_disabled||h.diagnostic.delivery_error||(result.monitoring&&(!result.monitoring.webhook_config_ok||result.monitoring.memory!=='ok'||!result.monitoring.model_configured)))h.status='partial';
 }
 hist(s,h);s.lease=null;
 return h;
}
function schedulerError(e){
 const codes={scheduler_stopped:403,scheduler_denied:403,scheduler_disabled:403,scheduler_publishing_not_disabled:403,scheduler_busy:409,scheduler_interrupted:409,invalid_scheduler_input:400,scheduler_unavailable:503,resource_budget_blocked:429};
 const code=Object.hasOwn(codes,e?.schedulerCode)?e.schedulerCode:'scheduler_unavailable';
 return {status:codes[code],error:code};
}
module.exports={TASKS,fresh,valid,normalize,cancel,view,settings,canRun,canTask,due,eventKey,complete,err,schedulerError,armed};

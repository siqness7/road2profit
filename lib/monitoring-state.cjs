'use strict';
const MAX_HISTORY=50;
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const object=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
const states=['managed','unregistered','external','unavailable'];
const memoryStates=['ok','partial','unavailable','blocked'];
const actions=['stop','resume','settings','webhook_register_authorized','webhook_unregister_authorized'];
const amount=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1000000;
const time=n=>int(n,0,Number.MAX_SAFE_INTEGER);
const fresh=()=>({history:[],cost:null});
const month=n=>new Date(n).toISOString().slice(0,7);
function validSnapshot(h){
 return object(h)&&time(h.at)&&int(h.duration_ms,0,300000)&&states.includes(h.webhook)&&
 (h.pending===null||int(h.pending,0,Number.MAX_SAFE_INTEGER))&&typeof h.delivery_error==='boolean'&&typeof h.webhook_config_ok==='boolean'&&
 memoryStates.includes(h.memory)&&int(h.scanned,0,10)&&int(h.unreadable,0,10)&&int(h.expired,0,10)&&
 typeof h.model_configured==='boolean'&&typeof h.publishing_disabled==='boolean';
}
function validCost(c){return object(c)&&time(c.at)&&typeof c.month==='string'&&/^\d{4}-\d{2}$/.test(c.month)&&amount(c.spent_usd)&&amount(c.limit_usd)&&c.limit_usd>0;}
function valid(s){return object(s)&&Array.isArray(s.history)&&s.history.length<=MAX_HISTORY&&s.history.every(validSnapshot)&&(s.cost===null||validCost(s.cost));}
function push(s,h){if(!validSnapshot(h))throw Error('invalid_monitoring_snapshot');s.history=[...s.history,h].slice(-MAX_HISTORY);}
function setCost(s,b,now){
 if(b.confirm!==true||Object.keys(b).some(k=>!['action','confirm','spent_usd','limit_usd'].includes(k))||!amount(b.spent_usd)||!amount(b.limit_usd)||b.limit_usd===0)return false;
 s.cost={at:now,month:month(now),spent_usd:b.spent_usd,limit_usd:b.limit_usd};return true;
}
function snapshotAlerts(h){
 const a=[];const add=(code,severity)=>a.push({code,severity});
 if(h.webhook==='external')add('external_webhook','critical');
 else if(h.webhook!=='managed')add('webhook_unavailable','warning');
 if(!h.webhook_config_ok)add('webhook_config','warning');
 if(h.delivery_error)add('delivery_error','warning');
 if(h.pending!==null&&h.pending>0)add('pending_updates','info');
 if(['partial','unavailable'].includes(h.memory))add('memory_read_error','warning');
 if(!h.model_configured)add('model_not_configured','warning');
 if(!h.publishing_disabled)add('publishing_not_disabled','critical');
 if(h.duration_ms>=10000)add('slow_check','warning');
 return a;
}
function view(m,s,g,sched,env,now){
 const latest=m.history.at(-1)||null,alerts=[];
 const add=(code,severity)=>alerts.push({code,severity});
 if(s.stopped)add('emergency_stop','info');
 if(env.TELEGRAM_ENABLE_SEND!=='false')add('publishing_not_disabled','critical');
 if(!latest)add('no_health_check','info');
 else{if(now-latest.at>86400000)add('health_stale','info');for(const a of snapshotAlerts(latest))if(!alerts.some(x=>x.code===a.code))alerts.push(a);}
 if(s.monthly_limit===0||s.used>=s.monthly_limit)add('request_limit_reached','warning');
 else if(s.used/s.monthly_limit>=0.75)add('request_limit_near','warning');
 if(!m.cost)add('no_cost_snapshot','info');
 else if(m.cost.month!==month(now)||now-m.cost.at>86400000)add('cost_stale','info');
 else if(m.cost.spent_usd>=m.cost.limit_usd)add('cost_limit_reached','warning');
 else if(m.cost.spent_usd/m.cost.limit_usd>=0.75)add('cost_limit_near','warning');
 if(sched.effective){
  if(sched.last.observe===null||now-sched.last.observe>(Math.max(360,sched.intervals.diagnostics)+60)*60000)add('observer_late','warning');
  if(!latest||now-latest.at>(sched.intervals.diagnostics+60)*60000)add('observer_health_late','warning');
 }
 if(sched.seen_count>=sched.seen_capacity)add('event_capacity','warning');
 const runs=sched.history;
 if(runs[0]&&runs[0].status!=='ok')add('last_task_issue','warning');
 const times=runs.filter(h=>int(h.duration_ms,0,300000)).map(h=>h.duration_ms);
 const incidents=m.history.flatMap(h=>snapshotAlerts(h).filter(a=>a.severity!=='info').map(a=>({...a,at:h.at,source:'health_check'}))).concat(runs.filter(h=>h.status!=='ok').map(h=>({at:h.at,code:'task_'+h.status,severity:'warning',source:'scheduler'}))).sort((a,b)=>b.at-a.at).slice(0,50);
 return {checked_at:now,governance:{mode:g.mode_name,stopped:g.stopped,permissions:g.permissions,used:g.used,limit:g.monthly_limit,remaining:g.remaining,month:g.month},scheduler:{enabled:sched.enabled,effective:sched.effective,seen:sched.seen_count,capacity:sched.seen_capacity,running:!!sched.running,total:runs.length,ok:runs.filter(h=>h.status==='ok').length,partial:runs.filter(h=>h.status==='partial').length,error:runs.filter(h=>h.status==='error').length,interrupted:runs.filter(h=>h.status==='interrupted').length,measured:times.length,average_ms:times.length?Math.round(times.reduce((a,b)=>a+b,0)/times.length):null,last:runs[0]?{at:runs[0].at,task:runs[0].task,status:runs[0].status,duration_ms:runs[0].duration_ms??null}:null},latest,history:[...m.history].reverse(),incidents,security_actions:g.audit.filter(a=>actions.includes(a.action)),alerts,cost:m.cost?{...m.cost,source:'manual_provider_snapshot',stale:m.cost.month!==month(now)||now-m.cost.at>86400000}:null,model_configured:env.AGENT_ENABLE_MODEL==='true',publishing_disabled:env.TELEGRAM_ENABLE_SEND==='false'};
}
module.exports={fresh,valid,validSnapshot,push,setCost,view};

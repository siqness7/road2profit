'use strict';
const {randomUUID,createHash}=require('node:crypto');
const scheduler=require('./scheduler-state.cjs');
const PATH='governance/v1/state.json', MAX_REQUESTS=100, MAX_AUDIT=100, APPROVAL_TTL=5*60*1000;
const MODES=['Manual','Observer','Assistant','Supervised'];
const PERMS=['draft','memory','webhook_register'];
const RULES=['No publishing or gambling promotion','Human review required for drafts','Only reviewed memory may be sent to AI','No automated actions until scheduler is implemented and approved','Emergency stop preserves incoming events'];
const err=code=>Object.assign(new Error(code),{governanceCode:code});
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const month=now=>new Date(now).toISOString().slice(0,7);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const permOk=p=>plain(p)&&Object.keys(p).length===PERMS.length&&PERMS.every(k=>typeof p[k]==='boolean');
const fresh=now=>({version:1,mode:0,stopped:false,permissions:{draft:true,memory:true,webhook_register:true},monthly_limit:MAX_REQUESTS,month:month(now),used:0,approval:null,audit:[]});
function valid(s){
 return plain(s)&&(s.scheduler===undefined||scheduler.valid(s.scheduler))&&s.version===1&&integer(s.mode,0,3)&&typeof s.stopped==='boolean'&&permOk(s.permissions)&&integer(s.monthly_limit,0,MAX_REQUESTS)&&typeof s.month==='string'&&/^\d{4}-\d{2}$/.test(s.month)&&integer(s.used,0,MAX_REQUESTS)&&
 (s.approval===null||(plain(s.approval)&&uuid(s.approval.id)&&hash(s.approval.digest)&&Number.isSafeInteger(s.approval.expires)))&&Array.isArray(s.audit)&&s.audit.length<=MAX_AUDIT&&s.audit.every(a=>plain(a)&&Number.isSafeInteger(a.at)&&['settings','stop','resume','draft_prepared','draft_reserved','webhook_register_authorized','webhook_unregister_authorized'].includes(a.action));
}
function normalize(s,now){
 if(s.month!==month(now)){s.month=month(now);s.used=0;s.approval=null;}
 if(s.approval&&s.approval.expires<=now)s.approval=null;
 s.scheduler=scheduler.normalize(s.scheduler||scheduler.fresh(),now);
 return s;
}
function audit(s,action,now){s.audit=[...s.audit,{at:now,action}].slice(-MAX_AUDIT);}
function view(s){return {mode:s.mode,mode_name:MODES[s.mode],stopped:s.stopped,permissions:{...s.permissions},monthly_limit:s.monthly_limit,used:s.used,month:s.month,remaining:Math.max(0,s.monthly_limit-s.used),approval_pending:!!s.approval,audit:s.audit.map(a=>({at:a.at,action:a.action})).reverse(),rules:RULES,publishing:false,automation_active:false};}
function allowed(s,perm){if(s.stopped)throw err('governance_stopped');if(!s.permissions[perm])throw err('governance_denied');}
function draftDigest(body){
 return createHash('sha256').update(JSON.stringify({language:body.language,topic:body.topic,facts:body.facts,memory_items:body.memory_items?.map(x=>({update_id:x.update_id,revision:x.revision}))||[],memory_confirm:body.memory_confirm===true})).digest('hex');
}
function makeGovernance({env=process.env,sdk,clock=Date.now}={}){
 async function storage(){
  if(!env.BLOB_READ_WRITE_TOKEN)throw err('governance_unavailable');
  return sdk||await import('@vercel/blob');
 }
 function opts(){return {token:env.BLOB_READ_WRITE_TOKEN,abortSignal:AbortSignal.timeout(6000)};}
 async function load(){
  const blob=await storage(),now=clock();
  const r=await blob.get(PATH,{...opts(),access:'private',useCache:false});
  if(!r)return {s:normalize(fresh(now),now),etag:null,blob,now};
  if(r.statusCode!==200||!r.stream||r.blob?.pathname!==PATH||typeof r.blob?.etag!=='string'||!r.blob.etag||!integer(r.blob.size,1,262144)){await r.stream?.cancel();throw err('governance_unavailable');}
  const text=await new Response(r.stream).text();if(Buffer.byteLength(text)>262144)throw err('governance_unavailable');
  const s=JSON.parse(text);if(!valid(s))throw err('governance_unavailable');
  return {s:normalize(s,now),etag:r.blob.etag,blob,now};
 }
 async function mutate(fn){
  const {s,etag,blob,now}=await load();const result=fn(s,now);
  try{await blob.put(PATH,JSON.stringify(s),{...opts(),access:'private',contentType:'application/json',addRandomSuffix:false,allowOverwrite:!!etag,...(etag?{ifMatch:etag}:{})});}
  catch{throw err('governance_conflict');}
  return result;
 }
 return {
  async status(){return view((await load()).s);},
  async change(body){
   const keys=Object.keys(body);
   if(body.confirm!==true)throw err('governance_confirmation_required');
   if(body.action==='governance_settings'){
    if(keys.some(k=>!['action','confirm','mode','permissions','monthly_limit'].includes(k))||!integer(body.mode,0,3)||!permOk(body.permissions)||!integer(body.monthly_limit,0,MAX_REQUESTS))throw err('invalid_governance_input');
    return mutate((s,now)=>{scheduler.cancel(s.scheduler);s.scheduler.enabled=false;s.mode=body.mode;s.permissions={...body.permissions};s.monthly_limit=body.monthly_limit;s.approval=null;audit(s,'settings',now);return view(s);});
   }
   if(!['governance_stop','governance_resume'].includes(body.action)||keys.some(k=>!['action','confirm'].includes(k)))throw err('invalid_governance_input');
   return mutate((s,now)=>{scheduler.cancel(s.scheduler);s.scheduler.enabled=false;s.stopped=body.action==='governance_stop';s.approval=null;if(!s.stopped)s.mode=0;audit(s,s.stopped?'stop':'resume',now);return view(s);});
  },
  async schedulerStatus(){const {s,now}=await load();return scheduler.view(s.scheduler,s,env,now);},
  async schedulerSettings(body){return mutate((s,now)=>{scheduler.settings(body,s.scheduler,s,env);return scheduler.view(s.scheduler,s,env,now);});},
  async schedulerClaim(source,task){
   if(!['manual','scheduled'].includes(source)||(source==='manual'&&!scheduler.TASKS.includes(task)))throw scheduler.err('invalid_scheduler_input');
   return mutate((s,now)=>{
    const x=s.scheduler;scheduler.canRun(s,x,env,source);
    if(x.lease)throw scheduler.err('scheduler_busy');
    const chosen=source==='scheduled'?scheduler.due(x,now):task;
    if(!chosen)return null;
    scheduler.canTask(s,chosen);
    const lease={id:randomUUID(),task:chosen,source,at:now};
    x.lease=lease;x.last[chosen]=now;
    return {...lease,cursor:x.cursor};
   });
  },
  async schedulerAssert(lease){
   const {s}=await load();scheduler.canRun(s,s.scheduler,env,lease.source);scheduler.canTask(s,lease.task);
   if(s.scheduler.lease?.id!==lease.id)throw scheduler.err('scheduler_interrupted');
  },
  async schedulerFinish(lease,result){
   return mutate((s,now)=>{
    scheduler.canRun(s,s.scheduler,env,lease.source);scheduler.canTask(s,lease.task);
    if(s.scheduler.lease?.id!==lease.id)throw scheduler.err('scheduler_interrupted');
    return scheduler.complete(s.scheduler,lease,result,now);
   });
  },
  async checkMemory(){allowed((await load()).s,'memory');},
  async authorizeWebhook(action){
   return mutate((s,now)=>{if(action==='webhook_register')allowed(s,'webhook_register');else if(action!=='webhook_unregister')throw err('governance_denied');audit(s,action+'_authorized',now);});
  },
  async prepare(body){
   return mutate((s,now)=>{allowed(s,'draft');if(body.memory_items)allowed(s,'memory');if(s.used>=s.monthly_limit)throw err('governance_budget_exhausted');s.approval={id:randomUUID(),digest:draftDigest(body),expires:now+APPROVAL_TTL};audit(s,'draft_prepared',now);return {approval_id:s.approval.id,expires_at:s.approval.expires};});
  },
  async reserve(body){
   if(!uuid(body.approval_id))throw err('governance_confirmation_required');
   return mutate((s,now)=>{allowed(s,'draft');if(body.memory_items)allowed(s,'memory');if(s.used>=s.monthly_limit)throw err('governance_budget_exhausted');if(!s.approval||s.approval.id!==body.approval_id||s.approval.digest!==draftDigest(body))throw err('governance_approval_invalid');s.approval=null;s.used++;audit(s,'draft_reserved',now);});
  }
 };
}
function governanceError(e){const codes={governance_unavailable:503,governance_conflict:409,governance_stopped:403,governance_denied:403,governance_budget_exhausted:429,governance_confirmation_required:400,governance_approval_invalid:409,invalid_governance_input:400};const code=Object.hasOwn(codes,e?.governanceCode)?e.governanceCode:'governance_unavailable';return {status:codes[code],error:code};}
module.exports={makeGovernance,governanceError,PATH};

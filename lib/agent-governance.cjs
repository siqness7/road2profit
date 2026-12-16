'use strict';
const {randomUUID,createHash}=require('node:crypto');
const scheduler=require('./scheduler-state.cjs');
const monitor=require('./monitoring-state.cjs');
const resource=require('./resource-state.cjs');
const NO_WRITE=Symbol('no_write');
const PATH='governance/v1/state.json', MAX_REQUESTS=100, MAX_AUDIT=100, APPROVAL_TTL=5*60*1000, MAX_STATE_BYTES=262144;
const MODES=['Manual','Observer','Assistant','Supervised'];
const PERMS=['draft','memory','webhook_register'];
const RULES=['No publishing or gambling promotion','Human review required for drafts','Only reviewed memory may be sent to AI','Observer is the only permitted scheduled mode; no automatic AI calls or publication','Emergency stop preserves incoming events'];
const err=code=>Object.assign(new Error(code),{governanceCode:code});
const STAGES=new Set(['token_missing','sdk_unavailable','storage_read','response_status','response_stream','pathname','etag','size','stream_read','json_parse','governance_schema','scheduler_schema','normalization','monitoring_schema','resource_schema','weak_etag','write_precondition','write_unconfirmed']);
const unavailable=stage=>Object.assign(err('governance_unavailable'),{governanceStage:stage});
function safeStage(e){return ['governance_unavailable','governance_conflict'].includes(e?.governanceCode)&&STAGES.has(e.governanceStage)?e.governanceStage:undefined;}
const writeError=stage=>Object.assign(err('governance_conflict'),{governanceStage:stage});
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const month=now=>new Date(now).toISOString().slice(0,7);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
const permOk=p=>plain(p)&&Object.keys(p).length===PERMS.length&&PERMS.every(k=>typeof p[k]==='boolean');
const fresh=now=>({version:1,mode:0,stopped:false,permissions:{draft:true,memory:true,webhook_register:true},monthly_limit:MAX_REQUESTS,month:month(now),used:0,approval:null,audit:[]});
function valid(s){
 return plain(s)&&s.version===1&&integer(s.mode,0,3)&&typeof s.stopped==='boolean'&&permOk(s.permissions)&&integer(s.monthly_limit,0,MAX_REQUESTS)&&typeof s.month==='string'&&/^\d{4}-\d{2}$/.test(s.month)&&integer(s.used,0,MAX_REQUESTS)&&
 (s.approval===null||(plain(s.approval)&&uuid(s.approval.id)&&hash(s.approval.digest)&&Number.isSafeInteger(s.approval.expires)))&&Array.isArray(s.audit)&&s.audit.length<=MAX_AUDIT&&s.audit.every(a=>plain(a)&&Number.isSafeInteger(a.at)&&['settings','stop','resume','draft_prepared','draft_reserved','webhook_register_authorized','webhook_unregister_authorized'].includes(a.action));
}
function normalize(s,now){
 if(s.month!==month(now)){s.month=month(now);s.used=0;s.approval=null;}
 if(s.approval&&s.approval.expires<=now)s.approval=null;
 s.scheduler=scheduler.normalize(s.scheduler||scheduler.fresh(),now);
 s.monitoring=s.monitoring||monitor.fresh();
 s.resources=resource.prune(s.resources||resource.fresh(),now);
 return s;
}
function audit(s,action,now){s.audit=[...s.audit,{at:now,action}].slice(-MAX_AUDIT);}
function view(s,env={}){return {mode:s.mode,mode_name:MODES[s.mode],stopped:s.stopped,permissions:{...s.permissions},monthly_limit:s.monthly_limit,used:s.used,month:s.month,remaining:Math.max(0,s.monthly_limit-s.used),approval_pending:!!s.approval,audit:s.audit.map(a=>({at:a.at,action:a.action})).reverse(),rules:RULES,publishing:false,automation_active:scheduler.armed(env)&&s.scheduler.enabled&&s.mode===1&&!s.stopped&&s.permissions.memory};}
function allowed(s,perm){if(s.stopped)throw err('governance_stopped');if(!s.permissions[perm])throw err('governance_denied');}
function draftDigest(body){
 return createHash('sha256').update(JSON.stringify({language:body.language,topic:body.topic,facts:body.facts,memory_items:body.memory_items?.map(x=>({update_id:x.update_id,revision:x.revision}))||[],memory_confirm:body.memory_confirm===true})).digest('hex');
}
function makeGovernance({env=process.env,sdk,clock=Date.now}={}){
 async function storage(){
  if(!env.BLOB_READ_WRITE_TOKEN)throw unavailable('token_missing');
  try{return sdk||await import('@vercel/blob');}catch{throw unavailable('sdk_unavailable');}
 }
 function opts(){return {token:env.BLOB_READ_WRITE_TOKEN,abortSignal:AbortSignal.timeout(6000)};}
 async function load(){
  const blob=await storage(),now=clock();
  let r;
  try{r=await blob.get(PATH,{...opts(),access:'private',useCache:false,headers:{'Accept-Encoding':'identity'}});}catch{throw unavailable('storage_read');}
  if(r===null)return {s:normalize(fresh(now),now),etag:null,blob,now};
  const stage=r?.statusCode!==200?'response_status':!r.stream?'response_stream':r.blob?.pathname!==PATH?'pathname':typeof r.blob?.etag!=='string'||!r.blob.etag?'etag':null;
  if(stage){try{await r?.stream?.cancel();}catch{}throw unavailable(stage);}
  // Blob size metadata may be unavailable or reflect transfer encoding. Bound actual decoded bytes instead.
  let text;
  try{const reader=r.stream.getReader(),chunks=[];let total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_STATE_BYTES){try{await reader.cancel();}catch{}throw unavailable('size');}chunks.push(Buffer.from(value));}if(total===0)throw unavailable('size');text=Buffer.concat(chunks).toString('utf8');}finally{reader.releaseLock();}}catch(e){if(safeStage(e))throw e;throw unavailable('stream_read');}
  let s;try{s=JSON.parse(text);}catch{throw unavailable('json_parse');}
  if(!valid(s))throw unavailable('governance_schema');
  if(s.scheduler!==undefined&&!scheduler.valid(s.scheduler))throw unavailable('scheduler_schema');
  if(s.monitoring!==undefined&&!monitor.valid(s.monitoring))throw unavailable('monitoring_schema');
  if(s.resources!==undefined&&!resource.valid(s.resources))throw unavailable('resource_schema');
  try{return {s:normalize(s,now),etag:r.blob.etag,blob,now};}catch{throw unavailable('normalization');}
 }
 async function mutate(fn,{retryPrecondition=false}={}){
  for(let attempt=0;;attempt++){
   const {s,etag,blob,now}=await load();
   // A weak representation validator is not suitable for If-Match. Never strip its prefix or bypass CAS.
   if(etag!==null&&(/^W\//i.test(etag)||etag.trim()!==etag||etag==='*'))throw unavailable('weak_etag');
   const result=fn(s,now);
   if(result===NO_WRITE)return null;
   const serialized=JSON.stringify(s);if(Buffer.byteLength(serialized)>MAX_STATE_BYTES)throw unavailable('size');
   try{await blob.put(PATH,serialized,{...opts(),access:'private',contentType:'application/json',addRandomSuffix:false,allowOverwrite:!!etag,...(etag?{ifMatch:etag}:{})});}
   catch(e){
    const precondition=typeof blob.BlobPreconditionFailedError==='function'&&e instanceof blob.BlobPreconditionFailedError;
    // Only an explicit precondition rejection permits one fresh read and re-evaluation.
    // Unknown outcomes are never retried automatically.
    if(precondition&&retryPrecondition&&attempt===0)continue;
    throw writeError(precondition?'write_precondition':'write_unconfirmed');
   }
   return result;
  }
 }
 return {
  async status(){return view((await load()).s,env);},
  async change(body){
   const keys=Object.keys(body);
   if(body.confirm!==true)throw err('governance_confirmation_required');
   if(body.action==='governance_settings'){
    if(keys.some(k=>!['action','confirm','mode','permissions','monthly_limit'].includes(k))||!integer(body.mode,0,3)||!permOk(body.permissions)||!integer(body.monthly_limit,0,MAX_REQUESTS))throw err('invalid_governance_input');
    return mutate((s,now)=>{scheduler.cancel(s.scheduler);s.scheduler.enabled=false;s.mode=body.mode;s.permissions={...body.permissions};s.monthly_limit=body.monthly_limit;s.approval=null;audit(s,'settings',now);return view(s,env);});
   }
   if(!['governance_stop','governance_resume'].includes(body.action)||keys.some(k=>!['action','confirm'].includes(k)))throw err('invalid_governance_input');
   return mutate((s,now)=>{scheduler.cancel(s.scheduler);s.scheduler.enabled=false;s.stopped=body.action==='governance_stop';s.approval=null;if(!s.stopped)s.mode=0;audit(s,s.stopped?'stop':'resume',now);return view(s,env);});
  },
  async monitoringStatus(){const {s,now}=await load();return monitor.view(s.monitoring,s,view(s,env),scheduler.view(s.scheduler,s,env,now),env,now);},
  async monitoringPreflight(){const {s}=await load();if(s.stopped)throw err('governance_stopped');return {memory:s.permissions.memory};},
  async monitoringRecord(snapshot){return mutate((s,now)=>{
   if(s.stopped)throw err('governance_stopped');
   if(snapshot.memory!=='blocked'&&!s.permissions.memory)throw err('governance_denied');
   if(!monitor.validSnapshot(snapshot))throw err('invalid_monitoring_input');
   monitor.push(s.monitoring,snapshot);return monitor.view(s.monitoring,s,view(s,env),scheduler.view(s.scheduler,s,env,now),env,now);
  });},
  async monitoringCost(body){return mutate((s,now)=>{
   if(s.stopped)throw err('governance_stopped');
   if(!monitor.setCost(s.monitoring,body,now))throw err('invalid_monitoring_input');
   return monitor.view(s.monitoring,s,view(s,env),scheduler.view(s.scheduler,s,env,now),env,now);
  });},
  async resourceStatus(){const {s,now}=await load();return resource.view(s.resources,now);},
  async resourceSnapshot(body){return mutate((s,now)=>{
   if(s.stopped)throw err('governance_stopped');
   if(!resource.setSnapshot(s.resources,body,now))throw scheduler.err('invalid_scheduler_input');
   return resource.view(s.resources,now);
  });},
  async schedulerStatus(){const {s,now}=await load();return scheduler.view(s.scheduler,s,env,now);},
  async schedulerSettings(body){return mutate((s,now)=>{
   scheduler.settings(body,s.scheduler,s,env);
   if(body.enabled===true&&!resource.view(s.resources,now).ready)throw scheduler.err('resource_budget_blocked');
   return scheduler.view(s.scheduler,s,env,now);
  });},
  async observerPrepare(body){
   if(body.confirm!==true||Object.keys(body).length!==2)throw scheduler.err('invalid_scheduler_input');
   return mutate((s,now)=>{
    if(s.mode!==0||s.stopped)throw scheduler.err('scheduler_disabled');
    scheduler.settings({action:'scheduler_settings',confirm:true,enabled:false,intervals:{observe:15,diagnostics:360}},s.scheduler,s,env);
    return scheduler.view(s.scheduler,s,env,now);
   });
  },
  async schedulerClaim(source,task){
   if(!['manual','scheduled'].includes(source)||(source==='manual'&&!scheduler.TASKS.includes(task))||(source==='scheduled'&&task!==undefined&&!scheduler.TASKS.includes(task)))throw scheduler.err('invalid_scheduler_input');
   return mutate((s,now)=>{
    const x=s.scheduler;scheduler.canRun(s,x,env,source);
    if(x.lease)throw scheduler.err('scheduler_busy');
    // Webhook ingestion already persists each event. No scheduled full scan between health checks.
    const chosen=source==='scheduled'?scheduler.due(x,now,'diagnostics'):task;
    if(source==='scheduled'&&task!==undefined&&task!=='diagnostics')throw scheduler.err('scheduler_denied');
    if(!chosen)return NO_WRITE;
    scheduler.canTask(s,chosen);
    if(source==='scheduled'&&!resource.reserve(s.resources,now))throw scheduler.err('resource_budget_blocked');
    const lease={id:randomUUID(),task:chosen,source,at:now};
    x.lease=lease;x.last[chosen]=now;
    return {...lease,cursor:x.cursor};
   },{retryPrecondition:true});
  },
  async schedulerAssert(lease){
   const {s}=await load();scheduler.canRun(s,s.scheduler,env,lease.source);scheduler.canTask(s,lease.task);
   if(s.scheduler.lease?.id!==lease.id)throw scheduler.err('scheduler_interrupted');
  },
  async schedulerFinish(lease,result){
   return mutate((s,now)=>{
    scheduler.canRun(s,s.scheduler,env,lease.source);scheduler.canTask(s,lease.task);
    if(s.scheduler.lease?.id!==lease.id)throw scheduler.err('scheduler_interrupted');
    if(result.monitoring!==undefined){
     if(lease.source!=='scheduled'||lease.task!=='diagnostics'||!s.permissions.memory||!monitor.validSnapshot(result.monitoring))throw scheduler.err('scheduler_denied');
     monitor.push(s.monitoring,result.monitoring);
     // A single CAS completion persists both the reconciliation and health history.
     s.scheduler.last.observe=lease.at;
     scheduler.complete(s.scheduler,{...lease,task:'observe'},result.observation||{error:true},now);
    }
    return scheduler.complete(s.scheduler,lease,result,now);
   },{retryPrecondition:true});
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
function governanceError(e){const codes={governance_unavailable:503,governance_conflict:409,governance_stopped:403,governance_denied:403,governance_budget_exhausted:429,governance_confirmation_required:400,governance_approval_invalid:409,invalid_governance_input:400,invalid_monitoring_input:400};const code=Object.hasOwn(codes,e?.governanceCode)?e.governanceCode:'governance_unavailable';return {status:codes[code],error:code,...(safeStage(e)?{stage:safeStage(e)}:{})};}
module.exports={makeGovernance,governanceError,PATH};

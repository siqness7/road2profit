'use strict';
const {listMemory}=require('./agent-memory.cjs');
const {webhookAdmin}=require('./webhook-admin.cjs');
const {governanceError}=require('./agent-governance.cjs');
const knownActions=new Set(['capabilities','status','webhook_status','webhook_register','webhook_unregister','storage_check','memory_list','draft','draft_prepare','governance_status','governance_settings','governance_stop','governance_resume','scheduler_status','scheduler_settings','scheduler_run','monitoring_status','monitoring_check','monitoring_cost','observer_prepare','scheduler_tick','resource_status','resource_snapshot']);
const knownErrors=new Set(['unauthorized','governance_unavailable','governance_conflict','governance_stopped','governance_denied','governance_budget_exhausted','governance_confirmation_required','governance_approval_invalid','scheduler_disabled','scheduler_stopped','scheduler_denied','scheduler_busy','scheduler_interrupted','scheduler_publishing_not_disabled','scheduler_unavailable','memory_unavailable','memory_invalid_record','memory_event_unavailable','memory_not_configured','external_webhook_conflict','webhook_mutation_unverified','webhook_channel_mismatch','webhook_not_configured','telegram_request_failed','gateway_request_failed','gateway_transport_failed','invalid_model_output','gateway_not_configured','model_disabled','invalid_monitoring_input','resource_budget_blocked']);
function logFailure(status,code,action,logger=console.warn){
 if(!(status>=500&&status<=599)&&![401,403,409,429].includes(status))return;
 // No tokens, request contents, upstream error messages, IPs or arbitrary caller strings.
 logger('road2profit_monitoring',{status,code:knownErrors.has(code)?code:'unclassified',action:knownActions.has(action)?action:'unknown'});
}
const elapsed=(start,clock)=>Math.max(0,Math.min(300000,Math.round(clock()-start)));
async function collectSnapshot({governance,env,fetcher,memorySdk,clock=Date.now,cursor,onPage}){
 const start=clock(),state=await governance.monitoringPreflight();
 const snapshot={at:start,duration_ms:0,webhook:'unavailable',pending:null,delivery_error:false,webhook_config_ok:false,memory:'blocked',scanned:0,unreadable:0,expired:0,model_configured:env.AGENT_ENABLE_MODEL==='true',publishing_disabled:env.TELEGRAM_ENABLE_SEND==='false'};
 const w=async()=>{
  try{
   const r=await webhookAdmin({body:{action:'webhook_status'},env,fetcher}),x=r.data?.webhook;
   if(r.status!==200||!x)return;
   snapshot.webhook=x.state;snapshot.pending=x.pending_updates;snapshot.delivery_error=!!x.last_error;
   snapshot.webhook_config_ok=Object.values(x.checks||{}).length===7&&Object.values(x.checks).every(v=>v===true)&&x.allowed_updates_exact&&x.max_connections===1;
  }catch{}
 };
 const m=async()=>{
  if(!state.memory)return;
  try{
   await governance.checkMemory();
   const page=await listMemory({body:{action:'memory_list',...(cursor?{cursor}:{})},env,sdk:memorySdk});
   if(onPage)onPage(page);
   snapshot.scanned=page.scanned;snapshot.unreadable=page.unreadable;snapshot.expired=page.expired_or_missing;snapshot.memory=page.unreadable?'partial':'ok';
  }catch(e){if(e?.governanceCode==='governance_stopped'||e?.governanceCode==='governance_denied')throw e;snapshot.memory='unavailable';}
 };
 await Promise.all([w(),m()]);snapshot.duration_ms=elapsed(start,clock);
 return snapshot;
}
async function probe(args){
 // Persist only aggregate diagnostics after a fresh governance check, not event contents.
 return args.governance.monitoringRecord(await collectSnapshot(args));
}
async function adminMonitoring({body,env,governance,fetcher,memorySdk}){
 try{
  if(body.action==='monitoring_status'&&Object.keys(body).length===1)return {status:200,data:{ok:true,monitoring:await governance.monitoringStatus()}};
  if(body.action==='monitoring_check'&&body.confirm===true&&Object.keys(body).length===2)return {status:200,data:{ok:true,monitoring:await probe({governance,env,fetcher,memorySdk})}};
  if(body.action==='monitoring_cost'&&body.confirm===true)return {status:200,data:{ok:true,monitoring:await governance.monitoringCost(body)}};
  return {status:400,data:{ok:false,error:'invalid_monitoring_input'}};
 }catch(e){const x=governanceError(e);return {status:x.status,data:{ok:false,error:x.error,...(x.stage?{stage:x.stage}:{})}};}
}
module.exports={adminMonitoring,logFailure,probe,collectSnapshot};

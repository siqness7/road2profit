'use strict';
const {listMemory}=require('./agent-memory.cjs');
const {webhookAdmin}=require('./webhook-admin.cjs');
const {eventKey,schedulerError,armed}=require('./scheduler-state.cjs');
const {governanceError}=require('./agent-governance.cjs');
const {collectSnapshot}=require('./agent-monitoring.cjs');
async function runScheduler({governance,env,source,task,fetcher,memorySdk}){
 const lease=await governance.schedulerClaim(source,task);
 if(!lease)return {skipped:'not_due'};
 await governance.schedulerAssert(lease);
 let result;
 try{
  if(lease.task==='observe'){
   const page=await listMemory({body:{action:'memory_list',...(lease.cursor?{cursor:lease.cursor}:{})},env,sdk:memorySdk});
   result={items:page.events.map(e=>({key:eventKey(env.TELEGRAM_CHANNEL_ID,e.update_id),expires:Date.parse(e.expires_at)})),unreadable:page.unreadable,next_cursor:page.next_cursor};
  }else if(lease.source==='scheduled'){
   let page;
   const h=await collectSnapshot({governance,env,fetcher,memorySdk,cursor:lease.cursor,onPage:p=>{page=p;}});
   const observation=page?{items:page.events.map(e=>({key:eventKey(env.TELEGRAM_CHANNEL_ID,e.update_id),expires:Date.parse(e.expires_at)})),unreadable:page.unreadable,next_cursor:page.next_cursor}:{error:true};
   result={monitoring:h,observation,diagnostic:{webhook:h.webhook,storage:true,model_configured:h.model_configured,publishing_disabled:h.publishing_disabled,delivery_error:h.delivery_error}};
  }else{
   const response=await webhookAdmin({body:{action:'webhook_status'},env,fetcher});
   const w=response.data?.webhook;
   result={diagnostic:{webhook:w?.state||'unavailable',storage:true,model_configured:env.AGENT_ENABLE_MODEL==='true',publishing_disabled:env.TELEGRAM_ENABLE_SEND==='false',delivery_error:!!w?.last_error}};
  }
 }catch(e){if(e?.governanceCode||e?.schedulerCode)throw e;result={error:true};}
 await governance.schedulerAssert(lease);
 return {run:await governance.schedulerFinish(lease,result)};
}
async function runTick(args){
 const first=await runScheduler({...args,source:'scheduled',task:'diagnostics'});
 if(!first.run)return {runs:[],skipped:first.skipped};
 return {runs:[first.run],reconciliation:'recorded_with_diagnostics'};
}
function fail(e){return e?.governanceCode?governanceError(e):schedulerError(e);}
async function adminScheduler({body,env,governance,fetcher,memorySdk}){
 try{
  if(body.action==='scheduler_status'&&Object.keys(body).length===1)return {status:200,data:{ok:true,scheduler:await governance.schedulerStatus()}};
  if(body.action==='resource_status'&&Object.keys(body).length===1)return {status:200,data:{ok:true,resources:await governance.resourceStatus()}};
  if(body.action==='resource_snapshot')return {status:200,data:{ok:true,resources:await governance.resourceSnapshot(body)}};
  if(body.action==='observer_prepare')return {status:200,data:{ok:true,scheduler:await governance.observerPrepare(body)}};
  if(body.action==='scheduler_settings')return {status:200,data:{ok:true,scheduler:await governance.schedulerSettings(body)}};
  if(body.action==='scheduler_run'&&body.confirm===true&&Object.keys(body).every(k=>['action','confirm','task'].includes(k))){
   const result=await runScheduler({governance,env,source:'manual',task:body.task,fetcher,memorySdk});
   return {status:200,data:{ok:true,...result,scheduler:await governance.schedulerStatus()}};
  }
  return {status:400,data:{ok:false,error:'invalid_scheduler_input'}};
 }catch(e){const x=fail(e);return {status:x.status,data:{ok:false,error:x.error,...(x.stage?{stage:x.stage}:{})}};}
}
module.exports={runScheduler,runTick,adminScheduler,fail,armed};

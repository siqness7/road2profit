'use strict';
const WEBHOOK_URL='https://road2profit.vercel.app/api/telegram-webhook';
const TYPES=['channel_post','edited_channel_post'];
const safeInt=n=>Number.isSafeInteger(n)&&n>=0?n:null;
function classifyError(value){
 if(typeof value!=='string'||!value)return null;
 if(/timed?\s*out|timeout/i.test(value))return 'timeout';
 if(/certificate|\bTLS\b|\bSSL\b/i.test(value))return 'tls';
 if(/resolve|\bDNS\b/i.test(value))return 'dns';
 const status=value.match(/(?:response|HTTP|status|error|webhook)\D{0,30}([45]\d\d)\b/i);
 return status?'http_'+status[1]:'delivery_error';
}
function configChecks(env){
 const chat=env.TELEGRAM_CHANNEL_ID, secret=env.TELEGRAM_WEBHOOK_SECRET;
 return {
  receiver_enabled:env.TELEGRAM_WEBHOOK_ENABLED==='true',
  publishing_disabled:env.TELEGRAM_ENABLE_SEND==='false',
  storage_configured:typeof env.BLOB_READ_WRITE_TOKEN==='string'&&!!env.BLOB_READ_WRITE_TOKEN,
  secret_configured:typeof secret==='string'&&!!secret,
  secret_valid:typeof secret==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(secret),
  channel_valid:typeof chat==='string'&&/^-[1-9][0-9]{5,19}$/.test(chat),
  channel_match:typeof chat==='string'&&chat===env.TELEGRAM_CHAT_ID
 };
}
function summarize(info,env){
 if(!info||typeof info.url!=='string'||safeInt(info.pending_update_count)===null)throw new Error('invalid_webhook_info');
 const state=!info.url?'unregistered':info.url===WEBHOOK_URL?'managed':'external';
 return {state,expected_url:WEBHOOK_URL,receiver_enabled:env.TELEGRAM_WEBHOOK_ENABLED==='true',
  pending_updates:info.pending_update_count,last_error_date:safeInt(info.last_error_date),
  last_error:classifyError(info.last_error_message),retention_days:30,
  allowed_updates:Array.isArray(info.allowed_updates)?info.allowed_updates.filter(t=>TYPES.includes(t)):[],
  allowed_updates_exact:Array.isArray(info.allowed_updates)&&info.allowed_updates.length===TYPES.length&&TYPES.every(t=>info.allowed_updates.includes(t)),
  max_connections:safeInt(info.max_connections),publishing:false,checks:configChecks(env)};
}
async function webhookAdmin({body,env,fetcher}){
 const action=body.action;
 const response=(status,data)=>({status,data});
 const fail=(status,error)=>response(status,{ok:false,error});
 if(!['webhook_status','webhook_register','webhook_unregister'].includes(action))return fail(400,'unsupported_action');
 if(action!=='webhook_status'&&(body.confirm!==true||Object.keys(body).some(k=>!['action','confirm'].includes(k))))return fail(400,'webhook_confirmation_required');
 if(action==='webhook_status'&&Object.keys(body).some(k=>k!=='action'))return fail(400,'invalid_body');
 const token=env.TELEGRAM_BOT_API;
 if(typeof token!=='string'||!/^\d+:[\w-]+$/.test(token))return fail(503,'telegram_not_configured');
 const secret=env.TELEGRAM_WEBHOOK_SECRET;
 const chat=env.TELEGRAM_CHANNEL_ID;
 const checks=configChecks(env);
 if(action==='webhook_register'&&!Object.values(checks).every(Boolean))return response(503,{ok:false,error:'webhook_not_configured',checks});
 async function telegram(method,args={}){
  const r=await fetcher('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(6000)});
  const d=await r.json();if(!r.ok||d?.ok!==true)throw new Error('telegram_request_failed');return d.result;
 }
 let mutationAttempted=false;
 try{
  const before=summarize(await telegram('getWebhookInfo'),env);
  if(action==='webhook_status')return response(200,{ok:true,webhook:before});
  if(before.state==='external')return fail(409,'external_webhook_conflict');
  if(action==='webhook_unregister'&&before.state==='unregistered')return response(200,{ok:true,changed:false,webhook:before});
  if(action==='webhook_register'){
   // Only the owner-approved channel and fixed receiver; never accept an arbitrary URL or token.
   const channel=await telegram('getChat',{chat_id:chat});
   if(channel?.type!=='channel'||String(channel.id)!==chat)return fail(409,'webhook_channel_mismatch');
   mutationAttempted=true;
   if(await telegram('setWebhook',{url:WEBHOOK_URL,secret_token:secret,allowed_updates:TYPES,max_connections:1,drop_pending_updates:false})!==true)throw new Error('mutation_failed');
  }else{
   mutationAttempted=true;
   if(await telegram('deleteWebhook',{drop_pending_updates:false})!==true)throw new Error('mutation_failed');
  }
  const after=summarize(await telegram('getWebhookInfo'),env);
  if(action==='webhook_register'&&(after.state!=='managed'||!after.allowed_updates_exact||after.max_connections!==1))return fail(502,'webhook_mutation_unverified');
  if(action==='webhook_unregister'&&after.state!=='unregistered')return fail(502,'webhook_mutation_unverified');
  return response(200,{ok:true,changed:true,webhook:after});
 }catch{return fail(502,mutationAttempted?'webhook_mutation_unverified':'telegram_request_failed');}
}
module.exports={webhookAdmin,WEBHOOK_URL};

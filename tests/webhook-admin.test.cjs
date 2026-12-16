'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {webhookAdmin,WEBHOOK_URL}=require('../lib/webhook-admin.cjs');
const {makeHandler}=require('../api/agent.js');
const env={TELEGRAM_BOT_API:'123:fake',TELEGRAM_WEBHOOK_SECRET:'s'.repeat(64),TELEGRAM_CHANNEL_ID:'-1005901978834',TELEGRAM_CHAT_ID:'-1005901978834',TELEGRAM_WEBHOOK_ENABLED:'true',TELEGRAM_ENABLE_SEND:'false',BLOB_READ_WRITE_TOKEN:'mock',AGENT_CONTROL_SECRET:'a'.repeat(32)};
const managed={url:WEBHOOK_URL,pending_update_count:1,allowed_updates:['channel_post','edited_channel_post'],max_connections:1};
const absent={url:'',pending_update_count:1};
async function run(action,{before=absent,after=managed,confirm=true,override={},extra={},channel={type:'channel',id:-1005901978834},failMethod}={}){
 const calls=[];let reads=0;
 const fetcher=async(url,request)=>{const method=url.split('/').pop();calls.push({method,args:JSON.parse(request.body)});if(method===failMethod)throw Error('sensitive raw data');
  const result=method==='getWebhookInfo'?(reads++===0?before:after):method==='getChat'?channel:true;
  return {ok:true,json:async()=>({ok:true,result})};};
 const body={action,...(action==='webhook_status'?{}:{confirm}),...extra};
 return {...await webhookAdmin({body,env:{...env,...override},fetcher}),calls};
}
test('registration uses exact destination, secret, allowed updates and preserves pending events',async()=>{
 const r=await run('webhook_register');assert.equal(r.status,200);assert.deepEqual(r.calls.map(c=>c.method),['getWebhookInfo','getChat','setWebhook','getWebhookInfo']);
 assert.deepEqual(r.calls[2].args,{url:WEBHOOK_URL,secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:['channel_post','edited_channel_post'],max_connections:1,drop_pending_updates:false});
 assert.equal(r.data.webhook.retention_days,30);assert.equal(r.data.webhook.publishing,false);assert.equal(JSON.stringify(r.data).includes(env.TELEGRAM_WEBHOOK_SECRET),false);
});
test('deactivation only removes managed webhook and never drops pending events',async()=>{
 const r=await run('webhook_unregister',{before:managed,after:absent});assert.equal(r.status,200);assert.deepEqual(r.calls.map(c=>c.method),['getWebhookInfo','deleteWebhook','getWebhookInfo']);assert.deepEqual(r.calls[1].args,{drop_pending_updates:false});
 const noop=await run('webhook_unregister');assert.equal(noop.data.changed,false);assert.equal(noop.calls.length,1);
});
test('foreign webhook is never changed or exposed',async()=>{
 for(const a of ['webhook_register','webhook_unregister']){const r=await run(a,{before:{...managed,url:'https://other.invalid/private'}});assert.equal(r.status,409);assert.equal(r.calls.length,1);assert.equal(JSON.stringify(r.data).includes('other.invalid'),false);}
 const s=await run('webhook_status',{before:{...managed,url:'https://other.invalid/private',last_error_date:123,last_error_message:'Wrong response from webhook: 401 https://private.invalid/token'}});assert.equal(s.data.webhook.state,'external');assert.equal(s.data.webhook.last_error,'http_401');assert.equal(s.data.webhook.last_error_date,123);assert.equal(JSON.stringify(s.data).includes('private.invalid'),false);assert.equal(s.calls.length,1);
});
test('confirmation and strict configuration enforced before external calls',async()=>{
 for(const opts of [{confirm:false},{extra:{url:'https://other.invalid'}},{override:{TELEGRAM_ENABLE_SEND:'true'}},{override:{TELEGRAM_WEBHOOK_SECRET:'bad'}},{override:{TELEGRAM_CHANNEL_ID:'-100123456'}},{override:{TELEGRAM_WEBHOOK_ENABLED:'false'}}]){const r=await run('webhook_register',opts);assert.ok(r.status>=400);assert.equal(r.calls.length,0);}
 const r=await run('webhook_register',{channel:{type:'channel',id:-100123}});assert.equal(r.status,409);assert.equal(r.calls.length,2);
});
test('uncertain mutations require status verification and never expose upstream errors',async()=>{
 for(const opts of [{after:absent},{failMethod:'setWebhook'}]){const r=await run('webhook_register',opts);assert.equal(r.status,502);assert.equal(r.data.error,'webhook_mutation_unverified');assert.equal(JSON.stringify(r.data).includes('sensitive raw data'),false);}
});
test('all webhook actions pass agent authorization before any request',async()=>{
 for(const action of ['webhook_status','webhook_register','webhook_unregister']){
 let status;let calls=0;const res={setHeader(){},status(n){status=n;return this;},json(){return this;}};
 await makeHandler({env,fetcher:async()=>{calls++;throw Error('unexpected');}})({method:'POST',headers:{authorization:'Bearer wrong'},body:{action,confirm:true}},res);assert.equal(status,401);assert.equal(calls,0);
 }
});

test('runtime configuration diagnostics identify failed flags without revealing credentials',async()=>{
 const status=await run('webhook_status',{override:{TELEGRAM_WEBHOOK_SECRET:'bad secret!',TELEGRAM_ENABLE_SEND:'true'}});
 assert.equal(status.status,200);assert.equal(status.data.webhook.checks.secret_configured,true);
 assert.equal(status.data.webhook.checks.secret_valid,false);assert.equal(status.data.webhook.checks.publishing_disabled,false);
 assert.equal(JSON.stringify(status.data).includes('bad secret!'),false);
 const denied=await run('webhook_register',{override:{TELEGRAM_WEBHOOK_SECRET:undefined,TELEGRAM_CHAT_ID:'@example'}});
 assert.equal(denied.status,503);assert.equal(denied.calls.length,0);assert.equal(denied.data.checks.secret_configured,false);assert.equal(denied.data.checks.channel_match,false);
 const good=await run('webhook_status');assert.ok(Object.values(good.data.webhook.checks).every(Boolean));
});

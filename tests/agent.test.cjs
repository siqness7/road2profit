'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeHandler}=require('../api/agent.js');
const secret='test-credential-'.repeat(3);
const valid={action:'draft',language:'en',topic:'technical_update',facts:['The dashboard is available.']};
async function call(body,opts={}){
  const calls=[];
  const env={AGENT_CONTROL_SECRET:secret,VERCEL_OIDC_TOKEN:'synthetic-oidc',TELEGRAM_BOT_API:'123:fake',TELEGRAM_CHAT_ID:'@examplechannel',...opts.env};
  const fetcher=async(url,request)=>{
    calls.push({url,request});
    if(opts.failure)throw new Error('redacted');
    if(url.includes('ai-gateway')&&opts.gatewayStatus)return {ok:false,status:opts.gatewayStatus,json:async()=>opts.gatewayPayload};
    if(url.includes('ai-gateway'))return {ok:true,json:async()=>({choices:[{message:{content:opts.output??'The dashboard is available.'}}]})};
    const method=url.split('/').pop();
    const data={getMe:{id:42,username:'examplebot'},getChat:{id:-100123,type:'channel',username:'examplechannel'},getChatMember:{status:'administrator',can_post_messages:true},getWebhookInfo:{url:'https://existing.example',pending_update_count:0}};
    return {ok:true,json:async()=>({ok:true,result:data[method]})};
  };
  const result={};
  const res={setHeader(){},status(n){result.status=n;return this;},json(data){result.data=data;return this;}};
  await makeHandler({env,fetcher,storageCheck:opts.storageCheck,governance:{reserve:async()=>{},checkMemory:async()=>{}}})({method:opts.method||'POST',headers:{authorization:opts.auth??'Bearer '+secret,...opts.headers},body},res);
  return {...result,calls};
}
test('rejects unauthorized and non-POST',async()=>{assert.equal((await call(valid,{auth:'wrong'})).status,401);assert.equal((await call(valid,{method:'GET'})).status,405);});
test('model disabled by default',async()=>{const r=await call(valid);assert.equal(r.status,403);assert.equal(r.calls.length,0);});
test('validates input and disallows write commands',async()=>{for(const b of [{action:'send'},{action:'delete'},{action:'setWebhook'},{...valid,language:'other'},{...valid,facts:['x'.repeat(301)]}]){const r=await call(b);assert.equal(r.status,400);assert.equal(r.calls.length,0);}});
test('returns a reviewable draft, never sends Telegram requests',async()=>{const r=await call(valid,{env:{AGENT_ENABLE_MODEL:'true'}});assert.equal(r.status,200);assert.equal(r.data.published,false);assert.equal(r.data.requires_human_review,true);assert.equal(r.calls.length,1);assert.equal(r.calls[0].url,'https://ai-gateway.vercel.sh/v1/chat/completions');const b=JSON.parse(r.calls[0].request.body);assert.equal(b.max_completion_tokens,800);assert.equal(b.model,'openai/gpt-5-mini');assert.equal(JSON.stringify(b).includes('123:fake'),false);assert.equal(JSON.stringify(b).includes(secret),false);});
test('status only reads and cannot be changed by input',async()=>{const r=await call({action:'status',text:'not sent',chat_id:'@other'});assert.equal(r.status,200);assert.deepEqual(r.calls.map(c=>c.url.split('/').pop()),['getMe','getChat','getChatMember','getWebhookInfo']);});
test('capabilities require no external request',async()=>{const r=await call({action:'capabilities'});assert.equal(r.data.publishing,false);assert.equal(r.calls.length,0);});
test('invalid model output or upstream failures fail closed',async()=>{assert.equal((await call(valid,{env:{AGENT_ENABLE_MODEL:'true'},output:'x'.repeat(1201)})).status,502);assert.equal((await call(valid,{env:{AGENT_ENABLE_MODEL:'true'},failure:true})).status,502);});

test('uses the Vercel runtime OIDC header without a build-time token',async()=>{
 const r=await call(valid,{env:{AGENT_ENABLE_MODEL:'true',VERCEL_OIDC_TOKEN:undefined},headers:{'x-vercel-oidc-token':'synthetic-runtime-token'}});
 assert.equal(r.status,200);assert.equal(r.calls.length,1);
 assert.equal(r.calls[0].request.headers.Authorization,'Bearer synthetic-runtime-token');
 assert.equal(JSON.stringify(r.data).includes('synthetic-runtime-token'),false);
});
test('prefers runtime token and fails closed if credentials are missing',async()=>{
 const a=await call(valid,{env:{AGENT_ENABLE_MODEL:'true'},headers:{'x-vercel-oidc-token':'synthetic-runtime-token'}});
 assert.equal(a.calls[0].request.headers.Authorization,'Bearer synthetic-runtime-token');
 const b=await call(valid,{env:{AGENT_ENABLE_MODEL:'true',VERCEL_OIDC_TOKEN:undefined}});
 assert.equal(b.status,503);assert.equal(b.data.error,'gateway_not_configured');assert.equal(b.calls.length,0);
 const c=await call(valid,{auth:'wrong',env:{AGENT_ENABLE_MODEL:'true'},headers:{'x-vercel-oidc-token':'synthetic-runtime-token'}});
 assert.equal(c.status,401);assert.equal(c.calls.length,0);
});

test('reports allowlisted Gateway error without forwarding sensitive error messages',async()=>{
 const r=await call(valid,{env:{AGENT_ENABLE_MODEL:'true'},gatewayStatus:403,gatewayPayload:{error:{type:'customer_verification_required',message:'sensitive upstream message'}}});
 assert.equal(r.status,502);assert.equal(r.data.gateway_status,403);assert.equal(r.data.gateway_code,'customer_verification_required');
 assert.equal(JSON.stringify(r.data).includes('sensitive upstream message'),false);
 const b=await call(valid,{env:{AGENT_ENABLE_MODEL:'true'},gatewayStatus:401,gatewayPayload:{error:{code:'private-token-string'}}});
 assert.equal(b.data.gateway_status,401);assert.equal(b.data.gateway_code,undefined);
});
test('distinguishes upstream transport failures',async()=>{
 const r=await call(valid,{env:{AGENT_ENABLE_MODEL:'true'},failure:true});
 assert.equal(r.data.error,'gateway_transport_failed');
});

test('storage check requires authorization and returns only explicit booleans',async()=>{
 let count=0;const storageCheck=async()=>{count++;return {configured:true,write:true,read:true,delete:true,ttl:true,secret:'not returned'};};
 const denied=await call({action:'storage_check'},{auth:'wrong',storageCheck});assert.equal(denied.status,401);assert.equal(count,0);
 const ok=await call({action:'storage_check',path:'user-controlled'},{storageCheck});assert.equal(ok.status,200);assert.equal(count,1);
 assert.deepEqual(ok.data.storage,{configured:true,write:true,read:true,delete:true,ttl:true});assert.equal(ok.calls.length,0);
});

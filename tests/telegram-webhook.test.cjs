'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeHandler,storeEvent}=require('../api/telegram-webhook.js');
const secret='test_webhook_secret_'.repeat(3), channel='-1001234567890';
const msg={message_id:4,date:1797440000,chat:{id:Number(channel),type:'channel'},text:'Neutral technical update',from:{first_name:'not stored'}};
const update={update_id:123,channel_post:msg};
async function call(body=update,opts={}){
 const env={TELEGRAM_WEBHOOK_ENABLED:'true',TELEGRAM_WEBHOOK_SECRET:secret,TELEGRAM_CHANNEL_ID:channel,BLOB_READ_WRITE_TOKEN:'mock-storage-token',...opts.env};
 const result={},saved=[];
 const res={setHeader(){},status(n){result.status=n;return this;},json(data){result.data=data;return this;}};
 await makeHandler({env,save:async e=>{saved.push(e);if(opts.failure)throw Error('private-error');return opts.duplicate?'duplicate':'stored';}})({method:opts.method||'POST',headers:{'x-telegram-bot-api-secret-token':opts.auth??secret,'content-type':opts.contentType??'application/json'},body},res);
 return {...result,saved};
}
test('rejects unauthorized and non-POST',async()=>{const r=await call(update,{auth:'wrong'});assert.equal(r.status,401);assert.equal(r.saved.length,0);assert.equal((await call(update,{method:'GET'})).status,405);});
test('disabled and missing configuration fail closed',async()=>{assert.equal((await call(update,{env:{TELEGRAM_WEBHOOK_ENABLED:'false'}})).status,503);assert.equal((await call(update,{env:{BLOB_READ_WRITE_TOKEN:undefined}})).status,503);});
test('stores minimized channel post and edited post',async()=>{const a=await call();assert.equal(a.status,200);assert.equal(a.saved[0].text,msg.text);assert.equal(a.saved[0].chat_id,channel);assert.equal(a.saved[0].from,undefined);const b=await call({update_id:124,edited_channel_post:{...msg,edit_date:1797440001}});assert.equal(b.saved[0].event_type,'edited_channel_post');});
test('ignores other channels and private messages',async()=>{for(const u of [{update_id:123,message:msg},{update_id:124,channel_post:{...msg,chat:{id:-1009999999999,type:'channel'}}}]){const r=await call(u);assert.equal(r.status,200);assert.equal(r.data.ignored,true);assert.equal(r.saved.length,0);}});
test('rejects malformed or oversized input',async()=>{for(const u of [{update_id:'abc'},'{bad',JSON.stringify({update_id:5,channel_post:{...msg,text:'x'.repeat(132000)}})]){const r=await call(u);assert.equal(r.status,400);assert.equal(r.saved.length,0);}assert.equal((await call(update,{contentType:'text/plain'})).status,400);});
test('acknowledges duplicates and returns retryable failure if storage fails',async()=>{assert.equal((await call(update,{duplicate:true})).data.duplicate,true);const r=await call(update,{failure:true});assert.equal(r.status,503);assert.equal(JSON.stringify(r.data).includes('private-error'),false);});
test('uses private deterministic storage with TTL; confirms identical duplicate only',async()=>{const event=(await call()).saved[0];const env={BLOB_READ_WRITE_TOKEN:'mock'};let path,options,content;const sdk={put:async(p,c,o)=>{path=p;content=c;options=o;},get:async()=>null};assert.equal(await storeEvent(event,env,sdk),'stored');assert.equal(path,'telegram/events/v1/'+channel+'/123.json');assert.equal(options.access,'private');assert.equal(options.allowOverwrite,false);assert.equal(options.ttlDays,30);sdk.put=async()=>{throw Error('exists')};sdk.get=async()=>({statusCode:200,stream:new Response(content).body});assert.equal(await storeEvent(event,env,sdk),'duplicate');sdk.get=async()=>({statusCode:200,stream:new Response('different').body});await assert.rejects(()=>storeEvent(event,env,sdk));sdk.get=async()=>null;await assert.rejects(()=>storeEvent(event,env,sdk));});

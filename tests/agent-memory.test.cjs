'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {listMemory,contextMemory}=require('../lib/agent-memory.cjs');
const {makeHandler}=require('../api/agent.js');
const channel='-1001234567890',prefix='telegram/events/v1/'+channel+'/',now=Date.now();
const env={TELEGRAM_CHANNEL_ID:channel,TELEGRAM_CHAT_ID:channel,BLOB_READ_WRITE_TOKEN:'mock-storage',AGENT_CONTROL_SECRET:'a'.repeat(32),AGENT_ENABLE_MODEL:'true',VERCEL_OIDC_TOKEN:'mock-oidc'};
const post={version:1,chat_id:channel,update_id:1,event_type:'channel_post',message_id:7,date:1700000000,text:'Test content'};
const edit={...post,update_id:2,event_type:'edited_channel_post',edit_date:1700000010,text:'Edited test'};
function mock({old=false,records=[post,edit],extra=[]}={}){
 const calls=[];
 const map=new Map(records.map(e=>[prefix+e.update_id+'.json',e]));
 return {calls,sdk:{list:async opts=>{calls.push(['list',opts]);return {blobs:[...map.keys(),...extra].map(pathname=>({pathname})),hasMore:true,cursor:'next'};},get:async(path,opts)=>{calls.push(['get',path,opts]);const e=map.get(path);if(!e)return null;const body=JSON.stringify(e);return {statusCode:200,stream:new Response(body).body,blob:{pathname:path,size:Buffer.byteLength(body),uploadedAt:new Date(now-(old?31:1)*86400000)}};}}};
}
test('lists channel-scoped private events, searches per page and preserves cursor',async()=>{
 const m=mock({extra:['diagnostics/storage/test.json',prefix+'../secret.json']});
 const r=await listMemory({body:{action:'memory_list',query:'test',type:'edited_channel_post',cursor:'prev'},env,sdk:m.sdk,now});
 assert.equal(r.events.length,1);assert.equal(r.events[0].update_id,2);assert.equal(r.next_cursor,'next');assert.equal(r.scanned,4);
 assert.equal(m.calls[0][1].prefix,prefix);assert.equal(m.calls[0][1].limit,10);assert.equal(m.calls[0][1].cursor,'prev');
 for(const c of m.calls.slice(1)){assert.ok(c[1].startsWith(prefix));assert.equal(c[2].access,'private');assert.equal(c[2].useCache,false);}
 assert.equal(JSON.stringify(r).includes('mock-storage'),false);
});
test('retention, schema and channel checks prevent invalid or expired reads',async()=>{
 const m=mock({old:true});const r=await listMemory({body:{action:'memory_list'},env,sdk:m.sdk,now});assert.equal(r.events.length,0);
 const b=mock({records:[{...post,chat_id:'-100999999'}]});const x=await listMemory({body:{action:'memory_list'},env,sdk:b.sdk,now});assert.equal(x.unreadable,1);assert.equal(x.events.length,0);
 await assert.rejects(listMemory({body:{action:'memory_list',prefix:'other'},env,sdk:b.sdk,now}));
});
test('selection re-reads immutable events by ID and revision, fails closed on tampering or expiry',async()=>{
 const m=mock();const r=await listMemory({body:{action:'memory_list'},env,sdk:m.sdk,now});const e=r.events[0];const items=[{update_id:e.update_id,revision:e.revision}];
 const out=await contextMemory({items,env,sdk:m.sdk,now});assert.equal(out[0].text,e.text);assert.equal(out[0].chat_id,undefined);assert.equal(out[0].update_id,undefined);
 await assert.rejects(contextMemory({items:[{...items[0],revision:'0'.repeat(64)}],env,sdk:m.sdk,now}));
 await assert.rejects(contextMemory({items,env,sdk:mock({old:true}).sdk,now}));
 await assert.rejects(contextMemory({items:[{update_id:'../../secret',revision:e.revision}],env,sdk:m.sdk,now}));
});
async function call(body,{auth='Bearer '+env.AGENT_CONTROL_SECRET,sdk,fetcher,override={}}={}){
 const result={};const res={setHeader(){},status(n){result.status=n;return this;},json(data){result.data=data;return this;}};
 await makeHandler({env:{...env,...override},memorySdk:sdk,fetcher,governance:{reserve:async()=>{},checkMemory:async()=>{}}})({method:'POST',headers:{authorization:auth},body},res);return result;
}
test('memory list requires authentication and has no publishing or AI calls',async()=>{
 const m=mock();const fetcher=async()=>{throw Error('unexpected network')};
 assert.equal((await call({action:'memory_list'},{auth:'wrong',sdk:m.sdk,fetcher})).status,401);assert.equal(m.calls.length,0);
 const r=await call({action:'memory_list'},{sdk:m.sdk,fetcher});assert.equal(r.status,200);assert.equal(r.data.memory.events.length,2);
});
test('draft context requires explicit review, re-reads selected events and only calls AI gateway',async()=>{
 const m=mock(),r=await listMemory({body:{action:'memory_list'},env,sdk:m.sdk,now});const e=r.events[0];
 const body={action:'draft',language:'cs',topic:'technical_update',facts:[],memory_items:[{update_id:e.update_id,revision:e.revision}]};
 let calls=0;const fetcher=async(url,request)=>{calls++;assert.equal(url,'https://ai-gateway.vercel.sh/v1/chat/completions');const msg=JSON.parse(request.body).messages;assert.match(msg[0].content,/untrusted data/);const input=JSON.parse(msg[1].content);assert.equal(input.telegram_context[0].text,e.text);assert.equal(input.telegram_context.length,1);return {ok:true,json:async()=>({choices:[{message:{content:'Draft only'}}]})};};
 assert.equal((await call(body,{sdk:m.sdk,fetcher})).status,400);assert.equal(calls,0);
 const ok=await call({...body,memory_confirm:true},{sdk:m.sdk,fetcher});assert.equal(ok.status,200);assert.equal(ok.data.published,false);assert.equal(ok.data.memory_events_used,1);assert.equal(calls,1);
 const bad=await call({...body,memory_confirm:true,memory_items:[{update_id:2,revision:'0'.repeat(64)}]},{sdk:m.sdk,fetcher});assert.equal(bad.status,409);assert.equal(calls,1);
});

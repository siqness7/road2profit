'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeGovernance,PATH}=require('../lib/agent-governance.cjs');
const {adminMonitoring,logFailure}=require('../lib/agent-monitoring.cjs');
const {makeHandler}=require('../api/agent.js');
const channel='-1001234567890',prefix='telegram/events/v1/'+channel+'/',now=Date.now();
const env={TELEGRAM_CHANNEL_ID:channel,TELEGRAM_CHAT_ID:channel,BLOB_READ_WRITE_TOKEN:'mock-storage',AGENT_CONTROL_SECRET:'a'.repeat(32),TELEGRAM_ENABLE_SEND:'false',TELEGRAM_BOT_API:'123:fake',TELEGRAM_WEBHOOK_ENABLED:'true',TELEGRAM_WEBHOOK_SECRET:'s'.repeat(64),AGENT_ENABLE_MODEL:'true'};
function setup({external=false,brokenMemory=false,initial,stopDuringProbe=false}={}){
 let state=initial?JSON.stringify(initial):null,version=1,clock=now,writes=0;const calls=[];
 const event={version:1,chat_id:channel,update_id:1,event_type:'channel_post',message_id:7,date:1700000000,text:'PRIVATE EVENT CONTENT'};
 const sdk={get:async(path,o)=>{calls.push(['get',path]);if(path===PATH){if(state===null)return null;return {statusCode:200,stream:new Response(state).body,blob:{pathname:path,etag:'"'+version+'"'}};}assert.equal(path,prefix+'1.json');const t=JSON.stringify(event);return {statusCode:200,stream:new Response(t).body,blob:{pathname:path,size:Buffer.byteLength(t),uploadedAt:new Date(now-1000)}};},
 put:async(path,next,o)=>{assert.equal(path,PATH);assert.equal(o.access,'private');assert.equal(o.allowOverwrite,state!==null);if(state!==null)assert.equal(o.ifMatch,'"'+version+'"');state=next;version++;writes++;},
 list:async(o)=>{calls.push(['list',o.prefix]);assert.equal(o.prefix,prefix);if(brokenMemory)throw Error('secret upstream error');return {blobs:[{pathname:prefix+'1.json'}],hasMore:false};}};
 const g=makeGovernance({env,sdk,clock:()=>clock});
 const fetcher=async(url)=>{calls.push(['network',url.split('/').pop()]);assert.match(url,/getWebhookInfo$/);if(stopDuringProbe)await g.change({action:'governance_stop',confirm:true});return {ok:true,json:async()=>({ok:true,result:{url:external?'https://private.invalid/SECRET':'https://road2profit.vercel.app/api/telegram-webhook',pending_update_count:0,allowed_updates:['channel_post','edited_channel_post'],max_connections:1}})};};
 const call=body=>adminMonitoring({body,env,governance:g,fetcher,memorySdk:sdk});
 return {g,sdk,calls,call,state:()=>JSON.parse(state),writes:()=>writes,advance:n=>clock+=n};
}
const check={action:'monitoring_check',confirm:true},status={action:'monitoring_status'};
test('status is read-only and manual probe stores sanitized aggregates without AI or publication',async()=>{
 const x=setup();const a=await x.call(status);assert.equal(a.data.monitoring.latest,null);assert.equal(x.writes(),0);assert.equal(x.calls.filter(c=>c[0]==='network').length,0);
 const b=await x.call(check);assert.equal(b.status,200);assert.equal(b.data.monitoring.latest.memory,'ok');assert.equal(b.data.monitoring.latest.webhook,'managed');assert.equal(b.data.monitoring.latest.webhook_config_ok,true);assert.equal(b.data.monitoring.latest.scanned,1);assert.equal(x.writes(),1);
 assert.equal(JSON.stringify(b).includes('PRIVATE EVENT CONTENT'),false);assert.equal(JSON.stringify(x.state()).includes('PRIVATE EVENT CONTENT'),false);assert.equal(JSON.stringify(b).includes(env.TELEGRAM_WEBHOOK_SECRET),false);assert.equal((await x.g.status()).used,0);assert.deepEqual(x.calls.filter(c=>c[0]==='network').map(c=>c[1]),['getWebhookInfo']);
});
test('unhealthy probes are categorized with no raw messages or foreign webhook URL',async()=>{
 const x=setup({external:true,brokenMemory:true});const r=await x.call(check);assert.equal(r.status,200);const m=r.data.monitoring;assert.ok(m.alerts.some(a=>a.code==='external_webhook'&&a.severity==='critical'));assert.ok(m.incidents.some(a=>a.code==='memory_read_error'));assert.equal(JSON.stringify(r).includes('SECRET'),false);assert.equal(JSON.stringify(r).includes('secret upstream error'),false);
});
test('stop blocks probes and cost writes but status remains accessible',async()=>{
 const x=setup();await x.g.change({action:'governance_stop',confirm:true});const before=x.writes();assert.equal((await x.call(check)).status,403);assert.equal((await x.call({action:'monitoring_cost',confirm:true,spent_usd:1,limit_usd:5})).status,403);assert.equal((await x.call(status)).status,200);assert.equal(x.writes(),before);assert.equal(x.calls.filter(c=>c[0]==='network').length,0);
 const y=setup({stopDuringProbe:true});const r=await y.call(check);assert.equal(r.status,403);assert.equal(y.state().monitoring.history.length,0);
});
test('memory permission blocks all content reads while independent webhook diagnostic remains available',async()=>{
 const x=setup();await x.g.change({action:'governance_settings',confirm:true,mode:0,monthly_limit:100,permissions:{draft:true,memory:false,webhook_register:true}});const r=await x.call(check);assert.equal(r.status,200);assert.equal(r.data.monitoring.latest.memory,'blocked');assert.equal(x.calls.filter(c=>c[0]==='list').length,0);
});
test('cost is explicit manual snapshot, stale after 24 hours, does not alter governance or provider limit',async()=>{
 const x=setup();assert.equal((await x.call({action:'monitoring_cost',spent_usd:4,limit_usd:5})).status,400);assert.equal((await x.call({action:'monitoring_cost',confirm:true,spent_usd:-1,limit_usd:5})).status,400);
 const r=await x.call({action:'monitoring_cost',confirm:true,spent_usd:4,limit_usd:5});assert.equal(r.status,200);assert.equal(r.data.monitoring.cost.source,'manual_provider_snapshot');assert.ok(r.data.monitoring.alerts.some(a=>a.code==='cost_limit_near'));assert.equal((await x.g.status()).monthly_limit,100);assert.equal((await x.g.status()).used,0);
 x.advance(86400001);assert.ok((await x.call(status)).data.monitoring.cost.stale);assert.equal(x.calls.filter(c=>c[0]==='network').length,0);
});
test('legacy history remains intact and only new completed tasks provide performance measurements',async()=>{
 const old={version:1,mode:0,stopped:false,permissions:{draft:true,memory:true,webhook_register:true},monthly_limit:100,month:new Date(now).toISOString().slice(0,7),used:2,approval:null,audit:[{at:now-10000,action:'resume'}],scheduler:{enabled:false,intervals:{observe:60,diagnostics:1440},last:{observe:now-5000,diagnostics:null},cursor:null,seen:[],lease:null,history:[{at:now-5000,task:'observe',source:'manual',status:'ok',new_events:2,duplicates:0,unreadable:0,diagnostic:null}]}};
 const x=setup({initial:old});const before=await x.call(status);assert.equal(before.data.monitoring.scheduler.measured,0);assert.equal(before.data.monitoring.governance.used,2);assert.equal(x.writes(),0);
 await x.call(check);assert.deepEqual(x.state().scheduler,old.scheduler);assert.deepEqual(x.state().audit,old.audit);
 const lease=await x.g.schedulerClaim('manual','observe');x.advance(123);await x.g.schedulerFinish(lease,{items:[],unreadable:0,next_cursor:null});
 const m=(await x.call(status)).data.monitoring;assert.equal(m.scheduler.total,2);assert.equal(m.scheduler.measured,1);assert.equal(m.scheduler.average_ms,123);
});
test('monitoring routes require credentials and explicit confirmation; runtime logs redact arbitrary data',async()=>{
 const x=setup();async function invoke(auth,body){const out={};const res={setHeader(){},status(n){out.status=n;return this;},json(data){out.data=data;return this;}};await makeHandler({env,governance:x.g,memorySdk:x.sdk})({method:'POST',headers:{authorization:auth},body},res);return out;}
 const r=await invoke('wrong',{action:'monitoring_status'});assert.equal(r.status,401);assert.equal(x.calls.length,0);
 assert.equal((await invoke('Bearer '+env.AGENT_CONTROL_SECRET,{action:'monitoring_check'})).status,400);assert.equal(x.calls.length,0);
 const logs=[];logFailure(503,'secret token','private action',(...args)=>logs.push(args));assert.deepEqual(logs,[['road2profit_monitoring',{status:503,code:'unclassified',action:'unknown'}]]);
});

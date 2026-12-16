'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeGovernance,PATH}=require('../lib/agent-governance.cjs');
const {runScheduler,adminScheduler}=require('../lib/agent-scheduler.cjs');
const {makeHandler}=require('../api/scheduler-tick.js');
const {makeHandler:agentHandler}=require('../api/agent.js');
const channel='-1001234567890',prefix='telegram/events/v1/'+channel+'/',now=Date.now();
const env={TELEGRAM_CHANNEL_ID:channel,TELEGRAM_CHAT_ID:channel,BLOB_READ_WRITE_TOKEN:'mock-storage',AGENT_CONTROL_SECRET:'a'.repeat(32),TELEGRAM_ENABLE_SEND:'false',TELEGRAM_BOT_API:'123:fake',AGENT_ENABLE_MODEL:'true'};
function setup(extra={}){
 let state=null,version=0,clock=now;const calls=[];const config={...env,...extra};
 const events=[{version:1,chat_id:channel,update_id:1,event_type:'channel_post',message_id:7,date:1700000000,text:'secret event body'},{version:1,chat_id:channel,update_id:2,event_type:'edited_channel_post',message_id:7,date:1700000000,edit_date:1700000010,text:'edited'}];
 const sdk={get:async(path,o)=>{calls.push(['get',path]);if(path===PATH){if(!state)return null;return {statusCode:200,stream:new Response(state).body,blob:{pathname:path,size:Buffer.byteLength(state),etag:String(version)}};}const e=events.find(e=>path===prefix+e.update_id+'.json');if(!e)return null;const t=JSON.stringify(e);return {statusCode:200,stream:new Response(t).body,blob:{pathname:path,size:Buffer.byteLength(t),uploadedAt:new Date(now-1000)}};},
 put:async(path,next,o)=>{calls.push(['put',path]);assert.equal(path,PATH);assert.equal(o.access,'private');if(state!==null&&(!o.allowOverwrite||o.ifMatch!==String(version)))throw Error('conflict');if(state===null&&o.allowOverwrite)throw Error('conflict');state=next;version++;return {etag:String(version)};},
 list:async(o)=>{calls.push(['list',o.prefix]);assert.equal(o.prefix,prefix);return {blobs:events.map(e=>({pathname:prefix+e.update_id+'.json'})),hasMore:false};}};
 const g=makeGovernance({env:config,sdk,clock:()=>clock});
 const fetcher=async(url)=>{calls.push(['network',url.split('/').pop()]);assert.match(url,/getWebhookInfo$/);return {ok:true,json:async()=>({ok:true,result:{url:'https://road2profit.vercel.app/api/telegram-webhook',pending_update_count:0}})};};
 return {g,sdk,calls,config,state:()=>state,advance:n=>clock+=n,run:(task,source='manual')=>runScheduler({governance:g,env:config,source,task,fetcher,memorySdk:sdk})};
}
const settings=(mode=0,memory=true)=>({action:'governance_settings',confirm:true,mode,monthly_limit:0,permissions:{draft:true,memory,webhook_register:true}});
const plan=(enabled=false)=>({action:'scheduler_settings',confirm:true,enabled,intervals:{observe:60,diagnostics:1440}});
test('manual default, schedule inactive, settings persist without activating external trigger',async()=>{
 const x=setup();const s=await x.g.schedulerStatus();assert.equal(s.enabled,false);assert.equal(s.effective,false);assert.equal(s.mode,0);
 await x.g.schedulerSettings(plan());await assert.rejects(x.g.schedulerSettings(plan(true)),/scheduler_disabled/);
 await assert.rejects(x.run(undefined,'scheduled'),/scheduler_disabled/);
});
test('manual observe deduplicates events durably without copying content or charging AI budget',async()=>{
 const x=setup();await x.g.change(settings());const a=await x.run('observe');assert.equal(a.run.new_events,2);assert.equal(a.run.duplicates,0);
 const b=await x.run('observe');assert.equal(b.run.new_events,0);assert.equal(b.run.duplicates,2);
 const s=await x.g.schedulerStatus();assert.equal(s.seen_count,2);assert.equal(s.history.length,2);assert.equal((await x.g.status()).used,0);assert.equal(x.state().includes('secret event body'),false);assert.equal(x.calls.filter(c=>c[0]==='network').length,0);
});
test('diagnostic is read only and reports webhook, storage and model configuration without model request',async()=>{
 const x=setup();const r=await x.run('diagnostics');assert.equal(r.run.status,'ok');assert.equal(r.run.diagnostic.webhook,'managed');assert.equal(r.run.diagnostic.storage,true);assert.equal(r.run.diagnostic.model_configured,true);assert.deepEqual(x.calls.filter(c=>c[0]==='network').map(c=>c[1]),['getWebhookInfo']);
});
test('emergency stop, memory permission, publishing flag and CAS lease block work',async()=>{
 const x=setup();await x.g.change(settings(0,false));await assert.rejects(x.run('observe'),/scheduler_denied/);
 await x.g.change(settings());const results=await Promise.allSettled([x.g.schedulerClaim('manual','observe'),x.g.schedulerClaim('manual','observe')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const lease=results.find(r=>r.status==='fulfilled').value;
 await x.g.change({action:'governance_stop',confirm:true});await assert.rejects(x.run('diagnostics'),/scheduler_stopped/);await assert.rejects(x.g.schedulerFinish(lease,{error:true}),/scheduler_stopped/);
 await x.g.change({action:'governance_resume',confirm:true});assert.equal((await x.g.schedulerStatus()).enabled,false);assert.equal((await x.g.schedulerStatus()).history[0].status,'interrupted');
 await assert.rejects(setup({TELEGRAM_ENABLE_SEND:'true'}).run('observe'),/scheduler_publishing_not_disabled/);
});
test('scheduled mode requires independent arming, explicit saved plan and due time',async()=>{
 const x=setup({AGENT_SCHEDULER_ENABLED:'true',AGENT_OBSERVER_HISTORY_REVIEWED:'true',VERCEL_ENV:'production',CRON_SECRET:'c'.repeat(64)});await assert.rejects(x.g.schedulerSettings(plan(true)),/scheduler_disabled/);
 await x.g.change(settings(1));await x.g.resourceSnapshot({action:'resource_snapshot',confirm:true,simple:140,advanced:53});await x.g.schedulerSettings(plan(true));assert.equal((await x.g.schedulerStatus()).effective,true);
 assert.equal((await x.run(undefined,'scheduled')).run.task,'diagnostics');assert.equal((await x.run(undefined,'scheduled')).skipped,'not_due');x.advance(86400000);assert.equal((await x.run(undefined,'scheduled')).run.task,'diagnostics');
 await x.g.change(settings(0));assert.equal((await x.g.schedulerStatus()).enabled,false);await assert.rejects(x.run(undefined,'scheduled'),/scheduler_disabled/);
});
test('admin and clock endpoints enforce credentials and manual confirmation',async()=>{
 const x=setup();let calls=0;
 const r=await adminScheduler({body:{action:'scheduler_run',task:'observe'},env:x.config,governance:x.g});assert.equal(r.status,400);
 async function invoke(handler,method,auth,body){const out={};const res={setHeader(){},status(n){out.status=n;return this;},json(d){out.data=d;return this;}};await handler({method,headers:{authorization:auth},body},res);return out;}
 const g={schedulerStatus:async()=>{calls++;return {};}};
 assert.equal((await invoke(agentHandler({env:x.config,governance:g}),'POST','wrong',{action:'scheduler_status'})).status,401);assert.equal(calls,0);
 assert.equal((await invoke(makeHandler({env:x.config,governance:g}),'GET','wrong')).status,503);
 const armed={...x.config,AGENT_SCHEDULER_ENABLED:'true',AGENT_OBSERVER_HISTORY_REVIEWED:'true',VERCEL_ENV:'production',CRON_SECRET:'c'.repeat(64)};
 assert.equal((await invoke(makeHandler({env:armed,governance:g}),'GET','wrong')).status,401);
 assert.equal((await invoke(makeHandler({env:armed,governance:g}),'POST','Bearer '+armed.CRON_SECRET)).status,405);assert.equal(calls,0);
});
test('expired lease is interrupted and stale completion cannot overwrite newer work',async()=>{
 const x=setup();const a=await x.g.schedulerClaim('manual','observe');x.advance(121000);const b=await x.g.schedulerClaim('manual','diagnostics');assert.notEqual(a.id,b.id);await assert.rejects(x.g.schedulerFinish(a,{error:true}),/scheduler_interrupted/);await x.g.schedulerFinish(b,{error:true});assert.equal((await x.g.schedulerStatus()).history.length,2);
});

test('observer preparation persists preferred intervals without enabling or changing Manual',async()=>{
 const x=setup();await x.g.change(settings());const prior=await x.g.status();
 const r=await adminScheduler({body:{action:'observer_prepare',confirm:true},env:x.config,governance:x.g});
 assert.equal(r.status,200);assert.deepEqual(r.data.scheduler.intervals,{observe:15,diagnostics:360});assert.equal(r.data.scheduler.enabled,false);assert.equal(r.data.scheduler.mode,0);assert.equal((await x.g.status()).monthly_limit,prior.monthly_limit);
 assert.equal((await adminScheduler({body:{action:'observer_prepare'},env:x.config,governance:x.g})).status,400);
});
test('observer production gates block missing review, preview, reused key, and modes 2–3',async()=>{
 const arm={AGENT_SCHEDULER_ENABLED:'true',AGENT_OBSERVER_HISTORY_REVIEWED:'true',VERCEL_ENV:'production',CRON_SECRET:'c'.repeat(64)};
 for(const missing of [{AGENT_OBSERVER_HISTORY_REVIEWED:undefined},{VERCEL_ENV:'preview'},{CRON_SECRET:env.AGENT_CONTROL_SECRET}]){
  const x=setup({...arm,...missing});await x.g.change(settings(1));await assert.rejects(x.g.schedulerSettings(plan(true)),/scheduler_disabled/);
 }
 for(const mode of [2,3]){const x=setup(arm);await x.g.change(settings(mode));await assert.rejects(x.g.schedulerSettings(plan(true)),/scheduler_disabled/);}
});
test('one authorized due tick shares a memory scan and atomically records health without AI',async()=>{
 const x=setup({AGENT_SCHEDULER_ENABLED:'true',AGENT_OBSERVER_HISTORY_REVIEWED:'true',VERCEL_ENV:'production',CRON_SECRET:'c'.repeat(64)});
 await x.g.change(settings(1));await x.g.resourceSnapshot({action:'resource_snapshot',confirm:true,simple:140,advanced:53});await x.g.schedulerSettings({action:'scheduler_settings',confirm:true,enabled:true,intervals:{observe:15,diagnostics:360}});
 const fetcher=async url=>{assert.match(url,/getWebhookInfo$/);return {ok:true,json:async()=>({ok:true,result:{url:'https://road2profit.vercel.app/api/telegram-webhook',pending_update_count:0,allowed_updates:['channel_post','edited_channel_post'],max_connections:1}})};};
 const h=makeHandler({env:x.config,governance:x.g,memorySdk:x.sdk,fetcher});
 async function invoke(){const out={};await h({method:'GET',headers:{authorization:'Bearer '+x.config.CRON_SECRET}},{setHeader(){},status(n){out.status=n;return this;},json(data){out.data=data;return this;}});return out;}
 const a=await invoke();assert.equal(a.status,200);assert.deepEqual(a.data.runs.map(r=>r.task),['diagnostics']);assert.equal((await x.g.schedulerStatus()).seen_count,2);assert.equal(x.calls.filter(c=>c[0]==='list').length,1);
 const m=await x.g.monitoringStatus();assert.equal(m.history.length,1);assert.equal(m.latest.memory,'ok');assert.equal(m.latest.webhook,'managed');assert.equal(m.governance.used,0);assert.equal(JSON.stringify(m).includes('secret event body'),false);
 const before=x.state(),count=x.calls.length;const b=await invoke();assert.equal(b.data.runs.length,0);assert.equal(x.state(),before);assert.deepEqual(x.calls.slice(count),[['get',PATH]]);
 await x.g.change({action:'governance_stop',confirm:true});const c=await invoke();assert.equal(c.data.skipped,'scheduler_stopped');assert.equal((await x.g.schedulerStatus()).enabled,false);
});
test('UTC interval slots avoid skipping tasks because of different dispatch jitter',()=>{
 const {fresh,due}=require('../lib/scheduler-state.cjs');
 const s=fresh(),t=Date.UTC(2026,11,16,12,14,59);s.last.observe=t;s.last.diagnostics=t;
 assert.equal(due(s,t+1000,'observe'),'observe');
 assert.equal(due(s,t+1000,'diagnostics'),null);
});

test('resource gate blocks activation without snapshot, and scheduled work after stale or high usage; manual still works',async()=>{
 const x=setup({AGENT_SCHEDULER_ENABLED:'true',AGENT_OBSERVER_HISTORY_REVIEWED:'true',VERCEL_ENV:'production',CRON_SECRET:'c'.repeat(64)});
 await x.g.change(settings(1));await assert.rejects(x.g.schedulerSettings(plan(true)),/resource_budget_blocked/);
 await x.g.resourceSnapshot({action:'resource_snapshot',confirm:true,simple:140,advanced:53});
 await assert.rejects(x.g.schedulerSettings({action:'scheduler_settings',confirm:true,enabled:true,intervals:{observe:15,diagnostics:15}}),/resource_budget_blocked/);
 await x.g.schedulerSettings(plan(true));x.advance(8*86400000);
 const before=x.calls.length;await assert.rejects(x.run(undefined,'scheduled'),/resource_budget_blocked/);assert.deepEqual(x.calls.slice(before),[['get',PATH]]);
 await x.g.resourceSnapshot({action:'resource_snapshot',confirm:true,simple:140,advanced:1498});
 await assert.rejects(x.run(undefined,'scheduled'),/resource_budget_blocked/);
 assert.equal((await x.run('observe')).run.status,'ok');assert.equal((await x.g.resourceStatus()).runs,0);
});
test('rolling model reserves 120 combined batches and rejects excess without resetting after provider refresh',()=>{
 const r=require('../lib/resource-state.cjs'),s=r.fresh(),t=Date.UTC(2026,11,1);
 for(let i=0;i<120;i++){const n=t+i*21600000;if(i%24===0)assert.ok(r.setSnapshot(s,{action:'resource_snapshot',confirm:true,simple:140,advanced:53},n));assert.ok(r.reserve(s,n));}
 const v=r.view(s,t+119*21600000);assert.equal(v.runs,120);assert.deepEqual(v.projected,{simple:6220,advanced:653});assert.equal(v.limit.advanced,1500);
 assert.ok(r.setSnapshot(s,{action:'resource_snapshot',confirm:true,simple:7400,advanced:53},t+119*21600000));assert.equal(r.reserve(s,t+119*21600000),false);
 assert.equal(r.view(s,t+119*21600000).runs,120);
 r.prune(s,t+61*86400000);assert.equal(s.days.length,0);
});
test('snapshot input is explicit and emergency stop blocks writing it',async()=>{
 const x=setup();const call=b=>adminScheduler({body:b,env:x.config,governance:x.g});
 assert.equal((await call({action:'resource_snapshot',simple:1,advanced:2})).status,400);
 assert.equal((await call({action:'resource_snapshot',confirm:true,simple:-1,advanced:2})).status,400);
 await x.g.change({action:'governance_stop',confirm:true});assert.equal((await call({action:'resource_snapshot',confirm:true,simple:1,advanced:2})).status,403);
 assert.equal((await call({action:'resource_status'})).status,200);
});

test('provider configuration uses one GET path timer at Hobby cadence, no legacy cron',()=>{
 const config=require('../vercel.json'),template=require('../docs/observer-schedules.vercel.json');
 assert.deepEqual(config,template);
 assert.equal(config.crons,undefined);
 assert.deepEqual(Object.keys(config.schedules),['road2profit-observer']);
 assert.deepEqual(config.schedules['road2profit-observer'],{schedule:'*/15 * * * *',path:'/api/scheduler-tick',requestMethod:'GET'});
});
test('registered provider ticks with armed environment remain inert until explicit application opt-in',async()=>{
 const x=setup({AGENT_SCHEDULER_ENABLED:'true',AGENT_OBSERVER_HISTORY_REVIEWED:'true',VERCEL_ENV:'production',CRON_SECRET:'c'.repeat(64)});
 await x.g.change(settings());await x.g.resourceSnapshot({action:'resource_snapshot',confirm:true,simple:140,advanced:53});
 await x.g.observerPrepare({action:'observer_prepare',confirm:true});
 const handler=makeHandler({env:x.config,governance:x.g,memorySdk:x.sdk,fetcher:async()=>{throw Error('unexpected network');}});
 async function tick(){
  const out={},before=x.state(),count=x.calls.length;
  await handler({method:'GET',headers:{authorization:'Bearer '+x.config.CRON_SECRET}},{setHeader(){},status(n){out.status=n;return this;},json(data){out.data=data;return this;}});
  assert.equal(out.status,200);assert.equal(out.data.skipped,'scheduler_disabled');
  assert.equal(x.state(),before);assert.deepEqual(x.calls.slice(count),[['get',PATH]]);
 }
 await tick();await x.g.change(settings(1));await tick();
 assert.equal((await x.g.schedulerStatus()).enabled,false);assert.equal((await x.g.resourceStatus()).runs,0);
 assert.equal((await x.g.status()).used,0);
});

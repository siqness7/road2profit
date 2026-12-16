'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeGovernance,PATH,governanceError}=require('../lib/agent-governance.cjs');
const {adminScheduler}=require('../lib/agent-scheduler.cjs');
const {makeHandler}=require('../api/agent.js');
const now=Date.UTC(2026,11,16,19,49),env={BLOB_READ_WRITE_TOKEN:'mock-storage',AGENT_CONTROL_SECRET:'a'.repeat(32),TELEGRAM_ENABLE_SEND:'false'};
const legacy={version:1,mode:0,stopped:false,permissions:{draft:true,memory:true,webhook_register:true},monthly_limit:100,month:'2026-12',used:2,approval:null,audit:['stop','resume','draft_prepared','draft_reserved','draft_prepared','draft_reserved','settings'].map((action,i)=>({at:now-600000+i*1000,action}))};
function fixture(value=legacy,override={}){
 let state=JSON.stringify(value),writes=0,version=1;
 const sdk={get:async()=>({statusCode:200,stream:new Response(state).body,blob:{pathname:PATH,size:Buffer.byteLength(state),etag:String(version)},...override}),put:async(path,next,o)=>{assert.equal(path,PATH);assert.equal(o.ifMatch,String(version));assert.equal(o.access,'private');state=next;version++;writes++;}};
 return {g:makeGovernance({env,sdk,clock:()=>now}),writes:()=>writes,state:()=>JSON.parse(state)};
}
test('legacy persisted v0.5 state preserves audit budget permissions and stop through scheduler migration',async()=>{
 const x=fixture();assert.equal((await x.g.schedulerStatus()).enabled,false);assert.equal(x.writes(),0);
 await x.g.schedulerSettings({action:'scheduler_settings',confirm:true,enabled:false,intervals:{observe:60,diagnostics:1440}});
 const s=x.state();for(const k of Object.keys(legacy))assert.deepEqual(s[k],legacy[k]);assert.equal(s.scheduler.enabled,false);
 const y=fixture({...legacy,stopped:true,permissions:{...legacy.permissions,memory:false}});await assert.rejects(y.g.schedulerClaim('manual','observe'),/scheduler_stopped/);assert.equal(y.writes(),0);
});
test('unknown or damaged persisted state fails closed with safe stage and never resets',async()=>{
 for(const [fixtureValue,stage] of [[{...legacy,scheduler:null},'scheduler_schema'],[{...legacy,used:101},'governance_schema']]){
  const x=fixture(fixtureValue);const r=await adminScheduler({body:{action:'scheduler_status'},env,governance:x.g});assert.equal(r.status,503);assert.equal(r.data.stage,stage);assert.equal(x.writes(),0);
 }
 const x=fixture(legacy,{blob:{pathname:PATH,size:10}});const r=await adminScheduler({body:{action:'scheduler_status'},env,governance:x.g});assert.equal(r.data.stage,'etag');assert.equal(x.writes(),0);
});
test('read failure returns allowlisted diagnostic only to authenticated client',async()=>{
 let reads=0;
 const g=makeGovernance({env,sdk:{get:async()=>{reads++;throw Error('SECRET private url');}}});
 async function invoke(auth){const out={};const res={setHeader(){},status(n){out.status=n;return this;},json(data){out.data=data;return this;}};await makeHandler({env,governance:g})({method:'POST',headers:{authorization:auth},body:{action:'scheduler_status'}},res);return out;}
 assert.equal((await invoke('wrong')).status,401);assert.equal(reads,0);
 const r=await invoke('Bearer '+env.AGENT_CONTROL_SECRET);assert.deepEqual(r.data,{ok:false,error:'governance_unavailable',stage:'storage_read'});assert.equal(JSON.stringify(r).includes('SECRET'),false);
 assert.equal(governanceError({governanceCode:'governance_unavailable',governanceStage:'SECRET'}).stage,undefined);
});

test('valid legacy stream loads with missing, zero, string or inaccurate size metadata',async()=>{
 for(const size of [undefined,null,0,'1084',NaN,999999]){
  const x=fixture(legacy,{blob:{pathname:PATH,etag:'1',size}});
  const s=await x.g.schedulerStatus();assert.equal(s.enabled,false);assert.equal(x.writes(),0);
  await x.g.schedulerSettings({action:'scheduler_settings',confirm:true,enabled:false,intervals:{observe:60,diagnostics:1440}});
  const stored=x.state();for(const k of Object.keys(legacy))assert.deepEqual(stored[k],legacy[k]);
 }
});
test('actual empty or oversized stream rejected without writes regardless of metadata',async()=>{
 for(const body of ['',JSON.stringify({...legacy,padding:'x'.repeat(262144)})]){
  const x=fixture(legacy,{blob:{pathname:PATH,etag:'1',size:1},stream:new Response(body).body});
  const r=await adminScheduler({body:{action:'scheduler_status'},env,governance:x.g});
  assert.equal(r.status,503);assert.equal(r.data.stage,'size');assert.equal(x.writes(),0);
 }
});
test('malformed content still fails closed with missing size metadata',async()=>{
 const x=fixture(legacy,{blob:{pathname:PATH,etag:'1'},stream:new Response('not json').body});
 const r=await adminScheduler({body:{action:'scheduler_status'},env,governance:x.g});
 assert.equal(r.status,503);assert.equal(r.data.stage,'json_parse');assert.equal(x.writes(),0);
});

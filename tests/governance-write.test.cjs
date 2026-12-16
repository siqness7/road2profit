'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeGovernance,PATH,governanceError}=require('../lib/agent-governance.cjs');
const now=Date.UTC(2026,11,16,20,0);
const env={BLOB_READ_WRITE_TOKEN:'mock',TELEGRAM_ENABLE_SEND:'false'};
const original={version:1,mode:0,stopped:false,permissions:{draft:true,memory:true,webhook_register:true},monthly_limit:100,month:'2026-12',used:2,approval:null,audit:[{at:now-1000,action:'draft_reserved'}]};
class Precondition extends Error{}
function setup({weak=false,failure,concurrentStop=false}={}){
 let state=JSON.stringify(original),version=1,reads=0,writes=0;
 const sdk={BlobPreconditionFailedError:Precondition,
 get:async(path,o)=>{assert.equal(path,PATH);assert.equal(o.useCache,false);assert.equal(o.headers['Accept-Encoding'],'identity');reads++;return {statusCode:200,stream:new Response(state).body,blob:{pathname:PATH,etag:weak?'W/"'+version+'"':'"'+version+'"'}};},
 put:async(path,next,o)=>{writes++;assert.equal(o.ifMatch,'"'+version+'"');assert.equal(o.allowOverwrite,true);assert.equal(o.access,'private');
 if(writes===1&&failure==='precondition'){version++;if(concurrentStop)state=JSON.stringify({...original,stopped:true});throw new Precondition('private diagnostic');}
 if(writes===1&&failure==='ambiguous'){state=next;version++;throw Error('private diagnostic');}
 state=next;version++;}};
 return {g:makeGovernance({env,sdk,clock:()=>now}),state:()=>JSON.parse(state),reads:()=>reads,writes:()=>writes};
}
test('scheduler retries a confirmed conditional rejection once with fresh state',async()=>{
 const x=setup({failure:'precondition'});const lease=await x.g.schedulerClaim('manual','observe');assert.equal(x.writes(),2);assert.equal(x.reads(),2);
 assert.equal(x.state().scheduler.lease.id,lease.id);assert.equal(x.state().used,2);assert.deepEqual(x.state().audit,original.audit);
});
test('retry rechecks emergency stop before any further write',async()=>{
 const x=setup({failure:'precondition',concurrentStop:true});await assert.rejects(x.g.schedulerClaim('manual','observe'),/scheduler_stopped/);assert.equal(x.writes(),1);assert.equal(x.state().stopped,true);
});
test('ambiguous successful write is not replayed and exposes only safe stage',async()=>{
 const x=setup({failure:'ambiguous'});await assert.rejects(x.g.schedulerClaim('manual','observe'),e=>{assert.deepEqual(governanceError(e),{status:409,error:'governance_conflict',stage:'write_unconfirmed'});return true;});
 assert.equal(x.writes(),1);assert.ok(x.state().scheduler.lease);await assert.rejects(x.g.schedulerClaim('manual','observe'),/scheduler_busy/);assert.equal(x.writes(),1);
});
test('weak etag can be read but never used for conditional writes',async()=>{
 const x=setup({weak:true});assert.equal((await x.g.status()).used,2);await assert.rejects(x.g.schedulerClaim('manual','observe'),e=>governanceError(e).stage==='weak_etag');assert.equal(x.writes(),0);
});
test('governance settings are not silently replayed after confirmed conflict',async()=>{
 const x=setup({failure:'precondition'});await assert.rejects(x.g.change({action:'governance_stop',confirm:true}),e=>governanceError(e).stage==='write_precondition');assert.equal(x.writes(),1);
});

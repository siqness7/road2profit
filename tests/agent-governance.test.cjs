'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeGovernance,PATH}=require('../lib/agent-governance.cjs');
const {makeHandler}=require('../api/agent.js');
const env={BLOB_READ_WRITE_TOKEN:'mock-storage',AGENT_CONTROL_SECRET:'a'.repeat(32),AGENT_ENABLE_MODEL:'true',VERCEL_OIDC_TOKEN:'mock-oidc'};
const payload={language:'cs',topic:'technical_update',facts:['Test']};
function mock(){
 let value=null,version=0;const calls=[];
 return {calls,sdk:{get:async(path,o)=>{calls.push(['get',path,o]);if(value===null)return null;return {statusCode:200,stream:new Response(value).body,blob:{pathname:PATH,size:Buffer.byteLength(value),etag:String(version)}};},
 put:async(path,next,o)=>{calls.push(['put',path,o]);assert.equal(path,PATH);assert.equal(o.access,'private');if(value!==null&&(!o.allowOverwrite||o.ifMatch!==String(version)))throw Error('conflict');if(value===null&&o.allowOverwrite)throw Error('conflict');value=next;version++;return {etag:String(version)};}}};
}
function setup(){const m=mock();let now=Date.UTC(2026,11,16);const g=makeGovernance({env,sdk:m.sdk,clock:()=>now});return {...m,g,advance:n=>{now+=n;}};}
const settings=(mode=0,limit=100,permissions={draft:true,memory:true,webhook_register:true})=>({action:'governance_settings',confirm:true,mode,monthly_limit:limit,permissions});
test('default manual, immutable no-publishing, mode and permission settings require confirmation',async()=>{
 const {g,calls}=setup();const s=await g.status();assert.equal(s.mode,0);assert.equal(s.automation_active,false);assert.equal(s.publishing,false);assert.equal(calls.length,1);
 await assert.rejects(g.change({...settings(),confirm:false}));await assert.rejects(g.change({...settings(),publishing:true}));
 const x=await g.change(settings(3,10,{draft:false,memory:true,webhook_register:true}));assert.equal(x.mode,3);assert.equal(x.automation_active,false);await assert.rejects(g.prepare(payload),/governance_denied/);
});
test('approval binds payload, is single use, expires, and budget counts reserved attempts',async()=>{
 const {g,advance}=setup();await g.change(settings(0,1));const a=await g.prepare(payload);
 await assert.rejects(g.reserve({...payload,facts:['changed'],approval_id:a.approval_id}),/governance_approval_invalid/);
 await g.reserve({...payload,approval_id:a.approval_id});assert.equal((await g.status()).used,1);
 await assert.rejects(g.prepare(payload),/governance_budget_exhausted/);
 await g.change(settings(0,2));await assert.rejects(g.reserve({...payload,approval_id:a.approval_id}),/governance_approval_invalid/);
 const b=await g.prepare(payload);advance(6*60000);await assert.rejects(g.reserve({...payload,approval_id:b.approval_id}),/governance_approval_invalid/);
 advance(32*86400000);assert.equal((await g.status()).used,0);
});
test('emergency stop invalidates approval, blocks new work, allows deactivation; resume manual',async()=>{
 const {g}=setup();await g.change(settings(2));const a=await g.prepare(payload);await g.change({action:'governance_stop',confirm:true});
 await assert.rejects(g.reserve({...payload,approval_id:a.approval_id}),/governance_stopped/);await assert.rejects(g.checkMemory(),/governance_stopped/);await assert.rejects(g.authorizeWebhook('webhook_register'),/governance_stopped/);
 await g.authorizeWebhook('webhook_unregister');const s=await g.change({action:'governance_resume',confirm:true});assert.equal(s.mode,0);assert.equal(s.stopped,false);assert.equal(s.approval_pending,false);assert.ok(s.audit.some(a=>a.action==='stop'));
});
test('concurrent reservations cannot double spend and audit contains no inputs',async()=>{
 const {g}=setup();const a=await g.prepare(payload);const r=await Promise.allSettled([g.reserve({...payload,approval_id:a.approval_id}),g.reserve({...payload,approval_id:a.approval_id})]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);const s=await g.status();assert.equal(s.used,1);assert.equal(JSON.stringify(s.audit).includes('Test'),false);
});
test('storage failure blocks action before AI and no unauthenticated storage access',async()=>{
 let storageCalls=0,aiCalls=0;const bad=makeGovernance({env,sdk:{get:async()=>{storageCalls++;throw Error('private error');}}});
 async function invoke(body,auth='Bearer '+env.AGENT_CONTROL_SECRET,g=bad){const out={};const res={setHeader(){},status(n){out.status=n;return this;},json(d){out.data=d;return this;}};await makeHandler({env,governance:g,fetcher:async()=>{aiCalls++;return {ok:true,json:async()=>({choices:[{message:{content:'draft'}}]})};}})({method:'POST',headers:{authorization:auth},body},res);return out;}
 assert.equal((await invoke({action:'governance_status'},'wrong')).status,401);assert.equal(storageCalls,0);
 assert.equal((await invoke({action:'draft_prepare',...payload})).status,503);assert.equal(aiCalls,0);
 const {g}=setup();const prep=await invoke({action:'draft_prepare',...payload},undefined,g);assert.equal(prep.status,200);assert.equal(aiCalls,0);
 const success=await invoke({action:'draft',...payload,approval_id:prep.data.approval_id},undefined,g);assert.equal(success.status,200);assert.equal(success.data.published,false);assert.equal(aiCalls,1);
 assert.equal((await invoke({action:'draft',...payload,approval_id:prep.data.approval_id},undefined,g)).status,409);assert.equal(aiCalls,1);
});

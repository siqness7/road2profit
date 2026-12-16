'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {checkStorage}=require('../lib/storage-check.cjs');
function fake({failRead=false,failDelete=false,failWrite=false,invalidTTL=false}={}){
 let path,body;const calls=[];
 return {calls,sdk:{put:async(p,b,o)=>{path=p;body=b;calls.push(['put',p,o]);if(failWrite)throw Error('private data');return {etag:'etag-test'};},head:async(p,o)=>{assert.equal(p,path);return {expiresAt:invalidTTL?null:new Date(Date.now()+86400000).toISOString()};},get:async(p,o)=>{assert.equal(p,path);assert.equal(o.access,'private');assert.equal(o.useCache,false);if(failRead)throw Error('private data');return {statusCode:200,stream:new Response(body).body};},del:async(p,o)=>{assert.equal(p,path);calls.push(['del',p,o]);if(failDelete)throw Error('private data');}}};
}
test('isolated private probe writes reads confirms TTL and cleans up',async()=>{const f=fake();const r=await checkStorage({BLOB_READ_WRITE_TOKEN:'mock'},f.sdk);assert.deepEqual(r,{configured:true,write:true,read:true,delete:true,ttl:true});assert.match(f.calls[0][1],/^diagnostics\/storage\/v1\/[a-f0-9-]+\.json$/);assert.equal(f.calls[0][2].ttlDays,1);assert.equal(f.calls[0][2].allowOverwrite,false);assert.equal(f.calls[1][2].ifMatch,'etag-test');});
test('missing credentials performs no operations',async()=>{const f=fake();const r=await checkStorage({},f.sdk);assert.equal(r.configured,false);assert.equal(f.calls.length,0);});
test('cleanup is attempted even after failure and partial results are accurate',async()=>{const a=fake({failRead:true});const r=await checkStorage({BLOB_READ_WRITE_TOKEN:'mock'},a.sdk);assert.equal(r.read,false);assert.equal(r.delete,true);const b=fake({failDelete:true,invalidTTL:true});const s=await checkStorage({BLOB_READ_WRITE_TOKEN:'mock'},b.sdk);assert.equal(s.delete,false);assert.equal(s.ttl,false);const c=fake({failWrite:true});const z=await checkStorage({BLOB_READ_WRITE_TOKEN:'mock'},c.sdk);assert.equal(z.write,false);assert.equal(c.calls[1][0],'del');});

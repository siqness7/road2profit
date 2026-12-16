'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const handler=require('../api/control-center.js');
function call(method='GET'){
 const result={headers:{}};
 const res={setHeader(k,v){result.headers[k]=v},status(n){result.status=n;return this;},send(body){result.body=body;return this;}};
 handler({method},res);return result;
}
test('serves a protected no-store admin shell with a fresh CSP nonce',()=>{
 const a=call(),b=call();
 assert.equal(a.status,200);assert.equal(a.headers['X-Frame-Options'],'DENY');
 assert.match(a.headers['Cache-Control'],/no-store/);
 assert.match(a.headers['Content-Security-Policy'],/frame-ancestors 'none'/);
 assert.notEqual(a.headers['Content-Security-Policy'],b.headers['Content-Security-Policy']);
 const nonce=a.headers['Content-Security-Policy'].match(/script-src 'nonce-([^']+)'/)[1];
 assert.ok(a.body.includes('script nonce="'+nonce+'"'));
});
test('client script parses and has no persistent storage or publishing calls',()=>{
 const {body}=call();
 const script=body.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
 assert.doesNotThrow(()=>new vm.Script(script));
 assert.doesNotMatch(script,/localStorage|sessionStorage|document\.cookie|innerHTML|sendMessage|setWebhook/);
 assert.match(script,/fetch\('\/api\/agent'/);
 assert.match(body,/type="password"/);assert.match(body,/id="workspace" hidden/);
});
test('rejects non-GET',()=>{assert.equal(call('POST').status,405);});

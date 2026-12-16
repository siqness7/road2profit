const test = require('node:test');
const assert = require('node:assert/strict');
const { makeHandler } = require('../api/telegram.cjs');
const key = 'x'.repeat(32);
const env = { TELEGRAM_CONTROL_SECRET: key, TELEGRAM_BOT_API: '123:fake', TELEGRAM_CHAT_ID: '@examplechannel' };
async function call(body, options = {}) {
  const calls = [];
  const handler = makeHandler({ env: { ...env, ...options.env }, fetcher: async (url, opts) => {
    const method = url.split('/').pop();
    calls.push({ method, args: JSON.parse(opts.body) });
    const data = { getMe: {id: 42, username:'examplebot'}, getChat: {id: -100123, type:'channel', username:'examplechannel'}, getChatMember:{status:'administrator',can_post_messages:true}, getWebhookInfo:{url:'https://existing.example',pending_update_count:2}, sendMessage:{message_id:7,chat:{id:-100123}} };
    if (options.fail) throw new Error('secret URL');
    return {ok:true,json:async()=>({ok:true,result:data[method]})};
  }});
  const result = {};
  const res = {setHeader(){},status(n){result.status=n;return this;},json(data){result.data=data;return this;}};
  await handler({method:options.method || 'POST', headers:{authorization:options.auth ?? 'Bearer '+key},body},res);
  return {...result,calls};
}
test('unauthorized does not contact Telegram', async()=>{const r=await call({action:'status'},{auth:'wrong'});assert.equal(r.status,401);assert.equal(r.calls.length,0);});
test('status checks channel, permissions and existing webhook',async()=>{const r=await call({action:'status'});assert.equal(r.status,200);assert.equal(r.data.webhook_configured,true);assert.equal(r.data.can_post,true);assert.equal(r.calls.length,4);assert.equal(JSON.stringify(r.data).includes('existing.example'),false);});
test('send disabled by default',async()=>{const r=await call({action:'send',text:'test'});assert.equal(r.status,403);assert.equal(r.calls.length,0);});
test('enabled send targets configured channel, not caller destination',async()=>{const r=await call({action:'send',text:'test',chat_id:'@other'},{env:{TELEGRAM_ENABLE_SEND:'true'}});assert.equal(r.status,200);assert.equal(r.calls[1].args.chat_id,-100123);});
test('rejects invalid action, text and HTTP method',async()=>{assert.equal((await call({action:'delete'})).status,400);assert.equal((await call({action:'send',text:''})).status,400);assert.equal((await call({action:'status'},{method:'GET'})).status,405);});
test('network errors are redacted',async()=>{const r=await call({action:'status'},{fail:true});assert.equal(r.status,502);assert.equal(JSON.stringify(r.data).includes('secret URL'),false);});

'use strict';
const { timingSafeEqual } = require('node:crypto');

function validSecret(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{32,256}$/.test(value);
}
function authenticated(value, expected) {
  if (!validSecret(value) || !validSecret(expected)) return false;
  const a=Buffer.from(value), b=Buffer.from(expected);
  return a.length===b.length && timingSafeEqual(a,b);
}
function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function positiveInt(value) { return Number.isSafeInteger(value) && value>0; }
function parseEvent(update, channelId) {
  if (!plainObject(update) || !Number.isSafeInteger(update.update_id) || update.update_id<0) throw new Error('invalid_update');
  const types=['channel_post','edited_channel_post'].filter(key=>Object.hasOwn(update,key));
  if (types.length===0) return null;
  if (types.length!==1) throw new Error('invalid_update');
  const type=types[0], msg=update[type];
  if (!plainObject(msg)||!plainObject(msg.chat)) throw new Error('invalid_update');
  if (msg.chat.type!=='channel'||String(msg.chat.id)!==channelId) return null;
  if (!positiveInt(msg.message_id)||!positiveInt(msg.date)) throw new Error('invalid_update');
  if (type==='edited_channel_post'&&!positiveInt(msg.edit_date)) throw new Error('invalid_update');
  // Keep only channel content and identifiers. Never store sender profiles, attachments, or raw payloads.
  return {
    version:1, update_id:update.update_id, event_type:type, chat_id:channelId,
    message_id:msg.message_id, date:msg.date,
    ...(type==='edited_channel_post'?{edit_date:msg.edit_date}:{}),
    text:typeof msg.text==='string'?msg.text.slice(0,4096):typeof msg.caption==='string'?msg.caption.slice(0,4096):'',
  };
}
async function storeEvent(event,env,sdk) {
  const blob=sdk||await import('@vercel/blob');
  const token=env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error('storage_not_configured');
  const path='telegram/events/v1/'+event.chat_id+'/'+event.update_id+'.json';
  const content=JSON.stringify(event);
  try {
    await blob.put(path,content,{token,access:'private',addRandomSuffix:false,allowOverwrite:false,contentType:'application/json',ttlDays:30,abortSignal:AbortSignal.timeout(8000)});
    return 'stored';
  } catch {
    // A prior successful write (including a response lost in transit) must not create another record.
    const existing=await blob.get(path,{token,access:'private',useCache:false,abortSignal:AbortSignal.timeout(8000)});
    if (!existing||existing.statusCode!==200||!existing.stream) throw new Error('storage_write_failed');
    const old=await new Response(existing.stream).text();
    if (old!==content) throw new Error('storage_conflict');
    return 'duplicate';
  }
}
function makeHandler({env=process.env,save=storeEvent}={}) {
  return async function handler(req,res) {
    res.setHeader('Cache-Control','no-store');
    if (req.method!=='POST') {res.setHeader('Allow','POST');return res.status(405).json({ok:false,error:'method_not_allowed'});}
    if (env.TELEGRAM_WEBHOOK_ENABLED!=='true') return res.status(503).json({ok:false,error:'webhook_disabled'});
    if (!authenticated(req.headers['x-telegram-bot-api-secret-token'],env.TELEGRAM_WEBHOOK_SECRET)) return res.status(401).json({ok:false,error:'unauthorized'});
    const channelId=env.TELEGRAM_CHANNEL_ID;
    if (typeof channelId!=='string'||!/^-[1-9][0-9]{5,19}$/.test(channelId)||!env.BLOB_READ_WRITE_TOKEN) return res.status(503).json({ok:false,error:'storage_or_channel_not_configured'});
    let event;
    try {
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) throw new Error('invalid_type');
      const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body);
      if (typeof raw!=='string'||Buffer.byteLength(raw)>131072) throw new Error('invalid_size');
      event=parseEvent(JSON.parse(raw),channelId);
    } catch {return res.status(400).json({ok:false,error:'invalid_update'});}
    if (!event) return res.status(200).json({ok:true,ignored:true});
    try {
      const result=await save(event,env);
      if (result!=='stored'&&result!=='duplicate') throw new Error('invalid_store_result');
      return res.status(200).json({ok:true,duplicate:result==='duplicate'});
    } catch {
      console.warn('Telegram event storage failed');
      // Non-2xx instructs Telegram to retry rather than acknowledge data we did not store.
      return res.status(503).json({ok:false,error:'storage_unavailable'});
    }
  };
}
module.exports=makeHandler();
module.exports.makeHandler=makeHandler;
module.exports.storeEvent=storeEvent;

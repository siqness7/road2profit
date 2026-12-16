'use strict';
const {createHash}=require('node:crypto');
const PAGE_SIZE=10, MAX_BYTES=32768, RETENTION_MS=30*86400000;
const TYPES=['channel_post','edited_channel_post'];
const idOk=n=>Number.isSafeInteger(n)&&n>=0;
const timeOk=n=>Number.isSafeInteger(n)&&n>0&&n<=253402300799;
const digest=e=>createHash('sha256').update(JSON.stringify(e)).digest('hex');
const issue=code=>Object.assign(new Error(code),{memoryCode:code});
function scope(env){
 const channel=env.TELEGRAM_CHANNEL_ID,token=env.BLOB_READ_WRITE_TOKEN;
 if(typeof channel!=='string'||!/^-[1-9][0-9]{5,19}$/.test(channel)||channel!==env.TELEGRAM_CHAT_ID||typeof token!=='string'||!token)throw issue('memory_not_configured');
 return {channel,token,prefix:'telegram/events/v1/'+channel+'/'};
}
function options(token){return {token,abortSignal:AbortSignal.timeout(6000)};}
function record(value,channel,id){
 if(!value||value.version!==1||value.chat_id!==channel||value.update_id!==id||!TYPES.includes(value.event_type)||!idOk(value.message_id)||value.message_id===0||!timeOk(value.date)||typeof value.text!=='string'||value.text.length>4096||(value.event_type==='edited_channel_post'&&!timeOk(value.edit_date)))throw issue('memory_invalid_record');
 return {version:1,update_id:id,event_type:value.event_type,message_id:value.message_id,date:value.date,...(value.event_type==='edited_channel_post'?{edit_date:value.edit_date}:{}),text:value.text};
}
async function boundedText(stream){
 const reader=stream.getReader();const chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BYTES){await reader.cancel();throw issue('memory_invalid_record');}chunks.push(Buffer.from(value));}return Buffer.concat(chunks).toString('utf8');}
 finally{reader.releaseLock();}
}
async function load(id,config,sdk,now){
 if(!idOk(id))throw issue('invalid_memory_input');
 const path=config.prefix+id+'.json';
 const r=await sdk.get(path,{...options(config.token),access:'private',useCache:false});
 if(!r)return null;
 if(r.statusCode!==200||!r.stream||r.blob?.pathname!==path){await r.stream?.cancel();throw issue('memory_invalid_record');}
 const uploaded=Date.parse(r.blob.uploadedAt);
 if(!Number.isFinite(uploaded)||uploaded>now+300000||uploaded+RETENTION_MS<=now){await r.stream.cancel();return null;}
 if(!Number.isSafeInteger(r.blob.size)||r.blob.size<1||r.blob.size>MAX_BYTES){await r.stream.cancel();throw issue('memory_invalid_record');}
 let data;try{data=JSON.parse(await boundedText(r.stream));}catch{throw issue('memory_invalid_record');}
 const e=record(data,config.channel,id);
 return {...e,revision:digest(e),expires_at:new Date(uploaded+RETENTION_MS).toISOString()};
}
function validQuery(body){
 return Object.keys(body).every(k=>['action','query','type','cursor'].includes(k))&&(body.query===undefined||typeof body.query==='string'&&body.query.length<=120)&&(body.type===undefined||['all',...TYPES].includes(body.type))&&(body.cursor===undefined||typeof body.cursor==='string'&&body.cursor.length<=2048&&body.cursor.length>0);
}
async function listMemory({body,env,sdk,now=Date.now()}){
 if(!validQuery(body))throw issue('invalid_memory_input');
 const config=scope(env),blob=sdk||await import('@vercel/blob');
 const page=await blob.list({...options(config.token),prefix:config.prefix,limit:PAGE_SIZE,...(body.cursor?{cursor:body.cursor}:{})});
 if(!Array.isArray(page.blobs)||page.blobs.length>PAGE_SIZE)throw issue('memory_unavailable');
 const ids=page.blobs.map(b=>typeof b.pathname==='string'&&b.pathname.startsWith(config.prefix)?b.pathname.slice(config.prefix.length):'').filter(p=>/^(0|[1-9][0-9]{0,15})\.json$/.test(p)).map(p=>Number(p.slice(0,-5))).filter(idOk);
 const result=await Promise.allSettled([...new Set(ids)].map(id=>load(id,config,blob,now)));
 const valid=result.filter(x=>x.status==='fulfilled'&&x.value).map(x=>x.value);
 const failed=result.filter(x=>x.status==='rejected').length;
 const q=(body.query||'').trim().toLowerCase();
 const events=valid.filter(e=>(!body.type||body.type==='all'||e.event_type===body.type)&&(!q||e.text.toLowerCase().includes(q)||String(e.message_id)===q||String(e.update_id)===q)).sort((a,b)=>(b.edit_date||b.date)-(a.edit_date||a.date)||b.update_id-a.update_id);
 const next=page.hasMore&&typeof page.cursor==='string'&&page.cursor.length<=2048&&page.cursor.length>0?page.cursor:null;
 if(page.hasMore&&!next)throw issue('memory_unavailable');
 return {events,scanned:page.blobs.length,unreadable:failed,expired_or_missing:ids.length-valid.length-failed,has_more:!!next,next_cursor:next,retention_days:30,scope:'page'};
}
function validSelection(items){
 return Array.isArray(items)&&items.length>=1&&items.length<=3&&new Set(items.map(x=>x?.update_id)).size===items.length&&items.every(x=>x&&typeof x==='object'&&Object.keys(x).length===2&&idOk(x.update_id)&&typeof x.revision==='string'&&/^[a-f0-9]{64}$/.test(x.revision));
}
async function contextMemory({items,env,sdk,now=Date.now()}){
 if(!validSelection(items))throw issue('invalid_memory_input');
 const config=scope(env),blob=sdk||await import('@vercel/blob');
 const records=await Promise.all(items.map(async item=>{
  const e=await load(item.update_id,config,blob,now);
  if(!e||e.revision!==item.revision||!e.text.trim())throw issue('memory_event_unavailable');
  return e;
 }));
 // Do not silently truncate reviewed material or send identifiers/credentials to the model.
 if(records.reduce((n,e)=>n+e.text.length,0)>6000)throw issue('memory_context_too_large');
 return records.map(e=>({event_type:e.event_type,date:e.date,...(e.edit_date?{edit_date:e.edit_date}:{}),text:e.text}));
}
function memoryError(e){
 const known={invalid_memory_input:400,memory_not_configured:503,memory_event_unavailable:409,memory_context_too_large:400,memory_invalid_record:502,memory_unavailable:502};
 const code=Object.hasOwn(known,e?.memoryCode)?e.memoryCode:'memory_unavailable';
 return {status:known[code],error:code};
}
module.exports={listMemory,contextMemory,validSelection,memoryError};

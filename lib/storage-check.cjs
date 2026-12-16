'use strict';
const {randomUUID}=require('node:crypto');

async function checkStorage(env=process.env,sdk){
 const token=env.BLOB_READ_WRITE_TOKEN;
 const result={configured:!!token,write:false,read:false,delete:false,ttl:false};
 if(!token)return result;
 // No user-controlled path, content or URL. Only this invocation's isolated test object.
 const path='diagnostics/storage/v1/'+randomUUID()+'.json';
 const content=JSON.stringify({kind:'storage_probe',id:randomUUID()});
 let blob,uploaded;
 try{
   blob=sdk||await import('@vercel/blob');
   uploaded=await blob.put(path,content,{access:'private',token,addRandomSuffix:false,allowOverwrite:false,contentType:'application/json',ttlDays:1,abortSignal:AbortSignal.timeout(6000)});
   result.write=true;
   const metadata=await blob.head(path,{token,abortSignal:AbortSignal.timeout(5000)});
   const expires=Date.parse(metadata?.expiresAt);
   result.ttl=Number.isFinite(expires)&&expires>Date.now()&&expires<Date.now()+3*86400000;
   const retrieved=await blob.get(path,{access:'private',token,useCache:false,abortSignal:AbortSignal.timeout(6000)});
   if(retrieved?.statusCode===200&&retrieved.stream){
     result.read=(await new Response(retrieved.stream).text())===content;
   }
 }catch{console.warn('Storage diagnostic operation failed');}
 finally{
   // If a write response was lost, check/delete only the unpredictable test pathname.
   if(blob){
     try{
       await blob.del(path,{token,...(uploaded?.etag?{ifMatch:uploaded.etag}:{}),abortSignal:AbortSignal.timeout(6000)});
       result.delete=true;
     }catch{console.warn('Storage diagnostic cleanup failed; test TTL is one day');}
   }
 }
 return result;
}
module.exports={checkStorage};

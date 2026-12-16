'use strict';
const {timingSafeEqual}=require('node:crypto');
const {makeGovernance}=require('../lib/agent-governance.cjs');
const {runTick,fail,armed}=require('../lib/agent-scheduler.cjs');
const {logFailure}=require('../lib/agent-monitoring.cjs');
function makeHandler({env=process.env,governance=makeGovernance({env}),fetcher=globalThis.fetch,memorySdk}={}){
 return async function(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({ok:false,error:'method_not_allowed'});}
  if(!armed(env))return res.status(503).json({ok:false,error:'scheduler_disabled'});
  const header=req.headers.authorization;
  const a=Buffer.from(typeof header==='string'?header:''),b=Buffer.from('Bearer '+env.CRON_SECRET);
  if(a.length!==b.length||!timingSafeEqual(a,b)){logFailure(401,'unauthorized','scheduler_tick');return res.status(401).json({ok:false,error:'unauthorized'});}
  try{const r=await runTick({governance,env,fetcher,memorySdk});return res.status(200).json({ok:true,...r});}
  catch(e){const x=fail(e);if(['scheduler_disabled','scheduler_stopped','scheduler_busy','scheduler_interrupted','resource_budget_blocked'].includes(x.error))return res.status(200).json({ok:true,skipped:x.error});logFailure(x.status,x.error,'scheduler_tick');return res.status(x.status).json({ok:false,error:x.error});}
 };
}
module.exports=makeHandler();
module.exports.makeHandler=makeHandler;

'use strict';
const { randomBytes } = require('node:crypto');

const styles = `
:root{color-scheme:dark;--bg:#111017;--panel:#1b1924;--line:#393341;--muted:#bbb3c4;--gold:#e7bc68;--text:#f7f3fa}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}
main{max-width:980px;margin:auto;padding:32px 20px}header{border-bottom:1px solid var(--line);padding-bottom:20px;margin-bottom:20px}
h1{font-size:clamp(25px,4vw,36px);margin:8px 0}h2{font-size:20px;margin:0 0 12px}p{margin:8px 0}small,.muted{color:var(--muted)}
.kicker{color:var(--gold);font-size:12px;letter-spacing:2px;font-weight:700}section{border:1px solid var(--line);border-radius:14px;background:var(--panel);padding:20px;margin:16px 0}
.columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.columns section{margin:0}
label{display:block;font-weight:600;margin:12px 0 6px}input,select,textarea{width:100%;padding:12px;border:1px solid #62596c;border-radius:8px;background:#14121b;color:var(--text);font:inherit}
textarea{min-height:120px;resize:vertical}button{font:inherit;font-weight:700;border-radius:8px;border:1px solid var(--gold);background:var(--gold);color:#17111b;padding:10px 14px;cursor:pointer}button.secondary{color:var(--text);background:transparent;border-color:#70667c}
button:disabled{opacity:.5;cursor:not-allowed}.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;min-height:54px;background:#14121b;border:1px solid var(--line);padding:12px;border-radius:8px;color:var(--text);font:14px/1.6 system-ui,sans-serif}
input[type=checkbox]{width:auto}[hidden]{display:none!important}.warning{border-left:3px solid var(--gold);padding-left:12px}.status{font-size:14px;color:var(--muted)}:focus-visible{outline:2px solid #fff;outline-offset:3px}
@media(max-width:680px){main{padding:18px 12px}.columns{grid-template-columns:1fr}section{padding:16px}}
`;
const script = `
'use strict';
const $=id=>document.getElementById(id);
let credential='',busy=false,connected=false,generation=0,controller=null;
function clearResults(){
  $('capabilities').textContent='Neověřeno.';
  $('telegram').textContent='Neověřeno.';
  $('storage').textContent='Neověřeno.';
  $('webhook-status').textContent='Neověřeno.';
  $('draft').value='';
  $('facts').value='';$('draft-status').textContent='Žádný návrh nebyl vytvořen.';
  $('review').checked=false;
  $('copy').disabled=true;
}
function updateButtons(){
  for(const id of ['verify','telegram-check','storage-check','generate','webhook-check','webhook-register','webhook-unregister'])$(id).disabled=busy||!credential||(id!=='verify'&&!connected);
  $('unlock').disabled=busy;
  $('copy').disabled=busy||!connected||!$('draft').value||!$('review').checked;
}
function lock(){
  generation++;if(controller)controller.abort();controller=null;
  credential='';connected=false;busy=false;$('secret').value='';$('workspace').hidden=true;
  $('auth-status').textContent='Uzamčeno. Zadej přístupový klíč.';clearResults();updateButtons();
}
async function request(payload){
  const token=credential, current=generation;
  if(!token||busy)return null;
  busy=true;updateButtons();controller=new AbortController();
  const timeout=setTimeout(()=>controller&&controller.abort(),30000);
  try{
    const response=await fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(payload),credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
    if(current!==generation)return null;
    let data;try{data=await response.json()}catch{throw new Error('Odpověď serveru není dostupná. Ověř přihlášení do Vercelu.')}
    if(!response.ok||!data.ok){
      const known={unauthorized:'Neplatný klíč nebo chybějící konfigurace prostředí.',model_disabled:'AI model je v tomto prostředí vypnutý.',gateway_not_configured:'AI Gateway není nakonfigurována.',telegram_not_configured:'Telegram není nakonfigurován.',telegram_request_failed:'Telegram API neodpovědělo úspěšně.',gateway_request_failed:'AI Gateway neodpověděla úspěšně. Ověř rozpočet, kredity a konfiguraci.',invalid_draft_input:'Zkontroluj vstupní údaje.',external_webhook_conflict:'Jiný webhook je registrován. Nebyl změněn.',webhook_confirmation_required:'Vyžaduje se výslovné potvrzení.',webhook_not_configured:'Konfigurace webhooku není úplná nebo publikování není vypnuté.',webhook_channel_mismatch:'ID kanálu nesouhlasí.',webhook_mutation_unverified:'Výsledek změny nelze potvrdit. Nejprve ověř stav; neopakuj změnu naslepo.'};
      if(data.error==='webhook_not_configured'&&data.checks)throw new Error('Registrace zablokována: '+formatWebhookChecks(data.checks));
      if(data.error==='gateway_request_failed'){
        const codeMessages={customer_verification_required:'Vercel vyžaduje ověření platební metody.',insufficient_funds:'AI Gateway nemá dostupné kredity.',quota_for_entity_exceeded:'Byl dosažen limit čerpání.',model_not_available:'Model není pro účet dostupný.',model_not_found:'Model nebyl nalezen.',rate_limit_exceeded:'Překročen limit požadavků.',invalid_api_key:'Autentizace AI Gateway selhala.',unauthorized:'Autentizace AI Gateway selhala.',invalid_request_error:'AI Gateway odmítla parametry požadavku.',forbidden:'Přístup byl odmítnut.'};
        const status=Number.isInteger(data.gateway_status)&&data.gateway_status>=400&&data.gateway_status<=599?' HTTP '+data.gateway_status+'.':'';
        const code=Object.prototype.hasOwnProperty.call(codeMessages,data.gateway_code)?' '+codeMessages[data.gateway_code]+' ('+data.gateway_code+')':'';
        throw new Error('AI Gateway odmítla požadavek.'+status+code);
      }
      if(data.error==='gateway_transport_failed')throw new Error('AI Gateway: síťová chyba, timeout nebo nečitelná odpověď.');
      throw new Error(known[data.error]||'Požadavek nebyl úspěšný.');
    }
    return data;
  }finally{clearTimeout(timeout);if(current===generation){controller=null;busy=false;updateButtons();}}
}
async function check(){
  try{
    const data=await request({action:'capabilities'});if(!data)return;
    connected=true;$('workspace').hidden=false;
    $('auth-status').textContent='Přístup ověřen.';
    $('capabilities').textContent='Model: '+data.model+'\\nPovolen v konfiguraci: '+(data.model_enabled?'ano':'ne')+'\\nPublikování: zakázáno\\nRežim: pouze návrhy';
    updateButtons();
  }catch(e){lock();$('auth-status').textContent=e.message||'Přístup nebyl ověřen.';}
}
$('login').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;credential=$('secret').value.trim();$('secret').value='';if(credential.length<32){lock();$('auth-status').textContent='Zadej platný přístupový klíč.';return;}updateButtons();await check();});
$('lock').addEventListener('click',lock);
$('verify').addEventListener('click',check);
$('telegram-check').addEventListener('click',async()=>{
  $('telegram').textContent='Probíhá kontrola…';
  try{
    const d=await request({action:'status'});if(!d)return;
    const yes=x=>x?'ano':'ne';
    $('telegram').textContent=['Bot: @'+(d.bot||'neznámý'),'Kanál: @'+(d.channel||'neznámý'),'ID: '+d.channel_id,'Role: '+d.status,'Oprávnění publikovat: '+yes(d.can_post),'Oprávnění upravovat: '+yes(d.can_edit),'Oprávnění mazat: '+yes(d.can_delete),'Existující webhook: '+yes(d.webhook_configured),'Čekající události: '+d.pending_updates].join('\\n');
  }catch(e){$('telegram').textContent=e.message||'Kontrola selhala.';}
});
function formatWebhookChecks(checks){
  const labels={receiver_enabled:'Přijímač povolen',publishing_disabled:'Publikování vypnuto',storage_configured:'Token úložiště přítomen',secret_configured:'Tajný klíč přítomen',secret_valid:'Formát tajného klíče platný',channel_valid:'Číselné ID kanálu platné',channel_match:'Shoda ID kanálu'};
  return Object.entries(labels).map(([key,label])=>label+': '+(checks[key]===true?'OK':'CHYBA')).join('\\n');
}
function showWebhook(d){
  const w=d.webhook;
  const labels={managed:'Registrován pro Road2Profit',external:'Jiný webhook (nebude změněn)',unregistered:'Neregistrován'};
  $('webhook-status').textContent=[labels[w.state]||'Neznámý stav','Adresa Road2Profit: '+w.expected_url,'Přijímač povolen: '+(w.receiver_enabled?'ano':'ne'),'Čekající události: '+w.pending_updates,'Typy událostí: '+(w.allowed_updates.join(', ')||'nezjištěno'),'Max. spojení: '+(w.max_connections??'nezjištěno'),'Poslední chyba: '+(w.last_error||'nezaznamenána'),'Čas poslední chyby: '+(w.last_error_date?new Date(w.last_error_date*1000).toLocaleString('cs-CZ'):'nezaznamenán'),'Retence: '+w.retention_days+' dní','Automatické publikování: zakázáno',formatWebhookChecks(w.checks||{})].join('\\n');
}
async function manageWebhook(action){
  if(action!=='webhook_status'&&!window.confirm(action==='webhook_register'?'Registrovat přijímač Road2Profit? Potvrď, že jiná integrace nepřijímá události tohoto bota. Čekající události se nezahodí.':'Deaktivovat pouze webhook Road2Profit? Čekající události se nezahodí. Telegram je ale uchovává nejvýše 24 hodin.'))return;
  $('webhook-status').textContent='Probíhá požadavek…';
  try{
    const d=await request(action==='webhook_status'?{action}:{action,confirm:true});if(d)showWebhook(d);
  }catch(e){$('webhook-status').textContent=e.message||'Požadavek selhal. Ověř stav.';}
}
$('webhook-check').addEventListener('click',()=>manageWebhook('webhook_status'));
$('webhook-register').addEventListener('click',()=>manageWebhook('webhook_register'));
$('webhook-unregister').addEventListener('click',()=>manageWebhook('webhook_unregister'));
$('storage-check').addEventListener('click',async()=>{
  $('storage').textContent='Probíhá test soukromého úložiště…';
  try{
    const d=await request({action:'storage_check'});if(!d)return;
    const s=d.storage, yes=x=>x?'OK':'NEOVĚŘENO';
    $('storage').textContent=['Konfigurace: '+yes(s.configured),'Zápis: '+yes(s.write),'Čtení a kontrola obsahu: '+yes(s.read),'Automatická expirace testu: '+yes(s.ttl),'Odstranění testovacího záznamu: '+yes(s.delete),s.configured&&s.write&&s.read&&s.ttl&&s.delete?'Test úspěšný.':'Test není úplný.'].join('\\n');
  }catch(e){$('storage').textContent=e.message||'Test selhal.';}
});
$('draft-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;
  const facts=$('facts').value.split(/\\r?\\n/).map(x=>x.trim()).filter(Boolean);
  if(!facts.length||facts.length>8||facts.some(x=>x.length>300)){$('draft-status').textContent='Zadej 1–8 faktů, každý na samostatný řádek, maximálně 300 znaků.';return;}
  $('draft').value='';$('review').checked=false;$('draft-status').textContent='Generuji návrh…';updateButtons();
  try{
    const d=await request({action:'draft',language:$('language').value,topic:$('topic').value,facts});if(!d)return;
    $('draft').value=d.draft;$('draft-status').textContent='Návrh vytvořen. Nebyl publikován.';
  }catch(e){$('draft-status').textContent=e.message||'Generování selhalo.';}finally{updateButtons();}
});
$('review').addEventListener('change',updateButtons);
$('draft').addEventListener('input',()=>{$('review').checked=false;updateButtons();});
$('copy').addEventListener('click',async()=>{if(!$('review').checked||!$('draft').value)return;try{await navigator.clipboard.writeText($('draft').value);$('draft-status').textContent='Návrh zkopírován. Nebyl publikován.';}catch{$('draft-status').textContent='Kopírování není dostupné. Označ text ručně.';}});
window.addEventListener('pagehide',lock);
let lastActive=Date.now();
for(const event of ['pointerdown','keydown'])window.addEventListener(event,()=>{lastActive=Date.now();},{passive:true});
setInterval(()=>{if(credential&&Date.now()-lastActive>15*60*1000)lock();},15000);
lock();
`;
function page(nonce){
return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Road2Profit Agent Control Center</title><style nonce="${nonce}">${styles}</style><script>window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments);};</script><script defer src="/_vercel/insights/script.js"></script></head>
<body><main><header><div class="kicker">ROAD2PROFIT / ADMIN</div><h1>Agent Control Center</h1><p class="muted">v0.3.1 · podrobná diagnostika webhooku a příprava návrhů</p><p class="warning">Režim pouze návrhy. Žádné automatické publikování. Webhook lze měnit pouze ručně po potvrzení.</p></header>
<section><h2>Přístup správce</h2><form id="login" autocomplete="off"><label for="secret">Přístupový klíč agenta</label><input id="secret" type="password" autocomplete="off" spellcheck="false" required minlength="32" maxlength="256"><div class="actions"><button id="unlock" type="submit">Ověřit a odemknout</button><button id="lock" type="button" class="secondary">Uzamknout</button></div></form><p id="auth-status" class="status" role="status">Uzamčeno.</p><small>Klíč se neukládá v prohlížeči. Po 15 minutách nečinnosti se rozhraní uzamkne. Používej pouze na autorizované adrese Vercelu.</small></section>
<div id="workspace" hidden><div class="columns"><section><h2>AI agent</h2><pre id="capabilities" role="status">Neověřeno.</pre><button id="verify" type="button">Obnovit konfiguraci</button></section>
<section><h2>Telegram diagnostika</h2><p class="muted">Pouze čtení identity, kanálu, oprávnění a stavu webhooku.</p><pre id="telegram" role="status">Neověřeno.</pre><button id="telegram-check" type="button">Ověřit Telegram</button></section></div>
<section><h2>Správa Telegram webhooku</h2><p class="muted">Pouze příspěvky a jejich úpravy z ověřeného kanálu, privátní retence 30 dní. Před registrací ukonči případný jiný příjem událostí. Změny nezahazují čekající události, Telegram je však neuchovává déle než 24 hodin.</p><pre id="webhook-status" role="status">Neověřeno.</pre><div class="actions"><button id="webhook-check" type="button" class="secondary">Ověřit webhook</button><button id="webhook-register" type="button">Registrovat webhook</button><button id="webhook-unregister" type="button" class="secondary">Deaktivovat webhook</button></div></section>
<section><h2>Privátní úložiště</h2><p class="muted">Test vytvoří jediný náhodný zkušební záznam, ověří jeho obsah a expiraci a pokusí se ho odstranit. Může čerpat operace Blob Storage; nepoužívá AI model ani Telegram.</p><pre id="storage" role="status">Neověřeno.</pre><button id="storage-check" type="button">Ověřit úložiště</button></section>
<section><h2>Redakční návrh</h2><p class="muted">Zadej ověřené skutečnosti. Nevkládej osobní údaje, hesla ani tokeny. Generování může čerpat rozpočet AI Gateway.</p><form id="draft-form"><label for="language">Jazyk</label><select id="language"><option value="cs">Čeština</option><option value="en">English</option></select><label for="topic">Typ návrhu</label><select id="topic"><option value="technical_update">Technická aktualizace</option><option value="project_update">Faktická aktualizace projektu</option><option value="community_rules">Pravidla komunity</option><option value="risk_notice">Informace o rizicích</option></select><label for="facts">Ověřené skutečnosti (1–8 řádků)</label><textarea id="facts" maxlength="2407" required></textarea><div class="actions"><button id="generate" type="submit">Vytvořit návrh</button></div></form>
<label for="draft">Návrh k ruční kontrole</label><textarea id="draft" maxlength="1200"></textarea><label><input id="review" type="checkbox" class="check"> Text jsem zkontroloval</label><div class="actions"><button id="copy" type="button" class="secondary" disabled>Zkopírovat návrh</button></div><p id="draft-status" class="status" role="status">Žádný návrh nebyl vytvořen.</p></section></div>
<footer><small>Road2Profit dokumentuje osobní experiment, nikoliv způsob výdělku. 18+; hazard může vést ke ztrátě peněz a závislosti.</small></footer></main><script nonce="${nonce}">${script}</script></body></html>`;
}
function handler(req,res){
res.setHeader('Cache-Control','no-store, private');
res.setHeader('X-Content-Type-Options','nosniff');
res.setHeader('Referrer-Policy','no-referrer');
res.setHeader('X-Frame-Options','DENY');
if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).send('Method not allowed');}
const nonce=randomBytes(18).toString('base64');
res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
res.setHeader('Content-Type','text/html; charset=utf-8');
return res.status(200).send(page(nonce));
}
module.exports=handler;
module.exports.page=page;

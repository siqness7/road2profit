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
let memorySelection=new Map(),memoryPage=[],memoryNext=null,memoryQuery='',memoryType='all';
function clearResults(){
  $('capabilities').textContent='Neověřeno.';
  for(const id of ['monitor-status','monitor-alerts','monitor-cost','monitor-history','monitor-incidents','monitor-security'])$(id).textContent='Nenačteno.';$('monitor-spent').value='';$('monitor-limit').value='';
  $('resource-status').textContent='Nenačteno.';$('resource-simple').value='';$('resource-advanced').value='';
  $('observer-status').textContent='Neověřeno.';$('sched-status').textContent='Neověřeno.';$('sched-history').textContent='Nenačteno.';$('sched-observe').value='60';$('sched-diagnostics').value='1440';$('sched-enabled').checked=false;$('sched-enabled').disabled=true;
  $('gov-status').textContent='Neověřeno.';$('gov-audit').textContent='Nenačteno.';$('gov-mode').value='0';$('gov-limit').value='100';for(const k of ['draft','memory','webhook_register'])$('gov-'+k).checked=false;
  $('telegram').textContent='Neověřeno.';
  $('storage').textContent='Neověřeno.';
  $('webhook-status').textContent='Neověřeno.';
  memorySelection.clear();memoryPage=[];memoryNext=null;memoryQuery='';memoryType='all';$('memory-query').value='';$('memory-type').value='all';$('memory-events').replaceChildren();$('memory-status').textContent='Nenačteno.';renderSelection();
  $('draft').value='';
  $('facts').value='';$('draft-status').textContent='Žádný návrh nebyl vytvořen.';
  $('review').checked=false;
  $('copy').disabled=true;
}
function updateButtons(){
  for(const id of ['verify','telegram-check','storage-check','generate','webhook-check','webhook-register','webhook-unregister','memory-search','memory-next','memory-clear','gov-check','gov-save','gov-stop','gov-resume','sched-check','sched-save','sched-run-observe','sched-run-diagnostics','monitor-refresh','monitor-run','monitor-cost-save','observer-prepare','resource-refresh','resource-save'])$(id).disabled=busy||!credential||(id!=='verify'&&!connected);
  $('memory-next').disabled=busy||!connected||!memoryNext;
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
      const known={unauthorized:'Neplatný klíč nebo chybějící konfigurace prostředí.',model_disabled:'AI model je v tomto prostředí vypnutý.',gateway_not_configured:'AI Gateway není nakonfigurována.',telegram_not_configured:'Telegram není nakonfigurován.',telegram_request_failed:'Telegram API neodpovědělo úspěšně.',gateway_request_failed:'AI Gateway neodpověděla úspěšně. Ověř rozpočet, kredity a konfiguraci.',invalid_draft_input:'Zkontroluj vstupní údaje.',invalid_monitoring_input:'Neplatné údaje monitoringu nebo chybějící potvrzení.',resource_budget_blocked:'Rozpočtová ochrana blokuje plánovanou dávku. Ověř aktuální snímek spotřeby a interval diagnostiky (nejméně 6 h).',scheduler_disabled:'Automatický plánovač není povolen.',scheduler_stopped:'Nouzové zastavení je aktivní.',scheduler_denied:'Čtení paměti není povoleno.',scheduler_busy:'Jiná úloha již běží.',scheduler_interrupted:'Úloha byla přerušena změnou pravidel.',scheduler_publishing_not_disabled:'Publikování musí být zakázáno.',scheduler_unavailable:'Plánovač není dostupný.',invalid_scheduler_input:'Neplatné nastavení plánovače.',governance_unavailable:'Řídicí pravidla nejsou dostupná. Akce zablokována.',governance_conflict:'Souběžná změna nebo nepotvrzený zápis. Obnov stav před opakováním.',governance_stopped:'Nouzové zastavení je aktivní.',governance_denied:'Činnost není povolena.',governance_budget_exhausted:'Měsíční limit požadavků vyčerpán.',governance_confirmation_required:'Vyžaduje se schválení akce.',governance_approval_invalid:'Schválení vypršelo, bylo použito nebo změněno.',invalid_governance_input:'Neplatná pravidla agenta.',invalid_memory_input:'Neplatný výběr paměti nebo chybějící potvrzení.',memory_not_configured:'Paměť není nakonfigurována.',memory_unavailable:'Paměť není dostupná.',memory_invalid_record:'Neplatný záznam paměti.',memory_event_unavailable:'Vybraná událost již není dostupná nebo se změnila. Načti paměť znovu.',memory_context_too_large:'Vybrané události přesahují 6000 znaků.',external_webhook_conflict:'Jiný webhook je registrován. Nebyl změněn.',webhook_confirmation_required:'Vyžaduje se výslovné potvrzení.',webhook_not_configured:'Konfigurace webhooku není úplná nebo publikování není vypnuté.',webhook_channel_mismatch:'ID kanálu nesouhlasí.',webhook_mutation_unverified:'Výsledek změny nelze potvrdit. Nejprve ověř stav; neopakuj změnu naslepo.'};
      if(['governance_unavailable','governance_conflict'].includes(data.error)&&typeof data.stage==='string'){const stages={token_missing:'chybí token úložiště',sdk_unavailable:'knihovna úložiště není dostupná',storage_read:'čtení řídicího objektu selhalo',response_status:'neočekávaný stav odpovědi úložiště',response_stream:'chybí datový proud',pathname:'nesouhlasí cesta objektu',etag:'chybí verze objektu pro bezpečný zápis',size:'neplatná velikost objektu',stream_read:'nepodařilo se přečíst data',json_parse:'neplatný JSON',governance_schema:'nesouhlasí schéma pravidel',scheduler_schema:'nesouhlasí schéma plánovače',monitoring_schema:'nesouhlasí schéma monitoringu',resource_schema:'nesouhlasí schéma provozního rozpočtu',normalization:'selhala normalizace stavu',weak_etag:'úložiště neposkytlo silnou verzi objektu pro zápis',write_precondition:'verze objektu se změnila; podmíněný zápis odmítnut',write_unconfirmed:'výsledek zápisu není potvrzen, nejprve obnov stav'};if(Object.prototype.hasOwnProperty.call(stages,data.stage))throw new Error('Řídicí pravidla nejsou dostupná. Akce zablokována. Diagnostika: '+stages[data.stage]+' ('+data.stage+').');}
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
const monitorLabels={observer_late:'Observer: sledování nebylo spuštěno v očekávaném intervalu',observer_health_late:'Observer: kontrola služeb je opožděná',external_webhook:'Cizí webhook – ověř registraci',webhook_unavailable:'Webhook není dostupný nebo registrovaný',webhook_config:'Nesouhlasí očekávaná konfigurace webhooku',delivery_error:'Telegram eviduje chybu doručení',pending_updates:'Telegram eviduje čekající události',memory_read_error:'Čtení paměti vykazuje chybu',model_not_configured:'Model není povolen v konfiguraci',publishing_not_disabled:'Publikování není bezpečně zakázáno',slow_check:'Pomalá kontrola (10 s nebo více)',emergency_stop:'Nouzové zastavení je aktivní',no_health_check:'Zatím neproběhla kontrola služeb',health_stale:'Kontrola služeb je starší než 24 hodin',request_limit_reached:'Limit AI požadavků vyčerpán nebo nulový',request_limit_near:'Využito alespoň 75 % aplikačního limitu',no_cost_snapshot:'Zatím není zadán finanční snímek',cost_stale:'Finanční snímek není aktuální',cost_limit_reached:'Podle snímku dosažen finanční limit',cost_limit_near:'Podle snímku využito alespoň 75 % finančního limitu',event_capacity:'Evidence událostí je plná',last_task_issue:'Poslední úloha neskončila OK',task_partial:'Částečná úloha',task_error:'Chyba úlohy',task_interrupted:'Přerušená úloha'};
const monitorDate=n=>new Date(n).toLocaleString('cs-CZ');
const monitorYes=v=>v?'ano':'ne';
function showMonitoring(m){
 const g=m.governance,s=m.scheduler,h=m.latest;
 $('monitor-status').textContent=['Přehled načten: '+monitorDate(m.checked_at),'Governance / řídicí úložiště: OK','Režim: '+g.mode,'Nouzové zastavení: '+monitorYes(g.stopped),'Automatizace: '+(s.effective?'povolena':'neaktivní'),'Publikování zakázáno: '+monitorYes(m.publishing_disabled),'AI model nakonfigurován: '+monitorYes(m.model_configured),'Služby naposledy ověřeny: '+(h?monitorDate(h.at):'neověřeno'),...(h?['Webhook: '+h.webhook,'Konfigurace webhooku OK: '+monitorYes(h.webhook_config_ok),'Čekající: '+(h.pending??'nezjištěno'),'Chyba doručení: '+monitorYes(h.delivery_error),'Paměť: '+h.memory+' · prohledáno '+h.scanned+' · nečitelné '+h.unreadable+' · expirované/nedostupné '+h.expired,'Doba kontroly: '+h.duration_ms+' ms']:[]),'Evidence plánovače: '+s.seen+' / '+s.capacity,'Historie úloh: '+s.total+' · OK '+s.ok+' · částečné '+s.partial+' · chyby '+s.error+' · přerušené '+s.interrupted,'Průměr měřených úloh: '+(s.average_ms===null?'zatím neměřeno':s.average_ms+' ms')+' (vzorek '+s.measured+')'].join('\\n');
 $('monitor-alerts').textContent=m.alerts.length?m.alerts.map(a=>a.severity.toUpperCase()+' · '+(monitorLabels[a.code]||'Neznámé upozornění')).join('\\n'):'Bez aktuálních upozornění.';
 const c=m.cost;
 $('monitor-cost').textContent=['Rezervované AI požadavky: '+g.used+' / '+g.limit+' ('+g.month+' UTC)','Zbývá: '+g.remaining,'Finanční údaj: '+(c?c.spent_usd.toFixed(8)+' / '+c.limit_usd.toFixed(2)+' USD':'nezadán'),...(c?['Zdroj: ručně přepsaný údaj Vercel','Zadáno: '+monitorDate(c.at)+' · '+c.month+(c.stale?' · NEAKTUÁLNÍ':'')]:[]),'Nejde o živé fakturační API. Blob/Functions nejsou započteny.'].join('\\n');
 $('monitor-history').textContent=m.history.length?m.history.map(x=>monitorDate(x.at)+' · webhook '+x.webhook+' · paměť '+x.memory+' · '+x.duration_ms+' ms').join('\\n'):'Bez provedených kontrol.';
 $('monitor-incidents').textContent=m.incidents.length?m.incidents.map(x=>monitorDate(x.at)+' · '+x.severity.toUpperCase()+' · '+(monitorLabels[x.code]||x.code)).join('\\n'):'V dostupné historii nejsou evidována upozornění/chyby.';
 $('monitor-security').textContent=m.security_actions.length?m.security_actions.map(x=>monitorDate(x.at)+' · '+x.action).join('\\n'):'Bez evidovaných změn pravidel.';
}
async function monitorAction(action){
 if(busy)return;
 let payload={action};
 if(action==='monitoring_check'){
  if(!window.confirm('Spustit a uložit jednu kontrolu služeb? Bez volání AI a bez publikování.'))return;payload.confirm=true;
 }else if(action==='monitoring_cost'){
  const spent=$('monitor-spent').value,limit=$('monitor-limit').value;
  if(!spent.trim()||!limit.trim()){ $('monitor-cost').textContent='Vyplň skutečné čerpání a limit z Vercel dashboardu.';return;}
  if(!window.confirm('Uložit ručně ověřený finanční snímek za aktuální měsíc UTC? Limit Vercelu se nezmění.'))return;
  payload={action,confirm:true,spent_usd:Number(spent),limit_usd:Number(limit)};
 }
 try{const d=await request(payload);if(d)showMonitoring(d.monitoring);}catch(e){$('monitor-status').textContent=e.message||'Monitoring selhal.';}
}
$('monitor-refresh').addEventListener('click',()=>monitorAction('monitoring_status'));
$('monitor-run').addEventListener('click',()=>monitorAction('monitoring_check'));
$('monitor-cost-save').addEventListener('click',()=>monitorAction('monitoring_cost'));
function showResources(r){
 const x=r.snapshot;
 $('resource-status').textContent=['Skutečné údaje Vercel (ruční snímek): '+(x?new Date(x.at).toLocaleString('cs-CZ'):'nezadány'),...(x?['Simple: '+x.simple+' / 10000','Advanced: '+x.advanced+' / 2000']:[]),'Interní hranice 75 %: '+r.limit.simple+' simple / '+r.limit.advanced+' advanced','Rezervované dávky za 30 dní: '+r.runs,'Odhad rezervací: '+r.reserved.simple+' simple / '+r.reserved.advanced+' advanced','Paušální rezerva čtení časovače: '+r.idle_read_allowance,'Konzervativní součet: '+r.projected.simple+' simple / '+r.projected.advanced+' advanced','Ochrana: '+(r.ready?'dávka rozpočtově povolena':r.stale?'chybí aktuální snímek (nejvýše 7 dní)':'rozpočtová hranice – dávky pozastaveny'),'Odhad 30 dní při 6h dávce: '+r.forecast_30d.simple+' simple / '+r.forecast_30d.advanced+' advanced (bez dalšího provozu)'].join('\\n');
}
async function resourceAction(save){
 if(busy)return;
 let payload={action:'resource_status'};
 if(save){
  const a=$('resource-simple').value,b=$('resource-advanced').value;
  if(!a.trim()||!b.trim()||!window.confirm('Uložit skutečné počty operací za posledních 30 dní z Vercelu?'))return;
  payload={action:'resource_snapshot',confirm:true,simple:Number(a),advanced:Number(b)};
 }
 try{const d=await request(payload);if(d)showResources(d.resources);}catch(e){$('resource-status').textContent=e.message||'Operace selhala.';}
}
$('resource-refresh').addEventListener('click',()=>resourceAction(false));
$('resource-save').addEventListener('click',()=>resourceAction(true));
function showScheduler(s){
 const c=s.observer_checks||{};
 $('observer-status').textContent=['Režim Observer: '+(s.mode===1?'ano':'ne'),'Produkční prostředí: '+(c.production?'OK':'ne'),'Povolení prostředí: '+(c.environment_enabled?'OK':'ne'),'Kontrola historických nasazení potvrzena: '+(c.history_reviewed?'ano':'ne'),'Samostatný klíč časovače: '+(c.credential_valid?'OK':'ne'),'Publikování zakázáno: '+(c.publishing_disabled?'ano':'ne'),'Plán povolen: '+(s.enabled?'ano':'ne'),'Aplikační brány splněny: '+(s.effective?'ano':'ne'),'Registraci časovače ověř ve Vercelu; tento panel ji nepotvrzuje.'].join('\\n');
 const name={observe:'Sledování událostí',diagnostics:'Diagnostika'};
 const status={ok:'OK',partial:'Částečný výsledek',error:'Chyba',interrupted:'Přerušeno'};
 $('sched-observe').value=String(s.intervals.observe);$('sched-diagnostics').value=String(s.intervals.diagnostics);$('sched-enabled').checked=s.enabled;$('sched-enabled').disabled=!s.armed||s.mode!==1||s.stopped;
 $('sched-status').textContent=['Automatické spouštění: '+(s.effective?'povoleno (registrace ve Vercelu neověřena)':'neaktivní'),'Spouštěč povolen v prostředí: '+(s.armed?'ano':'ne'),'Režim: '+s.mode,'Nouzové zastavení: '+(s.stopped?'ano':'ne'),'Evidované události: '+s.seen_count+' / '+s.seen_capacity,'Další stránka čeká: '+(s.scan_continues?'ano':'ne'),'Probíhající úloha: '+(s.running?name[s.running.task]:'žádná'),'AI požadavky plánovače: 0','Publikování: zakázáno',...Object.keys(name).map(k=>name[k]+' – nejbližší způsobilý čas: '+new Date(s.next_due[k]).toLocaleString('cs-CZ'))].join('\\n');
 $('sched-history').textContent=s.history.length?s.history.map(h=>new Date(h.at).toLocaleString('cs-CZ')+' · '+name[h.task]+' · '+status[h.status]+' · '+(h.source==='manual'?'ručně':'plánovaně')+(h.task==='observe'?' · nové '+h.new_events+' · již evidované '+h.duplicates+' · nečitelné '+h.unreadable:h.diagnostic?' · webhook '+h.diagnostic.webhook+' · úložiště '+(h.diagnostic.storage?'OK':'neověřeno')+' · model nakonfigurován '+(h.diagnostic.model_configured?'ano':'ne')+' · chyba doručení '+(h.diagnostic.delivery_error?'ano':'ne'):'')).join('\\n'):'Bez záznamů.';
}
async function scheduleAction(action,task){
 if(busy)return;
 let payload={action};
 if(action!=='scheduler_status'){
  if(!window.confirm(action==='scheduler_run'?'Spustit jednu diagnostickou nebo evidenční úlohu bez AI a publikování?':'Uložit intervaly plánovače?'))return;
  payload.confirm=true;
  if(action==='scheduler_run')payload.task=task;
  else{payload.enabled=$('sched-enabled').checked;if(payload.enabled&&!window.confirm('Výslovně povolit režim Observer a potvrdit kontrolu časovače a historických nasazení? AI ani publikování se nespustí.'))return;payload.intervals={observe:Number($('sched-observe').value),diagnostics:Number($('sched-diagnostics').value)};}
 }
 try{const d=await request(payload);if(d)showScheduler(d.scheduler);}catch(e){$('sched-status').textContent=e.message||'Operace selhala.';}
}
$('observer-prepare').addEventListener('click',async()=>{
 if(busy||!window.confirm('Uložit neaktivní plán 15 minut / 6 hodin? Režim zůstane Manual.'))return;
 try{const d=await request({action:'observer_prepare',confirm:true});if(d)showScheduler(d.scheduler);}catch(e){$('observer-status').textContent=e.message||'Příprava selhala.';}
});
$('sched-check').addEventListener('click',()=>scheduleAction('scheduler_status'));
$('sched-save').addEventListener('click',()=>scheduleAction('scheduler_settings'));
$('sched-run-observe').addEventListener('click',()=>scheduleAction('scheduler_run','observe'));
$('sched-run-diagnostics').addEventListener('click',()=>scheduleAction('scheduler_run','diagnostics'));
function showGovernance(g){
 $('gov-mode').value=String(g.mode);$('gov-limit').value=String(g.monthly_limit);
 for(const k of ['draft','memory','webhook_register'])$('gov-'+k).checked=g.permissions[k]===true;
 $('gov-status').textContent=['Režim: '+g.mode_name,'Nouzové zastavení: '+(g.stopped?'AKTIVNÍ':'ne'),'Rezervované AI požadavky: '+g.used+' / '+g.monthly_limit+' ('+g.month+' UTC)','Zbývá: '+g.remaining,'Automatizace: '+(g.automation_active?'aplikačně povolena':'neaktivní'),'Publikování: zakázáno','Čekající schválení: '+(g.approval_pending?'ano':'ne'),...g.rules].join('\\n');
 $('gov-audit').textContent=g.audit.length?g.audit.map(a=>new Date(a.at).toLocaleString('cs-CZ')+' · '+a.action).join('\\n'):'Bez záznamů.';
}
async function govern(action){
 if(busy)return;
 let payload={action};
 if(action!=='governance_status'){
  if(!window.confirm(action==='governance_stop'?'Nouzově zablokovat nové akce agenta? Příjem Telegram událostí zůstane funkční.':action==='governance_resume'?'Obnovit ruční provoz?':'Uložit oprávnění a limit? Automatizace se nespustí.'))return;
  payload.confirm=true;
  if(action==='governance_settings'){payload.mode=Number($('gov-mode').value);payload.monthly_limit=Number($('gov-limit').value);payload.permissions=Object.fromEntries(['draft','memory','webhook_register'].map(k=>[k,$('gov-'+k).checked]));}
 }
 try{const d=await request(payload);if(d)showGovernance(d.governance);}catch(e){$('gov-status').textContent=e.message||'Operace selhala.';}
}
$('gov-check').addEventListener('click',()=>govern('governance_status'));
$('gov-save').addEventListener('click',()=>govern('governance_settings'));
$('gov-stop').addEventListener('click',()=>govern('governance_stop'));
$('gov-resume').addEventListener('click',()=>govern('governance_resume'));
$('login').addEventListener('submit',async e=>{e.preventDefault();if(busy)return;credential=$('secret').value.trim();$('secret').value='';if(credential.length<32){lock();$('auth-status').textContent='Zadej platný přístupový klíč.';return;}updateButtons();await check();if(connected)await govern('governance_status');if(connected)await scheduleAction('scheduler_status');});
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
function renderSelection(){
 const chosen=[...memorySelection.values()];
 $('memory-selected').textContent=chosen.length?chosen.map(e=>'#'+e.update_id+' · '+e.event_type).join('\\n'):'Žádné události vybrány.';
 $('memory-confirm').checked=false;
}
function renderMemory(){
 const root=$('memory-events');root.replaceChildren();
 for(const event of memoryPage){
  const block=document.createElement('div'), label=document.createElement('label'), check=document.createElement('input'), content=document.createElement('pre');
  check.type='checkbox';check.checked=memorySelection.has(event.update_id);check.disabled=!event.text.trim();
  label.append(check,document.createTextNode(' '+(event.event_type==='channel_post'?'Nový příspěvek':'Úprava příspěvku')+' · zpráva '+event.message_id+' · '+new Date((event.edit_date||event.date)*1000).toLocaleString('cs-CZ')));
  content.textContent=event.text||'(bez textu)';
  check.addEventListener('change',()=>{
   if(check.checked){if(memorySelection.size>=3){check.checked=false;$('memory-status').textContent='Lze vybrat maximálně 3 události.';return;}memorySelection.set(event.update_id,event);}
   else memorySelection.delete(event.update_id);
   renderSelection();
  });
  block.append(label,content);root.append(block);
 }
}
async function loadMemory(next){
 if(busy)return;
 if(!next){memoryQuery=$('memory-query').value.trim();memoryType=$('memory-type').value;memoryNext=null;memorySelection.clear();renderSelection();}
 $('memory-status').textContent='Načítám paměť…';
 try{
  const d=await request({action:'memory_list',query:memoryQuery,type:memoryType,...(next&&memoryNext?{cursor:memoryNext}:{})});if(!d)return;
  const m=d.memory;memoryPage=m.events;memoryNext=m.next_cursor;renderMemory();
  $('memory-status').textContent='Prohledáno na této stránce: '+m.scanned+' · Nalezeno: '+m.events.length+' · Nečitelné: '+m.unreadable+' · Expirované/nedostupné: '+m.expired_or_missing+(m.has_more?' · Další stránka je dostupná.':' · Konec seznamu.');
 }catch(e){memoryPage=[];memoryNext=null;renderMemory();$('memory-status').textContent=e.message||'Načtení selhalo.';}finally{updateButtons();}
}
$('memory-search').addEventListener('click',()=>loadMemory(false));
$('memory-next').addEventListener('click',()=>loadMemory(true));
$('memory-clear').addEventListener('click',()=>{memorySelection.clear();renderSelection();renderMemory();});
$('draft-form').addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;
  const facts=$('facts').value.split(/\\r?\\n/).map(x=>x.trim()).filter(Boolean);
  const items=[...memorySelection.values()].map(e=>({update_id:e.update_id,revision:e.revision}));
  if(items.length&&!$('memory-confirm').checked){$('draft-status').textContent='Potvrď kontrolu vybraných událostí a jejich předání AI.';return;}
  if((!facts.length&&!items.length)||facts.length>8||facts.some(x=>x.length>300)){$('draft-status').textContent='Zadej až 8 faktů (max. 300 znaků na řádek) nebo vyber ověřené události.';return;}
  $('draft').value='';$('review').checked=false;$('draft-status').textContent='Generuji návrh…';updateButtons();
  try{
    const payload={language:$('language').value,topic:$('topic').value,facts,...(items.length?{memory_items:items,memory_confirm:true}:{})};
    const prepared=await request({action:'draft_prepare',...payload});if(!prepared)return;
    if(!window.confirm('Schválit jeden AI požadavek s právě vybranými vstupy? Návrh nebude publikován.')){$('draft-status').textContent='Neschváleno. Požadavek neodeslán AI.';return;}
    const d=await request({action:'draft',...payload,approval_id:prepared.approval_id});if(!d)return;
    $('draft').value=d.draft;$('draft-status').textContent='Návrh vytvořen. Nebyl publikován. Události použité z paměti: '+(d.memory_events_used||0);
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
<body><main><header><div class="kicker">ROAD2PROFIT / ADMIN</div><h1>Agent Control Center</h1><p class="muted">v0.9.1 · Agent Observer – registrace časovače</p><p class="warning">Režim pouze návrhy. Žádné automatické publikování. Webhook lze měnit pouze ručně po potvrzení.</p></header>
<section><h2>Přístup správce</h2><form id="login" autocomplete="off"><label for="secret">Přístupový klíč agenta</label><input id="secret" type="password" autocomplete="off" spellcheck="false" required minlength="32" maxlength="256"><div class="actions"><button id="unlock" type="submit">Ověřit a odemknout</button><button id="lock" type="button" class="secondary">Uzamknout</button></div></form><p id="auth-status" class="status" role="status">Uzamčeno.</p><small>Klíč se neukládá v prohlížeči. Po 15 minutách nečinnosti se rozhraní uzamkne. Používej pouze na autorizované adrese Vercelu.</small></section>
<div id="workspace" hidden><div class="columns"><section><h2>AI agent</h2><pre id="capabilities" role="status">Neověřeno.</pre><button id="verify" type="button">Obnovit konfiguraci</button></section>
<section><h2>Telegram diagnostika</h2><p class="muted">Pouze čtení identity, kanálu, oprávnění a stavu webhooku.</p><pre id="telegram" role="status">Neověřeno.</pre><button id="telegram-check" type="button">Ověřit Telegram</button></section></div>
<section><h2>Agent Governance System v1.0</h2><p class="muted">Výchozí Manual. Pouze Observer může povolit plánované technické úlohy. Assistant a Supervised zůstávají neaktivní preference. Nouzové zastavení blokuje nové AI požadavky, čtení paměti a registraci webhooku; příjem událostí pokračuje. Již běžící požadavek nelze odvolat.</p><pre id="gov-status" role="status">Neověřeno.</pre><label for="gov-mode">Úroveň autonomie</label><select id="gov-mode"><option value="0">0 · Manual</option><option value="1">1 · Observer</option><option value="2">2 · Assistant</option><option value="3">3 · Supervised</option></select><label><input id="gov-draft" type="checkbox"> Ruční návrhy AI</label><label><input id="gov-memory" type="checkbox"> Čtení paměti</label><label><input id="gov-webhook_register" type="checkbox"> Ruční registrace webhooku</label><label for="gov-limit">Měsíční limit AI požadavků (0–100, UTC)</label><input id="gov-limit" type="number" min="0" max="100" step="1" value="100"><p class="muted">Počítá rezervované pokusy včetně selhání. Finanční limit nastavuje AI Gateway nezávisle; nezahrnuje Blob operace.</p><div class="actions"><button id="gov-check" type="button" class="secondary">Obnovit pravidla</button><button id="gov-save" type="button">Uložit pravidla</button><button id="gov-stop" type="button">NOUZOVÉ ZASTAVENÍ</button><button id="gov-resume" type="button" class="secondary">Obnovit Manual</button></div><h3>Audit posledních 100 operací</h3><pre id="gov-audit">Nenačteno.</pre></section>
<section><h2>Agent Monitoring System v1.0</h2><p class="muted">Ruční provozní dohled. Obnovit přehled pouze čte uložený stav. Kontrola služeb ověří Telegram API a nejvýše první stránku paměti, pokud je čtení povoleno. Nevolá AI, nepublikuje ani nezapíná plánovač. Interní upozornění nejsou zasílána mimo panel.</p><pre id="monitor-status" role="status">Nenačteno.</pre><div class="actions"><button id="monitor-refresh" type="button" class="secondary">Obnovit monitoring</button><button id="monitor-run" type="button">Spustit kontrolu služeb</button></div><h3>Interní upozornění</h3><pre id="monitor-alerts">Nenačteno.</pre><h3>Náklady a rozpočet</h3><pre id="monitor-cost">Nenačteno.</pre><p class="muted">Přepiš ověřený údaj z AI Gateway projektu. Tento záznam nemění finanční limit poskytovatele. <a href="https://vercel.com/siqness8/road2profit" target="_blank" rel="noopener noreferrer" style="color:var(--gold)">Otevřít projekt ve Vercelu</a>.</p><label for="monitor-spent">Aktuální měsíční čerpání (USD)</label><input id="monitor-spent" type="number" min="0" max="1000000" step="any"><label for="monitor-limit">Měsíční finanční limit (USD)</label><input id="monitor-limit" type="number" min="0.00000001" max="1000000" step="any"><button id="monitor-cost-save" type="button" class="secondary">Uložit finanční snímek</button><h3>Historie posledních 50 kontrol</h3><pre id="monitor-history">Nenačteno.</pre><h3>Provozní incidenty z dostupné historie</h3><pre id="monitor-incidents">Nenačteno.</pre><h3>Bezpečnostní a správní operace</h3><pre id="monitor-security">Nenačteno.</pre><p class="muted">Zamítnuté požadavky a další chyby API jsou zaznamenávány do Vercel Runtime Logs bez obsahu zpráv a klíčů. Panel nezobrazuje úplnou historii logů; prázdný přehled neznamená absenci všech incidentů.</p></section>
<section><h2>Agent Resource Optimization v1.0</h2><p class="muted">Ochrana plánovaných dávek na 75 % limitu Hobby. Vlož aktuální skutečné údaje za posledních 30 dní z Vercel Usage, nejméně jednou za 7 dní. Odhady zahrnují rezervu na běžná čtení a všechny evidované dávky, mohou tedy započíst některé operace dvakrát. Nejde o živé měření účtu; ruční operace, webhook a další projekty se mezi snímky nezapočítávají přesně. Pozastavení dávek nezastaví příjem Telegramu ani samotné čtení pravidel časovačem.</p><pre id="resource-status" role="status">Nenačteno.</pre><button id="resource-refresh" type="button" class="secondary">Obnovit spotřebu</button><label for="resource-simple">Blob Simple Operations – skutečný počet</label><input id="resource-simple" type="number" min="0" max="1000000000" step="1"><label for="resource-advanced">Blob Advanced Operations – skutečný počet</label><input id="resource-advanced" type="number" min="0" max="1000000000" step="1"><button id="resource-save" type="button">Uložit snímek spotřeby</button></section>
<section><h2>Agent Autonomous Observer v1.0</h2><p class="muted">Příprava 15 min / 6 h. Tato verze obsahuje konfiguraci Vercel Schedules. Registraci a stav časovače ověř přímo ve Vercelu. Samotná registrace nezapíná režim Observer; v režimu Manual nebo při vypnutém plánu jsou úlohy blokovány. Aktivace vyžaduje samostatný klíč, produkční prostředí, prověření historických nasazení, výslovné povolení prostředí, režim 1 – Observer a uložený povolený plán. Plánované úlohy nevolají AI ani nepublikují. Emergency Stop okamžitě blokuje nové úlohy, ale příjem Telegram událostí zůstává funkční.</p><pre id="observer-status" role="status">Neověřeno.</pre><div class="actions"><button id="observer-prepare" type="button">Připravit neaktivní plán 15 min / 6 h</button></div><p class="muted">Zkontroluj <a href="https://vercel.com/siqness8/road2profit" target="_blank" rel="noopener noreferrer" style="color:var(--gold)">projekt ve Vercelu</a>. Po ověření registrace a aktuálního snímku spotřeby musí vlastník ručně uložit režim 1 – Observer a následně výslovně povolit plán. Vypnutí plánu nebo Emergency Stop blokuje nové úlohy; časovač lze samostatně vypnout ve Vercelu.</p></section>
<section><h2>Agent Scheduler v1.0</h2><p class="muted">Výchozí stav vypnuto. Intervaly jsou uložený plán, nikoli registrovaný časovač. Příjem událostí je okamžitý přes webhook. Plánovaný spouštěč kontroluje pravidla každých 15 min bez zápisu; prohledávání paměti probíhá společně s diagnostikou nejvýše jednou za 6 h. Ruční sledování funguje nezávisle. Ruční úlohy v režimu Manual nevolají AI ani nepublikují. Sledování eviduje nejvýše 10 záznamů na průchod; opakované průchody pokračují stránkou nebo obnoví kontrolu od začátku. Evidence neobsahuje text příspěvků. Diagnostika kontroluje registraci webhooku, dostupnost řídicího úložiště a konfiguraci modelu; model nevolá. Operace mohou čerpat Blob Storage.</p><pre id="sched-status" role="status">Neověřeno.</pre><label for="sched-observe">Interval sledování (minuty)</label><select id="sched-observe"><option value="15">15</option><option value="60" selected>60</option><option value="360">360</option><option value="1440">1440</option></select><label for="sched-diagnostics">Interval diagnostiky (minuty)</label><select id="sched-diagnostics"><option value="15">15</option><option value="60">60</option><option value="360">360</option><option value="1440" selected>1440</option></select><label><input id="sched-enabled" type="checkbox" disabled> Povolit plánovaný provoz (vyžaduje samostatnou aktivaci prostředí a režim 1 – Observer)</label><div class="actions"><button id="sched-check" type="button" class="secondary">Obnovit plánovač</button><button id="sched-save" type="button">Uložit plán</button><button id="sched-run-observe" type="button">Ručně sledovat události</button><button id="sched-run-diagnostics" type="button">Ručně spustit diagnostiku</button></div><h3>Historie posledních 50 úloh</h3><pre id="sched-history">Nenačteno.</pre></section>
<section><h2>Správa Telegram webhooku</h2><p class="muted">Pouze příspěvky a jejich úpravy z ověřeného kanálu, privátní retence 30 dní. Před registrací ukonči případný jiný příjem událostí. Změny nezahazují čekající události, Telegram je však neuchovává déle než 24 hodin.</p><pre id="webhook-status" role="status">Neověřeno.</pre><div class="actions"><button id="webhook-check" type="button" class="secondary">Ověřit webhook</button><button id="webhook-register" type="button">Registrovat webhook</button><button id="webhook-unregister" type="button" class="secondary">Deaktivovat webhook</button></div></section>
<section><h2>Privátní úložiště</h2><p class="muted">Test vytvoří jediný náhodný zkušební záznam, ověří jeho obsah a expiraci a pokusí se ho odstranit. Může čerpat operace Blob Storage; nepoužívá AI model ani Telegram.</p><pre id="storage" role="status">Neověřeno.</pre><button id="storage-check" type="button">Ověřit úložiště</button></section>
<section><h2>Agent Memory System v1.0</h2><p class="muted">Privátní události z projektového kanálu. Retence 30 dní. Vyhledávání prochází vždy jednu stránku (max. 10 záznamů); výsledky jsou seřazené podle času v rámci stránky. Načítání může čerpat operace Blob Storage.</p><label for="memory-query">Vyhledat text nebo ID</label><input id="memory-query" maxlength="120"><label for="memory-type">Typ události</label><select id="memory-type"><option value="all">Všechny</option><option value="channel_post">Nové příspěvky</option><option value="edited_channel_post">Úpravy příspěvků</option></select><div class="actions"><button id="memory-search" type="button">Načíst / vyhledat</button><button id="memory-next" type="button" class="secondary">Další stránka</button></div><p id="memory-status" role="status">Nenačteno.</p><div id="memory-events"></div><h3>Vybrané události (max. 3)</h3><pre id="memory-selected"></pre><button id="memory-clear" type="button" class="secondary">Zrušit výběr</button><label><input id="memory-confirm" type="checkbox"> Ověřil jsem obsah vybraných událostí, neobsahují osobní údaje ani tajné údaje a souhlasím s jejich předáním AI při tvorbě návrhu.</label></section>
<section><h2>Redakční návrh</h2><p class="muted">Zadej ověřené skutečnosti. Nevkládej osobní údaje, hesla ani tokeny. Generování může čerpat rozpočet AI Gateway.</p><form id="draft-form"><label for="language">Jazyk</label><select id="language"><option value="cs">Čeština</option><option value="en">English</option></select><label for="topic">Typ návrhu</label><select id="topic"><option value="technical_update">Technická aktualizace</option><option value="project_update">Faktická aktualizace projektu</option><option value="community_rules">Pravidla komunity</option><option value="risk_notice">Informace o rizicích</option></select><label for="facts">Ověřené skutečnosti (0–8 řádků; nebo vybrané události)</label><textarea id="facts" maxlength="2407"></textarea><div class="actions"><button id="generate" type="submit">Vytvořit návrh</button></div></form>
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

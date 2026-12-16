<?php
/**
 * Plugin Name: Road2Profit Dashboard
 * Description: English public, bilingual admin, manually maintained documentary challenge dashboard, countdown, ledger, and optional Twitch player.
 * Version: 1.1.1
 * Requires PHP: 7.4
 * License: GPL-2.0-or-later
 */
if (!defined('ABSPATH')) exit;
const R2P_OPTION = 'r2p_dashboard_v1';
function r2p_defaults(){return ['start'=>0,'phase2'=>0,'ended'=>0,'twitch'=>'','links'=>[],'rows'=>[]];}
function r2p_data(){return wp_parse_args(get_option(R2P_OPTION,[]),r2p_defaults());}
function r2p_platforms(){return ['x'=>'X','facebook'=>'Facebook','instagram'=>'Instagram','tiktok'=>'TikTok','telegram'=>'Telegram','discord'=>'Discord'];}
function r2p_eur($n){return $n===null?'—':number_format_i18n($n/100,2).' €';}
function r2p_local($t){return $t?wp_date('Y-m-d\TH:i',$t,new DateTimeZone('Europe/Prague')):'';}
function r2p_parse_time($v){if(!$v)return 0;$d=DateTimeImmutable::createFromFormat('!Y-m-d\TH:i',$v,new DateTimeZone('Europe/Prague'));return $d&&$d->format('Y-m-d\TH:i')===$v?$d->getTimestamp():false;}
function r2p_cents($v){$v=str_replace(',','.',trim((string)$v));if(!preg_match('/^\d{1,8}(?:\.\d{1,2})?$/D',$v))return false;return (int)round((float)$v*100);}
add_action('admin_menu',function(){add_menu_page('Road2Profit','Road2Profit','manage_options','r2p-dashboard','r2p_admin','dashicons-chart-line',58);});
add_action('admin_post_r2p_save',function(){if(!current_user_can('manage_options'))wp_die('Forbidden',403);check_admin_referer('r2p_save');$s=r2p_data();$p=wp_unslash($_POST);$mode=$p['mode']??'';$err='';
 if($mode==='config'){
  $start=r2p_parse_time(sanitize_text_field($p['start']??''));$phase=r2p_parse_time(sanitize_text_field($p['phase2']??''));$end=r2p_parse_time(sanitize_text_field($p['ended']??''));
  if($start===false||$phase===false||$end===false||($phase&&(!$start||$phase<$start||$phase>$start+86400))||($end&&(!$start||$end<$start||($phase&&$end<$phase))))$err='Invalid schedule / Neplatný čas.';
  else{$s['start']=$start;$s['phase2']=$phase;$s['ended']=$end;$s['twitch']=preg_match('/^[a-zA-Z0-9_]{3,25}$/D',trim($p['twitch']??''))?strtolower(trim($p['twitch'])):'';foreach(r2p_platforms() as $key=>$name){$s['links'][$key]=esc_url_raw($p[$key]??'', ['https']);}}
 }elseif($mode==='entry'){
  $kind=$p['kind']??'';$amount=r2p_cents($p['amount']??'');$time=r2p_parse_time(sanitize_text_field($p['time']??''));
  if(!in_array($kind,['balance','tip','withdrawal'],true)||$amount===false||!$time||$time>time()+60||($kind!=='balance'&&$amount===0)||count($s['rows'])>=5000)$err='Invalid entry / Neplatný záznam.';
  else{$s['rows'][]=['id'=>wp_generate_uuid4(),'kind'=>$kind,'cents'=>$amount,'time'=>$time];usort($s['rows'],function($a,$b){return $a['time']<=>$b['time'];});}
 }elseif($mode==='delete'){$id=sanitize_text_field($p['id']??'');$s['rows']=array_values(array_filter($s['rows'],function($r)use($id){return $r['id']!==$id;}));}else{$err='Invalid action';}
 if(!$err)update_option(R2P_OPTION,$s,false);wp_safe_redirect(add_query_arg(['page'=>'r2p-dashboard','r2p_notice'=>$err?'error':'saved'],admin_url('admin.php')));exit;
});
function r2p_admin(){if(!current_user_can('manage_options'))return;$s=r2p_data();$url=admin_url('admin-post.php');?>
<div class="wrap"><h1>Road2Profit — Správa / Administration</h1><p>Časy jsou v Europe/Prague. / Times use Europe/Prague. Záznamy jsou ruční; žádná integrace kasina ani plateb. / Manual records; no casino or payment integration.</p>
<?php if(isset($_GET['r2p_notice'])): ?><div class="notice <?php echo $_GET['r2p_notice']==='saved'?'notice-success':'notice-error'; ?>"><p><?php echo $_GET['r2p_notice']==='saved'?'Uloženo / Saved':'Záznam odmítnut / Invalid input'; ?></p></div><?php endif; ?>
<h2>Výzva a profily / Challenge & profiles</h2><form method="post" action="<?php echo esc_url($url); ?>"><?php wp_nonce_field('r2p_save');?><input type="hidden" name="action" value="r2p_save"><input type="hidden" name="mode" value="config"><table class="form-table">
<?php foreach(['start'=>'Start (24h)','phase2'=>'Start fáze 2 / Phase 2 start (optional)','ended'=>'Skutečný konec / Actual end (optional)'] as $k=>$label): ?><tr><th><label for="r2p-<?php echo esc_attr($k); ?>"><?php echo esc_html($label); ?></label></th><td><input id="r2p-<?php echo esc_attr($k); ?>" name="<?php echo esc_attr($k); ?>" type="datetime-local" value="<?php echo esc_attr(r2p_local($s[$k])); ?>"></td></tr><?php endforeach; ?>
<tr><th><label for="r2p-twitch">Twitch username</label></th><td><input id="r2p-twitch" name="twitch" pattern="[A-Za-z0-9_]{3,25}" value="<?php echo esc_attr($s['twitch']); ?>"></td></tr>
<?php foreach(r2p_platforms() as $k=>$label): ?><tr><th><label for="r2p-<?php echo esc_attr($k); ?>"><?php echo esc_html($label); ?></label></th><td><input class="regular-text" id="r2p-<?php echo esc_attr($k); ?>" name="<?php echo esc_attr($k); ?>" type="url" placeholder="https://" value="<?php echo esc_attr($s['links'][$k]??''); ?>"></td></tr><?php endforeach; ?></table><?php submit_button('Uložit nastavení / Save settings'); ?></form>
<h2>Ruční evidence / Manual ledger</h2><p>Balance = skutečný zůstatek herního účtu bez tips; tips a výběry se evidují odděleně. Zadej jednotlivou částku tipu/výběru, ne kumulativní součet. / Balance = actual gambling account balance excluding tips; tips and withdrawals are separate individual transactions. Never record tips as gambling profit.</p>
<form method="post" action="<?php echo esc_url($url); ?>"><?php wp_nonce_field('r2p_save');?><input type="hidden" name="action" value="r2p_save"><input type="hidden" name="mode" value="entry"><label>Typ / Type <select name="kind"><option value="balance">Zůstatek / Balance</option><option value="tip">Příspěvek / Tip</option><option value="withdrawal">Výběr / Withdrawal</option></select></label> <label> EUR <input name="amount" type="number" min="0" max="99999999" step="0.01" required></label> <label>Čas / Time <input name="time" type="datetime-local" required value="<?php echo esc_attr(r2p_local(time())); ?>"></label><?php submit_button('Přidat / Add entry'); ?></form>
<table class="widefat striped"><thead><tr><th>Čas / Time</th><th>Typ / Type</th><th>EUR</th><th></th></tr></thead><tbody><?php foreach(array_reverse($s['rows']) as $row): ?><tr><td><?php echo esc_html(wp_date('Y-m-d H:i',$row['time'],new DateTimeZone('Europe/Prague'))); ?></td><td><?php echo esc_html($row['kind']); ?></td><td><?php echo esc_html(r2p_eur($row['cents'])); ?></td><td><form method="post" action="<?php echo esc_url($url); ?>" onsubmit="return confirm('Delete this entry?');"><?php wp_nonce_field('r2p_save');?><input type="hidden" name="action" value="r2p_save"><input type="hidden" name="mode" value="delete"><input type="hidden" name="id" value="<?php echo esc_attr($row['id']); ?>"><button class="button">Smazat / Delete</button></form></td></tr><?php endforeach; ?></tbody></table><p>Shortcode: <code>[road2profit_dashboard]</code></p></div><?php }
add_action('rest_api_init',function(){register_rest_route('road2profit/v1','/state',['methods'=>'GET','permission_callback'=>'__return_true','callback'=>function(){ $s=r2p_data(); $s['rows']=array_map(function($r){return ['kind'=>$r['kind'],'cents'=>$r['cents'],'time'=>$r['time']];},$s['rows']);$s['serverNow']=time();$r=rest_ensure_response($s);$r->header('Cache-Control','no-store, max-age=0');return $r;}]);});
add_shortcode('road2profit_dashboard',function(){wp_enqueue_style('r2p-dashboard',plugins_url('dashboard.css',__FILE__),[], '1.1.1');wp_enqueue_script('r2p-dashboard',plugins_url('dashboard.js',__FILE__),[], '1.1.1',true);wp_enqueue_script('r2p-speed-insights',plugins_url('speed-insights-init.js',__FILE__),[], '1.3.1',true);return '<div class="r2p" data-endpoint="'.esc_url(rest_url('road2profit/v1/state')).'" lang="en"><div class="r2p-shell"><p>Road2profit by Siqness7 · BEAT THE ODDS · 18+</p><p>Loading dashboard…</p><noscript>JavaScript is required.</noscript></div></div>';});

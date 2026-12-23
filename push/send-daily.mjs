/**
 * Optional trusted sender. Configure GAS_WEB_APP_URL, PD_PUSH_SECRET,
 * VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT (mailto:...).
 * --dry-run retrieves only target count, no notifications or mutations.
 * No device IDs, endpoints or secrets are logged.
 */
import webpush from 'web-push';
const {GAS_WEB_APP_URL,PD_PUSH_SECRET,VAPID_PUBLIC_KEY,VAPID_PRIVATE_KEY,VAPID_SUBJECT}=process.env;
if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(GAS_WEB_APP_URL||'')||!PD_PUSH_SECRET)throw new Error('Configure GAS_WEB_APP_URL and PD_PUSH_SECRET.');
const dry=process.argv.includes('--dry-run');
if(!dry){
  if(!VAPID_PUBLIC_KEY||!VAPID_PRIVATE_KEY||!VAPID_SUBJECT)throw new Error('Set VAPID key pair and subject.');
  webpush.setVapidDetails(VAPID_SUBJECT,VAPID_PUBLIC_KEY,VAPID_PRIVATE_KEY);
}
async function call(body){
  const res=await fetch(GAS_WEB_APP_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({...body,admin_secret:PD_PUSH_SECRET}),redirect:'follow',signal:AbortSignal.timeout(30000)});
  if(!res.ok)throw new Error('Apps Script HTTP '+res.status);
  const out=await res.json();
  if(!out.ok)throw new Error('Apps Script rejected event: '+(out.error||'UNKNOWN'));
  return out;
}
const batch=await call({event:'push_batch'});
const targets=batch.targets||[];
console.log('Date: '+batch.date_key+'; eligible devices: '+targets.length+(dry?' (dry run only)':''));
if(dry)process.exit(0);
let sent=0,expired=0,failed=0,unrecorded=0;
for(const t of targets){
  let result;
  try{
    await webpush.sendNotification(t.subscription,JSON.stringify({title:t.title,body:t.body,date_key:t.date_key}),{TTL:3600,urgency:'normal',timeout:15000});
    sent++;result='sent';
  }catch(e){
    if(e.statusCode===404||e.statusCode===410){expired++;result='expired';}
    else{failed++;continue}
  }
  try{await call({event:'push_result',device_id:t.device_id,date_key:t.date_key,endpoint:t.subscription.endpoint,result})}
  catch{unrecorded++}
}
console.log(JSON.stringify({sent,expired,failed,unrecorded}));
if(failed||unrecorded)process.exitCode=1;

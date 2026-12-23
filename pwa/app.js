'use strict';
(() => {
  const CFG=window.PENDING_CONFIG||{},$=id=>document.getElementById(id);
  const TIERS=['OVERDUE','TODAY','SOON','LATER','NO_DATE'];
  const TITLES={OVERDUE:'Overdue',TODAY:'Due today',SOON:'Due soon',LATER:'Upcoming',NO_DATE:'No required date'};
  const DEV={ 'DEV-A':{name:'User A',location:'PHILFOODS'},'DEV-B':{name:'User B',location:'MSG WAREHOUSE'},'DEV-C':{name:'User C',location:'BREAD STORE'} };
  const LS={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}},remove(k){try{localStorage.removeItem(k)}catch{}}};
  const DEVICE_KEY='pd.device.v1', DEMO_KEY='pd.demo.v1', VIEW_KEY='pd.view.v1';
  const isToken=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,24}\.[a-f0-9]{64}$/.test(x);
  let token=null, demo='DEV-A',data=null,filter='ALL',view=LS.get(VIEW_KEY)==='table'?'table':'cards',loading=false,ackBusy=false,epoch=0,installPrompt=null,reg=null;
  const incoming=new URL(location.href).searchParams.get('d');
  if(incoming!==null){
    if(isToken(incoming)){token=incoming;LS.set(DEVICE_KEY,token);}
    else if(DEV[incoming]){LS.remove(DEVICE_KEY);LS.set(DEMO_KEY,incoming);}
    else {LS.remove(DEVICE_KEY);token='invalid';}
    const url=new URL(location.href);url.searchParams.delete('d');history.replaceState(null,'',url.pathname+url.search+url.hash);
  }else{const saved=LS.get(DEVICE_KEY);if(isToken(saved))token=saved;}
  demo=DEV[LS.get(DEMO_KEY)]?LS.get(DEMO_KEY):'DEV-A';
  function text(el,value){el.textContent=value??'';return el}
  function node(tag,cls,value){const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)text(el,value);return el}
  function keyFor(device,day){return 'pd.seen.'+device+'.'+day}
  function currentDay(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).reduce((o,p)=>(o[p.type]=p.value,o),{});}
  function demoDate(){const d=currentDay();return d.year+'-'+d.month+'-'+d.day}
  function addDays(key,delta){return new Date(Date.parse(key+'T00:00:00Z')+delta*86400000).toISOString().slice(0,10)}
  function fmt(key){if(!key)return '—';const [y,m,d]=key.split('-');return Number(m)+'/'+Number(d)+'/'+y}
  function readable(key){if(!key)return '—';return new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric',year:'numeric'}).format(new Date(key+'T00:00:00Z'))}
  function tier(days){return days===null?'NO_DATE':days<0?'OVERDUE':days===0?'TODAY':days<=2?'SOON':'LATER'}
  function relative(r){const d=r.days_left;return d===null?'No date':d<0?Math.abs(d)+'d overdue':d===0?'Due today':d===1?'Tomorrow':'In '+d+'d'}
  function demoData(){
    const day=demoDate(),device=DEV[demo],l=device.location;
    const fixtures={
      'DEV-A':[['MRIF #DEMO-01','PM00001972','Sample packaging film',7500,'PCS',-4,'URGENT!','For Issue','Machine testing'],['MRS #DEMO-02','HS00000051','Hand soap',8,'GAL',0,'Completed','Ready for pick-up','Cleaning supplies'],['MRIF #DEMO-03','PM00001695','Packaging tape',24,'PCS',2,'In progress','Pending','Packaging supply'],['PRIF #DEMO-04','DEMO-BREAD','Sample bread allocation',12,'BOXES',4,'Completed','For Issue','Dispatch']],
      'DEV-B':[['MRIF #DEMO-05','PS00000002','Knitted gloves',300,'PR',-2,'In progress','Pending','Peak season'],['MRS #DEMO-06','HS00000144','Initial hand soap',4,'GAL',1,'Completed','For Issue','Cleaning'],['MRIF #DEMO-07','DEMO-UNK','Packaging sample',10,'PCS',null,'In progress','Pending','Date to verify']],
      'DEV-C':[['PRIF #DEMO-08','HMHS 5+1','Happy Mie Hot & Spicy 5+1',120,'PCS',-1,'Completed','For Issue','Selling'],['PRIF #DEMO-09','DEMO-TOAST','Sample toast products',36,'BOXES',0,'Completed','Ready for pick-up','Selling']]
    };
    const rows=fixtures[demo].map((v,i)=>({source_row:i+3,form:v[0],item_code:v[1],description:v[2],quantity:v[3]+' '+v[4],days_left:v[5],
      required_date:v[5]===null?null:addDays(day,v[5]),required_date_display:v[5]===null?'':fmt(addDays(day,v[5])),location:l,approval:v[6],status:v[7],reason:v[8],urgency:tier(v[5]),urgent:v[6]==='URGENT!',priority:v[6]==='URGENT!'?0:v[7]==='Ready for pick-up'?1:v[6]==='In progress'?2:3}));
    rows.sort((a,b)=>TIERS.indexOf(a.urgency)-TIERS.indexOf(b.urgency)||(a.required_date||'9999').localeCompare(b.required_date||'9999')||a.priority-b.priority);
    const summary={overdue:0,today:0,soon:0,later:0,no_date:0,total:rows.length,urgent:0,urgent_overdue:0,oldest_overdue_date:null};
    rows.forEach(r=>{summary[r.urgency.toLowerCase()]++;if(r.urgent)summary.urgent++;if(r.urgency==='OVERDUE'){if(r.urgent)summary.urgent_overdue++;summary.oldest_overdue_date??=r.required_date}});
    const p=[];if(summary.overdue)p.push(summary.overdue+' OVERDUE ('+fmt(summary.oldest_overdue_date)+')');if(summary.today)p.push(summary.today+' due today');summary.push_text=p.join(' + ')||'No overdue or due-today items';
    return {ok:true,demo:true,device_id:demo,device_label:demo,user_name:device.name,location_filter:l,generated_at:new Date().toISOString(),date_key:day,timezone:'Asia/Manila',summary,rows,seen_today:LS.get(keyFor(demo,day))==='seen'};
  }
  async function api(method,body) {
    if(!CFG.API_URL)throw new Error('API URL not configured. Contact the administrator.');
    const url=new URL(CFG.API_URL,location.href);
    if(method==='GET')url.searchParams.set('d',token);
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),20000);
    try {
      const opts={method,cache:'no-store',redirect:'follow',credentials:'omit',referrerPolicy:'no-referrer',signal:ctrl.signal};
      if(method==='POST'){opts.headers={'Content-Type':'text/plain;charset=UTF-8'};opts.body=JSON.stringify(body);}
      const r=await fetch(url,opts);if(!r.ok)throw new Error('Service returned HTTP '+r.status);
      const v=await r.json();if(!v.ok){const e=new Error(v.message||'Request rejected.');e.code=v.error;throw e;}
      return v;
    }finally{clearTimeout(timer)}
  }
  function error(msg){text($('error'),msg);$('error').classList.toggle('hide',!msg)}
  function setSync(msg){text($('syncLabel'),msg)}
  async function refresh(){
    if(loading)return;const gen=epoch;
    loading=true;$('refreshBtn').disabled=true;
    setSync('Refreshing…');error('');
    try{
      const response=token?await api('GET'):demoData();
      if(gen!==epoch)return;
      if(!Array.isArray(response.rows)||!response.summary||!/^\d{4}-\d{2}-\d{2}$/.test(response.date_key))throw new Error('Invalid dashboard response.');
      data=response;
      if(token&&data.seen_today)LS.set(keyFor(token,data.date_key),'seen');
      if(token&&!data.seen_today&&LS.get(keyFor(token,data.date_key))==='seen')LS.remove(keyFor(token,data.date_key));
      render();setSync(token?'Live • '+new Date(data.generated_at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):'Demo');
      // Pending local acknowledgement requires the user to review the refreshed snapshot and retry.
    }catch(e){
      if(gen!==epoch)return;
      if(e.code==='INVALID_DEVICE'||e.code==='UNAUTHORIZED'){data=null;render();error(e.message);}
      else{error(data?'Refresh failed. Showing last loaded records; acknowledgement requires connection.':'Cannot load dashboard. Check connection and device link. '+(e.name==='AbortError'?'Request timed out.':e.message));}
      setSync('Not refreshed');
    }finally{loading=false;$('refreshBtn').disabled=false;if(gen!==epoch)void refresh();}
  }
  function getSeen(){if(!data)return 'unseen';if(data.seen_today)return 'seen';return LS.get(keyFor(token||demo,data.date_key))==='pending'?'pending':'unseen'}
  function render(){
    $('demoNotice').classList.toggle('hide',!!token);$('demoControls').classList.toggle('hide',!!token);
    $('deviceBadge').textContent=data?.device_label||(token&&isToken(token)?token.split('.')[0]:token?'INVALID':demo);
    $('identity').textContent=data?data.user_name+' · '+data.location_filter:token?'Assigned device · Awaiting connection':'Demo';
    $('dateLabel').textContent=data?readable(data.date_key)+' · '+data.timezone:'No dashboard loaded';
    const seen=getSeen(),pill=$('seenPill');pill.className='status-pill '+(seen==='seen'?'seen':seen==='pending'?'pending':'');pill.textContent=seen==='seen'?'✓ Seen today':seen==='pending'?'Awaiting confirmation':'Unseen today';
    const s=data?.summary||{};for(const [id,k] of [['cOverdue','overdue'],['cToday','today'],['cSoon','soon'],['cAll','total']])text($(id),s[k]||0);
    text($('pushText'),s.push_text||'No dashboard data');
    document.querySelectorAll('.chip').forEach(b=>{const active=b.dataset.filter===filter;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
    document.querySelectorAll('[data-demo]').forEach(b=>b.classList.toggle('selected',b.dataset.demo===demo));
    $('cardsBtn').classList.toggle('active',view==='cards');$('tableBtn').classList.toggle('active',view==='table');
    $('cardsBtn').setAttribute('aria-pressed',String(view==='cards'));$('tableBtn').setAttribute('aria-pressed',String(view==='table'));
    $('ackBtn').disabled=!data||ackBusy||seen==='seen';
    text($('ackBtn'),seen==='seen'?'✓ Daily Dashboard Seen':ackBusy?'Recording acknowledgement…':seen==='pending'?'Retry acknowledgement':'Mark Daily Dashboard Seen');
    text($('ackHint'),seen==='seen'?'Daily acknowledgement recorded.':seen==='pending'?'Not yet confirmed by server.':'Acknowledges the entire dashboard for this device.');
    renderRecords();
    const redacted=data?{...data,device_id:data.device_label,receipt_token:data.receipt_token?'[redacted]':undefined}:null;
    text($('payload'),redacted?JSON.stringify(redacted,null,2):'No response data.');
    $('enablePush').disabled=!token||!isToken(token)||!data||!CFG.VAPID_PUBLIC_KEY;
    $('disablePush').disabled=!token||!isToken(token)||!data;
  }
  function renderRecords(){
    const host=$('records');host.replaceChildren();
    const rows=(data?.rows||[]).filter(r=>filter==='ALL'||r.urgency===filter);
    text($('recordHeading'),(filter==='ALL'?'Pending items':TITLES[filter])+ ' · '+rows.length);
    if(!rows.length){const empty=node('div','empty');empty.append(node('strong','',data?'No items in this view':'Dashboard not available'),node('span','',data?'Choose another urgency filter or refresh.':'Open an assigned device link or use a demo device.'));host.append(empty);return}
    if(view==='table'){
      const wrap=node('div','table-wrap'),tbl=node('table'),thead=node('thead'),tr=node('tr');
      ['Urgency / date','Form','Location','Item code','Description','Quantity','Reason','Approval','Status'].forEach(x=>tr.append(node('th','',x)));thead.append(tr);tbl.append(thead);
      const tbody=node('tbody');rows.forEach(r=>{const row=node('tr',TIERS.includes(r.urgency)?r.urgency:'NO_DATE');
        [relative(r)+' · '+(r.required_date_display||'—'),r.form,r.location,r.item_code,r.description,r.quantity,r.reason,(r.urgent?'URGENT! · ':'')+(r.approval||'—'),r.status||'—'].forEach(x=>row.append(node('td','',x)));tbody.append(row);});
      tbl.append(tbody);wrap.append(tbl);host.append(wrap);return;
    }
    for(const t of TIERS){const group=rows.filter(r=>r.urgency===t);if(!group.length)continue;
      const section=node('section','bucket '+t),head=node('div','bucket-head');head.append(node('h4','',TITLES[t]),node('span','',group.length));section.append(head);
      const cards=node('div','cards');for(const r of group){const card=node('article','card '+t),top=node('div','card-top'),left=node('div');left.append(node('span','form-label',r.form),node('span','location',r.location));top.append(left,node('span','date-badge',relative(r)));
        card.append(top,node('div','desc',r.description||'No description'));
        const info=node('div','details');info.append(node('span','code',r.item_code),node('span','qty',r.quantity||'—'),node('span','','Required: '+(r.required_date_display||'—')));card.append(info);
        const tags=node('div','statusline');if(r.urgent)tags.append(node('span','mini urgent','URGENT!'));tags.append(node('span','mini','Approval: '+(r.approval||'—')),node('span','mini open','Status: '+(r.status||'—')));card.append(tags);
        if(r.reason)card.append(node('p','reason',r.reason));cards.append(card);
      }section.append(cards);host.append(section);
    }
  }
  async function acknowledge(){
    if(!data||ackBusy||data.seen_today)return;
    const gen=epoch,device=token||demo,day=data.date_key,ticket=data.receipt_token;
    ackBusy=true;LS.set(keyFor(device,day),'pending');render();
    try{
      if(!token){LS.set(keyFor(device,day),'seen');data.seen_today=true;return}
      const v=await api('POST',{event:'ack_receipt',device_id:token,receipt_token:ticket});
      if(v.seen_today!==true||v.date_key!==day)throw new Error('Receipt was not confirmed.');
      LS.set(keyFor(device,day),'seen');if(gen===epoch&&data?.date_key===day){data.seen_today=true;error('');}
    }catch(e){if(gen===epoch){
      if(e.code==='INVALID_DEVICE'){data=null;LS.remove(keyFor(device,day));}
      else if(e.code==='STALE_RECEIPT'||e.code==='INVALID_RECEIPT'){LS.remove(keyFor(device,day));}
      error('Acknowledgement not confirmed. '+e.message);
    }}finally{ackBusy=false;if(gen===epoch)render();}
  }
  function switchDemo(id){if(token||!DEV[id])return;epoch++;demo=id;LS.set(DEMO_KEY,id);data=null;filter='ALL';render();void refresh()}
  function setView(v){view=v;LS.set(VIEW_KEY,v);render()}
  $('filters').addEventListener('click',e=>{const b=e.target.closest('button[data-filter]');if(b){filter=b.dataset.filter;render()}});
  $('assignBtn').addEventListener('click',()=>{
    if(token)return;
    let v=$('assignedLink').value.trim();$('assignedLink').value='';
    if(!isToken(v)){try{const u=new URL(v);if(u.protocol!=='https:')throw new Error();v=u.searchParams.get('d');}catch{v='';}}
    if(!isToken(v)){error('Paste a valid assigned device link.');return;}
    epoch++;token=v;LS.set(DEVICE_KEY,v);data=null;filter='ALL';render();void refresh();
  });
  $('demoButtons').addEventListener('click',e=>{const b=e.target.closest('button[data-demo]');if(b)switchDemo(b.dataset.demo)});
  $('cardsBtn').addEventListener('click',()=>setView('cards'));$('tableBtn').addEventListener('click',()=>setView('table'));
  $('refreshBtn').addEventListener('click',refresh);$('ackBtn').addEventListener('click',acknowledge);
  $('copyPayload').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('payload').textContent);text($('copyPayload'),'Copied');setTimeout(()=>text($('copyPayload'),'Copy redacted JSON'),1400)}catch{error('Copy failed. Select the displayed JSON manually.')}});
  $('forgetBtn').addEventListener('click',async()=>{if(!confirm('Forget this device on this browser? Ask your administrator to revoke the private device link if it is lost.'))return;
    if(token&&isToken(token)){try{if(reg){const sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe();}await api('POST',{event:'unsubscribe_push',device_id:token})}catch{ /* Still remove local token; admin must revoke server-side. */ }}
    if(token){try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k&&k.startsWith('pd.seen.'+token+'.'))LS.remove(k);}}catch{}}
    LS.remove(DEVICE_KEY);epoch++;token=null;data=null;filter='ALL';render();void refresh();
  });
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e});
  $('installBtn').addEventListener('click',async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;}else{text($('notificationStatus'),'Use your browser menu → Install app or Add to Home Screen. On iOS, use Share → Add to Home Screen.')}});
  const fromB64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
  function notifyText(s){text($('notificationStatus'),s)}
  $('enablePush').addEventListener('click',async()=>{if(!token||!data||!CFG.VAPID_PUBLIC_KEY)return;
    try{if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window))throw new Error('This browser does not support web push.');
      const perm=await Notification.requestPermission();if(perm!=='granted')throw new Error('Notification permission not granted.');
      reg=reg||await navigator.serviceWorker.ready;let sub=await reg.pushManager.getSubscription();
      if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:fromB64(CFG.VAPID_PUBLIC_KEY)});
      const resp=await api('POST',{event:'subscribe_push',device_id:token,subscription:sub.toJSON()});
      if(!resp.subscribed)throw new Error('Subscription not confirmed.');
      notifyText('Notifications enabled. Morning delivery requires the configured server-side sender.');
    }catch(e){notifyText('Notifications not confirmed: '+e.message)}
  });
  $('disablePush').addEventListener('click',async()=>{if(!token)return;try{
    if(reg){let sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe();}
    const v=await api('POST',{event:'unsubscribe_push',device_id:token});if(v.subscribed!==false)throw new Error('Removal not confirmed.');notifyText('Notifications disabled.');
  }catch(e){notifyText('Removal not confirmed: '+e.message)}});
  if('serviceWorker'in navigator&&window.isSecureContext)navigator.serviceWorker.register('./sw.js').then(r=>{reg=r;if(!CFG.VAPID_PUBLIC_KEY)notifyText('Push sender not configured. Installable dashboard and email escalation are available.');}).catch(()=>notifyText('Service worker unavailable; install and push may not work.'));
  else notifyText('HTTPS is required for app installation and Web Push.');
  window.addEventListener('online',refresh);
  window.addEventListener('offline',()=>{setSync('Offline');error('Offline. Only previously loaded records are available; acknowledgement will need server confirmation.');});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refresh()});
  setInterval(()=>{if(document.visibilityState==='visible'&&navigator.onLine)void refresh()},Math.max(60000,Number(CFG.POLL_INTERVAL_MS)||120000));
  render();void refresh();
})();

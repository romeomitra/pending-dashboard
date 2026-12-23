'use strict';
(() => {
  const CFG=window.PENDING_CONFIG||{},$=id=>document.getElementById(id);
  const TIERS=['OVERDUE','TODAY','SOON','LATER','NO_DATE'];
  const TITLES={OVERDUE:'Overdue',TODAY:'Due today',SOON:'Due soon',LATER:'Upcoming',NO_DATE:'No required date'};
  const DEMOS={'DEV-A':{name:'User A',location:'PHILFOODS'},'DEV-B':{name:'User B',location:'MSG WAREHOUSE'},'DEV-C':{name:'User C',location:'BREAD STORE'}};
  const LS={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v);return localStorage.getItem(k)===String(v)}catch{return false}},remove(k){try{localStorage.removeItem(k)}catch{}}};
  const DEVICE_KEY='pd.device.v1', BROWSER_KEY='pd.browser.enroll.v1', NAME_KEY='pd.enroll.name.v1', VIEW_KEY='pd.view.v1', WANT_KEY='pd.push.wanted.v1';
  const isToken=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,24}\.[a-f0-9]{64}$/.test(x);
  const isKey=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
  let token=null,demo=null,data=null,filter='ALL',view=LS.get(VIEW_KEY)==='table'?'table':'cards',loading=false,registerBusy=false,ackBusy=false,epoch=0,installPrompt=null,reg=null,regPromise=null,pushBusy=false,pushConfirmed=false,activity=false;
  let observer=null,viewTimers=new Map(),viewQueue=new Map(),viewSent=new Set(),viewBusy=false,viewFlushTimer=null,ackTimer=null,viewDay='';
  let activityDay='',activityKind='daily',activityOffset=0,activitySerial=0,activityTotal=0;
  // Retain only the signed operator session in this app/tab's sessionStorage; never in localStorage.
  const OPERATOR_KEY='pd.operator.session.v1';
  let sharedType='',sharedLabel='',sharedLocation='',operatorSession='',operatorExpires=0,operatorBusy=false;
  const isSharedType=t=>t==='TABLET'||t==='SCANNER';
  const sharedLocked=()=>!!sharedType&&!operatorSession;
  const url=new URL(location.href),incoming=url.searchParams.get('d');
  if(incoming!==null){
    if(isToken(incoming)){token=incoming;LS.set(DEVICE_KEY,token);}
    else if(DEMOS[incoming]){demo=incoming;}
    else {token='invalid';}
    url.searchParams.delete('d');
    history.replaceState(null,'',url.pathname+url.search+url.hash);
  }else{
    const saved=LS.get(DEVICE_KEY);if(isToken(saved))token=saved;
    else if(url.searchParams.get('demo')==='1')demo='DEV-A';
  }
  function clearOperatorSession(){
    operatorSession='';operatorExpires=0;
    try{sessionStorage.removeItem(OPERATOR_KEY)}catch{}
  }
  function saveOperatorSession(){
    if(!isToken(token)||!isSharedType(sharedType)||!operatorSession)return;
    try{sessionStorage.setItem(OPERATOR_KEY,JSON.stringify({device:token,type:sharedType,label:sharedLabel,location:sharedLocation,session:operatorSession,expires:operatorExpires}))}catch{}
  }
  function restoreOperatorSession(){
    // A normal new navigation (including a new tab copied from an opener) starts locked.
    // Only a reload of this session may reuse the stored, still-unexpired signed token.
    try{
      const perf=window.performance,nav=perf?.getEntriesByType?.('navigation')?.[0]?.type||(perf?.navigation?.type===1?'reload':'navigate');
      const saved=JSON.parse(sessionStorage.getItem(OPERATOR_KEY)||'null');
      if(nav!=='reload'||!isToken(token)||!saved||saved.device!==token||!isSharedType(saved.type)||
        typeof saved.session!=='string'||!saved.session||saved.session.length>1800||!Number.isFinite(saved.expires)||saved.expires<=Date.now()){
        clearOperatorSession();return;
      }
      sharedType=saved.type;sharedLabel=String(saved.label||'');sharedLocation=String(saved.location||'');
      operatorSession=saved.session;operatorExpires=saved.expires;
    }catch{clearOperatorSession()}
  }
  function text(el,value){el.textContent=value??'';return el}
  function node(tag,cls,value){const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)text(el,value);return el}
  function show(id,on=true){$(id).classList.toggle('hide',!on)}
  function error(msg){text($('error'),msg);show('error',!!msg)}
  function setSync(msg){text($('syncLabel'),msg)}
  function currentDay(){const d=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).reduce((o,p)=>(o[p.type]=p.value,o),{});return d.year+'-'+d.month+'-'+d.day}
  function addDays(key,n){return new Date(Date.parse(key+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)}
  const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  function fmt(key){if(!/^\d{4}-\d{2}-\d{2}$/.test(key||''))return '—';const [y,m,d]=key.split('-'),month=MONTHS[Number(m)-1];return month?d+'-'+month+'-'+y:'—'}
  function parseDisplay(s){const m=/^(\d{2})-([A-Za-z]{3}|\d{2})-(\d{4})$/.exec(s.trim());if(!m)return null;const month=/^\d{2}$/.test(m[2])?Number(m[2]):MONTHS.findIndex(x=>x.toLowerCase()===m[2].toLowerCase())+1;if(month<1||month>12)return null;const k=m[3]+'-'+String(month).padStart(2,'0')+'-'+m[1],d=new Date(k+'T00:00:00Z');return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===k?k:null}
  function rowDate(r){return fmt(r.required_date)}
  function relative(r){const d=r.days_left;return d===null?'No date':d<0?Math.abs(d)+'d overdue':d===0?'Due today':d===1?'Tomorrow':'In '+d+'d'}
  function demoData(){
    const day=currentDay(),d=DEMOS[demo],rows=[[-4,'MRIF #DEMO-01','Package film','PM00001972','7,500 PCS','In progress','For Issue'],[0,'PRIF #DEMO-02','Sample bread allocation','DEMO-BREAD','12 BOX','URGENT!','Pending'],[2,'MRS #DEMO-03','Hand soap','HS00000051','8 GAL','Completed','Ready for pick-up'],[4,'MRIF #DEMO-04','Packaging tape','PM00001695','24 PCS','In progress','Pending']].map((a,i)=>({form:a[1],description:a[2],item_code:a[3],quantity:a[4],approval:a[5],status:a[6],location:d.location,reason:'',required_date:addDays(day,a[0]),days_left:a[0],urgency:a[0]<0?'OVERDUE':a[0]===0?'TODAY':a[0]<=2?'SOON':'LATER',urgent:a[5]==='URGENT!'}));
    return {ok:true,demo:true,user_name:d.name,device_label:demo,location_filter:d.location,date_key:day,generated_at:new Date().toISOString(),summary:{total:4,overdue:1,today:1,soon:1,oldest_overdue_date:rows[0].required_date},rows,seen_today:false};
  }
  async function api(method,body) {
    if(!CFG.API_URL)throw new Error('Service not configured. Contact the administrator.');
    const u=new URL(CFG.API_URL,location.href);
    if(method==='GET')u.searchParams.set('d',token);
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),40000);
    try{
      const opts={method,cache:'no-store',redirect:'follow',credentials:'omit',referrerPolicy:'no-referrer',signal:ctrl.signal};
      if(method==='POST'){opts.headers={'Content-Type':'text/plain;charset=UTF-8'};opts.body=JSON.stringify(body)}
      const r=await fetch(u,opts),v=await r.json().catch(()=>null);
      if(!v||!v.ok){const e=new Error(v?.message||'Service returned HTTP '+r.status);e.code=v?.error;throw e}return v;
    }finally{clearTimeout(timer)}
  }
  function browserKey(){
    let k=LS.get(BROWSER_KEY);if(isKey(k))return k;
    if(!window.crypto||!window.crypto.getRandomValues)throw new Error('Secure browser setup is unavailable.');
    k=Array.from(window.crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
    if(!LS.set(BROWSER_KEY,k))throw new Error('Allow browser storage before registering this device.');
    return k;
  }
  function pendingPushText(s){
    const p=[];if(s.overdue)p.push(s.overdue+' overdue'+(s.oldest_overdue_date?' ('+fmt(s.oldest_overdue_date)+')':''));if(s.today)p.push(s.today+' due today');
    return p.join(' + ')|| (s.soon?s.soon+' due in next 2 days':'No overdue or due-today items');
  }
  function notifyText(s){text($('notificationStatus'),s)}
  function pushSupport(){return !!(window.isSecureContext&&'Notification'in window&&'serviceWorker'in navigator&&'PushManager'in window&&CFG.VAPID_PUBLIC_KEY)}
  function askPermission(){
    // Invoke directly from the submit/click gesture before any network await.
    if(!pushSupport())return Promise.resolve('unsupported');
    try{return Notification.permission==='default'?Promise.resolve(Notification.requestPermission()).catch(()=> 'default'):Promise.resolve(Notification.permission)}catch{return Promise.resolve('default')}
  }
  const fromB64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
  async function swReady(){
    if(!regPromise)throw new Error('Web Push is not supported in this browser.');
    await regPromise;
    let timer;
    try{return await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Service worker not ready. Try again.')),12000)})])}finally{clearTimeout(timer)}
  }
  async function prepareSubscription(permission){
    const perm=await permission;
    if(perm!=='granted')throw new Error(perm==='unsupported'?'Add to Home Screen on iPhone/iPad, or use a supported HTTPS browser.':perm==='denied'?'Notifications blocked. Allow them in browser or device settings.':'Notification permission not granted.');
    reg=await swReady();
    let sub=await reg.pushManager.getSubscription();
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:fromB64(CFG.VAPID_PUBLIC_KEY)});
    return sub;
  }
  async function bindSubscription(device,sub){
    if(device!==token||!isToken(device))return;
    const r=await api('POST',{event:'subscribe_push',device_id:device,subscription:sub.toJSON()});
    if(!r.subscribed)throw new Error('Subscription not confirmed.');
    if(device!==token)return;
    pushConfirmed=true;if(data)data.push_subscribed=true;LS.set(WANT_KEY,device);notifyText('Notifications enabled');renderPush();
  }
  function renderPush(){
    show('quickEnable',!!(isToken(token)&&data&&!pushConfirmed));$('quickEnable').disabled=pushBusy;
    $('enablePush').disabled=!isToken(token)||!data||pushBusy||pushConfirmed;
    $('disablePush').disabled=!isToken(token)||!data||pushBusy||!pushConfirmed;
  }
  async function checkPush(){
    if(!isToken(token)||!data||pushBusy)return;
    const d=token;
    try{
      if(!pushSupport()){pushConfirmed=false;notifyText('Notifications unavailable here. Install on a supported browser.');return}
      const r=await swReady(),sub=await r.pushManager.getSubscription();if(d!==token)return;
      pushConfirmed=!!(data?.push_subscribed&&sub&&Notification.permission==='granted');
      if(pushConfirmed){notifyText('Notifications enabled');return}
      notifyText(Notification.permission==='denied'?'Notifications blocked. Change browser permissions.':'Notifications not enabled');
      if(LS.get(WANT_KEY)===d&&Notification.permission==='granted'&&navigator.onLine){pushBusy=true;const p=await prepareSubscription(Promise.resolve('granted'));await bindSubscription(d,p)}
    }catch(e){if(d===token){pushConfirmed=false;notifyText('Notification setup incomplete. Tap Enable to retry.')}}finally{if(d===token){pushBusy=false;renderPush()}}
  }
  async function enablePush(){
    if(!isToken(token)||pushBusy)return;
    const d=token,permission=askPermission();pushBusy=true;LS.set(WANT_KEY,d);renderPush();notifyText('Setting up notifications…');
    try{await bindSubscription(d,await prepareSubscription(permission))}catch(e){if(d===token){pushConfirmed=false;notifyText(e.message||'Could not enable notifications.')}}finally{if(d===token){pushBusy=false;renderPush()}}
  }
  async function register(e){
    e.preventDefault();if(registerBusy||token||demo)return;
    const name=$('userName').value.trim().replace(/ +/g,' ');
    if(!name||name.length>80){error('Enter your name.');return}
    let key;try{key=browserKey();LS.set(NAME_KEY,name)}catch(err){error(err.message);return}
    const permission=askPermission(); // Direct gesture: do not move after the API request.
    const subPromise=prepareSubscription(permission).then(sub=>({sub}),err=>({err}));
    registerBusy=true;pushBusy=true;$('registerBtn').disabled=true;text($('registerBtn'),'Registering device…');error('');
    try{
      const r=await api('POST',{event:'register_device',user_name:name,browser_key:key});
      if(!isToken(r.device_id))throw new Error('Registration was not confirmed.');
      token=r.device_id;
      if(!LS.set(DEVICE_KEY,token)){token=null;throw new Error('Device registered but storage failed. Enable storage and retry with the same name.')}
      LS.remove(NAME_KEY);LS.set(WANT_KEY,token);epoch++;data=null;filter='ALL';render();void refresh();
      const result=await subPromise;
      if(result.err){notifyText(result.err.message);pushConfirmed=false;}
      else await bindSubscription(token,result.sub);
    }catch(err){if(isToken(token)){notifyText('Notifications not confirmed: '+err.message);pushConfirmed=false;}else error(err.message||'Registration failed. Please retry.')}finally{
      registerBusy=false;pushBusy=false;$('registerBtn').disabled=false;text($('registerBtn'),'Get started · Enable alerts');renderPush();
    }
  }
  function lockOperator(meta,reason,flush=false){
    const wasLocked=sharedLocked();
    if(meta?.device_type&&isSharedType(meta.device_type))sharedType=meta.device_type;
    if(meta?.device_label)sharedLabel=meta.device_label;
    if(meta?.location_filter)sharedLocation=meta.location_filter;
    if(!sharedType)return;
    if(flush&&viewQueue.size)void flushViews(); // Captures the current session before clearing it.
    if(operatorSession||data||operatorBusy)epoch++;
    clearOperatorSession();data=null;activity=false;filter='ALL';viewDay='';
    clearViewObserver();viewQueue.clear();viewSent.clear();
    if(viewFlushTimer){clearTimeout(viewFlushTimer);viewFlushTimer=null}
    if(ackTimer){clearTimeout(ackTimer);ackTimer=null}
    if(!meta||!wasLocked||reason)$('operatorName').value='';$('records').replaceChildren();$('activityList').replaceChildren();
    $('operatorDevice').textContent=[sharedLabel,sharedType,sharedLocation].filter(Boolean).join(' · ');
    error(reason||'');render();
  }
  function applyDashboard(response){
    if(!Array.isArray(response.rows)||!response.summary||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(response.date_key))throw new Error('Invalid dashboard response.');
    if(isSharedType(response.device_type)){
      if(!operatorSession)throw new Error('Operator session not confirmed.');
      sharedType=response.device_type;sharedLabel=response.device_label;sharedLocation=response.location_filter;saveOperatorSession();
    }else{sharedType='';sharedLabel='';sharedLocation='';clearOperatorSession();}
    if(viewDay!==response.date_key){viewDay=response.date_key;clearViewObserver();viewQueue.clear();viewSent.clear()}
    data=response;if(!data.can_manage_views)activity=false;
    render();setSync(demo?'Demo':('Updated '+new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(data.generated_at))));
    if(!demo)void checkPush();
    scheduleSeen();
  }
  async function openOperator(e){
    e.preventDefault();if(!sharedLocked()||!isToken(token)||operatorBusy||!visible())return;
    const name=$('operatorName').value.trim();if(!name||name.length>80){error('Enter your name.');return}
    const gen=epoch,d=token;let recheck=false;operatorBusy=true;$('operatorBtn').disabled=true;text($('operatorBtn'),'Opening…');error('');
    try{
      const r=await api('POST',{event:'start_operator_session',device_id:d,operator_name:name});
      if(gen!==epoch||d!==token)return;
      if(typeof r.operator_session!=='string'||!r.operator_session||!isSharedType(r.device_type)||!Number.isFinite(r.operator_expires_at))throw new Error('Operator session not confirmed.');
      operatorSession=r.operator_session;operatorExpires=r.operator_expires_at;$('operatorName').value='';
      try{applyDashboard(r)}catch(err){lockOperator(r,err.message||'Could not open dashboard.');}
    }catch(err){
      if(gen!==epoch)return;
      if(err.code==='NOT_SHARED'){sharedType='';sharedLabel='';sharedLocation='';clearOperatorSession();render();recheck=true}
      else error(err.message||'Could not start your session. Please retry.');
    }finally{operatorBusy=false;$('operatorBtn').disabled=false;text($('operatorBtn'),'Open dashboard');if(recheck)void refresh()}
  }
  async function refresh(){
    if(loading||operatorBusy||(!token&&!demo))return;
    if(operatorSession&&Date.now()>=operatorExpires){lockOperator(null,'Session expired. Enter your name again.');return}
    const gen=epoch;loading=true;$('refreshBtn').disabled=true;setSync('Refreshing…');error('');
    try{
      const response=demo?demoData():operatorSession?await api('POST',{event:'operator_dashboard',device_id:token,operator_session:operatorSession}):await api('GET');
      if(gen!==epoch)return;
      if(response.requires_operator===true&&isSharedType(response.device_type)){lockOperator(response);return}
      applyDashboard(response);
    }catch(e){
      if(gen!==epoch)return;
      if(e.code==='OPERATOR_REQUIRED'){if(sharedType){lockOperator(null,e.message)}else{data=null;render();error(e.message)}}
      else if(e.code==='INVALID_DEVICE'||e.code==='UNAUTHORIZED'){if(sharedType){lockOperator(null,e.message)}else{data=null;activity=false;clearViewObserver();viewQueue.clear();clearOperatorSession();render();error(e.message)}}
      else error(data?'Refresh failed. Showing last loaded records.':'Could not load dashboard. '+(e.name==='AbortError'?'Request timed out.':e.message));
      setSync('Not refreshed');
    }finally{loading=false;$('refreshBtn').disabled=false;if(gen!==epoch&&!sharedLocked()&&!operatorBusy&&token)void refresh()}
  }
  function renderSeen(){
    const p=$('seenPill');p.className='status-pill '+(data?.seen_today?'seen':ackBusy?'pending':'');text(p,data?.seen_today?'Viewed today':ackBusy?'Recording view…':data?'Viewing':'Loading');show('seenPill',!!(token||demo)&&!sharedLocked());
  }
  function render(){
    const connected=!!(token||demo),locked=sharedLocked();show('welcome',!connected);show('operatorWelcome',connected&&locked);show('dashboard',connected&&!locked);show('refreshBtn',connected&&!locked);show('demoNotice',!!demo);show('switchOperator',connected&&!locked&&!!sharedType);
    text($('identity'),data?data.user_name+' · '+data.location_filter:locked?'Shared device':connected?'Connecting…':'Operations monitoring');
    renderSeen();if(!connected||locked){clearViewObserver();return}
    text($('dateLabel'),data?fmt(data.date_key):'—');const s=data?.summary||{};for(const [id,k] of [['cOverdue','overdue'],['cToday','today'],['cSoon','soon'],['cAll','total']])text($(id),s[k]||0);
    text($('pushText'),data?pendingPushText(s):'Daily pending alerts');
    text($('deviceInfo'),data?'Device: '+data.device_label+' · '+(data.device_type||'PERSONAL'):'Device not connected');
    const isAdmin=!!data?.can_manage_views;show('adminNav',isAdmin);if(!isAdmin)activity=false;
    show('dashboardContent',!activity);show('activityContent',activity);
    $('dashboardTab').classList.toggle('active',!activity);$('activityTab').classList.toggle('active',activity);
    document.querySelectorAll('[data-filter]').forEach(b=>{const on=b.dataset.filter===filter;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))});
    for(const [id,v] of [['cardsBtn','cards'],['tableBtn','table']]){$(id).classList.toggle('active',view===v);$(id).setAttribute('aria-pressed',String(view===v))}
    renderPush();if(activity)clearViewObserver();else renderRecords();
  }
  function renderRecords(){
    clearViewObserver();
    const host=$('records');host.replaceChildren();
    const rows=(data?.rows||[]).filter(r=>filter==='ALL'||r.urgency===filter);
    text($('recordHeading'),(filter==='ALL'?'Pending items':TITLES[filter])+' · '+rows.length);
    if(!rows.length){const e=node('div','empty');e.append(node('strong','',data?'No items in this view':'Dashboard not available'),node('span','',data?'Select another filter.':'Refresh to reconnect.'));host.append(e);return}
    const targets=[];
    if(view==='table'){
      const wrap=node('div','table-wrap'),tbl=node('table'),thead=node('thead'),tr=node('tr');
      ['Required date','Form','Location','Item code','Description','Quantity','Approval','Status','Reason'].forEach(x=>tr.append(node('th','',x)));thead.append(tr);tbl.append(thead);
      const tbody=node('tbody');rows.forEach(r=>{const el=node('tr',TIERS.includes(r.urgency)?r.urgency:'NO_DATE');[rowDate(r)+' · '+relative(r),r.form,r.location,r.item_code,r.description,r.quantity,r.approval||'—',r.status||'—',r.reason||'—'].forEach(x=>el.append(node('td','',x)));tbody.append(el);if(r.view_token)targets.push([el,r.view_token]);});tbl.append(tbody);wrap.append(tbl);host.append(wrap);
    }else{
      for(const t of TIERS){const group=rows.filter(r=>r.urgency===t);if(!group.length)continue;
        const section=node('section','bucket '+t),head=node('div','bucket-head');head.append(node('h4','',TITLES[t]),node('span','',group.length));section.append(head);
        const cards=node('div','cards');
        for(const r of group){const card=node('article','card '+t),top=node('div','card-top'),left=node('div','card-identity'),right=node('div','date-block');left.append(node('span','form-label',r.form),node('span','location',r.location));right.append(node('span','date-badge',relative(r)),node('span','required-date',rowDate(r)));top.append(left,right);card.append(top,node('div','desc',r.description||'No description'));
          const detail=node('div','detail-row');detail.append(node('span','code',r.item_code||'—'),node('span','qty','Qty: '+(r.quantity||'—')));card.append(detail);
          const tags=node('div','statusline');if(r.urgent)tags.append(node('span','mini urgent','URGENT!'));if(r.approval&&!(r.urgent&&String(r.approval).toUpperCase()==='URGENT!'))tags.append(node('span','mini','Approval: '+r.approval));tags.append(node('span','mini open',r.status||'Status not set'));card.append(tags);
          if(r.reason)card.append(node('p','reason',r.reason));cards.append(card);if(r.view_token)targets.push([card,r.view_token]);
        }section.append(cards);host.append(section);
      }
    }
    observeViews(targets);
  }
  function clearViewObserver(){if(observer){observer.disconnect();observer=null}for(const t of viewTimers.values())clearTimeout(t);viewTimers.clear()}
  function visible(){return document.visibilityState==='visible'}
  function observeViews(targets){
    if(!isToken(token)||!data||activity||!visible()||!('IntersectionObserver'in window)||data.date_key!==currentDay())return;
    const day=data.date_key,gen=epoch,mapping=new Map(targets);
    observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const el=entry.target,ticket=mapping.get(el);
        if(!entry.isIntersecting||entry.intersectionRatio<.25){if(viewTimers.has(el)){clearTimeout(viewTimers.get(el));viewTimers.delete(el)}continue}
        if(!ticket||viewSent.has(ticket)||viewQueue.has(ticket)||viewTimers.has(el))continue;
        viewTimers.set(el,setTimeout(()=>{
          viewTimers.delete(el);
          if(gen!==epoch||!visible()||activity||data?.date_key!==day||day!==currentDay())return;
          viewQueue.set(ticket,ticket);scheduleViewFlush();
        },600));
      }
    },{threshold:[0,.25]});
    targets.forEach(([el,ticket])=>{if(!viewSent.has(ticket))observer.observe(el)});
  }
  function scheduleViewFlush(delay=250){if(viewFlushTimer||viewBusy)return;viewFlushTimer=setTimeout(()=>{viewFlushTimer=null;void flushViews()},delay)}
  async function flushViews(){
    if(viewBusy||!isToken(token)||!data||!viewQueue.size||!navigator.onLine)return;
    const d=token,gen=epoch,day=data.date_key;if(day!==currentDay()){viewQueue.clear();return}
    const batch=Array.from(viewQueue.keys()).slice(0,10);viewBusy=true;
    let retry=false;
    try{
      const r=await api('POST',{event:'request_views',device_id:d,views:batch,operator_session:operatorSession||undefined});
      if(!r.recorded)throw new Error('View not confirmed');
      if(gen===epoch&&day===data?.date_key)for(const t of batch){viewQueue.delete(t);viewSent.add(t)}
    }catch(e){
      if(gen===epoch){if(e.code==='OPERATOR_REQUIRED'&&sharedType){lockOperator(null,e.message)}else if(['INVALID_DEVICE','UNAUTHORIZED'].includes(e.code)&&sharedType){lockOperator(null,e.message)}else if(['INVALID_DEVICE','STALE_VIEW','INVALID_VIEW'].includes(e.code)){viewQueue.clear();void refresh()}else{retry=true;setSync('Views awaiting sync')}}
    }finally{viewBusy=false;if(viewQueue.size)scheduleViewFlush(retry?8000:200)}
  }
  function scheduleSeen(){
    if(!isToken(token)||!data||data.seen_today||ackBusy||ackTimer||!visible()||data.date_key!==currentDay())return;
    ackTimer=setTimeout(()=>{ackTimer=null;void acknowledge()},400);
  }
  async function acknowledge(){
    if(!isToken(token)||!data||data.seen_today||ackBusy||!visible()||data.date_key!==currentDay())return;
    const gen=epoch,day=data.date_key,d=token,ticket=data.receipt_token;ackBusy=true;renderSeen();
    try{
      const r=await api('POST',{event:'ack_receipt',device_id:d,receipt_token:ticket,operator_session:operatorSession||undefined});
      if(r.seen_today!==true||r.date_key!==day)throw new Error('View not confirmed.');
      if(gen===epoch&&data?.date_key===day)data.seen_today=true;
    }catch(e){if(gen===epoch){if(e.code==='OPERATOR_REQUIRED'&&sharedType){lockOperator(null,e.message)}else if(e.code==='INVALID_DEVICE'||e.code==='UNAUTHORIZED'){if(sharedType){lockOperator(null,e.message)}else{data=null;activity=false;clearOperatorSession();render();error(e.message)}}else if(['STALE_RECEIPT','INVALID_RECEIPT'].includes(e.code))void refresh();else setSync('View awaiting sync')}}
    finally{ackBusy=false;if(gen===epoch)renderSeen();else scheduleSeen()}
  }
  function setView(v){view=v;LS.set(VIEW_KEY,v);render()}
  function switchActivity(on){
    if(on&&!data?.can_manage_views)return;activity=on;render();
    if(on){activityDay=activityDay||data.date_key;activityOffset=0;$('activityDate').value=fmt(activityDay);void loadActivity()}
    else scheduleSeen();
  }
  async function loadActivity(){
    if(!activity||!data?.can_manage_views)return;
    const serial=++activitySerial,d=token,day=activityDay,kind=activityKind,offset=activityOffset,query=$('activitySearch').value.trim();
    text($('activitySummary'),'Loading activity…');$('activityList').replaceChildren();$('activityPrev').disabled=true;$('activityNext').disabled=true;
    $('dailyKind').classList.toggle('active',kind==='daily');$('requestKind').classList.toggle('active',kind==='requests');
    try{
      const r=await api('POST',{event:'admin_receipts',device_id:d,date_key:day,kind,offset,query});
      if(serial!==activitySerial||!activity||d!==token)return;
      activityTotal=r.total;text($('activitySummary'),r.total+' '+(kind==='daily'?'dashboard opens':'request views')+' · '+r.users+' name'+(r.users===1?'':'s')+' · '+(r.device_count??r.users)+' device'+((r.device_count??r.users)===1?'':'s'));
      const host=$('activityList');if(!r.items.length)host.append(node('div','empty','No recorded activity for this date.'));
      for(const a of r.items){const el=node('article','activity-row'),l=node('div'),right=node('div','right');l.append(node('strong','',a.user_name),node('div','muted',a.device_label));if(kind==='requests')l.append(node('div','',a.form),node('div','muted',a.location));else l.append(node('div','muted',a.total+' pending · '+a.overdue+' overdue · '+a.today+' today'));right.append(node('strong','',a.time));el.append(l,right);host.append(el)}
      text($('activityPage'),r.total?(offset+1)+'–'+Math.min(offset+r.page_size,r.total)+' of '+r.total:'0 records');
      $('activityPrev').disabled=offset===0;$('activityNext').disabled=offset+r.page_size>=r.total;
    }catch(e){if(serial===activitySerial&&activity)text($('activitySummary'),e.message||'Activity unavailable')}
  }
  function setActivityDay(day){if(!day){text($('activitySummary'),'Enter a valid date (DD-MMM-YYYY).');return}activityDay=day;$('activityDate').value=fmt(day);activityOffset=0;void loadActivity()}
  function installationHelp(){
    if(installPrompt){void installPrompt.prompt();installPrompt=null;return}
    const hint='Use your browser menu → Install app or Add to Home Screen. On iPhone/iPad use Share → Add to Home Screen, then open the installed app.';
    if(!token&&!demo)text($('registerHint'),hint);else notifyText(hint);
  }
  $('operatorForm').addEventListener('submit',openOperator);$('switchOperator').addEventListener('click',()=>lockOperator(null,'',true));
  $('registerForm').addEventListener('submit',register);$('userName').value=LS.get(NAME_KEY)||'';
  $('connectExisting').addEventListener('click',()=>{
    if(token||demo||registerBusy)return;
    let v=$('assignedLink').value.trim();$('assignedLink').value='';
    if(!isToken(v)){try{const u=new URL(v);v=u.protocol==='https:'?u.searchParams.get('d'):null}catch{v=null}}
    if(!isToken(v)){error('Paste a valid private device link.');return}
    if(!LS.set(DEVICE_KEY,v)){error('Enable browser storage to connect this device.');return}
    token=v;clearOperatorSession();epoch++;render();void refresh();
  });
  $('filters').addEventListener('click',e=>{const b=e.target.closest('button[data-filter]');if(b){filter=b.dataset.filter;render()}});
  $('cardsBtn').addEventListener('click',()=>setView('cards'));$('tableBtn').addEventListener('click',()=>setView('table'));$('refreshBtn').addEventListener('click',()=>activity?loadActivity():refresh());
  $('dashboardTab').addEventListener('click',()=>switchActivity(false));$('activityTab').addEventListener('click',()=>switchActivity(true));
  $('prevDay').addEventListener('click',()=>setActivityDay(addDays(activityDay,-1)));$('nextDay').addEventListener('click',()=>setActivityDay(addDays(activityDay,1)));$('activityLoad').addEventListener('click',()=>setActivityDay(parseDisplay($('activityDate').value)));
  $('activitySearchBtn').addEventListener('click',()=>{activityOffset=0;void loadActivity()});
  $('dailyKind').addEventListener('click',()=>{activityKind='daily';activityOffset=0;void loadActivity()});$('requestKind').addEventListener('click',()=>{activityKind='requests';activityOffset=0;void loadActivity()});
  $('activityPrev').addEventListener('click',()=>{activityOffset=Math.max(0,activityOffset-100);void loadActivity()});$('activityNext').addEventListener('click',()=>{if(activityOffset+100<activityTotal){activityOffset+=100;void loadActivity()}});
  $('quickEnable').addEventListener('click',enablePush);$('enablePush').addEventListener('click',enablePush);
  $('disablePush').addEventListener('click',async()=>{
    if(!isToken(token)||pushBusy)return;const d=token;pushBusy=true;renderPush();LS.remove(WANT_KEY);
    try{if(reg){const sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe()}const v=await api('POST',{event:'unsubscribe_push',device_id:d});if(v.subscribed!==false)throw new Error('Removal not confirmed.');pushConfirmed=false;if(data)data.push_subscribed=false;notifyText('Notifications disabled.')}
    catch(e){notifyText('Removal not confirmed: '+e.message)}finally{pushBusy=false;renderPush()}
  });
  $('forgetBtn').addEventListener('click',async()=>{
    if(!confirm('Forget this device? Existing viewing activity is retained. Ask your administrator to deactivate the old registration.'))return;
    const d=token;epoch++;clearViewObserver();viewQueue.clear();viewSent.clear();
    try{if(isToken(d)){if(reg){const sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe()}await api('POST',{event:'unsubscribe_push',device_id:d})}}catch{}
    LS.remove(DEVICE_KEY);LS.remove(BROWSER_KEY);LS.remove(NAME_KEY);LS.remove(WANT_KEY);token=null;demo=null;data=null;activity=false;pushConfirmed=false;filter='ALL';sharedType='';sharedLabel='';sharedLocation='';clearOperatorSession();error('');render()
  });
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e});$('installBtn').addEventListener('click',installationHelp);$('welcomeInstall').addEventListener('click',installationHelp);
  if('serviceWorker'in navigator&&window.isSecureContext){regPromise=navigator.serviceWorker.register('./sw.js').then(r=>{reg=r;return r});regPromise.catch(()=>notifyText('Service worker unavailable.'))}
  window.addEventListener('online',()=>{void refresh();scheduleViewFlush()});
  window.addEventListener('offline',()=>{setSync('Offline');if(token||demo)error('Offline. Viewing activity will synchronize when connected.')});
  document.addEventListener('visibilitychange',()=>{
    if(visible()){if(token||demo){render();void refresh();scheduleSeen();scheduleViewFlush()}}
    else{clearViewObserver();if(viewQueue.size)void flushViews()}
  });
  // Reload and close cannot reliably be distinguished by pagehide. Leave sessionStorage
  // untouched; a genuine new browsing session normally has none. Pause view tracking only.
  window.addEventListener('pagehide',()=>{clearViewObserver();if(viewQueue.size)void flushViews()});
  window.addEventListener('pageshow',e=>{if(e.persisted&&visible()&&(token||demo)){render();void refresh();scheduleSeen();scheduleViewFlush()}});

  setInterval(()=>{if(visible()&&navigator.onLine&&!sharedLocked()){void refresh();scheduleViewFlush()}},Math.max(60000,Number(CFG.POLL_INTERVAL_MS)||120000));
  // Keep install guidance focused on Apple mobile browsers; other devices still have install button.
  const apple=/iPhone|iPad|iPod/.test(navigator.userAgent||'')||(/Macintosh/.test(navigator.userAgent||'')&&(navigator.maxTouchPoints||0)>1);
  show('iosHint',apple&&!navigator.standalone&&!window.matchMedia?.('(display-mode: standalone)').matches);
  restoreOperatorSession();render();if(token||demo)void refresh();
})();

'use strict';
// Cache only the non-sensitive app shell, NEVER live dashboard/API data.
const CACHE='pending-dashboard-shell-v1.2.0';
const SHELL=['./','./index.html','./config.js','./app.js','./manifest.json','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('pending-dashboard-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname.endsWith('/api')||url.searchParams.has('d'))return;
  if(req.mode==='navigate'){
    event.respondWith(fetch(req).catch(()=>caches.match(new URL('./index.html',self.registration.scope).href)));return;
  }
  const allowed=SHELL.map(x=>new URL(x,self.registration.scope).href);
  if(!allowed.includes(url.href))return;
  event.respondWith(fetch(req).then(res=>{if(res.ok){const copy=res.clone();caches.open(CACHE).then(c=>c.put(req,copy));}return res;}).catch(()=>caches.match(req)));
});
self.addEventListener('push',event=>{
  let data={};try{data=event.data?.json()||{}}catch{data={body:event.data?.text()||''}}
  const title=typeof data.title==='string'?data.title.slice(0,100):'Pending Dashboard';
  const body=typeof data.body==='string'?data.body.slice(0,200):'Open your dashboard for today’s pending items.';
  const tag='pending-daily-'+(typeof data.date_key==='string'?data.date_key:'latest');
  event.waitUntil(self.registration.showNotification(title,{body,tag,icon:'./icons/icon-192.png',badge:'./icons/icon-192.png',data:{url:new URL('./index.html',self.registration.scope).href}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const url=new URL('./index.html',self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
    const match=clients.find(c=>c.url.startsWith(self.registration.scope));if(match&&'focus'in match){await match.focus();return}
    return self.clients.openWindow(url);
  }));
});

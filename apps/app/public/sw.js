// Cache only versioned local shell/assets, never call or game messages.
const scope=new URL('./',self.location.href);
const CACHE_PREFIX='schoolday-shell-'+encodeURIComponent(scope.pathname)+':';
const CACHE=CACHE_PREFIX+'schoolday-shell-vdev';
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 const manifest=await fetch(new URL('precache.json',scope),{cache:'reload'});
 if(!manifest.ok)throw Error('Offline asset manifest unavailable');
 const files=await manifest.json();
 if(!Array.isArray(files)||files.some(p=>typeof p!=='string'||!/^assets\/[a-zA-Z0-9_./-]+$/.test(p)||p.includes('..')))throw Error('Invalid offline manifest');
 const shell=await fetch(scope,{cache:'reload'});if(!shell.ok)throw Error('Shell unavailable');
 await cache.addAll([...files,'manifest.webmanifest','schoolday-icon.svg'].map(p=>new URL(p,scope).href));await cache.put(scope,shell);
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith(CACHE_PREFIX)&&k!==CACHE).map(k=>caches.delete(k)));await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return;
 if(event.request.mode==='navigate')event.respondWith((async()=>{const c=await caches.open(CACHE);try{const response=await fetch(event.request,{cache:'no-store'});if(response.ok)return response}catch{}return (await c.match(scope.href))||Response.error()})());
 else if(u.pathname.startsWith(scope.pathname+'assets/')||u.href===new URL('manifest.webmanifest',scope).href||u.href===new URL('schoolday-icon.svg',scope).href)event.respondWith((async()=>{const c=await caches.open(CACHE);return (await c.match(event.request))||fetch(event.request)})());
});

self.addEventListener('push',event=>{
 let data={};try{data=event.data?.json()||{}}catch{}
 const title=typeof data.title==='string'&&data.title.length>0&&data.title.length<=120&&!/[\u0000-\u001f\u007f]/.test(data.title)?data.title:'Schoolday';
 const key=['sk','smk','um'].includes(data.logoKey)?data.logoKey:null;
 event.waitUntil((async()=>{
  // Only use bundled, cached artwork; never fetch a URL supplied by a push.
  const fallback=new URL('assets/schoolday-notification.png',scope).href;
  let icon=fallback;
  if(key){
   const candidate=new URL('assets/institution-notification-'+key+'.png',scope).href;
   try{
    const cache=await caches.open(CACHE);
    const asset=await cache.match(candidate);
    if(asset?.ok&&asset.headers.get('content-type')?.toLowerCase().startsWith('image/png'))icon=candidate;
   }catch{ /* Missing or inaccessible institution artwork: use Schoolday. */ }
  }
  await self.registration.showNotification(title,{body:'You have a new notification.',icon,tag:'schoolday',data:{url:scope.href}});
 })());
});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const target=windows.find(c=>c.url.startsWith(scope.href));if(target)await target.focus();else await self.clients.openWindow(scope.href)})())});

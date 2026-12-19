// Cache only versioned local shell/assets, never call or game messages.
const scope=new URL('./',self.location.href);
const CACHE_PREFIX='schoolday-shell-'+encodeURIComponent(scope.pathname)+':';
const CACHE=CACHE_PREFIX+'schoolday-shell-vdev';
function ownsShellCache(key){
 const prefix=CACHE_PREFIX+'schoolday-shell-';
 if(!key.startsWith(prefix))return false;
 const version=key.slice(prefix.length);
 return version==='vdev'||(version.length===20&&!/[^a-f0-9]/.test(version));
}
const MANIFEST_DIGEST='schoolday-offline-manifest-sha256';
const SHELL_DIGEST='schoolday-offline-index-sha256';
const manifestURL=new URL('precache.json',scope);
const staticFiles=['manifest.webmanifest','schoolday-icon.svg'];
const publicRequest=url=>new Request(url,{cache:'reload',credentials:'omit',redirect:'error'});
let rewarming;
async function pinnedBytes(response,digest){
 if(!response?.ok)throw Error('Offline shell resource unavailable');
 const bytes=await response.clone().arrayBuffer();
 const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(actual!==digest)throw Error('Offline shell resource belongs to another build');
 return bytes;
}
async function shellAssets(response){
 const files=JSON.parse(new TextDecoder().decode(await pinnedBytes(response,MANIFEST_DIGEST)));
 if(!Array.isArray(files)||files.some(p=>typeof p!=='string'||!/^assets\/[a-zA-Z0-9_./-]+$/.test(p)||p.includes('..')))throw Error('Invalid offline manifest');
 return [...files,...staticFiles].map(p=>new URL(p,scope).href);
}
async function hasCompleteShell(cache){
 const marker=await cache.match(scope.href);
 const manifest=await cache.match(manifestURL.href);
 if(!marker||!manifest)return false;
 try{
  const assets=await shellAssets(manifest);
  const present=new Set((await cache.keys()).map(request=>request.url));
  return assets.every(url=>present.has(url));
 }catch{return false;}
}
function warmPublicShell(){
 if(rewarming)return rewarming;
 rewarming=(async()=>{
  const cache=await caches.open(CACHE);
  if(await hasCompleteShell(cache))return;
  // A partially missing cache cannot advertise an offline shell.
  await cache.delete(scope.href);
  const [manifest,shell]=await Promise.all([fetch(publicRequest(manifestURL.href)),fetch(publicRequest(scope.href))]);
  const [assets]=await Promise.all([shellAssets(manifest),pinnedBytes(shell,SHELL_DIGEST)]);
  await cache.addAll(assets.map(publicRequest));
  await cache.put(manifestURL.href,manifest);
  // Install the marker last. Never use the navigation response as the shell.
  await cache.put(scope.href,shell);
 })().finally(()=>{rewarming=undefined});
 return rewarming;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 await warmPublicShell();
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>ownsShellCache(k)&&k!==CACHE).map(k=>caches.delete(k)));await self.clients.claim()})()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(event.request.method!=='GET'||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return;
 if(event.request.mode==='navigate'){
  const network=fetch(event.request,{cache:'no-store'}).catch(()=>null);
  event.respondWith((async()=>{
   const response=await network;
   if(response?.ok)return response;
   return (await caches.match(scope.href,{cacheName:CACHE}))||Response.error();
  })());
  // Registered synchronously so a successful navigation may finish while
  // the independent, public-only cache repair is still in progress.
  event.waitUntil(network.then(response=>{
   if(response?.ok&&new URL(response.url).origin===scope.origin)return warmPublicShell();
  }).catch(()=>{}));
 }else if(u.pathname.startsWith(scope.pathname+'assets/')||u.href===new URL('manifest.webmanifest',scope).href||u.href===new URL('schoolday-icon.svg',scope).href)event.respondWith((async()=>{const c=await caches.open(CACHE);return (await c.match(event.request))||fetch(event.request)})());
});

// Optional Background Sync can only wake existing app windows. The worker
// never opens a window or reads/replays authenticated work.
const RECONNECT_TAG='schoolday-reconnect-v1';
self.addEventListener('sync',event=>{
 if(event.tag!==RECONNECT_TAG)return;
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:false});
  for(const client of windows){
   if(client.type!=='window')continue;
   try{
    const target=new URL(client.url);
    if(target.origin===scope.origin&&target.pathname.startsWith(scope.pathname))client.postMessage({type:RECONNECT_TAG});
   }catch{/* A closing or stale client has no work to receive. */}
  }
 })());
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

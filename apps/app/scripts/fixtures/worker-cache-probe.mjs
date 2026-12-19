export function installWorkerCacheProbe() {
 self.addEventListener('message',event=>{
  const port=event.ports?.[0];
  if(event.data?.type!=='schoolday-fixture-cache-audit'||!port)return;
  event.waitUntil((async()=>{
   try {
    const snapshot=await Promise.all((await caches.keys()).map(async key=>({
     key,urls:(await (await caches.open(key)).keys()).map(request=>request.url),
    })));
    port.postMessage({snapshot});
   } catch {
    port.postMessage({error:'The active worker could not enumerate its caches'});
   } finally {port.close()}
  })());
 });
}
export async function readActiveWorkerCache(controller) {
 const serviceWorker=navigator.serviceWorker;
 if(serviceWorker.controller!==controller||controller?.state!=='activated')throw Error('Shell worker changed before the cache audit');
 const {port1,port2}=new MessageChannel();
 return new Promise((resolve,reject)=>{
  function cleanup(){clearTimeout(timeout);serviceWorker.removeEventListener('controllerchange',changed);port1.close()}
  function changed(){cleanup();reject(Error('Shell worker changed during the cache audit'))}
  const timeout=setTimeout(()=>{cleanup();reject(Error('The active worker did not answer the cache audit'))},5000);
  serviceWorker.addEventListener('controllerchange',changed);
  port1.onmessage=event=>{
   if(serviceWorker.controller!==controller)return changed();
   cleanup();
   const {snapshot,error}=event.data??{};
   if(typeof error==='string')return reject(Error(error));
   if(!Array.isArray(snapshot)||snapshot.some(entry=>typeof entry?.key!=='string'||!Array.isArray(entry.urls)||entry.urls.some(url=>typeof url!=='string')))return reject(Error('Invalid worker cache audit'));
   resolve(snapshot);
  };
  port1.onmessageerror=()=>{cleanup();reject(Error('Invalid worker cache audit message'))};
  try{controller.postMessage({type:'schoolday-fixture-cache-audit'},[port2])}
  catch(error){cleanup();port2.close();reject(error)}
 });
}

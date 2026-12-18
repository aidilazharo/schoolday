// Run from apps/app after npm run build:production (or npm run build for
// SCHOOLDAY_WEB_PATH=/schoolday/). Install Playwright and its browser binaries.
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,firefox,webkit} from 'playwright';
import {preview} from 'vite';

const engines={chromium,firefox,webkit,edge:chromium};
const path=process.env.SCHOOLDAY_WEB_PATH||'/';
assert.ok(['/', '/schoolday/'].includes(path),'Choose / or /schoolday/');
const selected=(process.env.SCHOOLDAY_OFFLINE_ENGINES||'chromium').split(',').map(name=>name.trim());
assert.ok(selected.length&&selected.every(name=>Object.hasOwn(engines,name)),'Choose chromium,firefox,webkit,edge');
const mode=path==='/'?'production-site':'production';
const server=await preview({mode,preview:{host:'127.0.0.1',port:0}});
const backend=new URL(server.resolvedUrls.local[0]);
const privatePath=backend.pathname+'v1/synthetic-private-cache-proof';
const workerPath=backend.pathname+'sw.js';

// Install a read-only probe only in the local fixture's worker response.
// The WebKit window has omitted the shell entry after a successful offline
// navigation. Audit the active worker's cache as well as the window view.
function installWorkerCacheProbe() {
 self.addEventListener('message',event=>{
  const {type,nonce}=event.data??{};
  const client=event.source;
  if(type!=='schoolday-fixture-cache-audit'||typeof nonce!=='string'||!client)return;
  event.waitUntil((async()=>{
   const snapshot=await Promise.all((await caches.keys()).map(async key=>({
    key,urls:(await (await caches.open(key)).keys()).map(request=>request.url),
   })));
   client.postMessage({type,nonce,snapshot});
  })());
 });
}
const workerProbe='\n;('+installWorkerCacheProbe.toString()+')();\n';
let online=true;
// Drop every connection to the origin when offline. Browser-wide offline
// emulation can itself bypass navigation/service-worker handling in WebKit.
const proxy=createServer((req,res)=>{
 if(!online){res.destroy();return}
 if(req.url===privatePath&&req.method==='GET'){
  res.writeHead(200,{'content-type':'text/plain','cache-control':'no-store'});
  res.end('Synthetic private response');
  return;
 }
 const upstream=request({hostname:backend.hostname,port:backend.port,path:req.url,method:req.method},response=>{
  const headers={...response.headers,'cache-control':'no-store'};
  if(req.method==='GET'&&req.url===workerPath&&response.statusCode===200){
   // The added bytes are local test-only; do not forward the origin length.
   delete headers['content-length'];
   res.writeHead(response.statusCode,headers);
   response.pipe(res,{end:false});
   response.once('end',()=>res.end(workerProbe));
   response.once('error',()=>res.destroy());
  }else{
   res.writeHead(response.statusCode,headers);
   response.pipe(res);
  }
 });
 upstream.on('error',()=>res.destroy());
 req.pipe(upstream);
});
proxy.listen(0,'127.0.0.1');
await once(proxy,'listening');
const origin='http://127.0.0.1:'+proxy.address().port+backend.pathname;
const failures=[];

async function waitForInstalledShell(page){
 // Playwright 1.56 evaluates waitForFunction predicates without awaiting
 // them for truthiness. A Promise resolving to false can pass immediately.
 // Await the actual CacheStorage result on each bounded polling attempt.
 for(let until=Date.now()+10_000;Date.now()<until;){
  const ready=await page.evaluate(async url=>{
   if(navigator.serviceWorker.controller?.state!=='activated')return false;
   for(const key of await caches.keys()){
    if(key.startsWith('schoolday-shell-')&&await (await caches.open(key)).match(url))return true;
   }
   return false;
  },origin);
  if(ready===true)return;
  await delay(100);
 }
 assert.fail('The active service worker did not populate its public shell cache');
}

// An activated worker and a cached HTML response do not prove the app
// mounted. Observe only this synthetic origin, and separate a module-load
// failure from a missing dialog or an accessibility regression.
async function openOfflineShell(page,setOffline,name,phase){
 const failures=[];
 const local=new URL(origin);
 const assetPath=url=>{
  const candidate=new URL(url);
  return candidate.origin===local.origin&&candidate.pathname.startsWith(local.pathname+'assets/')
   ?candidate.pathname.slice(local.pathname.length):null;
 };
 const failed=request=>{
  const path=assetPath(request.url());
  if(path)failures.push(path+' (request failed)');
 };
 const responded=response=>{
  const path=assetPath(response.url());
  if(path&&response.status()>=400)failures.push(path+' (HTTP '+response.status()+')');
 };
 let scriptErrors=0;
 const crashed=()=>{scriptErrors++};
 // Confirm the online app actually mounted before cutting transport. This
 // rules out startup still being in flight when the test reloads the page.
 const quiz=page.getByRole('dialog',{name:'Quick quiz'});
 await quiz.waitFor();
 page.on('requestfailed',failed);
 page.on('response',responded);
 page.on('pageerror',crashed);
 try{
  await setOffline(true);
  const response=await page.reload({waitUntil:'domcontentloaded'});
  assert.ok(response?.ok(),'Shell response unavailable while origin is offline');
  if(engines[name]===chromium)assert.ok(response.fromServiceWorker());
  await quiz.waitFor();
 }catch(error){
  const mounted=await page.evaluate(()=>document.querySelector('#root')?.hasChildNodes()===true).catch(()=>null);
  throw new Error(phase+': '+error.message
   +'; app root mounted='+mounted+'; script errors='+scriptErrors
   +'; failed shell assets='+([...new Set(failures)].sort().join(', ')||'none'),{cause:error});
 }finally{
  page.off('requestfailed',failed);
  page.off('response',responded);
  page.off('pageerror',crashed);
 }
}

async function checkOfflineKeyboard(page,name){
 const quiz=page.getByRole('dialog',{name:'Quick quiz'});
 await quiz.waitFor();
 const skip=quiz.getByRole('button',{name:'Skip',exact:true});
 const email=page.getByLabel('Email',{exact:true});
 const focus=async(locator,label)=>{
  for(let step=0;step<16;step++){
   if(await locator.evaluate(element=>document.activeElement===element))return;
   await page.keyboard.press('Tab');
  }
  assert.fail(name+': '+label+' was not reachable by keyboard');
 };
 await focus(skip,'Skip');
 await page.keyboard.press('Enter');
 const signIn=page.getByRole('heading',{name:'Sign in'});
 await signIn.waitFor();
 assert.match(await signIn.ariaSnapshot(),/heading .*Sign in/);
 assert.equal(await email.count(),1,'Sign-in email must have one accessible label');
 await focus(email,'Sign-in email');
}

async function checkPublicCache(page){
 const expected=new URL(origin);
 function audit(snapshot){
  let foundShell=false;
  for(const {key,urls} of snapshot)for(const entry of urls){
   const url=new URL(entry);
   assert.equal(url.origin,expected.origin);
   assert.doesNotMatch(url.pathname,/\/(?:api|v1|private|messages)\//);
   if(key.startsWith('schoolday-shell-')&&url.href===expected.href)foundShell=true;
  }
  return foundShell;
 }
 const pageSnapshot=await page.evaluate(async()=>Promise.all((await caches.keys()).map(async key=>({
  key,urls:(await (await caches.open(key)).keys()).map(request=>request.url),
 }))));
 const pageHasShell=audit(pageSnapshot);
 // Offline navigation and private-fetch rejection have already been proved.
 // Read the same active worker directly. A fetch-based probe could fall
 // through to the origin in WebKit, even after transport was restored.
 const worker=await page.evaluateHandle(()=>navigator.serviceWorker.controller);
 try{
  assert.equal(await worker.evaluate(controller=>controller?.state),'activated',
   'No active shell worker for cache audit');
  const workerSnapshot=await page.evaluate(async controller=>{
   if(navigator.serviceWorker.controller!==controller||controller.state!=='activated'){
    throw Error('Shell worker changed before the cache audit');
   }
   const serviceWorker=navigator.serviceWorker;
   const type='schoolday-fixture-cache-audit';
   const nonce=crypto.randomUUID();
   return new Promise((resolve,reject)=>{
    function cleanup(){
     clearTimeout(timeout);
     clearInterval(retry);
     serviceWorker.removeEventListener('message',report);
     serviceWorker.removeEventListener('controllerchange',changed);
    }
    function changed(){
     cleanup();
     reject(Error('Shell worker changed during the cache audit'));
    }
    function report(event){
     if(event.source!==controller||event.data?.type!==type||event.data?.nonce!==nonce)return;
     if(serviceWorker.controller!==controller)return changed();
     cleanup();
     if(!Array.isArray(event.data.snapshot))reject(Error('Invalid worker cache audit'));
     else resolve(event.data.snapshot);
    }
    const timeout=setTimeout(()=>{
     cleanup();
     reject(Error('The active worker did not answer the cache audit'));
    },5000);
    const send=()=>{
     if(serviceWorker.controller!==controller)return changed();
     try{controller.postMessage({type,nonce})}
     catch(error){cleanup();reject(error)}
    };
    const retry=setInterval(send,500);
    serviceWorker.addEventListener('message',report);
    serviceWorker.addEventListener('controllerchange',changed);
    serviceWorker.startMessages();
    send();
   });
  },worker);
  assert.ok(audit(workerSnapshot),'The exact public shell URL was not enumerated by the active worker');
  if(!pageHasShell)console.log('Window enumeration omitted the shell; verified exact entry in the active worker cache');
 }finally{await worker.dispose()}
}

try {
 assert.equal(new URL(origin).pathname,path);
 for(const name of selected){
  let browser;
  try{
   online=true;
   const edge=process.env.SCHOOLDAY_EDGE_BINARY;
   const chromiumExecutable=process.env.SCHOOLDAY_OFFLINE_CHROMIUM_BINARY;
   browser=await engines[name].launch({
    timeout:15000,
    ...(name==='edge'?(edge?{executablePath:edge}:{channel:'msedge'}):{}),
    ...(name==='chromium'&&chromiumExecutable?{executablePath:chromiumExecutable}:{}),
   });
   const context=await browser.newContext({serviceWorkers:'allow'});
   const setOffline=async offline=>{
    if(engines[name]===chromium)await context.setOffline(offline);
    else online=!offline;
   };
   // Let the loopback proxy and real worker handle first-party traffic.
   await context.route(url=>url.origin!==new URL(origin).origin,route=>route.abort());
   context.setDefaultTimeout(10000);
   let page=await context.newPage();
   await page.goto(origin);
   await waitForInstalledShell(page);
   assert.equal(await page.evaluate(async url=>(await fetch(url)).text(),privatePath),'Synthetic private response');
   await openOfflineShell(page,setOffline,name,'Initial offline reload');
   await checkOfflineKeyboard(page,name);
   assert.equal(await page.evaluate(async url=>fetch(url).then(()=>true,()=>false),privatePath),false,
    'The private response must not be served while offline');
   await checkPublicCache(page);
   await setOffline(false);
   // Simulate a browser clearing the full site storage while online. This
   // tests fresh installation, not restoring chat history or credentials.
   await page.evaluate(async()=>{
    for(const registration of await navigator.serviceWorker.getRegistrations())await registration.unregister();
    for(const key of await caches.keys())await caches.delete(key);
    localStorage.clear();sessionStorage.clear();
    for(const db of await indexedDB.databases())if(db.name)await new Promise((resolve,reject)=>{
     const request=indexedDB.deleteDatabase(db.name);
     request.onsuccess=resolve;request.onerror=()=>reject(request.error);
     request.onblocked=()=>reject(Error('Fixture IndexedDB deletion blocked'));
    });
   });
   await page.close(); // Release the document's old, unregistered controller.
   page=await context.newPage();
   await page.goto(origin);
   await waitForInstalledShell(page);
   await openOfflineShell(page,setOffline,name,'Offline reload after storage loss');
   await checkOfflineKeyboard(page,name);
   await checkPublicCache(page);
   await setOffline(false);
   console.log(name+' '+path+': installed shell reopened offline; keyboard continued to sign-in; cache stayed public; shell reinstalled after site data loss.');
  }catch(error){
   failures.push(new Error(name+' '+path+': '+error.message,{cause:error}));
   console.error(failures.at(-1).message);
  }finally{
   await browser?.close();
  }
 }
 if(failures.length)throw new AggregateError(failures,'Offline browser checks failed');
}finally{
 await Promise.all([proxy,server.httpServer].map(http=>new Promise((resolve,reject)=>http.close(error=>error?reject(error):resolve()))));
}

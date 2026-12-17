// Run from apps/app after npm run build:production (or npm run build for
// SCHOOLDAY_WEB_PATH=/schoolday/). Install Playwright and its browser binaries.
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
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
let online=true;
// Drop every connection to the origin when offline. Browser-wide offline
// emulation can itself bypass navigation/service-worker handling in WebKit.
const proxy=createServer((req,res)=>{
 if(!online){res.destroy();return}
 const upstream=request({hostname:backend.hostname,port:backend.port,path:req.url,method:req.method},response=>{
  res.writeHead(response.statusCode,{...response.headers,'cache-control':'no-store'});
  response.pipe(res);
 });
 upstream.on('error',()=>res.destroy());
 req.pipe(upstream);
});
proxy.listen(0,'127.0.0.1');
await once(proxy,'listening');
const origin='http://127.0.0.1:'+proxy.address().port+backend.pathname;
const failures=[];
try {
 assert.equal(new URL(origin).pathname,path);
 for(const name of selected){
  let browser;
  try{
   online=true;
   const edge=process.env.SCHOOLDAY_EDGE_BINARY;
   browser=await engines[name].launch({
    timeout:15000,
    ...(name==='edge'?(edge?{executablePath:edge}:{channel:'msedge'}):{}),
   });
   const context=await browser.newContext({serviceWorkers:'allow'});
   const setOffline=async offline=>{
    if(engines[name]===chromium)await context.setOffline(offline);
    else online=!offline;
   };
   await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(origin).origin?route.continue():route.abort());
   context.setDefaultTimeout(10000);
   let page=await context.newPage();
   await page.goto(origin);
   await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
   await setOffline(true);
   const offline=await page.reload({waitUntil:'domcontentloaded'});
   assert.ok(offline?.ok(),'Offline shell must load while the origin is unavailable');
   if(engines[name]===chromium)assert.ok(offline.fromServiceWorker());
   const quiz=page.getByRole('dialog',{name:'Quick quiz'});
   await quiz.waitFor();
   const skip=quiz.getByRole('button',{name:'Skip',exact:true});
   let reached=false;
   for(let step=0;step<16;step++){
    if(await skip.evaluate(el=>document.activeElement===el)){reached=true;break}
    await page.keyboard.press('Tab');
   }
   assert.ok(reached,name+': Skip was not reachable by keyboard');
   await page.keyboard.press('Enter');
   const signIn=page.getByRole('heading',{name:'Sign in'});
   await signIn.waitFor();
   assert.match(await signIn.ariaSnapshot(),/heading .*Sign in/);
   const emailLabel=page.getByLabel('Email',{exact:true});
   assert.equal(await emailLabel.count(),1,'Sign-in email must have one accessible label');
   const cached=await page.evaluate(async()=>Promise.all((await caches.keys()).map(async key=>({
    key,urls:(await (await caches.open(key)).keys()).map(request=>request.url),
   }))));
   assert.ok(cached.some(cache=>cache.key.startsWith('schoolday-shell-')&&cache.urls.includes(origin)));
   for(const cache of cached){
    for(const url of cache.urls){
     assert.equal(new URL(url).origin,new URL(origin).origin);
     assert.doesNotMatch(new URL(url).pathname,/\/(?:api|v1|private|messages)\//);
    }
   }
   // Simulate a browser clearing the full site storage while online. This
   // tests fresh installation, not restoring chat history or credentials.
   await setOffline(false);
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
   await page.waitForFunction(async url=>{
    if(!navigator.serviceWorker.controller)return false;
    for(const key of await caches.keys()){
     if(key.startsWith('schoolday-shell-')&&await (await caches.open(key)).match(url))return true;
    }
    return false;
   },origin);
   await page.evaluate(async()=>{
    const ready=await navigator.serviceWorker.ready;
    if(ready.active?.state!=='activated')await new Promise(resolve=>{
     const worker=ready.active;
     if(!worker||worker.state==='activated')return resolve();
     worker.addEventListener('statechange',()=>{if(worker.state==='activated')resolve()});
    });
   });
   await setOffline(true);
   await page.goto(origin);
   await page.getByRole('dialog',{name:'Quick quiz'}).waitFor();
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

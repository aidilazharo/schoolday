// Run from apps/app after npm run build:production; install requested Playwright engines first.
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {preview} from 'vite';

const engines={chromium,firefox,webkit};
const selected=(process.env.SCHOOLDAY_OFFLINE_ENGINES||'chromium').split(',').map(name=>name.trim());
assert.ok(selected.length&&selected.every(name=>Object.hasOwn(engines,name)),'Choose chromium,firefox,webkit');
const mode=process.env.SCHOOLDAY_WEB_PATH==='/'||!process.env.SCHOOLDAY_WEB_PATH?'production-site':'production';
const server=await preview({mode,preview:{host:'127.0.0.1',port:0}});
const origin=server.resolvedUrls.local[0];
try {
 for(const name of selected){
  const browser=await engines[name].launch();
  try{
   const context=await browser.newContext({serviceWorkers:'allow'});
   let page=await context.newPage();
   await page.goto(origin);
   await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
   await context.setOffline(true);
   await page.reload();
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
   await context.setOffline(false);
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
   await context.setOffline(true);
   await page.goto(origin);
   await page.getByRole('dialog',{name:'Quick quiz'}).waitFor();
   console.log(name+': installed shell reopened offline; keyboard continued to sign-in; cache stayed public; shell reinstalled after site data loss.');
  }finally{
   await browser.close();
  }
 }
}finally{
 await new Promise((resolve,reject)=>server.httpServer.close(error=>error?reject(error):resolve()));
}

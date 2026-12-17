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
   const page=await context.newPage();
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
   await page.getByRole('heading',{name:'Sign in'}).waitFor();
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
   console.log(name+': installed shell reopened offline; keyboard continued to sign-in; no private URLs cached.');
  }finally{
   await browser.close();
  }
 }
}finally{
 await new Promise((resolve,reject)=>server.httpServer.close(error=>error?reject(error):resolve()));
}

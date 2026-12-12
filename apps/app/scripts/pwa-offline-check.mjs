import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
const scope=process.env.SCHOOLDAY_WEB_PATH||'/';
assert.ok(scope==='/'||scope==='/schoolday/');
assert.ok(process.env.VITE_SCHOOLDAY_API_URL,'Offline recovery check requires configured API URL');
const url='http://127.0.0.1:4179'+scope;
const server=spawn(process.execPath,[fileURLToPath(new URL('../node_modules/vite/bin/vite.js',import.meta.url)),'preview',...(scope==='/'?['--mode','pilot']:[]),'--host','127.0.0.1','--port','4179','--strictPort'],{stdio:'inherit'});
let browser;
try{
 let ready=false;
 for(let i=0;i<60;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}
 assert.ok(ready,'Preview unavailable');
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({serviceWorkers:'allow'});
 // No real account, network data or credentials are needed to install the shell.
 await context.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
 const page=await context.newPage();
 await page.goto(url);
 await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,{},{timeout:45000});
 const online=await page.evaluate(async()=>{
  const registration=await navigator.serviceWorker.ready;
  const manifestURL=document.querySelector('link[rel="manifest"]').href;
  const response=await fetch(manifestURL);if(!response.ok)throw Error('Manifest unavailable');
  const m=await response.json();
  const icons=[];
  for(const i of m.icons.filter(i=>i.type==='image/png')){
   const r=await fetch(new URL(i.src,manifestURL));if(!r.ok)throw Error('Install icon unavailable');
   const image=await createImageBitmap(await r.blob());icons.push([image.width,image.height]);image.close();
  }
  return {scope:registration.scope,start:new URL(m.start_url,manifestURL).href,manifestScope:new URL(m.scope,manifestURL).href,display:m.display,icons};
 });
 assert.deepEqual(online,{scope:url,start:url,manifestScope:url,display:'standalone',icons:[[192,192],[512,512]]});
 // A real service worker must serve both the shell and the installation assets
 // after all network connectivity is removed.
 await context.setOffline(true);
 const offline=await page.reload({waitUntil:'domcontentloaded'});
 assert.ok(offline?.ok());assert.ok(offline.fromServiceWorker(),'Offline shell did not come from service worker');
 const startup=page.getByRole('dialog',{name:'Quick quiz'});
 await startup.getByRole('button',{name:'Skip',exact:true}).click({timeout:30000});
 // Offline session recovery deliberately cannot conclude that a saved session
 // is invalid. Exercise the explicit user-controlled recovery path.
 const recover=page.getByRole('button',{name:'Use another account',exact:true});
 await recover.waitFor();
 await recover.click();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
 await page.getByLabel('Email',{exact:true}).fill('offline-fixture@example.invalid');
 assert.ok(await page.getByRole('button',{name:'Send login code',exact:true}).isDisabled());
 assert.equal(await page.getByRole('complementary',{name:'Chats',exact:true}).count(),0);
 assert.ok(await page.getByRole('button',{name:'Retry connection',exact:true}).isVisible());
 const cached=await page.evaluate(async()=>{
  const manifestURL=document.querySelector('link[rel="manifest"]').href;
  const r=await fetch(manifestURL);if(!r.ok)return false;
  const m=await r.json();
  const icons=await Promise.all(m.icons.map(i=>fetch(new URL(i.src,manifestURL))));
  return icons.every(r=>r.ok);
 });
 assert.equal(cached,true,'Offline installation assets unavailable');
 await context.close();
 console.log('PWA offline launch and manifest verified:',scope);
}finally{await browser?.close();if(server.exitCode===null&&server.signalCode===null){const exited=once(server,'exit');server.kill();await exited}}

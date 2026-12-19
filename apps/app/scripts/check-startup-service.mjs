// Synthetic service status responses; all non-fixture egress is blocked.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {preview} from 'vite';

const api='https://schoolday-ci.example.invalid';
const server=await preview({mode:'pilot',preview:{host:'127.0.0.1',port:0}});
const url=new URL(server.resolvedUrls.local[0]);
let browser;
try{
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const page=await browser.newPage({serviceWorkers:'block'});
 await page.clock.install();
 await page.addInitScript(()=>{
  let online=true;
  Object.defineProperty(navigator,'onLine',{get:()=>online});
  window.startupNetwork=value=>{online=value;window.dispatchEvent(new Event(value?'online':'offline'))};
 });
 let statusCalls=0,ready=false;
 const writes=[];
 await page.route('**/*',route=>{
  const request=route.request(),target=new URL(request.url());
  if(target.origin===url.origin)return route.continue();
  if(target.origin!==api)return route.abort();
  const headers={'access-control-allow-origin':url.origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,x-schoolday-client','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(request.method()!=='GET')writes.push(target.pathname);
  const send=(json,status=200)=>route.fulfill({status,json,headers});
  if(target.pathname==='/v1/auth/status'){
   statusCalls++;
   return ready?send({mode:'production',capabilities:{accountAuthentication:true,accountRegistration:false,privateSync:false,institutionRooms:false},serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'closed'}):send({error:'Synthetic temporary service error'},503);
  }
  if(target.pathname==='/v1/auth/session')return send({error:'No synthetic session'},401);
  if(target.pathname==='/v1/auth/startup-quiz/v2')return send({id:'fixture-quiz',subject:'Mathematics',bankVersion:2,slot:1,prompt:'2 + 2 = ?',options:[{id:'a',text:'4'},{id:'b',text:'5'}],settled:false,balance:0});
  return send({},404);
 });
 const waitStatus=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/auth/status',{timeout:6500});
 await page.goto(url.href);
 const skip=page.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true});
 if(await skip.isVisible())await skip.click();
 const alert=page.getByRole('alert').filter({hasText:'Unable to check account service availability'});
 await alert.waitFor();
 const retried=waitStatus();
 await page.clock.fastForward(3500);
 assert.equal((await retried).status(),503,'First retry occurs before the normal one-minute poll');
 assert.equal(statusCalls,2);

 await page.evaluate(()=>window.startupNetwork(false));
 await page.clock.fastForward(35000);
 assert.equal(statusCalls,2,'Offline polling must not hit the service');
 ready=true;
 const onReconnect=waitStatus();
 await page.evaluate(()=>window.startupNetwork(true));
 assert.equal((await onReconnect).status(),200);
 await alert.waitFor({state:'hidden'});
 const email=page.getByLabel('Email',{exact:true});
 await email.fill('startup-fixture@example.invalid');
 const sendCode=page.getByRole('button',{name:'Send login code'});
 assert.equal(await sendCode.isEnabled(),true);
 assert.equal(statusCalls,3);

 // A network failure on a manual service check must not erase the last
 // successful state or send a login code.
 ready=false;
 const lost=waitStatus();
 await page.getByRole('button',{name:/API, database and authentication ready.*Check again/}).click();
 assert.equal((await lost).status(),503);
 await alert.waitFor();
 assert.equal(await sendCode.isEnabled(),true);
 assert.deepEqual(writes,[]);
 const recovered=waitStatus();
 ready=true;
 await page.clock.fastForward(3500);
 assert.equal((await recovered).status(),200,'A successful check reset the backoff');
 await alert.waitFor({state:'hidden'});
 console.log('Startup service: early retry, offline quiet, reconnect, last-good readiness, and reset of retry delay passed.');
}finally{
 await browser?.close();
 await new Promise(resolve=>server.httpServer.close(resolve));
}

import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {preview} from 'vite';
// Built with a fictional HTTPS API origin; only the loopback app is served, all API replies are synthetic.
const mockOrigin='https://schoolday-ci.example.invalid';
const server=await preview({mode:'pilot',preview:{host:'127.0.0.1',port:0}});
const url=server.resolvedUrls.local[0],origin=new URL(url).origin;
const cors={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
const user={id:'fixture-owner',fullName:'Fixture User',email:'fixture@example.invalid'};
const session={token:'cookie',expiresAt:Date.now()+86400000,user};
const links=new Map(),id='7'.repeat(64),outside=[];
let feature=true,sequence=0,browser,holdRestore=false,releaseRestore,observeRestore;
try{
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 async function page(initial){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1300,height:900}});
  let signedIn=initial,challenge=null;
  await context.route('**/*',async route=>{
   const req=route.request(),target=new URL(req.url()),method=req.method();
   if(target.origin===origin)return route.continue();
   if(target.origin!==mockOrigin){outside.push(target.origin);return route.abort()}
   if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
   const send=(json,status=200)=>route.fulfill({status,json,headers:cors});
   const body=req.postDataJSON()||{};
   switch(target.pathname){
    case '/v1/auth/status':return send({mode:'production',capabilities:{accountAuthentication:true,accountRegistration:false,deviceLink:feature,privateSync:false,institutionRooms:false},registrationMode:'closed',serviceHealth:{database:'ready',authentication:'ready',email:'configured'}});
    case '/v1/auth/session':if(signedIn&&!initial&&holdRestore){observeRestore();await new Promise(resolve=>{releaseRestore=resolve});}return signedIn?send(session):send({error:'Please sign in again'},401);
    case '/v1/auth/device-link/start':assert.equal(signedIn,false);assert.equal(body.email,user.email);if(challenge)links.delete(challenge);challenge=(++sequence).toString(16).padStart(64,'0');links.set(challenge,{challenge,expiresAt:Date.now()+120000,state:'pending'});return send(links.get(challenge));
    case '/v1/auth/device-link/status':{const link=links.get(body.challenge);return link&&body.challenge===challenge?send({state:link.state,expiresAt:link.expiresAt}):send({error:'Invalid or expired device link'},400)}
    case '/v1/auth/device-link/cancel':assert.equal(body.challenge,challenge);links.delete(challenge);return send({cancelled:true});
    case '/v1/auth/device-link/approve':assert.equal(signedIn,true);assert.equal(body.confirm,true);assert.equal(req.headers()['x-schoolday-expected-account'],user.id);assert.ok(links.has(body.challenge));links.get(body.challenge).state='approved';return send({approved:true});
    case '/v1/auth/device-link/redeem':assert.equal(links.get(body.challenge).state,'approved');assert.equal(challenge,body.challenge);links.get(challenge).state='linked';signedIn=true;return send({token:'cookie',expiresAt:session.expiresAt});
    case '/v1/auth/device-link/list':assert.equal(signedIn,true);return send({devices:[...links.values()].filter(l=>['approved','linked'].includes(l.state)).map(l=>({id,expiresAt:session.expiresAt,state:l.state}))});
    case '/v1/auth/device-link/revoke-device':assert.equal(signedIn,true);assert.equal(body.id,id);assert.equal(body.confirm,true);links.clear();return send({revoked:true});
    default:return send({error:'Fixture route unavailable'},404);
   }
  });
  const p=await context.newPage();p.setDefaultTimeout(10000);await p.goto(url);await p.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true}).click();return {p,context};
 }
 feature=false;const disabled=await page(false);await disabled.p.getByRole('heading',{name:'Sign in',exact:true}).waitFor();assert.equal(await disabled.p.getByRole('button',{name:'Sign in with QR code'}).count(),0);await disabled.context.close();feature=true;
 const {p:receiver}=await page(false),{p:owner}=await page(true);
 await receiver.getByRole('button',{name:'Sign in with QR code'}).click();
 await receiver.getByLabel('Account email').fill(user.email);await receiver.getByRole('button',{name:'Create QR code'}).click();
 await receiver.getByAltText('One-time device-link QR code').waitFor();
 const old=await receiver.getByLabel('One-time device-link code').inputValue();
 await receiver.getByRole('button',{name:'Refresh QR code'}).click();
 await receiver.getByAltText('One-time device-link QR code').waitFor();
 const current=await receiver.getByLabel('One-time device-link code').inputValue();
 assert.notEqual(current,old);assert.equal(links.has(old),false);
 await receiver.getByRole('button',{name:'Use email sign-in instead'}).click();
 await receiver.getByRole('button',{name:'Sign in with QR code'}).waitFor();assert.equal(links.has(current),false);
 await receiver.getByRole('button',{name:'Sign in with QR code'}).click();await receiver.getByLabel('Account email').fill(user.email);await receiver.getByRole('button',{name:'Create QR code'}).click();
 await receiver.getByAltText('One-time device-link QR code').waitFor();const approved=await receiver.getByLabel('One-time device-link code').inputValue();
 await owner.getByRole('button',{name:'Profile',exact:true}).click();await owner.getByLabel('One-time device-link code').fill(approved);
 assert.ok(await owner.getByRole('button',{name:'Approve device'}).isDisabled());await owner.getByLabel('I confirm this is my own device.').check();await owner.getByRole('button',{name:'Approve device'}).click();
 await receiver.getByRole('button',{name:'Sign in',exact:true}).click();
 await receiver.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true}).click();await receiver.getByRole('button',{name:'Profile',exact:true}).waitFor();
 await owner.getByRole('button',{name:'Refresh linked devices'}).click();await owner.getByText(/Linked browser · expires/).waitFor();
 await owner.getByRole('button',{name:'Revoke',exact:true}).click();await owner.getByRole('button',{name:'Confirm revoke'}).click();
 await owner.getByText('Linked device or pending approval revoked.').waitFor();assert.equal(links.size,0);
 // A changed capability must invalidate a late async restoration even if re-enabled before it resolves.
 const stale=await page(false);const p=stale.p;
 await p.getByRole('button',{name:'Sign in with QR code'}).click();await p.getByLabel('Account email').fill(user.email);await p.getByRole('button',{name:'Create QR code'}).click();
 await p.getByAltText('One-time device-link QR code').waitFor();
 await owner.getByLabel('One-time device-link code').fill(await p.getByLabel('One-time device-link code').inputValue());
 await owner.getByLabel('I confirm this is my own device.').check();await owner.getByRole('button',{name:'Approve device'}).click();
 holdRestore=true;const restoring=new Promise(resolve=>{observeRestore=resolve});
 await p.getByRole('button',{name:'Sign in',exact:true}).click();await Promise.race([restoring,new Promise((_,reject)=>setTimeout(()=>reject(Error('Session restoration did not begin')),10000))]);
 feature=false;await p.getByRole('button',{name:/Check again/}).click();await p.getByText('Device linking is unavailable. You can return to email sign-in.').waitFor();
 feature=true;await p.getByRole('button',{name:/Check again/}).click();await p.getByText('Device linking is unavailable. You can return to email sign-in.').waitFor({state:'detached'});
 holdRestore=false;releaseRestore();
 await p.getByRole('button',{name:'Use email sign-in instead'}).waitFor();
 await p.getByRole('button',{name:'Use email sign-in instead'}).click();
 await p.getByRole('button',{name:'Sign in with QR code'}).waitFor();
 assert.equal(await p.getByRole('button',{name:'Profile',exact:true}).count(),0);
 assert.deepEqual(outside,[]);
 console.log('Actual LiveApp QR refresh, cancellation, explicit approval, sign-in, linked-device revocation and disabled gate passed; no external requests.');
}finally{if(browser)await browser.close();await new Promise(resolve=>server.httpServer.close(resolve))}

import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.SCHOOLDAY_PLAYWRIGHT_MODULE?pathToFileURL(process.env.SCHOOLDAY_PLAYWRIGHT_MODULE).href:'playwright');
const webRoot=fileURLToPath(new URL('../',import.meta.url));
const url='http://127.0.0.1:4181/';
const api=(process.env.VITE_SCHOOLDAY_API_URL||'https://schoolday-ci.example.invalid').replace(/\/$/,'');
assert.equal(new URL(api).protocol,'https:');
assert.ok(new URL(api).hostname.endsWith('.invalid'),'Use a synthetic API origin only.');
const server=spawn('npm',['run','preview','--','--mode','pilot','--host','127.0.0.1','--port','4181','--strictPort'],{cwd:webRoot,stdio:'inherit'});
const profilePath='/v1/auth/me/privacy/profile-copy';
let browser;
try{
 let ready=false;
 for(let i=0;i<50;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(resolve=>setTimeout(resolve,250))}
 assert.ok(ready,'Schoolday pilot did not start');
 browser=await chromium.launch({headless:true,executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1320,height:900}});
 page.setDefaultTimeout(9000);
 let signedIn=false,enabled=false,used=false,availableReads=0,lastChallenge;
 const requests=[];
 let pendingVerification,holdVerification=false;

 const user={id:'fixture-signed-in-user',fullName:'Synthetic Fixture',email:'fixture-app@example.invalid'};
 const session={token:'cookie',expiresAt:Date.now()+86400000,user};
 const copy={accountId:user.id,fullName:'Verified Fixture Name',email:'verified-fixture@example.invalid',created:123};
 const cors={'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
 await page.route('**/*',async route=>{
  const request=route.request(),target=new URL(request.url());
  if(target.origin===new URL(url).origin)return route.continue();
  if(target.origin!==new URL(api).origin)return route.abort();
  const path=target.pathname,method=request.method();
  if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
  let status=200,data={};
  if(path==='/v1/auth/status')data={mode:'production',capabilities:{accountAuthentication:true,accountRegistration:false,privateSync:false,institutionRooms:false},serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'closed'};
  else if(path==='/v1/auth/session'){if(signedIn)data=session;else{status=401;data={error:'Please sign in again'}}}
  else if(path==='/v1/auth/login')data={requestId:'fixture-login'};
  else if(path==='/v1/auth/verify'){signedIn=true;data=session}
  else if(path==='/v1/auth/startup-quiz/v2')data={id:'fixture-quiz',subject:'Mathematics',bankVersion:2,slot:1,prompt:'2 + 2 = ?',options:[{id:'a',text:'3'},{id:'b',text:'4'},{id:'c',text:'5'}],settled:false,balance:0};
  else if(path==='/v1/auth/logout'){signedIn=false;data={ok:true}}
  else if(path==='/v1/auth/payments')data={accountId:user.id,mode:'production',balance:25,themeUnlocked:true,providers:{stripe:false,google:false,apple:false},packages:[],orders:[]};
  else if(path==='/v1/auth/awards/wallet')data={balance:42,history:[],purchasedCreditsEnabled:true};
  else if(path==='/v1/auth/activity-points')data={balance:42};
  else if(path==='/v1/institutions/MY')data={institutions:[]};
  else if(path==='/v1/auth/awards/leaderboard')data={leaders:[],enabled:false};
  else if(path==='/v1/auth/awards/leaderboard/primary-institution')data={primaryInstitution:null};
  else if(path==='/v1/auth/me/avatar')data={state:'none',uploadEnabled:false,image:null};
  else if(path==='/v1/auth/me/settings')data={sessions:[],sessionDays:30};
  else if(path==='/v1/auth/me/privacy/requests')data={requests:[]};
  else if(path===profilePath){availableReads++;data={available:enabled}}
  else if(path===profilePath+'/start'){
   const body=request.postDataJSON();requests.push({action:'start',body});
   used=false;lastChallenge='326389ed-e902-4585-9b49-37999ea9062c';
   data={requestId:lastChallenge,expiresAt:Date.now()+600000};
  }else if(path===profilePath+'/verify'){
   const body=request.postDataJSON();requests.push({action:'verify',body});
   if(used||body.requestId!==lastChallenge||body.code!=='123456'){status=400;data={error:'Invalid or expired profile copy code.'}}
   else{
    used=true;
    if(holdVerification)await new Promise(resolve=>{pendingVerification=resolve});
    data={scope:'basic-profile',profile:{...copy,internalNote:'DO-NOT-RENDER-FIXTURE'}};
   }
  }
  return route.fulfill({status,json:data,headers:cors});
 });
 async function login(){
  signedIn=false;
  await page.goto(url);
  const startup=page.getByRole('dialog',{name:'Quick quiz'});
  await startup.getByRole('button',{name:'Skip',exact:true}).waitFor();
  await startup.getByRole('button',{name:'Skip',exact:true}).click();
  await page.getByLabel('Email',{exact:true}).fill(user.email);
  await page.getByRole('button',{name:'Send login code'}).click();
  await page.getByLabel('Login code',{exact:true}).fill('111111');
  await page.getByRole('button',{name:'Verify code'}).click();
  await startup.getByRole('button',{name:'Skip',exact:true}).click();
 }
 await login();
 async function settings(){
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Me',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:/Settings|Security/i}).click();
  await page.getByRole('heading',{name:'Privacy and account data',exact:true}).waitFor();
 }
 const offResponse=page.waitForResponse(r=>new URL(r.url()).pathname===profilePath&&r.request().method()==='GET');
 await settings();
 assert.deepEqual(await (await offResponse).json(),{available:false});
 assert.equal(availableReads,1);
 assert.equal(await page.getByRole('heading',{name:'Basic profile copy'}).count(),0);
 assert.deepEqual(requests,[]);
 enabled=true;
 await login();
 await settings();
 const send=page.getByRole('button',{name:'Send verification code',exact:true});
 await send.waitFor();
 page.once('dialog',dialog=>dialog.dismiss());await send.click();
 assert.deepEqual(requests,[]);
 const begin=async()=>{page.once('dialog',dialog=>dialog.accept());await send.click();await page.getByLabel('Profile copy code',{exact:true}).waitFor()};
 await begin();
 const input=page.getByLabel('Profile copy code',{exact:true});
 assert.equal(await page.getByRole('button',{name:'View basic profile'}).isDisabled(),true);
 await input.fill('222222');
 await page.getByRole('button',{name:'View basic profile'}).click();
 await page.getByRole('alert').filter({hasText:'Invalid or expired profile copy code.'}).waitFor();
 await input.fill('123456');
 await page.getByRole('button',{name:'View basic profile'}).click();
 await page.getByText(copy.email,{exact:true}).waitFor();
 assert.deepEqual(await page.locator('dl dt').allTextContents(),['Account ID','Full name','Registered email','Created']);
 assert.equal(await page.getByText('DO-NOT-RENDER-FIXTURE',{exact:true}).count(),0);
 assert.deepEqual(requests,[{action:'start',body:{confirmed:true}},{action:'verify',body:{requestId:lastChallenge,code:'222222'}},{action:'verify',body:{requestId:lastChallenge,code:'123456'}}]);
 await page.getByRole('button',{name:'Hide profile copy'}).click();
 assert.equal(await page.getByText(copy.email,{exact:true}).count(),0);
 await begin();await input.fill('123456');await page.getByRole('button',{name:'View basic profile'}).click();await page.getByText(copy.email,{exact:true}).waitFor();
 const storedDetails=page.getByText(copy.email,{exact:true});
 const pageHides=()=>page.evaluate(()=>{
  window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
 });
 const pageReturns=()=>page.evaluate(()=>{
  window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
 });
 await pageHides();
 await storedDetails.waitFor({state:'hidden',timeout:4000});
 await pageReturns();
 assert.equal(await storedDetails.count(),0,'Restoring a cached page must not redisplay the private copy');

 // A response issued before leaving the page must not bring the copy back.
 await begin();await input.fill('123456');
 holdVerification=true;
 const delayed=page.waitForRequest(r=>new URL(r.url()).pathname===profilePath+'/verify');
 await page.getByRole('button',{name:'View basic profile'}).click();
 await delayed;
 await pageHides();
 await input.waitFor({state:'detached'});
 await pageReturns();
 assert.equal(typeof pendingVerification,'function');
 const received=page.waitForResponse(r=>new URL(r.url()).pathname===profilePath+'/verify'&&r.status()===200);
 pendingVerification();holdVerification=false;
 await received;
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await storedDetails.count(),0,'A delayed verification must not redisplay the copy');
 await begin();await input.fill('123456');await page.getByRole('button',{name:'View basic profile'}).click();await storedDetails.waitFor();

 await page.getByRole('button',{name:'‹ Me',exact:true}).click();
 // The existing Back button opens the submenu; selecting Settings mounts its panel again.
 // Opening a different destination first actually unmounts Settings.
 await page.getByRole('dialog').getByRole('button',{name:/Profile/}).click();
 await page.getByRole('heading',{name:'Basic profile copy',exact:true}).waitFor({state:'detached'});
 assert.equal(await page.getByText(copy.email,{exact:true}).count(),0);
 // The signed-in profile no longer duplicates the purchase wallet.
 const profile=page.getByRole('region',{name:'Chat workspace'});
 const signOut=profile.getByRole('button',{name:'Sign out',exact:true});
 await signOut.waitFor();
 const service=profile.getByText('Service status',{exact:true});
 await service.waitFor();
 await page.locator('.live-profile-card[style]').waitFor();
 assert.ok(await service.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('.schoolday-profile-sign-out'))&Node.DOCUMENT_POSITION_FOLLOWING)));
 assert.equal(await profile.getByRole('region',{name:'Purchase wallet'}).count(),0);
 assert.equal(await profile.getByText('Purchase history',{exact:true}).count(),0);
 const nav=page.getByRole('navigation',{name:'Main navigation'});
 assert.deepEqual(await nav.getByRole('button').allTextContents(),['Connect','Learn','Community','Awards','Me']);
 await nav.getByRole('button',{name:'Community',exact:true}).click();
 await page.getByRole('dialog').getByRole('heading',{name:'Community',exact:true}).waitFor();
 await page.getByRole('dialog').getByRole('button',{name:/^Institutions/}).waitFor();
 assert.deepEqual(await page.getByRole('dialog').getByRole('navigation',{name:'Main navigation'}).getByRole('button').allTextContents(),['Connect','Learn','Community','Awards','Me']);
 await page.keyboard.press('Escape');
 await nav.getByRole('button',{name:'Awards',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:/^Wallet/}).click();
 await page.getByRole('heading',{name:'Purchase history',exact:true}).waitFor();
 await page.getByText('25 purchased points',{exact:true}).waitFor();
 await nav.getByRole('button',{name:'Me',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:/^Profile/}).click();
 await signOut.waitFor();
 assert.equal(await profile.getByRole('region',{name:'Purchase wallet'}).count(),0);
 await signOut.click();
 await page.getByLabel('Email',{exact:true}).waitFor();
 assert.equal(signedIn,false);
 console.log('Schoolday profile navigation passed: five tabs, Community institutions, Wallet-only purchases, service-before-sign-out and logout.');
 console.log('Schoolday Settings fixture passed: off hides control; consent, check, exact projection, manual hide, cached navigation, stale verification, and panel unmount.');
}finally{
 await browser?.close();
 server.kill('SIGTERM');
}

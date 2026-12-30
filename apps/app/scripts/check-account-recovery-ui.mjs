import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {preview} from 'vite';

// Build with VITE_SCHOOLDAY_API_URL=https://schoolday-ci.example.invalid npm run build:pilot.
// Every API response is synthetic; this fixture must never contact a live service.
const mockOrigin='https://schoolday-ci.example.invalid';
const server=await preview({mode:'pilot',preview:{host:'127.0.0.1',port:0}});
const url=server.resolvedUrls.local[0];
const origin=new URL(url).origin;
const cors={'access-control-allow-origin':origin,'access-control-allow-credentials':'true',
 'access-control-allow-headers':'content-type,authorization,x-schoolday-client',
 'access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
const session=(id,fullName,email)=>({token:'cookie',expiresAt:Date.now()+86400000,user:{id,fullName,email}});
const old=session('old-fixture','Alice Previous','previous@example.invalid');
const replacement={...session('recovered-fixture','Robin Recovered','recovered@example.invalid'),recovered:true};
const requestId='8c1ea6a4-6d10-404b-bf3e-0d0a551955a8';
const startup={id:'fixture-quiz',subject:'Mathematics',bankVersion:2,slot:1,prompt:'2 + 2 = ?',
 options:[{id:'a',text:'3'},{id:'b',text:'4'},{id:'c',text:'5'}],settled:false,balance:0};
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 for(const [delayedStatus,wakeEvent] of [[200,'focus'],[401,'online'],[200,'pageshow']]){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1320,height:900}});
  let releaseOld;
  let resolveRestore;
  const firstRestore=new Promise(resolve=>{resolveRestore=resolve});
  const holdOld=new Promise(resolve=>{releaseOld=resolve});
  let restoreHits=0,revoked=false,profileChanged=false;
  const updatedProfile={...replacement,user:{...replacement.user,fullName:'Casey Updated',email:'updated@example.invalid'}};
  const recoveryRequests=[],avatarWrites=[];
  let fixtureAvatar=null,chooserCount=0;
  const allowAvatar=wakeEvent==='pageshow';
  const page=await context.newPage();
  page.setDefaultTimeout(9000);
  const pageErrors=[];page.on('pageerror',error=>pageErrors.push(error.message));
  page.on('filechooser',()=>chooserCount++);
  try{
   await page.route('**/*',async route=>{
    const req=route.request(),target=new URL(req.url()),method=req.method();
    if(target.origin===origin)return route.continue();
    if(target.origin!==mockOrigin)return route.abort();
    if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const send=(json,status=200,headers={})=>route.fulfill({status,json,headers:{...cors,...headers}});
    switch(target.pathname){
     case '/v1/auth/status': return send({mode:'production',capabilities:{accountAuthentication:true,accountRegistration:false,privateSync:false,institutionRooms:false},serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'closed'});
     case '/v1/auth/session':
      if(++restoreHits===1){
       resolveRestore();
       await holdOld;
       return send(delayedStatus===200?old:{error:'Please sign in again'},delayedStatus,{'x-fixture-restore':'stale'});
      }
      if(revoked)return send({error:'Please sign in again'},401,{'x-fixture-restore':'revoked'});
      if(profileChanged)return send(updatedProfile,200,{'x-fixture-restore':'profile-updated'});
      return send(replacement,200,{'x-fixture-restore':'current'});
     case '/v1/auth/startup-quiz/v2': return send(startup);
     case '/v1/institutions/MY': return send({institutions:[]});
     case '/v1/auth/awards/leaderboard/primary-institution': return send({primaryInstitution:null});
     case '/v1/auth/me/avatar':
      if(method==='GET')return send({state:fixtureAvatar?'approved':'none',uploadEnabled:allowAvatar,image:fixtureAvatar});
      avatarWrites.push(target.pathname);return send({error:'Fixture does not allow avatar changes'},409);
     case '/v1/storage/upload':
      avatarWrites.push(target.pathname);return send({error:'Fixture does not accept uploads'},409);
     case '/v1/auth/payments': return send({mode:'sandbox',balance:0,providers:{stripe:false,google:false,apple:false},packages:[],orders:[]});
     case '/v1/auth/recover':
      recoveryRequests.push({path:target.pathname,body:req.postDataJSON()});
      return send({requestId});
     case '/v1/auth/verify':
      recoveryRequests.push({path:target.pathname,body:req.postDataJSON()});
      return send(replacement);
     default: return send({});
    }
   });
   await page.goto(url,{waitUntil:'domcontentloaded'});
   await page.getByRole('button',{name:'Use another account',exact:true}).waitFor();
   await firstRestore;
   const skip=page.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true});
   await skip.click();
   await page.getByRole('button',{name:'Use another account',exact:true}).click();
   const address=page.getByLabel('Email',{exact:true});
   const recover=page.getByRole('button',{name:'Recover account',exact:true});
   await address.fill('mistyped-address');
   await recover.click();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.deepEqual(recoveryRequests,[],'the browser must not send a recovery request for an invalid address');
   assert.ok(await address.evaluate(input=>input.validity.typeMismatch&&input===document.activeElement));
   await address.fill(replacement.user.email);
   await recover.click();
   const code=page.getByLabel('Recovery code',{exact:true});
   if(wakeEvent==='focus'){
    function paste(value){
     return code.evaluate((input,value)=>{
      const data=new DataTransfer();
      data.setData('text/plain',value);
      const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
      input.dispatchEvent(event);
      return event.defaultPrevented;
     },value);
    }
    assert.equal(await paste('  012 345  '),true,'a formatted code is handled by the code field');
    assert.equal(await code.inputValue(),'012345','normalize the six digits and preserve the leading zero');
    assert.equal(await paste('0123456'),true,'do not let the browser truncate an oversized pasted number');
    assert.equal(await code.inputValue(),'012345','an invalid paste must not replace the current code');
    assert.equal(await page.getByText('Paste exactly six digits.',{exact:true}).count(),1);
    assert.equal(await paste('012-345'),true);
    assert.equal(await code.inputValue(),'012345');
    assert.deepEqual(recoveryRequests,[{path:'/v1/auth/recover',body:{email:replacement.user.email}}],
     'pasting a code must not verify until the user explicitly chooses Verify');
   }else await code.fill('111111');
   const current=page.waitForResponse(r=>r.headers()['x-fixture-restore']==='current');
   await page.getByRole('button',{name:'Verify code',exact:true}).click();
   await (await current).finished();
   const profile=page.getByRole('button',{name:'Profile',exact:true});
   await profile.waitFor();
   assert.equal(await profile.textContent(),'R');
   const delayed=page.waitForResponse(r=>r.headers()['x-fixture-restore']==='stale');
   releaseOld();
   await (await delayed).finished();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await profile.textContent(),'R');
   assert.equal(await page.getByRole('button',{name:'Use another account',exact:true}).count(),0);
   assert.deepEqual(recoveryRequests,[
    {path:'/v1/auth/recover',body:{email:replacement.user.email}},
    {path:'/v1/auth/verify',body:{requestId,code:wakeEvent==='focus'?'012345':'111111'}},
   ]);
   if(wakeEvent==='online'){
    await skip.click();
    await profile.click();
    await page.getByRole('heading',{name:'ROBIN RECOVERED',exact:true}).waitFor();
    assert.ok(await page.getByRole('button',{name:'Change photo',exact:true}).isDisabled());
    assert.equal(chooserCount,0);
   }
   if(wakeEvent==='pageshow'){
    profileChanged=true;
    const refreshed=page.waitForResponse(r=>r.headers()['x-fixture-restore']==='profile-updated');
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await (await refreshed).finished();
    await page.waitForFunction(()=>document.querySelector('button[aria-label="Profile"]')?.textContent==='C',null,{timeout:3000});
    // The recovered account has its own startup quiz state.
    await skip.click();
    fixtureAvatar=await page.evaluate(()=>{
     const canvas=document.createElement('canvas');
     canvas.width=canvas.height=2;
     const painter=canvas.getContext('2d');painter.fillStyle='#5949ba';painter.fillRect(0,0,2,2);
     return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    await profile.click();
    await page.getByRole('heading',{name:'CASEY UPDATED',exact:true}).waitFor();
    await page.getByText(updatedProfile.user.email,{exact:true}).waitFor();
    // Only the user's explicit action opens the image chooser. An empty
    // selection must not replace the existing synthetic avatar or upload.
    const existing=page.getByRole('img',{name:'Your avatar',exact:true});
    await existing.waitFor();
    const beforePhoto=await existing.getAttribute('src');
    assert.ok(beforePhoto?.endsWith(fixtureAvatar));
    assert.equal(chooserCount,0);
    const openChooser=page.waitForEvent('filechooser');
    await page.getByRole('button',{name:'Change photo',exact:true}).click();
    const chooser=await openChooser;
    assert.equal(await chooser.element().getAttribute('accept'),'image/*');
    assert.equal(await chooser.element().getAttribute('capture'),null);
    await chooser.setFiles([]);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await existing.getAttribute('src'),beforePhoto);
    assert.equal(chooserCount,1);
    assert.deepEqual(avatarWrites,[]);
    // An ordinary initial page-show must not trigger a second startup check.
    const before=restoreHits;
    await page.evaluate(async()=>{
     window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:false}));
     await new Promise(resolve=>setTimeout(resolve,150));
    });
    assert.equal(restoreHits,before);
   }
   revoked=true;
   const rechecked=page.waitForResponse(r=>r.headers()['x-fixture-restore']==='revoked',{timeout:3500});
   await page.evaluate(event=>window.dispatchEvent(event==='pageshow'
    ?new PageTransitionEvent('pageshow',{persisted:true}):new Event(event)),wakeEvent);
   assert.equal((await rechecked).status(),401);
   await profile.waitFor({state:'detached'});
   await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
   assert.deepEqual(pageErrors,[]);
   assert.deepEqual(avatarWrites,[]);
  }finally{
   releaseOld();
   await context.close();
  }
 }
 console.log('Recovery browser fixture passed: stale results preserve the replacement account; current revocation clears the session on focus, reconnect, or cached page restoration. Formatted code paste kept leading zeroes and required explicit verification. Photo chooser cancellation left the avatar unchanged.');
}finally{
 await browser?.close();
 await new Promise(resolve=>server.httpServer.close(resolve));
}

// Account-bound chat commands must also reject a replaced cookie and retain
// an operation-ID conflict without blocking independent queued messages.
execFileSync(process.execPath,[fileURLToPath(new URL('./check-chat-session-ui.mjs',import.meta.url))],{stdio:'inherit'});

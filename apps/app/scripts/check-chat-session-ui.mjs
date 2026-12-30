import assert from 'node:assert/strict';
import {preview} from 'vite';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.SCHOOLDAY_PLAYWRIGHT_MODULE?pathToFileURL(process.env.SCHOOLDAY_PLAYWRIGHT_MODULE).href:'playwright');
const webRoot=fileURLToPath(new URL('../',import.meta.url));
const url='http://127.0.0.1:4189/';
const api=(process.env.VITE_SCHOOLDAY_API_URL||'https://schoolday-ci.example.invalid').replace(/\/$/,'');
assert.equal(new URL(api).protocol,'https:');
assert.ok(new URL(api).hostname.endsWith('.invalid'),'Use a synthetic API origin only.');
const server=await preview({root:webRoot,mode:'pilot',preview:{port:4189,strictPort:true,host:'127.0.0.1'}});
let browser;
try{
 let ready=false;
 for(let i=0;i<50;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(resolve=>setTimeout(resolve,250))}
 assert.ok(ready,'Schoolday pilot did not start');
 browser=await chromium.launch({headless:true,executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1320,height:900}});
 page.setDefaultTimeout(9000);
 const user={id:'fixture-signed-in-user',fullName:'Synthetic Fixture',email:'fixture-app@example.invalid'};
 const session={token:'cookie',expiresAt:Date.now()+86400000,user};
 let privateAccepted=false, conflictId, posted=[];
 const cors={'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
 await page.route('**/*',async route=>{
  const request=route.request(),target=new URL(request.url());
  if(target.origin===new URL(url).origin)return route.continue();
  if(target.origin!==new URL(api).origin)return route.abort();
  const path=target.pathname,method=request.method();
  if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
  let status=200,data={};
  if(path==='/v1/auth/status')data={mode:'production',capabilities:{accountAuthentication:true,accountRegistration:false,privateSync:true,institutionRooms:true},serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'closed'};
  else if(path==='/v1/auth/session')data=session;
  else if(path==='/v1/rooms/list')data={rooms:[{id:'class-1',name:user.id,institutionName:'Fixture school',institutionId:'demo',role:'member',canPost:true}]};
  else if(path.startsWith('/v1/chat/')&&path.endsWith('/messages')){
   const expected=request.headers()['x-schoolday-expected-account'];
   if(expected!==user.id){status=409;data={error:'Account changed; reopen Schoolday.'}}
   else if(method==='GET')data={accepted:privateAccepted,messages:[],...(privateAccepted?{nextAfter:'start.'+'a'.repeat(64),hasMore:false}:{})};
   else{
    const body=request.postDataJSON();posted.push({id:body.id,expected});
    if(!conflictId)conflictId=body.id;
    if(body.id===conflictId){status=409;data={error:'Message ID conflict'}}else data={ok:true};
   }
  }
  else if(path.endsWith('/messages'))data={messages:[{id:'one',own:false,senderName:'Fixture sender',text:'Hello',created:Date.now()}]};
  else if(path.endsWith('/profile'))data={profile:{fullName:'Fixture sender'}};
  else if(path.endsWith('/friend')){
   data={state:'accepted',chatEnabled:true};
   if(method==='POST'){
    await pending;
    data.conversationId='11111111-1111-4111-8111-111111111111';
   }
  }else if(path==='/v1/chat/list')data={conversations:[]};
  else status=404;
  return route.fulfill({status,headers:cors,json:data});
 });
 let release;
 const pending=new Promise(resolve=>release=resolve);
 const sent=page.waitForRequest(r=>r.url().endsWith("/friend")&&r.method()==="POST");
 await page.goto(url);
 await page.getByRole('button',{name:'Skip',exact:true}).click();
 await page.getByText(user.id,{exact:true}).first().click();
 await page.getByRole('button',{name:'Open public profile of Fixture sender'}).click();
 await page.getByRole('button',{name:'Message',exact:true}).click();
 await sent;
 user.id='replacement-account';
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.getByText(user.id,{exact:true}).first().waitFor();
 const completed=page.waitForResponse(r=>r.url().endsWith('/friend')&&r.request().method()==='POST');
 release();
 await (await completed).finished();
 await page.waitForTimeout(500);
 assert.equal(await page.getByText('Waiting for your contact').count(),0);
 assert.equal(await page.locator('textarea').count(),0);
 await page.getByRole("button",{name:"Skip",exact:true}).click({timeout:1500}).catch(()=>{});
 await page.getByText(user.id,{exact:true}).first().click();
 await page.getByRole("button",{name:"Open public profile of Fixture sender"}).click();
 await page.getByRole("button",{name:"Message",exact:true}).click();
 await page.getByText("Waiting for your contact").waitFor();
 console.log('Delayed room invitation discarded after account switch');
 privateAccepted=true;
 const composer=page.getByRole('textbox',{name:'Message',exact:true});
 await composer.waitFor();await page.waitForFunction(()=>!document.querySelector('textarea[aria-label="Message"]')?.disabled);
 await composer.fill('First synthetic envelope');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await page.getByText('A pending message conflicts with a server record. Reopen this chat to retry.',{exact:true}).waitFor();
 await page.getByText('Pending encrypted messages: 1',{exact:true}).waitFor();
 await composer.fill('Second synthetic envelope');
 await page.getByRole('button',{name:'Send',exact:true}).click();
 await page.waitForFunction(()=>document.body.innerText.includes('Second synthetic envelope'));
 const deadline=Date.now()+12000;
 while(posted.length<2&&Date.now()<deadline)await page.waitForTimeout(120);
 assert.equal(posted.length,2);
 await page.getByText('Pending encrypted messages: 1',{exact:true}).waitFor();
 await page.waitForTimeout(3300);
 assert.equal(posted.length,2,'Conflict must not starve other messages or retry continuously');
 assert.ok(posted.every(row=>row.expected===user.id));
 assert.notEqual(posted[0].id,posted[1].id);
 console.log('Private chat expected-account header and retained conflict with independent queued delivery passed');
}finally{
 await browser?.close();
 await server.close();
}

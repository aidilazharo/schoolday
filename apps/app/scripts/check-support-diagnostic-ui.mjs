import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.SCHOOLDAY_PLAYWRIGHT_MODULE?pathToFileURL(process.env.SCHOOLDAY_PLAYWRIGHT_MODULE).href:'playwright');
const webRoot=fileURLToPath(new URL('../',import.meta.url));
const url='http://127.0.0.1:4183/';
const api=(process.env.VITE_SCHOOLDAY_API_URL||'https://schoolday-ci.example.invalid').replace(/\/$/,'');
assert.equal(new URL(api).protocol,'https:');
assert.ok(new URL(api).hostname.endsWith('.invalid'),'Use a synthetic API origin only.');
const server=spawn('npm',['run','preview','--','--mode','pilot','--host','127.0.0.1','--port','4183','--strictPort'],{cwd:webRoot,stdio:'inherit'});
const supportPath='/v1/auth/me/support', preview='Platform: Web; Area: Notifications; Symptom: Does not load.';
let browser;
try{
 let ready=false;
 for(let i=0;i<50;i++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(resolve=>setTimeout(resolve,250))}
 assert.ok(ready,'Schoolday pilot did not start');
 browser=await chromium.launch({headless:true,executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1320,height:900}});
 page.setDefaultTimeout(9000);
 let signedIn=false,enabled=false;
 const announced=[],records=[],generic=[];
 let dropNextGeneric=false;
 const user={id:'support-fixture-user',fullName:'Synthetic Support Fixture',email:'support-fixture@example.invalid'};
 const session={token:'cookie',expiresAt:Date.now()+86400000,user};
 const cors={'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client','access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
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
  else if(path===supportPath)data={requests:records,...(enabled?{diagnosticsAvailable:true}:{})};
  else if(path===supportPath+'/create'){
   const body=request.postDataJSON();
   if(body.diagnostic){
    announced.push(body);
    records.push({id:body.id,category:'technical',subject:'Consented technical diagnostic',details:preview,status:'submitted',created:Date.now()});
   }else{
    generic.push(body);
    if(!records.some(record=>record.id===body.id))records.push({...body,status:'submitted',created:Date.now()});
    // Model a server that stored the request but whose reply did not reach the client.
    if(dropNextGeneric){dropNextGeneric=false;return route.abort('failed')}
   }
   data={ok:true,reference:body.id};
  }
  return route.fulfill({status,json:data,headers:cors});
 });
 await page.goto(url);
 const startup=page.getByRole('dialog',{name:'Quick quiz'});
 await startup.getByRole('button',{name:'Skip',exact:true}).click();
 await page.getByLabel('Email',{exact:true}).fill(user.email);
 await page.getByRole('button',{name:'Send login code'}).click();
 await page.getByLabel('Login code',{exact:true}).fill('111111');
 await page.getByRole('button',{name:'Verify code'}).click();
 await startup.getByRole('button',{name:'Skip',exact:true}).click();
 const off=page.waitForResponse(r=>new URL(r.url()).pathname===supportPath&&r.request().method()==='GET');
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Me',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:/Help & safety/}).click();
 assert.deepEqual(await (await off).json(),{requests:[]});
 const form=page.getByRole('form',{name:'Private technical diagnostic',exact:true});
 assert.equal(await form.count(),0);
 await page.locator('textarea').fill('UNSENT-GENERIC-DRAFT');
 enabled=true;
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await form.waitFor();
 const consent=form.getByRole('checkbox'),send=form.getByRole('button',{name:'Submit private diagnostic'});
 assert.equal(await form.locator('textarea,input:not([type=checkbox])').count(),0);
 assert.equal(await consent.isDisabled(),true);
 assert.equal(await send.isDisabled(),true);
 await form.getByLabel('Area',{exact:true}).selectOption('notifications');
 await form.getByLabel('Symptom',{exact:true}).selectOption('slow');
 assert.equal(await send.isDisabled(),true);
 await consent.check();
 assert.equal(await send.isEnabled(),true);
 await form.getByLabel('Symptom',{exact:true}).selectOption('not_loading');
 assert.equal(await consent.isChecked(),false);
 assert.equal(await send.isDisabled(),true);
 assert.ok(await form.getByText('Preview: '+preview,{exact:true}).isVisible());
 assert.deepEqual(announced,[]);
 await consent.check();await send.click();
 await page.getByRole('status').filter({hasText:'Private diagnostic submitted. Reference:'}).waitFor();
 assert.equal(announced.length,1);
 assert.match(announced[0].id,/^[a-f0-9-]{36}$/);
 assert.deepEqual(announced[0],{id:announced[0].id,diagnostic:{platform:'web',area:'notifications',symptom:'not_loading',consent:true}});
 await page.getByText('Consented technical diagnostic',{exact:true}).waitFor();
 assert.ok(await page.getByText(preview,{exact:true}).isVisible());
 assert.ok(await page.getByText('Reference: '+announced[0].id,{exact:true}).isVisible());
 assert.equal(await consent.isChecked(),false);
 assert.equal(await send.isDisabled(),true);
 assert.equal(await page.locator('textarea').inputValue(),'UNSENT-GENERIC-DRAFT');
 const subject=page.getByLabel('Subject',{exact:true});
 const description=page.locator('textarea');
 const submit=page.getByRole('button',{name:'Submit request',exact:true});
 const awaitRecorded=()=>page.getByRole('status').filter({hasText:'Request recorded. Reference:'}).waitFor();
 const failAfterSave=async()=>{
  dropNextGeneric=true;
  await submit.click();
  await page.getByRole('alert').waitFor();
 };
 await subject.fill('Synthetic unchanged retry');
 await description.fill('A general request to test retries.');
 await failAfterSave();
 await submit.click();
 await awaitRecorded();
 assert.deepEqual(generic[0],generic[1],'An identical retry reuses the saved request reference');
 assert.equal(records.filter(r=>r.id===generic[0].id).length,1);
 await subject.fill('Synthetic original draft');
 await description.fill('The original request.');
 await failAfterSave();
 await description.fill('A materially edited request.');
 await submit.click();
 await awaitRecorded();
 assert.notEqual(generic[2].id,generic[3].id,'An edited submission must not reuse the previous reference');
 await page.getByText('A materially edited request.',{exact:true}).waitFor();
 assert.equal(records.filter(r=>r.id===generic[3].id).length,1);
 console.log('Schoolday Help & safety passed: default off, preview, renewed consent after edit, exact private payload, unchanged retry deduplication, and a separate reference after editing.');
}finally{
 await browser?.close();
 server.kill('SIGTERM');
}

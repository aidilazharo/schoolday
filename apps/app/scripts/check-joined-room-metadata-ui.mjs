// Real live workspace, synthetic authenticated API, no production requests.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';
const fakeApi='https://joined-metadata.example.invalid';
process.env.VITE_SCHOOLDAY_API_URL=fakeApi;
const server=await createServer({mode:'pilot',base:'/',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']}});
const account='fictional-joined-account',revision='1'.repeat(64);
const room={id:'joined-fictional-room',name:'Synthetic secret group',kind:'class',institutionId:'fictional-school',institutionName:'Synthetic institution',institutionKind:'school',logoKey:null};
const live={...room,role:'administrator',canPost:true,lastMessage:{id:'fixture-message',text:'Synthetic private preview',senderName:'Fixture User',own:false,created:Date.now()}};
let online=true,joined=true,feature=true,grants=0,liveRequests=0,unexpected=0,lastIssue=0,oversizedGrant=false,browser;
try{
 await server.listen();const origin=new URL(server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
 await page.addInitScript(()=>{window.fixtureOnline=true;Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.fixtureOnline});});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin===origin.origin)return route.continue();
  if(url.origin!==fakeApi){unexpected++;return route.abort()}
  const headers={'access-control-allow-origin':origin.origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(!online)return route.abort('failed');
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const send=(json,status=200)=>route.fulfill({status,json,headers});
  if(url.pathname==='/v1/auth/status')return send({mode:'production',capabilities:{accountAuthentication:true,accountRegistration:true,privateSync:false,institutionRooms:true,offlineRoomMetadata:feature},serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'public'});
  if(url.pathname==='/v1/auth/session')return send({token:'cookie',expiresAt:4102444800000,user:{id:account,fullName:'Fixture User',email:'fixture@example.invalid'}});
  if(url.pathname==='/v1/auth/startup-quiz/v2')return send({id:'synthetic-startup',subject:'Mathematics',bankVersion:2,slot:1,prompt:'2 + 2 = ?',options:[{id:'a',text:'3'},{id:'b',text:'4'},{id:'c',text:'5'}],settled:false,balance:0});
  if(url.pathname==='/v1/rooms/list'){liveRequests++;return send({rooms:joined?[live]:[]})}
  if(url.pathname==='/v1/rooms/joined-metadata/sync'){
   assert.equal(req.headers()['x-schoolday-expected-account'],account);
   assert.equal(req.method(),'POST');grants++;
   const known=req.postDataJSON().known,now=Math.max(Date.now(),lastIssue+1);lastIssue=now;
   const grant={schema:1,account,scope:'a'.repeat(64),issuedAt:now,serverTime:now,expiresAt:now+75000,order:joined?[revision]:[],
     upserts:joined&&!known.includes(revision)?[{revision,room}]:[],tombstones:known.filter(r=>!joined||r!==revision)};
   if(oversizedGrant)return route.fulfill({status:200,headers,contentType:'application/json',body:' '.repeat(512*1024)+JSON.stringify(grant)});
   return send(grant);
  }
  if(url.pathname.startsWith('/v1/rooms/')){unexpected++;return send({},404)}
  return send({},404);
 });
 await page.goto(origin.href,{waitUntil:'domcontentloaded'});
 await page.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true}).click();
 const liveGroup=page.getByRole('button',{name:/Synthetic secret group/i});
 await liveGroup.waitFor();
 // The grant validator uses both wall and monotonic time. Keep the real browser
 // clock synchronized with the synthetic server and its asynchronous requests.
 async function waitForCurrentGrant(afterIssue=0){
  // Poll the resolved asynchronous IndexedDB/decryption result explicitly.
  // Playwright waitForFunction can treat a pending Promise as truthy.
  const stop=performance.now()+60_000;
  while(performance.now()<stop){
   const grant=await page.evaluate(async ({account,id,afterIssue})=>{
   const base='https://joined-metadata.example.invalid',sessionExpiry=4102444800000;
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('schoolday-live');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   let row;
   try{row=await new Promise((resolve,reject)=>{
    const r=db.transaction('local_metadata').objectStore('local_metadata').get('joined-room-metadata-v1:'+JSON.stringify([base,account,sessionExpiry]));
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
   })}finally{db.close()}
   if(!row?.ciphertext||!row.instance)return false;
   const {readJoinedMetadata}=await import('/src/joinedRoomMetadataStore.ts');
   const state=await readJoinedMetadata({base,account,sessionExpiry,instance:row.instance});
   const grant=state.grant;
   return grant&&grant.issuedAt>afterIssue&&grant.entries.some(e=>e.room.id===id)
    ?{issuedAt:grant.issuedAt,deadlineWall:grant.deadlineWall}:false;
   },{account,id:room.id,afterIssue});
   if(grant)return grant;
   await page.waitForTimeout(100);
  }
  assert.fail('Timed out waiting for a fresh authenticated joined-room grant');
 }
 await waitForCurrentGrant();
 assert.ok(grants>0);assert.ok(liveRequests>0);
 // A syntactically valid but excessive HTTP body must retire the previous
 // grant, not silently renew its offline authorization window.
 oversizedGrant=true;
 const priorRequests=grants;
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 const stopped=Date.now()+60_000;
 while(grants===priorRequests&&Date.now()<stopped)await page.waitForTimeout(100);
 assert.ok(grants>priorRequests,'oversized response was requested');
 const retiredBy=Date.now()+15_000;let retired=false;
 while(Date.now()<retiredBy){
 retired=await page.evaluate(async ({account,base})=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('schoolday-live');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
  try{
   const row=await new Promise((resolve,reject)=>{const r=db.transaction('local_metadata').objectStore('local_metadata').get('joined-room-metadata-v1:'+JSON.stringify([base,account,4102444800000]));r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   return !!row&&!row.ciphertext&&!row.secret;
  }finally{db.close()}
 },{account,base:fakeApi});
 if(retired)break;await page.waitForTimeout(100);
 }
 assert.ok(retired,'oversized response must clear old grant');
 oversizedGrant=false;
 const rejectedIssue=lastIssue;
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await waitForCurrentGrant(rejectedIssue);
 const setNetwork=async value=>{online=value;await page.evaluate(value=>{window.fixtureOnline=value;window.dispatchEvent(new Event(value?'online':'offline'))},value)};
 await setNetwork(false);
 const saved=page.getByRole('region',{name:'Saved joined groups'});
 await saved.waitFor();
 await saved.getByRole('button',{name:/Synthetic secret group/i}).click();
 await saved.getByRole('heading',{name:'Synthetic secret group',exact:true}).waitFor();
 assert.equal(await page.getByText('Synthetic private preview',{exact:false}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Groups',exact:true}).count(),0);
 assert.equal(await page.getByRole('textbox',{name:/message/i}).count(),0);
 assert.equal(unexpected,0,'cached metadata navigation must not request room content');
 // Reconnect before expiry with a revoked membership; a subsequent outage
 // must not reveal the former grant even though its original lease could last.
 joined=false;
 await setNetwork(true);
 await saved.waitFor({state:'detached'});
 await page.getByText('No joined groups yet. Search for a school or university to join.',{exact:true}).waitFor();
 await setNetwork(false);
 await saved.getByText('Saved group access is unavailable or expired.').waitFor();
 assert.equal(await saved.getByText('Synthetic secret group',{exact:true}).count(),0);
 // A fresh explicit server membership can establish a new current grant.
 const priorIssue=lastIssue;
 joined=true;
 await setNetwork(true);
 await saved.waitFor({state:'detached'});
 await liveGroup.waitFor();
 // Require a fresh post-rejoin grant, not the earlier revoked IndexedDB row.
 // If the immediate sync races the room-list refresh, the ordinary foreground
 // poll has one full 45-second interval to obtain a current grant.
 await waitForCurrentGrant(priorIssue);
 // Age the genuine lease before going offline so offline navigation cannot
 // accidentally restart its 75-second lifetime without the test noticing.
 await page.waitForTimeout(5000);
 const current=await waitForCurrentGrant(priorIssue);
 const offlineAt=await page.evaluate(()=>Date.now());
 assert.ok(current.deadlineWall>offlineAt,'fresh grant must be unexpired when navigation becomes offline');
 assert.ok(current.deadlineWall-offlineAt<=75_000);
 await setNetwork(false);
 await saved.getByRole('button',{name:/Synthetic secret group/i}).waitFor();
 // Expiry is measured from the original authenticated request, not offline open.
 await page.waitForFunction(deadline=>Date.now()>=deadline,current.deadlineWall,{timeout:76_000});
 await saved.getByText('Saved group access is unavailable or expired.').waitFor({timeout:4000});
 assert.equal(await saved.getByText('Synthetic secret group',{exact:true}).count(),0);
 joined=false;
 await setNetwork(true);
 await saved.waitFor({state:'detached'});
 await page.getByText('No joined groups yet. Search for a school or university to join.',{exact:true}).waitFor();
 await setNetwork(false);
 await saved.getByText('Saved group access is unavailable or expired.').waitFor();
 assert.equal(await saved.getByText('Synthetic secret group',{exact:true}).count(),0);
 assert.equal(unexpected,0);assert.deepEqual(errors,[]);
 console.log('Joined metadata UI: authenticated grant, offline metadata-only navigation, expiry and revoked membership revalidation passed.');
}finally{await browser?.close();await server.close()}

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixtureOrigin='https://schoolday-fixture.invalid';
const account='synthetic-account';
const scope={base:fixtureOrigin,account,token:'cookie'};
const pack=(version,coverage='imported-snapshot')=>({schemaVersion:1,country:'MY',version,coverage,institutions:[
 {id:'fixture-school',name:'Fixture School',kind:'school',level:'primary',featured:true},
 {id:'fixture-reconnect',name:'Recovery School',kind:'school',level:'primary',featured:true},
 {id:'fixture-foreground',name:'Return School',kind:'school',level:'primary',featured:true},
 {id:'fixture-sync',name:'Sync School',kind:'school',level:'primary',featured:true},
 {id:'fixture-sync-denied',name:'Fallback School',kind:'school',level:'primary',featured:true},
]});
const mostRecent=pack('3333333333333333');
const fetchPack=pack('2222222222222222');
const first=pack('1111111111111111','featured-only');
const currentSession={token:'cookie',expiresAt:Date.now()+600000,user:{id:account,fullName:'Synthetic User',email:'student@example.invalid'}};

process.env.VITE_SCHOOLDAY_API_URL=fixtureOrigin;
const server=await createServer({mode:'production-site',optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try{
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 for(const fallback of [false,true]){
  const context=await browser.newContext({serviceWorkers:'block'});
  await context.route('**/*', route=>{
   const url=route.request().url();
   if(url===new URL('sd010-storage-fixture',origin).href)
    return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Schoolday synthetic storage fixture</title>'});
   return url.startsWith(origin)?route.continue():route.abort();
  });
  if(fallback)await context.addInitScript(()=>{Object.defineProperty(window,'BroadcastChannel',{value:undefined});Object.defineProperty(navigator,'locks',{value:undefined});});
  const open=async()=>{
   const page=await context.newPage();
   await page.goto(new URL('sd010-storage-fixture',origin).href);
   return page;
  };
  const a=await open(),b=await open();
  const watch=async()=>{
   const mod=await import('/src/liveStorageCoordination.ts');
   window.commitEvents=[];
   mod.watchLiveStorage(kind=>window.commitEvents.push(kind));
  };
  await a.evaluate(watch);
  await b.evaluate(watch);
  const add=(page,id)=>page.evaluate(async({scope,id})=>(await import('/src/groupJoinQueue.ts')).enqueueGroupJoin(scope,id),{scope,id});
  const read=(page,scope)=>page.evaluate(async scope=>(await import('/src/groupJoinQueue.ts')).readGroupJoinQueue(scope),scope);
  await Promise.all([add(a,'school-a'),add(b,'school-b'),add(a,'school-a')]);
  assert.deepEqual((await read(b,scope)).sort(),['school-a','school-b']);
  assert.deepEqual(await read(b,{...scope,account:'other-account'}),[]);
  // Queue acknowledgement from one tab cannot erase a different queued operation.
  await Promise.all([add(b,'school-c'),a.evaluate(async scope=>(await import('/src/groupJoinQueue.ts')).removeGroupJoin(scope,'school-a'),scope)]);
  assert.deepEqual((await read(a,scope)).sort(),['school-b','school-c']);
  await b.waitForFunction(()=>window.commitEvents.filter(x=>x==='join-queue').length>=3);
  const signalMark=await b.evaluate(()=>window.commitEvents.length);
  await add(a,'school-d');
  await b.waitForFunction(n=>window.commitEvents.length>n,signalMark);
  await a.close();
  const c=await open();
  assert.deepEqual((await read(c,scope)).sort(),['school-b','school-c','school-d']);
  // Upgrade real v2 plaintext in place. A copied or damaged envelope must
  // never become another account's request or be replaced by an empty queue.
  const migration={...scope,account:'migration'};
  const record=(target,operation)=>c.evaluate(async({target,operation})=>{
   const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('schoolday-live');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
   });
   try{
    const key='group-joins-v2:'+JSON.stringify([target.base,target.account]);
    const tx=db.transaction('local_metadata','readwrite');
    const records=tx.objectStore('local_metadata');
    return await new Promise((resolve,reject)=>{
     const req=records.get(key);
     req.onsuccess=()=>{
      if(operation==='seed')records.put({key,ids:['school-old','school-old','bad id']});
      if(operation==='copy')records.put({...req.result,key:'group-joins-v2:'+JSON.stringify([target.base,'copy'])});
     };
     tx.onabort=()=>reject(tx.error);
     tx.oncomplete=()=>{
      const row=req.result;
      resolve([row?.ids===undefined,row?.secret?.extractable,row?.ciphertext instanceof ArrayBuffer]);
     };
    });
   }finally{db.close()}
  },{target,operation});
  await record(migration,'seed');
  assert.deepEqual(await read(b,migration),['school-old']);
  assert.deepEqual(await record(migration,'copy'),[true,false,true]);
  await assert.rejects(read(b,{...scope,account:'copy'}));
  await b.evaluate(async target=>{
   const queue=await import('/src/groupJoinQueue.ts');
   const original=crypto.subtle.encrypt.bind(crypto.subtle);
   await new Promise(started=>{
    crypto.subtle.encrypt=async (...args)=>{
     await new Promise(resume=>{window.resumeEncryption=resume;started()});
     return original(...args);
    };
    window.pendingWrite=queue.enqueueGroupJoin(target,'school-late').then(()=>false,error=>error.message==='Group requests reset');
   });
  },migration);
  await c.evaluate(async target=>(await import('/src/groupJoinQueue.ts')).clearGroupJoinQueue(target),migration);
  assert.equal(await b.evaluate(()=>{delete crypto.subtle.encrypt;window.resumeEncryption();return window.pendingWrite}),true);
  assert.deepEqual(await record(migration,'inspect'),[true,undefined,false]);
  assert.deepEqual(await read(b,migration),[]);
  assert.deepEqual((await read(c,scope)).sort(),['school-b','school-c','school-d']);
  const save=(page,pack,checkedAt,seen)=>page.evaluate(async ({base,pack,checkedAt,seen})=>(await import('/src/institutionCache.ts')).writeInstitutionCache(base,{pack,checkedAt},seen),{base:fixtureOrigin,pack,checkedAt,seen});
  await save(b,first,1,null);
  const promotion=await save(c,fetchPack,2,null);
  assert.equal(promotion.pack.version,fetchPack.version,'A complete catalogue may replace featured-only');
  const revision=(page,value)=>page.evaluate(async value=>(await import('/src/institutionCache.ts')).catalogueRevision(value),value);
  const version=await revision(c,promotion);
  const initial=await save(c,mostRecent,3,version);
  const initialRevision=await revision(c,initial);
  assert.equal(initial.pack.version,mostRecent.version);
  assert.equal((await save(b,fetchPack,4,version)).pack.version,mostRecent.version,'A late tab must not replace a newly committed full catalogue');
  assert.equal((await save(c,first,5,initialRevision)).pack.version,mostRecent.version,'A featured response must not replace the live full catalogue');

  // A corrected clock can repeat an earlier timestamp and the version hash
  // can stay the same. The repeat must not allow an earlier tab to write.
  const future=await save(c,mostRecent,1_000_000,initialRevision);
  const corrected=await save(c,mostRecent,3,await revision(c,future));
  assert.equal(corrected.checkedAt,3,'Successful revalidation on a corrected clock starts a new freshness interval');
  assert.notDeepEqual(await revision(c,corrected),initialRevision);
  assert.deepEqual(await save(b,fetchPack,10,initialRevision),corrected,'A read from the former clock state is still stale');
  const unsupportedOldRequest={version:mostRecent.version,checkedAt:3};
  assert.deepEqual(await save(b,fetchPack,10,unsupportedOldRequest),corrected,'A revision from before the commit ID existed cannot overwrite the upgraded record');
  const restored=await save(c,fetchPack,10,await revision(c,corrected));
  assert.equal(restored.pack.version,fetchPack.version,'A fresh tab can still install a complete update');
  const legacy=await c.evaluate(async base=>{
   const key='institutions-MY:'+base;
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('schoolday-live');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   try{return await new Promise((resolve,reject)=>{const tx=db.transaction('public_content_cache','readwrite'),store=tx.objectStore('public_content_cache');let identity;
    tx.oncomplete=()=>resolve(identity);tx.onerror=tx.onabort=()=>reject(tx.error);
    const r=store.get(key);r.onsuccess=()=>{const row=r.result;identity=[row.pack.version,row.checkedAt,row.commitId];row.extra={syntheticToken:'not-public'};row.pack.institutions[0].privateFields={members:['fixture']};row.pack.cycle=row.pack;store.put(row)};
   })}finally{db.close()}
  },fixtureOrigin);
  const scrubbed=await b.evaluate(async base=>(await import('/src/institutionCache.ts')).readInstitutionCache(base),fixtureOrigin);
  assert.deepEqual([scrubbed.pack.version,scrubbed.checkedAt,scrubbed.commitId],legacy,'Scrubbing does not change the revision');
  const stored=await c.evaluate(async base=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('schoolday-live');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   try{return await new Promise((resolve,reject)=>{const r=db.transaction('public_content_cache').objectStore('public_content_cache').get('institutions-MY:'+base);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}finally{db.close()}
  },fixtureOrigin);
  assert.ok(!('extra' in stored)&&!('cycle' in stored.pack)&&!('privateFields' in stored.pack.institutions[0]),'Legacy raw private extras must be physically removed');
  const extra={...fetchPack,privateField:'synthetic',institutions:fetchPack.institutions.map(item=>({...item,token:'fixture'}))};
  const next=await save(c,extra,11,await revision(c,scrubbed));
  assert.ok(!('privateField' in next.pack)&&!('token' in next.pack.institutions[0]));

  await c.evaluate(async scope=>(await import('/src/groupJoinQueue.ts')).clearGroupJoinQueue(scope),scope);
  assert.deepEqual(await read(b,scope),[]);
  await context.close();
  console.log('Live storage: concurrent requests, restart, account scope and clock-corrected catalogue passed ('+(fallback?'storage-event fallback':'BroadcastChannel')+')');
 }

 // Exercise the actual live UI with a synthetic HTTPS API, never production.
 const ui=await browser.newContext({serviceWorkers:'block'});
 await ui.addInitScript(()=>{
  const trial={requests:0,outcome:'denied',granted:false,estimateFailure:false,holdEstimate:false};
  let releaseEstimate;
  window.releaseStorageEstimate=()=>{const release=releaseEstimate;releaseEstimate=null;release({usage:999,quota:1000})};
  window.storageTrial=trial;
  const fakeRequest=async()=>{
   trial.requests++;
   if(trial.outcome==='failed')throw Error('Synthetic browser failure');
   trial.granted=trial.outcome==='granted';
   return trial.granted;
  };
  window.setStorageTrialAvailable=value=>{
   Object.defineProperty(navigator.storage,'persist',{configurable:true,value:value?fakeRequest:undefined});
  };
  Object.defineProperty(navigator.storage,'estimate',{value:async()=>{
   if(trial.estimateFailure)throw Error('Synthetic estimate failure');
   if(trial.holdEstimate)return new Promise(resolve=>{releaseEstimate=resolve;trial.estimateWaiting=true});
   return {usage:262144,quota:4194304};
  }});
  Object.defineProperty(navigator.storage,'persisted',{value:async()=>trial.granted});
  window.setStorageTrialAvailable(true);
  // The Chromium fixture uses no OS sync permission or external traffic.
  // Keep the real browser event target, but inject synthetic controller and
  // registration handles so each feature/denial branch is deterministic.
  const trialSync=window.fixtureSyncTrial={mode:'unavailable',requests:0,tags:[]};
  const controls=navigator.serviceWorker;
  const controller={scriptURL:new URL('/sw.js',location.origin).href};
  Object.defineProperty(controls,'controller',{configurable:true,get:()=>controller});
  Object.defineProperty(controls,'getRegistration',{configurable:true,value:async()=>{
   if(trialSync.mode==='unavailable')return {active:controller};
   return {active:controller,sync:{
    getTags:async()=>[...trialSync.tags],
    register:async tag=>{
     trialSync.requests++;
     if(trialSync.mode==='denied')throw Error('Synthetic sync denied');
     trialSync.tags.push(tag);
    },
   }};
  }});
  window.fixtureWake=(source='controller',payload={type:'schoolday-reconnect-v1'})=>{
   const event=new Event('message');
   Object.defineProperties(event,{source:{value:source==='controller'?controller:{}},data:{value:payload}});
   controls.dispatchEvent(event);
  };
 });
 let online=false,accountBoundGroupJoin=false;
 const attempts=[];
 const submitted=[];
 await ui.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.href.startsWith(origin))return route.continue();
  if(url.origin!==fixtureOrigin)return route.abort();
  const headers={'access-control-allow-origin':new URL(origin).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const capabilities={accountAuthentication:true,accountRegistration:true,privateSync:false,institutionRooms:true,walletSettlement:false,...(accountBoundGroupJoin?{accountBoundGroupJoin:true}:{})};
  if(url.pathname==='/v1/auth/status')return route.fulfill({json:{capabilities,registrationMode:'public'},headers});
  if(url.pathname==='/v1/auth/session')return route.fulfill({json:currentSession,headers});
  if(url.pathname==='/v1/institutions/MY')return route.fulfill({json:mostRecent,headers});
  if(url.pathname==='/v1/rooms/list')return route.fulfill({json:{rooms:[]},headers});
  if(url.pathname==='/v1/rooms/community/join'){
   attempts.push(request.headers()['x-schoolday-expected-account']);
   if(!online)return route.abort();
   submitted.push([request.headers()['x-schoolday-expected-account'],request.postDataJSON().institutionId]);
   return route.fulfill({json:{roomId:'synthetic-room'},headers});
  }
  return route.fulfill({status:404,json:{error:'Fixture route not configured'},headers});
 });
 const one=await ui.newPage(),two=await ui.newPage();
 await Promise.all([one.goto(origin),two.goto(origin)]);
 // The notification preference is account-scoped and shared across tabs.
 // Dismissing twice races the intended storage-event update: the second
 // button disappears as soon as the first tab declines notifications.
 const setup=page=>page.getByRole('region',{name:'Notification setup'});
 const skipQuiz=async page=>{
  // The guest startup dialog is replaced when cookie restoration completes.
  // Dismiss the actual authenticated quiz, not the transient guest quiz.
  const quiz=page.getByRole('dialog',{name:'Quick quiz'});
  await quiz.getByText('Learning points',{exact:true}).waitFor();
  await quiz.getByRole('button',{name:'Skip',exact:true}).click();
  await quiz.waitFor({state:'hidden'});
 };
 await Promise.all([skipQuiz(one),skipQuiz(two)]);
 await Promise.all([setup(one).waitFor(),setup(two).waitFor()]);
 await setup(one).getByRole('button',{name:'Not now',exact:true}).click();
 await Promise.all([setup(one).waitFor({state:'hidden'}),setup(two).waitFor({state:'hidden'})]);
 assert.equal(await two.evaluate(key=>localStorage.getItem(key),'schoolday-push-disabled:'+account),'yes',
  'Declining notifications in one tab must persist the account preference in both tabs');
 const search=async page=>{
  const input=page.getByRole('searchbox',{name:'Search groups or institutions'});
  await input.waitFor();
  await input.fill('Fixture');
  assert.equal(await input.inputValue(),'Fixture');
 };
 await Promise.all([search(one),search(two)]);
 const group=/Fixture School/i;
 try{await one.getByRole('button',{name:group}).click({timeout:10000})}
 catch(error){console.error('Synthetic workspace:',await one.locator('main').innerText());throw error}
 await two.getByRole('button',{name:/Fixture School.*Requested/i}).waitFor();
 assert.ok(await two.getByRole('button',{name:/Fixture School.*Requested/i}).isDisabled());
 const reloadedRooms=two.waitForResponse(r=>r.url()===fixtureOrigin+'/v1/rooms/list'&&r.status()===200);
 await two.reload();
 await reloadedRooms;
 const readQueue=()=>two.evaluate(async scope=>(await import('/src/groupJoinQueue.ts')).readGroupJoinQueue(scope),scope);
 assert.deepEqual(await readQueue(),['fixture-school'],'An older API must not cause queued requests to be sent or discarded');
 assert.deepEqual(attempts,[],'Never fall back to an unguarded request');
 await one.getByRole('button',{name:'Profile',exact:true}).click();
 // Keep the join pending in real IndexedDB while the user exercises all
 // storage controls in a different tab, then prove it still delivers once.
 const expectPending=async stage=>{
  assert.deepEqual(await readQueue(),['fixture-school'],stage+' must preserve unsent group joins');
  assert.deepEqual(attempts,[],stage+' must not bypass the account-binding capability');
 };
 await expectPending('Opening Profile');
 const storage=one.getByRole('region',{name:'Browser storage'});
 const keep=storage.getByRole('button',{name:'Keep offline data on this browser'});
 const refreshStorage=storage.getByRole('button',{name:'Refresh browser storage'});
 const requests=()=>one.evaluate(()=>window.storageTrial.requests);
 await storage.getByText('Estimated usage: 256 KiB. Estimated quota: 4 MiB.',{exact:true}).waitFor();
 assert.equal(await requests(),0,'Viewing a quota estimate must not ask for persistence');
 await keep.click();
 await storage.getByRole('status').filter({hasText:'Persistent storage wasn’t granted.'}).waitFor();
 assert.equal(await requests(),1);
 await expectPending('Denied persistence');

 await one.evaluate(()=>{window.storageTrial.outcome='failed';});
 await keep.click();
 await storage.getByRole('status').filter({hasText:'Could not request persistent storage.'}).waitFor();
 assert.equal(await requests(),2);
 await expectPending('Failed persistence');

 await one.evaluate(()=>{window.storageTrial.estimateFailure=true;window.setStorageTrialAvailable(false);});
 await refreshStorage.click();
 await storage.getByText('Estimated usage: unavailable. Estimated quota: unavailable.',{exact:true}).waitFor();
 await storage.getByText('This browser does not offer a persistent storage request here.',{exact:true}).waitFor();
 assert.equal(await keep.isDisabled(),true);
 assert.equal(await requests(),2,'Refreshing or an unavailable API must not ask for persistence');
 await expectPending('Refreshing without persistence support');

 await one.evaluate(()=>{window.storageTrial.estimateFailure=false;window.storageTrial.outcome='granted';window.setStorageTrialAvailable(true);});
 await refreshStorage.click();
 await storage.getByText('Estimated usage: 256 KiB. Estimated quota: 4 MiB.',{exact:true}).waitFor();
 await keep.click();
 await storage.getByRole('status').filter({hasText:'Persistent storage is enabled.'}).waitFor();
 assert.equal(await keep.isDisabled(),true);
 assert.equal(await requests(),3);
 await expectPending('Granted persistence');
 await one.clock.install();
 await one.evaluate(()=>{window.storageTrial.holdEstimate=true;});
 await refreshStorage.click();
 await one.waitForFunction(()=>window.storageTrial.estimateWaiting);
 await one.clock.fastForward(2500);
 const noEstimate=storage.getByText('Estimated usage: unavailable. Estimated quota: unavailable.',{exact:true});
 await noEstimate.waitFor({timeout:4000});
 assert.equal(await refreshStorage.isEnabled(),true);
 assert.equal(await storage.getByRole('status').filter({hasText:'Persistent storage is enabled.'}).isVisible(),true);
 await one.evaluate(async()=>{
  window.releaseStorageEstimate();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 });
 assert.equal(await noEstimate.isVisible(),true,'An estimate returned after the deadline must not replace the UI');
 await expectPending('A stalled estimate');
 assert.equal(await requests(),3,'A stalled read must not ask for storage permission');
 await one.evaluate(()=>{window.storageTrial.holdEstimate=false});
 await refreshStorage.click();
 await storage.getByText('Estimated usage: 256 KiB. Estimated quota: 4 MiB.',{exact:true}).waitFor();

 const owned=['schoolday-shell-%2F:schoolday-shell-vdev','schoolday-shell-%2F:schoolday-shell-0123456789abcdef0123'];
 const retained=['schoolday-shell-%2Fschoolday%2F:schoolday-shell-vdev',owned[1]+'-private','unrelated-cache'];
 const other={...scope,account:'synthetic-other-account'};
 const envelope={id:'synthetic-unsent-envelope',account,conversation:'fictional-chat',ciphertext:'a'.repeat(58),created:123};
 await one.evaluate(async({owned,retained,other,envelope})=>{
  for(const key of [...owned,...retained])await (await caches.open(key)).put('/local-fixture-asset',new Response('fictional cache data'));
  const {enqueueGroupJoin}=await import('/src/groupJoinQueue.ts');await enqueueGroupJoin(other,'other-pending');
  const {queueEncryptedMessage}=await import('/src/encryptedOutbox.ts');await queueEncryptedMessage(envelope);
  localStorage.setItem('sd026-fixture-sentinel','kept');
 },{owned,retained,other,envelope});
 const appCaches=()=>two.evaluate(()=>caches.keys());
 const clear=storage.getByRole('button',{name:'Clear cached app files',exact:true});
 const confirmClear=storage.getByRole('button',{name:'Confirm clear cached app files',exact:true});
 await clear.click();
 await storage.getByText('Your pending work stays on this browser. Reconnect and reload before relying on offline access.',{exact:true}).waitFor();
 for(const key of owned)assert.ok((await appCaches()).includes(key),'Prompt must not clear a cache');
 await storage.getByRole('button',{name:'Cancel cache clear',exact:true}).click();
 assert.equal(await confirmClear.count(),0);
 for(const key of owned)assert.ok((await appCaches()).includes(key),'Cancel must not clear a cache');
 await clear.click();
 await confirmClear.click();
 await storage.getByText('Cached app files cleared.',{exact:true}).waitFor();
 for(const key of owned)assert.equal((await appCaches()).includes(key),false);
 for(const key of retained)assert.ok((await appCaches()).includes(key),'Unowned cache was removed: '+key);
 await expectPending('Confirmed cache clear');
 assert.deepEqual(await two.evaluate(async other=>(await import('/src/groupJoinQueue.ts')).readGroupJoinQueue(other),other),['other-pending']);
 assert.deepEqual(await two.evaluate(async({account,conversation})=>
  (await import('/src/encryptedOutbox.ts')).pendingEncryptedMessages(account,conversation),envelope),[envelope]);
 assert.equal(await two.evaluate(()=>localStorage.getItem('sd026-fixture-sentinel')),'kept');
 assert.equal(await requests(),3,'Cache clear must not change persistence');
 await clear.click();
 await confirmClear.click();
 await storage.getByText('No cached app files to clear.',{exact:true}).waitFor();
 const delivered=two.waitForResponse(r=>r.url()===fixtureOrigin+'/v1/rooms/community/join'&&r.request().method()==='POST'&&r.status()===200,{timeout:10000});
 online=true;
 accountBoundGroupJoin=true;
 await two.bringToFront();
 await two.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await delivered;
 let pending=[];
 for(let i=0;i<25;i++){
  pending=await readQueue();
  if(pending.length===0)break;
  await new Promise(resolve=>setTimeout(resolve,40));
 }
 assert.deepEqual(pending,[]);
 assert.deepEqual(submitted,[[account,'fixture-school']]);
 assert.deepEqual(attempts,[account]);
 console.log('Live workspace UI: account-bound offline joins, bounded read-only quota, exact cache clear with queue preservation, and browser storage outcomes passed.');

 // Reset the existing polling timer so this proof can't pass by waiting for
 // the periodic 20-second refresh. Only one foreground page can deliver.
 await one.close();
 await two.clock.install();
 const loaded=two.waitForResponse(r=>r.url()===fixtureOrigin+'/v1/rooms/list'&&r.status()===200);
 await two.reload();
 await loaded;
 await two.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true}).click();
 await setup(two).waitFor({state:'hidden'});
 assert.equal(await two.evaluate(key=>localStorage.getItem(key),'schoolday-push-disabled:'+account),'yes',
  'The account opt-out must survive a full reload');
 const queueThroughUI=async name=>{
  const input=two.getByRole('searchbox',{name:'Search groups or institutions'});
  await input.fill(name);
  await two.getByRole('button',{name:new RegExp(name,'i')}).click();
  await two.getByRole('button',{name:new RegExp(name+'.*Requested','i')}).waitFor();
 };
 const joinResponse=id=>two.waitForResponse(r=>r.url()===fixtureOrigin+'/v1/rooms/community/join'&&r.request().method()==='POST'&&r.request().postDataJSON().institutionId===id&&r.status()===200,{timeout:6000});
 async function expectEmptyQueue(){
  for(let i=0;i<25;i++){
   if((await readQueue()).length===0)return;
   await new Promise(resolve=>setTimeout(resolve,40));
  }
  assert.deepEqual(await readQueue(),[]);
 }
 online=false;
 await queueThroughUI('Recovery School');
 assert.deepEqual(await readQueue(),['fixture-reconnect']);
 online=true;
 const reconnected=joinResponse('fixture-reconnect');
 await two.evaluate(()=>{for(let i=0;i<6;i++)window.dispatchEvent(new Event('online'))});
 await reconnected;
 await expectEmptyQueue();
 assert.deepEqual(submitted.filter(([,id])=>id==='fixture-reconnect'),[[account,'fixture-reconnect']]);

 online=false;
 await queueThroughUI('Return School');
 await two.evaluate(()=>{
  window.fixtureForeground=false;
  Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.fixtureForeground?'visible':'hidden'});
 });
 online=true;
 await two.evaluate(()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'))});
 const hiddenPoll=two.waitForResponse(r=>r.url()===fixtureOrigin+'/v1/rooms/list'&&r.status()===200);
 await two.clock.fastForward(21_000);
 await hiddenPoll;
 assert.deepEqual(await readQueue(),['fixture-foreground']);
 assert.deepEqual(submitted.filter(([,id])=>id==='fixture-foreground'),[],'Hidden document must not drain on browser events');
 const foregrounded=joinResponse('fixture-foreground');
 await two.evaluate(()=>{
  window.fixtureForeground=true;
  document.dispatchEvent(new Event('visibilitychange'));
 });
 await foregrounded;
 await expectEmptyQueue();
 assert.deepEqual(submitted,[[account,'fixture-school'],[account,'fixture-reconnect'],[account,'fixture-foreground']]);
 assert.deepEqual(await two.evaluate(()=>window.fixtureSyncTrial.tags),[],'Unsupported sync must not affect foreground retry');

 online=false;
 await two.evaluate(()=>{
  window.fixtureSyncTrial.mode='supported';
  window.fixtureNetwork=false;
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.fixtureNetwork});
 });
 await queueThroughUI('Sync School');
 await two.waitForFunction(()=>window.fixtureSyncTrial.tags.length===1,null,{timeout:8000});
 assert.deepEqual(await two.evaluate(()=>window.fixtureSyncTrial.tags),['schoolday-reconnect-v1']);
 assert.deepEqual(await readQueue(),['fixture-sync']);
 online=true;
 await two.evaluate(()=>{window.fixtureNetwork=true;});
 const requestsBeforeIgnored=attempts.length;
 await two.evaluate(()=>{
  window.fixtureForeground=false;
  window.fixtureWake();
  window.fixtureForeground=true;
  window.fixtureWake('other-worker');
  window.fixtureWake('controller',{type:'schoolday-reconnect-v1',extra:true});
 });
 await new Promise(resolve=>setTimeout(resolve,125));
 assert.equal(attempts.length,requestsBeforeIgnored,'Hidden, other-worker and non-exact signals must not try delivery');
 assert.deepEqual(await readQueue(),['fixture-sync']);
 const signaled=joinResponse('fixture-sync');
 await two.evaluate(()=>{for(let i=0;i<6;i++)window.fixtureWake();});
 await signaled;
 await expectEmptyQueue();
 assert.deepEqual(submitted.filter(([,id])=>id==='fixture-sync'),[[account,'fixture-sync']]);
 assert.equal(await two.evaluate(()=>window.fixtureSyncTrial.requests),1,'One fixed tag registers for pending work');

 online=false;
 await two.evaluate(()=>{
  window.fixtureNetwork=false;window.fixtureSyncTrial.mode='denied';window.fixtureSyncTrial.tags=[];
 });
 await queueThroughUI('Fallback School');
 await two.waitForFunction(()=>window.fixtureSyncTrial.requests>1,null,{timeout:8000});
 assert.deepEqual(await two.evaluate(()=>window.fixtureSyncTrial.tags),[]);
 assert.deepEqual(await readQueue(),['fixture-sync-denied']);
 online=true;
 const deniedFallback=joinResponse('fixture-sync-denied');
 await two.evaluate(()=>{window.fixtureNetwork=true;window.dispatchEvent(new Event('online'));});
 await deniedFallback;
 await expectEmptyQueue();
 assert.deepEqual(submitted.filter(([,id])=>id==='fixture-sync-denied'),[[account,'fixture-sync-denied']]);
 console.log('Live workspace UI: guarded optional sync, denial fallback, hidden queue, and foreground reconnect passed.');

}finally{
 await browser?.close();
 await server.close();
}

// Run the isolated cold-restart registration/directory exercise on the same
// non-live reviewed and exact-main web CI paths, not only in release builds.
execFileSync(process.execPath,[fileURLToPath(new URL('./check-offline-catalogue-restart.mjs',import.meta.url))],{stdio:'inherit'});

// Exercise private local assessment storage in the same non-live CI paths.
execFileSync(process.execPath,[fileURLToPath(new URL('./check-assessment-account-scope.mjs',import.meta.url))],{stdio:'inherit'});
execFileSync(process.execPath,[fileURLToPath(new URL('./check-joined-room-metadata-storage.mjs',import.meta.url))],{stdio:'inherit'});
execFileSync(process.execPath,[fileURLToPath(new URL('./check-joined-room-metadata-ui.mjs',import.meta.url))],{stdio:'inherit'});

// Exercise session startup recovery in a separate synthetic browser process.
execFileSync(process.execPath,[fileURLToPath(new URL('./check-session-recovery.mjs',import.meta.url))],{stdio:'inherit'});

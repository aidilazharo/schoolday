import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
const server=spawn('npm',['run','preview','--',...(process.env.SCHOOLDAY_WEB_PATH==='/'?['--mode','pilot']:[]),'--host','127.0.0.1','--port','4173'],{stdio:'inherit'});
const url='http://127.0.0.1:4173'+(process.env.SCHOOLDAY_WEB_PATH||'/schoolday/');
let browser;
try{
 let ready=false;for(let n=0;n<60;n++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 browser=await chromium.launch({headless:true,executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});await mkdir('responsive-screenshots',{recursive:true});
 const sizes=[[320,568],[390,844],[430,932],[844,390],[768,1024],[1024,768],[1440,900],[1920,1080],[600,750]];
 const base=(process.env.VITE_SCHOOLDAY_API_URL||'').replace(/\/+$/,'');
 for(const [width,height] of sizes){
  const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block'});
  let accountBoundGroupJoin=false;
  const fixtureUser='fictional-test-user';
  let menuRequests=0,menuCounts={Chats:3,Games:0,Calls:1,Friends:2},menuAccount=fixtureUser;
  if(base){
   let signedIn=false;
   const fixtureSession={token:'fictional-test-session',expiresAt:Date.now()+86400000,user:{id:fixtureUser,fullName:'Fixture Tester',email:'fixture@example.invalid'}};
   await page.route(base+'/v1/auth/**',async route=>{
    const p=route.request().url();
    if(p.endsWith('/menu-counts')&&route.request().method()==='GET'){
     assert.equal(route.request().headers()['x-schoolday-expected-account'],fixtureUser);
     menuRequests++;
     await route.fulfill({json:{accountId:menuAccount,counts:menuCounts},headers:{'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true'}});
     return;
    }
    if(p.endsWith('/verify')&&route.request().method()==='POST')signedIn=true;
    const data=p.endsWith('/session')?(signedIn?fixtureSession:{error:'Please sign in again'}):p.endsWith('/status')?{mode:'production',capabilities:{accountAuthentication:true,accountRegistration:true,privateSync:true,institutionRooms:true,walletSettlement:false,...(accountBoundGroupJoin?{accountBoundGroupJoin:true}:{})},registrationMode:'public'}:p.endsWith('/startup-quiz/v2')?{id:'fixture-quiz',subject:'Mathematics',bankVersion:2,slot:1,prompt:'2 + 2 = ?',options:[{id:'a',text:'3'},{id:'b',text:'4'},{id:'c',text:'5'},{id:'d',text:'6'}],settled:false,balance:0}:p.endsWith('/verify')?fixtureSession:{requestId:'fixture-challenge'};
    const method=route.request().method();
    await route.fulfill({status:method==='OPTIONS'?204:p.endsWith('/session')&&!signedIn?401:200,...(method==='OPTIONS'?{}:{json:data}),headers:{'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS'}});
   });
  }
  await page.goto(url);
  const manifestURL=await page.locator('link[rel="manifest"]').getAttribute('href');
  assert.ok(manifestURL);
  const manifestResponse=await page.request.get(new URL(manifestURL,url).href);
  assert.ok(manifestResponse.ok());
  const pwa=await manifestResponse.json();assert.equal(pwa.scope,'./');assert.equal(pwa.start_url,'./');assert.equal(pwa.display,'standalone');
  for(const icon of pwa.icons){const r=await page.request.get(new URL(icon.src,new URL(manifestURL,url)).href);assert.ok(r.ok());}
  // Exercise the real built repository worker, not just the mock client.
  if(width===320){
   const workerPaths=await page.request.get(new URL('precache.json',url).href);
   assert.ok(workerPaths.ok());
   const workerPath=(await workerPaths.json()).find(p=>/^assets\/liveRepository\.worker-[^/]+\.js$/.test(p));
   assert.ok(workerPath,'Missing built repository worker');
   const evidence=await page.evaluate(async workerURL=>{
    const worker=new Worker(workerURL,{type:'module'});let next=0;
    const pending=new Map();
    worker.onmessage=({data})=>{const p=pending.get(data.id);if(p){clearTimeout(p.timer);pending.delete(data.id);data.ok?p.resolve(data.value):p.reject(Error(data.error))}};
    const invoke=(op,...args)=>new Promise((resolve,reject)=>{const id=++next;const timer=setTimeout(()=>{pending.delete(id);reject(Error('Storage worker smoke test timed out'))},10000);pending.set(id,{resolve,reject,timer});worker.postMessage({id,op,args})});
    const row={id:'fixture-storage-worker',account:'fixture-storage-account',conversation:'fixture-storage-room',ciphertext:'a'.repeat(58),created:1};
    try{
     await invoke('prepare');
     await invoke('queueMessage',row);
     const matching=await invoke('pendingMessages',row.account,row.conversation);
     const other=await invoke('pendingMessages','other-fixture-account',row.conversation);
     let rejected=false;
     try{await invoke('queueMessage',{...row,id:'invalid',ciphertext:'plaintext'})}catch{rejected=true}
     await invoke('removeMessage',row);
     const remaining=await invoke('pendingMessages',row.account,row.conversation);
     return {matching:matching.length,other:other.length,rejected,remaining:remaining.length};
    }finally{worker.terminate()}
   },new URL(workerPath,url).href);
   assert.deepEqual(evidence,{matching:1,other:0,rejected:true,remaining:0});
  }
  const startup=page.getByRole('dialog',{name:'Quick quiz'});await startup.waitFor();assert.ok(await startup.getByRole('button',{name:'Skip',exact:true}).isVisible());await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-startup-quiz.png'});await startup.getByRole('button',{name:'Skip',exact:true}).click();await page.getByRole('heading',{name:'Sign in'}).waitFor();
  assert.equal(await page.locator('#sample').count(),0);
  assert.equal(await page.getByLabel('Password',{exact:true}).count(),0);
  assert.equal(await page.locator('[data-app-version]').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-login.png'});
  await page.getByRole('button',{name:'Register',exact:true}).click();
  assert.ok(await page.getByLabel('Full name').isVisible());
  assert.ok(await page.getByLabel('NRIC (12 digits)').isVisible());
  assert.ok(await page.getByLabel('Email',{exact:true}).isVisible());
  assert.ok(await page.getByRole('button',{name:'Send registration code',exact:true}).isDisabled());
  const registrationCard=page.locator('.schoolday-registration-card');
  assert.equal(await registrationCard.locator('form .schoolday-registration-icon').count(),0);
  assert.ok(await registrationCard.getByText('Malaysia',{exact:true}).isVisible());
  assert.ok(await registrationCard.getByRole('link',{name:'Privacy policy',exact:true}).isVisible());
  assert.ok(await registrationCard.getByRole('link',{name:'Terms of Service',exact:true}).isVisible());
  assert.equal(await registrationCard.getByRole('checkbox',{name:'I agree to registration data processing and the Terms of Service.'}).isChecked(),false);
  assert.equal(await registrationCard.getByRole('button',{name:'Register',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await registrationCard.locator('.schoolday-registration-submit').innerText(),'Registration Code');
  const fields=registrationCard.locator('form .schoolday-registration-field input');
  assert.deepEqual(await fields.evaluateAll(inputs=>inputs.map(input=>input.placeholder)),['Full name','Email','NRIC (12 digits)','Search primary institution']);
  assert.deepEqual(await registrationCard.locator('form .schoolday-registration-row > span').allTextContents(),['Institution','Language']);
  assert.ok(await page.getByRole('link',{name:'Report Issues',exact:true}).isVisible());
  assert.equal(await registrationCard.locator('.schoolday-registration-consent input').evaluate(el=>getComputedStyle(el).borderRadius),'999px');
  assert.equal(await registrationCard.locator('form .schoolday-registration-field input').first().evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-register.png'});
  if(base&&width===320){
   // Synthetic local fixture only. Never submit a registration.
   const fullName=registrationCard.getByLabel('Full name',{exact:true});
   const email=registrationCard.getByLabel('Email',{exact:true});
   const nric=registrationCard.getByLabel('NRIC (12 digits)',{exact:true});
   const consent=registrationCard.getByRole('checkbox',{name:'I agree to registration data processing and the Terms of Service.'});
   const submit=registrationCard.getByRole('button',{name:'Send registration code',exact:true});
   await fullName.fill('Synthetic Fixture');
   await email.fill('registration-fixture@example.invalid');
   // Use Malaysia's civil year, matching registration validation. A fixed 2001
   // fixture stopped being ambiguous on 1 January 2027 (1901 became age 126).
   const currentYear=await page.evaluate(()=>new Date(Date.now()+8*3600000).getUTCFullYear());
   const ambiguousYear=currentYear-20;
   const uniqueYear=currentYear-40;
   const syntheticNric=year=>String(year%100).padStart(2,'0')+'0101140000';
   await nric.fill(syntheticNric(ambiguousYear));
   const year=registrationCard.getByRole('combobox',{name:'Confirm birth year',exact:true});
   await year.waitFor();
   assert.deepEqual(await year.locator('option').evaluateAll(options=>options.map(option=>option.value)),['',String(ambiguousYear-100),String(ambiguousYear)],'Both eligible centuries require explicit confirmation');
   await year.selectOption(String(ambiguousYear));
   assert.equal(await submit.isDisabled(),true,'Consent remains mandatory');
   await consent.check();
   assert.equal(await submit.isEnabled(),true,'Valid synthetic data and consent enable the registration action');
   await fullName.fill('Synthetic Fixture Edited');
   await registrationCard.locator('input[type="checkbox"]:not(:checked)').waitFor({state:'attached',timeout:5000});
   await registrationCard.locator('button.schoolday-registration-submit:disabled').waitFor({state:'attached',timeout:5000});
   assert.equal(await consent.isChecked(),false,'Editing identity retires consent');
   assert.equal(await submit.isDisabled(),true);
   await fullName.fill('Synthetic Fixture');
   assert.equal(await consent.isChecked(),false,'Reverting an identity edit does not restore consent');
   assert.equal(await submit.isDisabled(),true);
   await nric.fill(syntheticNric(uniqueYear));
   await year.waitFor({state:'hidden'});
   assert.ok(await registrationCard.getByText(`${uniqueYear}-01-01`,{exact:true}).isVisible(),'The sole valid century is selected automatically');
   assert.equal(await submit.isDisabled(),true,'Consent is still required for an unambiguous birth year');
   await consent.check();
   assert.equal(await submit.isEnabled(),true,'Valid unambiguous identity and consent enable the registration action');
   await nric.fill(syntheticNric(ambiguousYear));
   await year.waitFor();
   assert.equal(await year.inputValue(),'','Returning to an ambiguous NRIC requires a fresh century choice');
   assert.equal(await consent.isChecked(),false);
   assert.equal(await submit.isDisabled(),true);
   await fullName.fill('');await email.fill('');await nric.fill('');
  }

  if(!base)assert.ok(await page.getByText('Account service is not configured. Ask the Schoolday administrator.').isVisible());
  if(base){
   const id='e18a3b45-c91e-4bdf-8f56-7c7d7c1fd9c0';
   await page.route(base+'/v1/chat/**',async route=>{
    const p=route.request().url(),method=route.request().method();
    if(method!=='OPTIONS')assert.equal(route.request().headers()['x-schoolday-expected-account'],fixtureUser);
    const data=p.endsWith('/list')?{conversations:[{id,peerEmail:'contact@example.invalid',accepted:true,incoming:false,updated:Date.now()}]}:p.endsWith('/join')?{conversationId:id}:method==='GET'?{accepted:true,messages:[]}:{ok:true};
    await route.fulfill({status:method==='OPTIONS'?204:200,...(method==='OPTIONS'?{}:{json:data}),headers:{'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS'}});
   });
   let joined=false,allowJoin=false;
   const joinRequests=[];
   const communityId='community-'+'a'.repeat(64);
   await page.route(base+'/v1/institutions/MY*',route=>route.fulfill({status:route.request().method()==='OPTIONS'?204:200,...(route.request().method()==='OPTIONS'?{}:{json:{schemaVersion:1,country:'MY',version:'0123456789abcdef',coverage:'featured-only',institutions:[{id:'fixture-community',name:'Fixture Community (FC)',kind:'school',level:'primary',featured:true}]}}),headers:{'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client','access-control-allow-methods':'GET,POST,OPTIONS'}}));
   await page.route(base+'/v1/rooms/**',async route=>{
    const p=route.request().url(),method=route.request().method();
    const rooms=[{id:'school-fixture-class',name:'Class 5 Ruby',kind:'class',institutionId:'school-fixture',institutionName:'Fixture School',institutionKind:'school',logoKey:null,role:'teacher',canPost:true,lastMessage:{id:'fixture-room-message',senderName:'Fixture teacher',own:false,text:'Welcome to the class',created:Date.now()}},{id:'uni-fixture-course',name:'Research Methods',kind:'course',institutionId:'uni-fixture',institutionName:'Fixture University',institutionKind:'university',logoKey:null,role:'student',canPost:false}];
    if(p.endsWith('/community/join')&&method==='POST'){
     const expectedAccount=route.request().headers()['x-schoolday-expected-account'];
     joinRequests.push(expectedAccount);
     if(expectedAccount!==fixtureUser){await route.fulfill({status:409,json:{error:'Account changed'},headers:{'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true'}});return}
     if(!allowJoin){await route.fulfill({status:503,json:{error:'Fixture temporarily unavailable'},headers:{'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true'}});return}
     joined=true;
    }
    if(joined)rooms.push({id:communityId,name:'Fixture Community (FC)',kind:'wall',institutionId:'fixture-community',institutionName:'Fixture Community (FC)',institutionKind:'school',logoKey:null,role:'administrator',canPost:true});
    const data=p.endsWith('/community/join')?{roomId:communityId,role:'administrator'}:p.endsWith('/list')?{rooms}:p.endsWith('/photos')?{photos:[],testSendEnabled:false,videoSendEnabled:false}:p.endsWith('/polls')?{polls:[]}:method==='GET'?{messages:[{id:'fixture-room-message',senderName:'Fixture teacher',own:false,text:'Welcome to the class',created:Date.now()}],messageActions:true}:{ok:true};
    await route.fulfill({status:method==='OPTIONS'?204:200,...(method==='OPTIONS'?{}:{json:data}),headers:{'access-control-allow-origin':new URL(url).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS'}});
   });
   await page.getByRole('button',{name:'Login',exact:true}).click();
   await page.getByLabel('Email',{exact:true}).fill('fixture@example.invalid');
   await page.getByRole('button',{name:'Send login code'}).click();
   await page.getByLabel('Login code',{exact:true}).fill('123456');
   await page.getByRole('button',{name:'Verify code'}).click();
   await startup.waitFor();
   await startup.getByRole('button',{name:'Skip',exact:true}).click();
   const sidebar=page.getByRole('complementary',{name:'Chats',exact:true});
   const detail=page.getByRole('region',{name:'Chat workspace'});
   await sidebar.getByText('Fixture School · Fixture teacher: Welcome to the class',{exact:true}).waitFor();
   assert.equal(await sidebar.getByLabel('Education workspace').count(),0);
   assert.equal(await sidebar.locator('.live-institution-group').count(),0);
   assert.equal(await page.locator('[data-app-version]').count(),0);
   assert.equal(await page.getByText('Study to Play · preview').count(),0);
   assert.ok(await sidebar.isVisible());
   assert.equal(await detail.isVisible(),width>=768);
   await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-chat-list.png'});
   const navigation=sidebar.getByRole('navigation',{name:'Main navigation'});
   assert.equal(await navigation.getByRole('button').count(),5);
   const activeStyle=await navigation.getByRole('button',{name:'Connect',exact:true}).evaluate(b=>({background:getComputedStyle(b).backgroundColor,stroke:parseFloat(getComputedStyle(b.querySelector('svg')).strokeWidth)}));
   const idleStroke=await navigation.getByRole('button',{name:'Learn',exact:true}).evaluate(b=>parseFloat(getComputedStyle(b.querySelector('svg')).strokeWidth));
   assert.equal(activeStyle.background,'rgba(0, 0, 0, 0)');
   assert.ok(activeStyle.stroke>idleStroke);

   if(width===320){
    assert.equal(menuRequests,0,'Closed menus do not poll counts');
    const openMenu=()=>navigation.getByRole('button',{name:'Connect',exact:true}).click();
    const submenu=page.getByRole('dialog',{name:'Connect',exact:true});
    await openMenu();await submenu.waitFor();
    const rows=submenu.locator('.live-submenu-body nav button');
    await rows.filter({hasText:'Chats'}).locator('.live-module-badge').filter({hasText:/^3$/}).waitFor();
    assert.equal(await rows.filter({hasText:'Games'}).locator('.live-module-badge').count(),0);
    if(process.env.SCHOOLDAY_WEB_PATH==='/'){
     assert.equal(await rows.filter({hasText:'Games'}).count(),0,'Pilot gate remains unchanged');
     assert.equal(await rows.filter({hasText:'Meetings'}).count(),0,'Pilot gate remains unchanged');
    }else{assert.equal(await rows.filter({hasText:'Meetings'}).locator('.live-module-badge').innerText(),'1');}
    assert.equal(await rows.filter({hasText:'Contacts'}).locator('.live-module-badge').innerText(),'2');
    const positions=await rows.filter({hasText:'Chats'}).evaluate(row=>{const p=row.querySelector('.live-module-label').getBoundingClientRect(),s=row.querySelector('small').getBoundingClientRect(),b=row.querySelector('.live-module-badge').getBoundingClientRect();return {ordered:p.left<s.left&&s.right<=b.left,aligned:Math.abs((s.top+s.bottom)-(b.top+b.bottom))<3,coords:[p.toJSON(),s.toJSON(),b.toJSON()]}});
    await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-connect-menu.png'});
    assert.deepEqual({ordered:positions.ordered,aligned:positions.aligned},{ordered:true,aligned:true},JSON.stringify(positions.coords));
    await submenu.getByRole('button',{name:'Close submenu'}).click();
    await submenu.waitFor({state:'hidden'});
    menuCounts={Chats:0,Games:0,Calls:0,Friends:101};
    await openMenu();await submenu.waitFor();
    await rows.filter({hasText:'Contacts'}).locator('.live-module-badge').filter({hasText:/^99\+$/}).waitFor();
    assert.equal(await rows.locator('.live-module-badge').count(),1,'Reopening refreshes counts and hides zero badges');
    await submenu.getByRole('button',{name:'Close submenu'}).click();
    await submenu.waitFor({state:'hidden'});
    menuAccount='different-account';
    const before=menuRequests;
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/menu-counts')&&r.request().method()==='GET'),openMenu()]);await submenu.waitFor();
    assert.ok(menuRequests>before);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await rows.locator('.live-module-badge').count(),0,'Foreign account counts are never shown');
    await submenu.getByRole('button',{name:'Close submenu'}).click();
    await submenu.waitFor({state:'hidden'});
   }
   assert.equal(await navigation.getByRole('button',{name:'Community',exact:true}).count(),1);
   assert.equal(await page.getByRole('heading',{name:'Chats',exact:true}).count(),0);
   for(const name of [/New chat/i,/Refresh chats/i,/Join group/i])assert.equal(await sidebar.getByRole('button',{name}).count(),0);
   assert.equal(await sidebar.getByRole('heading',{name:'Private chats',exact:true}).count(),0);
   assert.equal(await sidebar.getByRole('button',{name:/contact@example.invalid/}).count(),0);
   assert.equal(await detail.getByRole('button',{name:/New chat/i}).count(),0);
   const search=sidebar.getByRole('searchbox',{name:'Search groups or institutions'});
   await search.click();
   assert.ok(await search.evaluate(el=>document.activeElement===el));
   await search.fill('Fixture Community');
   const groupResult=sidebar.locator('.live-inline-directory').getByRole('button',{name:/FIXTURE COMMUNITY/});
   assert.ok(!(await groupResult.textContent()).includes('(FC)'));
   // The partial response augments the local snapshot without hiding either source.
   await search.fill('JBA0001');
   await sidebar.locator('.live-inline-directory').getByRole('button',{name:/LUBOK/}).waitFor();
   await search.fill('Fixture Community');
   await groupResult.click();
   // Joining is offline-first on web, Android and iOS: persist locally, then sync.
   await groupResult.getByText('school · Requested',{exact:true}).waitFor();
   const storedJoinQueue=()=>page.evaluate(async ({base,fixtureUser})=>await new Promise((resolve,reject)=>{
    const request=indexedDB.open('schoolday-live');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
     const db=request.result;
     const tx=db.transaction('local_metadata');
     const store=tx.objectStore('local_metadata');
     const own=store.get('group-joins-v2:'+JSON.stringify([base,fixtureUser]));
     const other=store.get('group-joins-v2:'+JSON.stringify([base,'different-account']));
     const decode=async (request,account)=>{
      const row=request.result;
      if(!row)return [];
      if('ids' in row)throw Error('Plaintext group requests');
      if(!row.ciphertext&&!row.secret&&!row.iv)return [];
      if(row.secret?.extractable!==false)throw Error('Missing or exportable queue key');
      const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,
       additionalData:new TextEncoder().encode('group-joins-v2:'+JSON.stringify([base,account]))},row.secret,row.ciphertext);
      return JSON.parse(new TextDecoder().decode(bytes));
     };
     tx.oncomplete=()=>{
      db.close();
      Promise.all([decode(own,fixtureUser),decode(other,'different-account')]).then(([own,other])=>resolve({own,other}),reject);
     };
     tx.onabort=tx.onerror=()=>{db.close();reject(tx.error)};
    };
   }),{base,fixtureUser});
   assert.deepEqual(await storedJoinQueue(),{own:['fixture-community'],other:[]});
   if(width===320){
    await page.reload();
    await startup.waitFor();
    await startup.getByRole('button',{name:'Skip',exact:true}).click();
    await sidebar.getByText('Fixture School · Fixture teacher: Welcome to the class',{exact:true}).waitFor();
    await search.fill('Fixture Community');
    await groupResult.getByText('school · Requested',{exact:true}).waitFor();
    assert.deepEqual(await storedJoinQueue(),{own:['fixture-community'],other:[]});
   }
   assert.deepEqual(joinRequests,[],'An older API must not receive queued join requests');
   allowJoin=true;
   accountBoundGroupJoin=true;
   await page.bringToFront();
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   // The membership button is itself the .live-chat-row element.
   const member=sidebar.locator('button.live-chat-row').filter({hasText:'FIXTURE COMMUNITY'});
   await member.waitFor({timeout:45000});
   await sidebar.getByRole("button",{name:/Search groups in Fixture Community/i}).waitFor();
   assert.deepEqual(joinRequests,[fixtureUser]);
   assert.deepEqual(await storedJoinQueue(),{own:[],other:[]});
   await search.fill('');
   await member.click();
   await detail.getByRole('heading',{name:'FIXTURE COMMUNITY',exact:true}).waitFor();
   const composer=detail.getByLabel('Room message',{exact:true});
   await composer.waitFor();
   // The mocked room must finish loading and allow a draft before we continue.
   await composer.evaluate(el=>{if(!el.isConnected)throw Error('Room composer detached')});
   assert.equal(await navigation.isVisible(),false);
   for(const name of ['Voice call','Video call','Chat menu','Add attachment','Stickers','Camera','Voice message'])assert.ok(await detail.getByRole('button',{name,exact:true}).isVisible());
   await detail.getByRole('button',{name:'Chat menu',exact:true}).click();
   assert.ok(await detail.getByRole('button',{name:'Members & admins',exact:true}).isVisible());
   await detail.getByRole('button',{name:'Chat menu',exact:true}).click();
   await composer.fill('Draft test');
   assert.ok(await detail.getByRole('button',{name:'Send',exact:true}).isVisible());
   assert.equal(await detail.getByRole('button',{name:'Voice message',exact:true}).count(),0);
   await composer.fill('');
   await detail.getByRole('button',{name:'Back',exact:true}).click();
   assert.ok(await navigation.isVisible());
   assert.equal(await search.inputValue(),'');
   await search.fill('FC');
   const joinedGroup=sidebar.getByRole('button',{name:/FIXTURE COMMUNITY/});
   await joinedGroup.waitFor();
   assert.ok(!(await joinedGroup.textContent()).includes('(FC)'));
   await search.fill('');
   await sidebar.getByRole('button',{name:/Class 5 Ruby/}).click();
   await page.getByText('Welcome to the class',{exact:true}).waitFor();
   assert.ok(await page.getByLabel('Room message',{exact:true}).isVisible());
   assert.equal(await sidebar.isVisible(),width>=768);
   await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-institution-room.png'});
   if(width<768)await detail.getByRole('button',{name:'Back',exact:true}).click();
   await sidebar.getByRole('button',{name:/Research Methods/}).click();
   await page.getByText('You have read-only access to this room.').waitFor();
   assert.equal(await page.getByLabel('Room message',{exact:true}).count(),0);
   if(width<768)await detail.getByRole('button',{name:'Back',exact:true}).click();

   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.equal(await sidebar.getByRole('heading',{name:'Private chats',exact:true}).count(),0);
  }
  await page.close();
 }
 console.log('Account flow responsive checks passed');
}finally{await browser?.close();server.kill()}

// SD-054: verify actual camera/gallery image decoding in the reviewed browser CI.
await import("./check-room-photo-normalization.mjs");

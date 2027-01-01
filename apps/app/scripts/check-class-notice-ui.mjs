import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixtureOrigin='https://schoolday-notice-fixture.invalid';
const firstNotice='Fixture only: <strong>not HTML</strong>\nBring a notebook.';
const switchedNotice='The second synthetic account’s authorized notice.';
const noteId='a25ddd5e-d9ba-41de-80ed-666f337ec140';
const syntheticRoom=(id,name,kind='class',classNoticeCandidate=false)=>({
 id,name,kind,institutionId:'test-class-institution',institutionName:'Synthetic Institution',
 institutionKind:'school',logoKey:null,role:'student',canPost:true,
 ...(classNoticeCandidate?{classNoticeCandidate:true}:{}),
});
const longRoom='Long Fictional Classroom With A Readable Title';
const rooms=[
 syntheticRoom('long-class',longRoom),
 syntheticRoom('legacy-class','Legacy Class'),syntheticRoom('ordinary-group','User-created Class Group'),
 syntheticRoom('community-fixture','Community Fixture','wall'),
 syntheticRoom('notice-class','Notice Class','class',true),
 syntheticRoom('denied-class','Denied Class','class',true),
 syntheticRoom('not-ready-course','Unavailable Course','course',true),
 syntheticRoom('empty-class','Empty Notice Class','class',true),
 syntheticRoom('oversized-class','Oversized Notice Class','class',true),
 syntheticRoom('slow-class','Slow Reply Class','class',true),
];
let account='original-synthetic',noticeRemoved=false;
const expiresAt=Date.now()+600000;
let finishSlow,finishVisibility,visibilityHold;
const holdSlow=new Promise(resolve=>{finishSlow=resolve});
const attempts=[];
process.env.VITE_SCHOOLDAY_API_URL=fixtureOrigin;
const server=await createServer({mode:'production-site',optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try{
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const context=await browser.newContext({viewport:{width:1440,height:960},serviceWorkers:'block'});
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.href.startsWith(origin))return route.continue();
  if(url.origin!==fixtureOrigin)return route.abort();
  const headers={'access-control-allow-origin':new URL(origin).origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const send=(json,status=200)=>route.fulfill({status,json,headers});
  if(url.pathname==='/v1/auth/status')return send({mode:'production',registrationMode:'public',capabilities:{accountAuthentication:true,accountRegistration:true,privateSync:false,institutionRooms:true,walletSettlement:false}});
  if(url.pathname==='/v1/auth/session')return send({token:'cookie',expiresAt,user:{id:account,fullName:'Synthetic Member',email:'member@example.invalid'}});
  if(url.pathname==='/v1/rooms/list')return send({rooms});
  const notice=/^\/v1\/rooms\/([^/]+)\/pinned-notice$/.exec(url.pathname);
  if(notice){
   attempts.push({room:notice[1],method:request.method()});
   if(notice[1]==='notice-class'){
    const captured=noticeRemoved?null:{id:noteId,text:account==='original-synthetic'?firstNotice:switchedNotice,created:Date.now()};
    if(visibilityHold){
     const hold=visibilityHold;
     visibilityHold=undefined;
     await hold;
    }
    return send({canManage:true,notice:captured});
   }
   if(notice[1]==='denied-class')return send({error:'fixture says denied'},404);
   if(notice[1]==='not-ready-course')return send({error:'fixture is unconfigured'},503);
   if(notice[1]==='empty-class')return send({canManage:false,notice:null});
   if(notice[1]==='oversized-class')return send({canManage:false,notice:{id:noteId,text:'Long fixture '.repeat(400),created:Date.now()}});
   if(notice[1]==='slow-class'){await holdSlow;return send({canManage:false,notice:{id:noteId,text:'Stale delayed test notice',created:Date.now()}})}
   return send({error:'Unadvertised notice request'},500);
  }
  if(url.pathname.endsWith('/messages'))return send({messages:[{id:'source-message-fixture',senderName:'Synthetic Teacher',own:false,text:'Synthetic class conversation',created:Date.now()}],messageActions:false,nextBefore:null});
  if(url.pathname.endsWith('/polls'))return send({polls:[]});
  if(url.pathname.endsWith('/photos'))return send({photos:[]});
  return send({error:'Fixture route not configured'},404);
 });
 const page=await context.newPage();
 // Synthetic visibility transitions, independent of CI's window manager.
 await page.addInitScript(()=>{
  let state='visible';
  Object.defineProperty(document,'visibilityState',{get:()=>state});
  window.changeFixtureVisibility=(next)=>{
   state=next;
   document.dispatchEvent(new Event('visibilitychange'));
  };
 });
 const visibility=state=>page.evaluate(next=>window.changeFixtureVisibility(next),state);
 await page.clock.install();
 await page.goto(origin);
 const sidebar=page.getByRole('complementary',{name:'Chats',exact:true});
 await sidebar.waitFor();
 await page.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true}).click();
 const dismiss=page.getByRole('button',{name:'Not now',exact:true});
 if(await dismiss.isVisible())await dismiss.click();
 const detail=page.getByRole('region',{name:'Chat workspace'});
 const panel=detail.getByRole('region',{name:'Pinned class notice'});
 const select=async (name,{expectMessages=true}={})=>{
  await sidebar.getByRole('button',{name:new RegExp('^'+name)}).click();
  await detail.getByRole('heading',{name,exact:true}).waitFor();
  if(expectMessages)await detail.getByText('Synthetic class conversation',{exact:true}).waitFor();
 };
 const waitFor=(path,status)=>page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.status()===status,{timeout:10000});
 const noticeResponse=(id,status)=>waitFor('/v1/rooms/'+id+'/pinned-notice',status);
 for(const name of ['Legacy Class','User-created Class Group','COMMUNITY FIXTURE']){
  await select(name);
  assert.equal(await panel.count(),0);
 }
 await select(longRoom);
 await page.setViewportSize({width:320,height:740});
 const header=detail.locator('header.live-detail-heading');
 for(const size of [16,32]){
  await page.evaluate(value=>{document.documentElement.style.fontSize=value+'px'},size);
  const title=header.getByRole('heading',{name:longRoom,exact:true});
  const layout=await title.evaluate(element=>{
   const range=document.createRange();
   range.selectNodeContents(element);
   const titleBox=element.getBoundingClientRect();
   const menu=element.closest('header').querySelector('button[aria-label="Chat menu"]').getBoundingClientRect();
   const lines=[...range.getClientRects()];
   return {font:parseFloat(getComputedStyle(element).fontSize),lines:lines.length,
    fits:lines.every(line=>line.left>=titleBox.left-1&&line.right<=titleBox.right+1&&line.bottom<=titleBox.bottom+1),
    actionsVisible:menu.left>=titleBox.right-1&&menu.right<=innerWidth};
  });
  assert.equal(layout.font,size*1.0625);
  assert.ok(layout.lines>1&&layout.fits,'The entire room title wraps without clipping');
  assert.ok(layout.actionsVisible,'Chat actions remain inside the viewport beside the title');
  for(const name of ['Back','Voice call','Video call','Chat menu'])assert.ok(await header.getByRole('button',{name,exact:true}).isVisible());
 }
 await page.evaluate(()=>{document.documentElement.style.removeProperty('font-size')});
 await page.setViewportSize({width:1440,height:960});
 assert.deepEqual(attempts,[],'No notice requests without an explicit hint');
 for(const [name,id,status] of [['Denied Class','denied-class',404],['Unavailable Course','not-ready-course',503],['Empty Notice Class','empty-class',200],['Oversized Notice Class','oversized-class',200]]){
  const expected=noticeResponse(id,status);
  await select(name);
  await expected;
  assert.equal(await panel.count(),0);
  assert.equal(await detail.getByText(/fixture says denied|fixture is unconfigured/).count(),0);
  if(status>=400){
   const threadPoll=waitFor('/v1/rooms/'+id+'/messages',200);
   await page.clock.fastForward(61000);
   await threadPoll;
   assert.equal(attempts.filter(x=>x.room===id).length,1,'Unavailable notice must not auto-retry');
   await visibility('hidden');
   await visibility('visible');
   await page.clock.fastForward(1000);
   assert.equal(attempts.filter(x=>x.room===id).length,1,'Tab return must not re-probe an unavailable notice');
  }
 }
 await visibility('hidden');
 await select('Notice Class',{expectMessages:false});
 assert.equal(await detail.getByText('Synthetic class conversation',{exact:true}).count(),0,'No room messages while hidden');
 assert.equal(attempts.filter(x=>x.room==='notice-class').length,0,'No request for a hidden room');
 const onFirstReturn=noticeResponse('notice-class',200);
 await visibility('visible');
 await onFirstReturn;
 await detail.getByText('Synthetic class conversation',{exact:true}).waitFor();
 await panel.waitFor();
 assert.equal(await panel.locator('p').textContent(),firstNotice);
 assert.equal(await panel.locator('p strong').count(),0);
 assert.equal(await panel.getByRole('button').count(),0,'Server canManage does not create editing UI');
 await visibility('hidden');
 await panel.waitFor({state:'hidden'});
 visibilityHold=new Promise(resolve=>{finishVisibility=resolve});
 const earlierRequest=page.waitForRequest(r=>new URL(r.url()).pathname==='/v1/rooms/notice-class/pinned-notice');
 await visibility('visible');
 await earlierRequest;
 await visibility('hidden');
 noticeRemoved=true;
 await visibility('visible');
 const freshRequest=page.waitForRequest(r=>new URL(r.url()).pathname==='/v1/rooms/notice-class/pinned-notice');
 const removedResponse=page.waitForResponse(async r=>new URL(r.url()).pathname==='/v1/rooms/notice-class/pinned-notice'&&(await r.json()).notice===null);
 // Detect even a transient stale DOM insertion, before the fresh reply clears it.
 await page.evaluate(()=>{
  window.staleNoticeSeen=false;
  new MutationObserver(records=>{
   if(records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&(node.matches('[aria-label="Pinned class notice"]')||node.querySelector('[aria-label="Pinned class notice"]')))))window.staleNoticeSeen=true;
  }).observe(document.body,{childList:true,subtree:true});
 });
 assert.equal(attempts.filter(x=>x.room==='notice-class').length,2,'A visibility transition must not start a parallel notice request');
 finishVisibility();
 await freshRequest;
 await removedResponse;
 assert.equal(await page.evaluate(()=>window.staleNoticeSeen),false);
 assert.equal(await panel.count(),0);
 noticeRemoved=false;
 const slowRequest=page.waitForRequest(r=>new URL(r.url()).pathname==='/v1/rooms/slow-class/pinned-notice');
 await select('Slow Reply Class');
 await slowRequest;
 assert.equal(await panel.count(),0,'Previous room content must clear immediately');
 const slowResponse=noticeResponse('slow-class',200);
 await select('Legacy Class');
 finishSlow();
 await slowResponse;
 assert.equal(await panel.count(),0,'Delayed response must not reappear after a room switch');
 await select('Notice Class');
 await panel.waitFor();
 account='second-synthetic';
 const changedAccount=waitFor('/v1/auth/session',200);
 await page.clock.fastForward(61000);
 await changedAccount;
 await detail.getByText('Choose a group or search for an institution to join.',{exact:true}).waitFor();
 assert.equal(await panel.count(),0,'Previous account notice must clear after account switch');
 await select('Notice Class');
 await panel.waitFor();
 assert.equal(await panel.locator('p').textContent(),switchedNotice);
 assert.ok(attempts.every(x=>x.method==='GET'&&['notice-class','denied-class','not-ready-course','empty-class','oversized-class','slow-class'].includes(x.room)));
 console.log('Synthetic class notice UI: no probe without hint, bounded text, unavailable no-op, visibility refresh without stale notices, room/account isolation, and GET only passed.');
}finally{
 finishSlow();
 finishVisibility?.();
 await browser?.close();
 await server.close();
}

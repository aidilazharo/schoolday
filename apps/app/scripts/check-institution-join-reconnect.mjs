// Real LiveApp and IndexedDB, with all app traffic intercepted on a disposable profile.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const base='https://schoolday-join-reconnect.example.invalid';
process.env.VITE_SCHOOLDAY_API_URL=base;
const account='fixture-join-account',institution='fixture-reconnect-school';
const room={id:'fixture-joined-room',name:'Reconnect Fixture Room',kind:'group',institutionId:institution,
 institutionName:'Reconnect Fixture Institution',institutionKind:'school',logoKey:null,role:'student',canPost:true};
const scope={base,account,token:'cookie'},expiresAt=Date.now()+3600000;
const server=await createServer({mode:'pilot',base:'/',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']}});
let browser,joined=false,release,observeJoin;
const gate=new Promise(resolve=>{release=resolve});
const seenJoin=new Promise(resolve=>{observeJoin=resolve});
const joins=[];
const blocked=[];

try{
 await server.listen();
 const origin=new URL(server.resolvedUrls.local[0]).origin;
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.addInitScript(()=>{
  window.fixtureOnline=true;
  Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.fixtureOnline});
 });
 await context.routeWebSocket('**/*',socket=>{blocked.push(new URL(socket.url()).origin);socket.close()});
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===origin&&url.pathname==='/__local_join_fixture__')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><title>Local join fixture</title><div id="root"></div></html>'});
  // Vite's dev CSS module imports this tooling client solely to insert styles.
  // Keep style injection, but do not load the tool's HMR WebSocket client.
  if(url.origin===origin&&url.pathname==='/@vite/client')return route.fulfill({
   contentType:'text/javascript',body:`
    const styles=new Map();
    export function updateStyle(id,css){
     const item=styles.get(id)??document.head.appendChild(document.createElement('style'));
     item.textContent=css;styles.set(id,item);
    }
    export function removeStyle(id){styles.get(id)?.remove();styles.delete(id);}
    export function createHotContext(){return {accept(){},dispose(){},prune(){}};}
   `
  });
  if(url.origin===origin)return route.continue();
  if(url.origin!==base){blocked.push(url.origin);return route.abort();}
  const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true',
   'access-control-allow-headers':'content-type,x-schoolday-client,x-schoolday-expected-account',
   'access-control-allow-methods':'GET,POST,OPTIONS'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const send=(json,status=200)=>route.fulfill({status,json,headers});
  if(url.pathname==='/v1/auth/status')return send({mode:'production',capabilities:{
   accountAuthentication:true,accountRegistration:false,privateSync:false,institutionRooms:true,accountBoundGroupJoin:true},
   serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'closed'});
  if(url.pathname==='/v1/auth/session')return send({token:'cookie',expiresAt,
   user:{id:account,fullName:'Fixture Reconnect User',email:'fixture-reconnect@example.invalid'}});
  if(url.pathname==='/v1/rooms/list')return send({rooms:joined?[room]:[]});
  if(url.pathname==='/v1/auth/startup-quiz/v2')return send({id:'synthetic',subject:'Mathematics',
   bankVersion:2,slot:1,prompt:'2 + 2 = ?',options:[{id:'a',text:'3'},{id:'b',text:'4'}],settled:false,balance:0});
  if(url.pathname==='/v1/rooms/community/join'&&req.method()==='POST'){
   joins.push({body:req.postDataJSON(),account:req.headers()['x-schoolday-expected-account']});
   observeJoin();
   await gate;
   joined=true;
   return send({roomId:room.id});
  }
  return send({},404);
 });
 const page=await context.newPage();
 const roomList=page.waitForResponse(r=>r.url()===base+'/v1/rooms/list'&&r.request().method()==='GET');
 await page.goto(origin+'/__local_join_fixture__');
 await page.evaluate(()=>import('/src/main.tsx'));
 await roomList;
 const skip=page.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true});
 if(await skip.isVisible())await skip.click();
 const pending=(operation)=>page.evaluate(async ({operation,scope,institution})=>{
  const queue=await import('/src/groupJoinQueue.ts');
  return operation==='enqueue'?queue.enqueueGroupJoin(scope,institution):queue.readGroupJoinQueue(scope);
 },{operation,scope,institution});
 await page.evaluate(()=>{window.fixtureOnline=false;window.dispatchEvent(new Event('offline'));});
 assert.deepEqual(await pending('enqueue'),[institution]);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 assert.deepEqual(await pending('read'),[institution]);
 assert.deepEqual(joins,[]);

 const post=page.waitForRequest(r=>r.url()===base+'/v1/rooms/community/join'&&r.method()==='POST');
 await page.evaluate(()=>{
  if(document.visibilityState!=='visible')throw Error('Expected visible fixture page');
  window.fixtureOnline=true;
  window.dispatchEvent(new Event('online'));
 });
 await Promise.all([post,seenJoin]);
 assert.deepEqual(joins,[{body:{institutionId:institution},account}]);
 await page.evaluate(()=>{
  window.dispatchEvent(new Event('online'));
  document.dispatchEvent(new Event('visibilitychange'));
 });
 assert.deepEqual(await pending('read'),[institution]);
 assert.equal(joins.length,1);

 const refreshed=page.waitForResponse(r=>r.url()===base+'/v1/rooms/list'&&r.request().method()==='GET');
 release();
 assert.deepEqual(await (await refreshed).json(),{rooms:[room]});
 assert.deepEqual(await pending('read'),[]);
 await page.getByRole('button').filter({hasText:room.name}).first().waitFor({timeout:6000});
 assert.deepEqual(joins,[{body:{institutionId:institution},account}]);
 assert.deepEqual(blocked,[]);
 console.log('Institution join reconnect: offline queue retained, one account-bound write, acknowledgement persisted, and joined room shown.');
}finally{
 release();
 try{await browser?.close()}finally{await server.close()}
}

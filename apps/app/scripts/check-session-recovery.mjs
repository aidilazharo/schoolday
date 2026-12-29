// Actual Schoolday entry, isolated synthetic API, no live requests.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';
const api='https://schoolday-session-fixture.invalid';
process.env.VITE_SCHOOLDAY_API_URL=api;
const server=await createServer({mode:'pilot',optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try{
 await server.listen();
 const url=server.resolvedUrls.local[0],origin=new URL(url).origin;
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1320,height:900}});
 const writes=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install();
 await page.addInitScript(()=>{
  let online=false,visible=true;
  Object.defineProperty(navigator,'onLine',{get:()=>online});
  Object.defineProperty(document,'visibilityState',{get:()=>visible?'visible':'hidden'});
  window.fixtureNetwork=value=>{online=value;window.dispatchEvent(new Event(value?'online':'offline'))};
  window.fixtureVisible=value=>{visible=value;document.dispatchEvent(new Event('visibilitychange'))};
 });
 let calls=0,mode='503';
 const session={token:'cookie',expiresAt:Date.now()+86400000,user:{id:'session-fixture',fullName:'Synthetic Student',email:'student@example.invalid'}};
 const cors={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,authorization,x-schoolday-client,x-schoolday-expected-account','access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
 await page.route('**/*',route=>{
  const req=route.request(),target=new URL(req.url());
  if(target.origin===origin)return route.continue();
  if(target.origin!==api)return route.abort();
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(req.method()!=='GET'&&target.pathname!=='/v1/auth/startup-quiz/v2')writes.push(target.pathname);
  const send=(json,status=200)=>route.fulfill({status,json,headers:cors});
  if(target.pathname==='/v1/auth/session'){
   calls++;
   if(mode==='valid')return send(session);
   if(mode==='malformed')return send({...session,user:{id:'wrong'}});
   return send({error:'Synthetic temporary or expired response'},Number(mode));
  }
  if(target.pathname==='/v1/auth/status')return send({mode:'production',capabilities:{accountAuthentication:true,accountRegistration:false,privateSync:false,institutionRooms:false},serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'closed'});
  if(target.pathname==='/v1/auth/startup-quiz/v2')return send({id:'fixture-quiz',subject:'Mathematics',bankVersion:2,slot:1,prompt:'2 + 2 = ?',options:[{id:'a',text:'4'},{id:'b',text:'5'}],settled:false,balance:0});
  if(target.pathname==='/v1/rooms/list')return send({rooms:[]});
  if(target.pathname==='/v1/chat/list')return send({conversations:[]});
  return send({},404);
 });
 const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/auth/session',{timeout:10000});
 const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await page.goto(url,{timeout:120000});
 const alternate=page.getByRole('button',{name:'Use another account',exact:true});
 await alternate.waitFor({timeout:120000});
 const skip=page.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true});
 if(await skip.isVisible())await skip.click();
 await settle();
 assert.equal(calls,0,'offline cold launch must not request the session');
 await page.clock.fastForward(65_000);await settle();
 assert.equal(calls,0,'offline timer must remain quiet');
 let next=response();await page.evaluate(()=>window.fixtureNetwork(true));assert.equal((await next).status(),503);await settle();
 mode='403';next=response();await page.clock.fastForward(3500);assert.equal((await next).status(),403);await settle();
 assert.ok(await alternate.isVisible(),'403 does not clear a saved sign-in');
 mode='malformed';next=response();await page.clock.fastForward(5500);assert.equal((await next).status(),200);await settle();
 assert.ok(await alternate.isVisible(),'malformed 200 cannot install a session');
 mode='valid';next=response();await page.clock.fastForward(11000);assert.equal((await next).status(),200);
 const profile=page.getByRole('button',{name:'Profile',exact:true});await profile.waitFor();
 await settle();
 // The new active validation loop performs one immediate recheck; wait for it.
 await page.waitForTimeout(150);
 const before=calls;
 await page.evaluate(()=>window.fixtureVisible(false));await page.clock.fastForward(65_000);await settle();
 assert.equal(calls,before,'hidden tab must not check the server');
 mode='503';next=response();await page.evaluate(()=>window.fixtureVisible(true));assert.equal((await next).status(),503);await settle();
 assert.ok(await profile.isVisible(),'transient active check may not sign out');
 mode='valid';next=response();await page.clock.fastForward(3500);assert.equal((await next).status(),200);await settle();
 assert.ok(await profile.isVisible(),'active session recovers before its ordinary poll');
 // Seed two isolated scopes via the real store. A cookie switch and a
 // subsequent 401 must retire exactly the previously active generation.
 const original={base:api,account:session.user.id,expiresAt:session.expiresAt};
 const replacement={...original,account:'synthetic-replacement'};
 const save=(scope,value)=>page.evaluate(async ({scope,value})=>(await import('/src/assessmentScoreStore.ts')).saveAssessmentScore(scope,'1:Science',value),{scope,value});
 const retired=scope=>page.waitForFunction(async s=>{
  try{await (await import('/src/assessmentScoreStore.ts')).readAssessmentScores(s);return false}
  catch(e){return e.message==='Assessment session retired'}
 },scope);
 await save(original,74);
 await save(replacement,29);
 session.user={id:replacement.account,fullName:'Synthetic Replacement',email:'replacement@example.invalid'};
 next=response();await page.evaluate(()=>window.dispatchEvent(new Event('focus')));assert.equal((await next).status(),200);
 await retired(original);
 await assert.rejects(save(original,38),/retired/);
 assert.deepEqual(await page.evaluate(async s=>(await import('/src/assessmentScoreStore.ts')).readAssessmentScores(s),replacement),{'1:Science':29});
 await settle();
 mode='401';next=response();await page.evaluate(()=>window.dispatchEvent(new Event('focus')));assert.equal((await next).status(),401);
 await profile.waitFor({state:'hidden'});
 await retired(replacement);
 await assert.rejects(save(replacement,88),/retired/);
 assert.deepEqual(writes,[]);
 assert.deepEqual(errors,[]);
 console.log('Session recovery: offline/hidden quiet, backoff, malformed response rejection, active recovery and confirmed revocation passed.');
}finally{
 await browser?.close();
 await server.close();
}

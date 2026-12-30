// Verify the real registration picker with a disposable browser profile and
// synthetic API. The page itself stays local; only catalogue transport fails.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fakeApi='https://schoolday-catalogue.example.invalid';
process.env.VITE_SCHOOLDAY_API_URL=fakeApi;
const server=await createServer({mode:'pilot',base:'/',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']}});
const profile=await mkdtemp(join(tmpdir(),'schoolday-catalogue-restart-'));
const target={id:'my-fixture-dungun',name:'MRSM DUNGUN',canonicalName:'Maktab Rendah Sains Mara Dungun',
 kind:'school',level:'secondary',featured:false,country:'MY',state:'Terengganu'};
const pack=(version,coverage,institutions)=>({schemaVersion:1,country:'MY',version,coverage,institutions});
const distractors=Array.from({length:120},(_,i)=>({id:'my-fixture-other-'+i,name:'Fictional school '+i,
 kind:'school',level:'secondary',featured:false}));
const full=pack('f100000000000001','imported-snapshot',[...distractors,target]);
const featured=pack('f200000000000002','featured-only',[
 {id:'my-fixture-other',name:'SK FIXTURE',kind:'school',level:'primary',featured:true,country:'MY'},
]);
const quiz={id:'synthetic-startup',subject:'Mathematics',bankVersion:2,slot:1,prompt:'2 + 2 = ?',
 options:[{id:'a',text:'3'},{id:'b',text:'4'},{id:'c',text:'5'}],settled:false,balance:0};
let context,origin,groupFetches=0;
const errors=[],outbound=[],requests=[],submissions=[];

async function open(mode,storage=profile){
 context=await chromium.launchPersistentContext(mode==='group'?join(profile,'group-fixture'):storage,{
  headless:true,executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined,serviceWorkers:'block',
 });
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===origin.origin)return route.continue();
  if(url.origin!==fakeApi){outbound.push(url.origin);return route.abort()}
  const headers={'access-control-allow-origin':origin.origin,'access-control-allow-credentials':'true',
   'access-control-allow-headers':'content-type,authorization,x-schoolday-client','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const send=(json,status=200)=>route.fulfill({status,json,headers});
  if(url.pathname==='/v1/auth/status')return send({mode:'production',capabilities:{accountAuthentication:true,accountRegistration:true,privateSync:false,institutionRooms:mode==='group'},serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'public'});
  if(url.pathname==='/v1/auth/session')return mode==='group'
   ?send({token:'cookie',expiresAt:Date.now()+86_400_000,user:{id:'fixture-group-browser',fullName:'Fixture User',email:'fixture@example.invalid'}})
   :send({error:'Please sign in again'},401);
  if(url.pathname==='/v1/rooms/list'&&mode==='group')return send({rooms:[]});
  if(url.pathname==='/v1/auth/startup-quiz/v2')return send(quiz);
  if(url.pathname==='/v1/institutions/MY'){
   requests.push(mode);
   if(mode==='group')return ++groupFetches===1?route.abort('failed'):send(full);
   return mode==='offline'?route.abort('failed'):send(mode==='featured'?featured:full);
  }
  if(url.pathname==='/v1/auth/register')submissions.push(req.method());
  return send({},404);
 });
 const page=context.pages()[0]??await context.newPage();
 page.setDefaultTimeout(20_000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin.href,{waitUntil:"domcontentloaded",timeout:30000});
 // A restored account replaces the guest quiz. Wait for the authenticated
 // quiz before dismissing it so a late session response cannot reopen the
 // dialog and intercept group-search input.
 const dialog=page.getByRole('dialog',{name:'Quick quiz'});
 if(mode==='group')await dialog.getByText('Learning points',{exact:true}).waitFor();
 else await dialog.getByText('Practice',{exact:true}).waitFor();
 await dialog.getByRole('button',{name:'Skip',exact:true}).click();
 await dialog.waitFor({state:'hidden'});
 if(mode==='group')return page;
 assert.ok(await page.getByRole('button',{name:'Register',exact:true}).isEnabled());
 const catalogueUrl=fakeApi+'/v1/institutions/MY';
 const received=mode==='offline'?page.waitForEvent('requestfailed',{predicate:r=>r.url()===catalogueUrl}):
  page.waitForResponse(r=>r.url()===catalogueUrl&&r.request().method()==='GET');
 await page.getByRole('button',{name:'Register',exact:true}).click();
 const result=await received;
 if(mode!=='offline')await result.finished();
 return page;
}
async function findAlias(page,query){
 const search=page.getByRole('searchbox',{name:'Search primary institution'});
 await search.fill(query);
 const picker=page.getByRole('combobox',{name:'Institution',exact:true});
 const option=picker.getByRole('option',{name:'MRSM DUNGUN',exact:true});
 try{await option.waitFor({state:'attached'})}catch(error){
  console.error('Fixture picker options:',await page.locator('select').evaluateAll(items=>items.map(select=>Array.from(select.options).map(choice=>choice.textContent))));
  throw error;
 }
 assert.equal(await option.getAttribute('value'),target.id);
 assert.equal(await picker.getByRole('option',{name:'MRSM DUNGUN',exact:true}).count(),1);
 return picker;
}
const readVersion=page=>page.evaluate(async base=>{
 const {readInstitutionCache}=await import('/src/institutionCache.ts');
 return (await readInstitutionCache(base))?.pack?.version??null;
},fakeApi);
async function verifyCached(page,expected){
 for(let i=0;i<40;i++){
  if(await readVersion(page)===expected)return;
  await delay(100);
 }
 assert.fail('The expected catalogue version was not written to IndexedDB');
}

try{
 await server.listen();
 origin=new URL(server.resolvedUrls.local[0]);
 const online=await open('full');
 await online.setViewportSize({width:320,height:700});
 const name=online.getByRole('textbox',{name:'Full name',exact:true});
 const email=online.getByRole('textbox',{name:'Email',exact:true});
 const id=online.getByRole('textbox',{name:'NRIC (12 digits)',exact:true});
 await name.focus();
 await online.keyboard.press('Tab');
 assert.equal(await email.evaluate(input=>document.activeElement===input),true,'Email follows Full name in keyboard order');
 await online.keyboard.press('Tab');
 assert.equal(await id.evaluate(input=>document.activeElement===input),true,'NRIC follows Email');
 for(const input of [name,email,id]){
  const rect=await input.boundingBox();
  assert.ok(rect && rect.x>=0 && rect.x+rect.width<=320,'Every field fits the narrow registration viewport');
 }
 const institution=online.getByRole('combobox',{name:'Institution',exact:true});
 assert.equal(await institution.inputValue(),'','Institution remains optional and unselected');
 assert.equal(await institution.getByRole('option',{name:'Institution',exact:true}).count(),1);
 assert.equal(await online.getByRole('button',{name:'Send registration code',exact:true}).isDisabled(),true);
 await findAlias(online,'Maktab Rendah Sains Mara Dungun');
 await verifyCached(online,full.version);
 await context.close();
 context=null;

 const reopened=await open('offline');
 const picker=await findAlias(reopened,'mrsm dungun');
 await findAlias(reopened,'maktab rendah sains mara dungun');
 await picker.selectOption(target.id);
 assert.equal(await picker.inputValue(),target.id);
 const search=reopened.getByRole('searchbox',{name:'Search primary institution'});
 await search.fill('');
 assert.equal(await picker.inputValue(),target.id,'clearing broad search must retain the selected ID');
 assert.equal(await picker.getByRole('option',{name:'MRSM DUNGUN',exact:true}).count(),1);
 assert.equal(await picker.locator('option').count(),101);
 await search.fill('no matching school');
 assert.equal(await picker.inputValue(),target.id);
 assert.equal(await picker.locator('option').count(),2);
 assert.equal(await readVersion(reopened),full.version);
 await context.close();
 context=null;

 const partial=await open('featured');
 await findAlias(partial,'mrsm dungun');
 assert.equal(await readVersion(partial),full.version);
 assert.deepEqual(requests,['full','offline','featured']);
 await context.close();
 context=null;

 for(const mode of ['featured','offline']){
  const page=await open(mode,join(profile,'partial-cache'));
  await verifyCached(page,featured.version);
  const search=page.getByRole('searchbox',{name:'Search primary institution'});
  const picker=page.getByRole('combobox',{name:'Institution',exact:true});
  await search.fill('SK FIXTURE');
  await picker.locator('option[value="my-fixture-other"]').waitFor({state:'attached'});
  await search.fill('lubok');
  await picker.locator('option[value="my-kpm-jba0001"]').waitFor({state:'attached',timeout:5000});
  await context.close();
  context=null;
 }

 const group=await open('group');
 const groupSearch=group.getByRole('searchbox',{name:'Search groups or institutions'});
 assert.equal(groupFetches,0,'group catalogue must wait for explicit search');
 const firstFailure=group.waitForEvent('requestfailed',{predicate:r=>r.url()===fakeApi+'/v1/institutions/MY'});
 await groupSearch.fill('mrsm dungun');
 try {
  await firstFailure;
  await group.getByText('Directory update unavailable. Searching saved institutions.',{exact:true}).waitFor();
 }catch(error){
  console.error('Group catalogue fixture state:',{groupFetches,requests,errors,search:await groupSearch.inputValue().catch(()=>null),text:(await group.locator('body').innerText().catch(()=>'' )).slice(0,1200)});
  throw error;
 }
 await groupSearch.fill('JBA0001');
 const bundled=group.getByRole('button',{name:/LUBOK/i});
 await bundled.waitFor({timeout:5000});
 assert.equal(groupFetches,1,'local search must not fetch');
 await groupSearch.fill('mrsm dungun');
 // The previous search row can still be transitioning out when fill returns.
 // Await the actual filtered result change before a real pointer click; CI's
 // compositor may be slower than the old 3.5s actionability budget.
 await bundled.waitFor({state:'detached',timeout:10000});
 const retry=group.getByRole('button',{name:'Retry directory download',exact:true});
 await retry.waitFor({state:'visible',timeout:10000});
 assert.equal(await groupSearch.inputValue(),'mrsm dungun');
 assert.equal(groupFetches,1,'search must not silently retry the catalogue');
 assert.equal(await retry.isEnabled(),true);
 await retry.click({timeout:10000});
 await group.getByRole('button',{name:/MRSM DUNGUN/i}).waitFor();
 assert.equal(await groupSearch.inputValue(),'mrsm dungun','retry preserves the current search');
 await retry.waitFor({state:'detached'});
 await verifyCached(group,full.version);
 await groupSearch.fill('JBA0001');
 await group.getByText('No matching institutions.',{exact:true}).waitFor({timeout:5000});
 assert.equal(await bundled.count(),0,'full snapshot replaces the bundle');
 // Exercise an actual 30-second catalogue polling interval. Virtualizing
 // animation frames makes Playwright pointer actionability nondeterministic
 // under load; keep the real browser clock throughout the interaction.
 await delay(31_000);
 await group.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(groupFetches,2,'manual retry must not bypass the cache on subsequent routine checks');
 assert.deepEqual(requests,['full','offline','featured','featured','offline','group','group']);
 assert.deepEqual(submissions,[]);
 assert.deepEqual(outbound,[]);
 assert.deepEqual(errors,[]);
 console.log('Registration catalogue: full pack persisted, both MRSM aliases survived a browser restart, and a featured-only response did not replace the full pack, and group search recovered on explicit retry.');
}finally{
 try{await context?.close()}finally{await server.close();await rm(profile,{recursive:true,force:true})}
}

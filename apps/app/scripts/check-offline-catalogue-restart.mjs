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
let context,origin;
const errors=[],outbound=[],requests=[],submissions=[];

async function open(mode){
 context=await chromium.launchPersistentContext(profile,{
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
  if(url.pathname==='/v1/auth/status')return send({mode:'production',capabilities:{accountAuthentication:true,accountRegistration:true,privateSync:false,institutionRooms:false},serviceHealth:{database:'ready',authentication:'ready',email:'configured'},registrationMode:'public'});
  if(url.pathname==='/v1/auth/session')return send({error:'Please sign in again'},401);
  if(url.pathname==='/v1/auth/startup-quiz/v2')return send(quiz);
  if(url.pathname==='/v1/institutions/MY'){
   requests.push(mode);
   return mode==='offline'?route.abort('failed'):send(mode==='featured'?featured:full);
  }
  if(url.pathname==='/v1/auth/register')submissions.push(req.method());
  return send({},404);
 });
 const page=context.pages()[0]??await context.newPage();
 page.setDefaultTimeout(12_000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin.href);
 await page.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true}).click();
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
 const picker=page.getByRole('combobox',{name:/Primary institution/});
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
 assert.deepEqual(submissions,[]);
 assert.deepEqual(outbound,[]);
 assert.deepEqual(errors,[]);
 console.log('Registration catalogue: full pack persisted, both MRSM aliases survived a browser restart, and a featured-only response did not replace the full pack.');
}finally{
 try{await context?.close()}finally{await server.close();await rm(profile,{recursive:true,force:true})}
}

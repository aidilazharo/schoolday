// Synthetic build-only pin. No network leaves Playwright's isolated test context.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const keys=generateKeyPairSync('ed25519');
const spki=keys.publicKey.export({format:'der',type:'spki'});
const hash=data=>createHash('sha256').update(data).digest('hex');
const json=x=>Buffer.from(JSON.stringify(x));
const origin='https://quiz.example.invalid';
const profile=await mkdtemp(join(tmpdir(),'practice-'));
const bundle=async pin=>(await build({
 stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';
 import {LiveLearn} from './src/LiveLearn';
 createRoot(document.body).render(<LiveLearn module="Quiz" account={location.pathname} assessmentScope={{base:"https://schoolday-fixture.invalid",account:location.pathname,expiresAt:4102444800000}} token="cookie" request={async()=>{throw Error("Offline")}} onBack={()=>{}} onQuiz={()=>{}}/>);`,loader:'tsx',resolveDir:process.cwd()},
 define:{'import.meta.env.VITE_SCHOOLDAY_API_URL':JSON.stringify(origin),'import.meta.env.VITE_SCHOOLDAY_QUIZ_SPKI':JSON.stringify(pin)},
 bundle:true,write:false,jsx:'automatic',
})).outputFiles[0].text;
let script=await bundle(spki.toString('base64'));
let context,page,offline=false,redirect=false;
let content;
function fixture(version,expiresAt=Date.now()+3600000){
 const identity={country:'MY',educationLevel:'kindergarten',grade:'age-5',subject:'counting',language:'ms-MY',quizId:'MY-age-5-counting-ms-MY',version};
 const path='/v1/quizzes/MY/kindergarten/age-5/counting/ms-MY/v'+version+'.json';
 const artifact=json({...identity,schemaVersion:1,title:'Practice '+version,ageRange:{min:5,max:6},rewardPoints:0,mode:'practice',
 questions:[{id:'q',type:'multiple_choice',question:'1 + 1?',options:[{id:'A',text:'Two'},{id:'B',text:'Three'}],correctAnswer:'A',explanation:'One plus one makes two.'}]});
 const manifest=json({schemaVersion:2,expiresAt,signing:'Ed25519',policyVersion:1,entries:[{...identity,path,kind:'quiz',bytes:artifact.length,sha256:hash(artifact)}]});
 content={'/v1/manifest.json':manifest,'/v1/manifest.sig.json':json({algorithm:'Ed25519',keyId:hash(spki),signature:sign(null,manifest,keys.privateKey).toString('base64')}),[path]:artifact};
}
async function launch(){
 context=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.SCHOOLDAY_CHECKPOINT_CHROMIUM_BINARY||undefined});
 page=await context.newPage();
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>console.error(e));
 await page.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin==='https://app.example.invalid')return route.fulfill({contentType:'text/html',body:'<body><script>'+script+'</script></body>'});
  assert.equal(url.origin,origin);
  assert.equal(req.headers().authorization,undefined);
  assert.equal(req.headers().cookie,undefined);
  if(offline||!content[url.pathname])return route.abort();
  const headers={'Access-Control-Allow-Origin':'*'};
  if(redirect)return route.fulfill({status:302,headers:{...headers,location:'https://unauthorized.example.invalid/'}});
  return route.fulfill({headers,body:content[url.pathname]});
 });
 await visit('a');
}
const visit=id=>page.goto('https://app.example.invalid/'+id);
const click=name=>page.getByRole('button',{name,exact:true}).click();
const see=text=>page.getByText(text,{exact:true}).waitFor();
const unavailable='Verified quiz unavailable. Reconnect and download again.';
async function attempt(name,expected){await click(name);await see(expected)}
const get='Download quiz',open='Open offline';
try{
 await launch();
 await see('Assessments');
 await page.evaluate(()=>localStorage.setItem('schoolday.subject-practice.pack','{"legacy":true}'));
 fixture(1);await attempt(get,'Practice 1');
 await attempt('Two','Practice complete');
 fixture(2);await attempt(get,'Practice 2');
 fixture(1);await attempt(get,unavailable);
 fixture(3,1);await attempt(get,unavailable);
 fixture(3);content[Object.keys(content)[2]][2]^=1;await attempt(get,unavailable);
 fixture(3);content['/v1/manifest.sig.json'][10]^=1;await attempt(get,unavailable);
 fixture(3);redirect=true;await attempt(get,unavailable);redirect=false;
 offline=true;
 await context.close();await launch();
 await attempt(open,'Practice 2');
 assert.equal(await page.evaluate(()=>localStorage.getItem('schoolday.subject-practice.pack')),'{"legacy":true}');
 await page.evaluate(async()=>{
  const [{name}]=(await indexedDB.databases()).filter(row=>row.name.startsWith('schoolday.practice.'));
  await new Promise((resolve,reject)=>{
   const req=indexedDB.open(name);
   req.onsuccess=()=>{
    const db=req.result,tx=db.transaction('signed','readwrite'),cursor=tx.objectStore('signed').openCursor();
    cursor.onsuccess=()=>{
     const row=cursor.result;
     if(!row)return;
     const saved=row.value;
     new Uint8Array(saved.evidence.artifact)[0]^=1;
     row.update(saved);
    };
    tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>reject(tx.error);
   };
  });
 });
 await attempt(open,unavailable);
 offline=false;fixture(1);await attempt(get,unavailable);
 fixture(2);await attempt(get,'Practice 2');offline=true;
 await visit('b');await attempt(open,unavailable);
 script=await bundle(generateKeyPairSync('ed25519').publicKey.export({format:'der',type:'spki'}).toString('base64'));
 await visit('a');await attempt(open,unavailable);
 script=await bundle('');await visit('a');await see('Assessments');assert.equal(await page.getByRole('button',{name:get}).count(),0);
 console.log('Offline practice UI download, answer, upgrade, rejected updates, cold restart, isolation and pin checks passed');
}finally{await context?.close();await rm(profile,{recursive:true,force:true})}

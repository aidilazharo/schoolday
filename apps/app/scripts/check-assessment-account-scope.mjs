// Fictional practice scores and cookie-based sessions. No live credentials.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-practice-scope.html',entry='/__sd-practice-scope.mjs',id='\0sd-practice-scope';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-practice-scope',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(url){if(url===entry)return id},
  load(url){if(url===id)return `
   import {createElement,useState} from 'react';
   import {createRoot} from 'react-dom/client';
   import {LiveLearn} from '/src/LiveLearn.tsx';
   async function request(path,body){
    if(body)throw Error('Local subject practice must not write to the API');
    if(path==='/v1/quiz/subject-practice')return {
     levels:[{id:1,label:'Year 1',typicalAge:7}],
     questions:[{id:'fixture-addition',subject:'Mathematics',prompt:'1 + 1 = ?',options:[{id:'one',text:'1'},{id:'two',text:'2'}],correctAnswer:'two',explanation:'Fixture addition',minLevel:1,maxLevel:1}],
    };
    if(path==='/v1/auth/learn/progress')return {attempts:0,correct:0,quizPoints:0,counts:[],history:[]};
    throw Error('Unexpected route');
   }
   function Host(){
    const [account,setAccount]=useState('first-fictional-account');
    window.practiceAccount=setAccount;
    return createElement('div',null,createElement('h1',null,account),createElement(LiveLearn,{
     key:account,account,token:'cookie',assessmentScope:{base:'https://schoolday-fixture.invalid',account,expiresAt:4102444800000},module:'Quiz',request,onBack:()=>{},onQuiz:()=>{}
    }));
   }
   createRoot(document.getElementById('root')).render(createElement(Host));
  `;}
 }]
});
const profile=await mkdtemp(join(tmpdir(),'sd-assessment-fixture-'));
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 let page,mathematics;
 async function launch(){
  browser=await chromium.launchPersistentContext(profile,{
   headless:true,serviceWorkers:'block',executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined
  });
  await browser.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
  page=browser.pages()[0]??await browser.newPage();
  await page.goto(url.href,{timeout:120000});
  mathematics=page.getByRole('button',{name:/^Mathematics/});
  await mathematics.waitFor();
 }
 await launch();
 async function finish(option,score){
  await mathematics.click();
  await page.getByRole('button',{name:option,exact:true}).click();
  await page.getByRole('button',{name:'Finish assessment',exact:true}).click();
  await page.getByRole('heading',{name:score,exact:true}).waitFor();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await mathematics.locator('strong').filter({hasText:new RegExp('^'+score+'$')}).waitFor();
 }
 await mathematics.waitFor();
 // Give the client a turn to resolve its local namespace before training.
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await finish('2','100%');
 assert.equal(await page.evaluate(()=>localStorage.getItem('schoolday.assessment.account.v2:first-fictional-account')),null,'No plaintext score write from the UI');
 await page.waitForFunction(async()=>{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('schoolday-live');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
  try{
   return await new Promise((resolve,reject)=>{
    const req=db.transaction('local_metadata').objectStore('local_metadata').get('assessment-scores-v3:'+JSON.stringify(['https://schoolday-fixture.invalid','first-fictional-account',4102444800000]));
    req.onsuccess=()=>resolve(req.result?.ciphertext instanceof ArrayBuffer);
    req.onerror=()=>reject(req.error);
   });
  }finally{db.close()}
 });
 await page.evaluate(()=>window.practiceAccount('second-fictional-account'));
 await page.getByRole('heading',{name:'second-fictional-account'}).waitFor();
 await mathematics.waitFor();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.match(await mathematics.innerText(),/Not attempted/,'The second session reuses the cookie sentinel but not the first learner’s score');
 await finish('1','0%');
 assert.equal(await page.evaluate(()=>localStorage.getItem('schoolday.assessment.account.v2:second-fictional-account')),null,'No plaintext score write from the second account');
 await page.waitForFunction(async()=>{
  const store=await import('/src/assessmentScoreStore.ts');
  return (await store.readAssessmentScores({base:'https://schoolday-fixture.invalid',account:'second-fictional-account',expiresAt:4102444800000}))['1:Mathematics']===0;
 });
 await page.evaluate(()=>window.practiceAccount('first-fictional-account'));
 await mathematics.filter({hasText:'100%'}).waitFor();
 await page.evaluate(()=>window.practiceAccount('second-fictional-account'));
 await mathematics.locator('strong').filter({hasText:/^0%$/}).waitFor();
 const legacyKey='schoolday.assessment.'+createHash('sha256').update('cookie').digest('hex');
 await page.evaluate(key=>localStorage.setItem(key,JSON.stringify({'1:Mathematics':40})),legacyKey);
 await page.evaluate(()=>window.practiceAccount('third-fictional-account'));
 await page.getByRole('heading',{name:'third-fictional-account'}).waitFor();
 await mathematics.filter({hasText:'Not attempted'}).waitFor();
 await page.waitForFunction(key=>localStorage.getItem(key)===null,legacyKey);
 // A failed write must leave even malformed old data byte-for-byte intact.
 await page.evaluate(async name=>{
  const store=await import('/src/assessmentScoreStore.ts');
  localStorage.setItem(name,'fictional unparseable fixture');
  const original=crypto.subtle.encrypt;
  let rejected=false;
  try{
   crypto.subtle.encrypt=async()=>{throw Error('fixture unavailable')};
   await store.protectLegacyAssessments();
  }catch{rejected=true}finally{crypto.subtle.encrypt=original}
  if(!rejected||localStorage.getItem(name)!=='fictional unparseable fixture')throw Error('Failed protection lost old data');
  await store.protectLegacyAssessments();
  if(localStorage.getItem(name)!==null)throw Error('Migration did not retry');
 },'schoolday.assessment.'+'b'.repeat(64));
 const archived=()=>page.evaluate(async key=>{
  const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('schoolday-live');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
  try{
   const row=await new Promise((resolve,reject)=>{
    const r=db.transaction('local_metadata').objectStore('local_metadata').get('assessment-legacy-v1:'+key);
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
   });
   if(!row)return null;
   const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(row.key)},row.secret,row.ciphertext);
   return [row.secret.extractable,new TextDecoder().decode(row.ciphertext).includes('Mathematics'),JSON.parse(new TextDecoder().decode(data))];
  }finally{db.close()}
 },legacyKey);
 const intact=[false,false,'{"1:Mathematics":40}'];
 assert.deepEqual(await archived(),intact);
 await page.reload();
 await mathematics.filter({hasText:'100%'}).waitFor();
 const remove=page.getByRole('button',{name:'Remove unassigned legacy results'});
 page.once('dialog',dialog=>dialog.dismiss());
 await remove.click();
 assert.deepEqual(await archived(),intact);
 await browser.close();
 await launch();
 await mathematics.filter({hasText:'100%'}).waitFor();
 assert.deepEqual(await archived(),intact);
 await page.evaluate(()=>localStorage.setItem('schoolday.assessment.account.v2:untouched','{"1:Reading":90}'));
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Remove unassigned legacy results'}).click();
 await page.getByText('Unassigned results removed.').waitFor();
 assert.equal(await archived(),null);
 const first={base:'https://schoolday-fixture.invalid',account:'first-fictional-account',expiresAt:4102444800000};
 const second={...first,account:'second-fictional-account'};
 const legacy={...first,account:'legacy-fixture'};
 const read=scope=>page.evaluate(async scope=>(await import('/src/assessmentScoreStore.ts')).readAssessmentScores(scope),scope);
 assert.deepEqual(await read({...first,account:'untouched'}),{'1:Reading':90});
 assert.deepEqual(await read(first),{'1:Mathematics':100});
 assert.deepEqual(await read(second),{'1:Mathematics':0});
 const legacyAccountKey='schoolday.assessment.account.v2:'+legacy.account;
 await page.evaluate(key=>localStorage.setItem(key,'{"1:Science":35}'),legacyAccountKey);
 assert.deepEqual(await read(legacy),{'1:Science':35});
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),legacyAccountKey),null);
 const record=await page.evaluate(async scope=>{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('schoolday-live');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
  try{
   const key='assessment-scores-v3:'+JSON.stringify([scope.base,scope.account,scope.expiresAt]);
   return await new Promise((resolve,reject)=>{
    const req=db.transaction('local_metadata').objectStore('local_metadata').get(key);
    req.onsuccess=()=>resolve([req.result.secret.extractable,req.result.iv.length,req.result.ciphertext instanceof ArrayBuffer,Object.hasOwn(req.result,'scores')]);req.onerror=()=>reject(req.error);
   });
  }finally{db.close()}
 },first);
 assert.deepEqual(record,[false,12,true,false]);
 const copied={...first,account:'copied-fixture'};
 await page.evaluate(async ({first,copied})=>{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('schoolday-live');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
  const key=x=>'assessment-scores-v3:'+JSON.stringify([x.base,x.account,x.expiresAt]);
  try{await new Promise((resolve,reject)=>{
   const tx=db.transaction('local_metadata','readwrite'),store=tx.objectStore('local_metadata'),req=store.get(key(first));
   req.onsuccess=()=>store.put({...req.result,key:key(copied)});
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  })}finally{db.close()}
 },{first,copied});
 await assert.rejects(read(copied));
 await assert.rejects(page.evaluate(async scope=>(await import('/src/assessmentScoreStore.ts')).saveAssessmentScore(scope,'1:Mathematics',100),copied));
 await assert.rejects(read({...first,expiresAt:Date.now()-1}),/expired/);
 // A read blocked during authentication must not reveal the old generation.
 const delayed={...first,account:'delayed-read'};
 await page.evaluate(async scope=>{
  const store=await import('/src/assessmentScoreStore.ts');
  await store.saveAssessmentScore(scope,'1:Science',77);
  const original=crypto.subtle.decrypt;
  let resume;
  try{
   await new Promise(started=>{
    crypto.subtle.decrypt=async function(...args){
     const value=await original.apply(this,args);
     await new Promise(done=>{resume=done;started()});
     return value;
    };
    window.delayed=store.readAssessmentScores(scope).then(()=>false,e=>e.message==='Assessment session retired');
   });
  }finally{crypto.subtle.decrypt=original}
  await store.clearAssessmentScores(scope);
  resume();
 },delayed);
 assert.equal(await page.evaluate(()=>window.delayed),true);
 // Simulate a temporarily unavailable device key. Neither opening nor
 // editing may replace the original ciphertext or generate a fresh key.
 await page.evaluate(async scope=>{
  const store=await import('/src/assessmentScoreStore.ts');
  const key='assessment-scores-v3:'+JSON.stringify([scope.base,scope.account,scope.expiresAt]);
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('schoolday-live');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
  function update(transform){
   return new Promise((resolve,reject)=>{
    const tx=db.transaction('local_metadata','readwrite'),rows=tx.objectStore('local_metadata'),req=rows.get(key);
    let row;
    req.onsuccess=()=>{row=req.result;rows.put(transform(row))};
    tx.oncomplete=()=>resolve(row);tx.onabort=()=>reject(tx.error);
   });
  }
  try{
   const saved=await update(({secret,...rest})=>rest);
   for(const op of [()=>store.readAssessmentScores(scope),()=>store.saveAssessmentScore(scope,'1:Reading',51)]){
    if(await op().then(()=>true,()=>false))throw Error('Missing key was accepted');
   }
   const retained=await update(row=>({...row,secret:saved.secret}));
   if(retained.secret||saved.revision!==retained.revision||
     !new Uint8Array(saved.ciphertext).every((n,i)=>new Uint8Array(retained.ciphertext)[i]===n))throw Error('Record changed while key unavailable');
  }finally{db.close()}
 },second);
 assert.deepEqual(await read(second),{'1:Mathematics':0});
 // Hold a real encryption call open while another operation revokes the scope.
 // Its late CAS must not restore the retired key/ciphertext.
 await page.evaluate(async scope=>{
  const store=await import('/src/assessmentScoreStore.ts');
  const encrypt=crypto.subtle.encrypt.bind(crypto.subtle);
  let resume;
  await new Promise(started=>{
   crypto.subtle.encrypt=async (...args)=>{
    await new Promise(done=>{resume=done;started()});
    return encrypt(...args);
   };
   window.pendingScore=store.saveAssessmentScore(scope,'1:Mathematics',40).then(()=>false,error=>error.message==='Assessment session retired');
  });
  crypto.subtle.encrypt=encrypt;
  await store.clearAssessmentScores(scope);
  resume();
 },first);
 assert.equal(await page.evaluate(()=>window.pendingScore),true);
 const retired=await page.evaluate(async scope=>{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('schoolday-live');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
  try{return await new Promise((resolve,reject)=>{
   const req=db.transaction('local_metadata').objectStore('local_metadata').get('assessment-scores-v3:'+JSON.stringify([scope.base,scope.account,scope.expiresAt]));
   req.onsuccess=()=>resolve([req.result.retired,Object.hasOwn(req.result,'secret'),Object.hasOwn(req.result,'ciphertext')]);req.onerror=()=>reject(req.error);
  })}finally{db.close()}
 },first);
 assert.deepEqual(retired,[true,false,false]);
 await assert.rejects(read(first),/retired/);
 await assert.rejects(page.evaluate(async scope=>(await import('/src/assessmentScoreStore.ts')).saveAssessmentScore(scope,'1:Mathematics',100),first),/retired/);
 assert.deepEqual(await read(second),{'1:Mathematics':0});
 assert.deepEqual(await read({...first,expiresAt:first.expiresAt+1}),{});
 assert.equal(await page.evaluate(()=>localStorage.getItem('schoolday.assessment.account.v2:first-fictional-account')),null);
 await browser.close();
 await launch();
 await assert.rejects(read(first),/retired/);
 await assert.rejects(read(delayed),/retired/);
 assert.equal(await archived(),null);
 assert.deepEqual(await read(second),{'1:Mathematics':0});
 await page.evaluate(()=>window.practiceAccount('second-fictional-account'));
 await mathematics.locator('strong').filter({hasText:/^0%$/}).waitFor();
 console.log('Persistent profile: cancellation, confirmed removal, key recovery and retirement verified after two cold starts.');
 console.log('Practice scores: scoped encrypted migration, browser restart, key retirement and late-write rejection passed; no scores were sent to the server.');
}finally{
 await browser?.close();
 await server.close();
 await rm(profile,{recursive:true,force:true});
}

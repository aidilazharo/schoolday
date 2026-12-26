// Fictional practice scores and cookie-based sessions. No live credentials.
import assert from 'node:assert/strict';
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
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const page=await browser.newPage({serviceWorkers:'block'});
 await page.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
 await page.goto(url.href);
 const mathematics=page.getByRole('button',{name:/^Mathematics/});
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
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),legacyKey),'{"1:Mathematics":40}');
 await page.reload();
 await mathematics.filter({hasText:'100%'}).waitFor();
 const first={base:'https://schoolday-fixture.invalid',account:'first-fictional-account',expiresAt:4102444800000};
 const second={...first,account:'second-fictional-account'};
 const legacy={...first,account:'legacy-fixture'};
 const read=scope=>page.evaluate(async scope=>(await import('/src/assessmentScoreStore.ts')).readAssessmentScores(scope),scope);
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
 console.log('Practice scores: scoped encrypted migration, browser restart, key retirement and late-write rejection passed; no scores were sent to the server.');
}finally{
 await browser?.close();
 await server.close();
}

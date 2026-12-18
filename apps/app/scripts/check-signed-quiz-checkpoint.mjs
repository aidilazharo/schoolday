import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, sign} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import ts from 'typescript';

const verifier=ts.transpileModule(await readFile(new URL('../src/signedQuizVerification.ts',import.meta.url),'utf8'),{
 compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022},
}).outputText;
const server=createServer((req,res)=>{
 if(req.url==='/quiz-verifier.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(verifier);return}
 res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Synthetic quiz checkpoint fixture</title>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const address='http://127.0.0.1:'+server.address().port;
const keys=generateKeyPairSync('ed25519');
const pin=keys.publicKey.export({format:'der',type:'spki'});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fixture=(version,quizId='fixture')=>{
 const identity={country:'MY',educationLevel:'primary',grade:'year-1',subject:'mathematics',language:'en',quizId,version};
 const artifact=Buffer.from(JSON.stringify({...identity,scope:'test-only'}));
 const manifest=Buffer.from(JSON.stringify({schemaVersion:1,signing:'Ed25519',policyVersion:version,entries:[{
  ...identity,kind:'quiz',path:'/v1/quizzes/MY/primary/year-1/mathematics/en/v'+version+'.json',bytes:artifact.byteLength,sha256:hash(artifact),
 }]}));
 const signature=Buffer.from(JSON.stringify({algorithm:'Ed25519',keyId:hash(pin),signature:sign(null,manifest,keys.privateKey).toString('base64')}));
 return {identity,artifact:[...artifact],manifest:[...manifest],signature:[...signature],pin:[...pin]};
};
let profile,context;
const launch=()=>chromium.launchPersistentContext(profile,{
 headless:true,executablePath:process.env.SCHOOLDAY_CHECKPOINT_CHROMIUM_BINARY||undefined,
});
try{
 profile=await mkdtemp(join(tmpdir(),'schoolday-quiz-checkpoint-'));
 context=await launch();
 const pages=await Promise.all([context.newPage(),context.newPage()]);
 const install=page=>page.evaluate(async()=>{
  const {verifySignedQuiz}=await import('/quiz-verifier.js');
  const open=()=>new Promise((resolve,reject)=>{
   const request=indexedDB.open('schoolday-signed-quiz-test-only',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('fixture');
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  });
  const sameCheckpoint=(a,b)=>a==null||b==null?a==null&&b==null:
   ['catalog','policyVersion','version','digest'].every(name=>a[name]===b[name]);
  const read=async catalog=>{
   const db=await open();
   return new Promise((resolve,reject)=>{
    const tx=db.transaction('fixture','readonly');
    const request=tx.objectStore('fixture').get(catalog);
    tx.oncomplete=()=>{db.close();resolve(request.result??null)};
    tx.onabort=()=>{db.close();reject(tx.error)};
   });
  };
  const verify=async (input,checkpoint)=>{
   const bytes=name=>Uint8Array.from(input[name]).buffer;
   const evidence={artifact:bytes('artifact'),manifest:bytes('manifest'),signature:bytes('signature')};
   const verified=await verifySignedQuiz(evidence,bytes('pin'),input.identity,value=>{
    if(value?.scope!=='test-only')throw Error('Invalid fixture quiz');
    return value;
   },checkpoint??undefined);
   return {checkpoint:verified.checkpoint,evidence};
  };
  // Crypto is deliberately finished before starting the transaction so
  // awaiting Web Crypto cannot implicitly close an IndexedDB transaction.
  const commit=async (expected,next,abortAfterPut=false)=>{
   const db=await open();
   return new Promise((resolve,reject)=>{
    const tx=db.transaction('fixture','readwrite');
    const store=tx.objectStore('fixture');
    const request=store.get(next.checkpoint.catalog);
    let conflict=false;
    request.onsuccess=()=>{
     const current=request.result?.checkpoint??null;
     if(!sameCheckpoint(current,expected)){conflict=true;tx.abort();return}
     const write=store.put(next,next.checkpoint.catalog);
     if(abortAfterPut)write.onsuccess=()=>tx.abort();
    };
    tx.oncomplete=()=>{db.close();resolve('committed')};
    tx.onabort=()=>{db.close();if(conflict)resolve('stale');else reject(tx.error??Error('Fixture commit aborted'))};
   });
  };
  window.fixture={read,verify,commit};
 });
 await Promise.all(pages.map(async page=>{await page.goto(address);await install(page)}));
 const [first,second]=pages;
 const initial=await first.evaluate(async input=>{
  const candidate=await window.fixture.verify(input,null);
  return [await window.fixture.commit(null,candidate),candidate.checkpoint];
 },fixture(1));
 assert.equal(initial[0],'committed');
 const base=initial[1], catalog=base.catalog;
 const attempt=(page,version)=>page.evaluate(async({input,base})=>{
  return window.fixture.commit(base,await window.fixture.verify(input,base));
 },{input:fixture(version),base});
 const results=await Promise.all([attempt(first,2),attempt(second,3)]);
 assert.deepEqual([...results].sort(),['committed','stale']);
 const winning=results[0]==='committed'?2:3;
 // Restart Chromium using the same disposable profile and origin. A new
 // browser process must verify the winning bytes, not an in-memory copy.
 await context.close();
 context=await launch();
 const reopened=await context.newPage();
 await reopened.goto(address);await install(reopened);
 const recheck=()=>reopened.evaluate(async ({catalog,input})=>{
  const saved=await window.fixture.read(catalog);
  const evidence=Object.fromEntries(Object.entries(saved.evidence).map(([name,data])=>[name,[...new Uint8Array(data)]]));
  const copy=await window.fixture.verify({...input,...evidence},saved.checkpoint);
  return copy.checkpoint;
 },{catalog,input:fixture(winning)});
 const confirmed=await recheck();
 assert.equal(confirmed.version,winning);
 await assert.rejects(reopened.evaluate(async({input,confirmed})=>{
  const candidate=await window.fixture.verify(input,confirmed);
  return window.fixture.commit(confirmed,candidate,true);
 },{input:fixture(4),confirmed}),/Fixture commit aborted/);
 assert.deepEqual(await recheck(),confirmed);
 await assert.rejects(reopened.evaluate(({input,confirmed})=>window.fixture.verify(input,confirmed),{input:fixture(1),confirmed}),/rollback rejected/);
 assert.equal(await reopened.evaluate(key=>window.fixture.read(key),catalog+'/other'),null);
 console.log('Signed quiz IndexedDB fixture: one concurrent winner, restart verification, transaction abort, and rollback rejection passed.');
}finally{
 try{await context?.close()}finally{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  if(profile)await rm(profile,{recursive:true,force:true});
 }
}

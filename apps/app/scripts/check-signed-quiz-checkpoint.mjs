import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, sign} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import ts from 'typescript';

const modules=new Map(await Promise.all([
 ['/signedQuizVerification','signedQuizVerification.ts'],
 ['/signedQuizCheckpointStore','signedQuizCheckpointStore.ts'],
 ['/offlineSignedQuiz','offlineSignedQuiz.ts'],
].map(async ([route,file])=>[route,ts.transpileModule(await readFile(new URL('../src/'+file,import.meta.url),'utf8'),{
 compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022},
}).outputText])));
const server=createServer((req,res)=>{
 if(modules.has(req.url)){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(modules.get(req.url));return}
 res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Synthetic quiz checkpoint fixture</title>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const address='http://127.0.0.1:'+server.address().port;
const keys=generateKeyPairSync('ed25519');
const pin=keys.publicKey.export({format:'der',type:'spki'});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const deadline=Date.now()+3_600_000;
const fixture=(version,quizId='fixture',expiresAt=deadline)=>{
 const identity={country:'MY',educationLevel:'primary',grade:'year-1',subject:'mathematics',language:'en',quizId,version};
 const artifact=Buffer.from(JSON.stringify({...identity,scope:'test-only'}));
 const manifest=Buffer.from(JSON.stringify({schemaVersion:2,signing:'Ed25519',policyVersion:version,expiresAt,entries:[{
  ...identity,kind:'quiz',path:'/v1/quizzes/MY/primary/year-1/mathematics/en/v'+version+'.json',bytes:artifact.byteLength,sha256:hash(artifact),
 }]}));
 const signature=Buffer.from(JSON.stringify({algorithm:'Ed25519',keyId:hash(pin),signature:sign(null,manifest,keys.privateKey).toString('base64')}));
 return {identity,artifact:[...artifact],manifest:[...manifest],signature:[...signature],pin:[...pin],testNow:expiresAt-1};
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
  const {verifySignedQuiz}=await import('/signedQuizVerification');
  const {readQuizCandidate,commitQuizCandidate}=await import('/signedQuizCheckpointStore');
  const open=()=>new Promise((resolve,reject)=>{
   const request=indexedDB.open('schoolday-signed-quiz-test-only',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('fixture');
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  });
  const withDatabase=async run=>{
   const db=await open();
   try{return await run(db)}finally{db.close()}
  };
  const read=catalog=>withDatabase(db=>readQuizCandidate(db,'fixture',catalog));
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
  const commit=(expected,next)=>withDatabase(db=>commitQuizCandidate(db,'fixture',expected,next));
  // Force a separate test transaction to abort after a successful put.
  const abortPut=next=>withDatabase(db=>new Promise((resolve,reject)=>{
   const tx=db.transaction('fixture','readwrite');
   tx.objectStore('fixture').put(next,next.checkpoint.catalog).onsuccess=()=>tx.abort();
   tx.oncomplete=()=>resolve('unexpected commit');
   tx.onabort=()=>reject(tx.error??Error('Fixture commit aborted'));
  }));
  const commitAndMutate=next=>withDatabase(async db=>{
   const saved=commitQuizCandidate(db,'fixture',null,next);
   next.checkpoint.version=999;
   new Uint8Array(next.evidence.artifact).fill(0);
   return saved;
  });
  const {saveVerifiedOfflineQuiz,readVerifiedOfflineQuiz}=await import('/offlineSignedQuiz');
  const args=(db,input)=>{
   const bytes=name=>Uint8Array.from(input[name]).buffer;
   const reader={pin:bytes('pin'),now:()=>input.testNow,validateQuiz:value=>{
    if(value?.scope!=='test-only')throw Error('Invalid fixture quiz');
    return value;
   }};
   return [{db,storeName:'fixture'},reader,input.identity];
  };
  const readOffline=input=>withDatabase(db=>readVerifiedOfflineQuiz(...args(db,input)));
  const saveOffline=input=>withDatabase(db=>{
   const evidence=Object.fromEntries(['artifact','manifest','signature'].map(name=>[name,Uint8Array.from(input[name]).buffer]));
   const saved=saveVerifiedOfflineQuiz(...args(db,input),evidence);
   new Uint8Array(evidence.artifact).fill(0);
   return saved;
  });
  window.fixture={read,verify,commit,abortPut,commitAndMutate,readOffline,saveOffline};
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
 const expiring=fixture(1,'expiring');
 assert.equal((await first.evaluate(input=>window.fixture.saveOffline(input),expiring)).status,'committed');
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
  return window.fixture.abortPut(candidate);
 },{input:fixture(4),confirmed}),/Fixture commit aborted/);
 assert.deepEqual(await recheck(),confirmed);
 await assert.rejects(reopened.evaluate(({input,confirmed})=>window.fixture.verify(input,confirmed),{input:fixture(1),confirmed}),/rollback rejected/);
 assert.equal(await reopened.evaluate(key=>window.fixture.read(key),catalog+'/other'),null);

 const independent=await reopened.evaluate(async input=>{
  const candidate=await window.fixture.verify(input,null);
  const key=candidate.checkpoint.catalog;
  const result=await window.fixture.commitAndMutate(candidate);
  const saved=await window.fixture.read(key);
  const evidence=Object.fromEntries(Object.entries(saved.evidence).map(([name,data])=>[name,[...new Uint8Array(data)]]));
  const reverified=await window.fixture.verify({...input,...evidence},saved.checkpoint);
  return [result,reverified.checkpoint];
 },fixture(1,'fixture-other'));
 assert.equal(independent[0],'committed');
 assert.equal(independent[1].version,1);
 await assert.rejects(reopened.evaluate(async ({input,confirmed})=>{
  const candidate=await window.fixture.verify(input,null);
  return window.fixture.commit(confirmed,candidate);
 },{input:fixture(2,'fixture-other'),confirmed}),/catalogue mismatch/);
 assert.deepEqual(await recheck(),confirmed);
 const exact=await reopened.evaluate(input=>window.fixture.readOffline(input),fixture(winning));
 assert.equal(exact.version,winning);
 assert.equal(await reopened.evaluate(input=>window.fixture.readOffline(input),fixture(1)),null);
 const cachedBeforeExpiry=await reopened.evaluate(input=>window.fixture.readOffline(input),expiring);
 assert.equal(cachedBeforeExpiry.quizId,'expiring');
 await assert.rejects(reopened.evaluate(input=>window.fixture.readOffline(input),{...expiring,testNow:deadline}),/Signed quiz expired/);
 const nextExpired={...fixture(2,'expiring'),testNow:deadline};
 await assert.rejects(reopened.evaluate(input=>window.fixture.saveOffline(input),nextExpired),/Signed quiz expired/);
 const preserved=await reopened.evaluate(async key=>{
  const {checkpoint,evidence}=await window.fixture.read(key);
  return {checkpoint,manifest:[...new Uint8Array(evidence.manifest)]};
 },catalog.replace(/fixture$/,'expiring'));
 assert.equal(preserved.checkpoint.version,1,'an expired download never advances the checkpoint');
 assert.deepEqual(preserved.manifest,expiring.manifest);
 const fixtureForSave=fixture(1,'coordinated');
 const saved=await reopened.evaluate(input=>window.fixture.saveOffline(input),fixtureForSave);
 assert.equal(saved.status,'committed');
 assert.deepEqual(await reopened.evaluate(input=>window.fixture.readOffline(input),fixtureForSave),saved.quiz);
 console.log('Signed quiz IndexedDB fixture: one concurrent winner, restart verification, transaction abort, rollback rejection, independent immutable inputs, and exact expiry after restart passed.');
}finally{
 try{await context?.close()}finally{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  if(profile)await rm(profile,{recursive:true,force:true});
 }
}

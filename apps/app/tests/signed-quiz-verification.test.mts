import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {verifySignedQuiz,type QuizIdentity} from '../src/signedQuizVerification.ts';
const trust=generateKeyPairSync('ed25519'),foreign=generateKeyPairSync('ed25519');
const identity={country:'MY',educationLevel:'primary',grade:'year-1',subject:'mathematics',language:'en',quizId:'fixture',version:1};
const bytes=(data:Uint8Array)=>Uint8Array.from(data).buffer;
const encode=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).buffer;
const sha=(data:ArrayBuffer)=>createHash('sha256').update(new Uint8Array(data)).digest('hex');
const keyBytes=(key=trust.publicKey)=>bytes(key.export({type:'spki',format:'der'}));
const make=(id=identity, policyVersion=1, body:unknown={...id,fictional:true}, signing=trust, duplicate=false, window:object={})=>{
  const artifact=encode(body);
  const entry={...id,kind:'quiz',path:'/v1/quizzes/MY/primary/year-1/mathematics/en/v'+id.version+'.json',bytes:artifact.byteLength,sha256:sha(artifact)};
  const manifest=encode({schemaVersion:1,...window,signing:'Ed25519',policyVersion,entries:duplicate?[entry,entry]:[entry]});
  const signature=encode({algorithm:'Ed25519',keyId:sha(keyBytes(signing.publicKey)),signature:sign(null,new Uint8Array(manifest),signing.privateKey).toString('base64')});
  return {artifact,manifest,signature};
};
const validate=(body:unknown):QuizIdentity=>{
  if(!body||typeof body!=='object'||!('fictional' in body)||body.fictional!==true)throw Error('Fixture schema rejected');
  return body as QuizIdentity;
};
test('pinned Web Crypto verifies exact bytes and rejects forged or ambiguous deliveries',async()=>{
  const good=make();
  const accepted=await verifySignedQuiz(good,keyBytes(),identity,validate);
  assert.equal(accepted.checkpoint.version,1);
  assert.deepEqual(accepted,await verifySignedQuiz(good,keyBytes(),identity,validate,accepted.checkpoint));
  await assert.rejects(verifySignedQuiz(make(identity,1,{...identity,fictional:true},foreign),keyBytes(),identity,validate),/Untrusted/);
  const changed=new Uint8Array(good.manifest.slice(0));changed[changed.length-1]^=1;
  await assert.rejects(verifySignedQuiz({...good,manifest:changed.buffer},keyBytes(),identity,validate),/Untrusted/);
  const artifact=new Uint8Array(good.artifact.slice(0));artifact[0]^=1;
  await assert.rejects(verifySignedQuiz({...good,artifact:artifact.buffer},keyBytes(),identity,validate),/integrity/);
  await assert.rejects(verifySignedQuiz(make(identity,1,{...identity,fictional:true},trust,true),keyBytes(),identity,validate),/entry/);
  await assert.rejects(verifySignedQuiz(make(identity,1,{...identity,fictional:false}),keyBytes(),identity,validate),/schema/);
  await assert.rejects(verifySignedQuiz(make(identity,1,{...identity,quizId:'different',fictional:true}),keyBytes(),identity,validate),/identity/);
});
test('per-catalog checkpoints accept forward progress and refuse policy, quiz, and immutable-version changes',async()=>{
  const first=await verifySignedQuiz(make(),keyBytes(),identity,validate);
  const next={...identity,version:2};
  const result=await verifySignedQuiz(make(next,2),keyBytes(),next,validate,first.checkpoint);
  await assert.rejects(verifySignedQuiz(make(),keyBytes(),identity,validate,result.checkpoint),/rollback/);
  await assert.rejects(verifySignedQuiz(make(next,1),keyBytes(),next,validate,result.checkpoint),/rollback/);
  await assert.rejects(verifySignedQuiz(make(next,2,{...next,fictional:true,extra:true}),keyBytes(),next,validate,result.checkpoint),/immutable/);
  await assert.rejects(verifySignedQuiz(make(next,2),keyBytes(),next,validate,{...result.checkpoint,catalog:'another'}),/checkpoint/);
});


test('signed expiry is required by strict offline policy and checked at the exact boundary',async()=>{
 const expiresAt=1_850_000_000_000;
 const v2=make(identity,1,{...identity,fictional:true},trust,false,{schemaVersion:2,expiresAt});
 const at=(now:number)=>({requireExpiry:true,now:()=>now});
 const check=(input:ReturnType<typeof make>,now:number)=>verifySignedQuiz(input,keyBytes(),identity,validate,undefined,undefined,at(now));
 assert.equal((await check(v2,expiresAt-1)).quiz.version,1);
 await assert.rejects(check(v2,expiresAt),/Signed quiz expired/);
 await assert.rejects(check(v2,expiresAt+1),/Signed quiz expired/);
 await assert.rejects(check(make(),expiresAt-1),/requires an authenticated expiry/);
 await assert.rejects(check(v2,NaN),/Invalid signed quiz clock/);
 for(const invalid of [undefined,0,1.25,'1850000000000']){
  const input=make(identity,1,{...identity,fictional:true},trust,false,{schemaVersion:2,expiresAt:invalid});
  await assert.rejects(check(input,expiresAt-1),/Invalid signed quiz expiry/);
 }
});

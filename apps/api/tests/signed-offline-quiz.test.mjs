import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,sha256} from '../scripts/build-content.mjs';
import {quizPath,quizSchema} from '../src/schemas.mjs';
import {createApi} from '../src/server.mjs';
import {verifySignedQuiz} from '../../app/src/signedQuizVerification.ts';

const json=value=>Buffer.from(JSON.stringify(value));
const parse=bytes=>JSON.parse(bytes.toString('utf8'));
const identity='fixture-offline-quiz';
const fixtureQuiz={
 schemaVersion:1,quizId:identity,version:1,country:'MY',educationLevel:'primary',grade:'year-1',
 subject:'mathematics',language:'en',ageRange:{min:6,max:8},title:'Synthetic arithmetic',mode:'practice',rewardPoints:0,
 questions:[{id:'one',type:'multiple_choice',question:'1 + 1?',options:[{id:'a',text:'2'},{id:'b',text:'3'}],
  correctAnswer:'a',explanation:'One and one make two.'}],
};
const policy={
 schemaVersion:1,policyVersion:1,effectiveFrom:'2000-01-01T00:00:00Z',currency:'POINT',
 rules:{newUser:100,editAvatar:10,likePost:1,askSupportQuestion:1,correctSupportAnswer:1,skipQuiz:5,completeQuiz:0,
  voteToBan:1,minimumBanVotes:5,initialBanHours:2,banDurationMultiplier:2,maxBanHours:128,banVoteExpiryHours:24},
};
const keyId=publicKey=>sha256(publicKey.export({type:'spki',format:'der'}));
const signFixture=(manifestBytes,{privateKey,publicKey})=>json({
 algorithm:'Ed25519',keyId:keyId(publicKey),signature:sign(null,manifestBytes,privateKey).toString('base64'),
});

// Test-only reference reader. Never import into an installed app: production
// must first establish independently provisioned trust, expiry and rollback
// policy, atomic client storage, and verified migration across platforms.
function acceptFixture({manifestBytes,signatureBytes,body,path},trustedKey,previous=null){
 const signature=parse(signatureBytes);
 if(signature?.algorithm!=='Ed25519'||signature.keyId!==keyId(trustedKey)||typeof signature.signature!=='string'||
    !verify(null,manifestBytes,trustedKey,Buffer.from(signature.signature,'base64')))throw Error('Untrusted fixture manifest');
 const manifest=parse(manifestBytes);
 if(manifest?.schemaVersion!==1||manifest.signing!=='Ed25519'||
    !Number.isSafeInteger(manifest.policyVersion)||manifest.policyVersion<1||!Array.isArray(manifest.entries))throw Error('Invalid fixture manifest');
 const candidates=manifest.entries.filter(e=>e?.path===path);
 if(candidates.length!==1)throw Error('Ambiguous or missing signed fixture entry');
 const entry=candidates[0];
 if(entry.kind!=='quiz'||entry.quizId!==identity||!Number.isSafeInteger(entry.version)||entry.version<1||
    entry.bytes!==body.length||entry.sha256!==sha256(body))throw Error('Fixture payload integrity failed');
 const pack=quizSchema.parse(parse(body));
 if('/'+quizPath(pack)!==path||pack.quizId!==entry.quizId||pack.version!==entry.version)throw Error('Fixture payload identity failed');
 if(previous&&(manifest.policyVersion<previous.policyVersion||pack.version<previous.pack.version))throw Error('Fixture rollback rejected');
 if(previous&&pack.version===previous.pack.version&&entry.sha256!==previous.digest)throw Error('Fixture immutable version changed');
 return {policyVersion:manifest.policyVersion,pack,digest:entry.sha256};
}

async function loopback(t,config){
 const server=createApi(config);
 await new Promise((resolve,reject)=>{
  server.once('error',reject);server.listen(0,'127.0.0.1',resolve);
 });
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 });
 return 'http://127.0.0.1:'+server.address().port;
}
async function fetchFixture(base,version){
 const path='/'+quizPath({...fixtureQuiz,version});
 const [manifest,sig,artifact]=await Promise.all([
  fetch(base+'/v1/manifest.json'),fetch(base+'/v1/manifest.sig.json'),fetch(base+path),
 ]);
 assert.equal(manifest.status,200);assert.equal(sig.status,200);assert.equal(artifact.status,200);
 assert.match(manifest.headers.get('cache-control'),/max-age=60, must-revalidate/);
 assert.match(sig.headers.get('cache-control'),/max-age=60, must-revalidate/);
 assert.match(artifact.headers.get('cache-control'),/max-age=31536000, immutable/);
 return {manifestBytes:Buffer.from(await manifest.arrayBuffer()),signatureBytes:Buffer.from(await sig.arrayBuffer()),
  body:Buffer.from(await artifact.arrayBuffer()),path};
}

test('synthetic signed quiz delivery verifies with a pinned key, rejects mutation and rollback, and keeps the prior catalog',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'schoolday-signed-quiz-fixture-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const source=join(directory,'source');
 for(const sub of ['policies','quizzes'])await mkdir(join(source,sub),{recursive:true});
 const quizFile=join(source,'quizzes','fixture.json'),policyFile=join(source,'policies','fixture.json');
 const trusted=generateKeyPairSync('ed25519'),foreign=generateKeyPairSync('ed25519');
 const privateKey=trusted.privateKey.export({type:'pkcs8',format:'pem'});
 const oldOutput=join(directory,'old'),currentOutput=join(directory,'current');
 await writeFile(policyFile,json(policy));
 await writeFile(quizFile,json(fixtureQuiz));
 await build({source,output:oldOutput,privateKey,production:true});
 const oldBase=await loopback(t,{signedContent:true,contentRoot:oldOutput});
 const old=await fetchFixture(oldBase,1);
 const initial=acceptFixture(old,trusted.publicKey);
 assert.equal(initial.pack.version,1);

 await writeFile(policyFile,json({...policy,policyVersion:2}));
 await writeFile(quizFile,json({...fixtureQuiz,version:2}));
 await build({source,output:currentOutput,privateKey,production:true});
 const base=await loopback(t,{signedContent:true,contentRoot:currentOutput});
 const current=await fetchFixture(base,2);
 const cached=acceptFixture(current,trusted.publicKey,initial);
 assert.deepEqual([cached.pack.version,cached.policyVersion],[2,2]);

 // The isolated Web Crypto module interoperates with the actual builder and
 // delivery route, and independently rejects a replay of those valid bytes.
 const transfer=fixture=>({
  manifest:Uint8Array.from(fixture.manifestBytes).buffer,
  signature:Uint8Array.from(fixture.signatureBytes).buffer,
  artifact:Uint8Array.from(fixture.body).buffer,
 });
 const pin=Uint8Array.from(trusted.publicKey.export({type:'spki',format:'der'})).buffer;
 const expected=version=>({
  country:fixtureQuiz.country,educationLevel:fixtureQuiz.educationLevel,grade:fixtureQuiz.grade,
  subject:fixtureQuiz.subject,language:fixtureQuiz.language,quizId:fixtureQuiz.quizId,version,
 });
 const oldWeb=await verifySignedQuiz(transfer(old),pin,expected(1),quizSchema.parse);
 const newWeb=await verifySignedQuiz(transfer(current),pin,expected(2),quizSchema.parse,oldWeb.checkpoint);
 assert.deepEqual(newWeb.quiz,cached.pack);
 await assert.rejects(verifySignedQuiz(transfer(old),pin,expected(1),quizSchema.parse,newWeb.checkpoint),/rollback/);


 assert.throws(()=>acceptFixture({...current,signatureBytes:signFixture(current.manifestBytes,foreign)},trusted.publicKey),/Untrusted fixture manifest/);
 const changedIndex=Buffer.from(current.manifestBytes);changedIndex[changedIndex.length-1]^=1;
 assert.throws(()=>acceptFixture({...current,manifestBytes:changedIndex},trusted.publicKey),/Untrusted fixture manifest/);
 const changedBody=Buffer.from(current.body);changedBody[changedBody.length-1]^=1;
 assert.throws(()=>acceptFixture({...current,body:changedBody},trusted.publicKey),/payload integrity/);
 assert.throws(()=>acceptFixture({...current,body:current.body.subarray(0,-1)},trusted.publicKey),/payload integrity/);
 assert.throws(()=>acceptFixture(old,trusted.publicKey,cached),/rollback/);

 const currentIndex=parse(current.manifestBytes),signedChange=(pack,policyVersion=2)=>{
  const body=json(pack),manifestBytes=json({...currentIndex,policyVersion,entries:currentIndex.entries.map(e=>
   e.path===current.path?{...e,sha256:sha256(body),bytes:body.length}:e)});
  return {...current,body,manifestBytes,signatureBytes:signFixture(manifestBytes,trusted)};
 };
 assert.throws(()=>acceptFixture(signedChange({...cached.pack,title:'Changed bytes of previously accepted revision'}),trusted.publicKey,cached),/immutable version/);
 assert.throws(()=>acceptFixture(signedChange(cached.pack,1),trusted.publicKey,cached),/rollback/);
 assert.throws(()=>acceptFixture(signedChange({...cached.pack,quizId:'different-identity'}),trusted.publicKey),/identity/);
 const invalidPack={...cached.pack,questions:[{...cached.pack.questions[0],correctAnswer:'missing'}]};
 assert.throws(()=>acceptFixture(signedChange(invalidPack),trusted.publicKey),/Invalid answer options/);
 assert.deepEqual(cached,acceptFixture(current,trusted.publicKey,cached));

 await writeFile(quizFile,json(invalidPack));
 await assert.rejects(build({source,output:currentOutput,privateKey,production:true}),/Invalid answer options/);
 const next=await fetchFixture(base,2);
 assert.deepEqual(next,current,'failed build must not replace any bytes of the prior published fixture');

 const gated=await loopback(t,{signedContent:false,contentRoot:currentOutput});
 const health=await fetch(gated+'/v1/health').then(r=>r.json());
 assert.equal(health.capabilities.publicQuizDownloads,false);
 for(const path of ['/v1/manifest.json','/v1/manifest.sig.json',current.path]){
  const denied=await fetch(gated+path);
  assert.equal(denied.status,503);
  assert.equal(denied.headers.get('cache-control'),'no-store');
 }
});

test('expiring quiz fixtures interoperate from the content builder through the local download route',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'schoolday-expiring-quiz-fixture-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const source=join(directory,'source'),output=join(directory,'output');
 for(const sub of ['policies','quizzes'])await mkdir(join(source,sub),{recursive:true});
 await writeFile(join(source,'policies','fixture.json'),json(policy));
 await writeFile(join(source,'quizzes','fixture.json'),json(fixtureQuiz));
 const keys=generateKeyPairSync('ed25519');
 const privateKey=keys.privateKey.export({type:'pkcs8',format:'pem'});
 const pin=Uint8Array.from(keys.publicKey.export({type:'spki',format:'der'})).buffer;
 const expiresAt=Date.now()+3600000;
 const config={source,output,privateKey,fixtureExpiresAt:expiresAt};
 const manifest=await build(config);
 assert.equal(manifest.schemaVersion,2);
 assert.equal(manifest.expiresAt,expiresAt);
 const production={source,output,privateKey,production:true,manifestDeadline:String(expiresAt)};
 assert.deepEqual(await build(production),manifest);
 for(const manifestDeadline of ['',String(Date.now()-1),'1e15','  '+expiresAt,'8640000000000001']){
  await assert.rejects(build({...production,manifestDeadline}),/Invalid manifest deadline/);
 }
 await assert.rejects(build({...production,production:false}),/requires signed production/);
 const base=await loopback(t,{signedContent:true,contentRoot:output});
 const delivered=await fetchFixture(base,1);
 const evidence={
  manifest:Uint8Array.from(delivered.manifestBytes).buffer,
  signature:Uint8Array.from(delivered.signatureBytes).buffer,
  artifact:Uint8Array.from(delivered.body).buffer,
 };
 const read=now=>verifySignedQuiz(evidence,pin,fixtureQuiz,quizSchema.parse,undefined,undefined,{requireExpiry:true,now:()=>now});
 assert.equal((await read(expiresAt-1)).quiz.title,fixtureQuiz.title);
 await assert.rejects(read(expiresAt),/Signed quiz expired/);
 for(const bad of [0,'1900000000000',8_640_000_000_000_001]){
  await assert.rejects(build({...config,fixtureExpiresAt:bad}),/Invalid quiz fixture expiry/);
 }
 await assert.rejects(build({...config,privateKey:undefined}),/require a signing key/);
 await assert.rejects(build({...config,production:true}),/unavailable in production mode/);
 assert.deepEqual(await fetchFixture(base,1),delivered,'invalid build options must not replace the current fixture');
});

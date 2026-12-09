import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeStorage,validateFile,storageRoute} from '../src/storage.mjs';
import {spacesConfig} from '../src/spaces.mjs';
const env={SCHOOLDAY_STORAGE_ENABLED:'true',SPACES_REGION:'sgp1',SPACES_ENDPOINT:'https://sgp1.digitaloceanspaces.com',SPACES_BUCKET:'schoolday-private',SPACES_ACCESS_KEY_ID:'fixture',SPACES_SECRET_ACCESS_KEY:'fixture-secret'};
test('optional storage never crashes the API when migration or config is missing',async()=>{
  let probes=0;
  const options={env,pool:{query:async()=>({rowCount:0})},authEnabled:true,makeSpaces:()=>({probe:async()=>{probes++}}),warn:()=>{}};
  assert.equal((await initializeStorage(options)).reason,'migration');
  assert.equal(probes,0);
  assert.equal((await initializeStorage({...options,env:{}})).available,false);
  assert.throws(()=>spacesConfig({...env,SPACES_ENDPOINT:'https://example.org'}));
});
test('valid configuration probes bucket but does not enable user uploads by default',async()=>{
  let probes=0;
  const result=await initializeStorage({env,authEnabled:true,pool:{query:async()=>({rowCount:1,rows:[{allowed:true}]})},makeSpaces:()=>({probe:async()=>{probes++}})});
  assert.equal(result.available,true);assert.equal(result.uploadsEnabled,false);assert.equal(probes,1);
});
test('file type and name validation rejects executable and mismatched types',()=>{
  const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
  assert.equal(validateFile('image/png','diagram.png',png),true);
  assert.equal(validateFile('image/jpeg','diagram.jpg',png),false);
  assert.equal(validateFile('image/png','../x.png',png),false);
  assert.equal(validateFile('text/html','x.html',Buffer.from('<html>')),false);
  assert.equal(validateFile('application/pdf','doc.pdf',Buffer.from('%PDF-1.7')),true);
});
test('owner lookup and scan state gate every signed download',async()=>{
  const id='11111111-1111-4111-8111-111111111111';
  let signed=0,owner;
  const row={id,object_key:'schoolday/quarantine/'+id,state:'quarantined',scan_status:'pending'};
  const args={req:{method:'GET'},res:{},path:'/v1/storage/files/'+id+'/download',storage:{available:true,spaces:{signedDownload:async()=>{signed++;return 'fixture'}}},user:{id:'owner'},rate:async()=>{},one:async(_db,_sql,params)=>{owner=params[1];return row},send:(_r,status,data)=>({status,data}),fail:(status)=>{throw Object.assign(Error('rejected'),{status})}};
  await assert.rejects(storageRoute(args),e=>e.status===409);
  assert.equal(signed,0);assert.equal(owner,'owner');
  await assert.rejects(storageRoute({...args,one:async()=>null}),e=>e.status===404);
  assert.equal(signed,0);
  row.scan_status='clean';
  assert.equal((await storageRoute(args)).data.expiresIn,60);assert.equal(signed,1);
});

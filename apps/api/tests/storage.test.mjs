import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeStorage,validateFile,storageRoute} from '../src/storage.mjs';
import {spacesConfig} from '../src/spaces.mjs';
import sharp from 'sharp';
import {sanitizeImage} from '../src/image-validation.mjs';
import {createHash} from 'node:crypto';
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
  assert.equal(result.scanMode,'image-validation');assert.equal(result.imageValidationReady,true);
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

test('Sharp re-encodes JPEG and PNG, drops metadata and limits dimensions',async()=>{
 for(const type of ['image/jpeg','image/png']){
  const source=sharp({create:{width:2200,height:20,channels:3,background:'#ffffff'}}).withMetadata();
  const bytes=await (type==='image/jpeg'?source.jpeg():source.png()).toBuffer();
  const marker=Buffer.from('SCHOOLDAY-ORIGINAL-TRAILER');
  const input=Buffer.concat([bytes,marker]);
  const result=await sanitizeImage(input,type);
  const metadata=await sharp(result).metadata();
  assert.equal(metadata.width,2048);
  assert.equal(metadata.format,type==='image/jpeg'?'jpeg':'png');
  assert.equal(metadata.exif,undefined);
  assert.equal(metadata.icc,undefined);
  assert.equal(result.includes(marker),false);
 }
});
test('Sharp rejects forged or damaged images and mismatched format',async()=>{
 await assert.rejects(sanitizeImage(Buffer.from([255,216,255,0]),'image/jpeg'));
 const png=await sharp({create:{width:4,height:4,channels:3,background:'#fff'}}).png().toBuffer();
 await assert.rejects(sanitizeImage(png,'image/jpeg'));
 await assert.rejects(sanitizeImage(png.subarray(0,20),'image/png'));
});
test('storage uploads store only sanitized bytes and leave PDF/ClamAV pending',async()=>{
 const original=await sharp({create:{width:16,height:16,channels:3,background:'#fff'}}).withMetadata().jpeg().toBuffer();
 for(const [type,name,input,mode,expected] of [
  ['image/jpeg','photo.jpg',original,'image-validation','clean'],
  ['image/jpeg','photo.jpg',original,'clamav','pending'],
  ['application/pdf','doc.pdf',Buffer.from('%PDF-1.7'),'image-validation','pending']
 ]){
  let stored,inserted,confirmed=false;
  const req={method:'POST',headers:{'content-type':type,'content-length':String(input.length),'x-schoolday-filename':name},async *[Symbol.asyncIterator](){yield input}};
  const result=await storageRoute({req,res:{},path:'/v1/storage/upload',storage:{available:true,uploadsEnabled:true,scanMode:mode,imageValidationReady:true,spaces:{put:async(_key,bytes)=>{stored=bytes},head:async()=>({size:stored.length})}},user:{id:'owner'},pool:{query:async()=>{confirmed=true;return {rowCount:1}}},transaction:async fn=>fn({query:async(sql,args)=>{if(sql.startsWith('INSERT'))inserted=args}}),rate:async()=>{},one:async()=>({count:0,bytes:0}),send:(_res,status,data)=>({status,data}),fail:status=>{throw Object.assign(Error('rejected'),{status})},clock:()=>1});
  assert.equal(result.status,201);assert.equal(result.data.scanStatus,expected);assert.equal(confirmed,true);
  assert.equal(inserted[5],stored.length);assert.equal(inserted[6],createHash('sha256').update(stored).digest('hex'));assert.equal(inserted[8],expected);
  if(expected==='clean'){assert.equal((await sharp(stored).metadata()).exif,undefined);assert.notDeepEqual(stored,input)}else assert.deepEqual(stored,input);
 }
});
test('invalid image is rejected before database reservation or object upload',async()=>{
 const input=Buffer.from([255,216,255,0]);
 const req={method:'POST',headers:{'content-type':'image/jpeg','content-length':String(input.length),'x-schoolday-filename':'photo.jpg'},async *[Symbol.asyncIterator](){yield input}};
 await assert.rejects(storageRoute({req,res:{},path:'/v1/storage/upload',storage:{available:true,uploadsEnabled:true,scanMode:'image-validation',imageValidationReady:true,spaces:{put:async()=>{assert.fail('unsafe upload')}}},user:{id:'owner'},transaction:async()=>{assert.fail('unsafe reservation')},rate:async()=>{},fail:status=>{throw Object.assign(Error('rejected'),{status})}}),e=>e.status===400);
});

// Exercise real Web Crypto + IndexedDB with synthetic metadata and no API calls.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';
const urlPath='/__joined-metadata-test.html';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 plugins:[{name:'joined-metadata-test',configureServer(v){v.middlewares.use(urlPath,(_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Joined metadata fixture</title>')})}}]});
let browser;
try{
 await server.listen();
 const url=new URL(urlPath,server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 const first=await context.newPage(),second=await context.newPage();
 await context.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort());
 for(const p of [first,second])await p.goto(url.href);
 const output=await first.evaluate(async()=>{
  const store=await import('/src/joinedRoomMetadataStore.ts');
  const contract=await import('/src/joinedRoomMetadata.ts');
  const owner={base:'https://fictional.example.invalid',account:'fictional-owner',sessionExpiry:4102444800000,instance:'document-a'};
  const second={...owner,account:'fictional-second'};
  const freshDocument={...owner,instance:'document-b'};
  const start={wall:200000,mono:1000},end={wall:201000,mono:2000},now=()=>end;
  const wire={schema:1,account:owner.account,scope:'a'.repeat(64),issuedAt:100000,serverTime:100100,expiresAt:175000,
   order:['1'.repeat(64)],upserts:[{revision:'1'.repeat(64),room:{id:'fixture-room',name:'Synthetic hidden room',kind:'class',institutionId:'fixture',institutionName:'Synthetic school',institutionKind:'school',logoKey:null}}],tombstones:[]};
  const key=o=>'joined-room-metadata-v1:'+JSON.stringify([o.base,o.account,o.sessionExpiry]);
  async function raw(o,mutate){
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('schoolday-live');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('local_metadata',mutate?'readwrite':'readonly'),s=tx.objectStore('local_metadata'),r=s.get(key(o));let row;
    r.onsuccess=()=>{row=r.result;if(mutate)mutate(s,row)};
    tx.oncomplete=()=>resolve(row);tx.onabort=()=>reject(tx.error);
   })}finally{db.close()}
  }
  const initial=await store.readJoinedMetadata(owner,now);
  const saved=await store.saveJoinedMetadata(owner,initial,wire,start,end,now);
  const record=await raw(owner);
  const keys=Object.keys(record);
  const visible=contract.visibleJoinedRoomMetadata(owner,(await store.readJoinedMetadata(owner,now)).grant,end);
  const wrongAccount=(await store.readJoinedMetadata(second,now)).grant;
  const wrongDocument=(await store.readJoinedMetadata(freshDocument,now)).grant;
  const rowAfterWrongDocument=await raw(owner);
  // Copying a valid key + ciphertext to another account must not decode.
  await raw(owner,(s,row)=>s.put({...row,key:key(second)}));
  const copied=(await store.readJoinedMetadata(second,now)).grant;
  const copiedRaw=await raw(second);
  await raw(owner,(s,row)=>s.put({...row,key:key(second),ciphertext:undefined}));
  const broken=(await store.readJoinedMetadata(second,now)).grant;
  const brokenRaw=await raw(second);
  // A renewed grant cannot resurrect a scope while its encryption is held open.
  const state=await store.readJoinedMetadata(owner,now);
  const renew={...wire,issuedAt:110000,serverTime:110100,expiresAt:185000,upserts:[]};
  const start2={wall:210000,mono:11000},end2={wall:211000,mono:12000};
  const original=crypto.subtle.encrypt.bind(crypto.subtle);
  let resume,pending;
  await new Promise((started,reject)=>{
   crypto.subtle.encrypt=async(...args)=>{await new Promise(done=>{resume=done;started()});return original(...args)};
   pending=store.saveJoinedMetadata(owner,state,renew,start2,end2,()=>end2);
   pending.catch(reject);
  });
  crypto.subtle.encrypt=original;
  await store.retireJoinedMetadata(owner);
  resume();
  const late=await pending,retiredRaw=await raw(owner);
  const rejected=await store.saveJoinedMetadata(owner,initial,wire,start,end,now);
  // Expiry removes ciphertext and key while preserving a new generation.
  const other={...owner,account:'expiry-fixture'};
  const otherStart=await store.readJoinedMetadata(other,now);
  await store.saveJoinedMetadata(other,otherStart,{...wire,account:other.account},start,end,now);
  const expired=await store.readJoinedMetadata(other,()=>({wall:275000,mono:76000}));
  const expiredRaw=await raw(other);
  const next=await store.saveJoinedMetadata(other,expired,{...wire,account:other.account,issuedAt:200000,serverTime:200100,expiresAt:275000},{wall:300000,mono:101000},{wall:301000,mono:102000},()=>({wall:301000,mono:102000}));
  window.fixtureOwner={...owner,account:'cross-tab-fixture'};
  window.fixtureWire={...wire,account:window.fixtureOwner.account};
  window.fixtureStart=start;window.fixtureEnd=end;
  return {saved:!!saved,visible,secret:record.secret.extractable,iv:record.iv.length,cipher:record.ciphertext instanceof ArrayBuffer,
   recordKeys:keys,plaintext:JSON.stringify(record).includes('Synthetic hidden room'),wrongAccount,wrongDocument,
   sameGeneration:rowAfterWrongDocument.generation===record.generation,copied,copiedKeys:Object.keys(copiedRaw),broken,brokenKeys:Object.keys(brokenRaw),
   late,rejected,retired:retiredRaw.retired,retiredKeys:Object.keys(retiredRaw),expired:expired.grant,expiredKeys:Object.keys(expiredRaw),reacquired:!!next};
 });
 assert.equal(output.saved,true);assert.equal(output.visible[0].name,'Synthetic hidden room');
 assert.equal(output.secret,false);assert.equal(output.iv,12);assert.equal(output.cipher,true);assert.equal(output.plaintext,false);
 assert.equal(output.wrongAccount,null);assert.equal(output.wrongDocument,null);assert.equal(output.sameGeneration,true);
 assert.equal(output.copied,null);assert.deepEqual(output.copiedKeys.sort(),['generation','key']);
 assert.equal(output.broken,null);assert.deepEqual(output.brokenKeys.sort(),['generation','key']);
 assert.equal(output.late,null);assert.equal(output.rejected,null);assert.equal(output.retired,true);
 assert.deepEqual(output.retiredKeys.sort(),['generation','key','retired']);
 assert.equal(output.expired,null);assert.deepEqual(output.expiredKeys.sort(),['generation','key']);assert.equal(output.reacquired,true);
 const fixture=await first.evaluate(()=>({owner:window.fixtureOwner,wire:window.fixtureWire,start:window.fixtureStart,end:window.fixtureEnd}));
 // A second document's retirement signal is a hint; no restricted data crosses
 // the broadcast channel. The original document must recheck the durable row.
 await first.evaluate(async({owner,wire,start,end})=>{
  const store=await import('/src/joinedRoomMetadataStore.ts'),signals=await import('/src/liveStorageCoordination.ts');
  const state=await store.readJoinedMetadata(owner,()=>end);
  await store.saveJoinedMetadata(owner,state,wire,start,end,()=>end);
  window.retiredSignal=new Promise(resolve=>{const stop=signals.watchLiveStorage(kind=>{if(kind==='joined-metadata'){stop();resolve(kind)}})});
 },fixture);
 await second.evaluate(async owner=>(await import('/src/joinedRoomMetadataStore.ts')).retireJoinedMetadata({...owner,instance:'document-b'}),fixture.owner);
 assert.equal(await first.evaluate(()=>window.retiredSignal),'joined-metadata');
 const state=await first.evaluate(async({owner,end})=>(await import('/src/joinedRoomMetadataStore.ts')).readJoinedMetadata(owner,()=>end),fixture);
 assert.equal(state.grant,null);assert.equal(state.retired,true);
 console.log('Joined metadata: encrypted IndexedDB, copied-record rejection, session isolation, expiry, late writer rejection, and cross-tab retirement passed.');
}finally{await browser?.close();await server.close()}

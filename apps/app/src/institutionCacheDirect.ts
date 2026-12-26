import {prepareLiveStoreDirect} from './liveStoreDirect';
import {LIVE_SCHEMA_VERSION} from './liveSchema';
import {projectInstitutionPack,type Cached,type CatalogueRevision,type CatalogueCommit} from './institutionCacheTypes';
async function open():Promise<IDBDatabase>{
 await prepareLiveStoreDirect();
 return new Promise((resolve,reject)=>{const r=indexedDB.open('schoolday-live',LIVE_SCHEMA_VERSION);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Local catalogue unavailable'))});
}
function projected(row:unknown):Cached|null{
 if(!row||typeof row!=='object')return null;
 const r=row as Cached;
 const pack=projectInstitutionPack(r.pack);
 if(!pack||!Number.isSafeInteger(r.checkedAt)||r.checkedAt<0||r.commitId!==undefined&&(typeof r.commitId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(r.commitId)))return null;
 return {pack,checkedAt:r.checkedAt,...(r.commitId===undefined?{}:{commitId:r.commitId})};
}
// Compare key sets only: never stringify untrusted fields or follow cycles.
function cleanRow(raw:any,key:string,value:Cached):boolean{
 const exact=(a:any,b:any)=>Object.keys(a).length===Object.keys(b).length&&Object.keys(b).every(k=>Object.hasOwn(a,k));
 return raw.key===key&&exact(raw,{key,...value})&&exact(raw.pack,value.pack)&&value.pack.institutions.every((r,i)=>exact(raw.pack.institutions[i],r));
}
export async function readInstitutionCache(base:string):Promise<Cached|null>{
 const connection=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=connection.transaction('public_content_cache','readwrite');
  const store=tx.objectStore('public_content_cache'),key='institutions-MY:'+base;
  let result:Cached|null=null;
  tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(tx.error??Error('Directory cache unavailable'));
  const read=store.get(key);
  read.onsuccess=()=>{
   const raw=read.result;result=projected(raw);
   if(result){if(!cleanRow(raw,key,result))store.put({key,...result})}
   else if(raw!==undefined)store.delete(key);
  };
 })}finally{connection.close()}
}
export async function writeInstitutionCache(base:string,value:Cached,observed:CatalogueRevision|null):Promise<CatalogueCommit>{
 const clean=projected(value);if(!clean)throw Error('Invalid directory cache');
 const commitId=crypto.randomUUID();
 const connection=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=connection.transaction('public_content_cache','readwrite');
  const store=tx.objectStore('public_content_cache'),key='institutions-MY:'+base;
  let result:CatalogueCommit;
  tx.oncomplete=()=>resolve(result);
  tx.onerror=tx.onabort=()=>reject(tx.error??Error('Directory cache unavailable'));
  const read=store.get(key);
  read.onsuccess=()=>{
   const row=read.result;
   const current=projected(row);
   // The server versions are opaque hashes, not orderable numbers. Compare
   // the exact revision observed before the request in this write transaction.
   // Older records have no commit ID; the first verified write upgrades them.
   const stale=current?(observed?.version!==current.pack.version||observed.checkedAt!==current.checkedAt||
    observed.commitId!==current.commitId):observed!==null;
   const downgrade=current&&current.pack.coverage!=='featured-only'&&clean.pack.coverage==='featured-only';
   const promotion=current?.pack.coverage==='featured-only'&&clean.pack.coverage!=='featured-only';
   if(current&&(downgrade||(stale&&!promotion))){
    if(!cleanRow(row,key,current))store.put({key,...current});
    result={value:current,committed:false};
    return;
   }
   if(!current&&stale){tx.abort();return}
   // Freshness tracks the current device clock, even after correction. The
   // commit ID distinguishes two writes with the same version and timestamp.
   const accepted={...clean,commitId};
   result={value:accepted,committed:current?.pack.version!==accepted.pack.version};
   store.put({key,...accepted});
  };
 })}finally{connection.close()}
}

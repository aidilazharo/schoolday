import {prepareLiveStoreDirect} from './liveStoreDirect';
import {LIVE_SCHEMA_VERSION} from './liveSchema';
import {validInstitutionPack,type Cached,type CatalogueRevision,type CatalogueCommit} from './institutionCacheTypes';
async function open():Promise<IDBDatabase>{
 await prepareLiveStoreDirect();
 return new Promise((resolve,reject)=>{const r=indexedDB.open('schoolday-live',LIVE_SCHEMA_VERSION);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Local catalogue unavailable'))});
}
async function tx<T>(mode:IDBTransactionMode,work:(s:IDBObjectStore)=>IDBRequest):Promise<T>{
 const db=await open();
 try{return await new Promise<T>((resolve,reject)=>{const t=db.transaction('public_content_cache',mode);let r:IDBRequest;t.oncomplete=()=>resolve(r.result as T);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);r=work(t.objectStore('public_content_cache'))})}finally{db.close()}
}
export async function readInstitutionCache(base:string):Promise<Cached|null>{
 const r=await tx<Cached|undefined>('readonly',s=>s.get('institutions-MY:'+base));
 return r&&validInstitutionPack(r.pack)&&Number.isSafeInteger(r.checkedAt)?r:null;
}
export async function writeInstitutionCache(base:string,value:Cached,observed:CatalogueRevision|null):Promise<CatalogueCommit>{
 if(!validInstitutionPack(value.pack)||!Number.isSafeInteger(value.checkedAt))throw Error('Invalid directory cache');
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
   const row=read.result as Cached|undefined;
   const current=row&&validInstitutionPack(row.pack)&&Number.isSafeInteger(row.checkedAt)
    ?{pack:row.pack,checkedAt:row.checkedAt,commitId:row.commitId}:null;
   // The server versions are opaque hashes, not orderable numbers. Compare
   // the exact revision observed before the request in this write transaction.
   // Older records have no commit ID; the first verified write upgrades them.
   const stale=current?(observed?.version!==current.pack.version||observed.checkedAt!==current.checkedAt||
    observed.commitId!==current.commitId):observed!==null;
   const downgrade=current&&current.pack.coverage!=='featured-only'&&value.pack.coverage==='featured-only';
   const promotion=current?.pack.coverage==='featured-only'&&value.pack.coverage!=='featured-only';
   if(current&&(downgrade||(stale&&!promotion))){
    result={value:current,committed:false};
    return;
   }
   if(!current&&stale){tx.abort();return}
   // Freshness tracks the current device clock, even after correction. The
   // commit ID distinguishes two writes with the same version and timestamp.
   const accepted={...value,commitId};
   result={value:accepted,committed:current?.pack.version!==accepted.pack.version};
   store.put({key,...accepted});
  };
 })}finally{connection.close()}
}

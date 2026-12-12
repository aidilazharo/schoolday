import {prepareLiveStoreDirect} from './liveStoreDirect';
import {LIVE_SCHEMA_VERSION} from './liveSchema';
import {validInstitutionPack,type Cached} from './institutionCacheTypes';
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
export async function writeInstitutionCache(base:string,value:Cached):Promise<void>{
 if(!validInstitutionPack(value.pack)||!Number.isSafeInteger(value.checkedAt))throw Error('Invalid directory cache');
 await tx('readwrite',s=>s.put({key:'institutions-MY:'+base,...value}));
}

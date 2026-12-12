import {prepareLiveStore} from './liveStore';
import {LIVE_SCHEMA_VERSION} from './liveSchema';
export const INSTITUTION_REFRESH_MS=24*60*60*1000;
export type PublicInstitution={id:string;name:string;kind:string;level:string;featured:boolean;state?:string;code?:string;canonicalName?:string};
export type InstitutionPack={schemaVersion:1;country:'MY';version:string;coverage:string;institutions:PublicInstitution[]};
type Cached={pack:InstitutionPack;checkedAt:number};
export function validInstitutionPack(v:unknown):v is InstitutionPack{
 if(!v||typeof v!=='object')return false;
 const p=v as InstitutionPack;
 if(p.schemaVersion!==1||p.country!=='MY'||typeof p.version!=='string'||!/^[a-f0-9]{16}$/.test(p.version)||!['featured-only','bundled-snapshot','imported-snapshot'].includes(p.coverage)||!Array.isArray(p.institutions)||!p.institutions.length||p.institutions.length>31000)return false;
 const seen=new Set<string>();
 for(const r of p.institutions){
  if(!r||typeof r.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(r.id)||seen.has(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>160||!['school','university','college','kindergarten'].includes(r.kind)||!['primary','secondary','higher','preschool','other'].includes(r.level)||typeof r.featured!=='boolean'||[r.state,r.code,r.canonicalName].some(x=>x!==undefined&&typeof x!=='string'))return false;
  seen.add(r.id);
 }
 return true;
}
async function open():Promise<IDBDatabase>{
 await prepareLiveStore();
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

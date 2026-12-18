import {LIVE_SCHEMA_VERSION} from './liveSchema';
import {prepareLiveStoreDirect} from './liveStoreDirect';
import {notifyLiveStorage} from './liveStorageCoordination';
export type JoinQueueScope={base:string;account:string;token:string};
const institutionId=/^[a-zA-Z0-9_-]{1,100}$/;
const maxRequests=100;

function validIds(value:unknown):string[]{
 if(!Array.isArray(value))return [];
 return Array.from(new Set(value.filter((id):id is string=>typeof id==='string'&&institutionId.test(id)))).slice(0,maxRequests);
}

async function legacyQueue(scope:JoinQueueScope):Promise<{key:string;raw:string;ids:string[]}|undefined>{
 // The old web cookie marker was identical for every account. Never send or
 // claim unscoped requests from that key for whoever happens to be signed in.
 if(!scope.token||scope.token==='cookie')return;
 try{
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scope.token));
  const key='schoolday.group-joins.'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  const raw=localStorage.getItem(key);
  if(raw!==null)return {key,raw,ids:validIds(JSON.parse(raw))};
 }catch{/* A damaged legacy entry is not valid pending work. */}
}

async function open():Promise<IDBDatabase>{
 await prepareLiveStoreDirect();
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('schoolday-live',LIVE_SCHEMA_VERSION);
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>reject(Error('Close other Schoolday tabs and try again.'));
  request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();resolve(db)};
 });
}

type Edit=(ids:string[])=>string[];
async function change(scope:JoinQueueScope,edit?:Edit,clear=false):Promise<string[]>{
 if(!scope.base||!scope.account)throw Error('Sign in to save group requests.');
 const key='group-joins-v2:'+JSON.stringify([scope.base,scope.account]);
 const legacy=await legacyQueue(scope);
 const db=await open();
 try{
  const result=await new Promise<{ids:string[];changed:boolean}>((resolve,reject)=>{
   // IndexedDB serializes reads and updates of this store across tabs. Never
   // use an array read outside the transaction as the basis for a replacement.
   const tx=db.transaction('local_metadata',edit||clear||legacy?'readwrite':'readonly');
   const store=tx.objectStore('local_metadata');
   let ids:string[]=[];let changed=false;let failure:unknown;
   tx.oncomplete=()=>resolve({ids,changed});
   tx.onabort=tx.onerror=()=>reject(failure??tx.error??Error('Group requests unavailable'));
   const request=store.get(key);
   request.onsuccess=()=>{
    try{
     const saved=request.result as {ids?:unknown}|undefined;
     const current=saved?validIds(saved.ids):legacy?.ids??[];
     ids=clear?[]:edit?edit(current):current;
     changed=clear||ids!==current||(!saved&&!!legacy);
     if(changed)store.put({key,ids});
    }catch(error){failure=error;tx.abort();}
   };
  });
  // Remove a proven legacy entry only after the transaction commits and only
  // if the exact source value is still present.
  if(legacy)try{if(localStorage.getItem(legacy.key)===legacy.raw)localStorage.removeItem(legacy.key)}catch{}
  if(result.changed)notifyLiveStorage('join-queue');
  return result.ids;
 }finally{db.close();}
}

export function readGroupJoinQueue(scope:JoinQueueScope):Promise<string[]>{return change(scope)}
export function enqueueGroupJoin(scope:JoinQueueScope,id:string):Promise<string[]>{
 if(!institutionId.test(id))return Promise.reject(Error('Invalid institution'));
 return change(scope,ids=>{
  if(ids.includes(id))return ids;
  if(ids.length>=maxRequests)throw Error('Group request limit');
  return [...ids,id];
 });
}
export function removeGroupJoin(scope:JoinQueueScope,id:string):Promise<string[]>{
 return change(scope,ids=>ids.includes(id)?ids.filter(row=>row!==id):ids);
}
export function clearGroupJoinQueue(scope:JoinQueueScope):Promise<string[]>{return change(scope,undefined,true)}

// Requests are idempotent on the server. Browsers with Web Locks avoid
// unnecessary duplicate network requests; those without still have atomic
// local writes and idempotent delivery. A closed tab releases its lock.
export async function withGroupJoinDelivery(scope:JoinQueueScope,work:()=>Promise<void>):Promise<void>{
 if(!navigator.locks?.request)return work();
 let started=false;
 try{
  await navigator.locks.request('schoolday-group-join-delivery:'+JSON.stringify([scope.base,scope.account]),{ifAvailable:true},async lock=>{
   if(!lock)return;
   started=true;
   await work();
  });
 }catch(error){
  if(started)throw error;
  await work();
 }
}

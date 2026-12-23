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
type Snapshot={key:string;revision?:string;reset?:string;ids?:unknown;secret?:CryptoKey;iv?:Uint8Array<ArrayBuffer>;ciphertext?:ArrayBuffer};

function snapshot(db:IDBDatabase,key:string):Promise<Snapshot|undefined>{
 return new Promise((resolve,reject)=>{
  const request=db.transaction('local_metadata').objectStore('local_metadata').get(key);
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
}

// Web Crypto awaits can close an IndexedDB transaction. Compare the revision
// and replace atomically after encryption, including on browsers without locks.
function commit(db:IDBDatabase,before:Snapshot|undefined,next:Snapshot):Promise<boolean>{
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('local_metadata','readwrite');
  const store=tx.objectStore('local_metadata');
  const request=store.get(next.key);
  let matched=false;
  request.onsuccess=()=>{
   const current:Snapshot|undefined=request.result;
   matched=current?.revision===before?.revision && (!!current===!!before)
    && (current?.revision!==undefined || JSON.stringify(current?.ids)===JSON.stringify(before?.ids));
   if(matched)store.put(next);
  };
  tx.oncomplete=()=>resolve(matched);
  tx.onabort=()=>reject(tx.error??Error('Group requests unavailable'));
 });
}

async function decode(saved:Snapshot):Promise<string[]>{
 if(saved.revision===undefined)return validIds(saved.ids);
 if(!saved.secret&&!saved.iv&&!saved.ciphertext)return [];
 if(!saved.secret||!saved.iv||!saved.ciphertext)throw Error('Incomplete group request record');
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:saved.iv,
  additionalData:new TextEncoder().encode(saved.key)},saved.secret,saved.ciphertext);
 return validIds(JSON.parse(new TextDecoder().decode(bytes)));
}

async function change(scope:JoinQueueScope,edit?:Edit,clear=false):Promise<string[]>{
 if(!scope.base||!scope.account)throw Error('Sign in to save group requests.');
 const key='group-joins-v2:'+JSON.stringify([scope.base,scope.account]);
 const db=await open();
 try{
  let saved=await snapshot(db,key);
  const reset=saved?.reset;
  const legacy=await legacyQueue(scope);
  for(let attempt=0;attempt<32;attempt++){
   const current=clear?[]:saved?await decode(saved):legacy?.ids??[];
   const ids=edit?edit(current):current;
   const changed=clear||ids!==current||(saved?saved.revision===undefined:!!legacy);
   if(changed){
    const revision=crypto.randomUUID();
    // A reset marker prevents a delayed writer from restoring retired work.
    const next:Snapshot={key,revision,reset:clear?revision:reset};
    if(ids.length){
     const secret=saved?.secret??await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
     const iv=crypto.getRandomValues(new Uint8Array(12));
     const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,
      additionalData:new TextEncoder().encode(key)},secret,new TextEncoder().encode(JSON.stringify(ids)));
     Object.assign(next,{secret,iv,ciphertext});
    }
    if(!await commit(db,saved,next)){
     saved=await snapshot(db,key);
     if(saved?.reset!==reset)throw Error('Group requests reset');
     continue;
    }
   }
   if(legacy)try{if(localStorage.getItem(legacy.key)===legacy.raw)localStorage.removeItem(legacy.key)}catch{}
   if(changed)notifyLiveStorage('join-queue');
   return ids;
  }
  throw Error('Group requests busy. Try again.');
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

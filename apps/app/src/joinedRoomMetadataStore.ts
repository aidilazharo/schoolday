import {LIVE_SCHEMA_VERSION} from './liveSchema';
import {prepareLiveStoreDirect} from './liveStoreDirect';
import {notifyLiveStorage} from './liveStorageCoordination';
import {applyJoinedRoomGrant,isJoinedMetadataGrantUsable,restoreJoinedMetadataGrant,type JoinedMetadataOwner,type JoinedMetadataClock,type JoinedMetadataGrant} from './joinedRoomMetadata';
export type JoinedMetadataState=Readonly<{generation:string|null;retired:boolean;grant:JoinedMetadataGrant|null}>;
type Row={key:string;generation:string;instance?:string;deadlineWall?:number;retired?:true;secret?:CryptoKey;iv?:Uint8Array<ArrayBuffer>;ciphertext?:ArrayBuffer};
export const joinedMetadataClock=():JoinedMetadataClock=>({wall:Date.now(),mono:performance.now()});
function keyOf(owner:JoinedMetadataOwner){
 if(!owner.base||!owner.account||owner.account.length>160||!Number.isSafeInteger(owner.sessionExpiry)||owner.sessionExpiry<=0||!owner.instance)throw Error('Sign in to access joined-room metadata');
 return 'joined-room-metadata-v1:'+JSON.stringify([owner.base,owner.account,owner.sessionExpiry]);
}
async function open():Promise<IDBDatabase>{
 await prepareLiveStoreDirect();
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open('schoolday-live',LIVE_SCHEMA_VERSION);
  r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Close other Schoolday tabs and try again.'));
  r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>db.close();resolve(db)};
 });
}
function get(db:IDBDatabase,key:string):Promise<Row|undefined>{
 return new Promise((resolve,reject)=>{
  const r=db.transaction('local_metadata').objectStore('local_metadata').get(key);
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
}
function compareAndSet(db:IDBDatabase,key:string,expected:string|null,next:Row,allowRetired=false):Promise<boolean>{
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('local_metadata','readwrite'),store=tx.objectStore('local_metadata'),r=store.get(key);
  let matched=false;
  r.onsuccess=()=>{
   const current:Row|undefined=r.result;
   matched=(current?.generation??null)===expected&&(allowRetired||current?.retired!==true);
   if(matched)store.put(next);
  };
  tx.oncomplete=()=>resolve(matched);tx.onabort=()=>reject(tx.error??Error('Joined-room metadata unavailable'));
 });
}
function blank(key:string,retired=false):Row{return {key,generation:crypto.randomUUID(),...(retired?{retired:true}:{})}}
const empty=(row?:Row):JoinedMetadataState=>Object.freeze({generation:row?.generation??null,retired:row?.retired===true,grant:null});
const aad=(row:Row)=>new TextEncoder().encode(JSON.stringify([row.key,row.generation,row.instance,row.deadlineWall]));
async function decode(owner:JoinedMetadataOwner,row:Row){
 if(row.instance!==owner.instance||!row.secret||row.secret.extractable||!row.iv||row.iv.length!==12||!row.ciphertext||row.ciphertext.byteLength>262144)throw Error('Invalid joined metadata record');
 const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:aad(row)},row.secret,row.ciphertext);
 return restoreJoinedMetadataGrant(owner,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(clear)));
}
// Read only this document's authorized grant. A cold restart can never
// display persisted metadata without a new authenticated request. Clearing a
// stale record uses its generation so it cannot erase a newer tab's grant.
export async function readJoinedMetadata(owner:JoinedMetadataOwner,clock=joinedMetadataClock):Promise<JoinedMetadataState>{
 const key=keyOf(owner),db=await open();
 try{
  const row=await get(db,key);
  if(!row)return empty();
  const hasPayload=Object.hasOwn(row,'secret')||Object.hasOwn(row,'ciphertext')||Object.hasOwn(row,'iv')||Object.hasOwn(row,'instance')||Object.hasOwn(row,'deadlineWall');
  if(!hasPayload)return empty(row);
  if(row.retired||typeof row.instance!=='string'||typeof row.deadlineWall!=='number'||!Number.isSafeInteger(row.deadlineWall)
    ||!row.secret||row.secret.extractable!==false||!(row.iv instanceof Uint8Array)||row.iv.length!==12
    ||!(row.ciphertext instanceof ArrayBuffer)||row.ciphertext.byteLength>262144){
   const next=blank(key,row.retired===true);
   if(await compareAndSet(db,key,row.generation,next,true)){notifyLiveStorage('joined-metadata');return empty(next)}
   return empty(await get(db,key));
  }
  if(row.instance===owner.instance){
   let grant:JoinedMetadataGrant|null=null;
   try{grant=await decode(owner,row)}catch{/* Invalid/copy/tampered records are purged. */}
   if(isJoinedMetadataGrantUsable(owner,grant,clock())){
    const current=await get(db,key);
    if(current?.generation===row.generation&&!current.retired&&isJoinedMetadataGrantUsable(owner,grant,clock()))return Object.freeze({generation:row.generation,retired:false,grant});
    return empty(current);
   }
  }else if(typeof row.deadlineWall==='number'&&Number.isSafeInteger(row.deadlineWall)&&clock().wall<row.deadlineWall){
   // A different document cannot display this grant, but need not destroy
   // another live tab's ciphertext before it expires. A fresh response replaces it.
   return empty(row);
  }
  const next=blank(key);
  if(await compareAndSet(db,key,row.generation,next)){notifyLiveStorage('joined-metadata');return empty(next)}
  return empty(await get(db,key));
 }finally{db.close()}
}
// The caller captures the state before the authenticated HTTP request. Do not
// replay a late response over a revocation, clear, or newer tab write.
export async function saveJoinedMetadata(owner:JoinedMetadataOwner,state:JoinedMetadataState,value:unknown,start:JoinedMetadataClock,end:JoinedMetadataClock,clock=joinedMetadataClock):Promise<JoinedMetadataState|null>{
 if(state.retired)return null;
 const grant=applyJoinedRoomGrant(owner,state.grant,value,start,end);
 const key=keyOf(owner),db=await open();
 try{
  const current=await get(db,key);
  if((current?.generation??null)!==state.generation||current?.retired)return null;
  const next:Row={key,generation:crypto.randomUUID(),instance:owner.instance,deadlineWall:grant.deadlineWall};
  const secret=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=new TextEncoder().encode(JSON.stringify(grant));
  if(payload.byteLength>262128)throw Error('Joined metadata exceeds storage limit');
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(next)},secret,payload);
  Object.assign(next,{secret,iv,ciphertext});
  if(!isJoinedMetadataGrantUsable(owner,grant,clock())||!await compareAndSet(db,key,state.generation,next))return null;
  if(!isJoinedMetadataGrantUsable(owner,grant,clock())){
   if(await compareAndSet(db,key,next.generation,blank(key)))notifyLiveStorage('joined-metadata');return null;
  }
  notifyLiveStorage('joined-metadata');return Object.freeze({generation:next.generation,retired:false,grant});
 }finally{db.close()}
}
// Conditional expiry/revalidation purge, permitting a later fresh request.
export async function clearJoinedMetadata(owner:JoinedMetadataOwner,generation:string|null):Promise<boolean>{
 const key=keyOf(owner),db=await open();
 try{const cleared=await compareAndSet(db,key,generation,blank(key));if(cleared)notifyLiveStorage('joined-metadata');return cleared}finally{db.close()}
}
// Logout or known session/account revocation permanently retires the local
// session scope. The tombstone contains no key, encrypted data or room IDs.
export async function retireJoinedMetadata(owner:JoinedMetadataOwner):Promise<void>{
 const key=keyOf(owner),db=await open();
 try{
  for(let attempt=0;attempt<32;attempt++){
   const row=await get(db,key);
   if(row?.retired)return;
   if(await compareAndSet(db,key,row?.generation??null,blank(key,true))){notifyLiveStorage('joined-metadata');return}
  }
  throw Error('Joined metadata retirement busy');
 }finally{db.close()}
}

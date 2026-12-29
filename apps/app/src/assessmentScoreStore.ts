import {LIVE_SCHEMA_VERSION} from './liveSchema';
import {prepareLiveStoreDirect} from './liveStoreDirect';

export type AssessmentScope={base:string;account:string;expiresAt:number};
type Scores=Record<string,number>;
type RecordRow={key:string;revision:string;retired?:true;secret?:CryptoKey;iv?:Uint8Array<ArrayBuffer>;ciphertext?:ArrayBuffer};
const limit=256;
const label=/^[0-9]{1,2}:[^\u0000-\u001f\u007f]{1,100}$/u;
function valid(value:unknown):Scores {
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid assessment scores');
 const entries=Object.entries(value);
 if(entries.length>limit||entries.some(([k,v])=>!label.test(k)||typeof v!=='number'||!Number.isInteger(v)||v<0||v>100))throw Error('Invalid assessment scores');
 return Object.fromEntries(entries) as Scores;
}
function identity(scope:AssessmentScope){
 if(!scope.base||!scope.account||scope.account.length>160||!Number.isSafeInteger(scope.expiresAt)||scope.expiresAt<=0)throw Error('Sign in to save assessment scores');
 return 'assessment-scores-v3:'+JSON.stringify([scope.base,scope.account,scope.expiresAt]);
}
// An old token digest is not proof of account ownership. Never return these
// bytes to a learner. Account-v2 records remain separately addressable.
const orphan=/^schoolday\.assessment\.[a-f0-9]{64}$/;
const owned='schoolday.assessment.account.v2:';
const archive='assessment-legacy-v1:';
async function unseal(row:RecordRow){
 if(!row.secret||row.secret.extractable||!row.iv||row.iv.length!==12||!row.ciphertext)throw Error('Legacy scores unavailable');
 return crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(row.key)},row.secret,row.ciphertext);
}
async function protect(db:IDBDatabase,name:string){
 const raw=localStorage.getItem(name);
 if(raw===null)return;
 const key=archive+name;
 const old=await snapshot(db,key);
 if(!old){
  const secret=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(key)},secret,new TextEncoder().encode(JSON.stringify(raw)));
  await commit(db,undefined,{key,revision:crypto.randomUUID(),secret,iv,ciphertext});
 }
 // Re-read committed bytes, including after a competing tab won the CAS.
 const saved=await snapshot(db,key);
 if(!saved||JSON.parse(new TextDecoder().decode(await unseal(saved)))!==raw)throw Error('Conflicting legacy scores');
 if(localStorage.getItem(name)===raw)localStorage.removeItem(name);
}
export async function protectLegacyAssessments(){
 const db=await open();
 try{
  const names=Object.keys(localStorage).filter(k=>orphan.test(k)||k.startsWith(owned));
  let failed=false;
  for(const name of names)try{await protect(db,name)}catch{failed=true}
  if(failed)throw Error('Could not protect all legacy scores');
 }finally{db.close()}
}
export async function removeUnassignedAssessments(){
 await protectLegacyAssessments();
 const db=await open();
 try{
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction('local_metadata','readwrite');
   const cursor=tx.objectStore('local_metadata').openCursor();
   cursor.onsuccess=()=>{
    const c=cursor.result;
    if(!c)return;
    if(typeof c.key==='string'&&c.key.startsWith(archive)&&orphan.test(c.key.slice(archive.length)))c.delete();
    c.continue();
   };
   tx.oncomplete=()=>resolve();
   tx.onabort=()=>reject(tx.error);
  });
 }finally{db.close()}
}
async function ownedLegacy(db:IDBDatabase,scope:AssessmentScope){
 const name=owned+encodeURIComponent(scope.account);
 await protect(db,name);
 const row=await snapshot(db,archive+name);
 if(!row)return;
 const raw=JSON.parse(new TextDecoder().decode(await unseal(row)));
 return {row,scores:valid(JSON.parse(raw))};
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
function snapshot(db:IDBDatabase,key:string):Promise<RecordRow|undefined>{
 return new Promise((resolve,reject)=>{
  const req=db.transaction('local_metadata').objectStore('local_metadata').get(key);
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
}
function commit(db:IDBDatabase,before:RecordRow|undefined,next:RecordRow,legacy?:RecordRow,expiresAt?:number):Promise<boolean>{
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('local_metadata','readwrite'),store=tx.objectStore('local_metadata');
  const req=store.get(next.key);let matched=false;
  req.onsuccess=()=>{
   const current:RecordRow|undefined=req.result;
   matched=!!current===!!before&&current?.revision===before?.revision;
   if(expiresAt!==undefined&&expiresAt<=Date.now()){tx.abort();return}
   if(!matched)return;
   if(!legacy){store.put(next);return}
   const source=store.get(legacy.key);
   source.onsuccess=()=>{
    if(expiresAt!==undefined&&expiresAt<=Date.now()){tx.abort();return}
    matched=source.result?.revision===legacy.revision;
    if(matched){store.put(next);store.delete(legacy.key)}
   };
  };
  tx.oncomplete=()=>resolve(matched);
  tx.onabort=()=>reject(tx.error??Error('Assessment scores unavailable'));
 });
}
async function decode(row:RecordRow):Promise<Scores>{
 if(row.retired)throw Error('Assessment session retired');
 if(!row.secret||row.secret.extractable||!row.iv||row.iv.length!==12||!row.ciphertext||row.ciphertext.byteLength>65536)throw Error('Invalid assessment record');
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(row.key)},row.secret,row.ciphertext);
 return valid(JSON.parse(new TextDecoder().decode(bytes)));
}
async function change(scope:AssessmentScope,edit?:(scores:Scores)=>Scores,clear=false):Promise<Scores>{
 const key=identity(scope);
 if(!clear&&scope.expiresAt<=Date.now())throw Error('Assessment session expired');

 const db=await open();
 try{
  let before=await snapshot(db,key);
  if(clear)await protect(db,owned+encodeURIComponent(scope.account)).catch(()=>{});
  for(let attempt=0;attempt<32;attempt++){
   if(before?.retired){if(clear)return {};throw Error('Assessment session retired')}
   if(!clear&&scope.expiresAt<=Date.now())throw Error('Assessment session expired');
   const legacy=clear||before?undefined:await ownedLegacy(db,scope);
   const current=clear?{}:before?await decode(before):legacy?.scores??{};
   if(!clear&&scope.expiresAt<=Date.now())throw Error('Assessment session expired');
   const nextScores=edit?valid(edit(current)):current;
   if(!clear&&!edit&&(before||!legacy)){
    // A different tab can retire or replace the generation while Web Crypto
    // is awaiting decryption. Never return data from that superseded snapshot.
    const latest=await snapshot(db,key);
    if(latest?.revision!==before?.revision){before=latest;continue}
    if(scope.expiresAt<=Date.now())throw Error('Assessment session expired');
    return nextScores;
   }
   const next:RecordRow={key,revision:crypto.randomUUID()};
   if(clear)next.retired=true;
   else{
    const secret=before?.secret??await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(key)},secret,new TextEncoder().encode(JSON.stringify(nextScores)));
    if(ciphertext.byteLength>65536)throw Error('Assessment record too large');
    Object.assign(next,{secret,iv,ciphertext});
    if(scope.expiresAt<=Date.now())throw Error('Assessment session expired');
   }
   if(await commit(db,before,next,legacy?.row,clear?undefined:scope.expiresAt)){
    return nextScores;
   }
   before=await snapshot(db,key);
  }
  throw Error('Assessment scores busy. Try again.');
 }finally{db.close()}
}
export const readAssessmentScores=(scope:AssessmentScope)=>change(scope);
export const saveAssessmentScore=(scope:AssessmentScope,key:string,score:number)=>change(scope,old=>({...old,[key]:score}));
export const clearAssessmentScores=(scope:AssessmentScope)=>change(scope,undefined,true);

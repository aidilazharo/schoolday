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
function getLegacy(scope:AssessmentScope):{key:string;raw:string;scores:Scores}|undefined {
 // Never claim the old shared cookie-token namespace.
 const key='schoolday.assessment.account.v2:'+encodeURIComponent(scope.account);
 try{
  const raw=localStorage.getItem(key);
  if(raw!==null)return {key,raw,scores:valid(JSON.parse(raw))};
 }catch{/* Do not replay corrupt legacy scores. */}
}
function removeLegacy(scope:AssessmentScope,raw?:string){
 try{
  const key='schoolday.assessment.account.v2:'+encodeURIComponent(scope.account);
  if(raw===undefined||localStorage.getItem(key)===raw)localStorage.removeItem(key);
 }catch{/* Do not use plaintext as a storage fallback. */}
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
function commit(db:IDBDatabase,before:RecordRow|undefined,next:RecordRow):Promise<boolean>{
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('local_metadata','readwrite'),store=tx.objectStore('local_metadata');
  const req=store.get(next.key);let matched=false;
  req.onsuccess=()=>{
   const current:RecordRow|undefined=req.result;
   matched=!!current===!!before&&current?.revision===before?.revision;
   if(matched)store.put(next);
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
 if(clear)removeLegacy(scope);
 const db=await open();
 try{
  let before=await snapshot(db,key);
  const legacy=clear?undefined:getLegacy(scope);
  for(let attempt=0;attempt<32;attempt++){
   if(before?.retired){if(clear){removeLegacy(scope);return {}}throw Error('Assessment session retired')}
   if(!clear&&scope.expiresAt<=Date.now())throw Error('Assessment session expired');
   const current=clear?{}:before?await decode(before):legacy?.scores??{};
   const nextScores=edit?valid(edit(current)):current;
   if(!clear&&!edit&&(before||!legacy)){if(before&&legacy)removeLegacy(scope,legacy.raw);return nextScores}
   const next:RecordRow={key,revision:crypto.randomUUID()};
   if(clear)next.retired=true;
   else{
    const secret=before?.secret??await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(key)},secret,new TextEncoder().encode(JSON.stringify(nextScores)));
    Object.assign(next,{secret,iv,ciphertext});
    if(scope.expiresAt<=Date.now())throw Error('Assessment session expired');
   }
   if(await commit(db,before,next)){
    if(clear||legacy)removeLegacy(scope,clear?undefined:legacy?.raw);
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

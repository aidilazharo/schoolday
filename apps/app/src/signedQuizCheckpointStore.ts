import type {QuizCheckpoint,SignedQuizBytes} from './signedQuizVerification';

export type StoredQuizCandidate={checkpoint:QuizCheckpoint;evidence:SignedQuizBytes};
type CommitResult='committed'|'stale';
const fields=['catalog','policyVersion','version','digest'] as const;

function matches(a:QuizCheckpoint|null,b:QuizCheckpoint|null):boolean {
 return a===null||b===null?a===b:fields.every(key=>a[key]===b[key]);
}

// Callers control the database and its lifecycle. This helper does not open
// an app database, provision a key, validate a download, or change live stores.
export async function readQuizCandidate(db:IDBDatabase,storeName:string,catalog:string):Promise<StoredQuizCandidate|null>{
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(storeName,'readonly');
  const request=tx.objectStore(storeName).get(catalog);
  tx.oncomplete=()=>resolve(request.result??null);
  tx.onabort=()=>reject(tx.error??Error('Quiz checkpoint read aborted'));
 });
}

// Accept only a candidate already verified by the caller. Read and compare
// inside the same write transaction that stores the checkpoint and bytes.
export async function commitQuizCandidate(
 db:IDBDatabase,storeName:string,expected:QuizCheckpoint|null,candidate:StoredQuizCandidate,
):Promise<CommitResult>{
 const next=structuredClone(candidate);
 const base=expected&&{...expected};
 const catalog=next.checkpoint.catalog;
 if(!catalog||(base&&base.catalog!==catalog))throw Error('Quiz checkpoint catalogue mismatch');
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(storeName,'readwrite');
  const store=tx.objectStore(storeName);
  let stale=false, failure:unknown;
  const request=store.get(catalog);
  request.onsuccess=()=>{
   try{
    const existing=request.result as StoredQuizCandidate|undefined;
    if(existing!==undefined&&(!existing||!existing.checkpoint))throw Error('Invalid stored quiz checkpoint');
    if(!matches(existing?.checkpoint??null,base)){stale=true;tx.abort();return}
    store.put(next,catalog);
   }catch(error){
    failure=error;
    tx.abort();
   }
  };
  tx.oncomplete=()=>resolve('committed');
  tx.onabort=()=>{if(stale)resolve('stale');else reject(failure??tx.error??Error('Quiz checkpoint write aborted'))};
 });
}

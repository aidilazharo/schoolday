import {isEncryptedEnvelope} from './encryptedEnvelope';
import {LIVE_SCHEMA_VERSION} from './liveSchema';
import {prepareLiveStoreDirect} from './liveStoreDirect';
export type PendingEnvelope={id:string;account:string;conversation:string;ciphertext:string;created:number};
async function db():Promise<IDBDatabase>{
 await prepareLiveStoreDirect();
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open('schoolday-live',LIVE_SCHEMA_VERSION);
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Close other Schoolday tabs and try again.'));
 });
}
async function transaction<T>(mode:IDBTransactionMode,work:(store:IDBObjectStore,done:(value:T)=>void,fail:(error:Error)=>void)=>void):Promise<T>{
 const connection=await db();
 try{return await new Promise<T>((resolve,reject)=>{
  const tx=connection.transaction('encrypted_outbox',mode);let value:T;let failure:Error|undefined;
  tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(failure||tx.error||Error('Outbox unavailable'));tx.onabort=()=>reject(failure||tx.error||Error('Outbox unavailable'));
  const fail=(error:Error)=>{failure=error;try{tx.abort()}catch{reject(error)}};
  try{work(tx.objectStore('encrypted_outbox'),v=>{value=v},fail)}catch{fail(Error('Outbox unavailable'))}
 })}finally{connection.close()}
}
export function queueEncryptedMessage(row:PendingEnvelope):Promise<void>{
 if(!isEncryptedEnvelope(row.ciphertext))return Promise.reject(Error('Invalid encrypted message'));
 return transaction<void>('readwrite',(s,done,fail)=>{
  const q=s.getAll();q.onsuccess=()=>{
   const rows=q.result as PendingEnvelope[];
   if(rows.filter(r=>r.account===row.account).length>=500){fail(Error('Too many pending messages. Reconnect first.'));return}
   s.add(row);done(undefined);
  };
 });
}
export function pendingEncryptedMessages(account:string,conversation:string):Promise<PendingEnvelope[]>{
 return transaction<PendingEnvelope[]>('readonly',(s,done,fail)=>{
  const q=s.getAll();q.onsuccess=()=>{
   const scoped=(q.result as PendingEnvelope[]).filter(r=>r.account===account&&r.conversation===conversation);
   if(scoped.some(r=>!isEncryptedEnvelope(r.ciphertext))){fail(Error('Invalid encrypted message'));return}
   done(scoped.sort((a,b)=>a.created-b.created));
  };
 });
}
export function removeEncryptedMessage(row:PendingEnvelope):Promise<void>{
 return transaction<void>('readwrite',(s,done)=>{
  const q=s.get(row.id);q.onsuccess=()=>{const r=q.result as PendingEnvelope|undefined;if(r?.account===row.account&&r.conversation===row.conversation&&r.ciphertext===row.ciphertext)s.delete(row.id);done(undefined)};
 });
}

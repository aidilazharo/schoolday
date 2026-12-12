import {LIVE_SCHEMA_VERSION,LIVE_MIGRATIONS} from './liveSchema';
export function prepareLiveStoreDirect():Promise<void>{
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('schoolday-live',LIVE_SCHEMA_VERSION);
  request.onupgradeneeded=e=>{
   const db=request.result;
   try{for(const migration of LIVE_MIGRATIONS){
    if(migration.version>e.oldVersion)for(const store of migration.stores){
     if(!db.objectStoreNames.contains(store.name))db.createObjectStore(store.name,{keyPath:store.keyPath});
    }
   }}catch{request.transaction?.abort()}
  };
  request.onblocked=()=>reject(Error('Close other Schoolday tabs and try again.'));
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{request.result.close();resolve()};
 });
}

type BrowserStorage = Partial<Pick<StorageManager,'estimate'|'persisted'|'persist'>>;
export type StorageOverview = {
 estimate:{usage:number|null;quota:number|null};
 persistence:'enabled'|'best-effort'|'unknown';
 canRequest:boolean;
};
export type PersistenceRequest='enabled'|'denied'|'unavailable'|'failed';

function browserStorage():BrowserStorage|undefined{
 try{return typeof navigator==='undefined'?undefined:navigator.storage}
 catch{return undefined}
}
const optionalBytes=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;
async function estimate(storage?:BrowserStorage):Promise<StorageOverview['estimate']>{
 try{
  const data=await storage?.estimate?.();
  return {usage:optionalBytes(data?.usage),quota:optionalBytes(data?.quota)};
 }catch{return {usage:null,quota:null}}
}
async function persistence(storage?:BrowserStorage):Promise<StorageOverview['persistence']>{
 try{
  const value=await storage?.persisted?.();
  return value===true?'enabled':value===false?'best-effort':'unknown';
 }catch{return 'unknown'}
}
async function readWithin<T>(value:Promise<T>,fallback:T,deadlineMs:number):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  return await Promise.race([value,new Promise<T>(resolve=>{timer=setTimeout(()=>resolve(fallback),deadlineMs)})]);
 }finally{if(timer!==undefined)clearTimeout(timer)}
}
export async function readBrowserStorage(storage:BrowserStorage|undefined=browserStorage(),deadlineMs=2000):Promise<StorageOverview>{
 // These are independent, advisory reads. A stalled quota estimate must
 // not hide a known permission, or leave the refresh control busy forever.
 const [usage,mode]=await Promise.all([
  readWithin(estimate(storage),{usage:null,quota:null},deadlineMs),
  readWithin(persistence(storage),'unknown',deadlineMs),
 ]);
 let canRequest=false;
 try{canRequest=typeof storage?.persist==='function'}catch{/* Storage API unavailable */}
 return {estimate:usage,persistence:mode,canRequest};
}
export async function requestBrowserPersistence(storage:BrowserStorage|undefined=browserStorage()):Promise<PersistenceRequest>{
 // Call this only from the explicit UI gesture. Do not await a capability
 // probe first, since some browsers tie the request to transient activation.
 try{
  if(typeof storage?.persist!=='function')return 'unavailable';
  const result=await storage.persist();
  return result===true?'enabled':result===false?'denied':'failed';
 }catch{return 'failed'}
}
export function formatStorageBytes(value:number):string{
 const units=['B','KiB','MiB','GiB','TiB','PiB'];
 const scale=value>0?Math.min(Math.floor(Math.log(value)/Math.log(1024)),units.length-1):0;
 return new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(value/1024**scale)+' '+units[scale];
}

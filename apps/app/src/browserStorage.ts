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
export async function readBrowserStorage(storage:BrowserStorage|undefined=browserStorage()):Promise<StorageOverview>{
 const [usage,mode]=await Promise.all([estimate(storage),persistence(storage)]);
 return {estimate:usage,persistence:mode,canRequest:typeof storage?.persist==='function'};
}
export async function requestBrowserPersistence(storage:BrowserStorage|undefined=browserStorage()):Promise<PersistenceRequest>{
 // Call this only from the explicit UI gesture. Do not await a capability
 // probe first, since some browsers tie the request to transient activation.
 if(typeof storage?.persist!=='function')return 'unavailable';
 try{
  const result=await storage.persist();
  return result===true?'enabled':result===false?'denied':'failed';
 }catch{return 'failed'}
}
export function formatStorageBytes(value:number):string{
 const units=['B','KiB','MiB','GiB','TiB','PiB'];
 const scale=value>0?Math.min(Math.floor(Math.log(value)/Math.log(1024)),units.length-1):0;
 return new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(value/1024**scale)+' '+units[scale];
}

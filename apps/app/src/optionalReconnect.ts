const tag='schoolday-reconnect-v1';

type Container=Pick<ServiceWorkerContainer,'controller'|'getRegistration'|'addEventListener'|'removeEventListener'>;
type SyncRegistration=ServiceWorkerRegistration&{sync?:{
 register?:(tag:string)=>Promise<void>;
 getTags?:()=>Promise<string[]>;
}};
type Result='registered'|'already-registered'|'unavailable'|'failed';
const inFlight=new WeakMap<Container,{controller:ServiceWorker;result:Promise<Result>}>();

function browserContainer():Container|undefined{
 try{return typeof navigator==='undefined'?undefined:navigator.serviceWorker}
 catch{return undefined}
}

export function requestOptionalReconnect(container=browserContainer()):Promise<Result>{
 const controller=container?.controller;
 if(!container||!controller||typeof container.getRegistration!=='function')return Promise.resolve('unavailable');
 const pending=inFlight.get(container);
 if(pending?.controller===controller)return pending.result;

 async function register():Promise<Result>{
  try{
   const registration=await container!.getRegistration() as SyncRegistration|undefined;
   if(!registration||registration.active!==controller||container!.controller!==controller)return 'unavailable';
   const sync=registration.sync;
   if(typeof sync?.register!=='function')return 'unavailable';
   if(typeof sync.getTags==='function'){
    const tags=await sync.getTags();
    if(registration.active!==controller||container!.controller!==controller)return 'unavailable';
    if(tags.includes(tag))return 'already-registered';
   }
   await sync.register(tag);
   return 'registered';
  }catch{return 'failed'}
 }

 const result=register().finally(()=>{
  if(inFlight.get(container)?.result===result)inFlight.delete(container);
 });
 inFlight.set(container,{controller,result});
 return result;
}

export function listenForOptionalReconnect(onWake:()=>void,container=browserContainer()):()=>void{
 if(!container||typeof container.addEventListener!=='function'||typeof container.removeEventListener!=='function')return ()=>{};
 let active=true;
 function receive(event:MessageEvent){
  const controller=container?.controller,data=event.data;
  if(active&&controller&&event.source===controller&&data&&typeof data==='object'&&!Array.isArray(data)&&
   Object.hasOwn(data,'type')&&Object.keys(data).length===1&&data.type===tag)onWake();
 }
 container.addEventListener('message',receive);
 return ()=>{
  if(!active)return;
  active=false;
  container.removeEventListener('message',receive);
 };
}

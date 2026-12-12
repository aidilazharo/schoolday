import type {Operation,Operations,Request,Reply} from './liveRepositoryProtocol';
type Port={
 postMessage(message:Request):void;
 terminate():void;
 onmessage:((event:MessageEvent<Reply>)=>void)|null;
 onerror:((event:ErrorEvent)=>void)|null;
 onmessageerror:((event:MessageEvent)=>void)|null;
};
type Pending={resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>};
export class LiveRepositoryClient{
 private port:Port|null=null;
 private next=0;
 private pending=new Map<number,Pending>();
 private readonly factory:()=>Port;
 private readonly timeout:number;
 constructor(factory:()=>Port,timeout=20000){this.factory=factory;this.timeout=timeout;}
 private fail(port:Port,error:Error){
  if(this.port!==port)return;
  this.port=null;
  port.terminate();
  for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}
  this.pending.clear();
 }
 private connection(){
  if(this.port)return this.port;
  const port=this.factory();this.port=port;
  port.onmessage=({data})=>{
   if(this.port!==port||!data||!Number.isSafeInteger(data.id))return;
   const p=this.pending.get(data.id);if(!p)return;
   this.pending.delete(data.id);clearTimeout(p.timer);
   if(data.ok===true)p.resolve(data.value);else p.reject(Error('Local repository operation failed'));
  };
  port.onerror=()=>this.fail(port,Error('Local repository worker stopped'));
  port.onmessageerror=()=>this.fail(port,Error('Local repository worker response unavailable'));
  return port;
 }
 call<K extends Operation>(op:K,...args:Operations[K]['args']):Promise<Operations[K]['value']>{
  return new Promise((resolve,reject)=>{
   const port=this.connection();const id=++this.next;
   const timer=setTimeout(()=>this.fail(port,Error('Local repository worker timed out; check stored state before retrying')),this.timeout);
   this.pending.set(id,{resolve:value=>resolve(value as Operations[K]['value']),reject,timer});
   try{port.postMessage({id,op,args} as Request);}
   catch{clearTimeout(timer);this.pending.delete(id);reject(Error('Local repository request unavailable'));}
  });
 }
 close(){if(this.port)this.fail(this.port,Error('Local repository closed'));}
}
const client=new LiveRepositoryClient(()=>new Worker(new URL('./liveRepository.worker.ts',import.meta.url),{type:'module'}) as unknown as Port);
export function localRepository<K extends Operation>(op:K,...args:Operations[K]['args']):Promise<Operations[K]['value']>{
 // Compatibility fallback only when the browser has no Worker API, never replay
 // a possibly committed write after a worker crash or timeout.
 if(typeof Worker==='undefined'){
  return import('./liveRepositoryDirect').then(m=>m.dispatch({id:0,op,args} as Request)) as Promise<Operations[K]['value']>;
 }
 return client.call(op,...args);
}

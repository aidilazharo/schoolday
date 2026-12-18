import {notifyDemoSnapshotCommit} from './demoStorageCoordination.ts';
import type {accountById,channels,login,nickname,points,samples,wallAction} from './database';
import type {readDemoWorkspace,readDemoWall,readDemoCalendar,readDemoGroup,readDemoGuardian,readDemoGate,readDemoDrafts,readDemoFeatures,resolveDemoIdentity} from './demoWorkspaceRead';
import type {DemoWorkspaceAction} from './demoWorkspaceActions';

type DemoOperations={
 samples:{params:Record<never,never>;result:ReturnType<typeof samples>};
 accountSummary:{
  params:{account:string};
  result:{user:NonNullable<ReturnType<typeof accountById>>;channels:ReturnType<typeof channels>;
   nickname:ReturnType<typeof nickname>;points:ReturnType<typeof points>}|null;
 };
 workspace:{params:{account:string};result:ReturnType<typeof readDemoWorkspace>};
 login:{params:{email:string;password:string};result:NonNullable<Awaited<ReturnType<typeof login>>>|null};
 saveNickname:{params:{account:string;value:string};result:true};
 wall:{params:{account:string;channel:string};result:ReturnType<typeof readDemoWall>};
 wallAction:{params:{account:string;channel:string;action:Parameters<typeof wallAction>[3];body:string;postId:string};result:true};
 calendar:{params:{account:string;role:string};result:ReturnType<typeof readDemoCalendar>};
 group:{params:{account:string;channel:string};result:ReturnType<typeof readDemoGroup>};
 guardian:{params:{account:string;child:string};result:ReturnType<typeof readDemoGuardian>};
 features:{params:{account:string;guardianContext:boolean};result:ReturnType<typeof readDemoFeatures>};
 resolveIdentity:{params:{token:string};result:ReturnType<typeof resolveDemoIdentity>};
 gate:{params:{account:string};result:ReturnType<typeof readDemoGate>};
 drafts:{params:{account:string;kind:string};result:ReturnType<typeof readDemoDrafts>};
 workspaceAction:{params:{account:string;action:DemoWorkspaceAction};result:true};
 reopen:{params:Record<never,never>;result:true};
 close:{params:Record<never,never>;result:true};
};
export type DemoOperation=keyof DemoOperations;
export type DemoParams<K extends DemoOperation>=DemoOperations[K]['params'];
export type DemoResult<K extends DemoOperation>=DemoOperations[K]['result'];
interface Port{
 postMessage(message:unknown):void;
 terminate():void;
 onmessage:((event:MessageEvent<unknown>)=>void)|null;
 onmessageerror:((event:MessageEvent<unknown>)=>void)|null;
 onerror:((event:ErrorEvent)=>void)|null;
}
type Pending={
 timer:ReturnType<typeof setTimeout>;
 resolve:(value:unknown)=>void;
 reject:(error:Error)=>void;
};
type Active={port:Port;pending:Map<number,Pending>};

export function createDemoWorkerClient(
 makeWorker:()=>Port=()=>new Worker(new URL('./demoDatabase.worker.ts',import.meta.url),{type:'module'}),
 timeoutMs=30_000,
 onSnapshotCommit=notifyDemoSnapshotCommit,
){
 let nextId=0;
 let active:Active|undefined;
 let disposed=false;
 function fail(state:Active,error:Error){
  if(active!==state)return;
  active=undefined;
  state.port.onmessage=null;
  state.port.onmessageerror=null;
  state.port.onerror=null;
  state.port.terminate();
  for(const item of state.pending.values()){
   clearTimeout(item.timer);
   item.reject(error);
  }
  state.pending.clear();
 }
 function start():Active{
  const state:Active={port:makeWorker(),pending:new Map()};
  const onFault=()=>fail(state,Error('Demo database worker disconnected; request outcome is unknown'));
  state.port.onerror=onFault;
  state.port.onmessageerror=onFault;
  state.port.onmessage=({data})=>{
   if(active!==state||!data||typeof data!=='object')return;
   if('type'in data&&data.type==='demo-snapshot-committed'){
    try{onSnapshotCommit()}catch{/* A write already committed; do not replay it. */}
    return;
   }
   if(!('id'in data)||typeof data.id!=='number')return;
   const item=state.pending.get(data.id);
   if(!item)return;
   state.pending.delete(data.id);
   clearTimeout(item.timer);
   if('ok'in data&&data.ok===true&&'value'in data)item.resolve(data.value);
   else item.reject(Error('Demo database operation failed'));
  };
  active=state;
  return state;
 }
 return {
  async call<K extends DemoOperation>(op:K,params:DemoOperations[K]['params']):Promise<DemoOperations[K]['result']>{
   if(disposed)throw Error('Demo database client is disposed');
   const state=active??start();
   const id=++nextId;
   return new Promise<DemoOperations[K]['result']>((resolve,reject)=>{
    const timer=setTimeout(()=>fail(state,Error('Demo database worker timed out; request outcome is unknown')),timeoutMs);
    state.pending.set(id,{timer,resolve:value=>resolve(value as DemoOperations[K]['result']),reject});
    try{state.port.postMessage({...params,id,op})}
    catch{
     clearTimeout(timer);
     state.pending.delete(id);
     reject(Error('Could not send request to demo database worker'));
    }
   });
  },
  dispose(){
   disposed=true;
   if(active)fail(active,Error('Demo database client is disposed'));
  },
 };
}

export type DemoWorkerClient=ReturnType<typeof createDemoWorkerClient>;

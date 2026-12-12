import {dispatch} from './liveRepositoryDirect';
import type {Request,Reply} from './liveRepositoryProtocol';
const worker=globalThis as unknown as {onmessage:((e:MessageEvent<Request>)=>void)|null;postMessage:(reply:Reply)=>void};
// Preserve ordering of operations within a tab; IndexedDB transactions coordinate
// writes between tabs. The queue is recovered after a rejected operation.
let chain:Promise<void>=Promise.resolve();
worker.onmessage=({data})=>{
 chain=chain.then(async()=>{
  try{const value=await dispatch(data);worker.postMessage({id:data.id,ok:true,value});}
  catch{worker.postMessage({id:data.id,ok:false,error:'Local repository operation failed'});}
 });
};

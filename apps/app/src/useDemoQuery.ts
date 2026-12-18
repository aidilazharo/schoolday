import {useEffect,useMemo,useState} from 'react';
import type {DemoOperation,DemoParams,DemoResult,DemoWorkerClient} from './demoWorkerClient';

type ReadOperation=Exclude<DemoOperation,'close'|'reopen'|'login'|'saveNickname'|'wallAction'|'workspaceAction'|'resolveIdentity'>;
type ReadState<T>={data:T|undefined;error:boolean;loading:boolean};

export function useDemoQuery<K extends ReadOperation>(
 worker:DemoWorkerClient,op:K,params:DemoParams<K>|null,revision=0,
):ReadState<DemoResult<K>>{
 const encoded=params===null?null:JSON.stringify(params);
 const request=useMemo(()=>({worker,op,encoded,revision}),[worker,op,encoded,revision]);
 const [state,setState]=useState<{request:typeof request;data?:DemoResult<K>;error:boolean}>();
 useEffect(()=>{
  if(request.encoded===null)return;
  let current=true;
  const input=JSON.parse(request.encoded) as DemoParams<K>;
  void request.worker.call(request.op,input).then(
   data=>{if(current)setState({request,data,error:false})},
   ()=>{if(current)setState({request,error:true})},
  );
  return ()=>{current=false};
 },[request]);
 const relevant=state?.request===request;
 const sameScope=state?.request.worker===request.worker&&state.request.op===request.op&&state.request.encoded===request.encoded;
 return {data:sameScope?state.data:undefined,error:relevant&&state.error,loading:request.encoded!==null&&!relevant};
}

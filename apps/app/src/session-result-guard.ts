type SessionHandlers<T> = {
 onSuccess: (result:T)=>void;
 onFailure: (error:unknown)=>void;
 onSettled: ()=>void;
};

export function createSessionResultGuard() {
 let generation=0;
 return {
  invalidate(){generation+=1},
  snapshot(){
   const started=generation;
   return ()=>started===generation;
  },
  bind(){
   const started=generation;
   return async <T>(request:()=>Promise<T>,handlers:SessionHandlers<T>)=>{
    if(started!==generation)return;
    try{
     let result:T;
     try{result=await request()}
     catch(error){if(started===generation)handlers.onFailure(error);return}
     if(started===generation)handlers.onSuccess(result);
    }finally{
     if(started===generation)handlers.onSettled();
    }
   };
  },
 };
}

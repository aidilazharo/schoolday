type Closable = {close():void};

export function createDemoWorkerSession<DB extends Closable>(open:()=>Promise<DB>){
 let current:DB|undefined;
 let tail=Promise.resolve();
 function serialize<T>(run:()=>Promise<T>|T):Promise<T>{
  const result=tail.then(run);
  tail=result.then(()=>{},()=>{});
  return result;
 }
 async function database():Promise<DB>{
  return current??(current=await open());
 }
 return {
  use<T>(run:(db:DB)=>Promise<T>|T){
   return serialize(async()=>run(await database()));
  },
  reopen(){
   return serialize(async()=>{
    const next=await open();
    const previous=current;current=next;
    previous?.close();
   });
  },
  close(){
   return serialize(()=>{
    const previous=current;current=undefined;
    previous?.close();
   });
  },
 };
}

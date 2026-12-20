type Clock<T> = {
 set(callback:()=>void, delay:number):T;
 clear(timer:T):void;
};

export function foregroundChatPolling<T>(poll:()=>Promise<number>,clock:Clock<T>){
 let stopped=false,running=false,wakePending=false,timer:T|undefined;
 function clear(){
  if(timer!==undefined){clock.clear(timer);timer=undefined}
 }
 async function run(){
  if(stopped||running)return;
  running=true;
  let delay=3000;
  try{delay=await poll()}catch{/* Keep the normal retry cadence on unexpected failure. */}
  finally{
   running=false;
   if(!stopped){
    if(wakePending){wakePending=false;void run()}
    else timer=clock.set(()=>{timer=undefined;void run()},delay);
   }
  }
 }
 return {
  wake(){
   if(stopped)return;
   if(running){wakePending=true;return}
   clear();
   void run();
  },
  stop(){stopped=true;wakePending=false;clear()},
 };
}

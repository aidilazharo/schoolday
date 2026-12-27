type Timers={set(callback:()=>void,delay:number):number;cancel(id:number):void};

// Coalesce foreground and network events without overlapping cookie checks.
// Session-result validity is handled independently by the caller.
export function startSessionRechecks(check:()=>Promise<void>,interval:number|(()=>number),timers:Timers){
 let stopped=false,checking=false,recheck=false,timer:number|null=null;
 function clearTimer(){
  if(timer!==null){timers.cancel(timer);timer=null}
 }
 function wake(){
  if(stopped)return;
  clearTimer();
  if(checking){recheck=true;return}
  checking=true;
  void Promise.resolve().then(()=>{if(!stopped)return check()}).catch(()=>{}).finally(()=>{
   checking=false;
   if(stopped)return;
   if(recheck){recheck=false;wake();return}
   timer=timers.set(()=>{timer=null;wake()},typeof interval==='number'?interval:interval());
  });
 }
 wake();
 return {wake,stop(){stopped=true;recheck=false;clearTimer()}};
}

// Read-only startup status is checked sooner after transient failures.
export function startupStatusDelay(failures:number,random=Math.random()):number{
 if(failures<=0)return 60000;
 // Cap the base, not the jittered result: repeated failures must not
 // synchronize clients at exactly 30 seconds during a long outage.
 const base=Math.min(24000,2000*2**Math.min(failures-1,4));
 return Math.round(base*(1+0.25*Math.min(1,Math.max(0,random))));
}

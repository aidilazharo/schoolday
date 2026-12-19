export const BENCH_SECONDS=60;
export const CAPS=[20,30,60] as const;
export type Cap=typeof CAPS[number];
export const coins=[[-6,-4],[-3,2],[0,-4],[3,2],[6,-4],[0,5]] as const;
export function frameStats(intervals:number[]){
 const valid=intervals.filter(v=>Number.isFinite(v)&&v>0).sort((a,b)=>a-b);
 const total=valid.reduce((a,b)=>a+b,0);
 return {frames:valid.length,averageFps:total?Math.round(10000*valid.length/total)/10:0,p95Ms:valid.length?Math.round(valid[Math.ceil(valid.length*.95)-1]*10)/10:0};
}
export function shouldRender(now:number,last:number,cap:Cap,visible:boolean){return visible&&now-last>=1000/cap-1}
export function benchmarkPosition(seconds:number){return {x:6*Math.cos(seconds*Math.PI/10),z:5*Math.sin(seconds*Math.PI/10)}}


// Battery status is optional; it cannot prevent a graphics measurement.
export async function sampleBatteryPercent(read:()=>Promise<unknown>|undefined,deadlineMs=1000):Promise<number|null>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const value=await Promise.race([
   Promise.resolve().then(read),
   new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),deadlineMs)}),
  ]);
  if(!value||typeof value!=='object'||!('charging' in value)||value.charging!==false||!('level' in value)||
   typeof value.level!=='number'||!Number.isFinite(value.level)||value.level<0||value.level>1)return null;
  return Math.round(value.level*100);
 }catch{return null}
 finally{if(timer!==undefined)clearTimeout(timer)}
}

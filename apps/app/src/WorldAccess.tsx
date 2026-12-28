import {useState} from 'react';
const path='/v1/auth/institution-access/world';
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Item={role:'teacher'|'guardian'|'student';room:string;seat:number;granted?:boolean;paused?:boolean;until?:number;reports?:{report:string;reason:string}[]};
export async function studentGrant(request:Request,token:string){
 const challenge=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
 const pin=import.meta.env.VITE_WORLD_VERIFICATION_KEY;
 if(!pin)throw Error();
 const alg={name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'};
 const bytes=(text:string)=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
 const key=await crypto.subtle.importKey('spki',bytes(pin),alg,false,['verify']);
 const {message,signature}=await request<{message:string;signature:string}>(path,{type:'offline',challenge},token);
 if(!await crypto.subtle.verify(alg,key,bytes(signature),new TextEncoder().encode(message)))throw Error();
 const [purpose,nonce,issued,end,...more]=message.split('.');
 const now=Date.now(),ttl=Number(end)-Number(issued);
 if(more.length||purpose!=='world-offline-v1'||nonce!==challenge||!/^\d{13}$/.test(issued)||!/^\d{13}$/.test(end)||ttl>60000||Number(issued)>now||Number(end)<=now)throw Error();
 return Number(end)-now;
}
export function WorldAccess({request,token}:{request:Request;token:string}){
 const [items,setItems]=useState<Item[]>([]),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 async function run(action?:object){
  setBusy(true);setNotice('');
  try{
   if(action)await request(path,action,token);
   const next=await request<{items:Item[]}>(path,{type:'panel'},token);
   setItems(next.items);setNotice(action?'Recorded.':next.items.length?'':'No active World seats.');
  }catch{setItems([]);setNotice('World controls unavailable.')}
  finally{setBusy(false)}
 }
 return <fieldset disabled={busy}><legend>World safety</legend>
  <button type="button" onClick={()=>void run()}>Check my World controls</button>
  {items.map(({room,seat,role,granted,paused,until,reports})=>{
   const control=(label:string,type:string,extra:object={})=><button type="button" onClick={()=>void run({type,room,...(role==='student'?{}:{seat}),...extra})}>{label}</button>;
   return <section key={room+seat}><h4>Private room {room.slice(-8)} · Seat {seat+1}</h4>
    {role==='guardian'&&<><p>Private World play only. You can withdraw consent at any time.</p>
     {granted?control('Withdraw World consent','revoke',{scope:'world-private-v1'}):control('Allow until '+new Date(until!).toLocaleString(),'grant',{scope:'world-private-v1',until})}</>}
    {role==='teacher'&&<>{paused?control('Resume access','resume'):control('Pause access','pause')}
     {reports?.map(({report,reason})=><div key={report}>Report {report} · {reason}
      {control('Uphold','review',{report,decision:'upheld'})}{control('Dismiss','review',{report,decision:'dismissed'})}</div>)}</>}
    {role==='student'&&<>{control('Block other player','block')}{control('Report safety concern','report',{reason:'safety'})}</>}
   </section>;
  })}<p role="status">{notice}</p></fieldset>;
}

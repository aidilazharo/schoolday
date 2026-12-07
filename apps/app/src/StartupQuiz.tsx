import {useEffect,useRef,useState} from 'react';
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Question={slot:number;prompt:string;options:number[];settled:boolean;balance:number};
type Result={correct:boolean;delta:number;correctAnswer:number;balance:number};
function practice():Question{
 const a=2+Math.floor(Math.random()*8),b=1+Math.floor(Math.random()*9),c=a+b;
 const options=[c,c+1,c-1,c+2];for(let i=options.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[options[i],options[j]]=[options[j],options[i]]}
 return {slot:0,prompt:a+' + '+b+' = ?',options,settled:false,balance:0};
}
export function StartupQuiz({token,request}:{token?:string;request:Request}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [open,setOpen]=useState(true),[q,setQ]=useState<Question|null>(()=>token?null:practice()),[result,setResult]=useState<string|null>(null),[balance,setBalance]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{const el=dialog.current;if(open&&el&&!el.open)el.showModal();else if(!open&&el?.open)el.close()},[open]);
 useEffect(()=>{if(!token)return;let active=true;request<Question>('/v1/auth/startup-quiz',{},token).then(v=>{if(active){setQ(v);setBalance(v.balance)}}).catch(()=>{if(active)setError('Quiz points are unavailable. You can skip.')} );return()=>{active=false}},[token,request]);
 async function answer(n:number){
  if(!q||result!==null||lock.current||q.settled)return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(token){const r=await request<Result>('/v1/auth/startup-quiz/answer',{slot:q.slot,answer:n},token);setBalance(r.balance);setResult(r.correct?'Correct! +1 point':'Incorrect. −1 point. Correct answer: '+r.correctAnswer)}
   else {const parts=q.prompt.match(/\d+/g)!;const correct=Number(parts[0])+Number(parts[1]);setResult(n===correct?'Correct! Sign in to earn points.':'Incorrect. Correct answer: '+correct+'. Sign in to earn points.')}
  }catch{setError('Score not confirmed. Retry or skip.')}finally{lock.current=false;setBusy(false)}
 }
 return <>{token&&balance!==null&&<p role="status">Learning points: {balance}</p>}<dialog ref={dialog} className="startup-quiz live-card" aria-labelledby="startup-title" onCancel={e=>{e.preventDefault();if(!busy)setOpen(false)}} onClose={()=>setOpen(false)}>
 <h2 id="startup-title">Quick quiz</h2><p>{token?'Correct: +1 point · Incorrect: −1 point · Skip: 0':'Practice mode — sign in to earn learning points.'}</p>
 {q&&!q.settled&&result===null&&<><h3>{q.prompt}</h3><div className="startup-options">{q.options.map(n=><button key={n} type="button" disabled={busy} onClick={()=>void answer(n)}>{n}</button>)}</div></>}
 {q?.settled&&<p role="status">Points already recorded for this interval. Try again in a few minutes.</p>}
 {!q&&!error&&<p>Loading question…</p>}{result!==null&&<p role="status">{result}</p>}{error&&<p role="alert">{error}</p>}
 <button type="button" className="startup-skip" disabled={busy} onClick={()=>setOpen(false)}>{result!==null?'Continue':'Skip'}</button>
 </dialog></>;
}

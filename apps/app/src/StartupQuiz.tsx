import {useEffect,useRef,useState} from 'react';
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Option={id:string;text:string};
type Question={id:string;subject:string;prompt:string;options:Option[];image?:{data:string;alt:string};slot?:number;bankVersion?:number;settled?:boolean;balance?:number;correctAnswer?:string;explanation?:string};
type Result={correct:boolean;delta:number;correctAnswer?:string;explanation?:string;balance:number;alreadySettled:boolean};
export function StartupQuiz({token,request}:{token?:string;request:Request}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [open,setOpen]=useState(true),[q,setQ]=useState<Question|null>(null),[result,setResult]=useState<string|null>(null),[detail,setDetail]=useState(''),[balance,setBalance]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{const el=dialog.current;if(open&&el&&!el.open)el.showModal();else if(!open&&el?.open)el.close()},[open]);
 useEffect(()=>{let active=true;setError('');setQ(null);
  const load=async()=>{try{if(token){const v=await request<Question>('/v1/auth/startup-quiz/v2',{},token);if(active){setQ(v);setBalance(v.balance??null)}}
   else{const pack=await request<{questions:Question[]}>('/v1/quiz/quick-practice');const next=pack.questions[Math.floor(Math.random()*pack.questions.length)];if(!next)throw Error();if(active)setQ(next)}
  }catch{if(active)setError('Unable to download the quiz. Retry or skip.')}};
  void load();return()=>{active=false}},[token,request,attempt]);
 async function answer(){
  if(!q||!selected||result!==null||lock.current||q.settled)return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(token){const r=await request<Result>('/v1/auth/startup-quiz/v2/answer',{slot:q.slot,bankVersion:q.bankVersion,questionId:q.id,answer:selected},token);setBalance(r.balance);
    setResult(r.alreadySettled?'Points already recorded.':r.correct?'Correct! +1 point':'Incorrect. −1 point');setDetail(r.alreadySettled?'':[(r.correct?'':'Correct answer: '+r.correctAnswer),r.explanation].filter(Boolean).join(' · '))}
   else{const correct=q.options.find(o=>o.id===q.correctAnswer);setResult(selected===q.correctAnswer?'Correct!':'Incorrect.');setDetail('Correct answer: '+(correct?.text??'')+' · '+(q.explanation??'')+' Sign in to earn points.')}
  }catch{setError('Score not confirmed. Retry or skip.')}finally{lock.current=false;setBusy(false)}
 }
 return <>{token&&balance!==null&&open&&<p role="status">Activity points: {balance}</p>}<dialog ref={dialog} className="startup-quiz live-card" aria-labelledby="startup-title" onCancel={e=>{e.preventDefault();if(!busy)setOpen(false)}} onClose={()=>setOpen(false)}>
 <div className="startup-header"><h2 id="startup-title">Quick quiz</h2><span>{token?'Learning points':'Practice'}</span></div>
 <p className="startup-rules">{token?'Correct +1 · Incorrect −1 · Skip 0':'Practice mode · Sign in to earn points'}</p>
 {q&&!q.settled&&<><p className="startup-subject">{q.subject}</p><h3>{q.prompt}</h3>{q.image&&<img className="startup-image" src={q.image.data} alt={q.image.alt}/>}
 <div className="startup-options" role="group" aria-label="Answer choices">{q.options.map((o,i)=><button key={o.id} type="button" aria-pressed={selected===o.id} disabled={busy||result!==null} onClick={()=>setSelected(o.id)}><span className="startup-letter">{String.fromCharCode(65+i)}</span><span>{o.text}</span></button>)}</div></>}
 {q?.settled&&<p role="status">Points already recorded for this interval. Try again in a few minutes.</p>}
 {!q&&!error&&<p role="status">Downloading question…</p>}{result!==null&&<div className="startup-feedback" role="status"><strong>{result}</strong><p>{detail}</p></div>}{error&&<p role="alert">{error}</p>}
 <div className="startup-actions">{!q&&error&&<button type="button" onClick={()=>setAttempt(n=>n+1)}>Retry download</button>}{q&&!q.settled&&result===null&&<button type="button" className="startup-submit" disabled={!selected||busy} onClick={()=>void answer()}>{busy?'Checking…':'Submit answer'}</button>}
 <button type="button" className="startup-skip" disabled={busy} onClick={()=>setOpen(false)}>{result!==null||q?.settled?'Continue':'Skip'}</button></div>
 </dialog></>;
}

import {useEffect,useRef,useState} from 'react';
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Option={id:string;text:string};
type Question={id:string;subject:string;prompt:string;options:Option[];image?:{data:string;alt:string};slot?:number;bankVersion?:number;settled?:boolean;balance?:number;correctAnswer?:string;explanation?:string};
type Result={correct:boolean;delta:number;correctAnswer?:string;explanation?:string;balance:number;alreadySettled:boolean};
function validQuestion(q:Question,scored:boolean){
 if(!q||typeof q.id!=='string'||!q.id||typeof q.prompt!=='string'||!q.prompt||!Array.isArray(q.options)||q.options.length<2||q.options.some(o=>typeof o?.id!=='string'||!o.id||typeof o.text!=='string'||!o.text)||new Set(q.options.map(o=>o.id)).size!==q.options.length)return false;
 return scored?Number.isSafeInteger(q.slot)&&Number.isSafeInteger(q.bankVersion)&&Number.isSafeInteger(q.balance)&&typeof q.settled==='boolean':q.options.some(o=>o.id===q.correctAnswer);
}
// Scored v2 replies either acknowledge a prior settlement or provide a
// coherent new grade. Never replace the displayed balance on partial data.
function scoreResult(value:unknown):Result{
 if(!value||typeof value!=='object')throw Error('Invalid scored result');
 const r=value as Partial<Result>;
 if(typeof r.correct!=='boolean'||typeof r.alreadySettled!=='boolean'||r.delta!==(r.correct?1:-1)||
  typeof r.balance!=='number'||!Number.isSafeInteger(r.balance)||
  (!r.alreadySettled&&(typeof r.correctAnswer!=='string'||!r.correctAnswer.trim()||typeof r.explanation!=='string')))
  throw Error('Invalid scored result');
 return {correct:r.correct,delta:r.delta,balance:r.balance,alreadySettled:r.alreadySettled,
  ...(r.alreadySettled?{}:{correctAnswer:r.correctAnswer,explanation:r.explanation})};
}
export function StartupQuiz({token,request,embedded=false,onDone}:{token?:string;request:Request;embedded?:boolean;onDone?:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [open,setOpen]=useState(true),[q,setQ]=useState<Question|null>(null),[result,setResult]=useState<string|null>(null),[detail,setDetail]=useState(''),[balance,setBalance]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{if(embedded)return;const el=dialog.current;if(open&&el&&!el.open)el.showModal();else if(!open&&el?.open)el.close()},[open,embedded]);
 useEffect(()=>{let active=true;setError('');setQ(null);setSelected('');setResult(null);setDetail('');
  const load=async()=>{try{if(token){const v=await request<Question>('/v1/auth/startup-quiz/v2',{},token);if(!validQuestion(v,true))throw Error('Invalid scored question');if(active){setQ(v);setBalance(v.balance??null)}}
   else{const pack=await request<{questions:Question[]}>('/v1/quiz/quick-practice');const valid=pack.questions.filter(q=>validQuestion(q,false));const next=valid[Math.floor(Math.random()*valid.length)];if(!next)throw Error();if(active)setQ(next)}
  }catch{if(active)setError('Unable to download the quiz. Retry or skip.')}};
  void load();return()=>{active=false}},[token,request,attempt]);
 async function answer(){
  if(!q||!selected||result!==null||lock.current||q.settled)return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(token){const r=scoreResult(await request<unknown>('/v1/auth/startup-quiz/v2/answer',{slot:q.slot,bankVersion:q.bankVersion,questionId:q.id,answer:selected},token));setBalance(r.balance);
    setResult(r.alreadySettled?'Points already recorded.':r.correct?'Correct! +1 point':'Incorrect. −1 point');setDetail(r.alreadySettled?'':[(r.correct?'':'Correct answer: '+r.correctAnswer),r.explanation].filter(Boolean).join(' · '))}
   else{const correct=q.options.find(o=>o.id===q.correctAnswer);setResult(selected===q.correctAnswer?'Correct!':'Incorrect.');setDetail('Correct answer: '+(correct?.text??'')+' · '+(q.explanation??'')+' Sign in to earn points.')}
  }catch(e){if(e&&typeof e==='object'&&'status' in e&&e.status===400){setQ(null);setSelected('');setError('This question is no longer valid. Load a new question; no new score was recorded.')}else setError('Score not confirmed. Retry the answer or reload the question to check its status.')}finally{lock.current=false;setBusy(false)}
 }
 const content=<>
 <div className="startup-header"><h2 id="startup-title">Quick quiz</h2><span>{token?'Learning points':'Practice'}</span></div>
 <p className="startup-rules">{token?'Correct +1 · Incorrect −1 · Skip 0':'Practice mode · Sign in to earn points'}</p>
 {q&&!q.settled&&<><p className="startup-subject">{q.subject}</p><h3>{q.prompt}</h3>{q.image&&<img className="startup-image" src={q.image.data} alt={q.image.alt}/>}
 <div className="startup-options" role="group" aria-label="Answer choices">{q.options.map((o,i)=><button key={o.id} type="button" aria-pressed={selected===o.id} disabled={busy||result!==null} onClick={()=>setSelected(o.id)}><span className="startup-letter">{String.fromCharCode(65+i)}</span><span>{o.text}</span></button>)}</div></>}
 {q?.settled&&<p role="status">Points already recorded for this interval. Try again in a few minutes.</p>}
 {!q&&!error&&<p role="status">Downloading question…</p>}{result!==null&&<div className="startup-feedback" role="status"><strong>{result}</strong><p>{detail}</p></div>}{error&&<p role="alert">{error}</p>}
 <div className="startup-actions">{error&&<button type="button" disabled={busy} onClick={()=>setAttempt(n=>n+1)}>{q?'Load question again':'Retry download'}</button>}{q&&!q.settled&&result===null&&<button type="button" className="startup-submit" disabled={!selected||busy} onClick={()=>void answer()}>{busy?'Checking…':'Submit answer'}</button>}
 <button type="button" className="startup-skip" disabled={busy} onClick={()=>{if(embedded)onDone?.();else setOpen(false)}}>{result!==null||q?.settled?'Continue':'Skip'}</button></div>
 </>;
 return <>{token&&balance!==null&&open&&<p role="status">Activity points: {balance}</p>}{embedded?<section className="startup-quiz live-card">{content}</section>:<dialog ref={dialog} className="startup-quiz live-card" aria-labelledby="startup-title" onCancel={e=>{e.preventDefault();if(!busy)setOpen(false)}} onClose={()=>setOpen(false)}>{content}</dialog>}</>;
}

import {useEffect,useState} from 'react';
import {studyBank} from './studyBank';
type Q={id:string;prompt:string;answer:number};
function shuffle<T>(items:T[]):T[]{const a=[...items];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
export function StudyToPlay(){
 const [band,setBand]=useState(1),[required,setRequired]=useState(3),[minutes,setMinutes]=useState(30),[questions,setQuestions]=useState<Q[]>([]),[index,setIndex]=useState(0),[options,setOptions]=useState<number[]>([]),[feedback,setFeedback]=useState(''),[until,setUntil]=useState<number|null>(null),[now,setNow]=useState(0);
 function choices(q:Q){setOptions(shuffle([q.answer,q.answer+1,q.answer+2,q.answer+3]))}
 function start(){const q=shuffle(studyBank.bands[band].questions).slice(0,required);setQuestions(q);setIndex(0);setFeedback('');choices(q[0]);setUntil(null)}
 function reset(){setQuestions([]);setUntil(null);setFeedback('');setIndex(0)}
 function submit(v:number){if(until!==null||!questions[index])return;if(v!==questions[index].answer){setFeedback('Try again. Take your time.');return}setFeedback('');const next=index+1;setIndex(next);if(next===required){const time=performance.now();setNow(time);setUntil(time+minutes*60000)}else choices(questions[next])}
 useEffect(()=>{if(until===null)return;const t=window.setInterval(()=>setNow(performance.now()),1000);return()=>window.clearInterval(t)},[until]);
 const remaining=until===null?0:Math.max(0,Math.ceil((until-now)/1000));
 return <details className="live-card"><summary><strong>Study to Play · preview</strong></summary><p>Free practice. Web browsers cannot restrict phone apps.</p>
 {until!==null?<><p role="status">{remaining?'Practice access: '+Math.floor(remaining/60)+'m '+remaining%60+'s':'Practice access expired'}</p><button onClick={reset}>End practice / reset</button></>:questions.length?<><p>Correct answers: {index}/{required}</p><progress max={required} value={index}/><h3>{questions[index]?.prompt}</h3>{options.map(v=><button key={v} onClick={()=>submit(v)}>{v}</button>)}<p role="status">{feedback}</p><button onClick={reset}>Exit practice</button></>:<><label>Age band<select value={band} onChange={e=>setBand(Number(e.target.value))}>{studyBank.bands.map((b,i)=><option key={b.id} value={i}>{b.label}</option>)}</select></label><label>Correct answers<select value={required} onChange={e=>setRequired(Number(e.target.value))}>{studyBank.required.map(n=><option key={n}>{n}</option>)}</select></label><label>Access duration<select value={minutes} onChange={e=>setMinutes(Number(e.target.value))}>{studyBank.minutes.map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label><button onClick={start}>Start quiz</button></>}
 <p>Emergency access and basic messaging remain available. No points charged.</p></details>
}

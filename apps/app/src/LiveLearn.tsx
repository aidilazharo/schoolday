import {OfflinePractice} from "./OfflinePractice";
import {useEffect,useRef,useState} from 'react';
import {StartupQuiz} from './StartupQuiz';
import {protectLegacyAssessments,removeUnassignedAssessments,readAssessmentScores,saveAssessmentScore,type AssessmentScope} from './assessmentScoreStore';
import type {LearnModule} from './liveModuleIds';
export {learnModules} from './liveModuleIds';
export type {LearnModule} from './liveModuleIds';
const names={Quiz:'Assessments',Courses:'Courses',Materials:'Resources',Assignments:'Tasks',Grades:'Progress',Research:'Research'};
const kinds={Courses:'courses',Materials:'resources',Assignments:'tasks',Research:'research'} as const;
const statuses={courses:['planned','studying','completed'],resources:['saved','reviewed'],tasks:['pending','in_progress','completed'],research:['idea','researching','completed']};
type Item={id:string;kind:string;title:string;subject:string;notes:string;link:string;dueDate:string;status:string};
type Progress={attempts:number;correct:number;quizPoints:number;counts:{kind:string;total:number;done:number}[];history:{slot:string;correct:boolean;delta:number;created:number}[]};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/learn';
const label=(s:string)=>s.replaceAll('_',' ');
export function LiveLearn({module,token,account,assessmentScope,request,onBack,onQuiz}:{module:LearnModule;token:string;account:string;assessmentScope:AssessmentScope;request:Request;onBack:()=>void;onQuiz:()=>void}){
 return module==='Quiz'?<AssessmentDashboard key={JSON.stringify(assessmentScope)} token={token} account={account} assessmentScope={assessmentScope} request={request} onBack={onBack} onQuiz={onQuiz}/>:<LearningRecords module={module} token={token} request={request} onBack={onBack}/>;
}
function LearningRecords({module,token,request,onBack}:{module:Exclude<LearnModule,'Quiz'>;token:string;request:Request;onBack:()=>void}){
 const kind=module==='Grades'?null:kinds[module];
 const [records,setRecords]=useState<Item[]>([]),[progress,setProgress]=useState<Progress|null>(null),[draft,setDraft]=useState<Item|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError('');setDraft(null);(async()=>{try{if(kind){const r=await request<{records:Item[]}>(root+'/records',undefined,token);if(active)setRecords(r.records.filter(x=>x.kind===kind))}else{const r=await request<Progress>(root+'/progress',undefined,token);if(active)setProgress(r)}}catch(e){if(active)setError(e instanceof Error?e.message:'Unable to load Learn')}finally{if(active)setLoading(false)}})();return()=>{active=false}},[kind,token,revision]);
 async function run(action:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await action()}catch(e){setError(e instanceof Error?e.message:'Unable to save')}finally{setBusy(false)}}
 const field=(key:keyof Item,value:string)=>setDraft(d=>d?{...d,[key]:value}:null);
 return <section className="live-card"><button type="button" onClick={onBack}>‹ Learn</button><h2>{names[module]}</h2>{error&&<p role="alert">{error}</p>}
 {loading?<p>Loading…</p>:kind===null?<>{progress&&<><p>{progress.correct} correct out of {progress.attempts} attempts · {progress.quizPoints} quiz points</p>{progress.attempts>0&&<p>Accuracy: {Math.round(100*progress.correct/progress.attempts)}%</p>}{module==='Grades'&&progress.counts.map(c=><div key={c.kind}><strong>{c.kind}: {c.done}/{c.total}</strong><progress value={c.done} max={Math.max(1,c.total)}/></div>)}<h3>Recent quiz attempts</h3>{progress.history.map(h=><p key={h.slot}>{h.correct?'Correct':'Incorrect'} · {h.delta>0?'+':''}{h.delta} point · {new Date(h.created).toLocaleString()}</p>)}</>}</>:<><p>Private personal learning records, synchronized to your account. Not official school records.</p><button disabled={busy} onClick={()=>setDraft({id:crypto.randomUUID(),kind,title:'',subject:'',notes:'',link:'',dueDate:'',status:statuses[kind][0]})}>Add {kind==='courses'?'course':kind==='resources'?'resource':kind==='tasks'?'task':'research project'}</button>
 {draft&&<form onSubmit={e=>{e.preventDefault();void run(async()=>{const r=await request<{record:Item}>(root+'/save',draft,token);setRecords(old=>[r.record,...old.filter(x=>x.id!==r.record.id)]);setDraft(null)})}}><label>Title<input required maxLength={160} value={draft.title} onChange={e=>field('title',e.target.value)}/></label><label>Subject<input maxLength={160} value={draft.subject} onChange={e=>field('subject',e.target.value)}/></label><label>Notes<textarea maxLength={4000} value={draft.notes} onChange={e=>field('notes',e.target.value)}/></label><label>HTTPS resource or reference<input type="url" maxLength={2048} value={draft.link} onChange={e=>field('link',e.target.value)}/></label><label>Due date<input type="date" value={draft.dueDate} onChange={e=>field('dueDate',e.target.value)}/></label><label>Status<select value={draft.status} onChange={e=>field('status',e.target.value)}>{statuses[kind].map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label><button disabled={busy||!draft.title.trim()}>Save</button><button type="button" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button></form>}
 {records.length?records.map(r=><article key={r.id} className="live-card"><strong>{r.title}</strong><p>{r.subject} · {label(r.status)}</p>{r.dueDate&&<p>Due {r.dueDate}</p>}<p style={{whiteSpace:'pre-wrap'}}>{r.notes}</p>{r.link&&<a href={r.link} target="_blank" rel="noopener noreferrer">Open external resource</a>}<div className="live-actions"><button disabled={busy} onClick={()=>setDraft({...r})}>Edit</button><button disabled={busy} onClick={()=>{if(window.confirm('Delete this private record?'))void run(async()=>{await request(root+'/delete',{id:r.id},token);setRecords(old=>old.filter(x=>x.id!==r.id));if(draft?.id===r.id)setDraft(null)})}}>Delete</button></div></article>):<p>No records yet.</p>}</>}
 <button type="button" disabled={busy||loading} onClick={()=>setRevision(n=>n+1)}>Refresh</button></section>
}

type SubjectQuestion={id:string;subject:string;prompt:string;options:{id:string;text:string}[];correctAnswer:string;explanation:string;minLevel:number;maxLevel:number};
type SubjectPack={levels:{id:number;label:string;typicalAge:number}[];questions:SubjectQuestion[]};
function AssessmentDashboard({token,account,assessmentScope,request,onBack,onQuiz}:{token:string;account:string;assessmentScope:AssessmentScope;request:Request;onBack:()=>void;onQuiz:()=>void}){
 const [archiveStatus,setArchiveStatus]=useState('');
 useEffect(()=>{void protectLegacyAssessments().catch(()=>setArchiveStatus('Could not secure some old results. Retry when device storage is available.'))},[]);
 async function removeOld(){
  if(!window.confirm('Permanently delete all unassigned legacy assessment results on this device? This cannot be undone. Account results will be kept.'))return;
  try{await removeUnassignedAssessments();setArchiveStatus('Unassigned results removed.')}
  catch{setArchiveStatus('Could not remove all unassigned results. Try again.')}
 }
 const [pack,setPack]=useState<SubjectPack|null>(null),[level,setLevel]=useState(1),[subject,setSubject]=useState<string|null>(null),[general,setGeneral]=useState(false),[scores,setScores]=useState<Record<string,number>>({}),[progress,setProgress]=useState<Progress|null>(null);
 const [scoreReady,setScoreReady]=useState(false),[scoreError,setScoreError]=useState('');
 const mounted=useRef(false),scoreRevision=useRef(0);
 useEffect(()=>{mounted.current=true;let active=true;const revision=scoreRevision.current;void readAssessmentScores(assessmentScope).then(value=>{if(active&&revision===scoreRevision.current)setScores(value)}).catch(()=>{if(active)setScoreError('Saved assessment scores are unavailable on this device.')}).finally(()=>{if(active)setScoreReady(true)});return()=>{active=false;mounted.current=false}},[assessmentScope.base,assessmentScope.account,assessmentScope.expiresAt]);
 function recordScore(key:string,score:number){
  const revision=++scoreRevision.current;
  setScores(old=>({...old,[key]:score}));
  void saveAssessmentScore(assessmentScope,key,score).then(saved=>{if(mounted.current&&revision===scoreRevision.current){setScores(saved);setScoreError('')}}).catch(()=>{if(mounted.current&&revision===scoreRevision.current)setScoreError('This score was not saved on this device.')});
 }
 useEffect(()=>{try{const cached=JSON.parse(localStorage.getItem('schoolday.subject-practice.pack')||'null');if(cached?.levels?.length&&cached?.questions?.length)setPack(cached)}catch{}},[]);
 useEffect(()=>{let active=true;let timer:number;const load=async()=>{try{const p=await request<SubjectPack>('/v1/quiz/subject-practice');if(active){setPack(p);try{localStorage.setItem('schoolday.subject-practice.pack',JSON.stringify(p))}catch{}}}catch{}try{const p=await request<Progress>(root+'/progress',undefined,token);if(active)setProgress(p)}catch{}finally{if(active)timer=window.setTimeout(load,20000)}};void load();return()=>{active=false;window.clearTimeout(timer)}},[token,request,general]);
 const questions=pack?.questions.filter(q=>q.minLevel<=level&&q.maxLevel>=level)??[];
 const subjects=[...new Set(questions.map(q=>q.subject))].sort();
 const generalScore=progress&&progress.attempts>0?Math.round(100*progress.correct/progress.attempts)+'%':'—';
 if(general)return <section className="live-card"><button type="button" onClick={()=>setGeneral(false)}>‹ Assessments</button><h2>General knowledge quiz</h2><p>Accuracy: {generalScore}</p><StartupQuiz token={token} request={request} embedded onDone={()=>setGeneral(false)}/></section>;
 if(subject)return <SubjectAssessment key={level+':'+subject} title={subject} questions={questions.filter(q=>q.subject===subject)} onBack={()=>setSubject(null)} onComplete={score=>recordScore(level+':'+subject,score)}/>;
 return <section className="live-card"><button type="button" onClick={onBack}>‹ Learn</button><h2>Assessments</h2><button type="button" onClick={removeOld}>Remove unassigned legacy results</button>{archiveStatus&&<p role="status">{archiveStatus}</p>}{scoreError&&<p role="status">{scoreError}</p>}{account&&<OfflinePractice account={"user:"+account}/>}<button className="live-assessment-row" onClick={()=>setGeneral(true)}><span>General knowledge quiz</span><strong>{generalScore}</strong></button><h3>School subject assessments</h3>{pack?<><label>Year / Form<select value={level} onChange={e=>setLevel(Number(e.target.value))}>{pack.levels.map(l=><option key={l.id} value={l.id}>{l.label} (age {l.typicalAge})</option>)}</select></label>{subjects.map(name=><button className="live-assessment-row" key={name} disabled={!scoreReady} onClick={()=>setSubject(name)}><span>{name}</span><strong>{Number.isFinite(scores[level+':'+name])?scores[level+':'+name]+'%':'Not attempted'}</strong></button>)}</>:<p>Assessments will appear after the first sync.</p>}</section>;
}
function SubjectAssessment({title,questions,onBack,onComplete}:{title:string;questions:SubjectQuestion[];onBack:()=>void;onComplete:(score:number)=>void}){
 const [index,setIndex]=useState(0),[correct,setCorrect]=useState(0),[answer,setAnswer]=useState(''),[result,setResult]=useState<number|null>(null);
 const q=questions[index];
 return <section className="live-card"><button type="button" onClick={onBack}>‹ Assessments</button><h2>{title}</h2>{result!==null?<><h3>{result}%</h3><p>{correct} / {questions.length} correct</p><button onClick={()=>{setIndex(0);setCorrect(0);setAnswer('');setResult(null)}}>Try again</button><button onClick={onBack}>Done</button></>:q?<><progress value={index} max={questions.length}/><p>{index+1}/{questions.length}</p><strong>{q.prompt}</strong>{q.options.map(o=><button type="button" key={o.id} disabled={!!answer} onClick={()=>{if(answer)return;setAnswer(o.id);if(o.id===q.correctAnswer)setCorrect(n=>n+1)}}>{o.text}</button>)}{answer&&<><p>{answer===q.correctAnswer?'Correct!':'Not quite.'} {q.explanation}</p><button type="button" onClick={()=>{if(index+1===questions.length){const score=Math.round(100*correct/questions.length);setResult(score);onComplete(score)}else{setIndex(n=>n+1);setAnswer('')}}}>{index+1===questions.length?'Finish assessment':'Next question'}</button></>}</>:<p>No questions available.</p>}</section>
}

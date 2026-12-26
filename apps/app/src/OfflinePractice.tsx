import {useState} from 'react';
import {readVerifiedOfflineQuiz,saveVerifiedOfflineQuiz} from './offlineSignedQuiz';
import type {QuizIdentity} from './signedQuizVerification';

const catalogues=[
 ['kindergarten','age-5','counting','ms-MY'],
 ['primary','year-5','mathematics','ms-MY'],
 ['secondary','form-3','mathematics','en-MY'],
 ['university','general','research-methods','en-MY']
];
type Question={id:string;type:string;question:string;options:{id:string;text:string}[];correctAnswer:string;explanation:string};
type Quiz=QuizIdentity&{schemaVersion:number;mode:string;title:string;ageRange:{min:number;max:number};rewardPoints:number;questions:Question[]};
function validate(value:unknown){
 const q=value as Quiz;
 const label=(v:unknown)=>typeof v==='string'&&v.trim().length>0;
 function ids(items:{id:string}[]){
  return items.every(x=>label(x.id)&&/^[A-Za-z0-9_-]+$/.test(x.id))&&new Set(items.map(x=>x.id)).size===items.length;
 }
 const {min,max}=q.ageRange;
 if(q.schemaVersion!==1||q.mode!=='practice'||q.rewardPoints!==0||!label(q.title)||
    !Number.isInteger(min)||!Number.isInteger(max)||min<3||min>max||max>120||
    !Array.isArray(q.questions)||!ids(q.questions)||!q.questions.length||q.questions.length>500||
    !q.questions.every(x=>x.type==='multiple_choice'&&label(x.question)&&label(x.explanation)&&
    Array.isArray(x.options)&&x.options.length>=2&&x.options.length<=6&&ids(x.options)&&
    x.options.every(y=>label(y.text))&&x.options.some(y=>y.id===x.correctAnswer)))throw Error('Invalid practice quiz');
 return q;
}

const origin=import.meta.env.VITE_SCHOOLDAY_API_URL;
const pinText=import.meta.env.VITE_SCHOOLDAY_QUIZ_SPKI;
async function download(path:string,limit=2097152){
 const url=origin+path;
 const res=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
 if(res.status!==200||res.url!==url||!res.body)throw Error('Unavailable');
 const reader=res.body.getReader(),data=new Uint8Array(limit);
 let position=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)return data.slice(0,position).buffer;
   data.set(value,position);position+=value.length;
  }
 }finally{await reader.cancel()}
}
async function openPractice(account:string,index:number,online:boolean){
 if(!account||!pinText||!origin||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('Disabled');
 const [educationLevel,grade,subject,language]=catalogues[index];
 const quizId=['MY',grade,subject,language].join('-');
 const identity={country:'MY',educationLevel,grade,subject,language,quizId};
 const reader={pin:Uint8Array.from(atob(pinText),c=>c.charCodeAt(0)).buffer,validateQuiz:validate};
 const namespace=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([origin,account])));
 const storeName='signed';
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{
  const req=indexedDB.open('schoolday.practice.'+Array.from(new Uint8Array(namespace)).join('.'),2);
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(storeName))req.result.createObjectStore(storeName)};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
 });
 try{
  const location={db,storeName};
  if(online){
   const manifest=await download('/v1/manifest.json');
   const signature=await download('/v1/manifest.sig.json',1024);
   const {entries}=JSON.parse(new TextDecoder().decode(manifest));
   const versions=entries.filter((e:QuizIdentity)=>e.quizId===quizId&&Number.isSafeInteger(e.version)&&e.version>0);
   if(versions.length!==1)throw Error('Unavailable');
   const version=versions[0].version;
   const artifact=await download(['/v1/quizzes/MY',educationLevel,grade,subject,language,'v'+version+'.json'].join('/'));
   const result=await saveVerifiedOfflineQuiz(location,reader,{...identity,version},{manifest,signature,artifact});
   if(result.status!=='committed')throw Error('Conflict');
  }
  const key=['MY',educationLevel,grade,subject,language,quizId].join('/');
  const version=await new Promise<number>((resolve,reject)=>{
   const req=db.transaction(storeName).objectStore(storeName).get(key);
   req.onsuccess=()=>resolve(req.result?.checkpoint?.version);req.onerror=()=>reject(req.error);
  });
  const quiz=await readVerifiedOfflineQuiz(location,reader,{...identity,version});
  if(!quiz)throw Error('Unavailable');
  return quiz;
 }finally{db.close()}
}

export function OfflinePractice({account}:{account:string}){
 const [index,select]=useState(0),[quiz,setQuiz]=useState<Quiz>(),[question,next]=useState(0);
 const [busy,setBusy]=useState(false),[message,show]=useState('');
 if(!pinText||!origin||!account)return null;
 async function run(online:boolean,answer?:string){
  if(busy)return;
  setBusy(true);show('');
  try{
   const fresh=await openPractice(account,index,online);
   if(answer&&fresh.version===quiz?.version){
    const q=fresh.questions[question];
    show((answer===q.correctAnswer?'Correct. ':'Try again. ')+q.explanation);
    if(answer===q.correctAnswer)next(question+1);
   }else next(0);
   setQuiz(fresh);
  }catch{setQuiz(undefined);show('Verified quiz unavailable. Reconnect and download again.')}
  finally{setBusy(false)}
 }
 const current=quiz?.questions[question];
 return <fieldset disabled={busy}><legend>Offline practice · no points</legend>
 <select aria-label="Practice topic" value={index} onChange={e=>{select(Number(e.target.value));setQuiz(undefined);show('')}}>
 {catalogues.map((c,i)=><option key={i} value={i}>{c.slice(1).join(' · ')}</option>)}</select>
 <button onClick={()=>void run(true)}>Download quiz</button>
 <button onClick={()=>void run(false)}>Open offline</button>
 <p role="status">{busy?'Verifying…':message}</p>
 {quiz&&<><h3>{quiz.title}</h3><p>{current?.question??'Practice complete'}</p>
 {current?.options.map(o=><button key={o.id} onClick={()=>void run(false,o.id)}>{o.text}</button>)}</>}
 </fieldset>
}

import {useWorldSessionStorage} from './worldSessionStorage';
import {useEffect,useRef,useState} from 'react';
import {bundledPack,reversePack,installPack,openPack,packKey} from './worldPack';

export function CourtDrill({download}:{download?:(signal:AbortSignal)=>Promise<string>}){
 const sessionSaves=useWorldSessionStorage();
 const active=useRef<AbortController|null>(null);
 const [busy,setBusy]=useState(false);
 useEffect(()=>()=>{active.current?.abort();active.current=null},[]);
 const [route,setRoute]=useState<number[]>([]);
 const [step,setStep]=useState(0);
 const [notice,setNotice]=useState('');
 function cancel(){
  active.current?.abort();
  active.current=null;
  setBusy(false);
  setNotice('Download cancelled.');
 }
 async function getReturnPass(){
  if(active.current)return;
  const job=new AbortController();
  active.current=job;
  setBusy(true);
  setNotice('Preparing Return Pass…');
  const timer=setTimeout(()=>job.abort(),10000);
  try{
   const raw=download?await download(job.signal):reversePack;
   if(active.current!==job)return;
   if(job.signal.aborted || raw!==reversePack)throw Error('Invalid pack');
   const next=installPack(sessionSaves,raw);
   setRoute(next);
   setStep(0);
   setNotice('Return Pass ready.');
  }catch{
   if(active.current===job)setNotice('Return Pass unavailable. Saved drill unchanged.');
  }finally{
   clearTimeout(timer);
   if(active.current===job){active.current=null;setBusy(false)}
  }
 }
 function manage(action:'Download'|'Open'|'Remove'){
  try{
   if(action==='Remove')sessionSaves.removeItem(packKey);
   const next=action==='Download'?installPack(sessionSaves,bundledPack):
    action==='Open'?openPack(sessionSaves.getItem(packKey)):null;
   setRoute(next??[]);
   setStep(0);
   setNotice(next?'Drill ready.':action==='Remove'?'Pack removed.':'No valid pack. Download to play.');
  }catch{setNotice('Device storage unavailable.');}
 }
 return <details>
  <summary>Court passing drill</summary>
  <p>Download drill installs the bundled course. Return Pass {download?'downloads from this site':'is included offline'}. Each replaces the shared 1 KB slot. Open starts a fresh round.</p>
  <div className="game-actions">
   {(['Download','Open','Remove'] as const).map(action=>
    <button type="button" disabled={busy} key={action} onClick={()=>manage(action)}>{action} drill</button>)}
   {busy?<button type="button" onClick={cancel}>Cancel download</button>:
    <button type="button" onClick={getReturnPass}>{download?'Download':'Install'} Return Pass</button>}
  </div>
  <p role="status">{notice}</p>
  {step<route.length&&<>
   <p>Pass {step+1} of {route.length}. Choose square {route[step]}.</p>
   <div style={{display:'grid',gridTemplateColumns:'repeat(3, 1fr)',gap:6}}>
    {Array.from({length:9},(_,i)=><button key={i} type="button" aria-label={'Square '+(i+1)} onClick={()=>{
     if(route[step]!==i+1)return setNotice('Try another square.');
     setStep(step+1);
     setNotice(step+1===route.length?'Drill complete. No rewards.':'Pass complete.');
    }}>{i+1}</button>)}
   </div>
  </>}
 </details>;
}

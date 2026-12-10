import {useEffect,useState} from 'react';
export function newerRelease(installed:string,value:unknown):string|null{
 if(!value||typeof value!=='object')return null;
 const {version,commit}=value as {version?:unknown;commit?:unknown};
 if(typeof version!=='string'||typeof commit!=='string'||!/^0\.0\.[1-9]\d*$/.test(version)||!/^0\.0\.[1-9]\d*$/.test(installed)||!/^[a-f0-9]{40}$/.test(commit))return null;
 const next=Number(version.split('.')[2]),current=Number(installed.split('.')[2]);
 return Number.isSafeInteger(next)&&Number.isSafeInteger(current)&&next>current?version:null;
}
export function UpdateNotice({installed}:{installed:string}){
 const [candidate,setCandidate]=useState<string|null>(null);
 const [dismissed,setDismissed]=useState<string|null>(null);
 useEffect(()=>{
  if(!/^0\.0\.[1-9]\d*$/.test(installed))return;
  let disposed=false,busy=false;
  const check=async()=>{
   if(disposed||busy||document.visibilityState!=='visible')return;
   busy=true;
   try{
    const url=new URL(import.meta.env.BASE_URL+'release.json',location.origin);
    if(url.origin!==location.origin)return;
    const r=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(10000)});
    if(r.ok){const available=newerRelease(installed,await r.json());if(!disposed)setCandidate(available)}
   }catch{/* Keep the current app usable when offline. */}finally{busy=false}
  };
  void check();
  const timer=window.setInterval(()=>void check(),300000);
  const visible=()=>void check();
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('online',visible);
  return()=>{disposed=true;window.clearInterval(timer);document.removeEventListener('visibilitychange',visible);window.removeEventListener('online',visible)};
 },[installed]);
 if(!candidate||candidate===dismissed)return null;
 return <aside className="schoolday-update-notice" role="status" aria-live="polite">
  <div><strong>Schoolday update available</strong><small>Version {candidate} · Save any unfinished work before refreshing.</small></div>
  <button type="button" onClick={async()=>{try{await navigator.serviceWorker?.getRegistration()?.then(r=>r?.update())}catch{}location.reload()}}>Update now</button>
  <button type="button" onClick={()=>setDismissed(candidate)}>Later</button>
 </aside>
}

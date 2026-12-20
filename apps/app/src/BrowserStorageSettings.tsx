import {useEffect,useRef,useState} from 'react';
import {clearSchooldayShellCaches,formatStorageBytes,readBrowserStorage,requestBrowserPersistence,type PersistenceRequest,type ShellCacheClearResult,type StorageOverview} from './browserStorage';

const resultText:Record<PersistenceRequest,string>={
 enabled:'Persistent storage is enabled. You can still clear this site’s storage in browser settings.',
 denied:'Persistent storage wasn’t granted. The browser may clear best-effort data.',
 unavailable:'This browser does not offer a persistent storage request here.',
 failed:'Could not request persistent storage. The browser’s setting was not confirmed.',
};
const cacheText:Record<ShellCacheClearResult,string>={
 cleared:'Cached app files cleared.',
 empty:'No cached app files to clear.',
 unavailable:'This browser does not offer app cache clearing here.',
 failed:'Could not confirm that cached app files were cleared.',
};
export function BrowserStorageSettings(){
 const [overview,setOverview]=useState<StorageOverview|null>(null),[loading,setLoading]=useState(true);
 const [requesting,setRequesting]=useState(false),[result,setResult]=useState<PersistenceRequest|null>(null);
 const [confirmClear,setConfirmClear]=useState(false),[clearing,setClearing]=useState(false);
 const [cacheResult,setCacheResult]=useState<ShellCacheClearResult|null>(null);
 const revision=useRef(0),inFlight=useRef(false),cacheConfirmation=useRef(false);
 function cancelCacheClear(){
  cacheConfirmation.current=false;setConfirmClear(false);
 }
 function askCacheClear(){
  if(loading||inFlight.current)return;
  setCacheResult(null);cacheConfirmation.current=true;setConfirmClear(true);
 }
 async function refresh(){
  if(inFlight.current)return;
  const version=++revision.current;
  setLoading(true);setResult(null);
  const next=await readBrowserStorage();
  if(revision.current===version){setOverview(next);setLoading(false)}
 }
 useEffect(()=>{void refresh();return()=>{revision.current++;cacheConfirmation.current=false}},[]);
 async function keepOffline(){
  if(inFlight.current||loading||!overview?.canRequest||overview.persistence==='enabled')return;
  inFlight.current=true;setRequesting(true);setResult(null);setLoading(false);
  const version=++revision.current;
  try{
   const requested=await requestBrowserPersistence();
   if(revision.current!==version)return;
   setResult(requested);
   if(requested==='enabled'||requested==='denied')setOverview(value=>value?{...value,persistence:requested==='enabled'?'enabled':'best-effort'}:value);
   else if(requested==='unavailable')setOverview(value=>value?{...value,canRequest:false}:value);
  }finally{
   inFlight.current=false;
   if(revision.current===version)setRequesting(false);
  }
 }
 async function clearCachedFiles(){
  if(inFlight.current||!cacheConfirmation.current)return;
  cancelCacheClear();inFlight.current=true;setClearing(true);setCacheResult(null);
  const version=++revision.current;
  try{
   let outcome:ShellCacheClearResult='failed';
   try{
    const scope=new URL(import.meta.env.BASE_URL,window.location.origin);
    if(scope.origin===window.location.origin)outcome=await clearSchooldayShellCaches(scope.pathname);
   }catch{/* Scope cannot be resolved; do not delete anything. */}
   if(revision.current!==version)return;
   setCacheResult(outcome);
   const next=await readBrowserStorage();
   if(revision.current===version)setOverview(next);
  }finally{
   inFlight.current=false;
   if(revision.current===version)setClearing(false);
  }
 }
 const usage=overview?.estimate.usage??null,quota=overview?.estimate.quota??null;
 return <section aria-label="Browser storage">
  <p>These estimates apply to this whole site in this browser, not to your account or all device storage.</p>
  {loading?<p role="status">Checking browser storage…</p>:<>
   <p>Estimated usage: {usage===null?'unavailable':formatStorageBytes(usage)}. Estimated quota: {quota===null?'unavailable':formatStorageBytes(quota)}.</p>
   {!result&&!requesting&&<p role="status">{overview?.persistence==='enabled'
    ?'Persistent storage is enabled. You can still clear this site’s storage in browser settings.'
    :overview?.persistence==='best-effort'
     ?'Persistent storage is not enabled. The browser may clear best-effort data.'
     :'Current storage persistence is unknown in this browser.'}</p>}
   {overview?.canRequest===false&&!result&&overview.persistence!=='enabled'&&<p>This browser does not offer a persistent storage request here.</p>}
  </>}
  <button type="button" disabled={loading||requesting||clearing||confirmClear||!overview?.canRequest||overview.persistence==='enabled'} onClick={()=>void keepOffline()}>Keep offline data on this browser</button>
  <button type="button" disabled={loading||requesting||clearing||confirmClear} onClick={()=>void refresh()}>Refresh browser storage</button>
  {requesting&&<p role="status">Requesting persistent storage…</p>}
  {result&&<p role="status">{resultText[result]}</p>}
  <button type="button" disabled={loading||requesting||clearing||confirmClear} onClick={askCacheClear}>Clear cached app files</button>
  {confirmClear&&<div>
   <p>Your pending work stays on this browser. Reconnect and reload before relying on offline access.</p>
   <button type="button" onClick={()=>void clearCachedFiles()}>Confirm clear cached app files</button>
   <button type="button" onClick={cancelCacheClear}>Cancel cache clear</button>
  </div>}
  {clearing&&!cacheResult&&<p role="status">Clearing cached app files…</p>}
  {cacheResult&&<p role="status">{cacheText[cacheResult]}</p>}
 </section>;
}

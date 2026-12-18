import {useEffect,useRef,useState} from 'react';
import {formatStorageBytes,readBrowserStorage,requestBrowserPersistence,type PersistenceRequest,type StorageOverview} from './browserStorage';

const resultText:Record<PersistenceRequest,string>={
 enabled:'Persistent storage is enabled. You can still clear this site’s storage in browser settings.',
 denied:'Persistent storage wasn’t granted. The browser may clear best-effort data.',
 unavailable:'This browser does not offer a persistent storage request here.',
 failed:'Could not request persistent storage. The browser’s setting was not confirmed.',
};
export function BrowserStorageSettings(){
 const [overview,setOverview]=useState<StorageOverview|null>(null),[loading,setLoading]=useState(true);
 const [requesting,setRequesting]=useState(false),[result,setResult]=useState<PersistenceRequest|null>(null);
 const revision=useRef(0),inFlight=useRef(false);
 async function refresh(){
  if(inFlight.current)return;
  const version=++revision.current;
  setLoading(true);setResult(null);
  const next=await readBrowserStorage();
  if(revision.current===version){setOverview(next);setLoading(false)}
 }
 useEffect(()=>{void refresh();return()=>{revision.current++}},[]);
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
  <button type="button" disabled={loading||requesting||!overview?.canRequest||overview.persistence==='enabled'} onClick={()=>void keepOffline()}>Keep offline data on this browser</button>
  <button type="button" disabled={loading||requesting} onClick={()=>void refresh()}>Refresh browser storage</button>
  {requesting&&<p role="status">Requesting persistent storage…</p>}
  {result&&<p role="status">{resultText[result]}</p>}
 </section>;
}

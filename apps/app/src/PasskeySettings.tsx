import {useEffect,useRef,useState} from 'react';
import {browserPasskeysSupported,createBrowserPasskey} from './browserPasskeys';

type Request=<T>(path:string,body?:object,token?:string,expectedAccount?:string)=>Promise<T>;
type Key={id:string;created:number};
const prefix='/v1/auth/passkeys/';
export function PasskeySettings({token,account,request}:{token:string;account:string;request:Request}){
 const [keys,setKeys]=useState<Key[]>([]),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [pending,setPending]=useState<{id:string;action:'enroll'|'remove'}|null>(null),[code,setCode]=useState('');
 const controller=useRef<AbortController|null>(null);
 const call=<T,>(path:string,body:object)=>request<T>(prefix+path,body,token,account);
 async function reload(signal:AbortSignal){const result=await call<{credentials:Key[]}>('list',{});if(!signal.aborted){setKeys(result.credentials);setReady(true)}}
 useEffect(()=>{const control=new AbortController();controller.current=control;void reload(control.signal).catch(()=>{if(!control.signal.aborted)setError('Passkeys are unavailable. Try again later.')});return ()=>{control.abort();controller.current=null}},[token,account]);
 async function run(fn:(signal:AbortSignal)=>Promise<void>){if(busy||!controller.current)return;const signal=controller.current.signal;setBusy(true);setNotice('');setError('');try{await fn(signal)}catch{if(!signal.aborted)setError('Passkey action not confirmed. Start again if needed.')}finally{if(!signal.aborted)setBusy(false)}}
 const start=(action:'enroll'|'remove',id?:string)=>void run(async signal=>{const result=await call<{requestId:string}>('email',{action,...(id?{id}:{})});if(!signal.aborted){setPending({id:result.requestId,action});setCode('');setNotice('A fresh verification code was sent to your account email.')}});
 const confirm=()=>void run(async signal=>{
  if(!pending)return;
  const result=await call<{removed?:boolean;requestId?:string;options?:PublicKeyCredentialCreationOptionsJSON}>('confirm',{requestId:pending.id,code});
  if(signal.aborted)return;
  setPending(null);setCode('');
  if(pending.action==='enroll'){
   if(!result.options||!result.requestId)throw Error('Passkey unavailable');
   const credential=await createBrowserPasskey(result.options,signal);
   if(signal.aborted)return;
   const saved=await call<{enrolled:boolean}>('enroll',{requestId:result.requestId,response:credential.response});
   if(!saved.enrolled)throw Error('Not enrolled');
  }else if(!result.removed)throw Error('Not removed');
  if(!signal.aborted){await reload(signal);setNotice(pending.action==='enroll'?'Passkey added.':'Passkey removed.')}
 });
 return <section aria-label="Passkeys"><h4>Passkeys</h4><p>Optional sign-in method. Adding or removing a passkey requires fresh email verification. Account recovery removes previous passkeys.</p>
 {ready&&<>{keys.length===0&&<p>No registered passkeys.</p>}{keys.map((key,i)=><div key={key.id}><span>Passkey {i+1} · {new Date(key.created).toLocaleDateString()}</span><button type="button" disabled={busy||!!pending} onClick={()=>start('remove',key.id)}>Remove passkey {i+1}</button></div>)}
 <button type="button" disabled={busy||!!pending||!browserPasskeysSupported()} onClick={()=>start('enroll')}>Add passkey</button></>}
 {pending&&<form onSubmit={e=>{e.preventDefault();confirm()}}><label>Passkey verification code<input type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)} maxLength={6} pattern="[0-9]{6}" required disabled={busy}/></label><button disabled={busy||!/^\d{6}$/.test(code)}>Confirm {pending.action==='enroll'?'add':'remove'} passkey</button><button type="button" disabled={busy} onClick={()=>{setPending(null);setCode('');setNotice('')}}>Cancel</button></form>}
 {!ready&&<button type="button" disabled={busy} onClick={()=>void run(reload)}>Retry passkey list</button>}
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</section>
}

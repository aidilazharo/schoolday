import {useState,useEffect,useRef} from 'react';
import './live.css';
import {StartupQuiz} from './StartupQuiz';
import {Wallet} from './Wallet';
import {StudyToPlay} from './StudyToPlay';
import {prepareLiveStore} from './liveStore';
import {queueEncryptedMessage,pendingEncryptedMessages,removeEncryptedMessage} from './encryptedOutbox';
type User={id:string;fullName:string;email:string};
type Session={token:string;user:User};
type Envelope={id:string;sender:string;ciphertext:string;created:number};
type Inbox={accepted:boolean;messages:Envelope[]};
type ServiceStatus={mode:string;capabilities:{accountAuthentication:boolean;accountRegistration:boolean;privateSync:boolean;walletSettlement:boolean};registrationMode:string;serviceHealth?:{database:string;authentication:string;email:string}};
const config=(import.meta.env.VITE_SCHOOLDAY_API_URL||(location.origin==='https://app.schoolday.my'?'https://api.schoolday.my':'')).replace(/\/+$/,'');
const base=(()=>{try{const u=new URL(config);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash?config:''}catch{return ''}})();
const version='v'+(import.meta.env.VITE_SCHOOLDAY_VERSION||'0.0.1');
const hex=(v:Uint8Array)=>Array.from(v,b=>b.toString(16).padStart(2,'0')).join('');
const bytes=(v:string)=>{if(!/^(?:[0-9a-f]{2})+$/i.test(v))throw Error('Invalid pairing or ciphertext');return Uint8Array.from(v.match(/../g)!,x=>parseInt(x,16))};
const utf8=new TextEncoder();
async function api<T>(path:string,body?:object,token?:string):Promise<T>{
 if(!base)throw Error('Account service is not configured.');
 let r:Response;try{r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(20000)});}catch{throw Error('Cannot connect to Schoolday. Check your internet connection or try again shortly.')}
 const v=await r.json().catch(()=>({error:'Schoolday service is temporarily unavailable.'}));if(!r.ok)throw Error(typeof v.error==='string'?v.error:'Request failed');return v as T;
}
async function importKey(secret:string){const b=bytes(secret);if(b.length!==32)throw Error('Invalid pairing key');return crypto.subtle.importKey('raw',b,'AES-GCM',false,['encrypt','decrypt'])}
async function seal(key:CryptoKey,id:string,sender:string,conversation:string,text:string){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf8.encode(conversation+'|'+id+'|'+sender)},key,utf8.encode(text)));
 const result=new Uint8Array(iv.length+c.length);result.set(iv);result.set(c,iv.length);return hex(result);
}
async function open(key:CryptoKey,m:Envelope,conversation:string){try{const b=bytes(m.ciphertext);return new TextDecoder('utf-8',{fatal:true}).decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12),additionalData:utf8.encode(conversation+'|'+m.id+'|'+m.sender)},key,b.slice(12)))}catch{return 'Unable to verify or decrypt message'}}
export function LiveApp(){
 const [localStoreWarning,setLocalStoreWarning]=useState(false);
 const [service,setService]=useState<ServiceStatus|null>(null),[serviceError,setServiceError]=useState(false),[checking,setChecking]=useState(true);
 const statusLock=useRef(false);
 async function refreshService(){if(!base||statusLock.current)return;statusLock.current=true;setChecking(true);try{const v=await api<ServiceStatus>('/v1/auth/status');if(typeof v.capabilities?.accountAuthentication!=='boolean'||typeof v.capabilities?.accountRegistration!=='boolean')throw Error('Invalid service status');setService(v);setServiceError(false)}catch{setService(null);setServiceError(true)}finally{statusLock.current=false;setChecking(false)}}
 useEffect(()=>{if(!base)return;void refreshService();const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refreshService()},60000);const visible=()=>{if(document.visibilityState==='visible')void refreshService()};document.addEventListener('visibilitychange',visible);return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',visible)}},[]);
 const health=service?.serviceHealth;
 const authReady=service?.capabilities.accountAuthentication===true&&(!health||(health.authentication==='ready'&&health.database==='ready'&&health.email!=='not_configured'));
 const dot=!base||serviceError?'red':checking||!health||!authReady||health.email!=='configured'?'amber':'green';
 const dotLabel=dot==='red'?'API unavailable or not configured':checking?'Checking services':!service?.capabilities.accountAuthentication?'Authentication disabled':!health?'API reachable; detailed readiness not verified':!authReady?'Required services unavailable':health.email!=='configured'?'Email configuration unverified':'API, database and authentication ready; email configured';

 useEffect(()=>{void prepareLiveStore().catch(()=>setLocalStoreWarning(true))},[]);
 const [register,setRegister]=useState(false),[fullName,setName]=useState(''),[nric,setNric]=useState(''),[email,setEmail]=useState(''),[adult,setAdult]=useState(false),[consent,setConsent]=useState(false);
 const [challenge,setChallenge]=useState(''),[code,setCode]=useState(''),[session,setSession]=useState<Session|null>(null),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const [pendingCount,setPendingCount]=useState(0);
 const [target,setTarget]=useState(''),[pairing,setPairing]=useState(''),[chat,setChat]=useState<{id:string;key:CryptoKey}|null>(null),[accepted,setAccepted]=useState(false),[messages,setMessages]=useState<{id:string;own:boolean;text:string}[]>([]),[message,setMessage]=useState('');
 async function act(fn:()=>Promise<void>){if(busy)return;setBusy(true);setStatus('');try{await fn()}catch(e){setStatus(e instanceof Error?e.message:'Request failed')}finally{setBusy(false)}}
 useEffect(()=>{if(!chat||!session)return;let stopped=false,timer:number|undefined;
  const poll=async()=>{try{
    const path='/v1/chat/'+chat.id+'/messages';
    const queued=await pendingEncryptedMessages(session.user.id,chat.id);
    if(stopped)return;setPendingCount(queued.length);
    const local=await Promise.all(queued.map(async m=>({id:m.id,own:true,text:await open(chat.key,{id:m.id,sender:session.user.id,ciphertext:m.ciphertext,created:m.created},chat.id)})));
    if(stopped)return;setMessages(previous=>Array.from(new Map([...previous,...local].map(m=>[m.id,m])).values()).slice(-500));
    const v=await api<Inbox>(path,undefined,session.token);
    if(stopped)return;
    setAccepted(v.accepted);
    if(v.accepted)for(const row of queued.slice(0,10)){
      if(stopped)return;
      await api(path,{id:row.id,ciphertext:row.ciphertext},session.token);
      await removeEncryptedMessage(row);
    }
    const decoded=await Promise.all(v.messages.map(async m=>({id:m.id,own:m.sender===session.user.id,text:await open(chat.key,m,chat.id)})));
    if(!stopped){setMessages(previous=>Array.from(new Map([...previous,...decoded].map(m=>[m.id,m])).values()).slice(-500));setPendingCount((await pendingEncryptedMessages(session.user.id,chat.id)).length)}
  }catch{if(!stopped)setStatus('Unable to synchronize. Encrypted pending messages are retained on this device.')}finally{if(!stopped)timer=window.setTimeout(poll,3000)}};
  void poll();return()=>{stopped=true;window.clearTimeout(timer)};
 },[chat,session]);
 function enter(id:string,key:CryptoKey){setAccepted(false);setPendingCount(0);setMessages([]);setChat({id,key})}
 function reset(){setPendingCount(0);setSession(null);setChat(null);setPairing('');setTarget('');setMessages([]);setAccepted(false);setMessage('');setAdult(false);setConsent(false)}
 return <main className="live-shell"><header><strong>schoolday</strong><span className="version-status"><button type="button" className="service-dot-button" aria-label={dotLabel+". Check again"} title={dotLabel} onClick={()=>void refreshService()} disabled={checking}><span className={"service-dot "+dot} aria-hidden="true"/></button><small data-app-version>{version}</small></span></header>
 <StartupQuiz key={session?.token||'guest'} token={session?.token} request={api}/>
 <StudyToPlay/>
 {localStoreWarning&&<p role="status">Local storage unavailable. Online features remain available.</p>}
 {!base&&<p role="alert">Account service is not configured. Ask the Schoolday administrator.</p>}
 {base&&serviceError&&<section className="live-card"><p role="alert">Unable to check account service availability. Try again shortly.</p><button onClick={()=>void refreshService()}>Retry connection</button></section>}
 {service&&!authReady&&<section className="live-card"><p role="status">{service.capabilities.accountAuthentication?'Authentication dependencies are unavailable.':'Account authentication is temporarily unavailable.'}</p><button disabled={checking} onClick={()=>void refreshService()}>Retry connection</button></section>}
 {service?.capabilities.accountAuthentication&&!service.capabilities.accountRegistration&&<p role="status">New registrations are currently closed. Existing users can sign in.</p>}
 {!session?<section className="live-card"><h1>{register?'Register':'Sign in'}</h1>
 {!challenge?<><div className="live-actions"><button type="button" disabled={busy} onClick={()=>setRegister(false)} aria-pressed={!register}>Login</button><button type="button" disabled={busy||service?.capabilities.accountRegistration===false} onClick={()=>setRegister(true)} aria-pressed={register}>Register</button></div>
 <form onSubmit={e=>{e.preventDefault();void act(async()=>{const v=await api<{requestId:string}>(register?'/v1/auth/register':'/v1/auth/login',register?{fullName,nric,email,adult,consent}:{email});setChallenge(v.requestId);setNric('');setStatus('If eligible, a six-digit code has been sent.')})}}>
 {register&&<><label>Full name<input value={fullName} autoComplete="name" onChange={e=>setName(e.target.value)} required maxLength={120}/></label><label>NRIC (12 digits)<input value={nric} type="password" inputMode="numeric" autoComplete="off" onChange={e=>setNric(e.target.value)} required maxLength={14}/></label></>}
 <label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
 {register&&<><p>Adults aged 18 or older can register using a verified email address. NRIC is used for duplicate detection; a keyed digest, not the original number, is stored. Email verification is not NRIC verification.</p><label className="live-check"><input type="checkbox" checked={adult} onChange={e=>setAdult(e.target.checked)} required/>I am 18 or older</label><label className="live-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} required/>I consent to the account data processing described above</label></>}
 <button disabled={!base||busy||!authReady||(register&&(!service?.capabilities.accountRegistration||!adult||!consent))}>Send login code</button></form></>:<form onSubmit={e=>{e.preventDefault();void act(async()=>{setSession(await api<Session>('/v1/auth/verify',{requestId:challenge,code}));setChallenge('');setCode('');setName('');setEmail('');setNric('')})}}><label>Login code<input value={code} onChange={e=>setCode(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}/></label><button disabled={busy}>Verify code</button><button type="button" disabled={busy} onClick={()=>{setChallenge('');setCode('');setStatus('')}}>Use another email or request a new code</button></form>}
 </section>:<><section className="live-card"><h1>{session.user.fullName}</h1><p>{session.user.email}</p><button disabled={busy} onClick={()=>void act(async()=>{reset();await api('/v1/auth/logout',{},session.token)})}>Sign out</button></section>
 {service?.capabilities.walletSettlement&&<Wallet token={session.token} request={api}/>} {(service?.capabilities.privateSync||(service===null&&chat&&accepted))?<><section className="live-card"><h2>Private chat</h2><p>Invite a registered user by email. Share the pairing code privately; it contains the encryption key. Keep it to reopen the chat.</p>
 <label>Recipient email<input value={target} type="email" onChange={e=>setTarget(e.target.value)}/></label><button disabled={busy||!target} onClick={()=>void act(async()=>{const v=await api<{conversationId:string}>('/v1/chat/invite',{email:target},session.token);const secret=hex(crypto.getRandomValues(new Uint8Array(32)));setPairing(v.conversationId+'.'+secret);enter(v.conversationId,await importKey(secret))})}>Create invitation</button>
 <label>Pairing code<textarea value={pairing} onChange={e=>setPairing(e.target.value)}/></label>
 <div className="live-actions"><button disabled={!pairing} onClick={()=>void act(async()=>{await navigator.clipboard.writeText(pairing);setStatus('Pairing code copied. Share privately.')})}>Copy code</button><button disabled={busy||!pairing} onClick={()=>void act(async()=>{const [id,secret,...extra]=pairing.trim().split('.');if(extra.length||!id||!secret)throw Error('Invalid pairing code');const key=await importKey(secret);await api('/v1/chat/join',{conversationId:id},session.token);enter(id,key)})}>Join or reopen conversation</button></div>
 </section>{chat&&<section className="live-card"><h2>{accepted?'Messages':'Recipient has not joined'}</h2>{pendingCount>0&&<p role="status">Pending encrypted messages: {pendingCount}</p>}<div className="live-messages" aria-live="polite">{messages.map(m=><div key={m.id} className={m.own?'own':''}><small>{m.own?'You':'Contact'}</small><p>{m.text}</p></div>)}</div><form onSubmit={e=>{e.preventDefault();void act(async()=>{const text=message.trim();if(!text||utf8.encode(text).length>4096)throw Error('Enter up to 4096 UTF-8 bytes.');const id=crypto.randomUUID();const ciphertext=await seal(chat.key,id,session.user.id,chat.id,text);await queueEncryptedMessage({id,account:session.user.id,conversation:chat.id,ciphertext,created:Date.now()});setMessages(previous=>[...previous,{id,own:true,text}].slice(-500));setPendingCount(n=>n+1);setMessage('');setStatus('Message queued for delivery.')})}}><label>Message<textarea value={message} onChange={e=>setMessage(e.target.value)}/></label><button disabled={busy||!accepted||!message.trim()}>Send</button></form></section>}</>:<p role="status">Messaging and points purchases are not yet available.</p>}</>}
 {status&&<p role="status">{status}</p>}<footer>Schoolday account service. Adult accounts only until guardian authorization and school access are available. Internet required; not an emergency service. Sessions and pairing keys are not saved on this device; pending encrypted messages are.</footer></main>
}

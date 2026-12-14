import {useState,useEffect,useRef,lazy,Suspense} from 'react';
import {LiveConnect} from './LiveConnect';
import {LivePanelBoundary} from './LivePanelBoundary';
import './live.css';
import {StartupQuiz} from './StartupQuiz';
import {LiveNotifications,PushPermissionOnboarding} from './LiveNotifications';
import {PairingQrScanner} from './PairingQrScanner';
import {UpdateNotice} from './UpdateNotice';

import {categories,destinations} from './moduleCatalog';
import {navLabel,modulePaths} from './moduleNavigation';
import {GroupAvatar,institutionLogoChannel} from './GroupAvatar';
import {ChatHeaderActions,ChatComposerControls} from './ChatChrome';
import {CommunityMembers,InstitutionGroupsPage,InstitutionRoomList,InstitutionRoomThread,InstitutionAvatar,institutionDisplayName,roomDisplayName,type Room} from './InstitutionRooms';


import {LiveLeaderboard,PublicNameSetting} from './LiveLeaderboard';
import {PrivateIdentityPreview} from './PrivateIdentityPreview';


import {prepareLiveStore} from './liveStore';
import {readInstitutionCache,writeInstitutionCache,validInstitutionPack,INSTITUTION_REFRESH_MS,type InstitutionPack} from './institutionCache';
import {queueEncryptedMessage,pendingEncryptedMessages,removeEncryptedMessage} from './encryptedOutbox';
import {learnModules,meModules,awardModules,type LearnModule,type MeModule,type AwardModule} from './liveModuleIds';
const LiveTicTacToe=lazy(()=>import('./LiveTicTacToe').then(m=>({default:m.LiveTicTacToe})));
const LivePayments=lazy(()=>import('./LivePayments').then(m=>({default:m.LivePayments})));
const LiveLearn=lazy(()=>import('./LiveLearn').then(m=>({default:m.LiveLearn})));
const LiveMe=lazy(()=>import('./LiveMe').then(m=>({default:m.LiveMe})));
const LiveAwards=lazy(()=>import('./LiveAwards').then(m=>({default:m.LiveAwards})));
const categoryIcons:Record<string,string>={Connect:'M20 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 14-4Z',Learn:'m2 8 10-5 10 5-10 5-10-5Zm4 2v7q6 4 12 0v-7',Campus:'M3 21h18M5 21V9l7-5 7 5v12M10 21v-5h4v5',Achievements:'M12 3a6 6 0 1 0 0 12 6 6 0 1 0 0-12Zm-4 11-2 7 6-3 6 3-2-7',Me:'M12 4a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM4 21v-2a8 8 0 0 1 16 0v2'};
function LiveIcon({name}:{name:string}){return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={categoryIcons[name]||modulePaths[name]||'M4 4h16v16H4z'}/></svg>}
type User={id:string;fullName:string;email:string};
type Session={token:string;expiresAt:number;user:User;welcomePointsGranted?:number};
class ApiError extends Error{constructor(message:string,readonly status:number){super(message)}}
type Envelope={id:string;sender:string;ciphertext:string;created:number};
type Inbox={accepted:boolean;messages:Envelope[]};
type Conversation={id:string;peerEmail:string;accepted:boolean;incoming:boolean;updated:number};
type ServiceStatus={mode:string;capabilities:{accountAuthentication:boolean;accountRegistration:boolean;privateSync:boolean;institutionRooms?:boolean;walletSettlement:boolean};registrationMode:string;serviceHealth?:{database:string;authentication:string;email:string}};
const config=(import.meta.env.VITE_SCHOOLDAY_API_URL||(location.origin==='https://app.schoolday.my'?'https://api.schoolday.my':'')).replace(/\/+$/,'');
const base=(()=>{try{const u=new URL(config);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash?config:''}catch{return ''}})();
const version=(()=>{const declared=import.meta.env.VITE_SCHOOLDAY_VERSION;const source=import.meta.env.VITE_SCHOOLDAY_SOURCE_COMMIT;const expected=import.meta.env.VITE_SCHOOLDAY_VERSION_COMMIT;if(source&&(!/^[a-f0-9]{40}$/.test(source)||source!==expected||!/^0\.0\.[1-9]\d*$/.test(declared||'')))return /^[a-f0-9]{40}$/.test(source)?'Build '+source.slice(0,8):'Version unavailable';return 'v'+(declared||'0.0.1')})();
const releaseNotes=typeof import.meta.env.VITE_SCHOOLDAY_RELEASE_NOTES==='string'?import.meta.env.VITE_SCHOOLDAY_RELEASE_NOTES.split('\n').map((line:string)=>line.trim()).filter(Boolean):[];
const hex=(v:Uint8Array)=>Array.from(v,b=>b.toString(16).padStart(2,'0')).join('');
const bytes=(v:string)=>{if(!/^(?:[0-9a-f]{2})+$/i.test(v))throw Error('Invalid pairing or ciphertext');return Uint8Array.from(v.match(/../g)!,x=>parseInt(x,16))};
const utf8=new TextEncoder();
async function api<T>(path:string,body?:object,token?:string):Promise<T>{
 if(!base)throw Error('Account service is not configured.');
 const file=body instanceof File?body:null;
 const names:Record<string,string>={'image/jpeg':'photo.jpg','image/png':'photo.png','video/mp4':'video.mp4','video/quicktime':'video.mov','application/pdf':'document.pdf'};
 if(file&&!names[file.type])throw Error('Unsupported attachment type.');
 let r:Response;try{r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'X-Schoolday-Client':'web',...(file?{'Content-Type':file.type,'X-Schoolday-Filename':names[file.type]}:body===undefined?{}:{'Content-Type':'application/json'}),...(token&&token!=='cookie'?{Authorization:'Bearer '+token}:{})},body:file??(body===undefined?undefined:JSON.stringify(body)),cache:'no-store',credentials:'include',redirect:'error',signal:AbortSignal.timeout(file?90000:20000)});}catch{throw Error('Cannot connect to Schoolday. Check your internet connection or try again shortly.')}
 const v=await r.json().catch(()=>null);
 if(!r.ok||!v||typeof v!=='object'){
   const reference=typeof v?.reference==='string'&&/^[a-f0-9-]{36}$/.test(v.reference)?' · Reference '+v.reference:'';
   const message=typeof v?.error==='string'?v.error:'Schoolday service returned an unexpected response.';
   throw new ApiError(message+' (HTTP '+r.status+')'+reference,r.status);
 }return v as T;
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
 async function refreshService(){if(!base||statusLock.current)return;statusLock.current=true;setChecking(true);try{const v=await api<ServiceStatus>('/v1/auth/status');if(typeof v.capabilities?.accountAuthentication!=='boolean'||typeof v.capabilities?.accountRegistration!=='boolean')throw Error('Invalid service status');setService(v);setServiceError(false)}catch{setServiceError(true)}finally{statusLock.current=false;setChecking(false)}}
 useEffect(()=>{if(!base)return;void refreshService();const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void refreshService()},60000);const visible=()=>{if(document.visibilityState==='visible')void refreshService()};document.addEventListener('visibilitychange',visible);return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',visible)}},[]);
 const health=service?.serviceHealth;
 const authReady=service?.capabilities.accountAuthentication===true&&(!health||(health.authentication==='ready'&&health.database==='ready'&&health.email!=='not_configured'));
 const dot=!base||serviceError?'red':checking||!health||!authReady||health.email!=='configured'?'amber':'green';
 const dotLabel=dot==='red'?'API unavailable or not configured':checking?'Checking services':!service?.capabilities.accountAuthentication?'Authentication disabled':!health?'API reachable; detailed readiness not verified':!authReady?'Required services unavailable':health.email!=='configured'?'Email configuration unverified':'API, database and authentication ready; email configured';

 useEffect(()=>{void prepareLiveStore().catch(()=>setLocalStoreWarning(true))},[]);
 const [register,setRegister]=useState(false),[fullName,setName]=useState(''),[nric,setNric]=useState(''),[email,setEmail]=useState('');
 const [birthYear,setBirthYear]=useState('');
 const [primaryInstitutionId,setPrimaryInstitutionId]=useState(''),[institutionQuery,setInstitutionQuery]=useState(''),[registrationDirectory,setRegistrationDirectory]=useState<InstitutionPack|null>(null);
 useEffect(()=>{if(!register)return;let active=true;api<InstitutionPack>('/v1/institutions/MY').then(v=>{if(active&&validInstitutionPack(v))setRegistrationDirectory(v)}).catch(()=>{});return()=>{active=false}},[register]);
 const institutionOptions=(registrationDirectory?.institutions??[]).filter(i=>i.id===primaryInstitutionId||i.name.toLowerCase().includes(institutionQuery.trim().toLowerCase())).slice(0,100);
 const [registrationConsent,setRegistrationConsent]=useState(false);
 const nricError=registrationNricError(nric,birthYear);
 useEffect(()=>{setRegistrationConsent(false)},[register,fullName,nric,email,birthYear,primaryInstitutionId]);
 const [paidTheme,setPaidTheme]=useState<string|null>(null);
 const [challenge,setChallenge]=useState(''),[code,setCode]=useState(''),[session,setSession]=useState<Session|null>(null),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const [resendSeconds,setResendSeconds]=useState(0);
 useEffect(()=>{if(resendSeconds<=0)return;const timer=window.setTimeout(()=>setResendSeconds(s=>Math.max(0,s-1)),1000);return()=>window.clearTimeout(timer)},[resendSeconds]);
 const [restoring,setRestoring]=useState(Boolean(base));
 const [pendingCount,setPendingCount]=useState(0);
 const [learnModule,setLearnModule]=useState<LearnModule>('Quiz');
 const [awardModule,setAwardModule]=useState<AwardModule>('Rewards');
 const [meModule,setMeModule]=useState<MeModule>('FamilyControls');
 const [conversations,setConversations]=useState<Conversation[]>([]);
 const [rooms,setRooms]=useState<Room[]>([]),[roomId,setRoomId]=useState(''),[roomError,setRoomError]=useState(''),[roomsLoading,setRoomsLoading]=useState(false);
 const roomCapability=service?.capabilities.institutionRooms===true;
 const [roomRevision,setRoomRevision]=useState(0);
 const pullStart=useRef<{x:number;y:number;id:number}|null>(null);
 useEffect(()=>{
  if(!session||!roomCapability){setRooms([]);setRoomId('');return}
  let active=true,timer:number|undefined;setRoomsLoading(true);
  const poll=async()=>{try{const v=await api<{rooms:Room[]}>('/v1/rooms/list',undefined,session.token);if(active){setRooms(v.rooms);setRoomError('')}}catch(e){if(active){if(e instanceof ApiError&&(e.status===401||e.status===403)){setRooms([]);setRoomId('')}setRoomError('Connection unavailable. Retrying…')}}finally{if(active){setRoomsLoading(false);timer=window.setTimeout(poll,20000)}}};
  void poll();return()=>{active=false;window.clearTimeout(timer)};
 },[session,roomCapability,roomRevision]);
 const activeRoom=rooms.find(r=>r.id===roomId);

 const [listError,setListError]=useState(''),[listLoading,setListLoading]=useState(false),[listRevision,setListRevision]=useState(0);
 const groupSearchRef=useRef<HTMLInputElement>(null);
 const [search,setSearch]=useState(''),[selectedId,setSelectedId]=useState(''),[panel,setPanel]=useState<'chat'|'new'|'profile'|'room'|'groups'|'community'|'modules'|'directory'|'games'|'awards'|'me'|'learn'|'notifications'|'credits'|'versionUpdates'|'contacts'|'meetings'|'rankings'|null>(null),[mobileDetail,setMobileDetail]=useState(false);
 const [menuCategory,setMenuCategory]=useState('Connect'),[submenuCategory,setSubmenuCategory]=useState<string|null>(null),[quizRevision,setQuizRevision]=useState(0);
 const keys=useRef(new Map<string,{key:CryptoKey;code:string}>());
 const messagingAvailable=service?.capabilities.privateSync===true;
 useEffect(()=>{
  if(!session||!messagingAvailable)return;
  let stopped=false,timer:number|undefined;
  setListLoading(true);
  const load=async()=>{try{
   const data=await api<{conversations:Conversation[]}>('/v1/chat/list',undefined,session.token);
   if(!stopped){setConversations(data.conversations);setListError('')}
  }catch{if(!stopped)setListError('Unable to load chats. Check the connection and API deployment.')}
  finally{if(!stopped){setListLoading(false);timer=window.setTimeout(load,20000)}}};
  void load();return()=>{stopped=true;window.clearTimeout(timer)};
 },[session,messagingAvailable,listRevision]);
 function refreshChatList(){if(roomsLoading||listLoading||busy)return;if(roomCapability){setRoomsLoading(true);setRoomRevision(n=>n+1)}if(messagingAvailable){setListLoading(true);setListRevision(n=>n+1)}void refreshService()}
 const selected=conversations.find(c=>c.id===selectedId);
 const filtered=conversations.filter(c=>c.peerEmail.toLowerCase().includes(search.trim().toLowerCase()));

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
 function enter(id:string,key:CryptoKey,code:string){
  keys.current.set(id,{key,code});setPairing(code);setSelectedId(id);setPanel('chat');setMobileDetail(true);
  setAccepted(false);setPendingCount(0);setMessages([]);setMessage('');setChat({id,key});
 }
 function clearChat(){setRoomId('');setChat(null);setSelectedId('');setAccepted(false);setMessages([]);setPendingCount(0);setMessage('');setPairing('');setStatus('')}
 function showPanel(next:'new'|'profile'|'community'|'modules'|'directory'|'games'|'awards'|'me'|'learn'|'notifications'|'credits'|'versionUpdates'|'contacts'|'meetings'|'rankings'){if(next==='modules'){setSubmenuCategory(menuCategory);return}clearChat();setTarget('');setPanel(next);setMobileDetail(true)}
 function selectConversation(c:Conversation){clearChat();setPanel('chat');setSelectedId(c.id);setMobileDetail(true);const saved=keys.current.get(c.id);if(saved)enter(c.id,saved.key,saved.code)}
 async function joinConversation(){
  if(!session)return;
  const code=pairing.trim();const [id,secret,...extra]=code.split('.');
  if(extra.length||!id||!secret||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/).test(id))throw Error('Invalid pairing code');
  if(selectedId&&selectedId!==id)throw Error('This pairing code belongs to a different conversation.');
  const key=await importKey(secret);await api('/v1/chat/join',{conversationId:id},session.token);
  enter(id,key,code);setListRevision(n=>n+1);
 }

 function reset(){setSubmenuCategory(null);setRooms([]);setRoomId('');setRoomError('');keys.current.clear();setConversations([]);setListError('');setSearch('');setSelectedId('');setPanel(null);setMobileDetail(false);setPendingCount(0);setSession(null);setChat(null);setPairing('');setTarget('');setMessages([]);setAccepted(false);setMessage('');}
 useEffect(()=>{
  if(!base||(!restoring&&!session))return;
  let active=true, timer:number|undefined;
  const check=async()=>{try{
    const restored=await api<Session>('/v1/auth/session');
    if(!restored?.user?.id||typeof restored.token!=='string'||!Number.isFinite(restored.expiresAt))throw Error('Invalid session response');
    if(active){if(session&&session.user.id!==restored.user.id)reset();setSession(old=>old?.user.id===restored.user.id&&old.expiresAt===restored.expiresAt?old:restored);setRestoring(false)}
  }catch(e){if(active){if(e instanceof ApiError&&e.status===401){reset();setRestoring(false)}else if(!session){setStatus('Connection unavailable. Retrying saved sign-in…')}}}
  finally{if(active)timer=window.setTimeout(check,session?60000:5000)}};
  void check();return()=>{active=false;window.clearTimeout(timer)};
 },[restoring,session?.user.id,session?.expiresAt]);
 return <main className={"live-shell"+(session?" live-workspace":"")}>
 <UpdateNotice installed={version.startsWith('v')?version.slice(1):''}/>
 {session&&<PushPermissionOnboarding key={session.user.id} token={session.token} account={session.user.id} request={api}/> }
 <StartupQuiz key={(session?.token||'guest')+':'+quizRevision} token={session?.token} request={api}/>
 {localStoreWarning&&<p role="status">Local storage unavailable. Online features remain available.</p>}
 {!base&&<p role="alert">Account service is not configured. Ask the Schoolday administrator.</p>}
 {base&&serviceError&&<section className="live-card"><p role="alert">Unable to check account service availability. Try again shortly.</p><button onClick={()=>void refreshService()}>Retry connection</button></section>}
 {service&&!authReady&&<section className="live-card"><p role="status">{service.capabilities.accountAuthentication?'Authentication dependencies are unavailable.':'Account authentication is temporarily unavailable.'}</p><button disabled={checking} onClick={()=>void refreshService()}>Retry connection</button></section>}
 {service?.capabilities.accountAuthentication&&!service.capabilities.accountRegistration&&<p role="status">New registrations are currently closed. Existing users can sign in.</p>}
 {restoring&&!session?<section className="live-card"><p role="status">Checking your saved sign-in…</p><button type="button" onClick={()=>{setRestoring(false)}}>Use another account</button></section>:!session?<section className="live-card"><div aria-label="Schoolday" style={{fontFamily:"Georgia,serif",fontStyle:"italic",fontWeight:900,fontSize:"2.5rem",letterSpacing:"-0.08em",textAlign:"center",color:"currentColor",margin:"12px 0"}}>Schoolday</div><h1>{register?'Register':'Sign in'}</h1><p className="live-session-note">Verify your email once to stay signed in for up to 30 days. Unused login codes are valid for up to 30 days. Request again to resend the same code.</p>
 {!challenge?<><div className="live-actions"><button type="button" disabled={busy} onClick={()=>setRegister(false)} aria-pressed={!register}>Login</button><button type="button" disabled={busy||service?.capabilities.accountRegistration===false} onClick={()=>setRegister(true)} aria-pressed={register}>Register</button></div>
 <form onSubmit={e=>{e.preventDefault();if(busy||resendSeconds>0||(register&&(!registrationConsent||!!nricError)))return;void act(async()=>{const v=await api<{requestId:string}>(register?'/v1/auth/register':'/v1/auth/login',register?{fullName,nric,email,birthYear:Number(birthYear),primaryInstitutionId,adult:!nricError,consent:registrationConsent}:{email});setChallenge(v.requestId);setNric('');setResendSeconds(60);setStatus('If eligible, a six-digit code has been sent. Check spam or junk mail. If you are new to Schoolday, choose Register.')})}}>
 {register&&<><label>Full name<input value={fullName} autoComplete="name" onChange={e=>setName(e.target.value.toUpperCase())} required maxLength={120}/></label><label>NRIC (12 digits)<input value={nric} type="text" inputMode="numeric" autoComplete="off" onChange={e=>setNric(e.target.value.replace(/[^0-9-]/g,'').slice(0,14))} required maxLength={14}/></label><label>Birth year (YYYY)<input value={birthYear} inputMode="numeric" autoComplete="bday-year" onChange={e=>setBirthYear(e.target.value.replace(/[^0-9]/g,'').slice(0,4))} required maxLength={4}/></label>{nric&&nricError&&<p role="alert">{nricError}</p>}<label>Search primary institution<input type="search" value={institutionQuery} onChange={e=>setInstitutionQuery(e.target.value)}/></label><label>Primary institution (optional)<select value={primaryInstitutionId} onChange={e=>setPrimaryInstitutionId(e.target.value)}><option value="">Not selected</option>{institutionOptions.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label><small>Self-declared affiliation. Your chosen institution may appear with your name if you enable public rankings.</small></>}
 <label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
 {register&&<div className="live-session-note"><label><input type="checkbox" required checked={registrationConsent} onChange={e=>setRegistrationConsent(e.target.checked)} disabled={busy}/> I agree to registration data processing.</label><a href="https://schoolday.my/privacy/" target="_blank" rel="noopener noreferrer">Privacy policy</a></div>}
  <button disabled={!base||busy||resendSeconds>0||!authReady||!email.trim()||(register&&(!registrationConsent||!!nricError||!service?.capabilities.accountRegistration||!fullName.trim()||!/^(?:\d{12}|\d{6}-\d{2}-\d{4})$/.test(nric.trim())))}>{resendSeconds>0?`Request code in ${resendSeconds}s`:'Send login code'}</button></form></>:<form onSubmit={e=>{e.preventDefault();void act(async()=>{const verified=await api<Session>('/v1/auth/verify',{requestId:challenge,code});setSession(verified);if(verified.welcomePointsGranted===100)setStatus('Welcome to Schoolday! You received 100 activity points.');setChallenge('');setCode('');setName('');setEmail('');setNric('');setBirthYear('');setPrimaryInstitutionId('');setInstitutionQuery('')})}}><label>Login code<input value={code} onChange={e=>setCode(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}/></label><button disabled={busy}>Verify code</button>{!register&&<button type="button" disabled={busy||resendSeconds>0} onClick={()=>void act(async()=>{const v=await api<{requestId:string}>('/v1/auth/login',{email});setChallenge(v.requestId);setCode('');setResendSeconds(60);setStatus('If eligible, your login code has been resent. Existing unused codes retain their original expiry.')})}>{resendSeconds>0?`Resend in ${resendSeconds}s`:'Resend same code'}</button>}<button type="button" disabled={busy} onClick={()=>{setChallenge('');setCode('');setStatus('')}} >{resendSeconds>0?`Change email · resend in ${resendSeconds}s`:'Use another email or request a new code'}</button></form>}
 </section>:<div className={"live-chat-workspace"+(mobileDetail?" detail-open":"")+(mobileDetail&&(panel==='room'||panel==='chat')?" conversation-open":"")}>
 <aside className="live-chat-sidebar" aria-label="Chats">
  <div className="live-sidebar-top"><span>{navLabel(menuCategory,'en')}</span><button type="button" className="live-account-shortcut" aria-label="Profile" disabled={busy} onClick={()=>{setMenuCategory('Me');showPanel('profile')}}>{session.user.fullName.slice(0,1).toUpperCase()}</button></div>
  <div className="live-chat-list-heading"><button type="button" disabled={busy||!messagingAvailable} onClick={()=>showPanel('new')} className="live-new-chat">+ New chat</button></div>
  <label className="live-chat-search"><span>Search chats</span><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" ref={groupSearchRef} aria-label="Search groups, institutions or contacts" placeholder="Search groups or institutions" value={search} onChange={e=>setSearch(e.target.value)}/></label>
  <div className="live-chat-list" aria-label="Conversation list" style={{overscrollBehaviorY:"contain"}} onTouchStart={e=>{const t=e.touches[0];pullStart.current=e.touches.length===1&&e.currentTarget.scrollTop<=0&&t?{x:t.clientX,y:t.clientY,id:t.identifier}:null}} onTouchMove={e=>{const start=pullStart.current,t=e.touches[0];if(start&&(!t||e.touches.length!==1||e.currentTarget.scrollTop>0||t.clientY<start.y-8||Math.abs(t.clientX-start.x)>48))pullStart.current=null}} onTouchCancel={()=>{pullStart.current=null}} onTouchEnd={e=>{const start=pullStart.current;pullStart.current=null;const t=Array.from(e.changedTouches).find(t=>t.identifier===start?.id);if(start&&t&&e.currentTarget.scrollTop<=0&&t.clientY-start.y>=72&&t.clientY-start.y>Math.abs(t.clientX-start.x)*1.5)refreshChatList()}}>
   <button type="button" className="live-new-chat" disabled={roomsLoading||listLoading||busy} onClick={refreshChatList}>{roomsLoading||listLoading?"Updating…":"Refresh chats"}</button>
   {roomsLoading&&<p className="live-list-note">Loading institution rooms…</p>}
   {roomError&&<p role="status" className="live-list-note">{roomError}</p>}
   <InstitutionRoomList rooms={rooms} selected={roomId} search={search} onSelect={r=>{clearChat();setRoomId(r.id);setPanel('room');setMobileDetail(true)}}/>
   {roomCapability&&!rooms.length&&!roomsLoading&&!roomError&&<p className="live-list-note">No joined groups yet. Search for a school or university to join.</p>}
   {!roomCapability&&<p className="live-list-note">Institution rooms are not currently enabled.</p>}
   {search.trim().length>=2&&<LiveInstitutionDirectory token={session.token} enabled={roomCapability} queryOverride={search} refreshRevision={roomRevision} joinedIds={rooms.filter(r=>r.id.startsWith('community-')).map(r=>r.institutionId)} onJoined={async id=>{const v=await api<{rooms:Room[]}>('/v1/rooms/list',undefined,session.token);setRooms(v.rooms);clearChat();setSearch('');setRoomId(id);setPanel('room');setMobileDetail(true)}}/>}
   <h2 className="live-private-label">Private chats</h2>
   {listLoading&&<p className="live-list-note">Loading conversations…</p>}
   {listError&&<p className="live-list-note" role="status">{listError} <button type="button" onClick={()=>setListRevision(n=>n+1)}>Retry</button></p>}
   {!messagingAvailable&&<p className="live-list-note">Messaging service is currently unavailable.</p>}
   {filtered.map(c=><button key={c.id} type="button" disabled={busy} className={"live-chat-row"+(c.id===selectedId?" selected":"")} aria-pressed={c.id===selectedId} onClick={()=>selectConversation(c)}>
    <span className="live-contact-avatar" aria-hidden="true">{c.peerEmail.slice(0,1).toUpperCase()}</span>
    <span className="live-contact-label"><strong>{c.peerEmail}</strong><small>{c.accepted?'Private conversation':c.incoming?'Invitation received':'Awaiting acceptance'}</small></span>
    <span className="live-chat-date">{new Date(c.updated).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</span>
   </button>)}
   {!filtered.length&&!listLoading&&!listError&&messagingAvailable&&<p className="live-list-note">{search?'No matching chats.':'No conversations yet. Select New chat to invite a contact.'}</p>}
  </div>
  <nav className="live-chat-navigation" aria-label="Main navigation">
   {categories.filter(category=>category!=='Campus').map(category=><button key={category} type="button" aria-current={menuCategory===category?'page':undefined} disabled={busy} aria-haspopup="dialog" aria-expanded={submenuCategory===category} onClick={()=>setSubmenuCategory(category)}><LiveIcon name={category}/><span>{navLabel(category,'en')}</span></button>)}
  </nav>
 </aside>
 <section className={"live-chat-detail"+(panel==='room'?" schoolday-room-detail":"")} aria-label="Chat workspace">
  <header className="live-detail-heading"><button type="button" className="live-mobile-back" aria-label="Back" disabled={busy} onClick={()=>{if(panel==='groups'){setPanel('room');return}setMobileDetail(false);clearChat();setPanel(null)}}>‹</button><div className="live-room-heading">{panel==='room'&&activeRoom&&<InstitutionAvatar room={activeRoom} size={36}/>}<div><h2>{panel==='groups'?'Groups':panel==='room'?(activeRoom?roomDisplayName(activeRoom):'Room'):panel==='community'?'Community':panel==='profile'?'Profile':panel==='new'?'New chat':panel==='modules'?navLabel(menuCategory,'en'):panel==='directory'?'Find a group':panel==='games'?'Games':panel==='awards'?'Awards':panel==='me'?'Me':panel==='learn'?'Learn':panel==='notifications'?'Notifications':panel==='credits'?'Credits':panel==='versionUpdates'?'Version updates':panel==='contacts'?'Contacts':panel==='meetings'?'Meetings':panel==='rankings'?'Rankings':selected?.peerEmail||''}</h2><small>{panel==='chat'?(chat?(accepted?'Encrypted conversation':'Awaiting acceptance'):'Pairing code required'):panel==='new'?'Invite or join a conversation':panel==='room'?'Group chat':''}</small></div></div>{(panel==='room'||panel==='chat')&&<ChatHeaderActions key={panel+roomId+selectedId}>{panel==='room'&&activeRoom?.id.startsWith('community-')&&<><button type="button" onClick={()=>setPanel('groups')}>Groups</button><CommunityMembers roomId={activeRoom.id} token={session.token} request={api}/></>}</ChatHeaderActions>}</header>
  {panel==='contacts'||panel==='meetings'?<div className="live-detail-scroll"><LiveConnect key={session.user.id+panel} mode={panel} token={session.token} request={api} onBack={()=>showPanel('modules')}/></div>:panel==='versionUpdates'?<div className="live-detail-scroll"><section className="live-card"><button type="button" onClick={()=>showPanel('modules')}>‹ Me</button><h2>Version updates</h2><h3>{version.startsWith('v')?'Version '+version.slice(1):version}</h3><h4>What's new</h4>{releaseNotes.length?<ul>{releaseNotes.map((note:string,i:number)=><li key={i}>{note}</li>)}</ul>:<p>Release notes are unavailable for this build.</p>}</section></div>:panel==='credits'?<div className="live-detail-scroll"><section className="live-card live-credits"><button type="button" onClick={()=>showPanel('modules')}>‹ Me</button><h2>Credits</h2><h3>Schoolday</h3><button type="button" onClick={()=>showPanel('versionUpdates')}>{version.startsWith('v')?'Version '+version.slice(1):version}</button><p>Developed by the Schoolday project.</p><h3>Technology</h3><p>React, TypeScript and Vite (web); Swift and SwiftUI (iOS); Kotlin and Jetpack Compose (Android); Node.js and PostgreSQL (API).</p><p>Thank you to the educators, learners, families, testers and open-source communities supporting Schoolday.</p><a href="https://schoolday.my/" target="_blank" rel="noopener noreferrer">schoolday.my</a></section></div>:panel==='notifications'?<div className="live-detail-scroll"><button type="button" onClick={()=>showPanel('profile')}>‹ Profile</button><LiveNotifications key={session.user.id} token={session.token} account={session.user.id} request={api}/></div>:panel==='learn'?<div className="live-detail-scroll"><LivePanelBoundary key={session.user.id+':LiveLearn'}><Suspense fallback={<p role="status">Loading…</p>}><LiveLearn key={session.user.id+learnModule} module={learnModule} token={session.token} request={api} onBack={()=>showPanel('modules')} onQuiz={()=>setQuizRevision(n=>n+1)}/></Suspense></LivePanelBoundary></div>:panel==='me'?<div className="live-detail-scroll"><LivePanelBoundary key={session.user.id+':LiveMe'}><Suspense fallback={<p role="status">Loading…</p>}><LiveMe key={session.user.id+meModule} module={meModule} token={session.token} request={api} onBack={()=>showPanel('modules')}/></Suspense></LivePanelBoundary></div>:panel==='awards'?<div className="live-detail-scroll"><LivePanelBoundary key={session.user.id+':LiveAwards'}><Suspense fallback={<p role="status">Loading…</p>}><LiveAwards key={session.user.id+awardModule} module={awardModule} token={session.token} request={api} onBack={()=>showPanel('modules')}/></Suspense></LivePanelBoundary></div>:panel==='games'?<div className="live-detail-scroll"><LivePanelBoundary key={session.user.id+':LiveTicTacToe'}><Suspense fallback={<p role="status">Loading…</p>}><LiveTicTacToe token={session.token} request={api}/></Suspense></LivePanelBoundary></div>:panel==='directory'?<LiveInstitutionDirectory token={session.token} enabled={roomCapability} onJoined={async id=>{const v=await api<{rooms:Room[]}>('/v1/rooms/list',undefined,session.token);setRooms(v.rooms);clearChat();setRoomId(id);setPanel('room');setMobileDetail(true)}}/>:panel==='rankings'?<div className="live-detail-scroll"><section className="live-card live-module-menu"><LiveLeaderboard key={session.user.id} token={session.token} request={api}/></section></div>:panel==='groups'?(activeRoom?<div className="live-detail-scroll"><InstitutionGroupsPage key={activeRoom.id} roomId={activeRoom.id} token={session.token} request={api} onBack={()=>setPanel('room')} onOpen={async id=>{const v=await api<{rooms:Room[]}>('/v1/rooms/list',undefined,session.token);setRooms(v.rooms);if(!v.rooms.some(r=>r.id===id))throw Error('Room unavailable');setRoomId(id);setPanel('room')}}/></div>:<p>Institution unavailable.</p>):panel==='room'?(activeRoom?<InstitutionRoomThread key={activeRoom.id} room={activeRoom} token={session.token} request={api}/>:<p className="live-thread-empty">Room unavailable or membership removed.</p>):panel==='community'?<div className="live-detail-scroll"><section className="live-card live-pair-card"><h2>My groups</h2><button type="button" onClick={()=>showPanel('directory')}>Join group</button><InstitutionRoomList rooms={rooms} selected={roomId} search="" onSelect={r=>{clearChat();setRoomId(r.id);setPanel('room');setMobileDetail(true)}}/>{!rooms.length&&<p>No joined groups yet.</p>}</section></div>:panel==='profile'?<div className="live-detail-scroll"><section className="live-card live-profile-card" style={paidTheme===session.user.id?{border:"3px solid #9674c8",background:"#f6efff",color:"#302044"}:undefined}><div className="schoolday-profile-hero"><ProfileAvatar key={session.user.id} token={session.token} initial={session.user.fullName.slice(0,1).toUpperCase()}/><h1>{session.user.fullName.toUpperCase()}</h1><p>{session.user.email}</p><LiveActivityBalance token={session.token}/></div><div className="schoolday-profile-settings"><h3>Preferences</h3><button type="button" onClick={()=>showPanel('notifications')}>Notifications &amp; permissions <span>›</span></button><button type="button" onClick={()=>{clearChat();setPanel(null);setMobileDetail(false);setMenuCategory('Connect')}}>Chats <span>›</span></button><button type="button" onClick={()=>{setMenuCategory('Achievements');showPanel('rankings')}}>Rankings <span>›</span></button></div><div className="schoolday-profile-settings"><h3>Privacy &amp; account</h3><PublicNameSetting token={session.token} request={api}/><PrivateIdentityPreview token={session.token} request={api}/></div><button disabled={busy} onClick={()=>void act(async()=>{try{await api('/v1/auth/logout',{},session.token)}catch(e){if(!(e instanceof ApiError&&e.status===401))throw e}reset()})}>Sign out</button></section><LivePanelBoundary key={session.user.id+':LivePayments'}><Suspense fallback={<p role="status">Loading…</p>}><LivePayments key={session.user.id} token={session.token} request={api} onTheme={enabled=>setPaidTheme(enabled?session.user.id:null)}/></Suspense></LivePanelBoundary></div>:
  panel==='new'?<div className="live-detail-scroll"><section className="live-card live-pair-card"><h2>Invite a contact</h2><p>Enter their registered email address. Share the resulting private pairing code through a trusted channel.</p><label>Recipient email<input value={target} type="email" onChange={e=>setTarget(e.target.value)}/></label>
  <button disabled={busy||!target||!messagingAvailable} onClick={()=>void act(async()=>{const v=await api<{conversationId:string}>('/v1/chat/invite',{email:target},session.token);const secret=hex(crypto.getRandomValues(new Uint8Array(32)));const code=v.conversationId+'.'+secret;enter(v.conversationId,await importKey(secret),code);setConversations(old=>[{id:v.conversationId,peerEmail:target.trim().toLowerCase(),accepted:false,incoming:false,updated:Date.now()},...old]);setListRevision(n=>n+1)})}>Create invitation</button></section>
  <section className="live-card live-pair-card"><h2>Join a conversation</h2><label>Private pairing code<textarea value={pairing} onChange={e=>setPairing(e.target.value)}/></label><PairingQrScanner disabled={busy} onCode={setPairing}/><button disabled={busy||!pairing||!messagingAvailable} onClick={()=>void act(joinConversation)}>Join conversation</button></section></div>:
  panel==='chat'&&!chat?<div className="live-detail-scroll"><section className="live-card live-pair-card"><h2>{selected?.incoming&&!selected.accepted?'Accept invitation':'Unlock conversation'}</h2><p>Enter the pairing code shared privately by your contact. The encryption key is not stored on the server.</p><label>Private pairing code<textarea value={pairing} onChange={e=>setPairing(e.target.value)}/></label><PairingQrScanner disabled={busy} onCode={setPairing}/><button disabled={busy||!pairing||!messagingAvailable} onClick={()=>void act(joinConversation)}>Open chat</button></section></div>:
  panel==='chat'&&chat?<><div className="live-chat-thread" aria-live="polite">
   {!accepted&&<section className="live-card live-pair-card"><h2>Waiting for your contact</h2><p>Share this private pairing code securely. The recipient must accept before you can send messages.</p><label>Pairing code<textarea readOnly value={keys.current.get(chat.id)?.code||''}/></label><button disabled={busy||!pairing} onClick={()=>void act(async()=>{await navigator.clipboard.writeText(keys.current.get(chat.id)?.code||'');setStatus('Pairing code copied. Share privately.')})}>Copy private pairing code</button></section>}
   {accepted&&!messages.length&&<p className="live-thread-empty">No messages yet. Start the conversation.</p>}
   {messages.map(m=><div key={m.id} className={"live-chat-bubble"+(m.own?" own":"")}><small>{m.own?'You':'Contact'}</small><p>{m.text}</p></div>)}
   {pendingCount>0&&<p className="live-thread-note" role="status">Pending encrypted messages: {pendingCount}</p>}
  </div><form className="live-chat-composer" onSubmit={e=>{e.preventDefault();void act(async()=>{const text=message.trim();if(!text||utf8.encode(text).length>4096)throw Error('Enter up to 4096 UTF-8 bytes.');const id=crypto.randomUUID();const ciphertext=await seal(chat.key,id,session.user.id,chat.id,text);await queueEncryptedMessage({id,account:session.user.id,conversation:chat.id,ciphertext,created:Date.now()});setMessages(previous=>[...previous,{id,own:true,text}].slice(-500));setPendingCount(n=>n+1);setMessage('');setStatus('Message queued for delivery.')})}}><ChatComposerControls onDraft={text=>setMessage(previous=>previous.trim()?previous+'\n\n'+text:text)} hasText={!!message.trim()} canSend={!busy&&accepted&&!!message.trim()}><textarea aria-label="Message" placeholder="Write a message…" rows={1} value={message} onChange={e=>setMessage(e.target.value)} disabled={!accepted}/></ChatComposerControls></form></>:
  <div className="live-thread-empty"><h2>Your conversations</h2><p>Choose a chat from the left or invite someone to start messaging.</p><button type="button" className="live-new-chat" disabled={busy||!messagingAvailable} onClick={()=>showPanel('new')}>New chat</button></div>}
 </section>
 {submenuCategory&&<LiveSubmenu category={submenuCategory} onClose={()=>setSubmenuCategory(null)} onCategory={setSubmenuCategory} busy={busy}>
 {submenuCategory==='Achievements'&&<button type="button" onClick={()=>{setMenuCategory('Achievements');setSubmenuCategory(null);showPanel('rankings')}}>Top 10 rankings</button>}
 {destinations(submenuCategory,'',false,undefined,18).map(m=>{const ready=['Chats','Institutions','Profile','Quiz','Games','Calls','Friends',...awardModules,...meModules,...learnModules].includes(m.id);return <button type="button" key={m.id} disabled={!ready} onClick={()=>{setMenuCategory(submenuCategory);setSubmenuCategory(null);if(m.id==='Chats'){clearChat();setPanel(null);setMobileDetail(false)}else if(m.id==='Institutions')showPanel('directory');else if(m.id==='Profile')showPanel('profile');else if(m.id==='Games')showPanel('games');else if(m.id==='Calls')showPanel('meetings');else if(m.id==='Friends')showPanel('contacts');else if((learnModules as readonly string[]).includes(m.id)){setLearnModule(m.id as LearnModule);showPanel('learn')}else if((meModules as readonly string[]).includes(m.id)){setMeModule(m.id as MeModule);showPanel('me')}else if((awardModules as readonly string[]).includes(m.id)){setAwardModule(m.id as AwardModule);showPanel('awards')}else if(m.id==='Quiz')setQuizRevision(n=>n+1)}}><span className="live-module-label"><LiveIcon name={m.id}/>{navLabel(m.id,'en')}</span><small>{ready?({"Chats":"Conversations","Games":"Play & earn","Calls":"Meetings","Friends":"Your contacts","Institutions":"Find groups","Profile":"Your account","Quiz":"Practice","Rewards":"Points balance","Security":"Account settings","Support":"Help center","Calendar":"Upcoming dates","Courses":"Study topics","Materials":"Study resources","Assignments":"Your tasks"} as Record<string,string>)[m.id]??'Open':'In development'}</small></button>})}{submenuCategory==='Connect'&&<><button onClick={()=>{setMenuCategory('Connect');setSubmenuCategory(null);showPanel('directory')}}><span>Join group</span><small>Find institutions</small></button><button onClick={()=>{setMenuCategory('Connect');setSubmenuCategory(null);showPanel('new')}}><span>Private chat</span><small>Encrypted chat</small></button></>}{submenuCategory==='Campus'&&<button onClick={()=>showPanel('community')}>My institutions</button>}
 {submenuCategory==='Me'&&<><button type="button" onClick={()=>{setMenuCategory('Me');setSubmenuCategory(null);showPanel('versionUpdates')}}>{version.startsWith('v')?'Version '+version.slice(1):version}</button><button type="button" onClick={()=>{setMenuCategory('Me');setSubmenuCategory(null);showPanel('credits')}}>Credits</button></>}
 </LiveSubmenu>}
 </div>}
 {status&&<p role="status">{status}</p>}{!session&&<footer className="live-auth-version"><span className="version-status"><button type="button" className="service-dot-button" aria-label={dotLabel+". Check again"} title={dotLabel} onClick={()=>void refreshService()} disabled={checking}><span className={"service-dot "+dot} aria-hidden="true"/></button><small>Service status</small></span></footer>}</main>
}

function LiveInstitutionDirectory({token,enabled,onJoined,queryOverride,joinedIds=[],refreshRevision=0}:{token:string;enabled:boolean;onJoined:(id:string)=>Promise<void>;queryOverride?:string;joinedIds?:string[];refreshRevision?:number}){
 const [joining,setJoining]=useState(''),[joinError,setJoinError]=useState('');
 async function join(id:string){if(joining)return;setJoining(id);setJoinError('');let joined=false;try{const v=await api<{roomId:string}>('/v1/rooms/community/join',{institutionId:id},token);if(typeof v.roomId!=='string'||!/^community-[a-f0-9]{64}$/.test(v.roomId))throw Error('Invalid group response');joined=true;await onJoined(v.roomId)}catch(e){const detail=e instanceof ApiError?(e.status===404&&e.message.startsWith('Room unavailable')?'Group joining is not available on this server (HTTP 404).':e.message):'Check connection and retry.';setJoinError((joined?'Group joined, but opening the room failed: ':'Unable to join group: ')+detail)}finally{setJoining('')}}
 const [pack,setPack]=useState<InstitutionPack|null>(null),[search,setSearch]=useState(''),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setError('');
  async function load(){
   const cached=await readInstitutionCache(base).catch(()=>null);
   if(!active)return;if(cached)setPack(cached.pack);
   if(cached&&retry===0&&refreshRevision===0&&Date.now()-cached.checkedAt>=0&&Date.now()-cached.checkedAt<INSTITUTION_REFRESH_MS)return;
   try{
    const path='/v1/institutions/MY'+(cached?'?version='+encodeURIComponent(cached.pack.version):'');
    const v=await api<unknown>(path);
    if(!active)return;
    const unchanged=!!cached&&typeof v==='object'&&v!==null&&'unchanged' in v&&v.unchanged===true&&'version' in v&&v.version===cached.pack.version;
    const next=unchanged?cached.pack:v;
    if(!validInstitutionPack(next))throw Error('Invalid catalogue');
    if(cached&&cached.pack.coverage!=='featured-only'&&next.coverage==='featured-only')throw Error('Incomplete catalogue');
    setPack(next);
    await writeInstitutionCache(base,{pack:next,checkedAt:Date.now()}).catch(()=>{if(active)setError('Catalogue available for this session; local save failed.')});
   }catch{if(active)setError(cached?'Using saved institutions. Update unavailable.':'Download institutions to search offline. Try again.')}
  }
  void load();return()=>{active=false}
 },[retry,refreshRevision]);
 const query=(queryOverride??search).trim().toLowerCase();const matching=query.length<2?[]:pack?.institutions.filter(x=>{const name=x.name.toLowerCase();const alias=name.replace(/^sekolah menengah kebangsaan /,'smk ').replace(/^sekolah kebangsaan /,'sk ').replace(/^sekolah jenis kebangsaan \(c\) /,'sjkc ').replace(/^sekolah jenis kebangsaan \(t\) /,'sjkt ');return !joinedIds.includes(x.id)&&[name,alias,name.replace(/\(([ct])\)/g,'$1'),x.canonicalName||'',x.state||'',x.code||''].join(' ').toLowerCase().includes(query)})??[];
 return <div className={queryOverride===undefined?"live-detail-scroll":"live-inline-directory"}><section className="live-card live-module-menu"><h2>Find a group</h2><p>Join a school or university community chat. Membership does not verify affiliation.</p>{!enabled&&<p role="status">Group joining is unavailable. The API must enable institution rooms.</p>}{joinError&&<p role="alert">{joinError}</p>}{queryOverride===undefined&&<label>Search schools and universities<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>}{!pack&&!error&&<p>Downloading directory…</p>}{error&&<><p role="alert">{error}</p><button onClick={()=>setRetry(n=>n+1)}>Retry</button></>}{pack&&<><p>{pack.coverage==='featured-only'?'Featured institutions only · Nationwide data pending':pack.institutions.length+' searchable groups · Local search'}</p>{!error&&queryOverride===undefined&&<button type="button" onClick={()=>setRetry(n=>n+1)}>Update directory</button>}{matching.slice(0,250).map(i=><button type="button" className="live-directory-row" key={i.id} disabled={!enabled||!!joining} onClick={()=>void join(i.id)}><GroupAvatar channel={institutionLogoChannel(i.id)} title={institutionDisplayName(i.name)} size={40}/><strong>{institutionDisplayName(i.name).toUpperCase()}</strong><small>{i.kind} · {joining===i.id?'Joining…':'Join'}</small></button>)}{matching.length>250&&<p>Refine your search to see more results.</p>}{query.length<2?<p>Enter at least 2 characters to find a group.</p>:!matching.length&&<p>No matching institutions.</p>}</>}</section></div>
}

function LiveActivityBalance({token}:{token:string}){const [balance,setBalance]=useState<number|null>(null);useEffect(()=>{let active=true;api<{balance:number}>('/v1/auth/activity-points',undefined,token).then(v=>{if(active)setBalance(v.balance)}).catch(()=>{if(active)setBalance(null)});return()=>{active=false}},[token]);return <p>Activity points: {balance??'—'}</p>}

function ProfileAvatar({token,initial}:{token:string;initial:string}){
 type Avatar={state:string;uploadEnabled:boolean;image:string|null};
 const [value,setValue]=useState<Avatar|null>(null),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const picker=useRef<HTMLInputElement>(null),path='/v1/auth/me/avatar';
 async function load(){setValue(await api<Avatar>(path,undefined,token))}
 useEffect(()=>{let active=true;api<Avatar>(path,undefined,token).then(v=>{if(active)setValue(v)}).catch(()=>{if(active)setStatus('Avatar unavailable.')});return()=>{active=false}},[token]);
 useEffect(()=>{if(value?.state!=='pending')return;let active=true;const t=window.setInterval(()=>api<Avatar>(path,undefined,token).then(v=>{if(active)setValue(v)}).catch(()=>{}),4000);return()=>{active=false;clearInterval(t)}},[value?.state,token]);
 async function change(file:File){
  if(busy||!value?.uploadEnabled)return;setBusy(true);setStatus('');
  try{
   if(file.size<1||file.size>10485760||!file.type.startsWith('image/'))throw Error('Select a photo up to 10 MB.');
   const image=await createImageBitmap(file);const side=Math.min(image.width,image.height);
   const canvas=document.createElement('canvas');canvas.width=canvas.height=384;const ctx=canvas.getContext('2d');if(!ctx||!side){image.close();throw Error('Invalid photo')}
   ctx.fillStyle='#fff';ctx.fillRect(0,0,384,384);ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,384,384);image.close();
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));if(!blob||blob.size>262144)throw Error('Photo could not be resized');
   const r=await fetch(base+'/v1/storage/upload',{method:'POST',headers:{'Content-Type':'image/jpeg','X-Schoolday-Filename':'avatar.jpg','X-Schoolday-Client':'web',...(token!=='cookie'?{Authorization:'Bearer '+token}:{})},body:blob,credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(45000)});
   const v=await r.json();if(!r.ok||typeof v.id!=='string')throw Error(v.error||'Upload failed');
   await api(path,{action:'set',fileId:v.id},token);await load();setStatus('');
  }catch(e){setStatus(e instanceof Error?e.message:'Unable to update photo')}finally{setBusy(false)}
 }
 async function remove(){setBusy(true);try{await api(path,{action:'remove'},token);await load();setStatus('Photo removed.')}catch{setStatus('Unable to remove photo.')}finally{setBusy(false)}}
 return <div><button type="button" aria-label="Change profile photo" className={busy||value?.state==='pending'?'schoolday-avatar-progress':undefined} disabled={busy||!value?.uploadEnabled} onClick={()=>picker.current?.click()}>{value?.image?<img src={'data:image/jpeg;base64,'+value.image} alt="Your avatar" style={{width:72,height:72,borderRadius:'50%',objectFit:'cover'}}/>:<span className="live-contact-avatar">{initial}</span>}</button><input ref={picker} type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void change(f)}}/><button type="button" disabled={busy||!value?.uploadEnabled} onClick={()=>picker.current?.click()}>Change photo</button>{value&&value.state!=='none'&&<button type="button" disabled={busy} onClick={()=>void remove()}>Remove photo</button>}{value?.state==='pending'&&<p>Awaiting security scan.</p>}{value?.state==='rejected'&&<p>Photo rejected. Choose another.</p>}{status&&<p role="status">{status}</p>}</div>
}

function registrationNricError(raw:string,yearText:string):string{
 if(!/^(?:\d{12}|\d{6}-\d{2}-\d{4})$/.test(raw.trim()))return 'Enter a valid 12-digit NRIC.';
 const n=raw.trim().replaceAll('-',''),m=Number(n.slice(2,4)),d=Number(n.slice(4,6));
 if(m<1||m>12||d<1||d>new Date(Date.UTC(2000,m,0)).getUTCDate())return 'Invalid NRIC birth date.';
 if(!'01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 74 75 76 77 78 79 82 83 84 85 86 87 88 89 90 91 92 93 98 99'.split(' ').includes(n.slice(6,8)))return 'NRIC birthplace code is not recognized.';
 if(!/^\d{4}$/.test(yearText))return 'Confirm your four-digit birth year.';
 const year=Number(yearText);
 const now=new Date(Date.now()+8*3600000),date=new Date(Date.UTC(year,m-1,d));
 if(year<1900||year%100!==Number(n.slice(0,2))||date.getUTCFullYear()!==year||date.getUTCMonth()!==m-1||date.getUTCDate()!==d||date>now)return 'NRIC birth date and year do not match.';
 const age=now.getUTCFullYear()-year-(now.getUTCMonth()<m-1||now.getUTCMonth()===m-1&&now.getUTCDate()<d?1:0);
 if(age>125)return 'Enter a valid birth year.';
 if(age<18)return 'Registration age requirement not met.';
 return '';
}

function LiveSubmenu({category,onClose,onCategory,busy,children}:{category:string;onClose:()=>void;onCategory:(category:string)=>void;busy:boolean;children:import('react').ReactNode}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close()}},[]);
 return <dialog ref={dialog} className="live-submenu" aria-labelledby="live-submenu-title" onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget)onClose()}}><div className="live-submenu-body"><header><h2 id="live-submenu-title">{navLabel(category,'en')}</h2><button type="button" aria-label="Close submenu" onClick={onClose}>×</button></header><nav aria-label="Submenu">{children}</nav><p className="schoolday-submenu-context">{category==='Connect'?'Find people, groups, games and meetings.':category==='Learn'?'Open learning resources and practice activities.':category==='Achievements'?'View rankings, rewards and your progress.':'Manage your account, settings and support.'}</p></div><nav className="live-submenu-footer" aria-label="Main navigation">{categories.filter(name=>name!=='Campus').map(name=><button type="button" key={name} aria-current={category===name?'page':undefined} disabled={busy} onClick={()=>onCategory(name)}><LiveIcon name={name}/><span>{navLabel(name,'en')}</span></button>)}</nav></dialog>
}

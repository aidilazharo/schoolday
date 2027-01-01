import {browserPasskeysSupported,getBrowserPasskey} from './browserPasskeys';
import {PasskeySettings} from './PasskeySettings';
import {createSessionResultGuard} from './session-result-guard';
import {startSessionRechecks,startupStatusDelay} from './session-recheck';
import {matchesRegistrationInstitution,registrationInstitutionName,registrationInstitutionOptions} from './registrationInstitutionNames';
import {PrivateChatWindow,type ChatLine} from './PrivateChatWindow';
import {useMemo,useState,useEffect,useRef,lazy,Suspense} from 'react';
import {OfflinePractice} from './OfflinePractice';
import {useJoinedRoomMetadata} from './useJoinedRoomMetadata';
import {readJoinedMetadataResponse} from './joinedMetadataTransport';
import {OfflineJoinedRooms} from './OfflineJoinedRooms';
import {LiveConnect} from './LiveConnect';
import {useMenuNotificationCounts} from './useMenuNotificationCounts';
import {menuCountLabel,type MenuCountKey} from './menuNotificationCounts';
import {LiveRoomCalls} from './LiveRoomCalls';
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
import {CommunityMembers,InstitutionGroupsPage,InstitutionRoomList,InstitutionRoomThread,RoomPrivacyInfo,InstitutionAvatar,institutionDisplayName,roomDisplayName,type Room} from './InstitutionRooms';


import {LiveLeaderboard,PublicNameSetting} from './LiveLeaderboard';
import {WebDeviceLogin,WebLinkedDevices} from './WebDeviceLinks';
import {PrivateIdentityPreview} from './PrivateIdentityPreview';


import {prepareLiveStore} from './liveStore';
import {registrationLanguages,authText,nricYears,nricPreview,offlineInstitutions} from './registrationPresentation';
import {createRegistrationDraft,updateRegistrationDraft,consentRegistrationDraft} from './registrationDraft';
import {readInstitutionCache,writeInstitutionCache,catalogueRevision,projectInstitutionPack,INSTITUTION_REFRESH_MS,type InstitutionPack} from './institutionCache';
import {clearAssessmentScores,protectLegacyAssessments} from './assessmentScoreStore';
import {clearGroupJoinQueue,enqueueGroupJoin,readGroupJoinQueue,removeGroupJoin,withGroupJoinDelivery,type JoinQueueScope} from './groupJoinQueue';
import {watchLiveStorage} from './liveStorageCoordination';
import {BrowserStorageSettings} from './BrowserStorageSettings';
import {queueEncryptedMessage,pendingEncryptedMessages,removeEncryptedMessage} from './encryptedOutbox';
import {foregroundChatPolling} from './foregroundChatPolling';
import {listenForOptionalReconnect,requestOptionalReconnect} from './optionalReconnect';
import {learnModules,meModules,awardModules,type LearnModule,type MeModule,type AwardModule} from './liveModuleIds';
const LiveTicTacToe=lazy(()=>import('./LiveTicTacToe').then(m=>({default:m.LiveTicTacToe})));
const LiveLearn=lazy(()=>import('./LiveLearn').then(m=>({default:m.LiveLearn})));
const LiveMe=lazy(()=>import('./LiveMe').then(m=>({default:m.LiveMe})));
const LiveAwards=lazy(()=>import('./LiveAwards').then(m=>({default:m.LiveAwards})));
const categoryIcons:Record<string,string>={Connect:'M20 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 14-4Z',Learn:'m2 8 10-5 10 5-10 5-10-5Zm4 2v7q6 4 12 0v-7',Campus:'M3 21h18M5 21V9l7-5 7 5v12M10 21v-5h4v5',Achievements:'M12 3a6 6 0 1 0 0 12 6 6 0 1 0 0-12Zm-4 11-2 7 6-3 6 3-2-7',Me:'M12 4a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM4 21v-2a8 8 0 0 1 16 0v2'};
const registrationIcons:Record<string,string> = {
 person:'M16 8A4 4 0 1 1 8 8A4 4 0 1 1 16 8ZM4 21v-2a8 8 0 0 1 16 0v2',
 email:'M3 5H21V19H3ZM3 6L12 13L21 6',
 id:'M3 5H21V19H3ZM10 10A2 2 0 1 1 6 10A2 2 0 1 1 10 10ZM5 16Q8 12 11 16M14 10H18M14 14H18',
 search:'M16 10A6 6 0 1 1 4 10A6 6 0 1 1 16 10ZM14.5 14.5L21 21',
 institution:'M3 21H21M5 21V9L12 4L19 9V21M10 21V16H14V21',
 globe:'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12ZM3 12H21M12 3Q4 12 12 21Q20 12 12 3',
 calendar:'M4 6H20V21H4ZM8 3V8M16 3V8M4 11H20',
 shield:'M12 3L20 6V12Q20 18 12 21Q4 18 4 12V6ZM8 12L11 15L16 9',
 document:'M6 3H15L19 7V21H6ZM15 3V8H19M9 12H16M9 16H16',
 send:'M3 4L21 12L3 20L6 12ZM6 12H21',
 code:'M9 3L6 21M18 3L15 21M3 9H21M2 15H20'
};
function RegistrationIcon({name}:{name:string}){return <svg className="schoolday-registration-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={registrationIcons[name]}/></svg>}
function RegistrationLabel({name,children}:{name:string;children:import("react").ReactNode}){return <span className="schoolday-registration-label"><RegistrationIcon name={name}/>{children}</span>}
function LiveIcon({name}:{name:string}){return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={categoryIcons[name]||modulePaths[name]||'M4 4h16v16H4z'}/></svg>}
type User={id:string;fullName:string;email:string};
type Session={token:string;expiresAt:number;user:User;welcomePointsGranted?:number;recovered?:boolean};
class ApiError extends Error{constructor(message:string,readonly status:number){super(message)}}
function retryableReconnect(error:unknown){
 return error instanceof ApiError?[408,425,429].includes(error.status)||error.status>=500:
  error instanceof Error&&error.message.startsWith('Cannot connect to Schoolday.');
}
const reconnectForeground=()=>document.visibilityState==='visible'&&navigator.onLine!==false;
type Envelope={id:string;sender:string;ciphertext:string;created:number};
type Inbox={accepted:boolean;messages:Envelope[];nextBefore?:string|null;nextAfter?:string;hasMore?:boolean};
type Conversation={id:string;peerEmail:string;accepted:boolean;incoming:boolean;updated:number};
type ServiceStatus={mode:string;capabilities:{accountAuthentication:boolean;accountRegistration:boolean;deviceLink?:boolean;passkeys?:boolean;privateSync:boolean;institutionRooms?:boolean;accountBoundGroupJoin?:boolean;offlineRoomMetadata?:boolean;walletSettlement:boolean};registrationMode:string;serviceHealth?:{database:string;authentication:string;email:string}};
const config=(import.meta.env.VITE_SCHOOLDAY_API_URL||(location.origin==='https://app.schoolday.my'?'https://api.schoolday.my':'')).replace(/\/+$/,'');
const base=(()=>{try{const u=new URL(config);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash?config:''}catch{return ''}})();
const version=(()=>{const declared=import.meta.env.VITE_SCHOOLDAY_VERSION;const source=import.meta.env.VITE_SCHOOLDAY_SOURCE_COMMIT;const expected=import.meta.env.VITE_SCHOOLDAY_VERSION_COMMIT;if(source&&(!/^[a-f0-9]{40}$/.test(source)||source!==expected||!/^0\.0\.[1-9]\d*$/.test(declared||'')))return /^[a-f0-9]{40}$/.test(source)?'Build '+source.slice(0,8):'Version unavailable';return 'v'+(declared||'0.0.1')})();
const releaseNotes=typeof import.meta.env.VITE_SCHOOLDAY_RELEASE_NOTES==='string'?import.meta.env.VITE_SCHOOLDAY_RELEASE_NOTES.split('\n').map((line:string)=>line.trim()).filter(Boolean):[];
const hex=(v:Uint8Array)=>Array.from(v,b=>b.toString(16).padStart(2,'0')).join('');
const bytes=(v:string)=>{if(!/^(?:[0-9a-f]{2})+$/i.test(v))throw Error('Invalid pairing or ciphertext');return Uint8Array.from(v.match(/../g)!,x=>parseInt(x,16))};
const utf8=new TextEncoder();
async function api<T>(path:string,body?:object,token?:string,expectedAccount?:string):Promise<T>{
 if(!base)throw Error('Account service is not configured.');
 const file=body instanceof File?body:null;
 const names:Record<string,string>={'image/jpeg':'photo.jpg','image/png':'photo.png','video/mp4':'video.mp4','video/quicktime':'video.mov','application/pdf':'document.pdf'};
 if(file&&!names[file.type])throw Error('Unsupported attachment type.');
 let r:Response;try{r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'X-Schoolday-Client':'web',...(file?{'Content-Type':file.type,'X-Schoolday-Filename':names[file.type]}:body===undefined?{}:{'Content-Type':'application/json'}),...(token&&token!=='cookie'?{Authorization:'Bearer '+token}:{}),...(expectedAccount?{'X-Schoolday-Expected-Account':expectedAccount}:{})},body:file??(body===undefined?undefined:JSON.stringify(body)),cache:'no-store',credentials:'include',redirect:'error',signal:AbortSignal.timeout(file?90000:20000)});}catch{throw Error('Cannot connect to Schoolday. Check your internet connection or try again shortly.')}
 // Preserve HTTP status even for malformed or truncated metadata bodies.
 // Do not buffer arbitrary response data or expose the server error body.
 if(path==='/v1/rooms/joined-metadata/sync'){
  if(!r.ok){await r.body?.cancel().catch(()=>{});throw new ApiError('Room access unavailable.',r.status)}
  try{return await readJoinedMetadataResponse(r) as T}
  catch{throw new ApiError('Schoolday service returned an unexpected metadata response.',r.status)}
 }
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
 const statusWake=useRef<(()=>void)|null>(null);
 const refreshService=()=>statusWake.current?.();
 useEffect(()=>{
  if(!base)return;
  let active=true,failures=0;
  const foreground=()=>document.visibilityState==='visible'&&navigator.onLine!==false;
  const poll=startSessionRechecks(async()=>{
   if(!foreground()){
    if(active){setChecking(false);if(navigator.onLine===false)setServiceError(true)}
    return;
   }
   setChecking(true);
   try{
    const next=await api<ServiceStatus>('/v1/auth/status');
    if(typeof next.capabilities?.accountAuthentication!=='boolean'||typeof next.capabilities?.accountRegistration!=='boolean')throw Error('Invalid service status');
    if(active){failures=0;setService(next);setServiceError(false)}
   }catch{
    if(active){failures=Math.min(5,failures+1);setServiceError(true)}
   }finally{if(active)setChecking(false)}
  },()=>foreground()?startupStatusDelay(failures):60000,{
   set:(callback,delay)=>window.setTimeout(callback,delay),cancel:id=>window.clearTimeout(id),
  });
  statusWake.current=poll.wake;
  const onReturn=()=>{if(foreground())poll.wake()};
  window.addEventListener('online',onReturn);
  document.addEventListener('visibilitychange',onReturn);
  return()=>{
   active=false;statusWake.current=null;poll.stop();
   window.removeEventListener('online',onReturn);
   document.removeEventListener('visibilitychange',onReturn);
  };
 },[]);
 const health=service?.serviceHealth;
 const authReady=service?.capabilities.accountAuthentication===true&&(!health||(health.authentication==='ready'&&health.database==='ready'&&health.email!=='not_configured'));
 const dot=!base||serviceError?'red':checking||!health||!authReady||health.email!=='configured'?'amber':'green';
 const dotLabel=dot==='red'?'API unavailable or not configured':checking?'Checking services':!service?.capabilities.accountAuthentication?'Authentication disabled':!health?'API reachable; detailed readiness not verified':!authReady?'Required services unavailable':health.email!=='configured'?'Email configuration unverified':'API, database and authentication ready; email configured';

 useEffect(()=>{void prepareLiveStore().then(protectLegacyAssessments).catch(()=>setLocalStoreWarning(true))},[]);
 const [registrationDraft,setRegistrationDraft]=useState(createRegistrationDraft);
 const {register,fullName,nric,email,birthYear,primaryInstitutionId,registrationConsent}=registrationDraft;
 const setRegister=(value:boolean)=>setRegistrationDraft(d=>updateRegistrationDraft(d,'register',value));
 const setName=(value:string)=>setRegistrationDraft(d=>updateRegistrationDraft(d,'fullName',value));
 const setNric=(value:string)=>setRegistrationDraft(d=>updateRegistrationDraft(d,'nric',value));
 const setEmail=(value:string)=>setRegistrationDraft(d=>updateRegistrationDraft(d,'email',value));
 const setBirthYear=(value:string)=>setRegistrationDraft(d=>updateRegistrationDraft(d,'birthYear',value));
 const setPrimaryInstitutionId=(value:string)=>setRegistrationDraft(d=>updateRegistrationDraft(d,'primaryInstitutionId',value));
 const setRegistrationConsent=(value:boolean)=>setRegistrationDraft(d=>consentRegistrationDraft(d,value));
 const [authLanguage,setAuthLanguage]=useState(()=>{try{return localStorage.getItem('schoolday.auth.language')||'en'}catch{return 'en'}});
 const tr=(key:string)=>authText(authLanguage,key);
 const birthYears=nricYears(nric,registrationNricError);
 function changeNric(value:string){const n=value.replace(/[^0-9-]/g,'').slice(0,14);const years=nricYears(n,registrationNricError);setRegistrationDraft(d=>updateRegistrationDraft(updateRegistrationDraft(d,'nric',n),'birthYear',years.length===1?years[0]:''))}

 const [institutionQuery,setInstitutionQuery]=useState(''),[registrationDirectory,setRegistrationDirectory]=useState<InstitutionPack|null>(null);
 useEffect(()=>{
  if(!register)return;
  let active=true;
  const reload=()=>readInstitutionCache(base).catch(()=>null);
  const stopWatch=watchLiveStorage(kind=>{if(kind==='catalogue')void reload().then(cached=>{if(active&&cached)setRegistrationDirectory(cached.pack)})});
  void (async()=>{
   const cached=await reload();
   if(active&&cached)setRegistrationDirectory(cached.pack);
   try{
    const pack=projectInstitutionPack(await api<unknown>('/v1/institutions/MY'));
    if(!active||!pack||(cached&&cached.pack.coverage!=='featured-only'&&pack.coverage==='featured-only'))return;
    const accepted=await writeInstitutionCache(base,{pack,checkedAt:Date.now()},catalogueRevision(cached))
      .catch(async()=>await reload()??{pack});
    if(active)setRegistrationDirectory(accepted.pack);
   }catch{/* Retain the last validated copy. */}
  })();
  return()=>{active=false;stopWatch()};
 },[register]);
 const registrationRows=useMemo(()=>searchableInstitutions(registrationDirectory),[registrationDirectory]);
 const institutionOptions=registrationInstitutionOptions(registrationRows,institutionQuery,primaryInstitutionId);
 const nricError=registrationNricError(nric,birthYear);
 const [paidTheme,setPaidTheme]=useState<string|null>(null);
 const [qrLogin,setQrLogin]=useState(false);
 const qrScope=useRef({enabled:false,mode:false});
 qrScope.current={enabled:service?.capabilities.deviceLink===true&&authReady,mode:qrLogin};
 const [challenge,setChallenge]=useState(''),[code,setCode]=useState(''),[session,setSession]=useState<Session|null>(null),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const [recoveryChallenge,setRecoveryChallenge]=useState(false);
 const recoveryEmailInput=useRef<HTMLInputElement>(null);
 const [resendSeconds,setResendSeconds]=useState(0);
 useEffect(()=>{if(resendSeconds<=0)return;const timer=window.setTimeout(()=>setResendSeconds(s=>Math.max(0,s-1)),1000);return()=>window.clearTimeout(timer)},[resendSeconds]);
 const [restoring,setRestoring]=useState(Boolean(base));
 const [sessionResults]=useState(createSessionResultGuard);
 useEffect(()=>{if(qrLogin&&(!authReady||service?.capabilities.deviceLink!==true))sessionResults.invalidate()},[qrLogin,authReady,service?.capabilities.deviceLink,sessionResults]);
 const [pendingCount,setPendingCount]=useState(0);
 const [learnModule,setLearnModule]=useState<LearnModule>('Quiz');
 const [awardModule,setAwardModule]=useState<AwardModule>('Rewards');
 const [meModule,setMeModule]=useState<MeModule>('FamilyControls');
 const [conversations,setConversations]=useState<Conversation[]>([]);
 const [rooms,setRooms]=useState<Room[]>([]),[roomId,setRoomId]=useState(''),[roomError,setRoomError]=useState(''),[roomsLoading,setRoomsLoading]=useState(false);
 const roomCapability=service?.capabilities.institutionRooms===true;
 const accountBoundGroupJoin=service?.capabilities.accountBoundGroupJoin===true;
 const metadataEnabled=roomCapability&&service?.capabilities.offlineRoomMetadata===true;
 const metadata=useJoinedRoomMetadata(base,session,metadataEnabled,api);
 const [roomOffline,setRoomOffline]=useState(false);
 const metadataRef=useRef(metadata);metadataRef.current=metadata;
 const reconnectReady=authReady&&!!session&&session.expiresAt>Date.now();
 const reconnectScope=useRef({ready:reconnectReady,session,roomCapability,accountBoundGroupJoin,privateSync:service?.capabilities.privateSync===true});
 reconnectScope.current={ready:reconnectReady,session,roomCapability,accountBoundGroupJoin,privateSync:service?.capabilities.privateSync===true};
 const [roomRevision,setRoomRevision]=useState(0);
 const pullStart=useRef<{x:number;y:number;id:number}|null>(null);
 useEffect(()=>{
  if(!session||!roomCapability){setRooms([]);setRoomId('');setRoomOffline(false);return}
  let active=true,running=false,wakeAgain=false,timer:number|undefined;
  const foreground=reconnectForeground,scope=groupJoinScope(session);
  const eligible=()=>active&&reconnectScope.current.ready&&reconnectScope.current.session===session&&
   reconnectScope.current.roomCapability&&reconnectScope.current.accountBoundGroupJoin&&session.expiresAt>Date.now();
  async function withPendingJoin(action:()=>void,visibleOnly=false){
   if(!eligible()||(visibleOnly&&!foreground()))return;
   try{
    const ids=await readGroupJoinQueue(scope);
    if(ids.length&&eligible()&&(!visibleOnly||foreground()))action();
   }catch{/* Pending work stays in its own store. */}
  }
  const registerRetainedJoin=()=>{void withPendingJoin(()=>{void requestOptionalReconnect()})};
  const offline=()=>{if(metadataEnabled&&active){setRooms([]);setRoomId('');setRoomOffline(true);setRoomError('')}};
  if(navigator.onLine===false)offline();
  setRoomsLoading(true);
  const poll=async()=>{
   if(!active||running)return;
   window.clearTimeout(timer);
   running=true;
   try{
    if(accountBoundGroupJoin){
     if(foreground())await syncJoinQueue(session,()=>active,foreground,registerRetainedJoin);
     else registerRetainedJoin();
    }
    if(!active)return;
    if(metadataEnabled&&navigator.onLine===false){offline();return}
    const v=await api<{rooms:Room[]}>('/v1/rooms/list',undefined,session.token,metadataEnabled?session.user.id:undefined);
    if(active){if(metadataEnabled&&navigator.onLine===false){offline();return}if(metadataEnabled){metadataRef.current.observeLiveRooms(v.rooms.map(r=>r.id));setRoomOffline(false)}setRooms(v.rooms);setRoomError('')}
   }catch(e){
    if(active){if(e instanceof ApiError&&(e.status===401||e.status===403||e.status===409)){setRooms([]);setRoomId('');if(metadataEnabled){metadataRef.current.retire();setRoomOffline(false)}}else if(metadataEnabled){if(!(e instanceof ApiError))offline();else{setRooms([]);setRoomId('');setRoomOffline(false)}}setRoomError('')}
   }finally{
    running=false;
    if(active){
     setRoomsLoading(false);
     const resumeNow=wakeAgain&&foreground();
     wakeAgain=false;
     timer=window.setTimeout(poll,resumeNow?0:20000);
    }
   }
  };
  const wake=()=>{
   if(!active||!foreground())return;
   if(running){wakeAgain=true;return}
   void poll();
  };
  const stopReconnect=accountBoundGroupJoin?listenForOptionalReconnect(()=>{void withPendingJoin(wake,true)}):()=>{};
  const stopJoinWatch=accountBoundGroupJoin?watchLiveStorage(kind=>{if(kind==='join-queue'&&!foreground())registerRetainedJoin()}):()=>{};
  window.addEventListener('online',wake);
  window.addEventListener('offline',offline);
  document.addEventListener('visibilitychange',wake);
  void poll();
  return()=>{
   active=false;stopReconnect();stopJoinWatch();
   window.clearTimeout(timer);
   window.removeEventListener('online',wake);
   window.removeEventListener('offline',offline);
   document.removeEventListener('visibilitychange',wake);
  };
 },[session,roomCapability,accountBoundGroupJoin,roomRevision,metadataEnabled]);
 async function liveRoomsForAction(owner:Session){
  const v=await api<{rooms:Room[]}>('/v1/rooms/list',undefined,owner.token,metadataEnabled?owner.user.id:undefined);
  if(reconnectScope.current.session!==owner||(metadataEnabled&&navigator.onLine===false))throw Error('Room unavailable; reconnect to continue.');
  if(metadataEnabled){metadataRef.current.observeLiveRooms(v.rooms.map(r=>r.id));setRoomOffline(false)}
  setRooms(v.rooms);return v.rooms;
 }
 const activeRoom=rooms.find(r=>r.id===roomId);

 const [listError,setListError]=useState(''),[listLoading,setListLoading]=useState(false),[listRevision,setListRevision]=useState(0);
 const groupSearchRef=useRef<HTMLInputElement>(null);
 const [groupQuery,setGroupQuery]=useState('');
 const [search,setSearch]=useState(''),[selectedId,setSelectedId]=useState(''),[panel,setPanel]=useState<'chat'|'new'|'profile'|'room'|'groups'|'community'|'modules'|'directory'|'games'|'awards'|'me'|'learn'|'notifications'|'credits'|'versionUpdates'|'contacts'|'meetings'|'rankings'|null>(null),[mobileDetail,setMobileDetail]=useState(false);
 const [menuCategory,setMenuCategory]=useState('Connect'),[submenuCategory,setSubmenuCategory]=useState<string|null>(null),[quizRevision,setQuizRevision]=useState(0);
 const menuCounts=useMenuNotificationCounts(session,submenuCategory,api);
 useEffect(()=>{
  if(panel!=='profile'||!session)return;
  let active=true;
  const owner=session;
  void api<{accountId?:string;themeUnlocked?:boolean}>('/v1/auth/payments',undefined,owner.token).then(v=>{if(active&&reconnectScope.current.session===owner)setPaidTheme(v.accountId===owner.user.id&&v.themeUnlocked===true?owner.user.id:null)}).catch(()=>{if(active&&reconnectScope.current.session===owner)setPaidTheme(null)});
  return()=>{active=false};
 },[panel,session]);

 const keys=useRef(new Map<string,{key:CryptoKey;code:string}>());
 const messagingAvailable=service?.capabilities.privateSync===true;
 useEffect(()=>{
  if(!session||!messagingAvailable||(panel!=='chat'&&panel!=='new'))return;
  let stopped=false,timer:number|undefined;
  setListLoading(true);
  const load=async()=>{try{
   const data=await api<{conversations:Conversation[]}>('/v1/chat/list',undefined,session.token,session.user.id);
   if(!stopped){setConversations(data.conversations);setListError('')}
  }catch{if(!stopped)setListError('')}
  finally{if(!stopped){setListLoading(false);timer=window.setTimeout(load,20000)}}};
  void load();return()=>{stopped=true;window.clearTimeout(timer)};
 },[session,messagingAvailable,listRevision,panel]);
 function refreshChatList(){if(roomsLoading||busy)return;if(roomCapability){setRoomsLoading(true);setRoomRevision(n=>n+1)}void refreshService()}
 const selected=conversations.find(c=>c.id===selectedId);

 const [target,setTarget]=useState(''),[pairing,setPairing]=useState(''),[chat,setChat]=useState<{id:string;key:CryptoKey}|null>(null),[accepted,setAccepted]=useState(false),[messages,setMessages]=useState<{id:string;own:boolean;text:string}[]>([]),[message,setMessage]=useState('');
 const reconnectChat=useRef(chat);reconnectChat.current=chat;
 const requestPrivateReconnect=useRef<((owner:Session,conversation:{id:string;key:CryptoKey})=>void)|null>(null);
 const [historyCursor,setHistoryCursor]=useState<string|null|undefined>(undefined);
 async function loadEarlierChat(activeChat:{id:string;key:CryptoKey},activeSession:Session,cursor:string){
  const path='/v1/chat/'+activeChat.id+'/messages?page=1&before='+encodeURIComponent(cursor);
  const result=await api<Inbox>(path,undefined,activeSession.token,activeSession.user.id);
  if(!result.accepted||result.nextBefore===undefined)throw Error('Older history unavailable');
  const rows=await Promise.all(result.messages.map(async m=>({id:m.id,own:m.sender===activeSession.user.id,text:await open(activeChat.key,m,activeChat.id)})));
  return {messages:rows,nextBefore:result.nextBefore};
 }
 async function act(fn:()=>Promise<void>){if(busy)return;setBusy(true);setStatus('');try{await fn()}catch(e){setStatus(e instanceof Error?e.message:'Request failed')}finally{setBusy(false)}}
 useEffect(()=>{if(!chat||!session)return;let stopped=false,denied=false;
  const currentChat=chat,currentSession=session,conflicts=new Set<string>();
  const eligible=()=>!stopped&&!denied&&reconnectScope.current.ready&&reconnectScope.current.privateSync&&
   reconnectScope.current.session===currentSession&&reconnectChat.current===currentChat&&currentSession.expiresAt>Date.now();
  async function withPendingPrivate(action:()=>void,visibleOnly=false){
   if(!eligible()||(visibleOnly&&!reconnectForeground()))return;
   try{
    const pending=await pendingEncryptedMessages(currentSession.user.id,currentChat.id);
    if(pending.some(row=>!conflicts.has(row.id))&&eligible()&&(!visibleOnly||reconnectForeground()))action();
   }catch{/* Existing foreground polling can recover once storage is readable. */}
  }
  const registerRetainedPrivate=()=>{void withPendingPrivate(()=>{void requestOptionalReconnect()})};
  const afterPrivateEnqueue=(owner:Session,conversation:{id:string;key:CryptoKey})=>{
   if(owner===currentSession&&conversation===currentChat&&!reconnectForeground()&&eligible())void requestOptionalReconnect();
  };
  requestPrivateReconnect.current=afterPrivateEnqueue;
  let after:string|undefined,burst=0;
  const poll=async()=>{let catchUp=false,hasPending=false;try{
    const path='/v1/chat/'+chat.id+'/messages';
    const queued=await pendingEncryptedMessages(session.user.id,chat.id);
    if(stopped)return 3000;hasPending=queued.some(row=>!conflicts.has(row.id));setPendingCount(queued.length);
    if(hasPending&&!reconnectForeground()&&eligible())void requestOptionalReconnect();
    const local=await Promise.all(queued.map(async m=>({id:m.id,own:true,text:await open(chat.key,{id:m.id,sender:session.user.id,ciphertext:m.ciphertext,created:m.created},chat.id)})));
    if(stopped)return 3000;setMessages(previous=>Array.from(new Map([...previous,...local].map(m=>[m.id,m])).values()).slice(-500));
    const v=await api<Inbox>(path+(after?'?after='+encodeURIComponent(after):'?page=1'),undefined,session.token,session.user.id);
    if(stopped)return 3000;
    denied=!v.accepted;setAccepted(v.accepted);
    if(!v.accepted){after=undefined;burst=0;return 3000}
    if(!after&&v.messages.length)setHistoryCursor(last=>last==null?v.nextBefore:last);
    const decoded=await Promise.all(v.messages.map(async m=>({id:m.id,own:m.sender===session.user.id,text:await open(chat.key,m,chat.id)})));
    if(stopped)return 3000;
    setMessages(previous=>Array.from(new Map([...previous,...decoded].map(m=>[m.id,m])).values()).slice(-500));
    catchUp=v.hasMore===true&&!!v.nextAfter&&v.nextAfter!==after;
    after=v.nextAfter;
    for(const row of queued.filter(item=>!conflicts.has(item.id)).slice(0,10)){
      if(stopped)return 3000;
      if(reconnectScope.current.session!==currentSession||reconnectChat.current!==currentChat||currentSession.expiresAt<=Date.now())break;
      try{await api(path,{id:row.id,ciphertext:row.ciphertext},session.token,session.user.id)}
      catch(error){
        if(!stopped&&error instanceof ApiError&&error.status===409&&error.message==='Message ID conflict (HTTP 409)'){
          conflicts.add(row.id);setStatus('A pending message conflicts with a server record. Reopen this chat to retry.');continue;
        }
        throw error;
      }
      await removeEncryptedMessage(row);
    }
    const pending=await pendingEncryptedMessages(session.user.id,chat.id);
    if(!stopped){setPendingCount(pending.length);if(pending.some(row=>!conflicts.has(row.id))&&eligible())void requestOptionalReconnect()}
  }catch(error){if(!stopped){if(hasPending&&retryableReconnect(error))registerRetainedPrivate();setStatus('');if(error instanceof ApiError&&error.status===400&&after){after=undefined;catchUp=false}if(error instanceof ApiError&&[401,403,404,409].includes(error.status)){denied=true;after=undefined;catchUp=false;setAccepted(false);setMessages([]);setHistoryCursor(undefined)}}}
  burst=catchUp&&burst<3?burst+1:0;
  return burst?250:3000;
  };
  const polling=foregroundChatPolling(poll,{set:(callback,delay)=>window.setTimeout(callback,delay),clear:timer=>window.clearTimeout(timer)});
  const onVisible=()=>{if(document.visibilityState==='visible')polling.wake()};
  const onPageShow=(event:PageTransitionEvent)=>{if(event.persisted)onVisible()};
  const stopReconnect=listenForOptionalReconnect(()=>{void withPendingPrivate(()=>polling.wake(),true)});
  window.addEventListener('online',onVisible);
  document.addEventListener('visibilitychange',onVisible);
  window.addEventListener('pageshow',onPageShow);
  polling.wake();
  return()=>{
   stopped=true;stopReconnect();
   if(requestPrivateReconnect.current===afterPrivateEnqueue)requestPrivateReconnect.current=null;
   polling.stop();
   window.removeEventListener('online',onVisible);
   document.removeEventListener('visibilitychange',onVisible);
   window.removeEventListener('pageshow',onPageShow);
  };
 },[chat,session]);
 // Capture at render so even a child callback invoked after reset keeps its original scope.
 const pairingSessionCurrent=sessionResults.snapshot();
 function enter(id:string,key:CryptoKey,code:string){
  if(!pairingSessionCurrent())return false;
  keys.current.set(id,{key,code});setPairing(code);setSelectedId(id);setPanel('chat');setMobileDetail(true);
  setAccepted(false);setPendingCount(0);setMessages([]);setHistoryCursor(undefined);setMessage('');setChat({id,key});return true;
 }
 function clearChat(){setRoomId('');setChat(null);setSelectedId('');setAccepted(false);setMessages([]);setHistoryCursor(undefined);setPendingCount(0);setMessage('');setPairing('');setStatus('')}
 function showPanel(next:'new'|'profile'|'community'|'modules'|'directory'|'games'|'awards'|'me'|'learn'|'notifications'|'credits'|'versionUpdates'|'contacts'|'meetings'|'rankings'){if(next==='modules'){setSubmenuCategory(menuCategory);return}clearChat();setTarget('');setPanel(next);setMobileDetail(true)}
 async function joinConversation(){
  if(!session)return;
  const code=pairing.trim();const [id,secret,...extra]=code.split('.');
  if(extra.length||!id||!secret||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/).test(id))throw Error('Invalid pairing code');
  if(selectedId&&selectedId!==id)throw Error('This pairing code belongs to a different conversation.');
  const key=await importKey(secret);if(!pairingSessionCurrent())return;await api('/v1/chat/join',{conversationId:id},session.token,session.user.id);
  if(!enter(id,key,code))return;setListRevision(n=>n+1);
 }

 function requestRecovery(){
  if(busy||resendSeconds>0||!authReady||!email.trim())return;
  // Recovery is a separate button, so it must invoke the same native
  // email validation that normal form submission gets automatically.
  if(recoveryEmailInput.current&&!recoveryEmailInput.current.reportValidity())return;
  void act(async()=>{const v=await api<{requestId:string}>('/v1/auth/recover',{email});
   setRecoveryChallenge(true);setChallenge(v.requestId);setCode('');setResendSeconds(60);
   setStatus('If eligible, a recovery code has been sent. Check your email.');
  });
 }
 function reset(){sessionResults.invalidate();metadataRef.current.retire();setRoomOffline(false);if(session){void clearGroupJoinQueue(groupJoinScope(session)).catch(()=>{});void clearAssessmentScores({base,account:session.user.id,expiresAt:session.expiresAt}).catch(()=>{})}setSubmenuCategory(null);setRooms([]);setRoomId('');setRoomError('');keys.current.clear();setConversations([]);setListError('');setSearch('');setSelectedId('');setPanel(null);setMobileDetail(false);setPendingCount(0);setSession(null);setQrLogin(false);setChat(null);setPairing('');setTarget('');setMessages([]);setAccepted(false);setMessage('');}
 useEffect(()=>{
  if(!base||(!restoring&&!session))return;
  let active=true,failures=0;
  const validate=sessionResults.bind();
  const foreground=()=>document.visibilityState==='visible'&&navigator.onLine!==false;
  const check=()=>{
   if(!foreground())return Promise.resolve();
   return validate(async()=>{
    const restored=await api<Session>('/v1/auth/session');
    if(!restored?.user?.id||typeof restored.user.fullName!=='string'||typeof restored.user.email!=='string'||
       typeof restored.token!=='string'||!restored.token||!Number.isFinite(restored.expiresAt)||restored.expiresAt<=Date.now())throw Error('Invalid session response');
    return restored;
   },{
    onSuccess(restored){
     if(!active)return;
     failures=0;
     if(session&&session.user.id!==restored.user.id)reset();
     else if(session&&session.expiresAt!==restored.expiresAt)void clearAssessmentScores({base,account:session.user.id,expiresAt:session.expiresAt}).catch(()=>{});
     // A profile correction can arrive without a new cookie or expiry.
     setSession(old=>old?.user.id===restored.user.id&&old.expiresAt===restored.expiresAt&&old.token===restored.token&&
       old.user.fullName===restored.user.fullName&&old.user.email===restored.user.email?old:restored);
     setRestoring(false);
    },
    onFailure(e){
     if(!active)return;
     if(e instanceof ApiError&&e.status===401){reset();setRestoring(false);return}
     failures=Math.min(5,failures+1);
     if(!session)setStatus('Connection unavailable. Retrying saved sign-in…');
    },
    onSettled(){},
   });
  };
  const poll=startSessionRechecks(check,()=>foreground()?startupStatusDelay(failures):60000,{
    set:(callback,delay)=>window.setTimeout(callback,delay),
    cancel:id=>window.clearTimeout(id),
  });
  const wake=()=>{if(document.visibilityState==='visible'&&navigator.onLine!==false)poll.wake()};
  // A history-cache restore can revive this mounted tree without a new
  // initial check. Ordinary page loads already validate on mount.
  const restoreFromHistory=(event:PageTransitionEvent)=>{if(event.persisted)wake()};
  window.addEventListener('focus',wake);window.addEventListener('online',wake);
  window.addEventListener('pageshow',restoreFromHistory);
  document.addEventListener('visibilitychange',wake);
  return()=>{
    active=false;poll.stop();
    window.removeEventListener('focus',wake);window.removeEventListener('online',wake);
    window.removeEventListener('pageshow',restoreFromHistory);
    document.removeEventListener('visibilitychange',wake);
  };
 },[restoring,session?.user.id,session?.expiresAt,sessionResults]);
 return <main className={"live-shell"+(session?" live-workspace":"")}>
 <UpdateNotice installed={version.startsWith('v')?version.slice(1):''}/>
 {session&&<PushPermissionOnboarding key={session.user.id} token={session.token} account={session.user.id} request={api}/> }
 <StartupQuiz key={(session?.token||'guest')+':'+quizRevision} token={session?.token} request={api}/>
 {localStoreWarning&&<p role="status">Local storage unavailable. Online features remain available.</p>}
 {!base&&<p role="alert">Account service is not configured. Ask the Schoolday administrator.</p>}
 {base&&serviceError&&<section className="live-card"><p role="alert">Unable to check account service availability. Try again shortly.</p><button disabled={checking} onClick={()=>void refreshService()}>Retry connection</button></section>}
 {service&&!authReady&&<section className="live-card"><p role="status">{service.capabilities.accountAuthentication?'Authentication dependencies are unavailable.':'Account authentication is temporarily unavailable.'}</p><button disabled={checking} onClick={()=>void refreshService()}>Retry connection</button></section>}
 {service?.capabilities.accountAuthentication&&!service.capabilities.accountRegistration&&<p role="status">New registrations are currently closed. Existing users can sign in.</p>}
 {!session&&import.meta.env.VITE_SCHOOLDAY_QUIZ_SPKI&&<details className="live-card"><summary>Public offline practice on this device</summary><p>Anyone using this device can open these downloads. Account downloads stay separate.</p><OfflinePractice account="public-device"/></details>}
 {restoring&&!session?<section className="live-card"><p role="status">Checking your saved sign-in…</p><button type="button" onClick={()=>{sessionResults.invalidate();setRestoring(false)}}>Use another account</button></section>:!session?<section className="live-card schoolday-registration-card"><div className="schoolday-registration-wordmark" aria-label="Schoolday">Schoolday</div><h1 className="schoolday-registration-sr-only">{tr(register?'Register':'Sign in')}</h1>
 {qrLogin?<WebDeviceLogin request={api} enabled={service?.capabilities.deviceLink===true&&authReady} onExit={()=>{sessionResults.invalidate();setQrLogin(false)}} onSignedIn={async expectedEmail=>{
  if(!qrScope.current.enabled||!qrScope.current.mode)throw Error('Device linking unavailable');
  await sessionResults.bind()(async()=>{
   const restored=await api<Session>('/v1/auth/session');
   if(restored.token!=='cookie'||restored.user.email.toLowerCase()!==expectedEmail||!restored.user.id||restored.expiresAt<=Date.now())throw Error('Invalid session');
   return restored;
  },{onSuccess(restored){
   if(!qrScope.current.enabled||!qrScope.current.mode)return;
   sessionResults.invalidate();setQrLogin(false);setSession(restored);setEmail('');setStatus('');
  },onFailure(error){throw error},onSettled(){}});
 }}/>:<>{!challenge?<><div className="live-actions schoolday-registration-tabs"><button type="button" disabled={busy} onClick={()=>setRegister(false)} aria-pressed={!register}>{tr("Login")}</button><button type="button" disabled={busy||service?.capabilities.accountRegistration===false} onClick={()=>setRegister(true)} aria-pressed={register}>{tr("Register")}</button></div>
 <form onSubmit={e=>{e.preventDefault();if(busy||resendSeconds>0||(register&&(!registrationConsent||!!nricError)))return;void act(async()=>{const v=await api<{requestId:string}>(register?'/v1/auth/register':'/v1/auth/login',register?{fullName,nric,email,birthYear:Number(birthYear),primaryInstitutionId,consent:registrationConsent}:{email});setRecoveryChallenge(false);setChallenge(v.requestId);setNric('');setResendSeconds(60);setStatus('If eligible, a six-digit code has been sent. Check spam or junk mail. If you are new to Schoolday, choose Register.')})}}>
 {register&&<><label className="schoolday-registration-field"><span className="schoolday-registration-sr-only">{tr("Full name")}</span><input placeholder={tr("Full name")} value={fullName} autoComplete="name" onChange={e=>setName(e.target.value.toUpperCase())} required maxLength={120}/></label></>}
 <label className="schoolday-registration-field"><span className="schoolday-registration-sr-only">{tr("Email")}</span><input placeholder={tr("Email")} ref={recoveryEmailInput} type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
 {register&&<><label className="schoolday-registration-field"><span className="schoolday-registration-sr-only">{tr("NRIC (12 digits)")}</span><input placeholder={tr("NRIC (12 digits)")} value={nric} type="text" inputMode="numeric" autoComplete="off" onChange={e=>changeNric(e.target.value)} required maxLength={14}/></label>{birthYears.length>1&&<label className="schoolday-registration-row"><span>{tr('Confirm birth year')}</span><select value={birthYear} onChange={e=>setBirthYear(e.target.value)} required><option value="">{tr('Not selected')}</option>{birthYears.map(year=><option key={year} value={year}>{year}</option>)}</select></label>}{!nricError&&<dl><dt>{tr('Birth date')}</dt><dd>{nricPreview(nric,birthYear).date}</dd><dt>{tr('Birth state')}</dt><dd>{tr(nricPreview(nric,birthYear).state)}</dd><dt>{tr('NRIC sex indicator (estimated)')}</dt><dd>{tr(nricPreview(nric,birthYear).sex)}</dd></dl>}{nric&&nricError&&<p role="alert">{tr(nricError)}</p>}<label className="schoolday-registration-field"><span className="schoolday-registration-sr-only">{tr("Search primary institution")}</span><input placeholder={tr("Search primary institution")} type="search" value={institutionQuery} onChange={e=>setInstitutionQuery(e.target.value)}/></label><label className="schoolday-registration-row"><span>{tr("Institution")}</span><select value={primaryInstitutionId} onChange={e=>setPrimaryInstitutionId(e.target.value)}><option value="">{tr("Institution")}</option>{institutionOptions.map(i=><option key={i.id} value={i.id}>{registrationInstitutionName(i.name)}</option>)}</select></label></>}
 <label className="schoolday-registration-row"><span>{tr('Language')}</span><select value={authLanguage} onChange={e=>{setAuthLanguage(e.target.value);try{localStorage.setItem('schoolday.auth.language',e.target.value)}catch{}}}>{registrationLanguages.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
 {register&&<><div className="schoolday-registration-country"><span>{tr("Country")}</span><span>{tr("Malaysia")}</span></div><div className="schoolday-registration-consent"><div>{authLanguage==="en"?<label className="schoolday-consent-inline" htmlFor="registration-consent">I agree to <a aria-label="Privacy policy" href="https://schoolday.my/privacy/" target="_blank" rel="noopener noreferrer">registration data processing</a> and the <a href="https://schoolday.my/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a>.</label>:<><label htmlFor="registration-consent">{tr("I agree to registration data processing and the Terms of Service.")}</label><div className="schoolday-registration-links"><a href="https://schoolday.my/privacy/" target="_blank" rel="noopener noreferrer">{tr("Privacy policy")}</a><a href={authLanguage==="ms"?"https://schoolday.my/terms/#malay":"https://schoolday.my/terms"} target="_blank" rel="noopener noreferrer">{tr("Terms of Service")}</a></div></>}</div><input id="registration-consent" type="checkbox" aria-label={tr("I agree to registration data processing and the Terms of Service.")} required checked={registrationConsent} onChange={e=>setRegistrationConsent(e.target.checked)} disabled={busy}/></div></>}
  <button disabled={!base||busy||resendSeconds>0||!authReady||!email.trim()||(register&&(!registrationConsent||!!nricError||!service?.capabilities.accountRegistration||!fullName.trim()||!/^(?:\d{12}|\d{6}-\d{2}-\d{4})$/.test(nric.trim())))} className="schoolday-registration-submit" aria-label={resendSeconds>0?`Request code in ${resendSeconds}s`:tr(register?'Send registration code':'Send login code')}>{resendSeconds>0?`Request code in ${resendSeconds}s`:register?(authLanguage==="en"?"Registration Code":tr("Registration code")):tr("Send login code")}</button></form>{!register&&service?.capabilities.passkeys===true&&browserPasskeysSupported()&&<button type="button" disabled={busy||!authReady||!email.trim()} onClick={()=>void act(async()=>{
 const options=await api<{requestId:string;options:PublicKeyCredentialRequestOptionsJSON}>('/v1/auth/passkeys/login-options',{email});
 const result=await getBrowserPasskey(options.options);
 const verified=await api<Session>('/v1/auth/passkeys/login',{requestId:options.requestId,response:result.response});
 sessionResults.invalidate();setSession(verified);setChallenge('');setCode('');setName('');setEmail('');setNric('');setBirthYear('');setPrimaryInstitutionId('');setInstitutionQuery('');
})}>Sign in with passkey</button>}{!register&&<button type="button" disabled={!base||busy||resendSeconds>0||!authReady||!email.trim()} onClick={requestRecovery}>Recover account</button>}</>:<form onSubmit={e=>{e.preventDefault();void act(async()=>{const verified=await api<Session>('/v1/auth/verify',{requestId:challenge,code});sessionResults.invalidate();setSession(verified);if(verified.recovered)setStatus('Account recovered. Your previous sessions are signed out.');if(verified.welcomePointsGranted===100)setStatus('Welcome to Schoolday! You received 100 activity points.');setRecoveryChallenge(false);setChallenge('');setCode('');setName('');setEmail('');setNric('');setBirthYear('');setPrimaryInstitutionId('');setInstitutionQuery('')})}}>{recoveryChallenge&&<p>Verifying this one-time code signs out your previous sessions and cancels earlier sign-in codes.</p>}<label><RegistrationLabel name="code">{recoveryChallenge?'Recovery code':tr(register?"Registration code":"Login code")}</RegistrationLabel><input value={code} onChange={e=>setCode(e.target.value)} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} onPaste={e=>{
  e.preventDefault();
  const pasted=e.clipboardData.getData('text/plain').trim();
  if(pasted.length>64||!(/^[0-9](?:[ \t\u00a0]*[0-9]){5}$|^[0-9]{3}-[0-9]{3}$/.test(pasted))){
   setStatus('Paste exactly six digits.');return;
  }
  setCode(pasted.replace(/[^0-9]/g,''));setStatus('');
 }}/></label><button disabled={busy}>{tr("Verify code")}</button>{!register&&<button type="button" disabled={busy||resendSeconds>0} onClick={()=>{if(recoveryChallenge){requestRecovery();return;}void act(async()=>{const v=await api<{requestId:string}>('/v1/auth/login',{email});setChallenge(v.requestId);setCode('');setResendSeconds(60);setStatus('If eligible, your login code has been resent. Existing unused codes retain their original expiry.')})}}>{resendSeconds>0?`Resend in ${resendSeconds}s`:(recoveryChallenge?'Resend recovery code':tr('Resend same code'))}</button>}<button type="button" disabled={busy} onClick={()=>{setRecoveryChallenge(false);setChallenge('');setCode('');setStatus('')}} >{resendSeconds>0?`Change email · resend in ${resendSeconds}s`:'Use another email or request a new code'}</button></form>}
 {!challenge&&!register&&service?.capabilities.deviceLink===true&&authReady&&<button type="button" disabled={busy} onClick={()=>{sessionResults.invalidate();setQrLogin(true)}}>Sign in with QR code</button>}</>}
 </section>:<div className={"live-chat-workspace"+(mobileDetail?" detail-open":"")+(mobileDetail&&(panel==='room'||panel==='chat')?" conversation-open":"")}>
 <aside className="live-chat-sidebar" aria-label="Chats">
  <div className="live-sidebar-top"><span>{navLabel(menuCategory,'en')}</span><button type="button" className="live-account-shortcut" aria-label="Profile" disabled={busy} onClick={()=>{setMenuCategory('Me');showPanel('profile')}}>{session.user.fullName.slice(0,1).toUpperCase()}</button></div>
  <label className="live-chat-search"><span>Search groups or institutions</span><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" ref={groupSearchRef} aria-label="Search groups or institutions" placeholder="Search groups or institutions" value={search} onChange={e=>setSearch(e.target.value)}/></label>
  <div className="live-chat-list" aria-label="Conversation list" style={{overscrollBehaviorY:"contain"}} onTouchStart={e=>{const t=e.touches[0];pullStart.current=e.touches.length===1&&e.currentTarget.scrollTop<=0&&t?{x:t.clientX,y:t.clientY,id:t.identifier}:null}} onTouchMove={e=>{const start=pullStart.current,t=e.touches[0];if(start&&(!t||e.touches.length!==1||e.currentTarget.scrollTop>0||t.clientY<start.y-8||Math.abs(t.clientX-start.x)>48))pullStart.current=null}} onTouchCancel={()=>{pullStart.current=null}} onTouchEnd={e=>{const start=pullStart.current;pullStart.current=null;const t=Array.from(e.changedTouches).find(t=>t.identifier===start?.id);if(start&&t&&e.currentTarget.scrollTop<=0&&t.clientY-start.y>=72&&t.clientY-start.y>Math.abs(t.clientX-start.x)*1.5)refreshChatList()}}>
   {roomsLoading&&<p className="live-list-note">Loading institution rooms…</p>}
   {roomError&&<p role="status" className="live-list-note">{roomError}</p>}
   {metadataEnabled&&roomOffline?<OfflineJoinedRooms rooms={metadata.rooms} search={search}/>:<>
   <InstitutionRoomList rooms={rooms} selected={roomId} search={search} onDiscover={roomCapability?(r,q)=>{clearChat();setGroupQuery(q);setRoomId(r.id);setPanel('groups');setMobileDetail(true)}:undefined} onSelect={r=>{clearChat();setRoomId(r.id);setPanel('room');setMobileDetail(true)}}/>
   {roomCapability&&!rooms.length&&!roomsLoading&&!roomError&&<p className="live-list-note">No joined groups yet. Search for a school or university to join.</p>}
   {!roomCapability&&<p className="live-list-note">Institution rooms are not currently enabled.</p>}
   {search.trim().length>=2&&<LiveInstitutionDirectory key={session.user.id} session={session} enabled={roomCapability} queryOverride={search} refreshRevision={roomRevision} joinedIds={rooms.filter(r=>r.id.startsWith('community-')).map(r=>r.institutionId)} onJoined={async id=>{await liveRoomsForAction(session);clearChat();setSearch('');setRoomId(id);setPanel('room');setMobileDetail(true)}}/>}
   </>}
  </div>
  <nav className="live-chat-navigation" aria-label="Main navigation">
   {categories.map(category=><button key={category} type="button" aria-current={menuCategory===category?'page':undefined} disabled={busy} aria-haspopup="dialog" aria-expanded={submenuCategory===category} onClick={()=>setSubmenuCategory(category)}><LiveIcon name={category}/><span>{navLabel(category,'en')}</span></button>)}
  </nav>
 </aside>
 <section className={"live-chat-detail"+(panel==='room'?" schoolday-room-detail":"")} aria-label="Chat workspace">
  <header className="live-detail-heading"><button type="button" className="live-mobile-back" aria-label="Back" disabled={busy} onClick={()=>{if(panel==='groups'){setPanel('room');return}setMobileDetail(false);clearChat();setPanel(null)}}>‹</button><div className="live-room-heading">{panel==='room'&&activeRoom&&<InstitutionAvatar room={activeRoom} size={36}/>}<div><h2>{panel==='groups'?'Groups':panel==='room'?(activeRoom?roomDisplayName(activeRoom):'Room'):panel==='community'?'Community':panel==='profile'?'Profile':panel==='new'?'New chat':panel==='modules'?navLabel(menuCategory,'en'):panel==='directory'?'Find a group':panel==='games'?'Games':panel==='awards'?'Awards':panel==='me'?'Me':panel==='learn'?'Learn':panel==='notifications'?'Notifications':panel==='credits'?'Credits':panel==='versionUpdates'?'Version updates':panel==='contacts'?'Contacts':panel==='meetings'?'Meetings':panel==='rankings'?'Rankings':selected?.peerEmail||''}</h2><small>{panel==='chat'?(chat?(accepted?'Encrypted conversation':'Awaiting acceptance'):'Pairing code required'):panel==='new'?'Invite or join a conversation':panel==='room'?'Group chat':''}</small></div></div>{(panel==='room'||panel==='chat')&&<ChatHeaderActions key={panel+roomId+selectedId} renderCall={panel==='room'&&activeRoom?(video,close)=><LiveRoomCalls roomId={activeRoom.id} token={session.token} request={api} video={video} onClose={close}/>:undefined}>{panel==='room'&&activeRoom&&<RoomPrivacyInfo/>}{panel==='room'&&activeRoom?.id.startsWith('community-')&&<><button type="button" onClick={()=>{setGroupQuery('');setPanel('groups')}}>Groups</button><CommunityMembers roomId={activeRoom.id} token={session.token} request={api}/></>}</ChatHeaderActions>}</header>
  {panel==='contacts'||panel==='meetings'?<div className="live-detail-scroll"><LiveConnect key={session.user.id+panel} mode={panel} token={session.token} request={api} onBack={()=>showPanel('modules')}/></div>:panel==='versionUpdates'?<div className="live-detail-scroll"><section className="live-card"><button type="button" onClick={()=>showPanel('profile')}>‹ Profile</button><h2>Version updates</h2><h3>{version.startsWith('v')?'Version '+version.slice(1):version}</h3><h4>What's new</h4>{releaseNotes.length?<ul>{releaseNotes.map((note:string,i:number)=><li key={i}>{note}</li>)}</ul>:<p>Release notes are unavailable for this build.</p>}</section></div>:panel==='credits'?<div className="live-detail-scroll"><section className="live-card live-credits"><button type="button" onClick={()=>showPanel('profile')}>‹ Profile</button><h2>Credits</h2><h3>Schoolday</h3><button type="button" onClick={()=>showPanel('versionUpdates')}>{version.startsWith('v')?'Version '+version.slice(1):version}</button><p>Developed by the Schoolday project.</p><h3>Technology</h3><p>React, TypeScript and Vite (web); Swift and SwiftUI (iOS); Kotlin and Jetpack Compose (Android); Node.js and PostgreSQL (API).</p><p>Thank you to the educators, learners, families, testers and open-source communities supporting Schoolday.</p><a href="https://schoolday.my/" target="_blank" rel="noopener noreferrer">schoolday.my</a></section></div>:panel==='notifications'?<div className="live-detail-scroll"><button type="button" onClick={()=>showPanel('profile')}>‹ Profile</button><LiveNotifications key={session.user.id} token={session.token} account={session.user.id} request={api}/></div>:panel==='learn'?<div className="live-detail-scroll"><LivePanelBoundary key={session.user.id+':LiveLearn'}><Suspense fallback={<p role="status">Loading…</p>}><LiveLearn key={session.user.id+learnModule} module={learnModule} token={session.token} account={session.user.id} assessmentScope={{base,account:session.user.id,expiresAt:session.expiresAt}} request={api} onBack={()=>showPanel('modules')} onQuiz={()=>setQuizRevision(n=>n+1)}/></Suspense></LivePanelBoundary></div>:panel==='me'?<div className="live-detail-scroll"><LivePanelBoundary key={session.user.id+':LiveMe'}><Suspense fallback={<p role="status">Loading…</p>}><LiveMe key={session.user.id+meModule} module={meModule} token={session.token} request={api} onBack={()=>showPanel('modules')}/></Suspense></LivePanelBoundary></div>:panel==='awards'?<div className="live-detail-scroll"><LivePanelBoundary key={session.user.id+':LiveAwards'}><Suspense fallback={<p role="status">Loading…</p>}><LiveAwards key={session.user.id+awardModule} module={awardModule} token={session.token} request={api} onBack={()=>showPanel('modules')} onTheme={(enabled,accountId)=>{if(reconnectScope.current.session===session)setPaidTheme(enabled&&accountId===session.user.id?session.user.id:null)}}/></Suspense></LivePanelBoundary></div>:panel==='games'?<div className="live-detail-scroll"><LivePanelBoundary key={session.user.id+':LiveTicTacToe'}><Suspense fallback={<p role="status">Loading…</p>}><LiveTicTacToe token={session.token} request={api}/></Suspense></LivePanelBoundary></div>:panel==='directory'?<LiveInstitutionDirectory key={session.user.id} session={session} enabled={roomCapability} onJoined={async id=>{await liveRoomsForAction(session);clearChat();setRoomId(id);setPanel('room');setMobileDetail(true)}}/>:panel==='rankings'?<div className="live-detail-scroll"><section className="live-card live-module-menu"><LiveLeaderboard key={session.user.id} token={session.token} request={api}/></section></div>:panel==='groups'?(activeRoom?<div className="live-detail-scroll"><InstitutionGroupsPage account={session.user.id} initialSearch={groupQuery} key={JSON.stringify([activeRoom.id,groupQuery])} roomId={activeRoom.id} token={session.token} request={api} onBack={()=>setPanel('room')} onOpen={async id=>{const refreshed=await liveRoomsForAction(session);if(!refreshed.some(r=>r.id===id))throw Error('Room unavailable');setRoomId(id);setPanel('room')}}/></div>:<p>Institution unavailable.</p>):panel==='room'?(activeRoom?<InstitutionRoomThread key={JSON.stringify([session.user.id,session.expiresAt,activeRoom.id])} room={activeRoom} token={session.token} account={session.user.id} request={api} onChat={async id=>{const secret=hex(crypto.getRandomValues(new Uint8Array(32)));if(!enter(id,await importKey(secret),id+'.'+secret))return;setListRevision(n=>n+1)}}/>:<p className="live-thread-empty">Room unavailable or membership removed.</p>):panel==='community'?<div className="live-detail-scroll"><section className="live-card live-pair-card"><h2>My groups</h2><p>Search for an institution in Connect to join a group.</p><InstitutionRoomList rooms={rooms} selected={roomId} search="" onSelect={r=>{clearChat();setRoomId(r.id);setPanel('room');setMobileDetail(true)}}/>{!rooms.length&&<p>No joined groups yet.</p>}</section></div>:panel==='profile'?<div className="live-detail-scroll"><section className="live-card live-profile-card" style={paidTheme===session.user.id?{border:"3px solid #9674c8",background:"#f6efff",color:"#302044"}:undefined}><div className="schoolday-profile-hero"><ProfileAvatar key={session.user.id} token={session.token} initial={session.user.fullName.slice(0,1).toUpperCase()}/><h1>{session.user.fullName.toUpperCase()}</h1><p>{session.user.email}</p><LiveActivityBalance token={session.token}/></div><div className="schoolday-profile-settings"><h3>Preferences</h3><BrowserStorageSettings/><button type="button" onClick={()=>showPanel('notifications')}>Notifications &amp; permissions <span>›</span></button><button type="button" onClick={()=>{clearChat();setPanel(null);setMobileDetail(false);setMenuCategory('Connect')}}>Chats <span>›</span></button><button type="button" onClick={()=>{setMenuCategory('Achievements');showPanel('rankings')}}>Rankings <span>›</span></button></div><div className="schoolday-profile-settings"><h3>Privacy &amp; account</h3><PublicNameSetting token={session.token} request={api}/><PrivateIdentityPreview token={session.token} request={api}/>{service?.capabilities.passkeys===true&&<PasskeySettings key={session.user.id} token={session.token} account={session.user.id} request={api}/>}{service?.capabilities.deviceLink===true&&authReady&&<WebLinkedDevices key={session.user.id+':'+session.expiresAt} request={api} token={session.token} account={session.user.id}/>}</div></section><section className="live-card schoolday-profile-settings"><h3>About Schoolday</h3><button type="button" onClick={()=>showPanel('versionUpdates')}>Version <span>{version.replace(/^v/,'')} ›</span></button><button type="button" onClick={()=>showPanel('credits')}>Credits <span>›</span></button></section><section className="live-card schoolday-profile-service"><button type="button" className="schoolday-profile-status-button" aria-label={tr("Service status")+". "+dotLabel+". Check again"} disabled={checking} onClick={()=>void refreshService()}><span className={"service-dot "+dot} aria-hidden="true"/><span>{tr("Service status")}</span><small>{version}</small></button></section><section className="live-card schoolday-profile-service"><button type="button" className="schoolday-profile-sign-out" disabled={busy} onClick={()=>void act(async()=>{try{await api('/v1/auth/logout',{},session.token)}catch(e){if(!(e instanceof ApiError&&e.status===401))throw e}if(reconnectScope.current.session===session)reset()})}>Sign out</button></section></div>:
  panel==='new'?<div className="live-detail-scroll"><section className="live-card live-pair-card"><h2>Invite a contact</h2><p>Only accepted friends can start private chats. Share the resulting private pairing code through a trusted channel.</p><label>Recipient email<input value={target} type="email" onChange={e=>setTarget(e.target.value)}/></label>
  <button disabled={busy||!target||!messagingAvailable} onClick={()=>void act(async()=>{const v=await api<{conversationId:string}>('/v1/chat/invite',{email:target},session.token,session.user.id);const secret=hex(crypto.getRandomValues(new Uint8Array(32)));const code=v.conversationId+'.'+secret;if(!enter(v.conversationId,await importKey(secret),code))return;setConversations(old=>[{id:v.conversationId,peerEmail:target.trim().toLowerCase(),accepted:false,incoming:false,updated:Date.now()},...old]);setListRevision(n=>n+1)})}>Create invitation</button></section>
  <section className="live-card live-pair-card"><h2>Join a conversation</h2><label>Private pairing code<textarea value={pairing} onChange={e=>setPairing(e.target.value)}/></label><PairingQrScanner disabled={busy} onCode={setPairing}/><button disabled={busy||!pairing||!messagingAvailable} onClick={()=>void act(joinConversation)}>Join conversation</button></section></div>:
  panel==='chat'&&!chat?<div className="live-detail-scroll"><section className="live-card live-pair-card"><h2>{selected?.incoming&&!selected.accepted?'Accept invitation':'Unlock conversation'}</h2><p>Enter the pairing code shared privately by your contact. The encryption key is not stored on the server.</p><label>Private pairing code<textarea value={pairing} onChange={e=>setPairing(e.target.value)}/></label><PairingQrScanner disabled={busy} onCode={setPairing}/><button disabled={busy||!pairing||!messagingAvailable} onClick={()=>void act(joinConversation)}>Open chat</button></section></div>:
  panel==='chat'&&chat?<><div className="live-chat-thread" aria-live="polite">
   {!accepted&&<section className="live-card live-pair-card"><h2>Waiting for your contact</h2><p>Share this private pairing code securely. The recipient must accept before you can send messages.</p><label>Pairing code<textarea readOnly value={keys.current.get(chat.id)?.code||''}/></label><button disabled={busy||!pairing} onClick={()=>void act(async()=>{await navigator.clipboard.writeText(keys.current.get(chat.id)?.code||'');setStatus('Pairing code copied. Share privately.')})}>Copy private pairing code</button></section>}
   {accepted&&!messages.length&&<p className="live-thread-empty">No messages yet. Start the conversation.</p>}
   {accepted&&<PrivateChatWindow key={session.user.id+":"+chat.id} messages={messages} initialCursor={historyCursor} loadEarlier={cursor=>loadEarlierChat(chat,session,cursor)}/>}
   {pendingCount>0&&<p className="live-thread-note" role="status">Pending encrypted messages: {pendingCount}</p>}
  </div><form className="live-chat-composer" onSubmit={e=>{e.preventDefault();void act(async()=>{const text=message.trim();if(!text||utf8.encode(text).length>4096)throw Error('Enter up to 4096 UTF-8 bytes.');const id=crypto.randomUUID();const ciphertext=await seal(chat.key,id,session.user.id,chat.id,text);await queueEncryptedMessage({id,account:session.user.id,conversation:chat.id,ciphertext,created:Date.now()});if(reconnectScope.current.session!==session||reconnectChat.current!==chat)return;requestPrivateReconnect.current?.(session,chat);setMessages(previous=>[...previous,{id,own:true,text}].slice(-500));setPendingCount(n=>n+1);setMessage('');setStatus('Message queued for delivery.')})}}><ChatComposerControls onDraft={text=>setMessage(previous=>previous.trim()?previous+'\n\n'+text:text)} hasText={!!message.trim()} canSend={!busy&&accepted&&!!message.trim()}><textarea aria-label="Message" placeholder="Write a message…" rows={1} value={message} onChange={e=>setMessage(e.target.value)} disabled={!accepted}/></ChatComposerControls></form></>:
  <div className="live-thread-empty"><h2>Your groups</h2><p>Choose a group or search for an institution to join.</p></div>}
 </section>
 {submenuCategory&&<LiveSubmenu category={submenuCategory} onClose={()=>setSubmenuCategory(null)} onCategory={setSubmenuCategory} busy={busy}>
 {submenuCategory==='Achievements'&&<button type="button" onClick={()=>{setMenuCategory('Achievements');setSubmenuCategory(null);showPanel('rankings')}}><span className="live-module-label"><LiveIcon name="Achievements"/>Top 10 rankings</span></button>}
 {destinations(submenuCategory,'',false,undefined,18).filter(m=>submenuCategory!=='Connect'||!['Institutions','Private'].includes(m.id)).map(m=>{const ready=['Chats','Institutions','Profile','Quiz','Games','Calls','Friends',...awardModules,...meModules,...learnModules].includes(m.id);const count=ready?menuCountLabel(menuCounts[m.id as MenuCountKey]):'';return <button type="button" key={m.id} disabled={!ready} onClick={()=>{setMenuCategory(submenuCategory);setSubmenuCategory(null);if(m.id==='Chats'){clearChat();setPanel(null);setMobileDetail(false)}else if(m.id==='Institutions')showPanel('directory');else if(m.id==='Profile')showPanel('profile');else if(m.id==='Games')showPanel('games');else if(m.id==='Calls')showPanel('meetings');else if(m.id==='Friends')showPanel('contacts');else if((learnModules as readonly string[]).includes(m.id)){setLearnModule(m.id as LearnModule);showPanel('learn')}else if((meModules as readonly string[]).includes(m.id)){setMeModule(m.id as MeModule);showPanel('me')}else if((awardModules as readonly string[]).includes(m.id)){setAwardModule(m.id as AwardModule);showPanel('awards')}else if(m.id==='Quiz')setQuizRevision(n=>n+1)}}><span className="live-module-label"><LiveIcon name={m.id}/>{navLabel(m.id,'en')}</span><span className="live-module-trailing"><small>{ready?({"Chats":"Conversations","Games":"Play & earn","Calls":"Meetings","Friends":"Your contacts","Institutions":"Find groups","Profile":"Your account","Quiz":"Practice","Rewards":"Points balance","Security":"Account settings","Support":"Help center","Calendar":"Upcoming dates","Courses":"Study topics","Materials":"Study resources","Assignments":"Your tasks"} as Record<string,string>)[m.id]??'Open':'In development'}</small>{submenuCategory==='Connect'&&<span className="live-module-badge-slot">{count&&<span className="live-module-badge" aria-label={count+' notifications'}>{count}</span>}</span>}</span></button>})}{submenuCategory==='Campus'&&<button type="button" onClick={()=>{setMenuCategory('Campus');setSubmenuCategory(null);showPanel('community')}}>My institutions</button>}

 </LiveSubmenu>}
 </div>}
 {status&&<p role="status">{status}</p>}{!session&&<footer className="live-auth-version"><span className="version-status"><button type="button" className="service-dot-button" aria-label={tr("Service status")+". "+dotLabel+". Check again"} title={dotLabel} onClick={()=>void refreshService()} disabled={checking}><span className={"service-dot "+dot} aria-hidden="true"/></button><small>{tr("Service status")}</small></span><a className="schoolday-auth-report" href="mailto:cs@schoolday.my" title="Do not include passwords, codes, NRIC or private messages.">Report Issues</a><small className="schoolday-auth-version-number">{version}</small></footer>}</main>
}

// Store only institution IDs in a session-scoped local outbox. Never store the bearer token.
function groupJoinScope(session:Session):JoinQueueScope{return {base,account:session.user.id,token:session.token}}
async function syncJoinQueue(session:Session,active:()=>boolean,foreground:()=>boolean,onRetained:()=>void){
 const scope=groupJoinScope(session);
 await withGroupJoinDelivery(scope,async()=>{
  let ids:string[];
  try{ids=await readGroupJoinQueue(scope)}catch{return}
  for(const id of ids){
   if(!active()||!foreground()){if(active())onRetained();return;}
   try{
    await api<{roomId:string}>('/v1/rooms/community/join',{institutionId:id},scope.token,scope.account);
    if(!active())return;
    await removeGroupJoin(scope,id);
   }catch(e){
    // A cookie may now belong to another account; keep the scoped work
    // pending for the original account, never submit more with that cookie.
    if(e instanceof ApiError&&[400,403,404,422].includes(e.status))continue;
    if(retryableReconnect(e)&&active())onRetained();
    return;
   }
  }
 });
}
function LiveInstitutionDirectory({session,enabled,onJoined,queryOverride,joinedIds=[],refreshRevision=0}:{session:Session;enabled:boolean;onJoined:(id:string)=>Promise<void>;queryOverride?:string;joinedIds?:string[];refreshRevision?:number}){
 const [pendingJoins,setPendingJoins]=useState<string[]>([]),[joinError,setJoinError]=useState('');
 const scope=groupJoinScope(session);
 useEffect(()=>{
  let active=true;
  const update=()=>{void readGroupJoinQueue(groupJoinScope(session)).then(ids=>{if(active)setPendingJoins(ids)}).catch(()=>{})};
  const unwatch=watchLiveStorage(kind=>{if(kind==='join-queue')update()});
  update();
  // Some privacy settings disable both signalling transports.
  const timer=window.setInterval(update,5000);
  return()=>{active=false;unwatch();window.clearInterval(timer)};
 },[session.user.id,session.token]);
 async function join(id:string){
  if(pendingJoins.includes(id))return;
  try{setPendingJoins(await enqueueGroupJoin(scope,id));setJoinError('')}catch{setJoinError('Unable to save group request on this device.')}
 }
 const [pack,setPack]=useState<InstitutionPack|null>(null),[search,setSearch]=useState(''),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const checkedRevision=useRef({retry:0,refresh:0});
 useEffect(()=>{let active=true;let timer:number;setError('');
  let forceCheck=checkedRevision.current.retry!==retry||checkedRevision.current.refresh!==refreshRevision;
  checkedRevision.current={retry,refresh:refreshRevision};
  const reload=()=>readInstitutionCache(base).catch(()=>null);
  const unwatch=watchLiveStorage(kind=>{if(kind==='catalogue')void reload().then(cached=>{if(active&&cached)setPack(cached.pack)})});
  async function load(){
   const cached=await reload();
   if(!active)return;if(cached)setPack(cached.pack);
   const bypassCache=forceCheck;forceCheck=false;
   if(cached&&!bypassCache&&Date.now()-cached.checkedAt>=0&&Date.now()-cached.checkedAt<INSTITUTION_REFRESH_MS)return;
   try{
    const path='/v1/institutions/MY'+(cached?'?version='+encodeURIComponent(cached.pack.version):'');
    const v=await api<unknown>(path);
    if(!active)return;
    const unchanged=!!cached&&typeof v==='object'&&v!==null&&'unchanged' in v&&v.unchanged===true&&'version' in v&&v.version===cached.pack.version;
    const next=projectInstitutionPack(unchanged?cached.pack:v);
    if(!next)throw Error('Invalid catalogue');
    if(cached&&cached.pack.coverage!=='featured-only'&&next.coverage==='featured-only')throw Error('Incomplete catalogue');
    try{
     const accepted=await writeInstitutionCache(base,{pack:next,checkedAt:Date.now()},catalogueRevision(cached));
     if(active){setPack(accepted.pack);setError('')}
    }catch{
     const latest=await reload();
     if(active){setPack(latest?.pack??next);setError(latest?'':'Catalogue available for this session; local save failed.')}
    }
   }catch{if(active)setError(cached?'':'Directory update unavailable. Searching saved institutions.')}
  }
  const poll=async()=>{await load();if(active)timer=window.setTimeout(poll,30000)};void poll();return()=>{active=false;unwatch();window.clearTimeout(timer)}
 },[retry,refreshRevision]);
 const institutions=useMemo(()=>searchableInstitutions(pack),[pack]);
 const query=(queryOverride??search).trim().toLowerCase();const matching=query.length<2?[]:institutions.filter(x=>!joinedIds.includes(x.id)&&(matchesRegistrationInstitution(x,query)||[x.name,x.canonicalName??'',x.state??'',x.code??''].join(' ').toLowerCase().includes(query)))??[];
 return <div className={queryOverride===undefined?"live-detail-scroll":"live-inline-directory"}><section className="live-card live-module-menu"><h2>Find a group</h2><p>Join a school or university community chat. Membership does not verify affiliation.</p>{!enabled&&<p role="status">Group joining is unavailable. The API must enable institution rooms.</p>}{joinError&&<p role="alert">{joinError}</p>}{queryOverride===undefined&&<label>Search schools and universities<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>}{!pack&&!error&&<p role="status">Downloading directory…</p>}{error&&<><p role="status">{error}</p>{!pack&&<button type="button" onClick={()=>setRetry(n=>n+1)}>Retry directory download</button>}</>}<p>{institutions.length} searchable groups · {!pack||pack.coverage==='featured-only'?'Bundled directory':'Local search'}</p>{matching.slice(0,250).map(i=><button type="button" className="live-directory-row" key={i.id} disabled={!enabled||pendingJoins.includes(i.id)} onClick={()=>void join(i.id)}><GroupAvatar channel={institutionLogoChannel(i.id)} title={institutionDisplayName(i.name)} size={40}/><strong>{institutionDisplayName(i.name).toUpperCase()}</strong><small>{i.kind} · {pendingJoins.includes(i.id)?'Requested':'Join'}</small></button>)}{matching.length>250&&<p>Refine your search to see more results.</p>}{query.length<2?<p>Enter at least 2 characters to find a group.</p>:!matching.length&&<p>No matching institutions.</p>}</section></div>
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
 return '';
}

function LiveSubmenu({category,onClose,onCategory,busy,children}:{category:string;onClose:()=>void;onCategory:(category:string)=>void;busy:boolean;children:import('react').ReactNode}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close()}},[]);
 return <dialog ref={dialog} className="live-submenu" aria-labelledby="live-submenu-title" onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget)onClose()}}><div className="live-submenu-body"><header><h2 id="live-submenu-title">{navLabel(category,'en')}</h2><button type="button" aria-label="Close submenu" onClick={onClose}>×</button></header><nav aria-label="Submenu">{children}</nav><p className="schoolday-submenu-context">{category==='Connect'?'Find people, groups, games and meetings.':category==='Learn'?'Open learning resources and practice activities.':category==='Achievements'?'View rankings, rewards and your progress.':category==='Campus'?'Find institutions, joined groups and community services.':'Manage your account, settings and support.'}</p></div><nav className="live-submenu-footer" aria-label="Main navigation">{categories.map(name=><button type="button" key={name} aria-current={category===name?'page':undefined} disabled={busy} onClick={()=>onCategory(name)}><LiveIcon name={name}/><span>{navLabel(name,'en')}</span></button>)}</nav></dialog>
}

function searchableInstitutions(pack:InstitutionPack|null){
  if(!pack)return offlineInstitutions;
  if(pack.coverage!=='featured-only')return pack.institutions;
  const featured=new Set(pack.institutions.map(item=>item.id));
  return [...pack.institutions,...offlineInstitutions.filter(item=>!featured.has(item.id))];
 }

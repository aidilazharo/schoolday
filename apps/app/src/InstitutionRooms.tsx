import {matchesRegistrationInstitution,registrationInstitutionName} from './registrationInstitutionNames';
import {chatRenderWindow} from './chatRenderWindow';
import {createChatTextSearch} from './chatTextSearch';
import {useEffect,useState,useRef,useMemo,type ReactNode} from 'react';
import {ChatComposerControls} from './ChatChrome';
import {foregroundChatPolling} from './foregroundChatPolling';
import {PinnedClassNotice} from './PinnedClassNotice';
import {GroupAvatar,institutionLogoChannel} from './GroupAvatar';
export type Room={id:string;name:string;kind:string;institutionId:string;institutionName:string;institutionKind:string;logoKey:string|null;role:string;canPost:boolean;classNoticeCandidate?:true;lastMessage?:RoomMessage|null};
type Request=<T>(path:string,body?:object,token?:string,expectedAccount?:string)=>Promise<T>;
type SenderProfile={fullName:string;points?:number;rank?:number;publicProfile:boolean};
type Voter={id:string;name:string};
type Poll={id:string;question:string;options:string[];multiple:boolean;counts:number[];selected:number[];closed:boolean;kind?:'poll'|'quiz';anonymous?:boolean;totalVotes?:number;voters?:Voter[][];correctChoice?:number|null;explanation?:string|null};
type PollSync={version:number;reading:boolean;writing:boolean};
const savedPollUnavailable='Vote saved. Poll results are temporarily unavailable.';
function PollVoterAvatar({voter,path,token,request,size=23}:{voter:Voter;path:string;token:string;request:Request;size?:number}){
 const [image,setImage]=useState<string|null>(null);
 useEffect(()=>{let active=true;setImage(null);request<{image?:string|null}>(path,undefined,token).then(r=>{if(active&&typeof r.image==='string'&&r.image.length<=350000)setImage(r.image)}).catch(()=>{});return()=>{active=false}},[path,token,request]);
 const initials=voter.name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
 return <span title={voter.name} aria-label={voter.name} style={{display:'inline-flex',width:size,height:size,alignItems:'center',justifyContent:'center',background:'#e4d7fa',borderRadius:'50%',fontSize:10,color:'#452475',overflow:'hidden',flexShrink:0}}>{image?<img src={'data:image/jpeg;base64,'+image} alt={voter.name} style={{width:'100%',height:'100%',objectFit:'cover'}}/>:initials||'?'}</span>
}
type Reaction={emoji:string;count:number;mine:boolean};
type RoomHistoryPage={messages:RoomMessage[];messageActions?:boolean;nextBefore?:string|null};
type RoomMessage={id:string;senderName:string;own:boolean;text:string;created:number;reactions?:Reaction[]};
const reactionEmojis=["👍","❤️","😂","😮","😢","🙏","🔥","🎉","😍","👏","😡","💯"];
type RoomMediaItem={id:string;contentType:string};
type RoomMediaList={testSendEnabled:boolean;videoSendEnabled:boolean;reason?:string;photos:RoomMediaItem[]};
type DocumentLinkExpiry={monotonic:number;wall:number};
const documentLinkTimeLeft=(expiry:DocumentLinkExpiry)=>Math.min(expiry.monotonic-performance.now(),expiry.wall-Date.now());
function RoomMedia({path,token,request,type}:{path:string;token:string;request:Request;type:string}){
 const [url,setUrl]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [expiry,setExpiry]=useState<DocumentLinkExpiry|null>(null);
 const generation=useRef(0);
 function expireDocument(){setUrl('');setExpiry(null);setNotice('Document link expired. Open it again for a new link.')}
 async function load(){
  const version=++generation.current,started=performance.now(),wallStarted=Date.now();
  setBusy(true);setNotice('');setExpiry(null);
  try{
   const r=await request<{url:string;expiresIn?:number}>(path,undefined,token);
   if(generation.current!==version)return;
   const u=new URL(r.url);
   if(u.protocol!=='https:'||!u.hostname.endsWith('.digitaloceanspaces.com')||u.username||u.password)throw Error();
   if(type==='application/pdf'){
    if(typeof r.expiresIn!=='number'||!Number.isInteger(r.expiresIn)||r.expiresIn<=0||r.expiresIn>60)throw Error();
    const lifetime=r.expiresIn*1000,next={monotonic:started+lifetime,wall:wallStarted+lifetime};
    if(documentLinkTimeLeft(next)<=0){expireDocument();return}
    setExpiry(next);
   }
   setUrl(u.href);
  }catch{if(generation.current===version)setNotice('Attachment unavailable. Retry.')}
  finally{if(generation.current===version)setBusy(false)}
 }
 useEffect(()=>{
  setUrl('');setNotice('');setBusy(false);setExpiry(null);
  if(type.startsWith('image/'))void load();
  return()=>{generation.current++};
 },[path,token,type,request]);
 useEffect(()=>{
  if(!url||!expiry)return;
  const timer=window.setTimeout(expireDocument,Math.max(0,documentLinkTimeLeft(expiry)));
  return()=>window.clearTimeout(timer);
 },[url,expiry]);
 return <div>{url&&type.startsWith('image/')?<img src={url} alt="Shared photo" referrerPolicy="no-referrer" style={{display:'block',maxWidth:'100%',maxHeight:340,borderRadius:12,objectFit:'contain'}} onError={()=>{setUrl('');setNotice('Photo unavailable. Retry.')}}/>:url&&type==='video/mp4'?<video src={url} controls preload="metadata" style={{maxWidth:'100%',maxHeight:340}} onError={()=>{setUrl('');setNotice('Video unavailable. Retry.')}}/>:url&&type==='application/pdf'?<a href={url} target="_blank" rel="noreferrer noopener" onClick={event=>{
  // A suspended tab may resume before its expiry timer can run.
  if(!expiry||documentLinkTimeLeft(expiry)<=0){event.preventDefault();expireDocument();return}
  window.setTimeout(()=>setUrl(''),0);
 }}>Download document</a>:<button type="button" disabled={busy} onClick={()=>void load()}>{busy?'Loading…':type==='application/pdf'?'Open document':type==='video/mp4'?'Play video':'Load photo'}</button>}{notice&&<small role="status">{notice}</small>}</div>
}
async function fetchRoomPolls(request:Request,path:string,token:string):Promise<Poll[]>{
 const response=await request<{polls?:Poll[]}>(path,undefined,token);
 if(!Array.isArray(response?.polls))throw Error('Invalid room polls response.');
 return response.polls;
}
// Display-only: retain canonical directory names, IDs and searchable aliases.
export function institutionDisplayName(rawName:string):string{
 const name=registrationInstitutionName(rawName);
 const suffix=name.match(/\s+\(([A-Za-z0-9]{2,12})\)\s*$/);
 if(!suffix)return name;
 const base=name.slice(0,suffix.index).trimEnd(),short=suffix[1].toUpperCase();
 const initials=base.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w=>w[0]).join('').toUpperCase();
 const known=new Set(['UITM','UTEM','UNIMAP','UNISZA','UNIMAS','UMK','UPNM','UPSI','USIM','UUM','UMS','UTHM','UMT','UTAR','IIUM','UIAM','MMU']);
 return (short===initials||known.has(short))?base:name;
}
export function roomDisplayName(room:Room){return room.id.startsWith('community-')?institutionDisplayName(room.name).toUpperCase():room.name}
export function InstitutionAvatar({room,size=44}:{room:Room;size?:number}){return <GroupAvatar channel={institutionLogoChannel(room.institutionId)} title={institutionDisplayName(room.institutionName)} size={size}/>}
export function InstitutionRoomList({rooms,selected,search,onSelect,onDiscover}:{onDiscover?:(r:Room,query:string)=>void;rooms:Room[];selected:string;search:string;onSelect:(r:Room)=>void}){
 const visible=rooms.filter(r=>(r.name+' '+r.institutionName+' '+r.role).toLowerCase().includes(search.trim().toLowerCase())||(r.id.startsWith('subgroup-')&&r.kind.toLowerCase().includes(search.trim().toLowerCase()))||matchesRegistrationInstitution({id:r.institutionId,name:r.institutionName},search)).sort((a,b)=>(b.lastMessage?.created??0)-(a.lastMessage?.created??0)||a.institutionName.localeCompare(b.institutionName)||a.name.localeCompare(b.name));
 return <>{visible.map(r=><button type="button" key={r.id} className={'live-chat-row'+(r.id===selected?' selected':'')} aria-pressed={r.id===selected} onClick={()=>onSelect(r)}><InstitutionAvatar room={r}/><span className="live-contact-label"><strong>{roomDisplayName(r)}</strong><small className="schoolday-room-preview">{!r.id.startsWith('community-')&&r.name!==r.institutionName?institutionDisplayName(r.institutionName)+' · ':''}{r.lastMessage?(r.lastMessage.own?'You':r.lastMessage.senderName)+': '+r.lastMessage.text:r.role+' · '+(r.canPost?'Group room':'Read only')}</small></span>{r.lastMessage&&Number.isFinite(r.lastMessage.created)?<time className="schoolday-room-preview-time" dateTime={new Date(r.lastMessage.created).toISOString()}>{new Date(r.lastMessage.created).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time>:<span aria-hidden="true">›</span>}</button>)}
 {onDiscover&&search.trim()&&rooms.filter(r=>r.id.startsWith('community-')).map(r=>
  <button type="button" className="live-group-discovery" key={'discover-'+r.id} onClick={()=>onDiscover(r,search.trim())}>Search groups in {r.institutionName}</button>)}</>;
}
// Keep the accurate room privacy disclosure accessible without occupying the message timeline.
export function RoomPrivacyInfo(){
 const dialog=useRef<HTMLDialogElement>(null);
 return <><button type="button" onClick={()=>dialog.current?.showModal()}>Room privacy</button>
 <dialog ref={dialog} aria-label="Room privacy" style={{maxWidth:'min(92vw, 28rem)',padding:20,borderRadius:16}}>
  <h2>Room privacy</h2><p>Institution room · Visible to authorized members and service administrators. Not end-to-end encrypted.</p>
  <button type="button" onClick={()=>dialog.current?.close()}>Close</button>
 </dialog></>;
}
export function InstitutionRoomThread({room,token,account,request:transport,onChat}:{room:Room;token:string;account:string;request:Request;onChat:(id:string)=>Promise<void>}){
 // Cookie transport may now belong to a different member. Keep the account
 // binding fixed for every request from this mounted room, including retries.
 const request=useMemo<Request>(()=><T,>(path:string,body?:object,bearer?:string)=>transport<T>(path,body,bearer,account),[transport,account]);
 const [messageSearch,setMessageSearch]=useState(''),[hidden,setHidden]=useState<string[]>([]),[actionMessage,setActionMessage]=useState<RoomMessage|null>(null);
 const [removedNoticeIds,setRemovedNoticeIds]=useState<string[]>([]);
 const [roomBefore,setRoomBefore]=useState<string|null>(null);
 const [roomQuery,setRoomQuery]=useState<string|null>(null);
 const [roomHistory,setRoomHistory]=useState<string[]>([]);
 const [nextRoomBefore,setNextRoomBefore]=useState<string|null>(null);
 const path='/v1/rooms/'+encodeURIComponent(room.id)+'/messages';
 const currentRoomBefore=roomHistory.at(-1);
 const historyPath=path+'?page=1'+(currentRoomBefore?'&before='+encodeURIComponent(currentRoomBefore):'');
 const searchHistoryPath='/v1/rooms/'+encodeURIComponent(room.id)+'/history-search';
 const fetchRoomPage=()=>roomQuery===null?request<RoomHistoryPage>(historyPath,undefined,token):
  request<RoomHistoryPage>(searchHistoryPath,{query:roomQuery,...(currentRoomBefore?{before:currentRoomBefore}:{})},token);

 const [actionsReady,setActionsReady]=useState(false),[moreReactions,setMoreReactions]=useState(false);
 const [messages,setMessages]=useState<RoomMessage[]>([]),[draft,setDraft]=useState(''),[error,setError]=useState(''),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false);
 const [polls,setPolls]=useState<Poll[]>([]),[pollsReady,setPollsReady]=useState(false),[voting,setVoting]=useState(false),[pollError,setPollError]=useState('');
 const pollsPath='/v1/rooms/'+encodeURIComponent(room.id)+'/polls';
 const mediaPath='/v1/rooms/'+encodeURIComponent(room.id)+'/photos';
 const [media,setMedia]=useState<RoomMediaItem[]>([]);
 const mediaRetry=useRef<{file:File;id:string;fileId?:string;caption:string}|null>(null);
 useEffect(()=>{let active=true;async function read(){try{const r=await request<RoomMediaList>(mediaPath,undefined,token);if(active)setMedia(Array.isArray(r?.photos)?r.photos:[])}catch{if(active)setMedia([])}}void read();const timer=window.setInterval(read,8000);return()=>{active=false;clearInterval(timer);mediaRetry.current=null}},[mediaPath,token,request]);
 async function sendMedia(file:File){
  if(lock.current||!loaded||!room.canPost)throw Error('Chat is not ready. Retry.');
  const caption=draft.trim();if(new TextEncoder().encode(caption).length>4000)throw Error('Caption exceeds 4000 UTF-8 bytes.');
  const old=mediaRetry.current;const row:{file:File;id:string;fileId?:string;caption:string}=old?.file===file?old:{file,id:crypto.randomUUID(),caption};mediaRetry.current=row;
  lock.current=true;roomReadVersion.current++;setBusy(true);
  try{const ready=await request<RoomMediaList>(mediaPath,undefined,token);if(!ready.testSendEnabled){const reasons:Record<string,string>={storage_unavailable:'Private photo storage is unavailable. Retry later.',uploads_disabled:'Photo uploads are paused.',read_only:'You do not have permission to post in this group.',photo_delivery_disabled:'Photo delivery is not enabled for this group.'};throw Error(reasons[ready.reason??'']??'Attachment delivery is unavailable. Retry later.')}if(file.type.startsWith('video/')&&!ready.videoSendEnabled)throw Error('Video delivery is unavailable.');
   if(!row.fileId){const uploaded=await request<{id:string}>('/v1/storage/upload',file,token);row.fileId=uploaded.id}
   const scan=await request<{state:string;scanStatus:string}>('/v1/storage/files/'+row.fileId,undefined,token);
   if(scan.scanStatus==='rejected')throw Error('Attachment rejected by security validation. Select another file.');
   if(['failed','deleting','deleted'].includes(scan.state))throw Error('Stored attachment unavailable. Cancel and select the photo again.');
   if(scan.state!=='quarantined'||scan.scanStatus!=='clean')throw Error('Awaiting security scan. Retry this attachment later.');
   await request(mediaPath,{id:row.id,fileId:row.fileId,text:row.caption},token);mediaRetry.current=null;setDraft(v=>v.trim()===row.caption?'':v);
   try{const m=await request<RoomMediaList>(mediaPath,undefined,token);setMedia(Array.isArray(m?.photos)?m.photos:[]);const v=await fetchRoomPage();applyRoomPage(v)}catch{setError('Attachment accepted. Refreshing conversation…')}
  }finally{lock.current=false;setBusy(false)}
 }
 const pollSync=useRef<PollSync|null>(null);
 async function readPolls(scope:PollSync){
  const version=++scope.version;
  scope.reading=true;
  const current=()=>pollSync.current===scope&&scope.version===version;
  try{
   const next=await fetchRoomPolls(request,pollsPath,token);
   if(!current())return false;
   setPolls(next);setPollsReady(true);
   setPollError(previous=>previous===savedPollUnavailable?'':previous);
   return true;
  }catch{
   if(current()){setPolls([]);setPollsReady(false)}
   return false;
  }finally{if(current())scope.reading=false}
 }
 function beginPollWrite(){
  const scope=pollSync.current;
  if(!scope||scope.writing)return null;
  scope.version++;scope.reading=false;scope.writing=true;
  setVoting(true);setPollError('');
  return scope;
 }
 function endPollWrite(scope:PollSync){
  scope.writing=false;
  if(pollSync.current===scope)setVoting(false);
 }
 async function publishPoll(payload:object){
  const scope=beginPollWrite();
  if(!scope)throw Error('Another poll action is still saving. Try again.');
  try{
   await request(pollsPath,payload,token);
   if(pollSync.current===scope)await readPolls(scope);
  }finally{endPollWrite(scope)}
 }
 async function vote(p:Poll,n:number){
  const scope=beginPollWrite();
  if(!scope)return;
  const choices=p.kind==='quiz'?[n]:p.selected.includes(n)?p.selected.filter(x=>x!==n):p.multiple?[...p.selected,n]:[n];
  try{
   await request(pollsPath+'/'+p.id+'/vote',{choices,quiz:p.kind==='quiz',visible:p.anonymous===false},token);
   if(pollSync.current===scope&&!await readPolls(scope)&&pollSync.current===scope)setPollError(savedPollUnavailable);
  }catch{if(pollSync.current===scope)setPollError('Vote not confirmed. Retry.')}
  finally{endPollWrite(scope)}
 }
 useEffect(()=>{
  const scope:PollSync={version:0,reading:false,writing:false};
  pollSync.current=scope;
  setPolls([]);setPollsReady(false);setVoting(false);setPollError('');
  const load=()=>{if(!scope.writing&&!scope.reading)void readPolls(scope)};
  load();
  const timer=window.setInterval(load,8000);
  return()=>{pollSync.current=null;window.clearInterval(timer)};
 },[pollsPath,token,request]);
 const [profileMessage,setProfileMessage]=useState<string|null>(null),[profile,setProfile]=useState<SenderProfile|null>(null),[profileStatus,setProfileStatus]=useState('');
 useEffect(()=>{
  if(!profileMessage)return;
  let active=true;
  setProfile(null);setProfileStatus('Loading profile…');
  request<{profile:SenderProfile}>('/v1/rooms/'+encodeURIComponent(room.id)+'/messages/'+encodeURIComponent(profileMessage)+'/profile',undefined,token).then(v=>{if(active){setProfile(v.profile);setProfileStatus('')}}).catch(()=>{if(active)setProfileStatus('Public profile unavailable.')});
  return()=>{active=false};
 },[profileMessage,room.id,token,request]);
 const [friend,setFriend]=useState<{state:string;chatEnabled:boolean;conversationId?:string;reported?:boolean}|null>(null),[friendBusy,setFriendBusy]=useState(false),[friendError,setFriendError]=useState('');
 const friendPath=profileMessage?'/v1/rooms/'+encodeURIComponent(room.id)+'/messages/'+encodeURIComponent(profileMessage)+'/friend':'';
 useEffect(()=>{let active=true;setFriend(null);setFriendError('');if(friendPath)request<{state:string;chatEnabled:boolean}>(friendPath,undefined,token).then(v=>{if(active)setFriend(v)}).catch(()=>{if(active)setFriendError('Friend status unavailable.')});return()=>{active=false}},[friendPath,token,request]);
 async function friendAction(action?:string){if(!friendPath||friendBusy)return;setFriendBusy(true);setFriendError('');try{const v=await request<{state:string;chatEnabled:boolean;conversationId?:string;reported?:boolean}>(friendPath,action?{action}:undefined,token);setFriend(v);if(v.reported)setFriendError('Safety report submitted.');if(v.conversationId)await onChat(v.conversationId)}catch(e){setFriendError(e instanceof Error?e.message:'Friend action unavailable.')}finally{setFriendBusy(false)}}
 const friendControls=<div style={{padding:'0 16px 12px',display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}>{friend?.state==='none'&&<button disabled={friendBusy} onClick={()=>void friendAction('add')}>Add friend</button>}{friend?.state==='incoming'&&<><button disabled={friendBusy} onClick={()=>void friendAction('accept')}>Accept friend</button><button disabled={friendBusy} onClick={()=>void friendAction('decline')}>Decline</button></>}{friend?.state==='outgoing'&&<><span>Friend request sent</span><button disabled={friendBusy} onClick={()=>void friendAction('remove')}>Cancel</button></>}{friend?.state==='accepted'&&<><span>Friends</span><button disabled={friendBusy||!friend.chatEnabled} onClick={()=>void friendAction('chat')}>Message</button><button disabled={friendBusy} onClick={()=>void friendAction('remove')}>Remove friend</button><button disabled={friendBusy} onClick={()=>void friendAction('block')}>Block</button></>}{friend?.state==='unavailable'&&<span>Friend requests unavailable for this account.</span>}{friend&&<><button disabled={friendBusy} onClick={()=>void friendAction('report')}>Report</button>{friend.state!=='accepted'&&<button disabled={friendBusy} onClick={()=>void friendAction('block')}>Block</button>}</>}<button disabled={friendBusy} onClick={()=>void friendAction()}>Refresh friend status</button>{friendError&&<p role="status">{friendError}</p>}</div>;
 const generation=useRef(0),lock=useRef(false),roomReadVersion=useRef(0),retry=useRef<{id:string;text:string}|null>(null);
 function navigateRoomHistory(next:string[]){
  if(lock.current)return;
  generation.current++;
  setMessages([]);setNextRoomBefore(null);setLoaded(false);setRoomBefore(null);setHistoryErrorClear();
  setRoomHistory(next);
 }
 function setHistoryErrorClear(){setError('');setActionMessage(null);setMoreReactions(false)}
 function applyRoomPage(v:RoomHistoryPage){
  if((currentRoomBefore||roomQuery!==null)&&v.nextBefore===undefined)throw Error('Older room history unavailable');
  setMessages(v.messages);setActionsReady(v.messageActions===true);setLoaded(true);setError('');
  setNextRoomBefore(typeof v.nextBefore==='string'&&v.nextBefore!==currentRoomBefore?v.nextBefore:null);
 }

 const thread=useRef<HTMLDivElement>(null),last=useRef<string|undefined>(undefined);
 useEffect(()=>{const el=thread.current,m=messages[messages.length-1];if(el&&m&&m.id!==last.current&&(!last.current||m.own||el.scrollHeight-el.scrollTop-el.clientHeight<160))el.scrollTop=el.scrollHeight;last.current=m?.id},[messages]);
 useEffect(()=>{let active=true;const revision=generation.current;
  const poll=async()=>{
   // A write performs its own follow-up read. Do not apply an older
   // background snapshot (including an error) after that write finishes.
   const readVersion=roomReadVersion.current;
   const current=()=>active&&revision===generation.current&&readVersion===roomReadVersion.current&&!lock.current;
   try{
   if(lock.current||document.visibilityState==='hidden')return 8000;
   const v=await fetchRoomPage();
   if(current())applyRoomPage(v);
  }catch{
   if(current()){
    setMessages([]);setNextRoomBefore(null);if(roomQuery===null)setMessageSearch('');setRoomBefore(null);setActionMessage(null);setLoaded(false);setError('Room unavailable. Check access or connection.');
   }
  }
  return 8000;
  };
  const polling=foregroundChatPolling(poll,{set:(callback,delay)=>window.setTimeout(callback,delay),clear:timer=>window.clearTimeout(timer)});
  const wake=()=>{if(document.visibilityState!=='hidden')polling.wake()};
  window.addEventListener('online',wake);window.addEventListener('focus',wake);
  document.addEventListener('visibilitychange',wake);polling.wake();
  return()=>{active=false;generation.current++;polling.stop();window.removeEventListener('online',wake);window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake)};
 },[historyPath,roomQuery,token,request]);
 async function send(){
  if(lock.current||!loaded||!room.canPost)return;
  const text=draft.trim();if(!text||new TextEncoder().encode(text).length>4096){setError('Enter up to 4096 UTF-8 bytes.');return}
  const row=retry.current?.text===text?retry.current:{id:crypto.randomUUID(),text};retry.current=row;
  const revision=generation.current;lock.current=true;roomReadVersion.current++;setBusy(true);
  try{await request(path,row,token);if(generation.current!==revision)return;retry.current=null;setDraft('');try{const v=await fetchRoomPage();if(generation.current===revision)applyRoomPage(v)}catch{if(generation.current===revision)setError('Message accepted by server. Refreshing conversation…')}}catch{if(generation.current===revision)setError('Send not confirmed. Retry the same message.')}finally{lock.current=false;if(generation.current===revision)setBusy(false)}
 }
 async function messageAction(m:RoomMessage,action:string,emoji?:string|null){
  if(lock.current||!actionsReady)return;
  if(action==='deleteForEveryone'&&!window.confirm('Delete this message for everyone?'))return;
  lock.current=true;roomReadVersion.current++;setBusy(true);setActionMessage(null);setMoreReactions(false);
  try{await request(path+'/'+encodeURIComponent(m.id)+'/actions',{action,...(action==='react'?{emoji}: {})},token);
   if(action.startsWith('delete')){
    setMessages(old=>old.filter(x=>x.id!==m.id));
    if(room.classNoticeCandidate===true)setRemovedNoticeIds(old=>old.includes(m.id)?old:[...old,m.id].slice(-500));
   }
   const v=await fetchRoomPage();applyRoomPage(v);
  }catch(e){setError(e instanceof Error?e.message:'Message action not confirmed. Retry.')}finally{lock.current=false;setBusy(false)}
 }
 const roomSearch=useMemo(()=>createChatTextSearch(messages.filter(m=>!hidden.includes(m.id)).map(m=>({text:m.senderName+' '+m.text,message:m}))),[messages,hidden]);
 const roomWindow=chatRenderWindow(roomSearch(roomQuery===null?messageSearch:'').map(row=>row.message),roomBefore);
 const visibleMessages=roomWindow.rows;
 function searchWholeRoom(){
  const query=messageSearch.trim().replace(/\s+/gu,' ');
  if(lock.current||!query||new TextEncoder().encode(query).length>320||query.split(' ').length>16)return;
  if(roomQuery===query&&!roomHistory.length)return;
  setRoomQuery(query);navigateRoomHistory([]);
 }
 function changeRoomSearch(value:string){
  setMessageSearch(value);setRoomBefore(null);
  if(roomQuery!==null){setRoomQuery(null);navigateRoomHistory([])}
 }
 function reply(m:RoomMessage){setDraft(v=>'> '+m.senderName.slice(0,100)+': '+m.text.slice(0,350).replace(/\n/g,' ')+'\n\n'+v);setActionMessage(null)}
 if(profileMessage)return <section className="schoolday-public-profile-page"><button type="button" className="schoolday-profile-back" onClick={()=>{setProfileMessage(null);setProfile(null)}}>‹ Back to chat</button><h2>Public profile</h2>{profile?<PublicProfileContent name={profile.fullName} rank={profile.rank} points={profile.points} visible={profile.publicProfile} friendActions={friendControls}/>:<p role="status">{profileStatus}</p>}</section>;
 return <><div className="schoolday-thread-tools">{loaded&&!room.id.startsWith("community-")&&<RoomSafety key={JSON.stringify([room.id,room.role])} room={room} messages={visibleMessages} request={request} token={token}/>}<input type="search" aria-label="Search recent messages" placeholder="Search recent messages" value={messageSearch} maxLength={160} onChange={e=>changeRoomSearch(e.target.value)} aria-describedby="room-search-scope"/><button type="button" disabled={busy||!messageSearch.trim()||roomQuery===messageSearch.trim()} onClick={searchWholeRoom}>Search entire room</button><small id="room-search-scope">{roomQuery===null?'Matching loaded messages':'Searching room history'}</small>{hidden.length>0&&<button type="button" onClick={()=>setHidden([])}>Restore hidden</button>}</div>{room.classNoticeCandidate===true&&<PinnedClassNotice roomId={room.id} token={token} request={request} visible={loaded} suppressedIds={[...hidden,...removedNoticeIds]}/>}<div ref={thread} className="live-chat-thread schoolday-room-thread" aria-live="polite">
 {error&&<p role="status">{error}</p>}{pollError&&<p role="status">{pollError}</p>}
 {loaded&&!messages.length&&<p className="live-thread-empty">No messages yet.</p>}
 {messageSearch&&loaded&&!visibleMessages.length&&<p className="live-thread-empty">{roomQuery===null?'No matching recent messages.':'No matching room messages.'}</p>}
 {roomWindow.olderBeforeId?<button type="button" onClick={()=>setRoomBefore(roomWindow.olderBeforeId)}>Older loaded messages</button>:nextRoomBefore&&<button type="button" disabled={busy} onClick={()=>navigateRoomHistory([...roomHistory,nextRoomBefore])}>Load older room messages</button>}
 {visibleMessages.map((m,i)=><div key={m.id} className="schoolday-message-entry">{(i===0||new Date(m.created).toDateString()!==new Date(visibleMessages[i-1].created).toDateString())&&<div className="schoolday-message-day">{new Date(m.created).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"})}</div>}<div className={"schoolday-message-row"+(m.own?" own":"")}>{!m.own&&<PollVoterAvatar voter={{id:m.id,name:m.senderName}} path={path+'/'+encodeURIComponent(m.id)+'/avatar'} token={token} request={request} size={30}/>} <div className={'live-chat-bubble'+(m.own?' own':'')} onContextMenu={e=>{e.preventDefault();setActionMessage(m)}}><button type="button" className="schoolday-message-options" aria-label="Message actions" onClick={()=>setActionMessage(m)}>⋯</button>{!m.own&&<small><button type="button" style={{background:'transparent',border:0,padding:0,color:'inherit',font:'inherit',textAlign:'left',cursor:'pointer'}} onClick={()=>setProfileMessage(m.id)} aria-label={'Open public profile of '+m.senderName}>{m.senderName}</button></small>}{(()=>{const item=media.find(x=>x.id===m.id);return item?<RoomMedia key={item.id} path={mediaPath+'/'+item.id} token={token} request={request} type={item.contentType}/>:null})()}{(()=>{const p=polls.find(x=>x.id===m.id);return p?<div><strong>{p.question}</strong><p>{p.kind==='quiz'?'Quiz · One answer':p.anonymous===false?'Poll · Voters visible':'Anonymous poll'}{p.closed?' · Closed':''}</p>{p.kind!=='quiz'&&p.anonymous===false&&<small>Your name and avatar are visible when you vote.</small>}{p.options.map((option,n)=><div key={n} style={{display:'flex',alignItems:'center',gap:5,flexWrap:'wrap'}}><button type="button" aria-pressed={p.selected.includes(n)} disabled={voting||p.closed||!room.canPost||(p.kind==='quiz'&&p.selected.length>0)} onClick={()=>void vote(p,n)}>{p.selected.includes(n)?'✓ ':''}{option}{p.kind==='quiz'?(p.correctChoice===n?' · Correct answer':''):' · '+(p.counts[n]||0)}</button>{p.kind!=='quiz'&&p.anonymous===false&&p.voters?.[n]?.map(v=><PollVoterAvatar key={v.id} voter={v} path={pollsPath+'/'+p.id+'/avatar/'+encodeURIComponent(v.id)} token={token} request={request}/>)}{p.kind!=='quiz'&&p.anonymous===false&&(p.counts[n]||0)>(p.voters?.[n]?.length||0)&&<small>+{(p.counts[n]||0)-(p.voters?.[n]?.length||0)}</small>}</div>)}<small>{p.totalVotes??0} {p.kind==='quiz'?'participants':'total voters'}</small>{p.kind==='quiz'&&p.selected.length>0&&<p role="status">{p.correctChoice===p.selected[0]?'Correct!':'Incorrect.'} {p.explanation}</p>}</div>:<p>{m.text}</p>})()}{!!m.reactions?.length&&<div style={{display:'flex',gap:5,flexWrap:'wrap'}}>{m.reactions.map(r=><button key={r.emoji} type="button" aria-pressed={r.mine} disabled={!actionsReady||busy||!room.canPost} onClick={()=>void messageAction(m,'react',r.mine?null:r.emoji)}>{r.emoji} {r.count}</button>)}</div>}{Number.isFinite(m.created)&&m.created>0&&<time dateTime={new Date(m.created).toISOString()}>{new Date(m.created).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})}</time>}</div></div></div>)}
 {roomWindow.hasNewer?<button type="button" onClick={()=>setRoomBefore(roomWindow.newerBeforeId)}>Newer loaded messages</button>:roomHistory.length>0&&<button type="button" disabled={busy} onClick={()=>navigateRoomHistory(roomHistory.slice(0,-1))}>Newer room page</button>}
 </div>{actionMessage&&<div className="schoolday-message-overlay" onClick={()=>setActionMessage(null)}><section role="dialog" aria-modal="true" aria-label="Message actions" onClick={e=>e.stopPropagation()} className="schoolday-message-action-sheet"><p className="schoolday-action-excerpt">{actionMessage.text}</p>{actionsReady&&room.canPost&&<div style={{display:"flex",flexWrap:"wrap",gap:4}}>{reactionEmojis.slice(0,moreReactions?12:6).map(e=><button key={e} type="button" aria-label={"React "+e} style={{width:"auto",fontSize:22,padding:5}} disabled={busy} onClick={()=>void messageAction(actionMessage,"react",actionMessage.reactions?.some(r=>r.mine&&r.emoji===e)?null:e)}>{e}</button>)}<button type="button" onClick={()=>setMoreReactions(v=>!v)}>{moreReactions?"−":"+"}</button></div>}{room.canPost&&<button type="button" onClick={()=>reply(actionMessage)}>↩ Reply with quote</button>}<button type="button" onClick={()=>{void navigator.clipboard.writeText(actionMessage.text).catch(()=>setError("Clipboard unavailable."));setActionMessage(null)}}>Copy text</button>{typeof navigator.share==="function"&&!media.some(m=>m.id===actionMessage.id)&&!polls.some(p=>p.id===actionMessage.id)&&<button type="button" onClick={()=>{void navigator.share({text:actionMessage.text}).catch(()=>{});setActionMessage(null)}}>Share text</button>}{actionsReady?<><button type="button" disabled={busy} onClick={()=>void messageAction(actionMessage,"deleteForMe")}>Delete for me</button>{actionMessage.own&&<button type="button" style={{color:"#b91c1c"}} disabled={busy} onClick={()=>void messageAction(actionMessage,"deleteForEveryone")}>Delete for everyone</button>}</>:<button type="button" onClick={()=>{setHidden(v=>[...v,actionMessage.id]);setActionMessage(null)}}>Hide in this view</button>}<button type="button" onClick={()=>setActionMessage(null)}>Cancel</button></section></div>}{room.canPost?<form className="live-chat-composer" onSubmit={e=>{e.preventDefault();void send()}}><ChatComposerControls onMedia={sendMedia} onPoll={pollsReady?publishPoll:undefined} loadQuizBank={pollsReady?async()=>{const r=await request<{questions:import('./ChatActivityCreator').RoomQuizQuestion[]}>(pollsPath+'/bank',undefined,token);return r.questions}:undefined} onDraft={text=>setDraft(previous=>previous.trim()?previous+'\n\n'+text:text)} hasText={!!draft.trim()} canSend={loaded&&!busy&&!!draft.trim()}><textarea aria-label="Room message" placeholder="Write a message…" rows={1} value={draft} onChange={e=>setDraft(e.target.value)} disabled={!loaded||busy}/></ChatComposerControls></form>:<p className="live-room-notice">You have read-only access to this room.</p>}</>;
}

type CommunityMember={id:string;name:string;role:string};
type CommunityRoster={members:CommunityMember[];ownId:string};
export function CommunityMembers({roomId,token,request}:{roomId:string;token:string;request:Request}){
 const [open,setOpen]=useState(false),[roster,setRoster]=useState<CommunityRoster|null>(null),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const path='/v1/rooms/'+encodeURIComponent(roomId)+'/community';
 async function refresh(){try{setRoster(await request<CommunityRoster>(path,undefined,token))}catch{setRoster(null);setStatus('Unable to load group members.')}}
 async function action(action:string,targetId?:string){if(busy)return;setBusy(true);setStatus('');try{const v=await request<{removed:boolean;votes?:number}>(path,{action,targetId},token);setStatus(v.removed?'Administrator role updated.':`Removal votes: ${v.votes}/4`);await refresh()}catch{setStatus('Action unavailable. Refresh members and try again.')}finally{setBusy(false)}}
 const admin=roster?.members.some(m=>m.id===roster.ownId&&m.role==='administrator');
 return <div className="live-room-notice"><button type="button" aria-expanded={open} onClick={()=>{setOpen(!open);if(!open){setStatus('');void refresh()}else setRoster(null)}}>Members &amp; admins</button>{open&&<><button type="button" disabled={busy} onClick={()=>void refresh()}>Refresh</button>{status&&<p role="status">{status}</p>}{roster&&<div style={{maxHeight:240,overflowY:'auto'}}>{roster.members.map(m=><div key={m.id} className="live-chat-row"><span className="live-contact-label"><strong>{m.name}</strong><small>{m.role==='administrator'?'Admin':'Member'}{m.id===roster.ownId?' · You':''}</small></span>{admin&&m.role==='administrator'&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm(m.id===roster.ownId?'Resign as administrator?':'Vote to remove this administrator?'))void action(m.id===roster.ownId?'resign':'removeVote',m.id)}}>{m.id===roster.ownId?'Resign':'Vote to remove'}</button>}</div>)}</div>}</>}</div>
}

export function InstitutionGroupsPage(props:Parameters<typeof ScopedGroups>[0]){
 return <ScopedGroups key={JSON.stringify([props.roomId,props.token,props.account])} {...props}/>;
}
function ScopedGroups({roomId,token,account,request,onBack,onOpen,initialSearch=''}:{account:string;initialSearch?:string;roomId:string;token:string;request:Request;onBack:()=>void;onOpen:(id:string)=>Promise<void>}){
 type Group={id:string;name:string;kind:string;joined:boolean;memberCount?:number|null;private?:boolean;session?:string;closed?:boolean;manage?:boolean;invited?:boolean};
 const [search,setSearch]=useState(initialSearch),[loading,setLoading]=useState(true),[listFailed,setListFailed]=useState(false),[groups,setGroups]=useState<Group[]>([]),[canCreate,setCanCreate]=useState(false),[canCreatePrivate,setCanCreatePrivate]=useState(false),[name,setName]=useState(''),[kind,setKind]=useState('class'),[session,setSession]=useState(''),[privateGroup,setPrivateGroup]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[manage,setManage]=useState<string|null>(null),[email,setEmail]=useState('');
 const [activities,setActivities]=useState<{name:string;category:string}[]>([]),[activityCategory,setActivityCategory]=useState('Sports & games'),[activitySearch,setActivitySearch]=useState(''),[activity,setActivity]=useState('');
 const options=activities.filter(a=>a.category===activityCategory&&a.name.toLowerCase().includes(activitySearch.toLowerCase()));
 const path='/v1/rooms/'+roomId+'/subgroups';
 const cache=useRef(new Map<string,Group>());
 const generation=useRef(0);
 const expiry=useRef<number|undefined>(undefined);
 const refresh=useRef<number|undefined>(undefined);
 function cancelTimers(){
  window.clearTimeout(expiry.current);window.clearTimeout(refresh.current);
 }
 function invalidate(){
  generation.current++;clearCatalogue();setLoading(false);
 }
 function clearCatalogue(){
  cancelTimers();
  cache.current.clear();setGroups([]);setActivities([]);setManage(null);setCanCreate(false);setCanCreatePrivate(false);setListFailed(true);
 }
 async function load(background=false){
  if(document.hidden||!navigator.onLine){invalidate();return}
  window.clearTimeout(refresh.current);
  const started=performance.now();
  const current=++generation.current;
  if(!background){setLoading(true);setListFailed(false);setManage(null);setGroups([])}
  try{
   const v=await request<{schema:number;sessionRemainingMs:number;order:string[];upserts:{revision:string;group:Group}[];tombstones:string[];canCreate:boolean;canCreatePrivate?:boolean;availableActivities?:{name:string;category:string}[]}>(path,{action:'sync',known:[...cache.current.keys()]},token,account);
   if(current!==generation.current)return;
   if(v.schema!==1||v.order.length>200||new Set(v.order).size!==v.order.length)throw Error();
   const pool=new Map(cache.current);
   const wanted=new Set(v.order);
   for(const revision of v.tombstones){
    if(wanted.has(revision)||!pool.delete(revision))throw Error();
   }
   for(const {revision,group} of v.upserts){
    if(!wanted.has(revision)||pool.has(revision))throw Error();
    pool.set(revision,group);
   }
   if(pool.size!==wanted.size)throw Error();
   const next=new Map<string,Group>();
   for(const revision of v.order){
    const group=pool.get(revision);
    if(!group||v.tombstones.includes(revision))throw Error();
    next.set(revision,group);
   }
   const remaining=v.sessionRemainingMs-(performance.now()-started);
   if(!Number.isSafeInteger(v.sessionRemainingMs)||remaining<=0||document.hidden||!navigator.onLine)throw Error();
   cancelTimers();
   expiry.current=window.setTimeout(invalidate,Math.min(remaining,75000));
   refresh.current=window.setTimeout(()=>void load(true),60000);
   setManage(id=>[...next.values()].some(g=>g.id===id&&g.manage&&!g.closed)?id:null);
   cache.current=next;
   setGroups([...next.values()]);setActivities(v.availableActivities??[]);setCanCreate(v.canCreate);setCanCreatePrivate(v.canCreatePrivate===true);
   if(!v.canCreatePrivate)setPrivateGroup(false);
  }catch{
   if(current===generation.current)clearCatalogue();
  }finally{if(current===generation.current)setLoading(false)}
 }
 useEffect(()=>{
  function reload(){void load()}
  window.addEventListener('offline',invalidate);
  window.addEventListener('online',reload);
  document.addEventListener('visibilitychange',reload);
  reload();
  return ()=>{
   generation.current++;cancelTimers();cache.current.clear();
   window.removeEventListener('offline',invalidate);
   window.removeEventListener('online',reload);
   document.removeEventListener('visibilitychange',reload);
  };
 },[roomId,token]);
 async function act(body:object){
  if(busy||loading||listFailed)return;
  setBusy(true);setStatus('');
  try{
   await request(path,body,token,account);
   setName('');setActivity('');setEmail('');
   setStatus('Request saved. Refresh Connect to see joined groups. Invitations are available only to eligible members.');
   await load();
  }catch(e){invalidate();setStatus(e instanceof Error?e.message:'Action unavailable.')}finally{setBusy(false)}
 }
 const ranked=[...groups].sort((a,b)=>(b.memberCount??0)-(a.memberCount??0)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
 const discover=ranked.filter(g=>!g.joined&&!g.closed&&(!g.private||g.invited)),top=ranked.filter(g=>g.joined).slice(0,5),query=search.trim().toLowerCase(),matches=ranked.filter(g=>[g.name,g.kind,g.session??''].join(' ').toLowerCase().includes(query));
 const renderGroup=(g:Group,rank?:number)=><div className="schoolday-group-row" key={g.id}>{rank!==undefined&&<span className="schoolday-group-rank">{rank}</span>}<div className="schoolday-group-info"><strong>{g.name}</strong><small>{g.joined&&g.memberCount!=null?g.memberCount+' members · ':''}{g.kind}{g.session?' · '+g.session:''}{g.private?' · Private':''}</small></div>{g.closed?' · Closed':g.joined?<button type="button" onClick={()=>void onOpen(g.id).catch(()=>setStatus('Unable to open group.'))}>Open</button>:<button type="button" disabled={busy} onClick={()=>void act({action:'join',id:g.id})}>{g.invited?'Accept invitation':'Join'}</button>}{g.manage&&!g.closed&&<><button type="button" onClick={()=>{setManage(manage===g.id?null:g.id);setEmail('')}}>Manage session</button>{manage===g.id&&<div>{g.private&&<><label>Institution member email<input type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label><button type="button" disabled={busy||!email.includes('@')} onClick={()=>void act({action:'invite',id:g.id,email})}>Invite</button><button type="button" disabled={busy||!email.includes('@')} onClick={()=>{if(window.confirm('Remove this member’s access?'))void act({action:'remove',id:g.id,email})}}>Remove access</button></>}<button type="button" disabled={busy} onClick={()=>{if(window.confirm('Close this session permanently and make its chat read-only?'))void act({action:'close',id:g.id})}}>Close academic session</button><small>New sessions do not inherit previous messages or members.</small></div>}</>}</div>; return <section className="schoolday-groups-page"><button type="button" onClick={onBack}>‹ Back to chat</button><p>Open and invitation-only institution groups. Membership does not verify enrollment.</p><input type="search" aria-label="Search groups" placeholder="Search groups" value={search} onChange={e=>setSearch(e.target.value)}/><h3>Top groups</h3><p>Your top 5 groups by members.</p><div className="schoolday-group-list">{top.map((g,i)=>renderGroup(g,i+1))}{loading?<p>Loading groups…</p>:listFailed?<><p role="alert">Unable to load groups.</p><button type="button" disabled={busy} onClick={()=>void load()}>Retry group list</button></>:!top.length&&<p>No joined groups yet.</p>}</div>{!query&&!loading&&!listFailed&&<><h3>Groups to join</h3><div className="schoolday-group-list">{discover.map(g=>renderGroup(g))}{!discover.length&&<p>No groups available to join.</p>}</div></>}{query&&!loading&&!listFailed&&<><h3>Search results</h3><div className="schoolday-group-list">{matches.map(g=>renderGroup(g))}{!matches.length&&<p>No matching groups.</p>}</div></>}{canCreate&&<div className="schoolday-group-form"><h3>Add school activity</h3><label>Category<select value={activityCategory} onChange={e=>{setActivityCategory(e.target.value);setActivity('')}}>{['Sports & games','Uniformed units','Clubs & societies'].map(k=><option key={k}>{k}</option>)}</select></label><label>Search activities<input type="search" value={activitySearch} onChange={e=>{setActivitySearch(e.target.value);setActivity('')}}/></label><label>Activity<select value={activity} onChange={e=>setActivity(e.target.value)}><option value="">Select activity</option>{options.map(a=><option key={a.name}>{a.name}</option>)}</select></label><button type="button" disabled={busy||!options.some(a=>a.name===activity)} onClick={()=>void act({action:'create',activity})}>Add activity</button><h3>Create group</h3><label>Group name<input maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><label>Category<select value={kind} onChange={e=>setKind(e.target.value)}>{['class','course','club','research','support','standard','form','subject','faculty','department','programme','teacher','parent','alumni'].map(k=><option key={k}>{k}</option>)}</select></label><label>Academic session<input maxLength={40} placeholder="2027 / Semester 1" value={session} onChange={e=>setSession(e.target.value)}/></label>{canCreatePrivate&&<label><input type="checkbox" checked={privateGroup} onChange={e=>setPrivateGroup(e.target.checked)}/> Private · invite only</label>}<button type="button" disabled={busy||name.trim().length<2} onClick={()=>void act({action:'create',name,kind,session,private:privateGroup})}>Create group</button></div>}{status&&<p role="status">{status}</p>}</section>
}

export function PublicProfileContent({name,rank,points,visible,friendActions}:{name:string;rank?:number;points?:number;visible:boolean;friendActions?:ReactNode}){
 const initials=name.trim().split(/\s+/).slice(0,2).map(s=>s.slice(0,1)).join('').toUpperCase();
 return <div className="schoolday-public-profile-content"><div className="schoolday-profile-cover" aria-hidden="true"/><div className="schoolday-profile-avatar" aria-hidden="true">{initials}</div><div className="schoolday-profile-identity"><h2>{name}</h2><p>Schoolday member</p></div>{friendActions}<section className="schoolday-profile-details"><h3>Details</h3>{visible&&rank!==undefined&&points!==undefined?<><p>Rank {rank}</p><p>{points.toLocaleString()} activity points</p></>:<p>Other profile details are private.</p>}</section></div>
}

type SafetyRow={id?:string;reportId?:string;text?:string;reason:string;reportReason?:string;outcome?:string;appealed?:boolean;appealOutcome?:string;created:number};
type SafetyQueue='my-reports'|'reports'|'appeals';
function RoomSafety({room,messages,request,token}:{room:Room;messages:readonly RoomMessage[];request:Request;token:string}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [open,setOpen]=useState(false);
 useEffect(()=>{dialog.current?.close();reset();setOpen(false)},[token]);
 const [queue,setQueue]=useState<SafetyQueue|null>(null);
 const [rows,setRows]=useState<SafetyRow[]>([]);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [reason,setReason]=useState('safety'),[appeal,setAppeal]=useState('incorrect_disposition');
 const root='/v1/rooms/'+encodeURIComponent(room.id);
 const generation=useRef(0);
 function reset(){
  generation.current++;setBusy(false);setRows([]);setQueue(null);setNotice('');
 }
 async function load(q:SafetyQueue){
  const id=++generation.current;
  setQueue(q);setRows([]);setBusy(true);setNotice('');
  try{
   const result=await request<{reports?:SafetyRow[];appeals?:SafetyRow[]}>(root+'/moderation/'+q,undefined,token);
   if(id!==generation.current)return;
   const items=q==='appeals'?result.appeals:result.reports;
   if(!items)throw Error();
   setRows(items);if(!items.length)setNotice('No records.');
  }catch{if(id===generation.current)setNotice('Queue unavailable. Check access and retry.')}
  finally{if(id===generation.current)setBusy(false)}
 }
 async function submit(path:string,body:object,ack:string,label:string){
  if(busy||!window.confirm(label+'? This action will be recorded.'))return;
  const id=++generation.current;
  setBusy(true);setNotice('');
  try{
   const result=await request<Record<string,boolean>>(root+path,body,token);
   if(result[ack]!==true)throw Error();
   if(id===generation.current){setRows([]);setQueue(null);setNotice('Recorded. Open the queue to refresh.')}
  }catch{if(id===generation.current){setRows([]);setNotice('Could not confirm. Refresh before retrying.')}}
  finally{if(id===generation.current)setBusy(false)}
 }
 return <><button type="button" onClick={()=>{setOpen(true);dialog.current?.showModal()}}>Room safety</button>
 <dialog ref={dialog} aria-label="Room safety" onClose={()=>{reset();setOpen(false)}} style={{maxWidth:'min(92vw, 38rem)',maxHeight:'80vh',overflow:'auto',overflowWrap:'anywhere'}}>
  <button type="button" onClick={()=>dialog.current?.close()}>Close</button>
  <h2>Room safety</h2><p>Reports are private. Decisions do not remove messages. To block a contact, open their profile.</p>
  {open&&<fieldset disabled={busy} style={{minWidth:0}}>
   <button type="button" onClick={reset}>Report a message</button>
   <button type="button" onClick={()=>void load('my-reports')}>My reports</button>
   {room.role==='administrator'&&<><button type="button" onClick={()=>void load('reports')}>Review reports</button>
    <button type="button" onClick={()=>void load('appeals')}>Review appeals</button></>}
   <p role="status">{busy?'Working…':notice}</p>
   {!queue?<><label>Report reason <select value={reason} onChange={e=>setReason(e.target.value)}>
    {['safety','harassment','spam','other'].map(r=><option key={r}>{r}</option>)}</select></label>
    <p>Other members’ messages in the current view</p>
    {messages.filter(m=>!m.own).map(m=><article key={m.id}><p>{m.senderName} · {m.text}</p>
     <button type="button" onClick={()=>void submit('/messages/'+encodeURIComponent(m.id)+'/report',{reason},'reported','Report this message for '+reason)}>Report message</button></article>)}
   </>:<>
    {queue==='my-reports'&&<label>Appeal reason <select value={appeal} onChange={e=>setAppeal(e.target.value)}>
     <option value="incorrect_disposition">Incorrect decision</option><option value="safety_context">Safety context</option><option value="other">Other</option></select></label>}
    {rows.map(r=>{
     const id=r.id||r.reportId;if(!id)return null;
     const path='/moderation/'+queue+'/'+encodeURIComponent(id);
     return <article key={id}><p>{new Date(r.created).toLocaleString()} · {r.reportReason} {r.reason.replaceAll('_',' ')} · {r.outcome||'pending'}</p>
      {r.text&&<p>{r.text}</p>}
      {queue==='my-reports'?(r.appealed?<p>Appeal: {r.appealOutcome||'pending'}</p>:r.outcome==='dismissed'&&
       <button type="button" onClick={()=>void submit(path+'/appeal',{reason:appeal},'appealed','Appeal this decision')}>Appeal decision</button>):
       !r.outcome&&['upheld','dismissed'].map(outcome=><button key={outcome} type="button" onClick={()=>void submit(path+'/decision',{outcome},'recorded','Record '+outcome)}>{outcome==='upheld'?'Uphold':'Dismiss'}</button>)}
     </article>
    })}
   </>}
  </fieldset>}
 </dialog></>
}

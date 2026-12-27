import {useEffect,useMemo,useRef,useState} from 'react';
import {isJoinedMetadataGrantUsable,knownJoinedRoomRevisions,visibleJoinedRoomMetadata,type JoinedMetadataGrant,type JoinedMetadataOwner} from './joinedRoomMetadata';
import {clearJoinedMetadata,joinedMetadataClock,readJoinedMetadata,retireJoinedMetadata,saveJoinedMetadata} from './joinedRoomMetadataStore';
import {watchLiveStorage} from './liveStorageCoordination';

type Session={token:string;expiresAt:number;user:{id:string}};
type Request=<T>(path:string,body?:object,token?:string,expectedAccount?:string)=>Promise<T>;
type Controls={observe:(ids:string[])=>void;retire:()=>void};
const statusOf=(error:unknown)=>typeof error==='object'&&error!==null&&'status' in error?Number(error.status):null;

export function useJoinedRoomMetadata(base:string,session:Session|null,enabled:boolean,request:Request){
 const token=session?.token??'',account=session?.user.id??'',sessionExpiry=session?.expiresAt??0;
 const owner=useMemo<JoinedMetadataOwner|null>(()=>base&&account&&sessionExpiry&&token
  ?{base,account,sessionExpiry,instance:crypto.randomUUID()}:null,[base,account,sessionExpiry,token]);
 const activeOwner=useRef(owner);activeOwner.current=owner;
 const lastOwner=useRef<JoinedMetadataOwner|null>(null);
 const [grant,setGrant]=useState<JoinedMetadataGrant|null>(null),grantRef=useRef<JoinedMetadataGrant|null>(null);
 const control=useRef<Controls|null>(null);
 // Session replacement/log out retires the old key. A page restart simply
 // creates a fresh document instance and cannot reuse the prior grant.
 useEffect(()=>{
  const old=lastOwner.current;
  if(old&&old!==owner){lastOwner.current=null;void retireJoinedMetadata(old).catch(()=>{})}
  if(owner&&enabled)lastOwner.current=owner;
 },[owner,enabled]);
 useEffect(()=>{
  grantRef.current=null;setGrant(null);
  if(!owner||!enabled)return;
  let active=true,epoch=0,busy=false,retired=false,clearing=false,liveIds:Set<string>|null=null;
  const current=()=>active&&!retired&&activeOwner.current===owner;
  const foreground=()=>document.visibilityState==='visible'&&navigator.onLine!==false;
  const show=(value:JoinedMetadataGrant|null)=>{
   if(!current())return;
   const allowed=value&&(!liveIds||value.entries.every(e=>liveIds!.has(e.room.id)))&&isJoinedMetadataGrantUsable(owner,value,joinedMetadataClock());
   const next=allowed?value:null,previous=grantRef.current;
   if(previous&&next&&previous.scope===next.scope&&previous.issuedAt===next.issuedAt&&previous.deadlineMono===next.deadlineMono)return;
   if(previous===next)return;
   grantRef.current=next;setGrant(next);
  };
  const discard=async(permanent=false)=>{
   epoch++;grantRef.current=null;setGrant(null);if(permanent)retired=true;
   clearing=true;
   try{
    if(permanent)await retireJoinedMetadata(owner);
    else for(let attempt=0;attempt<8;attempt++){
     const state=await readJoinedMetadata(owner);
     if(state.retired||await clearJoinedMetadata(owner,state.generation))break;
    }
   }catch{/* Any unreadable or unpurged record must remain hidden. */}
   finally{clearing=false;}
  };
  const reread=async()=>{
   if(!current()||clearing)return;
   const before=epoch;
   try{
    const state=await readJoinedMetadata(owner);
    if(!current()||before!==epoch||clearing)return;
    if(state.retired){retired=true;grantRef.current=null;setGrant(null);return;}
    if(state.grant&&liveIds&&!state.grant.entries.every(e=>liveIds!.has(e.room.id))){void discard();return}
    show(state.grant);
   }catch{if(current()&&before===epoch)show(null)}
  };
  const refresh=async()=>{
   if(!current()||!foreground()||busy||clearing)return;
   if(owner.sessionExpiry<=Date.now()){void discard(true);return}
   busy=true;const before=epoch;
   try{
    const state=await readJoinedMetadata(owner);
    if(!current()||epoch!==before||clearing)return;
    if(state.retired){retired=true;grantRef.current=null;setGrant(null);return}
    const started=joinedMetadataClock(),known=knownJoinedRoomRevisions(owner,state.grant,started);
    let response:unknown;
    try{response=await request<unknown>('/v1/rooms/joined-metadata/sync',{known},token,owner.account)}
    catch(error){if(current()&&before===epoch){const status=statusOf(error);if(status!==null)await discard([401,403,409].includes(status));else await reread()}return}
    const ended=joinedMetadataClock();
    if(!current()||epoch!==before||clearing||!foreground())return;
    try{
     const next=await saveJoinedMetadata(owner,state,response,started,ended);
     if(!current()||epoch!==before||clearing)return;
     if(next?.grant&&liveIds&&!next.grant.entries.every(e=>liveIds!.has(e.room.id))){await discard();return}
     if(next)show(next.grant);else await reread();
    }catch{if(current()&&before===epoch)await discard()}
   }catch{if(current()&&before===epoch)show(null)}
   finally{busy=false;}
  };
  control.current={
   observe(ids){
    if(!current())return;liveIds=new Set(ids);
    const cached=grantRef.current;
    if(cached&&!cached.entries.every(e=>liveIds!.has(e.room.id)))void discard().then(()=>refresh());
   },
   retire(){if(active)void discard(true)}
  };
  const wake=()=>{if(document.visibilityState==='visible'){void reread();void refresh()}}
  const hide=()=>{if(document.visibilityState==='hidden'){grantRef.current=null;setGrant(null)}else wake()};
  const pageHide=()=>{void discard()};
  const notify=watchLiveStorage(kind=>{if(kind==='joined-metadata')void reread()});
  // Poll only while foreground and online. Independently re-check the local
  // generation and monotonic expiry even if notification transports fail.
  const poll=window.setInterval(()=>void refresh(),45_000);
  const expiry=window.setInterval(()=>{if(document.visibilityState==='visible')void reread()},1000);
  window.addEventListener('online',wake);window.addEventListener('offline',wake);
  window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',wake);
  document.addEventListener('visibilitychange',hide);
  void refresh();
  return()=>{
   active=false;epoch++;control.current=null;grantRef.current=null;notify();
   window.clearInterval(poll);window.clearInterval(expiry);
   window.removeEventListener('online',wake);window.removeEventListener('offline',wake);
   window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',wake);
   document.removeEventListener('visibilitychange',hide);
  };
 },[owner,enabled,request,token]);
 // Feature removal must hide values synchronously; clear the prior local
 // capability without permanently retiring an otherwise valid session.
 useEffect(()=>{
  if(owner&&!enabled&&lastOwner.current===owner)void readJoinedMetadata(owner).then(state=>state.retired?false:clearJoinedMetadata(owner,state.generation)).catch(()=>{});
 },[owner,enabled]);
 const rooms=enabled&&owner&&document.visibilityState==='visible'
  ?visibleJoinedRoomMetadata(owner,grant,joinedMetadataClock()):[];
 return {rooms,observeLiveRooms:(ids:string[])=>control.current?.observe(ids),retire:()=>{control.current?.retire();if(owner&&!control.current&&lastOwner.current===owner)void retireJoinedMetadata(owner).catch(()=>{})}};
}

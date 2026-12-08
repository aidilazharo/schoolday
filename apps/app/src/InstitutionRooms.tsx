import {useEffect,useState,useRef} from 'react';
import {GroupAvatar} from './GroupAvatar';
export type Room={id:string;name:string;kind:string;institutionId:string;institutionName:string;institutionKind:string;logoKey:string|null;role:string;canPost:boolean};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type RoomMessage={id:string;senderName:string;own:boolean;text:string;created:number};
const logoChannel=(key:string|null)=>key==='sk'?'school':key==='smk'?'secondary':key==='um'?'university':'';
export function InstitutionAvatar({room,size=44}:{room:Room;size?:number}){return <GroupAvatar channel={logoChannel(room.logoKey)} title={room.institutionName} size={size}/>}
export function InstitutionRoomList({rooms,selected,search,onSelect}:{rooms:Room[];selected:string;search:string;onSelect:(r:Room)=>void}){
 const visible=rooms.filter(r=>(r.name+' '+r.institutionName+' '+r.role).toLowerCase().includes(search.trim().toLowerCase()));
 const institutions=Array.from(new Map(visible.map(r=>[r.institutionId,r.institutionName])).entries());
 return <>{institutions.map(([id,name])=><section key={id} className="live-institution-group"><h2>{name}</h2>{visible.filter(r=>r.institutionId===id).map(r=><button type="button" key={r.id} className={'live-chat-row'+(r.id===selected?' selected':'')} aria-pressed={r.id===selected} onClick={()=>onSelect(r)}><InstitutionAvatar room={r}/><span className="live-contact-label"><strong>{r.name}</strong><small>{r.role} · {r.canPost?'Group room':'Read only'}</small></span><span aria-hidden="true">›</span></button>)}</section>)}</>;
}
export function InstitutionRoomThread({room,token,request}:{room:Room;token:string;request:Request}){
 const [messages,setMessages]=useState<RoomMessage[]>([]),[draft,setDraft]=useState(''),[error,setError]=useState(''),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false);
 const generation=useRef(0),lock=useRef(false),retry=useRef<{id:string;text:string}|null>(null);
 const path='/v1/rooms/'+encodeURIComponent(room.id)+'/messages';
 useEffect(()=>{let active=true,timer:number|undefined;const revision=generation.current;
  const poll=async()=>{try{const v=await request<{messages:RoomMessage[]}>(path,undefined,token);if(active&&revision===generation.current){setMessages(v.messages);setLoaded(true);setError('')}}catch{if(active&&revision===generation.current){setMessages([]);setLoaded(false);setError('Room unavailable. Check access or connection.')}}finally{if(active)timer=window.setTimeout(poll,8000)}};
  void poll();return()=>{active=false;generation.current++;window.clearTimeout(timer)};
 },[path,token,request]);
 async function send(){
  if(lock.current||!loaded||!room.canPost)return;
  const text=draft.trim();if(!text||new TextEncoder().encode(text).length>4096){setError('Enter up to 4096 UTF-8 bytes.');return}
  const row=retry.current?.text===text?retry.current:{id:crypto.randomUUID(),text};retry.current=row;
  const revision=generation.current;lock.current=true;setBusy(true);
  try{await request(path,row,token);if(generation.current!==revision)return;retry.current=null;setDraft('');const v=await request<{messages:RoomMessage[]}>(path,undefined,token);if(generation.current===revision){setMessages(v.messages);setError('')}}catch{if(generation.current===revision)setError('Send not confirmed. Retry the same message.')}finally{lock.current=false;if(generation.current===revision)setBusy(false)}
 }
 return <><div className="live-room-notice">Institution room · Visible to authorized members and service administrators. Not end-to-end encrypted.</div><div className="live-chat-thread" aria-live="polite">
 {error&&<p role="status">{error}</p>}
 {loaded&&!messages.length&&<p className="live-thread-empty">No messages yet.</p>}
 {messages.map(m=><div key={m.id} className={'live-chat-bubble'+(m.own?' own':'')}><small>{m.own?'You':m.senderName}</small><p>{m.text}</p></div>)}
 </div>{room.canPost?<form className="live-chat-composer" onSubmit={e=>{e.preventDefault();void send()}}><textarea aria-label="Room message" placeholder="Write a message…" rows={1} value={draft} onChange={e=>setDraft(e.target.value)} disabled={!loaded||busy}/><button disabled={!loaded||busy||!draft.trim()}>Send</button></form>:<p className="live-room-notice">You have read-only access to this room.</p>}</>;
}

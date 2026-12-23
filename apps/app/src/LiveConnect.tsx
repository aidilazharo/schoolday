import {useEffect,useRef,useState} from 'react';
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Contact={id:string;outgoing:boolean;status:string;name:string};
type Meeting={id:string;contact:string;title:string;starts:number;duration:number;status:string;outgoing:boolean;name:string;url:string|null};
const root='/v1/auth/me/connect/';
type ConnectSync={version:number;reading:boolean;writing:boolean};
export function LiveConnect({mode,token,request,onBack}:{mode:'contacts'|'meetings';token:string;request:Request;onBack:()=>void}){
 const [contacts,setContacts]=useState<Contact[]>([]),[meetings,setMeetings]=useState<Meeting[]>([]),[discover,setDiscover]=useState(false),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState(''),[email,setEmail]=useState(''),[search,setSearch]=useState(''),[contact,setContact]=useState(''),[title,setTitle]=useState(''),[start,setStart]=useState(''),[duration,setDuration]=useState(60),[url,setUrl]=useState('');
 const [canInvite,setCanInvite]=useState(false);
 const picker=(navigator as Navigator & {contacts?:{select:(fields:string[],options:{multiple:boolean})=>Promise<{email?:string[]}[]>}}).contacts;
 async function chooseEmail(){
  const session=sync.current;
  if(!session||!picker||!canInvite||busy)return;
  try{
   const result=await picker.select(['email'],{multiple:false});
   if(session!==sync.current||!result.length)return;
   const addresses=result[0].email;
   if(result.length!==1||addresses?.length!==1||!addresses[0]||addresses[0].length>254){
    setStatus('Enter one member email manually.');return;
   }
   setEmail(addresses[0]);
  }catch(error){
   if(session===sync.current&&!(error instanceof DOMException&&error.name==='AbortError'))setStatus('Picker unavailable. Enter an email manually.');
  }
 }
 const meetingId=useRef(crypto.randomUUID()),sync=useRef<ConnectSync|null>(null);
 const [listError,setListError]=useState('');
 async function load(scope:ConnectSync){
  const version=++scope.version;
  scope.reading=true;
  const current=()=>sync.current===scope&&scope.version===version;
  try{
   const a=await request<{contacts:Contact[];discoverable:boolean;canInvite?:boolean}>(root+'contacts',undefined,token);
   if(!current())return;
   const m=mode==='meetings'?await request<{meetings:Meeting[]}>(root+'meetings',undefined,token):{meetings:[]};
   if(!current())return;
   setContacts(a.contacts);setCanInvite(a.canInvite===true);if(!a.canInvite)setEmail('');setDiscover(a.discoverable);setMeetings(m.meetings);setReady(true);setListError('');
  }catch(e){
   if(current()){
    setReady(false);setContacts([]);setMeetings([]);
    setListError(e instanceof Error?e.message:'Connect unavailable.');
   }
  }finally{if(current())scope.reading=false}
 }
 function refresh(){
  const scope=sync.current;
  if(scope&&!scope.reading&&!scope.writing)void load(scope);
 }
 useEffect(()=>{
  const scope:ConnectSync={version:0,reading:false,writing:false};
  sync.current=scope;setEmail('');setCanInvite(false);
  setReady(false);setContacts([]);setMeetings([]);setListError('');setStatus('');setBusy(false);
  void load(scope);
  const timer=window.setInterval(refresh,30000);
  return()=>{sync.current=null;window.clearInterval(timer)};
 },[token,mode,request]);
 async function act(op:string,payload:object,after?:()=>void){
  const scope=sync.current;
  if(!scope||scope.writing||!ready)return;
  // Ignore reads launched before this action, including delayed errors.
  scope.version++;scope.reading=false;scope.writing=true;
  setBusy(true);setStatus('');
  try{
   await request(root+op,payload,token);
   if(sync.current!==scope)return;
   after?.();
   setStatus(op==='invite'?'Request submitted. It is delivered only to eligible discoverable members.':'Saved.');
   await load(scope);
  }catch(e){if(sync.current===scope)setStatus(e instanceof Error?e.message:'Action unavailable.')}
  finally{scope.writing=false;if(sync.current===scope)setBusy(false)}
 }
 const accepted=contacts.filter(c=>c.status==='accepted');
 return <section className="live-card"><button type="button" onClick={onBack}>‹ Connect</button><h2>{mode==='contacts'?'Contacts':'Meetings'}</h2><p>{mode==='contacts'?'Connect by mutual consent. No address book is uploaded.':'Schedule a meeting with an accepted contact using Google Meet, Zoom or Teams. Calls open in the provider’s app or browser.'}</p>{status&&<p role="status">{status}</p>}{listError&&<><p role="alert">{listError}</p><button type="button" disabled={busy} onClick={refresh}>Retry refresh</button></>}{ready&&<>{mode==='contacts'?<>{canInvite&&<><label><input type="checkbox" checked={discover} disabled={busy} onChange={e=>void act('preferences',{discoverable:e.target.checked})}/> Allow contact invitations by email</label>
 <p>Review one email before sending. Send request submits that email for matching and shares your display name with the eligible recipient.</p>
 {picker?.select&&<button type="button" disabled={busy} onClick={()=>void chooseEmail()}>Choose one email</button>}
 <form onSubmit={e=>{e.preventDefault();void act('invite',{email},()=>setEmail(''))}}><label>Member email<input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label><button disabled={busy||!email}>Send request</button></form></>}<label>Search contacts<input value={search} onChange={e=>setSearch(e.target.value)}/></label>{contacts.filter(c=>c.name.toLowerCase().includes(search.toLowerCase())).map(c=><article key={c.id} className="live-card"><strong>{c.name}</strong><p>{c.status==='accepted'?'Connected':c.outgoing?'Request sent':'Incoming request'}</p>{c.status==='pending'&&!c.outgoing&&<><button disabled={busy} onClick={()=>void act('contact',{id:c.id,action:'accept'})}>Accept</button><button disabled={busy} onClick={()=>void act('contact',{id:c.id,action:'decline'})}>Decline</button></>}<button disabled={busy} onClick={()=>void act('contact',{id:c.id,action:'remove'})}>Remove</button><button disabled={busy} onClick={()=>{if(window.confirm('Block this contact and revoke meeting access?'))void act('contact',{id:c.id,action:'block'})}}>Block</button></article>)}</>:<><form onSubmit={e=>{e.preventDefault();void act('schedule',{id:meetingId.current,contact,title,starts:Date.parse(start),duration,url},()=>{meetingId.current=crypto.randomUUID();setTitle('');setUrl('')})}}><label>Contact<select required value={contact} onChange={e=>setContact(e.target.value)}><option value="">Choose contact</option>{accepted.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Title<input required maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label><label>Start (local time)<input type="datetime-local" required value={start} onChange={e=>setStart(e.target.value)}/></label><label>Duration (minutes)<input type="number" min={15} max={180} required value={duration} onChange={e=>setDuration(Number(e.target.value))}/></label><label>Meeting link<input type="url" required maxLength={512} value={url} onChange={e=>setUrl(e.target.value)}/></label><button disabled={busy||!accepted.length}>Send meeting invitation</button></form>{meetings.map(m=><article key={m.id} className="live-card"><strong>{m.title}</strong><p>{m.name} · {new Date(m.starts).toLocaleString()} · {m.duration} min · {m.status}</p>{m.status==='pending'&&!m.outgoing&&<><button disabled={busy} onClick={()=>void act('meeting',{id:m.id,action:'accept'})}>Accept</button><button disabled={busy} onClick={()=>void act('meeting',{id:m.id,action:'decline'})}>Decline</button></>}{m.status==='accepted'&&m.url&&Date.now()<m.starts+m.duration*60000&&<a href={m.url} target="_blank" rel="noopener noreferrer">Join external meeting</a>}{['pending','accepted'].includes(m.status)&&m.outgoing&&<button disabled={busy} onClick={()=>void act('meeting',{id:m.id,action:'cancel'})}>Cancel</button>}{m.status==='accepted'&&!m.outgoing&&<button disabled={busy} onClick={()=>void act('meeting',{id:m.id,action:'decline'})}>Withdraw</button>}</article>)}</>}<button type="button" disabled={busy} onClick={refresh}>Refresh</button></>}</section>
}

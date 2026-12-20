import {useEffect,useRef,useState} from 'react';
import type {MeModule} from './liveModuleIds';
export {meModules} from './liveModuleIds';
export type {MeModule} from './liveModuleIds';
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Link={id:string;outgoing:boolean;contact:string;name:string;status:string;expiresAt:number;institutions:string[]};
type Sessions={sessions:{expiresAt:number;current:boolean}[];sessionDays:number};
type PrivacyKind='export'|'delete';
type PrivacyRequest={reference:string;kind:PrivacyKind;status:'submitted'|'in_review'|'closed';created:number};
type Ticket={id:string;category:string;subject:string;details:string;status:string;created:number};
const root='/v1/auth/me';
const privacyPath=root+'/privacy/requests';
const privacyLabels={export:'Request data export',delete:'Request account deletion'} as const;
const privacyStatus={submitted:'Submitted',in_review:'In review',closed:'Closed'} as const;
const categories=['technical','safety','account','privacy','feedback'];
const labels={FamilyControls:'Family',Security:'Settings',Support:'Help & safety'};
export function LiveMe({module,token,request,onBack}:{module:MeModule;token:string;request:Request;onBack:()=>void}){
 const [links,setLinks]=useState<Link[]>([]),[sessions,setSessions]=useState<Sessions|null>(null),[tickets,setTickets]=useState<Ticket[]>([]);
 const [diagnosticsAvailable,setDiagnosticsAvailable]=useState(false);
 const [privacy,setPrivacy]=useState<PrivacyRequest[]>([]),[privacyAvailable,setPrivacyAvailable]=useState(false);
 const [email,setEmail]=useState(''),[category,setCategory]=useState('technical'),[subject,setSubject]=useState(''),[details,setDetails]=useState('');
 const submittedTicket=useRef<{id:string;category:string;subject:string;details:string}|null>(null);;
 const actionLock=useRef(false);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError('');setSessions(null);setPrivacy([]);setPrivacyAvailable(false);(async()=>{try{
  if(module==='FamilyControls'){const r=await request<{links:Link[]}>(root+'/family',undefined,token);if(active)setLinks(r.links)}
  else if(module==='Security'){
   const r=await request<Sessions>(root+'/settings',undefined,token);if(active)setSessions(r);
   try{const next=await request<{requests:PrivacyRequest[]}>(privacyPath,undefined,token);if(active){setPrivacy(next.requests);setPrivacyAvailable(true)}}catch{/* Older servers retain the policy/contact fallback. */}
  }
  else{const r=await request<{requests:Ticket[];diagnosticsAvailable?:boolean}>(root+'/support',undefined,token);if(active){setTickets(r.requests);setDiagnosticsAvailable(r.diagnosticsAvailable===true)}}
 }catch(e){if(active)setError(e instanceof Error?e.message:'Unable to load account settings')}finally{if(active)setLoading(false)}})();return()=>{active=false}},[module,token,revision]);
 async function action(fn:()=>Promise<void>){if(actionLock.current)return;actionLock.current=true;setBusy(true);setNotice('');setError('');try{await fn();setRevision(n=>n+1)}catch(e){setError(e instanceof Error?e.message:'Request failed')}finally{actionLock.current=false;setBusy(false)}}
 function submitPrivacy(kind:PrivacyKind){
  const confirm=kind==='delete'?'Submit an account deletion request? Schoolday will review it. This does not immediately delete your account.':'Request a copy of your account data? Schoolday will review it and contact you to arrange secure delivery.';
  if(!window.confirm(confirm))return;
  void action(async()=>{const r=await request<{request:PrivacyRequest;alreadyOpen:boolean}>(privacyPath,{kind,confirmed:true},token);setNotice((r.alreadyOpen?'A request is already open.':'Request submitted for review.')+' Reference: '+r.request.reference)});
 }
 const date=(n:number)=>new Date(n).toLocaleString();
 return <section className="live-card"><button type="button" disabled={busy} onClick={onBack}>‹ Me</button><h2>{labels[module]}</h2>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {module==='FamilyControls'?<><p>Invite another adult to share the names of institutions they have joined for 30 days. They must accept in their own Schoolday account. No messages, points, grades or device control are shared. No email is sent.</p><form onSubmit={e=>{e.preventDefault();void action(async()=>{await request(root+'/family/invite',{email},token);setEmail('');setNotice('Request saved. Ask your family member to open Family in Schoolday.')})}}><label>Family member email<input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label><button disabled={busy||!email.trim()}>Send request</button></form>
 <h3>Family requests</h3>{loading?<p>Loading…</p>:links.length?links.map(r=><article className="live-card" key={r.id}><strong>{r.name||r.contact}</strong><p>{r.outgoing?'Sent':'Received'} · {r.status}</p>{['pending','accepted'].includes(r.status)&&<small>Expires {date(r.expiresAt)}</small>}
 {!r.outgoing&&r.status==='pending'&&<><p>Accepting shares your joined institution names with {r.contact} for 30 days.</p><button disabled={busy} onClick={()=>void action(async()=>{await request(root+'/family/respond',{id:r.id,action:'accept'},token);setNotice('Sharing enabled for 30 days.')})}>Accept sharing</button><button disabled={busy} onClick={()=>void action(async()=>{await request(root+'/family/respond',{id:r.id,action:'decline'},token)})}>Decline</button></>}
 {r.outgoing&&r.status==='accepted'&&<><h4>Shared institutions</h4>{r.institutions.length?r.institutions.map(x=><p key={x}>{x}</p>):<p>No active memberships shared.</p>}</>}
 {['pending','accepted'].includes(r.status)&&<button disabled={busy} onClick={()=>void action(async()=>{await request(root+'/family/respond',{id:r.id,action:'revoke'},token)})}>{r.status==='accepted'?'Stop sharing':'Cancel request'}</button>}</article>):<p>No family requests yet.</p>}</>:
 module==='Security'?<><p>Login sessions last 30 days after verification. Never share your login code.</p><h3>Active sessions</h3>{loading?<p>Loading…</p>:sessions?<><p>{sessions.sessions.length} active sessions</p>{sessions.sessions.map((s,i)=><p key={i}>{s.current?'This session':'Other session'} · Expires {date(s.expiresAt)}</p>)}<button disabled={busy||!sessions.sessions.some(s=>!s.current)} onClick={()=>{if(window.confirm('Sign out every other session?'))void action(async()=>{const r=await request<{revoked:number}>(root+'/sessions/revoke-others',{},token);setNotice('Revoked '+r.revoked+' other sessions.')})}}>Sign out other sessions</button></>:null}<h3>Privacy and account data</h3><p>Schoolday reviews these requests. Submitting a request does not immediately delete your account or download your data.</p>
 {privacyAvailable?<><div><button type="button" disabled={busy} onClick={()=>submitPrivacy('export')}>{privacyLabels.export}</button> <button type="button" disabled={busy} onClick={()=>submitPrivacy('delete')}>{privacyLabels.delete}</button></div>{privacy.map(r=><p key={r.reference}>{privacyLabels[r.kind]} · {privacyStatus[r.status]} · {date(r.created)}<br/><small>Reference: {r.reference}</small></p>)}</>:!loading&&<p>In-app requests are unavailable. Contact <a href="mailto:cs@schoolday.my">cs@schoolday.my</a> from your registered email.</p>}
 <BasicProfileCopy key={token} request={request} token={token}/> <p><a href="https://schoolday.my/privacy/" target="_blank" rel="noopener noreferrer">Privacy policy</a></p></>:
 <><p>Contact <a href="mailto:cs@schoolday.my">cs@schoolday.my</a> for direct assistance. For immediate danger, contact local emergency services. Do not include passwords, login codes, NRIC or private messages in a request.</p><p>Requests are stored privately for support review; this is not a live emergency or moderation service.</p>
 {diagnosticsAvailable&&<SupportDiagnosticForm busy={busy} onSend={(payload,clear)=>void action(async()=>{
  const r=await request<{reference:string}>(root+'/support/create',payload,token);
  clear();setNotice('Private diagnostic submitted. Reference: '+r.reference);
 })}/>}
 <form onSubmit={e=>{
  e.preventDefault();
  if(actionLock.current||!subject.trim()||!details.trim())return;
  const current={category,subject:subject.trim(),details:details.trim()},previous=submittedTicket.current;
  const retry=previous&&previous.category===current.category&&previous.subject===current.subject&&previous.details===current.details;
  const payload={...current,id:retry?previous.id:crypto.randomUUID()};
  submittedTicket.current=payload;
  void action(async()=>{
   const r=await request<{reference:string}>(root+'/support/create',payload,token);
   setNotice('Request recorded. Reference: '+r.reference);setSubject('');setDetails('');submittedTicket.current=null;
  });
 }}><label>Category<select disabled={busy} value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>Subject<input required disabled={busy} maxLength={160} value={subject} onChange={e=>setSubject(e.target.value)}/></label><label>Description<textarea required disabled={busy} maxLength={2000} value={details} onChange={e=>setDetails(e.target.value)}/></label><button disabled={busy||!subject.trim()||!details.trim()}>Submit request</button></form><h3>My requests</h3>{loading?<p>Loading…</p>:tickets.length?tickets.map(t=><article key={t.id} className="live-card"><strong>{t.subject}</strong><p>{t.category} · {t.status} · {date(t.created)}</p><p style={{whiteSpace:'pre-wrap'}}>{t.details}</p><small>Reference: {t.id}</small></article>):<p>No support requests yet.</p>}</>}
 <button type="button" disabled={busy||loading} onClick={()=>setRevision(n=>n+1)}>Refresh</button></section>
}

type CopyChallenge={requestId:string;expiresAt:number};
type ProfileCopy={accountId:string;fullName:string;email:string;created:number};
function BasicProfileCopy({token,request}:{token:string;request:Request}){
 const path=root+'/privacy/profile-copy';
 const [available,setAvailable]=useState(false),[challenge,setChallenge]=useState<CopyChallenge|null>(null),[profile,setProfile]=useState<ProfileCopy|null>(null);
 const [code,setCode]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const generation=useRef(0),copyView=useRef<HTMLDivElement>(null);
 const clear=()=>{
  generation.current++;
  // Hide the visible projection before the browser can freeze the page.
  if(copyView.current)copyView.current.hidden=true;
  setChallenge(null);setProfile(null);setCode('');setNotice('');
 };
 useEffect(()=>{
  let active=true;
  void request<{available:boolean}>(path,undefined,token).then(r=>{if(active)setAvailable(r.available)}).catch(()=>{});
  const hide=()=>{if(document.hidden)clear()};
  const restored=(event:PageTransitionEvent)=>{if(event.persisted)clear()};
  document.addEventListener('visibilitychange',hide);
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',restored);
  return()=>{
   active=false;generation.current++;
   document.removeEventListener('visibilitychange',hide);
   window.removeEventListener('pagehide',clear);
   window.removeEventListener('pageshow',restored);
  };
 },[token]);
 const run=async(action:(epoch:number)=>Promise<void>)=>{
  if(busy)return;setBusy(true);setNotice('');const epoch=generation.current;
  try{await action(epoch)}catch(e){if(epoch===generation.current){setNotice(e instanceof Error?e.message:'Unable to show profile copy.');setCode('')}}finally{setBusy(false)}
 };
 const start=()=>{if(window.confirm('Send a one-time code to the email registered to this account?'))void run(async epoch=>{
  const r=await request<CopyChallenge>(path+'/start',{confirmed:true},token);if(epoch===generation.current&&!document.hidden)setChallenge(r)
 })};
 if(!available)return null;
 return <div><h4>Basic profile copy</h4><p>View your account ID, name, registered email and creation date. For a broader export, submit a request for review.</p>
 {notice&&<p role="alert">{notice}</p>}
 {!challenge&&!profile&&<button type="button" disabled={busy} onClick={start}>Send verification code</button>}
 {challenge&&<form onSubmit={e=>{e.preventDefault();if(code.length===6)void run(async epoch=>{
  const r=await request<{profile:ProfileCopy}>(path+'/verify',{requestId:challenge.requestId,code},token);
  if(epoch===generation.current&&!document.hidden){clear();setProfile(r.profile)}
 })}}><p>Use the code sent to your registered email before {new Date(challenge.expiresAt).toLocaleTimeString()}.</p><label>Profile copy code<input value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,'').slice(0,6))} maxLength={6} autoComplete="off" inputMode="numeric"/></label><button disabled={busy||code.length!==6}>View basic profile</button><button type="button" disabled={busy} onClick={clear}>Cancel</button></form>}
 {profile&&<div ref={copyView}><dl><dt>Account ID</dt><dd>{profile.accountId}</dd><dt>Full name</dt><dd>{profile.fullName}</dd><dt>Registered email</dt><dd>{profile.email}</dd><dt>Created</dt><dd>{new Date(profile.created).toLocaleString()}</dd></dl><button type="button" onClick={clear}>Hide profile copy</button></div>}
 </div>;
}

const diagnosticAreas={startup:'Startup',sign_in:'Sign-in',navigation:'Navigation',notifications:'Notifications',other:'Other'} as const;
const diagnosticSymptoms={not_loading:'Does not load',slow:'Slow or unresponsive',unexpected:'Unexpected behaviour',unavailable:'Unavailable'} as const;
type SupportDiagnostic={id:string;diagnostic:{platform:'web';area:keyof typeof diagnosticAreas;symptom:keyof typeof diagnosticSymptoms;consent:true}};
function SupportDiagnosticForm({busy,onSend}:{busy:boolean;onSend:(payload:SupportDiagnostic,clear:()=>void)=>void}){
 const [area,setArea]=useState<keyof typeof diagnosticAreas|''>(''),[symptom,setSymptom]=useState<keyof typeof diagnosticSymptoms|''>('');
 const [consent,setConsent]=useState(false),[id,setId]=useState('');
 const reselect=()=>{setConsent(false);setId('')};
 return <form aria-label="Private technical diagnostic" onSubmit={event=>{
  event.preventDefault();
  if(busy||!area||!symptom||!consent)return;
  const reference=id||crypto.randomUUID();setId(reference);
  onSend({id:reference,diagnostic:{platform:'web',area,symptom,consent:true}},()=>{setArea('');setSymptom('');reselect()})
 }}>
  <h3>Private technical diagnostic</h3>
  <p>Choose a technical issue and review the three labels that will be sent to the private support queue. No messages, student data, screenshots, logs, or device details are collected.</p>
  <label>Area<select aria-label="Area" required disabled={busy} value={area} onChange={e=>{setArea(e.target.value as typeof area);reselect()}}><option value="">Choose an area</option>{Object.entries(diagnosticAreas).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
  <label>Symptom<select aria-label="Symptom" required disabled={busy} value={symptom} onChange={e=>{setSymptom(e.target.value as typeof symptom);reselect()}}><option value="">Choose a symptom</option>{Object.entries(diagnosticSymptoms).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
  <p>Preview: Platform: Web; Area: {area?diagnosticAreas[area]:'Not selected'}; Symptom: {symptom?diagnosticSymptoms[symptom]:'Not selected'}.</p>
  <label><input type="checkbox" checked={consent} disabled={busy||!area||!symptom} onChange={e=>setConsent(e.target.checked)}/> Send these diagnostic labels to Schoolday support</label>
  <button type="submit" disabled={busy||!area||!symptom||!consent}>Submit private diagnostic</button>
 </form>;
}

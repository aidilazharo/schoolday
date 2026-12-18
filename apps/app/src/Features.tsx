import {useState,useEffect} from 'react';
import {GuardianDashboard} from './GuardianDashboard';
import type {DemoWorkerClient} from './demoWorkerClient';
import {useDemoQuery} from './useDemoQuery';
import QRCode from 'qrcode';
import type {User} from './database';
const styles=['initials','star','leaf','book','cat','rocket'];
const icons=['Aa','★','❋','▤','🐱','🚀'];
type Props={worker:DemoWorkerClient;user:User;busy:boolean;setBusy:(v:boolean)=>void;screen:'Rewards'|'Quiz'|'Profile'|'Family';guardianContext?:boolean;onChanged?:()=>void};
export function Features({worker,user,busy,setBusy,screen,guardianContext=true,onChanged}:Props){
 const [revision,refresh]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const features=useDemoQuery(worker,'features',{account:user.id,guardianContext},revision);
 const adults=features.data?.adults??[],kids=features.data?.children??[],parents=features.data?.parents??[];
 const quiz=features.data?.quiz??[],age=features.data?.age??0,balance=features.data?.balance??0;
 const current=features.data?.avatar??'initials',token=features.data?.token??'',payload='schoolday:identity:v1:'+token;
 const [choice,setChoice]=useState(current),[child,setChild]=useState(''),[amount,setAmount]=useState('10'),[code,setCode]=useState(''),[purpose,setPurpose]=useState('friend'),[qr,setQr]=useState(''),[showQr,setShowQr]=useState(false);
 useEffect(()=>setChoice(current),[current]);
 useEffect(()=>{
  let active=true;
  if(token)void QRCode.toDataURL(payload,{width:240,margin:4}).then(
   value=>{if(active)setQr(value)},()=>{if(active)setQr('')},
  );
  return ()=>{active=false};
 },[payload,token]);
 async function act(kind:string,target='',n=0,value=''){
  if(busy||!features.data)return;setBusy(true);setError('');setNotice('');
  try{await worker.call('workspaceAction',{account:user.id,action:{kind:'feature',args:[kind,target,n,value]}});refresh(v=>v+1);onChanged?.();setNotice('Saved locally')}catch(e){setError(e instanceof Error?e.message:'Unable to save')}finally{setBusy(false)}
 }
 async function consent(parent:string,adult:string,kind:string){if(busy||!features.data)return;setBusy(true);setError('');setNotice('');try{await worker.call('workspaceAction',{account:user.id,action:{kind:'adultConsent',args:[parent,adult,kind]}});refresh(v=>v+1);setNotice('Consent updated locally')}catch(e){setError(e instanceof Error?e.message:'Consent not saved')}finally{setBusy(false)}}
 async function useCode(){
  if(busy||!features.data)return;
  const match=/^schoolday:identity:v1:([a-f0-9]{32})$/.exec(code.trim());
  if(!match){setError('Unknown identity');return}
  setBusy(true);setError('');
  try{
   const target=await worker.call('resolveIdentity',{token:match[1]});
   if(!target){setError('Unknown identity');return}
   await worker.call('workspaceAction',{account:user.id,action:{kind:'feature',args:[purpose,target,0,match[1]]}});
   refresh(v=>v+1);onChanged?.();setNotice('Saved locally');
  }catch{setError('Unable to save')}finally{setBusy(false)}
 }
 function printQr(){const win=window.open('','_blank');if(!win){setError('Allow pop-ups to print');return}const h=win.document.createElement('h2');h.textContent='Schoolday · '+user.name;const image=win.document.createElement('img');image.alt='QR identity';image.onload=()=>win.print();win.document.body.append(h,image);image.src=qr}
 return <div className="feature-panel" data-revision={revision}>
 {screen==='Rewards'&&<><section className="points-card"><small>Points balance</small><strong>{balance}</strong><span>Points</span></section>
 {age>=18&&<section className="feature-card"><h2>Buy points</h2><small>Demo only · No real payment</small>{[100,200,500].map(n=><button key={n} disabled={busy} onClick={()=>{if(confirm('Simulate RM '+n/10+' purchase?'))void act('buy','',n)}}>{n} points · RM {n/10}</button>)}</section>}
 {!!kids.length&&<section className="feature-card"><h2>Transfer to children</h2><label>Child<select value={child} onChange={e=>setChild(e.target.value)}><option value="">Select child</option>{kids.map(c=><option key={c[0]} value={c[0]}>{c[1]} · {c[3]} points</option>)}</select></label><label>Amount<input type="number" min="1" value={amount} onChange={e=>setAmount(e.target.value)}/></label><button disabled={busy||!child||!Number.isInteger(Number(amount))||Number(amount)<1||Number(amount)>balance} onClick={()=>{if(confirm('Transfer '+amount+' points?'))void act('transfer',child,Number(amount))}}>Transfer points</button></section>}
 <section className="feature-card"><h2>Activity</h2>{(features.data?.activity??[]).map((a,j)=><div className="activity-row" key={j}><span>{a[0]}</span><strong>{Number(a[1])>0?'+':''}{a[1]}</strong></div>)}</section></>}
 {screen==='Profile'&&<><details className="profile-disclosure"><summary>Avatar</summary><div className="profile-fields feature-card"><div className="avatar-preview">{choice==='initials'?user.name.split(/\s+/).slice(0,2).map(n=>n[0]).join(''):icons[styles.indexOf(choice)]}</div><div className="avatar-options">{styles.map((a,j)=><button key={a} aria-pressed={choice===a} aria-label={a} onClick={()=>setChoice(a)}>{icons[j]}</button>)}</div><small>10 points will be deducted. Balance: {balance}</small><button disabled={busy||choice===current||balance<10} onClick={()=>{if(confirm('Change avatar for 10 points?'))void act('avatar','',0,choice)}}>Save avatar · 10 points</button></div></details>
 <details className="profile-disclosure"><summary>QR identity</summary><div className="profile-fields feature-card"><button aria-expanded={showQr} onClick={()=>setShowQr(v=>!v)}>{showQr?'Hide QR':'Show QR'}</button>{showQr&&qr&&<img className="identity-qr" src={qr} alt="Schoolday QR identity"/>}<small>Local demo identifier, not proof of identity.</small>{showQr&&<><button disabled={!qr} onClick={printQr}>Print QR</button><input readOnly aria-label="Identity code" value={payload} onFocus={e=>e.target.select()}/></>}<label>Use identity<select value={purpose} onChange={e=>setPurpose(e.target.value)}><option value="friend">Friend request</option><option value="parent">Parent link request</option><option value="attendance">Demo attendance</option></select></label><input placeholder="Paste scanned QR identity" value={code} onChange={e=>setCode(e.target.value)}/><button disabled={busy||!code.trim()} onClick={useCode}>Continue</button><small>Parent requests require verification. Staff-only attendance is a demo.</small>{(features.data?.requests??[]).map(r=><div className="activity-row" key={r.slice(0,3).join(':')}><span>{r[4]} · {r[2]} · {r[3]}</span>{r[1]===user.id&&r[2]==='friend'&&r[3]==='pending'&&<button disabled={busy} onClick={()=>void act('accept',r[0])}>Accept</button>}</div>)}</div></details>
 </>}
 {screen==='Family'&&<><section className="feature-card"><h2>Family</h2>{adults.map(({row:r,institutions})=><div key={r[0]+':'+r[1]} className="child-card"><strong>{r[2]}</strong><small>Institution sharing · {r[3]} · Local demo only</small>{user.id===r[0]&&['none','rejected','revoked','expired'].includes(r[3])&&<button disabled={busy} onClick={()=>void consent(r[0],r[1],'requested')}>Request institution access</button>}{user.id===r[1]&&r[3]==='requested'&&<><small>Share institution membership for 30 days. No grades, points or device access.</small><button disabled={busy} onClick={()=>void consent(r[0],r[1],'approved')}>Approve</button><button disabled={busy} onClick={()=>void consent(r[0],r[1],'rejected')}>Decline</button></>}{['requested','approved'].includes(r[3])&&<button disabled={busy} onClick={()=>void consent(r[0],r[1],'revoked')}>Revoke / cancel</button>}{user.id===r[0]&&r[3]==='approved'&&institutions.map(i=><small key={i.join(':')}>{i[0]} · {i[1]}</small>)}<small>No parental controls or confidential academic records.</small></div>)}{!kids.length&&!parents.length&&!adults.length&&<p>No linked family members.</p>}</section>{!!kids.length&&<GuardianDashboard worker={worker} user={user} kids={kids} busy={busy} setBusy={setBusy} onPermission={(id,enabled)=>void act('permission',id,enabled?1:0)}/>} {!!parents.length&&<section className="feature-card"><h2>Linked parents</h2>{parents.map(p=><p key={p[0]}>{p[0]}</p>)}</section>}</>}
 {screen==='Quiz'&&<section className="feature-card"><h2>Quiz · age {age}</h2>{quiz.map(q=><div className="quiz-card" key={q[0]}><strong>{q[1]}</strong>{q[6]?<p>{q[6]==='correct'?'Completed':'Skipped'}</p>:<>{q.slice(2,6).map((v,j)=><button key={j} disabled={busy} onClick={()=>void act('answer',q[0],j)}>{v}</button>)}{q[7]==='1'?<button disabled={busy||balance<5} onClick={()=>{if(confirm('Skip for 5 points?'))void act('skip',q[0])}}>Skip · 5 points</button>:<small>Quiz skip not enabled by parent.</small>}</>}</div>)}</section>}
 {(error||features.error)&&<p role="alert">{error||'Unable to load local data.'}</p>}{notice&&<p role="status">{notice}</p>}
 </div>
}

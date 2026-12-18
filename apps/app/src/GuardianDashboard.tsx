import {useState,useEffect} from 'react';
import type {DemoWorkerClient} from './demoWorkerClient';
import {useDemoQuery} from './useDemoQuery';
import type {User} from './database';
export function GuardianDashboard({worker,user,kids,busy,setBusy,onPermission}:{worker:DemoWorkerClient;user:User;kids:string[][];busy:boolean;setBusy:(v:boolean)=>void;onPermission:(id:string,enabled:boolean)=>void}){
 const [chosen,setChosen]=useState(''),[mask,setMask]=useState(0),[minutes,setMinutes]=useState('30'),[feedback,setFeedback]=useState('');
 const c=kids.find(k=>k[0]===chosen)??kids[0];const id=c?.[0]??'';
 const guardian=useDemoQuery(worker,'guardian',id?{account:user.id,child:id}:null);
 useEffect(()=>{if(id){const policy=guardian.data?.policy;setMask(Number(policy?.[0]??0));setMinutes(policy?.[1]??'30');setFeedback('')}},[id,guardian.data?.policy]);
 if(!c)return null;
 const institutions=guardian.data?.institutions??[],attendance=guardian.data?.attendance??[],completed=guardian.data?.completed??'0';
 const eligible=Number(c[2])>=7&&Number(c[2])<18;
 async function save(){if(busy||!id||!guardian.data)return;setBusy(true);try{await worker.call('workspaceAction',{account:user.id,action:{kind:'guardianPolicy',args:[id,mask,Number(minutes)]}});setFeedback('Access policy saved locally.')}catch(e){setFeedback(e instanceof Error?e.message:'Unable to save access policy.')}finally{setBusy(false)}}
 return <section className="feature-card"><h2>Linked children</h2>{guardian.error&&<p role="alert">Unable to load local family settings.</p>}<label>Family member<select aria-label="Family member" value={id} disabled={busy} onChange={e=>setChosen(e.target.value)}>{kids.map(k=><option key={k[0]} value={k[0]}>{k[1]}</option>)}</select></label><div className="child-card"><strong>{c[1]}</strong><small>Age {c[2]} · {c[3]} points</small>{institutions.map(i=><small key={i.join(':')}>{i[0]} · {i[1]}</small>)}<p>Completed quizzes: {completed}</p>{attendance.map(a=><small key={a[0]}>Demo attendance · {a[0]}</small>)}{eligible&&<label className="switch-row"><input type="checkbox" checked={c[4]==='1'} disabled={busy} onChange={e=>onPermission(id,e.target.checked)}/>Allow quiz skip · 5 points</label>}</div>{eligible&&<><h3>Recreational access (demo)</h3>{['Games','Entertainment','Social apps'].map((name,n)=><label className="switch-row" key={name}><input type="checkbox" checked={!!(mask&(1<<n))} disabled={busy} onChange={e=>setMask(v=>e.target.checked?v|(1<<n):v&~(1<<n))}/>{name}</label>)}<label>Unlock duration<select aria-label="Unlock duration" value={minutes} disabled={busy} onChange={e=>setMinutes(e.target.value)}>{['15','30','60'].map(x=><option key={x} value={x}>{x} minutes</option>)}</select></label><button disabled={busy||!guardian.data} onClick={()=>void save()}>Save local access policy</button><small>No phone apps are actually restricted.</small><p role="status">{feedback}</p></>}</section>
}

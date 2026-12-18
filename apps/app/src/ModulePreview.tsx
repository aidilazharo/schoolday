import {useState,useRef,useEffect} from 'react';
import type {DemoWorkerClient} from './demoWorkerClient';
import {useDemoQuery} from './useDemoQuery';
import type {User} from './database';
import type {Module} from './moduleCatalog';
export function ModulePreview({module:m,worker,user,record}:{module:Module;worker:DemoWorkerClient;user:User;record:string}){
 const [values,setValues]=useState<Record<string,string>>({}),[feedback,setFeedback]=useState(''),[open,setOpen]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(open&&!dialog.current?.open)dialog.current?.showModal();else if(!open&&dialog.current?.open)dialog.current.close()},[open]);
 const [revision,setRevision]=useState(0),[saving,setSaving]=useState(false);
 const gate=useDemoQuery(worker,'gate',m.id==='Gate'?{account:user.id}:null,revision);
 const q=gate.data?.question,policy=gate.data?.policy,expires=gate.data?.expires??0;
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{if(m.id!=='Gate')return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer)},[m.id]);
 const active=expires>now;
 const categories=['Games','Entertainment','Social apps'];
 async function grant(answer:number){if(saving||!q||!policy||active)return;if(answer===-1&&!confirm('Simulate skip? No points will be deducted.'))return;setSaving(true);try{await worker.call('workspaceAction',{account:user.id,action:{kind:'gateGrant',args:[policy[0],q[7],answer]}});setNow(Date.now());setRevision(x=>x+1);setFeedback('Temporary access granted in Schoolday demo.');setOpen(false)}catch{setFeedback('Try again or check parent permissions.')}finally{setSaving(false)}}
 if(m.id==='Gate')return <section className="feature-card" data-revision={revision}><h2>Quiz Unlock</h2>{gate.error&&<p role="alert">Unable to load local access.</p>}<small>Local access simulation · OS enforcement not implemented</small>{!policy||Number(policy[1])===0?<p>Ask a linked parent to configure recreational access in Family Controls.</p>:<><p>{active?'Unlocked until '+new Date(expires).toLocaleTimeString():'Locked (demo)'}</p><div className="call-tiles">{categories.filter((_,n)=>Number(policy[1])&(1<<n)).map(name=><button key={name} disabled={saving} onClick={()=>{if(active)setFeedback(name+' is available in this demo.');else{setFeedback('');setOpen(true)}}}>{name} · {active?'Available':'Locked'}</button>)}</div><button disabled={!q||saving||active} onClick={()=>{setFeedback('');setOpen(true)}}>Answer quiz to unlock · {policy[2]} minutes</button></>}<p role="status">{feedback}</p><dialog ref={dialog} onClose={()=>setOpen(false)} className="gate-dialog"><h2>Answer to unlock</h2><small>Schoolday Quiz · No phone apps are actually locked</small>{q&&<><h3>{q[0]}</h3>{q.slice(1,5).map((v,n)=><button disabled={saving} key={n} onClick={()=>void grant(n)}>{v}</button>)}{q[6]==='1'?<button disabled={saving||(gate.data?.points??0)<5} onClick={()=>void grant(-1)}>Skip · 5 points (simulation)</button>:<small>Skip disabled by parent</small>}</>}<p role="status">{feedback}</p><button onClick={()=>setOpen(false)}>Close</button><small>Emergency calls and essential communication always available.</small></dialog></section>;
 return <section className="feature-card"><h2>{record||m.title}</h2><small>Sample data · Not implemented</small>{['Calls','Classroom'].includes(m.id)&&<div className="call-preview"><h3>Sample classroom / call</h3><div className="call-tiles">{['Teacher','Student A','Student B','Student C'].map(x=><div key={x}>{x}</div>)}</div><div className="call-tiles">{['Mic','Camera','Share','Leave'].map(x=><button key={x} disabled>{x}</button>)}</div></div>}{m.fields.map(field=><label key={field}>{field}<input value={values[field]??''} onChange={e=>setValues(old=>({...old,[field]:e.target.value}))}/></label>)}<button disabled>Save / continue (not implemented)</button></section>
}

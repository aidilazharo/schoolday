import {useEffect,useState} from 'react';
import {institutionDisplayName} from './InstitutionRooms';
type Leader={id:string;fullName:string;points:number;rank:number;institutions:string[]};
type Ranking={leaders:Leader[];enabled:boolean};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/awards/leaderboard';
export function LiveLeaderboard({token,request}:{token:string;request:Request}){
 const [data,setData]=useState<Ranking|null>(null),[profile,setProfile]=useState<Leader|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setData(null);setProfile(null);setError('');request<Ranking>(root,undefined,token).then(v=>{if(active)setData(v)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Rankings unavailable')});return()=>{active=false}},[token,revision]);
 async function run(action:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await action()}catch(e){setError(e instanceof Error?e.message:'Rankings unavailable')}finally{setBusy(false)}}
 return <section className="live-rankings" aria-label="Top five rankings">
 <h3>{profile?'Public profile':'Top 5 rankings'}</h3>{error&&<p role="alert">{error}</p>}
 {profile?<><button type="button" onClick={()=>setProfile(null)}>‹ Rankings</button><h2>{profile.fullName}</h2><p>Rank {profile.rank} · {profile.points.toLocaleString()} activity points</p><h4>Institutions</h4>{profile.institutions.length?profile.institutions.map(x=><p key={x}>{institutionDisplayName(x)}</p>):<p>No joined institutions.</p>}<small>Joined groups do not verify affiliation.</small></>:data?<>{data.leaders.length?data.leaders.map(r=><button key={r.id} className="live-rank-row" disabled={busy} onClick={()=>void run(async()=>{const v=await request<{profile:Leader}>(root+'/profile/'+encodeURIComponent(r.id),undefined,token);setProfile(v.profile)})}><span className="live-rank-number">{r.rank}</span><span className="live-rank-name"><strong>{r.fullName}</strong><small>{r.institutions.map(institutionDisplayName).join(' · ')||'No joined institutions'}</small></span><strong>{r.points.toLocaleString()} pts</strong></button>):<p>No participants yet.</p>}<p className="live-session-note">Optional ranking. Joining shares your full name, total activity points and joined institution names with signed-in members. You can withdraw at any time.</p><button type="button" disabled={busy} onClick={()=>{if(!data.enabled&&!window.confirm('Share your full name, activity points and joined institution names with signed-in Schoolday members?'))return;void run(async()=>{await request(root+'/visibility',{enabled:!data.enabled},token);setRevision(n=>n+1)})}}>{data.enabled?'Leave rankings':'Join rankings'}</button></>:!error?<p role="status">Loading rankings…</p>:null}
 <button type="button" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Refresh rankings</button></section>
}

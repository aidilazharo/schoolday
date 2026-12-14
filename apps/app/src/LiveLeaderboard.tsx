import {useEffect,useState} from 'react';
import {PublicProfileContent} from './InstitutionRooms';
import {GroupAvatar,institutionLogoChannel} from './GroupAvatar';
type Leader={id:string;fullName:string;points:number;rank:number;institutions:string[];publicProfile?:boolean;primaryInstitution?:{id:string;name:string}};
type Ranking={leaders:Leader[];enabled:boolean;automatic?:boolean;publicProfileEligible?:boolean;publicProfileEnabled?:boolean};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/awards/leaderboard';
export function LiveLeaderboard({token,request}:{token:string;request:Request}){
 const [data,setData]=useState<Ranking|null>(null),[profile,setProfile]=useState<Leader|null>(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;let timer:number;setData(null);setProfile(null);setError('');
  const load=async()=>{try{const v=await request<Ranking>(root,undefined,token);if(active){setData(v);setProfile(previous=>previous?v.leaders.find(r=>r.id===previous.id)??null:null);setError('')}}catch{if(active){setData(null);setProfile(null);setError('Rankings unavailable')}}finally{if(active)timer=window.setTimeout(load,20000)}};
  void load();return()=>{active=false;window.clearTimeout(timer)}
 },[token,request]);
 return <section className="live-rankings" aria-label="Top ten rankings">
 <h3>{profile?(profile.publicProfile?'Public profile':'Ranking details'):'Top 10 rankings'}</h3>{error&&<p role="alert">{error}</p>}
 {profile?<><button type="button" onClick={()=>setProfile(null)}>‹ Rankings</button>{profile.publicProfile?<PublicProfileContent name={profile.fullName} rank={profile.rank} points={profile.points} visible={true}/>:<><h2>{profile.fullName}</h2><p>Rank {profile.rank} · {profile.points.toLocaleString()} activity points</p></>}</>:data?<>{data.automatic===true?data.leaders.length?data.leaders.map(r=><button key={r.id} className="live-rank-row" onClick={()=>{setProfile(null);void request<{profile:Leader}>(root+'/profile/'+encodeURIComponent(r.id),undefined,token).then(v=>setProfile(v.profile)).catch(()=>setError('Profile unavailable'))}}><span className="live-rank-number">{r.rank}</span><span className="live-rank-name"><strong>{r.fullName}</strong></span><span className="schoolday-rank-institution" title={r.primaryInstitution?.name} aria-label={r.primaryInstitution?.name}>{r.primaryInstitution&&<GroupAvatar channel={institutionLogoChannel(r.primaryInstitution.id)} title={r.primaryInstitution.name} size={36}/>}</span><strong>{r.points.toLocaleString()} pts</strong></button>):<p>No ranked members yet.</p>:<p>Automatic rankings require the updated API.</p>}</>:!error?<p role="status">Loading rankings…</p>:null}
 <small>Rankings are automatic. Eligible adults can show or hide their names in profile settings. Other members remain anonymous.</small>
 </section>
}

export function PublicNameSetting({token,request}:{token:string;request:Request}){
 const [data,setData]=useState<Ranking|null>(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{let active=true;request<Ranking>(root,undefined,token).then(v=>{if(active)setData(v)}).catch(()=>{});return()=>{active=false}},[token,request]);
 async function change(enabled:boolean){if(busy||enabled&&!window.confirm('Show your full name, ranking and selected primary institution to signed-in Schoolday members?'))return;setBusy(true);try{await request(root+'/visibility',{enabled,confirmPublicName:enabled},token);setData(previous=>previous?{...previous,publicProfileEnabled:enabled}:null);setStatus('Profile visibility updated.')}catch{setStatus('Unable to update profile visibility.')}finally{setBusy(false)}}
 return <div><h3>Public profile</h3>{data?.publicProfileEligible?<label><input type="checkbox" checked={!!data.publicProfileEnabled} disabled={busy} onChange={e=>void change(e.target.checked)}/> Show full name in rankings</label>:<p>Public names require independently verified adult eligibility. Your rank remains anonymous.</p>}{status&&<p role="status">{status}</p>}</div>
}

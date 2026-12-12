import {useEffect,useState} from 'react';
type Leader={id:string;fullName:string;points:number;rank:number;institutions:string[]};
type Ranking={leaders:Leader[];enabled:boolean;automatic?:boolean};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/awards/leaderboard';
export function LiveLeaderboard({token,request}:{token:string;request:Request}){
 const [data,setData]=useState<Ranking|null>(null),[profile,setProfile]=useState<Leader|null>(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;let timer:number;setData(null);setProfile(null);setError('');
  const load=async()=>{try{const v=await request<Ranking>(root,undefined,token);if(active){setData(v);setError('')}}catch{if(active){setData(null);setProfile(null);setError('Rankings unavailable')}}finally{if(active)timer=window.setTimeout(load,20000)}};
  void load();return()=>{active=false;window.clearTimeout(timer)}
 },[token,request]);
 return <section className="live-rankings" aria-label="Top five rankings">
 <h3>{profile?'Ranking details':'Top 5 rankings'}</h3>{error&&<p role="alert">{error}</p>}
 {profile?<><button type="button" onClick={()=>setProfile(null)}>‹ Rankings</button><h2>{profile.fullName}</h2><p>Rank {profile.rank} · {profile.points.toLocaleString()} activity points</p></>:data?<>{data.automatic===true?data.leaders.length?data.leaders.map(r=><button key={r.id} className="live-rank-row" onClick={()=>setProfile(r)}><span className="live-rank-number">{r.rank}</span><span className="live-rank-name"><strong>{r.fullName}</strong></span><strong>{r.points.toLocaleString()} pts</strong></button>):<p>No ranked members yet.</p>:<p>Automatic rankings require the updated API.</p>}</>:!error?<p role="status">Loading rankings…</p>:null}
 <small>Rankings are automatic. Personal identities and institution memberships are private.</small>
 </section>
}

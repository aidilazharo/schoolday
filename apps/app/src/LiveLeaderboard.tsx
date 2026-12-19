import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {PublicProfileContent,institutionDisplayName} from './InstitutionRooms';
import {GroupAvatar,institutionLogoChannel} from './GroupAvatar';
import {registrationInstitutionOptions} from './registrationInstitutionNames';
type Leader={id:string;fullName:string;points:number;rank:number;institutions:string[];publicProfile?:boolean;primaryInstitution?:{id:string;name:string}};
type Ranking={leaders:Leader[];enabled:boolean;automatic?:boolean;publicProfileEligible?:boolean;publicProfileEnabled?:boolean};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/awards/leaderboard';
const snapshotLifetime=300000;
// In-memory, session-bound ranking snapshot; do not persist other members' identities in browser storage.
let rankingSnapshot:{token:string;data:Ranking;at:number}|null=null;
export function LiveLeaderboard({token,request}:{token:string;request:Request}){
 const [data,setData]=useState<Ranking|null>(null),[profile,setProfile]=useState<Leader|null>(null),[unavailable,setUnavailable]=useState(false);
 const profileRequest=useRef(0);
 useLayoutEffect(()=>()=>{profileRequest.current++},[token,request]);
 function closeProfile(){profileRequest.current++;setProfile(null)}
 function openProfile(row:Leader){
  const version=++profileRequest.current;
  setProfile(row);
  void request<{profile:Leader}>(root+'/profile/'+encodeURIComponent(row.id),undefined,token).then(({profile:details})=>{
   // A navigation or newer list can make these details obsolete.
   setProfile(current=>profileRequest.current===version&&current?.id===row.id&&
    current.publicProfile===row.publicProfile&&details.id===row.id?details:current);
  }).catch(()=>{});
 }
 useEffect(()=>{
  let active=true,pollTimer:number|undefined,expiryTimer:number|undefined;
  if(rankingSnapshot?.token!==token||Date.now()-rankingSnapshot.at>=snapshotLifetime)rankingSnapshot=null;
  let current=rankingSnapshot;
  setData(current?.data??null);setProfile(null);setUnavailable(false);
  function discard(){
   if(rankingSnapshot===current)rankingSnapshot=null;
   current=null;profileRequest.current++;setProfile(null);setData(null);
  }
  function expireSnapshot(){
   window.clearTimeout(expiryTimer);
   if(current)expiryTimer=window.setTimeout(()=>{
    if(active){discard();setUnavailable(true)}
   },Math.max(0,current.at+snapshotLifetime-Date.now()));
  }
  async function load(){
   try{
    const next=await request<Ranking>(root,undefined,token);
    if(!active)return;
    current=rankingSnapshot={token,data:next,at:Date.now()};
    setData(next);
    setProfile(previous=>previous?next.leaders.find(r=>r.id===previous.id)??null:null);
    setUnavailable(false);expireSnapshot();
   }catch(e){
    if(!active)return;
    if([401,403].includes((e as {status?:number})?.status??0)){
     window.clearTimeout(expiryTimer);discard();
    }
    setUnavailable(true);
   }finally{
    if(active)pollTimer=window.setTimeout(load,20000);
   }
  }
  expireSnapshot();void load();
  return()=>{active=false;window.clearTimeout(pollTimer);window.clearTimeout(expiryTimer)};
 },[token,request]);
 return <section className="live-rankings" aria-label="Top ten rankings">
 <h3>{profile?(profile.publicProfile?'Public profile':'Ranking details'):'Top 10 rankings'}</h3>{unavailable&&<p role="status">{data?'Showing the last rankings. Refresh unavailable.':'Rankings unavailable. Retrying automatically.'}</p>}
 {profile?<><button type="button" onClick={closeProfile}>‹ Rankings</button>{profile.publicProfile?<PublicProfileContent name={profile.fullName} rank={profile.rank} points={profile.points} visible={true}/>:<><h2>{profile.fullName}</h2><p>Rank {profile.rank} · {profile.points.toLocaleString()} activity points</p></>}</>:data?<>{data.automatic===true?data.leaders.length?data.leaders.map(r=><button key={r.id} className="live-rank-row" aria-label={['Rank '+r.rank,r.fullName,r.primaryInstitution&&institutionDisplayName(r.primaryInstitution.name),r.points.toLocaleString()+' points'].filter(Boolean).join(', ')} onClick={()=>openProfile(r)}><span className="live-rank-number">{r.rank}</span><span className="live-rank-name"><strong>{r.fullName}</strong></span><span className="schoolday-rank-institution" title={r.primaryInstitution&&institutionDisplayName(r.primaryInstitution.name)} aria-hidden="true">{r.primaryInstitution&&<GroupAvatar channel={institutionLogoChannel(r.primaryInstitution.id)} title={institutionDisplayName(r.primaryInstitution.name)} size={36}/>}</span><strong className="live-rank-points">{r.points.toLocaleString()} pts</strong></button>):<p>No ranked members yet.</p>:<p>Automatic rankings require the updated API.</p>}</>:!unavailable?<p role="status">Rankings will appear after the first sync.</p>:null}
 </section>
}

export function PublicNameSetting({token,request}:{token:string;request:Request}){
 const [data,setData]=useState<Ranking|null>(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{let active=true;request<Ranking>(root,undefined,token).then(v=>{if(active)setData(v)}).catch(()=>{});return()=>{active=false}},[token,request]);
 async function change(enabled:boolean){if(busy||enabled&&!window.confirm('Show your full name, ranking and selected primary institution to signed-in Schoolday members?'))return;setBusy(true);try{await request(root+'/visibility',{enabled,confirmPublicName:enabled},token);setData(previous=>previous?{...previous,publicProfileEnabled:enabled}:null);setStatus('Profile visibility updated.')}catch{setStatus('Unable to update profile visibility.')}finally{setBusy(false)}}
 return <div><h3>Public profile</h3>{data?.publicProfileEligible?<label><input type="checkbox" checked={!!data.publicProfileEnabled} disabled={busy} onChange={e=>void change(e.target.checked)}/> Show full name in rankings</label>:<p>Public names require independently verified adult eligibility. Your rank remains anonymous.</p>}{status&&<p role="status">{status}</p>}<PrimaryInstitutionSetting token={token} request={request}/></div>
}

type School={id:string;name:string;canonicalName?:string};
function PrimaryInstitutionSetting({token,request}:{token:string;request:Request}){
 const [schools,setSchools]=useState<School[]>([]),[saved,setSaved]=useState<School|null>(null),[selected,setSelected]=useState(''),[query,setQuery]=useState(''),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 useEffect(()=>{
  let active=true;
  Promise.all([request<{institutions:School[]}>('/v1/institutions/MY'),request<{primaryInstitution:School|null}>(root+'/primary-institution',undefined,token)]).then(([directory,own])=>{
   if(active){setSchools(directory.institutions);setSaved(own.primaryInstitution);setSelected(own.primaryInstitution?.id??'');setReady(true)}
  }).catch(()=>{if(active)setStatus('Primary institution unavailable.')});
  return()=>{active=false};
 },[token,request]);
 // The saved affiliation may come from a newer directory than the search response.
 const available=saved&&!schools.some(s=>s.id===saved.id)?[...schools,saved]:schools;
 const options=registrationInstitutionOptions(available,query,selected);
 async function save(){
  setBusy(true);
  try{
   const v=await request<{primaryInstitution:School|null}>(root+'/primary-institution',{primaryInstitutionId:selected||null},token);
   setSaved(v.primaryInstitution);setSelected(v.primaryInstitution?.id??'');setStatus('Primary institution saved.');
  }catch{setStatus('Unable to save primary institution.')}
  finally{setBusy(false)}
 }
 return <div><h3>Primary institution</h3>{saved&&<p>{institutionDisplayName(saved.name)}</p>}{ready&&<>
  <label>Search institutions<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
  <label>Primary institution<select value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}>
   <option value="">Not selected</option>{options.map(s=><option key={s.id} value={s.id}>{institutionDisplayName(s.name)}</option>)}
  </select></label>
  <small>Shown in rankings only according to your existing profile visibility settings. Self-declared affiliation.</small>
  <button type="button" disabled={busy||selected===(saved?.id??'')} onClick={()=>void save()}>Save institution</button>
 </>}{status&&<p role="status">{status}</p>}</div>;
}

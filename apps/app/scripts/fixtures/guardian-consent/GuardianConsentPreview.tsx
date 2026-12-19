// Synthetic, callback-only preview. Not shipped, not legal consent and not
// an entitlement. The host must supply in-memory mock data and acknowledgements.
import {useEffect,useRef,useState} from 'react';

const scope='class-activities';
const policyVersion=1;
const opaqueId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const institutionKey=/^[A-Za-z0-9_-]{1,100}$/;
type Relationship={id:string;institutionId:string;granted:boolean};
type Decision='grant'|'revoke';
type DecisionRequest={guardianshipId:string;scope:typeof scope;policyVersion:typeof policyVersion;decision:Decision};
type Props={load:()=>Promise<unknown>;save:(decision:DecisionRequest)=>Promise<unknown>};
type LoadState={kind:'loading'|'error'}|{kind:'ready';relationships:Relationship[]};
const object=(value:unknown): value is Record<string,unknown> =>
 typeof value==='object'&&value!==null&&!Array.isArray(value);

function relationshipsFrom(value:unknown):Relationship[]|null{
 if(!object(value)||value.scope!==scope||value.policyVersion!==policyVersion||
    !Array.isArray(value.guardianships)||value.guardianships.length>200)return null;
 const seen=new Set<string>(),relationships:Relationship[]=[];
 for(const item of value.guardianships){
  if(!object(item)||typeof item.id!=='string'||!opaqueId.test(item.id)||seen.has(item.id)||
     typeof item.institutionId!=='string'||!institutionKey.test(item.institutionId)||typeof item.granted!=='boolean')return null;
  seen.add(item.id);
  relationships.push({id:item.id,institutionId:item.institutionId,granted:item.granted});
 }
 return relationships;
}

function confirms(value:unknown,request:DecisionRequest):boolean{
 return object(value)&&value.ok===true&&value.scope===request.scope&&
  value.policyVersion===request.policyVersion&&value.decision===request.decision;
}

export function GuardianConsentPreview({load,save}:Props){
 const [state,setState]=useState<LoadState>({kind:'loading'});
 const [loadAttempt,setLoadAttempt]=useState(0),[saving,setSaving]=useState(false),[decisionError,setDecisionError]=useState(false);
 const active=useRef<{writing:boolean}|null>(null);
 useEffect(()=>{
  const context={writing:false};
  active.current=context;
  setState({kind:'loading'});setSaving(false);setDecisionError(false);
  async function refresh(){
   try{
    const relationships=relationshipsFrom(await load());
    if(active.current===context)setState(relationships?{kind:'ready',relationships}:{kind:'error'});
   }catch{if(active.current===context)setState({kind:'error'});}
  }
  void refresh();
  return()=>{if(active.current===context)active.current=null;};
 },[load,loadAttempt]);

 async function decide(relationship:Relationship,decision:Decision){
  const context=active.current;
  if(!context||context.writing||state.kind!=='ready'||relationship.granted===(decision==='grant'))return;
  context.writing=true;setSaving(true);setDecisionError(false);
  const request=Object.freeze({guardianshipId:relationship.id,scope,policyVersion,decision});
  try{
   const result=await save(request);
   if(active.current!==context)return;
   if(!confirms(result,request)){setDecisionError(true);return;}
   setState(current=>current.kind!=='ready'?current:{
    kind:'ready',relationships:current.relationships.map(item=>item.id===request.guardianshipId
     ?{...item,granted:decision==='grant'}:item),
   });
  }catch{if(active.current===context)setDecisionError(true);}
  finally{if(active.current===context){context.writing=false;setSaving(false);}}
 }

 return <main>
  <h1>Class activities consent preview</h1>
  <p>Class activities only. This synthetic preview does not record legal consent or grant access.</p>
  {state.kind==='loading'&&<p role="status">Loading relationships…</p>}
  {state.kind==='error'&&<><p role="alert">Could not load preview relationships.</p><button type="button" onClick={()=>setLoadAttempt(n=>n+1)}>Retry loading</button></>}
  {state.kind==='ready'&&<>
   {state.relationships.length===0&&<p>No preview relationships available.</p>}
   {saving&&<p role="status">Saving preview decision…</p>}
   {decisionError&&<p role="alert">Could not confirm the preview decision. Try again.</p>}
   {state.relationships.map((relationship,index)=><section key={relationship.id} aria-label={'Relationship '+(index+1)}>
    <h2>Relationship {index+1}</h2>
    <p>Institution: {relationship.institutionId}</p>
    <p role="status">{relationship.granted?'Allowed':'Not allowed'}</p>
    <button type="button" disabled={saving||relationship.granted} onClick={()=>void decide(relationship,'grant')}>Allow</button>
    <button type="button" disabled={saving||!relationship.granted} onClick={()=>void decide(relationship,'revoke')}>Withdraw</button>
   </section>)}
  </>}
 </main>;
}

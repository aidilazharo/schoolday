// Synthetic, callback-only fixture. No coordinates, lookup, persistence,
// device permission, network transport or actual recipient is involved.
import {useLayoutEffect,useRef,useState} from 'react';

const recipients={
 'fixture-recipient-one':'Fixture recipient one',
 'fixture-recipient-two':'Fixture recipient two',
} as const;
const places={
 library:{name:'Fixture library',district:'Fixture North District'},
 garden:{name:'Fixture garden',district:'Fixture South District'},
} as const;
type Recipient=keyof typeof recipients;
type Place=keyof typeof places;
type Location={precision:'approximate';district:string}|{precision:'exact';place:string};
type Preview={recipient:Recipient;location:Location};
type Request=Preview&{id:number};
type Props={share?:(request:Request)=>Promise<unknown>};
type Phase='idle'|'confirmed'|'sharing'|'acknowledged'|'canceled'|'error';
const notices:Record<Phase,string>={
 idle:'Choose and confirm a synthetic preview.',
 confirmed:'Preview confirmed.',
 sharing:'Sharing synthetic preview…',
 acknowledged:'Synthetic preview acknowledged.',
 canceled:'Synthetic preview canceled.',
 error:'Could not confirm the synthetic preview. Try again.',
};
const object=(value:unknown):value is Record<string,unknown>=>
 typeof value==='object'&&value!==null&&!Array.isArray(value);
function acknowledges(value:unknown,request:Request):boolean{
 if(!object(value)||Object.keys(value).length!==4||value.ok!==true||value.id!==request.id||
    value.recipient!==request.recipient||!object(value.location)||Object.keys(value.location).length!==2)return false;
 return request.location.precision==='approximate'
  ?value.location.precision==='approximate'&&value.location.district===request.location.district
  :value.location.precision==='exact'&&value.location.place===request.location.place;
}

export function LocationSharePreview({share}:Props){
 const [recipient,setRecipient]=useState<Recipient>('fixture-recipient-one');
 const [place,setPlace]=useState<Place>('library');
 const [exact,setExact]=useState(false),[phase,setPhase]=useState<Phase>('idle');
 const confirmed=useRef<Preview|null>(null),pending=useRef<Request|null>(null),sequence=useRef(0);

 useLayoutEffect(()=>()=>{confirmed.current=null;pending.current=null;},[]);
 function changed(){
  if(pending.current)return false;
  confirmed.current=null;setPhase('idle');return true;
 }
 function cancel(){
  confirmed.current=null;pending.current=null;setExact(false);setPhase('canceled');
 }
 function confirm(){
  if(pending.current)return;
  const location:Location=exact?{precision:'exact',place:places[place].name}
   :{precision:'approximate',district:places[place].district};
  confirmed.current=Object.freeze({recipient,location:Object.freeze(location)});
  setPhase('confirmed');
 }
 async function send(){
  if(!share||pending.current||!confirmed.current)return;
  const request=Object.freeze({id:++sequence.current,...confirmed.current});
  confirmed.current=null;pending.current=request;setPhase('sharing');
  try{
   const result=await share(request);
   if(pending.current===request)setPhase(acknowledges(result,request)?'acknowledged':'error');
  }catch{if(pending.current===request)setPhase('error');}
  finally{if(pending.current===request)pending.current=null;}
 }

 const busy=phase==='sharing';
 return <main>
  <h1>Synthetic location sharing preview</h1>
  <p>Fixture choices only. No device location is requested and nothing is sent to a real recipient.</p>
  <fieldset disabled={busy}>
   <legend>Preview choices</legend>
   <label>Recipient<select value={recipient} onChange={event=>{
    const next=event.currentTarget.value;
    if(Object.hasOwn(recipients,next)&&changed())setRecipient(next as Recipient);
   }}>
    {Object.entries(recipients).map(([id,name])=><option key={id} value={id}>{name}</option>)}
   </select></label>
   <label>Place<select value={place} onChange={event=>{
    const next=event.currentTarget.value;
    if(Object.hasOwn(places,next)&&changed())setPlace(next as Place);
   }}>
    {Object.entries(places).map(([id,item])=><option key={id} value={id}>{item.name}</option>)}
   </select></label>
   <label><input type="checkbox" checked={exact} onChange={event=>{
    if(changed())setExact(event.currentTarget.checked);
   }}/>Include exact fixture place</label>
  </fieldset>
  <section aria-label="Current preview">
   <p>Recipient: <span>{recipients[recipient]}</span></p>
   {exact?<p>Exact place: <span>{places[place].name}</span></p>:<p>Approximate district: <span>{places[place].district}</span></p>}
  </section>
  <button type="button" disabled={busy} onClick={confirm}>Confirm preview</button>
  <button type="button" disabled={!share||phase!=='confirmed'} onClick={()=>void send()}>Share synthetic location</button>
  <button type="button" onClick={cancel}>Cancel preview</button>
  <p role={phase==='error'?'alert':'status'}>{!share?'Synthetic sharing unavailable.':notices[phase]}</p>
 </main>;
}

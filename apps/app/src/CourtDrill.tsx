import {useState} from 'react';
import {bundledPack,installPack,openPack,packKey} from './worldPack';

export function CourtDrill(){
 const [route,setRoute]=useState<number[]>([]);
 const [step,setStep]=useState(0);
 const [notice,setNotice]=useState('');
 function manage(action:'Download'|'Open'|'Remove'){
  try{
   if(action==='Remove')localStorage.removeItem(packKey);
   const next=action==='Download'?installPack(localStorage,bundledPack):
    action==='Open'?openPack(localStorage.getItem(packKey)):null;
   setRoute(next??[]);
   setStep(0);
   setNotice(next?'Drill ready.':action==='Remove'?'Pack removed.':'No valid pack. Download to play.');
  }catch{setNotice('Device storage unavailable.');}
 }
 return <details>
  <summary>Court passing drill</summary>
  <p>Download from the bundled catalogue to this device. One shared pack, up to 1 KB. Open starts a fresh round.</p>
  <div className="game-actions">
   {(['Download','Open','Remove'] as const).map(action=>
    <button type="button" key={action} onClick={()=>manage(action)}>{action} drill</button>)}
  </div>
  <p role="status">{notice}</p>
  {step<route.length&&<>
   <p>Pass {step+1} of {route.length}. Choose square {route[step]}.</p>
   <div style={{display:'grid',gridTemplateColumns:'repeat(3, 1fr)',gap:6}}>
    {Array.from({length:9},(_,i)=><button key={i} type="button" aria-label={'Square '+(i+1)} onClick={()=>{
     if(route[step]!==i+1)return setNotice('Try another square.');
     setStep(step+1);
     setNotice(step+1===route.length?'Drill complete. No rewards.':'Pass complete.');
    }}>{i+1}</button>)}
   </div>
  </>}
 </details>;
}

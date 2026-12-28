import {useWorldSessionStorage} from './worldSessionStorage';
import {useState} from 'react';
import {replayRelay} from './campusRelay';

const key='schoolday.world.lab.relay.v1';

export function CampusRelayGame(){
 const sessionSaves=useWorldSessionStorage();
 const [moves,setMoves]=useState('');
 const [notice,setNotice]=useState('');
 const {next,result,distance,rival,feedback}=replayRelay(moves)!;

 function storage(action:'Save'|'Restore'|'Forget'){
  try{
   if(action==='Save')sessionSaves.setItem(key,moves);
   if(action==='Forget')sessionSaves.removeItem(key);
   if(action==='Restore'){
    const saved=sessionSaves.getItem(key);
    if(saved===null || !replayRelay(saved))return setNotice('No valid save. Race unchanged.');
    setMoves(saved);
   }
   setNotice({Save:'Relay saved.',Restore:'Relay restored.',Forget:'Relay save removed.'}[action]);
  }catch{setNotice('Storage unavailable. Race unchanged.');}
 }

 return <details>
  <summary>Campus Maths Relay</summary>
  <p>Race to 16 metres. Choose the correct answer to sprint 4 m, otherwise walk 1 m. The pace team runs 3 m each turn. Finish on the same turn to tie.</p>
  <div role="status">
   <p>You {distance} m · Pace team {rival} m</p>
   <p>{feedback}</p>
   {next?<h3>{next.place} · {next.question} = ?</h3>:<h3>{result}</h3>}
  </div>
  {next&&<div className="game-actions">
   {next.lanes.map((value,i)=><button type="button" key={i} onClick={()=>{
    setMoves(moves+i);
    setNotice('');
   }}>{value}</button>)}
  </div>}
  <p>One save for this session. Restart keeps the save.</p>
  <div className="game-actions">
   <button type="button" onClick={()=>{setMoves('');setNotice('Relay restarted.')}}>Restart relay</button>
   {(['Save','Restore','Forget'] as const).map(action=>
    <button type="button" key={action} onClick={()=>storage(action)}>{action} relay</button>)}
  </div>
  <p role="status">{notice}</p>
 </details>;
}

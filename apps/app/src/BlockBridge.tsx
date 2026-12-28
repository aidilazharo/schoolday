import {useWorldSessionStorage} from './worldSessionStorage';
import {useState} from 'react';
import {type Cell,challenge,startChallenge,applyMove,encodeCheckpoint,restoreCheckpoint} from './blockChallenge.mjs';

const storageKey='schoolday.world.lab.bridge.v1';
const contains=(cells:Cell[],row:number,col:number)=>cells.some(cell=>cell.row===row&&cell.col===col);
const positions=Array.from({length:challenge.size**2},(_,index)=>({
 row:Math.floor(index/challenge.size),col:index%challenge.size,
}));
const targetText=challenge.target.map(({row,col})=>'R'+(row+1)+' C'+(col+1)).join(', ');

export function BlockBridge(){
 const sessionSaves=useWorldSessionStorage();
 const [state,setState]=useState(startChallenge);

 const [notice,setNotice]=useState('');

 function toggle(row:number,col:number){
  setNotice('');
  setState(current=>applyMove(current,{type:contains(current.cells,row,col)?'remove':'place',row,col}));
 }
 function save(){
  try{
   const data=encodeCheckpoint(state);
   if(!data) return setNotice('Invalid board.');
   sessionSaves.setItem(storageKey,data);
   setNotice('Bridge saved for this session.');
  }catch{setNotice('Could not save the bridge.');}
 }
 function restore(){
  try{
   const next=restoreCheckpoint(sessionSaves.getItem(storageKey));
   if(!next)return setNotice('No valid bridge saved. Current board kept.');
   setState(next);
   setNotice('Bridge restored.');
  }catch{setNotice('Storage unavailable. Current board kept.');}
 }
 function forget(){
  try{
   sessionSaves.removeItem(storageKey);
   setNotice('Saved bridge forgotten. Current board kept.');
  }catch{setNotice('Could not forget the saved bridge.');}
 }
 function clear(){
  setState(startChallenge());setNotice('Board cleared.');
 }

 return <details>
  <summary>Block Bridge</summary>
  <section aria-label="Challenge target">
   <h2>Target pattern</h2>
   <p>Target cells: {targetText}.</p>
  </section>
  <h2>Your placed board</h2>
  <p>Press a square to place or remove a block. Match the target pattern above.</p>
  <div role="group" aria-label="Block placement grid" style={{display:'grid',gridTemplateColumns:'repeat('+challenge.size+', minmax(0, 5rem))',gap:'0.25rem'}}>
   {positions.map(({row,col})=>{
    const filled=contains(state.cells,row,col);
    return <button key={row+','+col} type="button" style={{padding:2,minHeight:44}} disabled={!filled&&state.cells.length===challenge.quota} aria-label={'Row '+(row+1)+', column '+(col+1)}
     aria-pressed={filled} onClick={()=>toggle(row,col)}>{filled?'Block':'Empty'}</button>;
   })}
  </div>
  <p>Blocks: {state.cells.length} / {challenge.quota}.</p>
  <p role="status">{state.complete?'Challenge complete. No rewards.':state.cells.length===challenge.quota?'Remove a block to try another square.':'Match the four target cells.'}</p>
  {notice&&<p role="status">{notice}</p>}
  <p>Saved squares last for this session. Clearing the board keeps the save.</p>
  <div className="game-actions">
   <button type="button" onClick={save}>Save bridge</button>
   <button type="button" onClick={restore}>Restore bridge</button>
   <button type="button" onClick={clear}>Clear board</button>
   <button type="button" onClick={forget}>Forget saved bridge</button>
  </div>
 </details>;
}

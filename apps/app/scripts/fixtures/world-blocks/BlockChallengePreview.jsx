// Standalone authored challenge fixture. A checkpoint is only held in memory.
import React,{useState} from 'react';
import {challenge,startChallenge,applyMove,encodeCheckpoint,restoreCheckpoint} from './blockChallenge.mjs';

const contains=(cells,row,col)=>cells.some(cell=>cell.row===row&&cell.col===col);
const positions=Array.from({length:challenge.size**2},(_,index)=>({
 row:Math.floor(index/challenge.size),col:index%challenge.size,
}));
const targetText=challenge.target.map(({row,col})=>'R'+(row+1)+' C'+(col+1)).join(', ');

export function BlockChallengePreview(){
 const [state,setState]=useState(startChallenge);
 const [saved,setSaved]=useState(null);
 const [notice,setNotice]=useState('');

 function toggle(row,col){
  setNotice('');
  setState(current=>applyMove(current,{type:contains(current.cells,row,col)?'remove':'place',row,col}));
 }
 function save(){
  setSaved(encodeCheckpoint(state));
  setNotice('Checkpoint saved in this preview.');
 }
 function restore(){
  if(saved===null)return;
  const next=restoreCheckpoint(saved);
  if(next){setState(next);setNotice('Checkpoint restored.');}
  else setNotice('Checkpoint unavailable.');
 }
 function clear(){
  setState(startChallenge());setNotice('Board cleared.');
 }

 return <main>
  <h1>Block challenge preview</h1>
  <section aria-label="Local challenge catalogue">
   <h2>Local challenge catalogue</h2>
   <p>Block Bridge</p>
  </section>
  <section aria-label="Challenge target">
   <h2>Target pattern</h2>
   <p>Target cells: {targetText}.</p>
  </section>
  <h2>Your placed board</h2>
  <p>Press a square to place or remove a block. Match the target pattern above.</p>
  <div role="group" aria-label="Block placement grid" style={{display:'grid',gridTemplateColumns:'repeat('+challenge.size+', minmax(3rem, 5rem))',gap:'0.25rem'}}>
   {positions.map(({row,col})=>{
    const filled=contains(state.cells,row,col);
    return <button key={row+','+col} type="button" aria-label={'Row '+(row+1)+', column '+(col+1)}
     aria-pressed={filled} onClick={()=>toggle(row,col)}>{filled?'Block':'Empty'}</button>;
   })}
  </div>
  <p>Blocks: {state.cells.length} / {challenge.quota}.</p>
  <p role="status">{state.complete?'Challenge complete. No rewards.':'Match the four target cells.'}</p>
  {notice&&<p role="status">{notice}</p>}
  <p>Checkpoints are in memory only and disappear when this preview closes or reloads.</p>
  <button type="button" onClick={save}>Save checkpoint</button>
  <button type="button" disabled={saved===null} onClick={restore}>Restore checkpoint</button>
  <button type="button" onClick={clear}>Clear board</button>
 </main>;
}

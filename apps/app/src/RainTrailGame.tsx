import {useWorldSessionStorage} from './worldSessionStorage';
import {useState} from 'react';
import {rainStop} from './rainTrail';

const key = 'schoolday.world.lab.rain.v1';

export function RainTrailGame() {
 const sessionSaves=useWorldSessionStorage();
  const [stop,setStop] = useState('pond');
  const [message,setMessage] = useState('');
  const scene = rainStop(stop)!;

  function manage(action:'Save'|'Restore'|'Forget') {
    try {
      if(action==='Save') sessionSaves.setItem(key,stop);
      if(action==='Forget') sessionSaves.removeItem(key);
      if(action==='Restore') {
        const saved = sessionSaves.getItem(key);
        if(!saved || !rainStop(saved)) return setMessage('No valid trail save. Journey unchanged.');
        setStop(saved);
      }
      setMessage({Save:'Trail saved.',Restore:'Trail restored.',Forget:'Trail save removed.'}[action]);
    } catch {
      setMessage('Storage unavailable. Journey unchanged.');
    }
  }

  return <details>
    <summary>Raindrop Trail</summary>
    <div aria-live="polite">
      <h3>{scene.title}</h3>
      <p>{scene.story}</p>
    </div>
    <div className="game-actions">
      {scene.choices.map(choice=><button type="button" key={choice.label} onClick={()=>{
        if('hint' in choice) return setMessage(choice.hint);
        setStop(choice.next);
        setMessage('');
      }}>{choice.label}</button>)}
    </div>
    <p role="status">{message}</p>
    <p>One save for this session. Restart keeps the save.</p>
    <div className="game-actions">
      <button type="button" onClick={()=>{setStop('pond');setMessage('Trail restarted.')}}>Restart trail</button>
      {(['Save','Restore','Forget'] as const).map(action=>
        <button type="button" key={action} onClick={()=>manage(action)}>{action} trail</button>)}
    </div>
  </details>;
}

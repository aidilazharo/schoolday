// Local packaging fixture only; not linked by either app entry point.
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import World from '../../../src/World';
import type {Direction,State} from '../../../src/gameModel';
import '../../../src/games.css';

function LocalWorld(){
 const [positions,setPositions]=useState<State['positions']>([{x:-2,z:0},{x:2,z:0}]);
 function step(direction:Direction){
  const [x,z]={up:[0,.5],down:[0,-.5],left:[-.5,0],right:[.5,0]}[direction];
  const clamp=(v:number)=>Math.max(-9,Math.min(9,v));
  setPositions(([p,other])=>[{x:clamp(p.x+x),z:clamp(p.z+z)},other]);
 }
 return <World positions={positions} online={false} offlineAvatarPresets offlineCourseCues offlineTextPractice enabled seat={0} onStep={step}/>;
}
createRoot(document.getElementById('root')!).render(<LocalWorld/>);

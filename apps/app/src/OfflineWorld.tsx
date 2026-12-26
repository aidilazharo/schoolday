import {RainTrailGame} from './RainTrailGame';
import {CourtDrill} from './CourtDrill';
import {CampusRelayGame} from './CampusRelayGame';
import {BlockBridge} from './BlockBridge';
import {useState} from 'react';
import World from './World';
import type {Direction,State} from './gameModel';
import {campusStart,stepCampus,type CampusState} from './worldCampus';
import './games.css';

export default function OfflineWorld({download}:{download?:(signal:AbortSignal)=>Promise<string>}){
 const [campus,setCampus]=useState<CampusState>({position:{...campusStart},blocked:false});
 const positions:State['positions']=[campus.position,{x:2,z:0}];
 function step(direction:Direction){setCampus(current=>stepCampus(current,direction))}
 return <>
  <World positions={positions} online={false} offlineCampus={campus} offlineAvatarPresets offlineCourseCues offlineTextPractice enabled seat={0} onStep={step}/>
  <BlockBridge/>
  <CampusRelayGame/>
  <CourtDrill download={download}/>
  <RainTrailGame/>
 </>;
}

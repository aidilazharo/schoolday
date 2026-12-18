import {courseCheckpoints,type CourseState} from './worldCourse.ts';

export const practiceSaveKey='schoolday.world.lab.practice.v1';
type CheckpointStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
type ReadResult={kind:'found';course:CourseState}|{kind:'missing'|'invalid'|'unavailable'};
type WriteResult='saved'|'invalid'|'unavailable';

function isReached(value:unknown):value is number{
 return typeof value==='number'&&Number.isInteger(value)&&value>0&&value<=courseCheckpoints.length;
}

// Read only the schema we own. No arbitrary positions or other data can be loaded.
export function loadPractice(getStorage:()=>CheckpointStorage):ReadResult{
 let raw:string|null;
 try{raw=getStorage().getItem(practiceSaveKey)}catch{return {kind:'unavailable'}}
 if(raw===null)return {kind:'missing'};
 if(raw.length>64)return {kind:'invalid'};
 try{
  const data:unknown=JSON.parse(raw);
  if(!data||typeof data!=='object'||Array.isArray(data))return {kind:'invalid'};
  const record=data as Record<string,unknown>;
  if(Object.keys(record).length!==2||record.version!==1||!isReached(record.reached))return {kind:'invalid'};
  return {kind:'found',course:{position:{...courseCheckpoints[record.reached-1]},reached:record.reached,blocked:false}};
 }catch{return {kind:'invalid'}}
}

export function savePractice(getStorage:()=>CheckpointStorage,reached:number):WriteResult{
 if(!isReached(reached))return 'invalid';
 try{getStorage().setItem(practiceSaveKey,JSON.stringify({version:1,reached}));return 'saved'}
 catch{return 'unavailable'}
}

export function forgetPractice(getStorage:()=>CheckpointStorage):boolean{
 try{getStorage().removeItem(practiceSaveKey);return true}
 catch{return false}
}

import type {Direction} from './gameModel';

type Position={x:number;z:number};
type Barrier=Position&{width:number;depth:number};
export type CourseState={position:Position;reached:number;blocked:boolean};
export const courseStart:Readonly<Position>={x:-6,z:0};
export const courseCheckpoints:readonly Readonly<Position>[]=[{x:-4,z:3},{x:0,z:-3},{x:5,z:0}];
export const courseBarriers:readonly Readonly<Barrier>[]=[
 {x:-2,z:-2,width:1,depth:8},
 {x:2,z:2,width:1,depth:8},
];
const radius=.35; // Half the rendered avatar's width and depth.
const edge=9;
const deltas:Record<Direction,Position>={up:{x:0,z:.5},down:{x:0,z:-.5},left:{x:-.5,z:0},right:{x:.5,z:0}};
const touches=(a:Position,b:Readonly<Position>)=>a.x===b.x&&a.z===b.z;

export function startCourse():CourseState{
 return {position:{...courseStart},reached:0,blocked:false};
}

export function stepCourse(state:CourseState,direction:Direction):CourseState{
 if(state.reached===courseCheckpoints.length)return state;
 const delta=deltas[direction];
 const next={x:state.position.x+delta.x,z:state.position.z+delta.z};
 const hits=Math.abs(next.x)>edge||Math.abs(next.z)>edge
  ||courseBarriers.some(b=>Math.abs(next.x-b.x)<b.width/2+radius&&Math.abs(next.z-b.z)<b.depth/2+radius);
 if(hits)return state.blocked?state:{...state,blocked:true};
 const goal=courseCheckpoints[state.reached];
 return {position:next,reached:state.reached+Number(touches(next,goal)),blocked:false};
}

export function returnToCheckpoint(state:CourseState):CourseState{
 const last=courseCheckpoints[state.reached-1]??courseStart;
 return {position:{...last},reached:state.reached,blocked:false};
}

// Search only the existing half-unit collision grid. A hint never moves the
// player, and uses the same movement, barriers and checkpoints as practice.
export function describeNextCourseStep(state:CourseState):{checkpoint:number;direction:Direction;steps:number}|null{
 const {x,z}=state.position;
 if(!Number.isInteger(x*2)||!Number.isInteger(z*2)||Math.abs(x)>edge||Math.abs(z)>edge||
    !Number.isInteger(state.reached)||state.reached<0||state.reached>=courseCheckpoints.length)return null;
 const directions:readonly Direction[]=['up','right','down','left'];
 type Node={state:CourseState;first?:Direction;steps:number};
 const queue:Node[]=[{state,steps:0}];
 const key=({x,z}:Position)=>(x*2+edge*2)*(edge*4+1)+(z*2+edge*2);
 const seen=new Set([key(state.position)]);
 const limit=(edge*4+1)**2;
 for(let i=0;i<queue.length&&i<limit;i++){
  const current=queue[i];
  for(const direction of directions){
   const next=stepCourse(current.state,direction);
   if(next.blocked)continue;
   const first=current.first??direction,steps=current.steps+1;
   if(next.reached!==state.reached)return {checkpoint:next.reached,direction:first,steps};
   const position=key(next.position);
   if(seen.has(position))continue;
   seen.add(position);
   queue.push({state:next,first,steps});
  }
 }
 return null;
}

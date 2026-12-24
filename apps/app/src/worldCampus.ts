import type {Direction} from './gameModel.ts';
import {coins} from './worldBench.ts';

type Position={x:number;z:number};
type Building=Readonly<Position&{width:number;depth:number;height:number}>;
export const campusSchool:Building={x:0,z:7,width:7,depth:3,height:3};
export const campusBlocks:readonly Building[]=Array.from({length:25},(_,i)=>({x:-8+(i%5)*4,z:-8+Math.floor(i/5)*2,width:1,depth:1,height:1}));
export const campusBuildings=[campusSchool,...campusBlocks] as const;
// Keep the original benchmark/online geometry. The local marker inside a block
// is moved one unit east so every collection target is reachable.
export const campusCoins=coins.map(([x,z],i)=>i===2?[x+1,z] as const:[x,z] as const);
export const campusStart:Readonly<Position>={x:-2,z:0};
export const campusRadius=.35;
export type CampusState={position:Position;blocked:boolean};
const edge=9;
const deltas:Record<Direction,Position>={up:{x:0,z:.5},down:{x:0,z:-.5},left:{x:-.5,z:0},right:{x:.5,z:0}};
export function campusWalkable(p:Position):boolean{
 return Number.isInteger(p.x*2)&&Number.isInteger(p.z*2)&&Math.abs(p.x)<=edge&&Math.abs(p.z)<=edge&&
  !campusBuildings.some(b=>Math.abs(p.x-b.x)<b.width/2+campusRadius&&Math.abs(p.z-b.z)<b.depth/2+campusRadius);
}
export function stepCampus(state:CampusState,direction:Direction):CampusState{
 const delta=deltas[direction],next={x:state.position.x+delta.x,z:state.position.z+delta.z};
 return campusWalkable(next)?{position:next,blocked:false}:state.blocked?state:{...state,blocked:true};
}

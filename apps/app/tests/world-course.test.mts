import test from 'node:test';
import assert from 'node:assert/strict';
import {courseCheckpoints,courseStart,returnToCheckpoint,startCourse,stepCourse,type CourseState} from '../src/worldCourse.ts';
import type {Direction} from '../src/gameModel.ts';

const directions:Direction[]=['up','right','down','left'];
function walk(state:CourseState,direction:Direction,count:number){
 for(let n=0;n<count;n++)state=stepCourse(state,direction);
 return state;
}

test('collision and campus edges block movement without consuming a checkpoint',()=>{
 const initial=startCourse();
 const blocked=walk(initial,'right',20);
 assert.deepEqual(blocked,{position:{x:-3,z:0},reached:0,blocked:true});
 assert.equal(stepCourse(blocked,'right'),blocked);
 assert.equal(stepCourse(blocked,'left').blocked,false);
 assert.deepEqual(walk(initial,'left',20),{position:{x:-9,z:0},reached:0,blocked:true});
 assert.deepEqual(initial,startCourse());
});

test('checkpoints are ordered, repeat visits do not advance, and return keeps credit',()=>{
 const first=courseCheckpoints[0];
 const beforeFirst=walk(walk(startCourse(),'right',4),'up',5);
 assert.equal(beforeFirst.reached,0);
 const firstReached=stepCourse(beforeFirst,'up');
 assert.deepEqual(firstReached,{position:first,reached:1,blocked:false});
 const afterReturn=returnToCheckpoint(stepCourse(firstReached,'left'));
 assert.deepEqual(afterReturn,firstReached);
 assert.equal(stepCourse(stepCourse(afterReturn,'down'),'up').reached,1);
 assert.deepEqual(returnToCheckpoint(startCourse()),{position:courseStart,reached:0,blocked:false});
 // Visit the second marker via the northern gap before reaching the first.
 const withoutFirst=walk(walk(walk(startCourse(),'up',8),'right',12),'down',14);
 assert.deepEqual(withoutFirst.position,courseCheckpoints[1]);
 assert.equal(withoutFirst.reached,0);
});

test('the entire fixed course is reachable without passing through barriers',()=>{
 const queue=[startCourse()];
 const seen=new Set<string>();
 let completed:CourseState|undefined;
 for(let i=0;i<queue.length;i++){
  const state=queue[i],key=`${state.position.x}:${state.position.z}:${state.reached}`;
  if(seen.has(key))continue;
  seen.add(key);
  if(state.reached===courseCheckpoints.length){completed=state;break}
  for(const direction of directions){
   const moved=stepCourse(state,direction);
   if(!moved.blocked)queue.push(moved);
  }
 }
 assert.ok(completed);
 assert.deepEqual(completed.position,courseCheckpoints.at(-1));
 assert.equal(stepCourse(completed,'right'),completed);
 assert.equal(startCourse().reached,0);
});

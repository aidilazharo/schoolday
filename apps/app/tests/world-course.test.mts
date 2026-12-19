import test from 'node:test';
import assert from 'node:assert/strict';
import {courseCheckpoints,courseStart,describeNextCourseStep,returnToCheckpoint,startCourse,stepCourse,type CourseState} from '../src/worldCourse.ts';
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

test('route cues follow the existing movement and collision rules through all checkpoints',()=>{
 let state=startCourse();
 const first=describeNextCourseStep(state);
 assert.deepEqual(first,{checkpoint:1,direction:'up',steps:10});
 for(let checkpoint=1;checkpoint<=courseCheckpoints.length;checkpoint++){
  const initial=describeNextCourseStep(state);
  assert.ok(initial);
  assert.equal(initial.checkpoint,checkpoint);
  assert.ok(initial.steps>0&&initial.steps<=37*37);
  for(let left=initial.steps;left>0;left--){
   const clue=describeNextCourseStep(state);
   assert.equal(clue?.steps,left);
   assert.equal(clue?.checkpoint,checkpoint);
   const before=structuredClone(state);
   const next=stepCourse(state,clue!.direction);
   assert.deepEqual(state,before,'reading a cue must not change the course');
   assert.equal(next.blocked,false);
   assert.notDeepEqual(next.position,state.position);
   state=next;
  }
  assert.equal(state.reached,checkpoint);
  assert.deepEqual(state.position,courseCheckpoints[checkpoint-1]);
  const resumed=returnToCheckpoint(stepCourse(state,'up'));
  assert.deepEqual(describeNextCourseStep(resumed),describeNextCourseStep(state));
 }
 assert.equal(describeNextCourseStep(state),null);
});

test('a blocked move gets a detour rather than a suggestion to walk through the barrier',()=>{
 const stuck=walk(startCourse(),'right',20);
 assert.equal(stepCourse(stuck,'right').blocked,true);
 const clue=describeNextCourseStep(stuck);
 assert.ok(clue);
 assert.notEqual(clue.direction,'right');
 assert.equal(stepCourse(stuck,clue.direction).blocked,false);
 assert.equal(clue.checkpoint,1);
});

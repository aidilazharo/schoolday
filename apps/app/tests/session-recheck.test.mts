import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {test} from 'node:test';
import {startSessionRechecks,startupStatusDelay} from '../src/session-recheck.ts';

function fakeTimers(){
 let latest=0;
 const pending=new Map<number,()=>void>();
 return {
  pending,
  set(callback:()=>void,delay:number){assert.equal(delay,60_000);pending.set(++latest,callback);return latest},
  cancel(id:number){pending.delete(id)},
  tick(){const first=pending.entries().next().value;if(first){pending.delete(first[0]);first[1]()}},
 };
}
test('focus and online signals coalesce into one follow-up without overlapping checks',async()=>{
 const timers=fakeTimers();
 const releases:(()=>void)[]=[];
 const rechecks=startSessionRechecks(()=>new Promise(resolve=>{releases.push(resolve)}),60_000,timers);
 await setImmediate();assert.equal(releases.length,1);
 for(let i=0;i<6;i++)rechecks.wake();
 await setImmediate();assert.equal(releases.length,1);
 releases[0]();await setImmediate();assert.equal(releases.length,2);
 releases[1]();await setImmediate();assert.equal(timers.pending.size,1);
 rechecks.stop();assert.equal(timers.pending.size,0);
});
test('foreground wake replaces the idle timer; normal polling continues after it',async()=>{
 const timers=fakeTimers();let calls=0;
 const rechecks=startSessionRechecks(async()=>{calls++},60_000,timers);
 await setImmediate();assert.equal(calls,1);
 assert.equal(timers.pending.size,1);
 rechecks.wake();assert.equal(timers.pending.size,0);
 await setImmediate();assert.equal(calls,2);
 timers.tick();
 await setImmediate();assert.equal(calls,3);
 rechecks.stop();assert.equal(timers.pending.size,0);
});
test('cleanup prevents a pending completion from restarting checks',async()=>{
 const timers=fakeTimers();let calls=0,release!:()=>void;
 const rechecks=startSessionRechecks(()=>new Promise(resolve=>{calls++;release=resolve}),60_000,timers);
 await setImmediate();
 rechecks.wake();rechecks.stop();release();
 await setImmediate();
 rechecks.wake();await setImmediate();
 assert.equal(calls,1);assert.equal(timers.pending.size,0);
});

test('startup check delays grow with bounded jitter and reset after success',()=>{
 assert.deepEqual([0,1,2,3,4,5,50].map(n=>startupStatusDelay(n,0)),[60000,2000,4000,8000,16000,24000,24000]);
 assert.equal(startupStatusDelay(1,0.5),2250);
 assert.equal(startupStatusDelay(3,1),10000);
 assert.equal(startupStatusDelay(0,1),60000);
 for (const failures of [5,50]) {
  assert.equal(startupStatusDelay(failures,0),24000);
  assert.equal(startupStatusDelay(failures,0.5),27000);
  assert.equal(startupStatusDelay(failures,1),30000);
 }
});

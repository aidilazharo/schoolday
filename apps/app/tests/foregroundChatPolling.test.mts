import assert from 'node:assert/strict';
import {test} from 'node:test';
import {foregroundChatPolling} from '../src/foregroundChatPolling.ts';

function syntheticClock(){
 let next=0;
 const timers=new Map<number,{run:()=>void,delay:number}>();
 return {
  set(run:()=>void,delay:number){const id=next++;timers.set(id,{run,delay});return id},
  clear(id:number){timers.delete(id)},
  delays(){return [...timers.values()].map(timer=>timer.delay)},
  runNext(){const [entry]=timers;assert.ok(entry);timers.delete(entry[0]);entry[1].run()},
 };
}

test('foreground wake replaces the idle timer and preserves server catch-up cadence',async()=>{
 const clock=syntheticClock();
 let calls=0;
 const polling=foregroundChatPolling(async()=>++calls===1?3000:250,clock);
 polling.wake();
 await Promise.resolve();
 assert.deepEqual(clock.delays(),[3000]);
 polling.wake();
 assert.equal(calls,2);
 assert.deepEqual(clock.delays(),[]);
 await Promise.resolve();
 assert.deepEqual(clock.delays(),[250]);
 clock.runNext();
 assert.equal(calls,3);
 polling.stop();
 await Promise.resolve();
 assert.deepEqual(clock.delays(),[]);
});

test('wakes during an active poll coalesce into one immediate follow-up',async()=>{
 const clock=syntheticClock();
 const complete:Array<(delay:number)=>void>=[];
 const polling=foregroundChatPolling(()=>new Promise<number>(resolve=>complete.push(resolve)),clock);
 polling.wake();
 polling.wake();
 polling.wake();
 assert.equal(complete.length,1);
 assert.deepEqual(clock.delays(),[]);
 complete[0](3000);
 await Promise.resolve();
 assert.equal(complete.length,2);
 complete[1](250);
 await Promise.resolve();
 assert.equal(complete.length,2);
 assert.deepEqual(clock.delays(),[250]);
 polling.stop();
});

test('stopping an active poll drops pending wake and ignores stale completion',async()=>{
 const clock=syntheticClock();
 let calls=0;
 let resolve!:(delay:number)=>void;
 const polling=foregroundChatPolling(()=>{calls++;return new Promise<number>(finish=>{resolve=finish})},clock);
 polling.wake();
 polling.wake();
 polling.stop();
 resolve(250);
 await Promise.resolve();
 polling.wake();
 assert.equal(calls,1);
 assert.deepEqual(clock.delays(),[]);
});

test('unexpected rejection resumes the normal cadence until cleanup',async()=>{
 const clock=syntheticClock();
 const polling=foregroundChatPolling(async()=>{throw Error('synthetic failure')},clock);
 polling.wake();
 await Promise.resolve();
 assert.deepEqual(clock.delays(),[3000]);
 polling.stop();
 assert.deepEqual(clock.delays(),[]);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createDemoWorkerSession} from '../src/demoWorkerSession.ts';

test('opens lazily, orders operations and survives an operation failure',async()=>{
 const calls:string[]=[];
 const session=createDemoWorkerSession(async()=>{calls.push('open');return {close(){calls.push('close')}}});
 let finish!:()=>void;
 const gate=new Promise<void>(resolve=>{finish=resolve});
 const first=session.use(async()=>{calls.push('first');await gate;throw Error('fixture write failed')});
 const second=session.use(()=>{calls.push('second');return 42});
 await Promise.resolve();await Promise.resolve();
 assert.deepEqual(calls,['open']);
 finish();
 await assert.rejects(first,/fixture write failed/);
 assert.equal(await second,42);
 await session.close();
 assert.deepEqual(calls,['open','first','second','close']);
});
test('failed open can retry; failed refresh retains current handle',async()=>{
 let opens=0,closes=0;
 const session=createDemoWorkerSession(async()=>{
  const key=++opens;
  if(key===1||key===3)throw Error('fixture load failed');
  return {key,close(){closes++}};
 });
 await assert.rejects(session.use(db=>db.key),/fixture load failed/);
 assert.equal(await session.use(db=>db.key),2);
 await assert.rejects(session.reopen(),/fixture load failed/);
 assert.equal(await session.use(db=>db.key),2);
 await session.reopen();
 assert.equal(await session.use(db=>db.key),4);
 assert.equal(closes,1);
 await session.close();
 await session.close();
 assert.equal(closes,2);
});

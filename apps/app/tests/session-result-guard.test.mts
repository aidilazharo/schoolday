import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSessionResultGuard} from '../src/session-result-guard.ts';

function deferred<T>() {
 let resolve!: (value:T)=>void;
 let reject!: (reason:unknown)=>void;
 const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no});
 return {promise,resolve,reject};
}
function callbacks(events:unknown[]) {
 return {onSuccess:(value:string)=>events.push(value),onFailure:(error:unknown)=>events.push(error),onSettled:()=>events.push('retry')};
}
test('ignores a restore result from a previous session',async()=>{
 const guard=createSessionResultGuard(), previous=deferred<string>(), events:unknown[]=[];
 const pending=guard.bind()(()=>previous.promise,callbacks(events));
 guard.invalidate();
 await guard.bind()(async()=>'replacement',callbacks(events));
 previous.resolve('old');await pending;
 assert.deepEqual(events,['replacement','retry']);
});
test('ignores a deferred revocation after account replacement',async()=>{
 const guard=createSessionResultGuard(), previous=deferred<string>(), events:unknown[]=[];
 const pending=guard.bind()(()=>previous.promise,callbacks(events));
 guard.invalidate();previous.reject(new Error('revoked'));await pending;
 assert.deepEqual(events,[]);
});
test('reports a current connection failure and settles for retry',async()=>{
 const guard=createSessionResultGuard(), events:unknown[]=[];
 const error=new Error('connection unavailable');
 await guard.bind()<string>(async()=>{throw error},callbacks(events));
 assert.deepEqual(events,[error,'retry']);
});
test('does not schedule or start an obsolete retry after account replacement',async()=>{
 const guard=createSessionResultGuard(), events:unknown[]=[];
 const check=guard.bind();
 await check(async()=>'replacement',{...callbacks(events),onSuccess(value){events.push(value);guard.invalidate()}});
 await check(async()=>{events.push('request');return 'obsolete'},callbacks(events));
 assert.deepEqual(events,['replacement']);
});

test('a pairing callback captured before logout cannot install a key after re-login',()=>{
 const guard=createSessionResultGuard();
 const first=guard.snapshot();
 assert.equal(first(),true);
 guard.invalidate();
 const second=guard.snapshot();
 assert.equal(first(),false);
 assert.equal(second(),true);
 guard.invalidate();
 assert.equal(second(),false);
 assert.equal(first(),false);
});

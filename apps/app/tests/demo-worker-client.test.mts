import assert from 'node:assert/strict';
import test from 'node:test';
import {createDemoWorkerClient} from '../src/demoWorkerClient.ts';

function fixture(timeout=1000,onSnapshotCommit=()=>{}){
 const posted:Record<string,unknown>[]=[];
 const ports:ReturnType<typeof createPort>[]=[];
 const client=createDemoWorkerClient(()=>{const port=createPort();ports.push(port);return port},timeout,onSnapshotCommit);
 function createPort(){
  return {
   onmessage:null as ((event:MessageEvent<unknown>)=>void)|null,
   onmessageerror:null as ((event:MessageEvent<unknown>)=>void)|null,
   onerror:null as ((event:ErrorEvent)=>void)|null,
   terminated:false,
   failSend:false,
   postMessage(data:unknown){
    if(this.failSend)throw Error('DataCloneError');
    posted.push(data as Record<string,unknown>);
   },
   terminate(){this.terminated=true},
   reply(data:unknown){this.onmessage?.({data} as MessageEvent<unknown>)},
  };
 }
 return {client,ports,posted};
}

test('correlates out-of-order replies and keeps the port usable after operation errors',async()=>{
 const {client,ports,posted}=fixture();
 const samples=client.call('samples',{});
 const account=client.call('accountSummary',{account:'student'});
 assert.deepEqual(posted,[{id:1,op:'samples'},{account:'student',id:2,op:'accountSummary'}]);
 ports[0].reply({id:2,ok:false,error:'detail not exposed'});
 await assert.rejects(account,/operation failed/);
 ports[0].reply({id:1,ok:true,value:[]});
 assert.deepEqual(await samples,[]);
 const closed=client.call('close',{});
 ports[0].reply({id:3,ok:true,value:true});
 assert.equal(await closed,true);
 client.dispose();
});

test('invalidates the worker on a timeout, rejects pending calls and never replays them',async()=>{
 const {client,ports,posted}=fixture(15);
 const first=client.call('samples',{});
 const second=client.call('accountSummary',{account:'student'});
 const deliverLate=ports[0].onmessage;
 const results=await Promise.allSettled([first,second]);
 assert.equal(results.length,2);
 for(const result of results){
  assert.equal(result.status,'rejected');
  if(result.status==='rejected')assert.match(String(result.reason),/outcome is unknown/);
 }
 assert.equal(ports[0].terminated,true);
 assert.equal(posted.length,2);
 const fresh=client.call('accountSummary',{account:'teacher'});
 assert.equal(ports.length,2);
 deliverLate?.({data:{id:3,ok:true,value:'stale'}} as MessageEvent<unknown>);
 ports[1].reply({id:3,ok:true,value:null});
 assert.equal(await fresh,null);
 assert.equal(posted.length,3);
 client.dispose();
});

test('cleans up a failed send, and rejects pending calls on disposal',async()=>{
 const {client,ports,posted}=fixture();
 const first=client.call('samples',{});
 ports[0].failSend=true;
 await assert.rejects(client.call('samples',{}),/Could not send/);
 assert.equal(posted.length,1);
 const pending=assert.rejects(first,/disposed/);
 client.dispose();
 await pending;
 await assert.rejects(client.call('samples',{}),/disposed/);
 assert.equal(ports[0].terminated,true);
});

test('relays commit notifications independently; never retries a rejected write',async()=>{
 let commits=0;
 const {client,ports,posted}=fixture(1000,()=>{commits++});
 const ok=client.call('saveNickname',{account:'student',value:'M. Aiman'});
 ports[0].reply({type:'demo-snapshot-committed'});
 assert.equal(commits,1);
 ports[0].reply({id:1,ok:true,value:true});
 assert.equal(await ok,true);
 const denied=client.call('saveNickname',{account:'missing',value:'Invalid'});
 ports[0].reply({id:2,ok:false});
 await assert.rejects(denied,/operation failed/);
 assert.equal(commits,1);
 assert.equal(posted.length,2);
 client.dispose();
});

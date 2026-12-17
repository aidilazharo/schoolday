import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LiveRepositoryClient} from '../src/liveRepositoryClient.ts';
import {createRepositoryQueue} from "../src/liveRepositoryQueue.ts";
import type {Request,Reply} from '../src/liveRepositoryProtocol.ts';
class FakePort{
 sent:Request[]=[];closed=false;
 onmessage:((e:MessageEvent<Reply>)=>void)|null=null;
 onerror:((e:ErrorEvent)=>void)|null=null;
 onmessageerror:((e:MessageEvent)=>void)|null=null;
 postMessage(message:Request){this.sent.push(message)}
 terminate(){this.closed=true}
 reply(data:Reply){this.onmessage?.({data} as MessageEvent<Reply>)}
}
test('correlates concurrent responses and rejects failed operations without replay',async()=>{
 const port=new FakePort();const client=new LiveRepositoryClient(()=>port);
 const a=client.call('prepare'),b=client.call('pendingMessages','a','b');
 port.reply({id:port.sent[1].id,ok:true,value:[]});port.reply({id:port.sent[0].id,ok:false,error:'failure'});
 await assert.rejects(a,/operation failed/);assert.deepEqual(await b,[]);assert.equal(port.sent.length,2);client.close();
});
test('timeout rejects in-flight operations; next request uses fresh worker',async()=>{
 const ports:FakePort[]=[];const client=new LiveRepositoryClient(()=>{const p=new FakePort();ports.push(p);return p},15);
 await assert.rejects(client.call('prepare'),/timed out/);assert.ok(ports[0].closed);
 const next=client.call('prepare');ports[1].reply({id:ports[1].sent[0].id,ok:true,value:undefined});
 await next;assert.equal(ports.length,2);client.close();
});
test('worker crash rejects pending work without replay',async()=>{
 const port=new FakePort();const client=new LiveRepositoryClient(()=>port);
 const request=client.call('removeMessage',{id:'x',account:'a',conversation:'b',ciphertext:'ab',created:1});
 port.onerror?.({} as ErrorEvent);await assert.rejects(request,/stopped/);assert.equal(port.sent.length,1);assert.ok(port.closed);
});

test('worker preserves request order and does not replay a write when both replies fail', async () => {
 const sequence:number[]=[];const replies:Reply[]=[];
 let finishWrite!:()=>void;
 const writeGate=new Promise<void>(resolve=>{finishWrite=resolve;});
 const enqueue=createRepositoryQueue(async request=>{
  sequence.push(request.id);
  if(request.id===1)await writeGate;
  return request.id;
 },reply=>{
  if(reply.id===1)throw Error('Reply channel closed');
  replies.push(reply);
 });
 const first=enqueue({id:1,op:'queueMessage',args:[{id:'x',account:'a',conversation:'b',ciphertext:'ab',created:1}]});
 const second=enqueue({id:2,op:'prepare',args:[]});
 await Promise.resolve();
 assert.deepEqual(sequence,[1]);
 finishWrite();
 await Promise.all([first,second]);
 assert.deepEqual(sequence,[1,2]);
 assert.deepEqual(replies,[{id:2,ok:true,value:2}]);
});

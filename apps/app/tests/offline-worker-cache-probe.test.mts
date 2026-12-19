import assert from 'node:assert/strict';
import {test,type TestContext} from 'node:test';
import {installWorkerCacheProbe,readActiveWorkerCache} from '../scripts/fixtures/worker-cache-probe.mjs';
function replaceGlobal(name:string,value:unknown){
 const previous=Object.getOwnPropertyDescriptor(globalThis,name);
 Object.defineProperty(globalThis,name,{value,configurable:true});
 return ()=>previous?Object.defineProperty(globalThis,name,previous):Reflect.deleteProperty(globalThis,name);
}
function fixture(t:TestContext){
 let workerMessage:(event:any)=>void;
 let audit:Promise<void>|undefined;
 const serviceWorker=Object.assign(new EventTarget(),{controller:null as any});
 const cacheKeys=new Map([['schoolday-shell-fixture',[{url:'http://127.0.0.1/schoolday/'}]]]);
 t.after(replaceGlobal('self',{addEventListener(type:string,listener:typeof workerMessage){assert.equal(type,'message');workerMessage=listener}}));
 t.after(replaceGlobal('navigator',{serviceWorker}));
 t.after(replaceGlobal('caches',{keys:async()=>[...cacheKeys.keys()],open:async(key:string)=>({keys:async()=>cacheKeys.get(key)})}));
 const controller={state:'activated',postMessage(data:unknown,ports:MessagePort[]){workerMessage({data,ports,waitUntil(promise:Promise<void>){audit=promise}})}};
 serviceWorker.controller=controller;
 installWorkerCacheProbe();
 return {controller,serviceWorker,settled:()=>audit};
}
test('offline worker returns the exact cached shell over a dedicated reply port',async t=>{
 const f=fixture(t);
 assert.deepEqual(await readActiveWorkerCache(f.controller),[{key:'schoolday-shell-fixture',urls:['http://127.0.0.1/schoolday/']}]);
 await f.settled();
});
test('offline worker rejects a controller swap during the audit',async t=>{
 const f=fixture(t);
 const result=readActiveWorkerCache(f.controller);
 f.serviceWorker.controller=null;
 f.serviceWorker.dispatchEvent(new Event('controllerchange'));
 await assert.rejects(result,/changed during/);
 await f.settled();
});
test('offline worker rejects malformed snapshots on the reply port',async t=>{
 const f=fixture(t);
 f.controller.postMessage=(_data,ports)=>{ports[0].postMessage({snapshot:[{key:'schoolday-shell-fixture',urls:[{}]}]});ports[0].close()};
 await assert.rejects(readActiveWorkerCache(f.controller),/Invalid worker cache audit/);
});
test('offline worker propagates worker cache read failures',async t=>{
 const f=fixture(t);
 (globalThis.caches as any).keys=async()=>{throw Error('Synthetic storage error')};
 await assert.rejects(readActiveWorkerCache(f.controller),/could not enumerate/);
 await f.settled();
});

test('offline worker rejects a valid reply if the controller silently changed',async t=>{
 const f=fixture(t);
 const remove=t.mock.method(f.serviceWorker,'removeEventListener');
 let reply:MessagePort|undefined;
 f.controller.postMessage=(_data,ports)=>{reply=ports[0]};
 const pending=readActiveWorkerCache(f.controller);
 f.serviceWorker.controller=null;
 assert.ok(reply);
 reply.postMessage({snapshot:[]});
 reply.close();
 await assert.rejects(pending,/changed during/);
 assert.equal(remove.mock.calls.filter(call=>call.arguments[0]==='controllerchange').length,1);
});

test('offline worker times out and releases its listener when a reply never arrives',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=fixture(t);
 const remove=t.mock.method(f.serviceWorker,'removeEventListener');
 f.controller.postMessage=(_data,ports)=>{ports[0].close()};
 const rejected=assert.rejects(readActiveWorkerCache(f.controller),/did not answer/);
 t.mock.timers.tick(5000);
 await rejected;
 assert.equal(remove.mock.calls.filter(call=>call.arguments[0]==='controllerchange').length,1);
});

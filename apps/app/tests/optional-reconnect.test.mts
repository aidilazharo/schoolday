import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {listenForOptionalReconnect,requestOptionalReconnect} from '../src/optionalReconnect.ts';

const tag='schoolday-reconnect-v1';
const controller={scriptURL:'https://fixture.invalid/schoolday/sw.js'};
function container(initial=controller){
 let registrations=0,getTagsCalls=0;
 const registered=new Set<string>();
 const events=new EventTarget();
 const worker={
  controller:initial,
  getRegistration:async()=>({
   active:controller,
   sync:{
    getTags:async()=>{getTagsCalls++;return [...registered];},
    register:async(name:string)=>{registrations++;registered.add(name);},
   },
  }),
  addEventListener:events.addEventListener.bind(events),
  removeEventListener:events.removeEventListener.bind(events),
 };
 return {worker,registered,counts:()=>[registrations,getTagsCalls],emit:(source:unknown,data:unknown)=>{
  const event=new Event('message');
  Object.defineProperties(event,{source:{value:source},data:{value:data}});
  events.dispatchEvent(event);
 }};
}

test('a supported ready worker uses one fixed tag, coalesced and not re-registered while pending',async()=>{
 const {worker,registered,counts}=container();
 const results=await Promise.all([requestOptionalReconnect(worker),requestOptionalReconnect(worker),requestOptionalReconnect(worker)]);
 assert.equal(results[0],'registered');
 assert.ok(results.every(r=>r==='registered'||r==='already-registered'));
 assert.deepEqual([...registered],[tag]);
 assert.equal(await requestOptionalReconnect(worker),'already-registered');
 assert.equal(counts()[0],1);
});

test('unsupported and denied optional API results leave ordinary retry available',async()=>{
 const {worker}=container();
 assert.equal(await requestOptionalReconnect({...worker,controller:null}),'unavailable');
 assert.equal(await requestOptionalReconnect({...worker,getRegistration:async()=>({active:controller})}),'unavailable');
 const denied={...worker,getRegistration:async()=>({active:controller,sync:{getTags:async()=>[],register:async()=>{throw Error('Denied');}}})};
 assert.equal(await requestOptionalReconnect(denied),'failed');
 assert.equal(await requestOptionalReconnect(denied),'failed','an optional API failure must not retain an in-flight guard');
 assert.equal(await requestOptionalReconnect({...worker,getRegistration:async()=>undefined}),'unavailable');
});

test('a worker change during lookup or tag enumeration cannot register the old worker',async()=>{
 for(const phase of ['lookup','enumeration']){
  const {worker,counts}=container();
  const captured=await worker.getRegistration();
  let arrived!:()=>void,finish!:()=>void;
  const waiting=new Promise<void>(resolve=>{arrived=resolve;});
  const gate=new Promise<void>(resolve=>{finish=resolve;});
  worker.getRegistration=async()=>{
   if(phase==='lookup'){arrived();await gate;return captured;}
   return {...captured,sync:{...captured.sync,getTags:async()=>{arrived();await gate;return [];}}};
  };
  const pending=requestOptionalReconnect(worker);
  await waiting;
  worker.controller={scriptURL:'https://fixture.invalid/schoolday/new-sw.js'};
  finish();
  assert.equal(await pending,'unavailable');
  assert.equal(counts()[0],0);
 }
});

test('only current controller and exact inert message can wake, and cleanup stops callbacks',()=>{
 const {worker,emit}=container();
 let wakes=0;
 const dispose=listenForOptionalReconnect(()=>{wakes++;},worker);
 emit(controller,{type:'unrelated'});
 emit({scriptURL:controller.scriptURL},{type:tag});
 emit(controller,{type:tag,extra:'unexpected'});
 assert.equal(wakes,0);
 emit(controller,{type:tag});
 assert.equal(wakes,1);
 const replacement={scriptURL:'https://fixture.invalid/schoolday/new-sw.js'};
 worker.controller=replacement;
 emit(controller,{type:tag});
 assert.equal(wakes,1);
 emit(replacement,{type:tag});
 assert.equal(wakes,2);
 dispose();
 emit(replacement,{type:tag});
 assert.equal(wakes,2);
});

test('worker emits the fixed payload to its controlled same-app windows only; no client and unknown tags are safe',async()=>{
 const src=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');
 const callbacks=new Map(),notified:any[]=[],matchOptions:any[]=[];
 let clients=[
  {type:'window',url:'https://fixture.invalid/schoolday/',postMessage:(data:unknown)=>notified.push(['root',data])},
  {type:'window',url:'https://fixture.invalid/schoolday/class',postMessage:(data:unknown)=>notified.push(['child',data])},
  {type:'window',url:'https://fixture.invalid/other/',postMessage:(data:unknown)=>notified.push(['other',data])},
  {type:'window',url:'https://external.invalid/schoolday/',postMessage:(data:unknown)=>notified.push(['external',data])},
 ];
 vm.runInNewContext(src,{URL,self:{
  location:{href:'https://fixture.invalid/schoolday/sw.js'},
  addEventListener:(name:string,listener:unknown)=>callbacks.set(name,listener),
  clients:{matchAll:async(opts:unknown)=>{matchOptions.push(JSON.parse(JSON.stringify(opts)));return clients;}},
 },fetch:()=>assert.fail('sync must not use network')});
 const dispatch=async(name:string)=>{
  const pending:Promise<unknown>[]=[];
  callbacks.get('sync')({tag:name,waitUntil(p:Promise<unknown>){pending.push(p);}});
  await Promise.all(pending);
 };
 await dispatch('unrelated-tag');
 assert.deepEqual(matchOptions,[]);
 await dispatch(tag);
 assert.deepEqual(matchOptions,[{type:'window',includeUncontrolled:false}]);
 assert.deepEqual(JSON.parse(JSON.stringify(notified)),[['root',{type:tag}],['child',{type:tag}]]);
 clients=[];
 await dispatch(tag);
 assert.equal(notified.length,2);
});

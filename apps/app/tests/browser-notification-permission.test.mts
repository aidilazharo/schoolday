import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {test} from 'node:test';
import {observeBrowserNotificationPermission,observeBrowserPermission} from '../src/browser-notification-permission.ts';

test('reads notification settings and listens only until cleanup',async()=>{
 const source=new EventTarget();
 let reads=0, updates=0;
 const stop=observeBrowserNotificationPermission({query:async options=>{
  assert.deepEqual(options,{name:'notifications'});reads++;
  return source as PermissionStatus;
 }},()=>{updates++});
 await setImmediate();
 assert.equal(reads,1);
 assert.equal(updates,1,'catch any change made before the listener was installed');
 source.dispatchEvent(new Event('change'));
 assert.equal(updates,2);
 stop();
 source.dispatchEvent(new Event('change'));
 assert.equal(updates,2);
});

test('unmount while browser permission lookup is pending leaves no listener',async()=>{
 const status=Object.assign(new EventTarget(),{added:0});
 const original=status.addEventListener.bind(status);
 status.addEventListener=(...args)=>{status.added++;original(...args)};
 let resolve!:(value:PermissionStatus)=>void;
 const deferred=new Promise<PermissionStatus>(done=>{resolve=done});
 const stop=observeBrowserNotificationPermission({query:()=>deferred},()=>assert.fail('update after unmount'));
 stop();
 resolve(status as unknown as PermissionStatus);
 await setImmediate();
 assert.equal(status.added,0);
});

test('unavailable or unsupported permission descriptor leaves fallback alone',async()=>{
 let updates=0;
 const update=()=>{updates++};
 const stops=[
  observeBrowserNotificationPermission(undefined,update),
  observeBrowserNotificationPermission({query:async()=>{throw new TypeError('Unsupported')}},update),
  observeBrowserNotificationPermission({query:()=>{throw new Error('Unavailable')}},update),
 ];
 await setImmediate();
 stops.forEach(stop=>stop());
 assert.equal(updates,0);
});


test('camera observer updates only the camera state and reports an unsupported descriptor',async()=>{
 const status=Object.assign(new EventTarget(),{state:'prompt'});
 const states:string[]=[];
 const stop=observeBrowserPermission({query:async descriptor=>{
  assert.deepEqual(descriptor,{name:'camera'});
  return status as unknown as PermissionStatus;
 }},'camera',state=>states.push(state));
 await setImmediate();
 status.state='denied';status.dispatchEvent(new Event('change'));
 stop();
 status.state='granted';status.dispatchEvent(new Event('change'));
 const fail=observeBrowserPermission({query:async()=>{throw Error('Unsupported')}},'camera',
  ()=>assert.fail('unreported state must not be asserted'),()=>states.push('unreported'));
 await setImmediate();
 fail();
 assert.deepEqual(states,['prompt','denied','unreported']);
});

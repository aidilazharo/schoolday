import test from 'node:test';
import assert from 'node:assert/strict';
import {formatStorageBytes,readBrowserStorage,requestBrowserPersistence} from '../src/browserStorage.ts';

test('reading quota and persistence never calls the browser persistence request',async()=>{
 let requests=0;
 const storage={estimate:async()=>({usage:0,quota:4194304}),persisted:async()=>false,persist:async()=>{requests++;return true}};
 assert.deepEqual(await readBrowserStorage(storage),{estimate:{usage:0,quota:4194304},persistence:'best-effort',canRequest:true});
 assert.equal(requests,0);
 assert.equal(formatStorageBytes(0),'0 B');
 assert.equal(formatStorageBytes(4194304),'4 MiB');
});

test('read failures and malformed estimates do not imply zero usage or non-persistence',async()=>{
 const rejected=async()=>{throw Error('Unavailable')};
 assert.deepEqual(await readBrowserStorage({estimate:async()=>({usage:NaN,quota:2048}),persisted:rejected}),
  {estimate:{usage:null,quota:2048},persistence:'unknown',canRequest:false});
 assert.deepEqual(await readBrowserStorage({estimate:rejected,persisted:async()=>true}),
  {estimate:{usage:null,quota:null},persistence:'enabled',canRequest:false});
});

test('permission results distinguish granted, denied, unavailable and unexpected failure',async()=>{
 assert.equal(await requestBrowserPersistence({}), 'unavailable');
 assert.equal(await requestBrowserPersistence({persist:async()=>true}), 'enabled');
 assert.equal(await requestBrowserPersistence({persist:async()=>false}), 'denied');
 assert.equal(await requestBrowserPersistence({persist:async()=>{throw Error('Storage API failed')}}), 'failed');
});


test('stalled quota or persistence reads do not erase the other result',async()=>{
 let finishEstimate!:(estimate:StorageEstimate)=>void;
 const badEstimate=new Promise<StorageEstimate>(resolve=>{finishEstimate=resolve});
 const unknownQuota=await readBrowserStorage({estimate:()=>badEstimate,persisted:async()=>true},1);
 assert.deepEqual(unknownQuota,{estimate:{usage:null,quota:null},persistence:'enabled',canRequest:false});
 finishEstimate({usage:1024,quota:2048});
 assert.deepEqual(unknownQuota.estimate,{usage:null,quota:null});
 const unknownPersistence=await readBrowserStorage({
  estimate:async()=>({usage:0,quota:2048}),persisted:()=>new Promise(()=>{}),
 },1);
 assert.deepEqual(unknownPersistence,{estimate:{usage:0,quota:2048},persistence:'unknown',canRequest:false});
});

test('an inaccessible persist property does not break storage readings',async()=>{
 const storage={estimate:async()=>({usage:0}),get persist():StorageManager['persist']{throw Error('Unavailable')}};
 assert.deepEqual(await readBrowserStorage(storage),{estimate:{usage:0,quota:null},persistence:'unknown',canRequest:false});
 assert.equal(await requestBrowserPersistence(storage),'failed');
});

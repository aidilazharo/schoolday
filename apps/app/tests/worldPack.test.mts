import test from 'node:test';
import assert from 'node:assert/strict';
import {bundledPack,installPack,maxPackBytes,openPack,packKey} from '../src/worldPack.ts';

test('one bounded slot reopens the approved deterministic GLB court',()=>{
 const slots=new Map<string,string>();
 const storage={setItem:(k:string,v:string)=>slots.set(k,v)};
 for(let i=0;i<2;i++)assert.deepEqual(installPack(storage,bundledPack),[1,6,7,2]);
 assert.equal(slots.size,1);
 assert.ok(Buffer.byteLength(bundledPack)<=maxPackBytes);
 assert.deepEqual(openPack(slots.get(packKey)!),[1,6,7,2]);
 assert.equal(openPack(null),null);
 assert.throws(()=>installPack({setItem(){throw Error('quota')}},bundledPack),/quota/);
});

test('reject unapproved JSON and binary changes before touching storage',()=>{
 const {manifest,glb}=JSON.parse(bundledPack);
 let writes=0;
 const bytes=Buffer.from(glb,'base64');
 for(const raw of ['',bundledPack+' ', 'x'.repeat(maxPackBytes+1),
  bundledPack.replace('court-drill','other'),JSON.stringify({manifest,glb,script:'alert()'}),
  ...[0,4,8,12,16,20,bytes.length-1].map(i=>{
   const copy=Buffer.from(bytes);copy[i]^=1;
   return JSON.stringify({manifest,glb:copy.toString('base64')});
  }),JSON.stringify({manifest,glb:Buffer.concat([bytes,Buffer.from('https://example.invalid')]).toString('base64')})]){
  assert.equal(openPack(raw),null);
  assert.throws(()=>installPack({setItem(){writes++}},raw));
 }
 assert.equal(writes,0);
});

test('first-party file and offline packages share the same pinned route and single quota',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {reversePack}=await import('../src/worldPack.ts');
 const bytes=await readFile(new URL('../public/return-pass-v1.json',import.meta.url));
 assert.ok(bytes.length<=maxPackBytes);
 assert.equal(bytes.toString(),reversePack);
 let slot=bundledPack;
 const store={setItem(key:string,value:string){assert.equal(key,packKey);slot=value}};
 for(const bad of [reversePack+' ',reversePack.replace('3,2,1,0','0,1,2,3'),reversePack.slice(0,-2)]){
  assert.throws(()=>installPack(store,bad));
  assert.equal(slot,bundledPack);
 }
 assert.deepEqual(installPack(store,reversePack),[2,7,6,1]);
 assert.deepEqual(openPack(slot),[2,7,6,1]);
 assert.deepEqual(installPack(store,bundledPack),[1,6,7,2]);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadWorldAvatar,saveWorldAvatar,worldAvatarPresets,worldAvatarSaveKey} from '../src/worldAvatarPresets.ts';

test('stores each fixed local palette by ID only and leaves unrelated storage untouched',()=>{
 const values=new Map<string,string>([['schoolday.world.lab.practice.v1','{"version":1,"reached":1}']]);
 const storage=()=>({
  getItem:(key:string)=>values.get(key)??null,
  setItem:(key:string,value:string)=>{values.set(key,value)},
 });
 assert.deepEqual(loadWorldAvatar(storage),{kind:'missing'});
 assert.deepEqual(Object.keys(worldAvatarPresets).sort(),['blue','teal','violet']);
 for(const choice of ['blue','teal','violet'] as const){
  assert.equal(saveWorldAvatar(storage,choice),'saved');
  assert.deepEqual(JSON.parse(values.get(worldAvatarSaveKey)!),{version:1,preset:choice});
  assert.deepEqual(loadWorldAvatar(storage),{kind:'found',preset:choice});
 }
 assert.equal(values.get('schoolday.world.lab.practice.v1'),'{"version":1,"reached":1}');
});

test('rejects unknown, oversized and custom palette records without changing storage',()=>{
 for(const value of ['[]','null','invalid','{"version":2,"preset":"blue"}',
  '{"version":1,"preset":"constructor"}','{"version":1,"preset":"ultraviolet"}',
  '{"version":1,"preset":"blue","rgb":[1,0,0]}',' '.repeat(65),
 ]){
  const storage=()=>({
   getItem:(key:string)=>{assert.equal(key,worldAvatarSaveKey);return value},
   setItem:()=>{assert.fail('Invalid data cannot write a preset')},
  });
  assert.deepEqual(loadWorldAvatar(storage),{kind:'invalid'},value);
  assert.equal(saveWorldAvatar(storage,'ultraviolet' as 'blue'),'invalid');
 }
});

test('reports denied storage without throwing or claiming persistence',()=>{
 const denied=()=>{throw Error('Synthetic storage denial')};
 assert.deepEqual(loadWorldAvatar(denied),{kind:'unavailable'});
 assert.equal(saveWorldAvatar(denied,'blue'),'unavailable');
 const unavailable=()=>({getItem:denied,setItem:denied});
 assert.deepEqual(loadWorldAvatar(unavailable),{kind:'unavailable'});
 assert.equal(saveWorldAvatar(unavailable,'violet'),'unavailable');
});

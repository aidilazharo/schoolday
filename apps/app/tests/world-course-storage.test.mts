import test from 'node:test';
import assert from 'node:assert/strict';
import {courseCheckpoints} from '../src/worldCourse.ts';
import {forgetPractice,loadPractice,practiceSaveKey,savePractice} from '../src/worldCourseStorage.ts';

function fakeStorage(){
 const values=new Map<string,string>();
 return {
  values,
  storage:{getItem:(key:string)=>values.get(key)??null,
   setItem:(key:string,value:string)=>void values.set(key,value),
   removeItem:(key:string)=>void values.delete(key)},
 };
}

test('saves only a version and reached ordinal; reopening reconstructs a canonical spawn',()=>{
 const {values,storage}=fakeStorage();
 assert.deepEqual(loadPractice(()=>storage),{kind:'missing'});
 assert.equal(savePractice(()=>storage,2),'saved');
 assert.deepEqual([...values],[[practiceSaveKey,'{"version":1,"reached":2}']]);
 assert.deepEqual(loadPractice(()=>({...storage})),{
  kind:'found',course:{position:courseCheckpoints[1],reached:2,blocked:false},
 });
});

test('parses no malformed, oversized, future-version or coordinate-bearing record',()=>{
 const {values,storage}=fakeStorage();
 for(const value of [
  '', 'null','[]','{bad-json','{'.repeat(65),
  '{"version":2,"reached":1}', '{"version":1,"reached":"1"}',
  '{"version":1,"reached":0}', '{"version":1,"reached":4}',
  '{"version":1,"reached":1.5}', '{"version":1,"reached":1,"position":{}}',
 ]){
  values.set(practiceSaveKey,value);
  assert.deepEqual(loadPractice(()=>storage),{kind:'invalid'},value);
  assert.equal(values.get(practiceSaveKey),value);
 }
});

test('unavailable storage cannot overwrite an earlier save; forget touches only the lab key',()=>{
 const {values,storage}=fakeStorage();
 storage.setItem('other-key','untouched');
 assert.equal(savePractice(()=>storage,1),'saved');
 for(const invalid of [-1,0,1.5,4,NaN,Infinity])assert.equal(savePractice(()=>storage,invalid),'invalid');
 const unavailable=()=>{throw Error('disabled')};
 assert.deepEqual(loadPractice(unavailable),{kind:'unavailable'});
 assert.equal(savePractice(unavailable,1),'unavailable');
 assert.equal(forgetPractice(unavailable),false);
 const writeFail=()=>({...storage,setItem(){throw Error('quota')}});
 assert.equal(savePractice(writeFail,2),'unavailable');
 assert.equal(values.get(practiceSaveKey),'{"version":1,"reached":1}');
 assert.equal(forgetPractice(()=>storage),true);
 assert.deepEqual([...values],[['other-key','untouched']]);
});

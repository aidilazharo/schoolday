import test from 'node:test';
import assert from 'node:assert/strict';
import {subgroupInput,subgroupRoute} from '../src/subgroups.mjs';
test('only valid categories and bounded names are accepted',()=>{assert.deepEqual(subgroupInput({name:' Class A ',kind:'class'}),{name:'Class A',kind:'class'});for(const b of [{name:'A',kind:'class'},{name:'Group',kind:'wall'},{name:'A\nB',kind:'class'}])assert.equal(subgroupInput(b),null)});
test('nonmembers cannot discover sub-groups',async()=>{await assert.rejects(subgroupRoute({req:{method:'GET'},path:'/v1/rooms/community-'+'a'.repeat(64)+'/subgroups',user:{id:'user'},one:async()=>null,fail:(status,message)=>{throw Object.assign(Error(message),{status})}}),{status:404})});

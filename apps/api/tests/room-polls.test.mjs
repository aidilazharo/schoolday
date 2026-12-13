import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePoll,validChoices,roomPollRoute} from '../src/room-polls.mjs';
const b={id:'12345678-1234-1234-1234-123456789abc',question:'Lunch?',options:['Rice','Noodles'],multiple:false};
test('poll validates question, distinct options and closing time',()=>{assert.ok(normalizePoll(b,100));for(const patch of [{options:['A','a']},{options:['A']},{ends:99},{multiple:'true'},{id:'bad'}])assert.equal(normalizePoll({...b,...patch},100),null)});
test('votes are bounded, unique and respect single answer',()=>{assert.equal(validChoices([0],b),true);assert.equal(validChoices([],b),true);for(const v of [[0,1],[0,0],[2],['0'],null])assert.equal(validChoices(v,b),false);assert.equal(validChoices([0,1],{...b,multiple:true}),true)});
test('poll access denies missing membership before reading votes',async()=>{let calls=0;await assert.rejects(roomPollRoute({req:{method:'GET'},path:'/v1/rooms/room/polls',user:{id:'u'},one:async()=>++calls===1?{ready:true}:null,clock:()=>100,fail:(status,message)=>{throw Object.assign(Error(message),{status})}}),{status:404});assert.equal(calls,2)});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readMenuCounts,menuCountLabel} from '../src/menuNotificationCounts.ts';
test('only current-account safe integer menu counts are displayed',()=>{
 assert.deepEqual(readMenuCounts({accountId:'a',counts:{Chats:3,Games:0,Calls:1,Friends:2,Other:77}},'a'),{Chats:3,Games:0,Calls:1,Friends:2});
 assert.deepEqual(readMenuCounts({accountId:'b',counts:{Chats:9}},'a'),{});
 for(const counts of [null,[],{Chats:-1,Games:'3',Calls:1.5,Friends:Infinity}])assert.deepEqual(readMenuCounts({accountId:'a',counts},'a'),{});
 assert.equal(menuCountLabel(0),'');assert.equal(menuCountLabel(undefined),'');assert.equal(menuCountLabel(3),'3');assert.equal(menuCountLabel(101),'99+');
});

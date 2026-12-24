import test from 'node:test';
import assert from 'node:assert/strict';
import {replayRelay} from '../src/campusRelay.ts';

test('relay replay derives race outcomes and rejects invalid or post-finish input',()=>{
 assert.equal(replayRelay('1020')?.result,'You win');
 assert.equal(replayRelay('102102')?.result,'Tie');
 assert.equal(replayRelay('000000')?.result,'Pace team wins');
 for(const data of [null,'10200','0000000','1\n',' 1','3','{"win":true}'])assert.equal(replayRelay(data),null);
});

test('every legal relay route has one sprint lane per turn and ends within six moves',()=>{
 function visit(path:string){
  const state=replayRelay(path)!;
  if(state.result){
   assert.equal(state.next,null);
   assert.ok(path.length<=6);
   return;
  }
  assert.ok(state.next);
  assert.equal(state.next.lanes.filter(n=>n===state.next!.answer).length,1);
  for(const i of [0,1,2])visit(path+i);
 }
 visit('');
});

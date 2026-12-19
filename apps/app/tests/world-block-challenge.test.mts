import assert from 'node:assert/strict';
import test from 'node:test';
import {
  challenge,startChallenge,applyMove,encodeCheckpoint,restoreCheckpoint,
} from '../scripts/fixtures/world-blocks/blockChallenge.mjs';

const {id,quota,size,target}=challenge;
const action=(type,row,col)=>({type,row,col});
const at=(type,{row,col})=>action(type,row,col);
const record=cells=>JSON.stringify({version:1,challengeId:id,cells});
function build(cells,initial=startChallenge()){
 return cells.reduce((state,cell)=>applyMove(state,at('place',cell)),initial);
}

test('this local catalogue contains one fixed bounded challenge',()=>{
 assert.equal(id,'fixture-block-bridge');
 assert.equal(size,4);
 assert.equal(quota,4);
 assert.equal(target.length,4);
 assert.ok(target.every(({row,col})=>Number.isInteger(row)&&row>=0&&row<size&&Number.isInteger(col)&&col>=0&&col<size));
 assert.equal(new Set(target.map(({row,col})=>row+':'+col)).size,4);
 assert.ok(Object.isFrozen(challenge)&&Object.isFrozen(target)&&target.every(Object.isFrozen));
 const one=startChallenge(),two=startChallenge();
 assert.deepEqual(one,{cells:[],complete:false});
 assert.notEqual(one,two);
 assert.notEqual(one.cells,two.cells);
});

test('building the target in any order is deterministic and removing a block undoes completion',()=>{
 const start=startChallenge();
 const ascending=build(target,start),descending=build([...target].reverse(),start);
 assert.deepEqual(ascending,{cells:target,complete:true});
 assert.deepEqual(ascending,descending);
 assert.equal(encodeCheckpoint(ascending),encodeCheckpoint(descending));
 assert.deepEqual(start,{cells:[],complete:false});
 const undone=applyMove(ascending,at('remove',target[1]));
 assert.deepEqual(undone.cells,[target[0],target[2],target[3]]);
 assert.equal(undone.complete,false);
 assert.deepEqual(applyMove(undone,at('place',target[1])),ascending);
});

test('the quota never allows an extra block; merely reaching it is not completing the target',()=>{
 const wrong={row:3,col:3};
 const full=build([wrong,...target.slice(1)]);
 assert.equal(full.cells.length,4);
 assert.equal(full.complete,false);
 assert.equal(applyMove(full,at('place',target[0])),full);
 assert.equal(applyMove(full,at('place',wrong)),full);
 assert.equal(applyMove(full,at('remove',target[0])),full);
 const repaired=applyMove(applyMove(full,at('remove',wrong)),at('place',target[0]));
 assert.deepEqual(repaired,{cells:target,complete:true});
});

test('unexpected operations and invalid board positions cannot change the current board',()=>{
 const state=build([target[0]]);
 for(const move of [null,{},action('reset',0,0),action('place',-1,0),action('place',0,4),
  action('place',1.1,1),action('place',NaN,1),action('place','1',1),action('place',true,1),
  action('remove',100,100),{...action('place',2,2),extra:true}]){
  assert.equal(applyMove(state,move),state);
 }
 assert.deepEqual(state,{cells:[target[0]],complete:false});
});

test('checkpoint round trip uses a fixed version, creates independent cells and recomputes completion',()=>{
 const part=build([target[1],target[0]]);
 const full=build(target);
 assert.deepEqual(restoreCheckpoint(record([])),startChallenge());
 assert.deepEqual(JSON.parse(encodeCheckpoint(full)),{version:1,challengeId:id,cells:target});
 assert.deepEqual(restoreCheckpoint(encodeCheckpoint(part)),part);
 const resumed=restoreCheckpoint(encodeCheckpoint(full));
 assert.deepEqual(resumed,full);
 assert.notEqual(resumed.cells,full.cells);
 assert.notEqual(resumed.cells[0],full.cells[0]);
 assert.equal(restoreCheckpoint(record([target[0]])).complete,false);
});

test('checkpoint rejects malformed, foreign, excessive and manually asserted progress',()=>{
 const bad=[null,{},'not JSON','[]',' '.repeat(4097)+record([]),
  JSON.stringify({version:2,challengeId:id,cells:[]}),
  JSON.stringify({version:1,challengeId:'foreign',cells:[]}),
  JSON.stringify({version:1,challengeId:id,cells:[],complete:true}),
  record([{row:0,col:4}]),record([{row:0,col:0,extra:true}]),
  record([{row:0,col:0},{row:0,col:0}]),
  record([...target,{row:3,col:3}]),record([{row:1.2,col:0}])];
 for(const value of bad)assert.equal(restoreCheckpoint(value),null);
 assert.equal(encodeCheckpoint({cells:[{row:-1,col:0}],complete:false}),null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {rankingView} from '../src/leaderboard.mjs';
test('automatic rank views do not expose identity or institutions',()=>{
 const row={id:'private-user',name:'Private Name',institutions:['Private school'],points:'101',rank:'1'};
 const a=rankingView(row,'other','session-a'),b=rankingView(row,'other','session-b');
 assert.equal(a.fullName,'Member 1');assert.equal(a.points,101);assert.deepEqual(a.institutions,[]);
 assert.notEqual(a.id,row.id);assert.notEqual(a.id,b.id);
 assert.equal(rankingView(row,'private-user','session-a').fullName,'You');
 assert.deepEqual(rankingView(row,'other','session-a'),a);
});

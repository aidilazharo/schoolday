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

test('public names require verified adult and explicit consent, with no private attributes',()=>{const r={id:'private-user',name:'Example Person',email:'fixture@example.invalid',name_consent:true,points:100,rank:1};const allowed=new Set([r.email]);const v=rankingView(r,'other','session',allowed);assert.equal(v.fullName,'EXAMPLE PERSON');assert.equal(v.publicProfile,true);assert.equal(v.email,undefined);assert.deepEqual(v.institutions,[]);assert.equal(rankingView({...r,name_consent:false},'other','session',allowed).fullName,'Member 1');assert.equal(rankingView(r,'other','session').fullName,'Member 1')});

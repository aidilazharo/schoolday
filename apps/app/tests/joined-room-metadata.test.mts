import test from 'node:test';
import assert from 'node:assert/strict';
import {applyJoinedRoomGrant,visibleJoinedRoomMetadata,knownJoinedRoomRevisions} from '../src/joinedRoomMetadata.ts';

const scope='a'.repeat(64),otherScope='b'.repeat(64);
const revision=(n:number)=>n.toString(16).padStart(64,'0');
const room=(id='community-fixture')=>({id,name:'Synthetic school',kind:'wall',institutionId:'fixture-school',institutionName:'Synthetic school',institutionKind:'school',logoKey:null});
const owner={base:'https://fixture.example.invalid',account:'fixture-account',sessionExpiry:900_000,instance:'tab-fixture'};
const floor={wall:200_000,mono:1000};
const received={wall:201_000,mono:2000};
const grant=(changes:Record<string,unknown>={})=>({schema:1,account:owner.account,scope,issuedAt:100_000,serverTime:100_100,expiresAt:175_000,
 order:[revision(1)],upserts:[{revision:revision(1),room:room()}],tombstones:[],...changes});
const accept=(v:unknown=grant(),prior:ReturnType<typeof applyJoinedRoomGrant>|null=null,start=floor,end=received)=>applyJoinedRoomGrant(owner,prior,v,start,end);

test('valid metadata grant retains only validated room fields and expires from request start',()=>{
 const a=accept();
 assert.equal(a.deadlineWall,275000);assert.equal(a.deadlineMono,76000);
 assert.deepEqual(knownJoinedRoomRevisions(owner,a,received),[revision(1)]);
 assert.deepEqual(visibleJoinedRoomMetadata(owner,a,{wall:274999,mono:75999}),[room()]);
 assert.deepEqual(visibleJoinedRoomMetadata(owner,a,{wall:275000,mono:76000}),[]);
 assert.deepEqual(visibleJoinedRoomMetadata(owner,a,{wall:274999,mono:76000}),[]);
 assert.deepEqual(visibleJoinedRoomMetadata(owner,a,{wall:275000,mono:75999}),[]);
 assert.deepEqual(visibleJoinedRoomMetadata({...owner,instance:'new-document'},a,received),[]);
 assert.deepEqual(knownJoinedRoomRevisions({...owner,account:'another'},a,received),[]);
 assert.deepEqual(visibleJoinedRoomMetadata({...owner,sessionExpiry:899999},a,received),[]);
});
test('delta complete manifest replaces changed rows, purges tombstones and never reuses earlier scope',()=>{
 const a=accept();
 const start={wall:210_000,mono:11000},end={wall:211_000,mono:12000};
 const b=accept(grant({issuedAt:110000,serverTime:110100,expiresAt:185000,
  order:[revision(1),revision(2)],upserts:[{revision:revision(2),room:room('subgroup-fixture')}]}),a,start,end);
 assert.deepEqual(visibleJoinedRoomMetadata(owner,b,end),[room(),room('subgroup-fixture')]);
 const c=accept(grant({issuedAt:120000,serverTime:120100,expiresAt:195000,
  order:[revision(2)],upserts:[],tombstones:[revision(1)]}),b,{wall:220000,mono:21000},{wall:221000,mono:22000});
 assert.deepEqual(visibleJoinedRoomMetadata(owner,c,{wall:221000,mono:22000}),[room('subgroup-fixture')]);
 const d=accept(grant({scope:otherScope,issuedAt:123000,serverTime:123100,expiresAt:198000,
  order:[revision(3)],upserts:[{revision:revision(3),room:room('subgroup-new')}],tombstones:[revision(2)]}),c,{wall:223000,mono:24000},{wall:224000,mono:25000});
 assert.deepEqual(visibleJoinedRoomMetadata(owner,d,{wall:224000,mono:25000}),[room('subgroup-new')]);
 assert.throws(()=>accept(grant({scope:otherScope,order:[revision(1)],upserts:[],tombstones:[]}),a,start,end));
});
test('reject extra private fields, malformed rows, unknown/missing/duplicate revisions, invalid tombstones and wrong account',()=>{
 const a=accept();
 const bad=[
  grant({account:'different'}),grant({schema:2}),grant({scope:'bad'}),grant({private:'hidden'}),
  grant({order:[revision(1),revision(1)]}),
  grant({order:[revision(2)],upserts:[]}),
  grant({order:[],upserts:[{revision:revision(1),room:room()}]}),
  grant({tombstones:[revision(4)]}),
  grant({upserts:[{revision:revision(1),room:{...room(),lastMessage:'private'}}]}),
  grant({upserts:[{revision:revision(1),room:{...room(),logoKey:'https://invalid.example/logo'}}]}),
  grant({upserts:[{revision:revision(1),room:{...room(),name:'control\u0000'}}]}),
  grant({order:[revision(1),revision(2)],upserts:[{revision:revision(1),room:room()},{revision:revision(2),room:room()}]}),
  grant({order:[revision(1)],upserts:[{revision:revision(1),room:room(),role:'administrator'}]}),
 ];
 for(const value of bad)assert.throws(()=>accept(value),JSON.stringify(value));
 assert.throws(()=>accept(grant({order:[],upserts:[],tombstones:[]}),a));
 assert.throws(()=>accept(grant({order:[revision(1)],upserts:[],tombstones:[revision(1)]}),a));
 assert.throws(()=>accept(grant({issuedAt:99999,serverTime:100100,expiresAt:174999,upserts:[]}),a));
});
test('reject timing anomalies, slow responses, overlapping requests and server expiry beyond 75 seconds',()=>{
 const a=accept();
 for(const x of [grant({expiresAt:175001}),grant({expiresAt:100100}),grant({serverTime:99999}),grant({issuedAt:NaN})])assert.throws(()=>accept(x));
 assert.throws(()=>accept(grant(),null,floor,{wall:275000,mono:76000}));
 assert.throws(()=>accept(grant(),null,floor,{wall:199999,mono:2000}));
 assert.throws(()=>accept(grant(),null,floor,{wall:300000,mono:2000}));
 assert.throws(()=>accept(grant(),a,{wall:200500,mono:1500},received));
 assert.throws(()=>accept(grant({upserts:[]}),a,{wall:210000,mono:11000},{wall:211000,mono:12000}),'a replayed grant may not renew expiry');
 assert.deepEqual(visibleJoinedRoomMetadata(owner,a,{wall:200999,mono:2001}),[]);
 assert.deepEqual(visibleJoinedRoomMetadata(owner,a,{wall:250000,mono:3000}),[]);
});

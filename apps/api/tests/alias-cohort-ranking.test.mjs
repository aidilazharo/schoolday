import assert from 'node:assert/strict';
import {test} from 'node:test';
import {projectAliasRanking} from '../experimental/alias-cohort-ranking.mjs';

const viewer='fixture-viewer',north='fixture-north',south='fixture-south';
const overall={kind:'overall'},cohort=institutionId=>({kind:'institution',institutionId});
const unavailable={status:'unavailable',rows:[]};
const member=(institutionId=north,revision=1)=>({active:true,institutionId,revision});
const row=(suffix,institutionId,points)=>({
 id:'fixture-learner-'+suffix,institutionId,points,
 displayName:'fictional-hidden-name',email:'placeholder@example.invalid',
 identityRef:'fictional-hidden-identity',profile:{picture:'fictional-hidden-image'},
});
const one=row('one',north,40),two=row('two',north,40),three=row('three',south,30),four=row('four',south,25);
const ranks=rows=>({status:'ok',rows});
const projection=(alias,rank,points)=>({alias,rank,points});
const run=({scope=cohort(north),readRows=async()=>[two,one],loadMembership=async()=>member(),...opts}={})=>
 projectAliasRanking({viewer,scope,readRows,loadMembership,...opts});

test('institution ranking projects only fixed aliases, ranked points and ties',async()=>{
 const scopes=[],members=[];
 const result=await run({
  readRows:async scope=>{scopes.push(scope);return [two,one];},
  loadMembership:async id=>{members.push(id);return member();},
 });
 assert.deepEqual(scopes,[cohort(north)]);
 assert.deepEqual(members,[viewer,viewer]);
 assert.deepEqual(result,ranks([projection('Learner One',1,40),projection('Learner Two',1,40)]));
 for(const token of ['fixture-north','fixture-learner','hidden','example.invalid','institutionId','profile'])
  assert.equal(JSON.stringify(result).includes(token),false);
 assert.deepEqual(Object.keys(result.rows[0]).sort(),['alias','points','rank']);
});

test('overall needs explicit scope and ties use stable competition ranking',async()=>{
 const forward=await run({scope:overall,readRows:async scope=>{
  assert.deepEqual(scope,overall);return [four,one,three,two];
 },loadMembership:async()=>{assert.fail('Overall must not use a cohort membership lookup');}});
 const reverse=await run({scope:overall,readRows:async()=>[two,three,one,four]});
 assert.deepEqual(forward,reverse);
 assert.deepEqual(forward,ranks([
  projection('Learner One',1,40),projection('Learner Two',1,40),
  projection('Learner Three',3,30),projection('Learner Four',4,25),
 ]));
});

test('invalid scope, viewer or missing membership deny access before reading rows',async()=>{
 let reads=0;
 const readRows=async()=>{reads++;return [one];};
 const cases=[
  {viewer:'fixture-other'}, {scope:cohort('fixture-unlisted')}, {scope:{kind:'institution'}},
  {scope:{kind:'overall',institutionId:north}},
  {loadMembership:async()=>null},
  {loadMembership:async()=>({...member(),active:false})},
  {loadMembership:async()=>member(south)},
  {loadMembership:async()=>member(north,NaN)},
  {loadMembership:async()=>{throw Error('fictional lookup unavailable');}},
 ];
 for(const opts of cases)assert.deepEqual(await run({readRows,...opts}),unavailable);
 assert.equal(reads,0);
});

test('an institution response with any other-cohort, repeated or malformed row is not used',async()=>{
 for(const rows of [[one,three],[one,one],[one,row('unlisted',north,200)],
  [one,{...two,points:-1}],[one,{...two,points:2.5}],[one,{...two,points:1000001}],
  [one,{...two,points:'40'}],[one,null],[one,two,three,four,one],null]){
  assert.deepEqual(await run({readRows:async()=>rows}),unavailable);
 }
 const scopes=[];
 const failed=await run({readRows:async scope=>{scopes.push(scope);throw Error('fictional reader unavailable');}});
 assert.deepEqual(failed,unavailable);
 assert.deepEqual(scopes,[cohort(north)],'Denied institution requests never retry as overall');
 assert.deepEqual(await run({scope:cohort(south),loadMembership:async()=>member(south),readRows:async()=>[three]}),
  ranks([projection('Learner Three',1,30)]));
});

test('a change to the membership snapshot during row loading discards all rows',async()=>{
 for(const transition of [
  mutable=>{mutable.active=false;},
  mutable=>{mutable.revision++;},
  mutable=>{mutable.institutionId=south;},
 ]){
  const mutable=member();
  let reached,release,lookups=0;
  const reading=new Promise(resolve=>{reached=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});
  const work=run({
   loadMembership:async()=>{lookups++;return mutable;},
   readRows:async()=>{reached();await gate;return [one,two];},
  });
  await reading;
  transition(mutable);
  release();
  assert.deepEqual(await work,unavailable);
  assert.equal(lookups,2);
 }
});

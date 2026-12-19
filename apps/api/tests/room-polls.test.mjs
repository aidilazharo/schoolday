import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePoll,validChoices,roomPollRoute,serializePoll,roomQuizBank} from '../src/room-polls.mjs';
const b={id:'12345678-1234-1234-1234-123456789abc',question:'Lunch?',options:['Rice','Noodles'],multiple:false};
test('poll validates question, distinct options and closing time',()=>{assert.ok(normalizePoll(b,100));for(const patch of [{options:['A','a']},{options:['A']},{ends:99},{multiple:'true'},{id:'bad'}])assert.equal(normalizePoll({...b,...patch},100),null)});
test('votes are bounded, unique and respect single answer',()=>{assert.equal(validChoices([0],b),true);assert.equal(validChoices([],b),true);for(const v of [[0,1],[0,0],[2],['0'],null])assert.equal(validChoices(v,b),false);assert.equal(validChoices([0,1],{...b,multiple:true}),true)});
test('poll access denies missing membership before reading votes',async()=>{let calls=0;await assert.rejects(roomPollRoute({req:{method:'GET'},path:'/v1/rooms/room/polls',user:{id:'u'},one:async()=>++calls===1?{ready:true}:null,clock:()=>100,fail:(status,message)=>{throw Object.assign(Error(message),{status})}}),{status:404});assert.equal(calls,2)});

test('old polls remain anonymous; named polls are explicit',()=>{assert.equal(normalizePoll(b,100).anonymous,true);assert.equal(normalizePoll({...b,anonymous:false},100).anonymous,false)});
test('quiz bank and custom questions validate and hide solutions until answered',()=>{const entry=roomQuizBank()[0];assert.ok(entry);assert.equal(entry.correctAnswer,undefined);const quiz=normalizePoll({id:b.id,kind:'quiz',bankId:entry.id},100);assert.ok(quiz);assert.equal(quiz.multiple,false);assert.ok(quiz.anonymous);assert.equal(normalizePoll({...b,kind:'quiz',correctChoice:99},100),null);const row={message_id:b.id,question:quiz.question,options:quiz.options,multiple:false,anonymous:true,ends:null,correct_choice:quiz.correct,explanation:quiz.explanation,mine:[],counts:{0:2},voters:{0:[{id:'private',name:'Private'}]},total_votes:2};const before=serializePoll(row,100);assert.equal(before.correctChoice,null);assert.deepEqual(before.counts,[0,0,0,0]);assert.deepEqual(before.voters,[[],[],[],[]]);const after=serializePoll({...row,mine:[quiz.correct]},100);assert.equal(after.correctChoice,quiz.correct);assert.equal(after.totalVotes,2)});
test('only named polls expose voter previews and distinct voter total',()=>{const row={message_id:b.id,question:b.question,options:b.options,multiple:true,ends:null,correct_choice:null,anonymous:false,counts:{0:2,1:1},mine:[0,1],voters:{0:[{id:'a',name:'A'}]},total_votes:2};assert.equal(serializePoll(row,100).totalVotes,2);assert.equal(serializePoll(row,100).voters[0][0].name,'A');assert.deepEqual(serializePoll({...row,anonymous:true},100).voters,[[],[]])});

function timedPollFixture({old=null,initialNow=100,lockedNow=initialNow}={}){
 const writes=[],locks=[];
 let now=initialNow;
 const db={query:async(sql,args)=>{
  if(sql.startsWith('SELECT pg_advisory_xact_lock')){
   locks.push(args);now=lockedNow;return {rows:[]};
  }
  if(sql.startsWith("SELECT to_regclass('notifications')"))return {rows:[{ready:true}]};
  if(sql.startsWith('INSERT INTO institution_room_messages')||sql.startsWith('INSERT INTO room_polls')||sql.includes('INSERT INTO notifications')){
   writes.push({sql,args});return {rowCount:1,rows:[]};
  }
  throw Error('Unexpected fixture query');
 }};
 async function post(input){
  let reply;
  await roomPollRoute({
   req:{method:'POST'},path:'/v1/rooms/synthetic-room/polls',user:{id:'synthetic-author'},pool:{},
   transaction:callback=>callback(db),rate:async()=>{},body:async()=>input,clock:()=>now,
   one:async(_connection,sql)=>{
    if(sql.includes('information_schema.columns'))return {ready:true};
    if(sql.startsWith('SELECT m.can_post'))return {can_post:true};
    if(sql.startsWith('SELECT x.room_id,x.sender_id'))return old;
    throw Error('Unexpected fixture read');
   },
   send:(_res,status,body)=>{reply={status,body}},
   fail:(status,message)=>{throw Object.assign(Error(message),{status})},
  });
  return reply;
 }
 return {post,writes,locks};
}

test('a timed poll replay acknowledges the saved poll after close without any new writes',async()=>{
 const input={...b,ends:150};
 const old={room_id:'synthetic-room',sender_id:'synthetic-author',question:b.question,options:b.options,
  multiple:false,ends:'150',anonymous:true,correct_choice:null,explanation:null};
 const fixture=timedPollFixture({old,initialNow:160});
 assert.deepEqual(await fixture.post(input),{status:200,body:{ok:true}});
 assert.deepEqual(fixture.writes,[]);
 assert.deepEqual(fixture.locks,[['poll:'+b.id]]);
 await assert.rejects(fixture.post({...input,question:'Different question'}),{status:409});
 assert.deepEqual(fixture.writes,[]);
});

test('the new poll closing time is checked after lock acquisition',async()=>{
 const input={...b,ends:150};
 const closed=timedPollFixture({initialNow:100,lockedNow:150});
 await assert.rejects(closed.post(input),{status:400});
 assert.deepEqual(closed.locks,[['poll:'+b.id]]);
 assert.deepEqual(closed.writes,[]);
 const open=timedPollFixture({initialNow:100,lockedNow:125});
 assert.deepEqual(await open.post(input),{status:200,body:{ok:true}});
 assert.equal(open.writes.length,3);
 assert.equal(open.writes[0].args.at(-1),125,'message timestamp uses the current write clock');
 assert.equal(open.writes[2].args.at(-1),125,'notification uses the same write clock');
});

test('new poll deadlines keep their existing inclusive maximum',()=>{
 const horizon=100+366*86400000;
 assert.ok(normalizePoll({...b,ends:horizon},100));
 for(const ends of [100,horizon+1,101.5,'150'])assert.equal(normalizePoll({...b,ends},100),null);
});

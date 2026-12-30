import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {chatDeltaCursor,parseChatDeltaCursor,readChatDelta,readChatHistoryPage} from '../src/chat-history.mjs';

const digest=(purpose,value)=>createHmac('sha256','synthetic-test-key').update(purpose+'\0'+value).digest('hex');
const context={digest,conversation:'fixture-chat',userId:'fixture-user'};
const read=value=>parseChatDeltaCursor(digest,context.conversation,context.userId,value);
const make=seq=>chatDeltaCursor(digest,context.conversation,context.userId,seq);
const idFor=n=>'81a271ac-7070-4841-955c-'+String(n).padStart(12,'0');
const row=seq=>({id:idFor(seq),sender:'fixture-user',ciphertext:'fixture-envelope',created:'1'});

test('delta cursors carry a message ID rather than a global sequence and are scoped',()=>{
  const cursor=make(idFor(12));
  assert.equal(read(cursor),idFor(12));
  assert.equal(parseChatDeltaCursor(digest,'fixture-other-chat',context.userId,cursor),null);
  assert.equal(parseChatDeltaCursor(digest,context.conversation,'fixture-other-user',cursor),null);
  assert.equal(read('9223372036854775808.'+cursor.split('.')[1]),null);
});

test('initial page anchors to its newest visible row, including an empty inbox',async()=>{
  const results=await readChatHistoryPage(async()=>({rows:[row(12),row(11)]}),context);
  assert.equal(read(results.nextAfter),idFor(12));
  assert.deepEqual(results.messages.map(x=>x.id),[idFor(11),idFor(12)]);
  const empty=await readChatHistoryPage(async()=>({rows:[]}),context);
  assert.equal(read(empty.nextAfter),'start');
});

test('delta pages bound catch-up, advance to the last delivered row, and retain the cursor when empty',async()=>{
  const first=await readChatDelta(async(sql,args)=>{
    if(args.length===2){assert.deepEqual(args,['fixture-chat',idFor(20)]);return {rows:[{seq:'20'}]}}
    assert.match(sql,/ORDER BY m.seq ASC LIMIT 51/);
    assert.deepEqual(args,['fixture-chat','fixture-user','20']);
    return {rows:Array.from({length:51},(_,i)=>row(i+21))};
  },{...context,after:idFor(20)});
  assert.equal(first.messages.length,50);
  assert.equal(first.messages[0].id,idFor(21));
  assert.equal(first.hasMore,true);
  assert.equal(read(first.nextAfter),idFor(70));
  const last=await readChatDelta(async(_sql,args)=>({rows:args.length===2?[{seq:'70'}]:[row(71)]}),{...context,after:idFor(70)});
  assert.equal(last.hasMore,false);
  assert.equal(read(last.nextAfter),idFor(71));
  const empty=await readChatDelta(async(_sql,args)=>({rows:args.length===2?[{seq:'71'}]:[]}),{...context,after:idFor(71)});
  assert.equal(empty.nextAfter,last.nextAfter);
  assert.deepEqual(empty.messages,[]);
  assert.equal(await readChatDelta(async()=>({rows:[]}),{...context,after:idFor(71)}),null);
});

test('native sync snapshot keeps the prior 200-message window with a signed anchor',async()=>{
 const {readChatSyncSnapshot}=await import('../src/chat-history.mjs');
 const rows=Array.from({length:200},(_,i)=>row(210-i));
 const snapshot=await readChatSyncSnapshot(async(sql,args)=>{
  assert.match(sql,/JOIN conversations/);assert.match(sql,/ORDER BY m.seq DESC LIMIT 200/);
  assert.deepEqual(args,[context.conversation,context.userId]);return {rows};
 },context);
 assert.equal(snapshot.messages.length,200);
 assert.equal(snapshot.messages[0].id,idFor(11));
 assert.equal(snapshot.messages.at(-1).id,idFor(210));
 assert.equal(read(snapshot.nextAfter),idFor(210));
 assert.equal(snapshot.hasMore,false);
 assert.equal(read((await readChatSyncSnapshot(async()=>({rows:[]}),context)).nextAfter),'start');
});

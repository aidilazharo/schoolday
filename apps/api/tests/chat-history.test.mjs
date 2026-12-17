import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {chatHistoryCursor,parseChatHistoryCursor,readChatHistoryPage} from '../src/chat-history.mjs';

const digest=(scope,value)=>createHmac('sha256','fictional fixture').update(scope+'\0'+value).digest('hex');

const idFor=i=>'81a271ac-7070-4841-955c-'+String(i).padStart(12,'0');
test('history cursors are verified, conversation scoped, and expose no global sequence',()=>{
 const seq=idFor(1);
 const cursor=chatHistoryCursor(digest,'a',seq);
 assert.equal(parseChatHistoryCursor(digest,'a',cursor),seq);
 assert.equal(parseChatHistoryCursor(digest,'b',cursor),null);
 assert.equal(parseChatHistoryCursor(digest,'a',cursor.slice(0,-1)+(cursor.endsWith('0')?'1':'0')),null);
 assert.equal(parseChatHistoryCursor(digest,'a',chatHistoryCursor(digest,'a','not-a-message-id')),null);
 assert.equal(parseChatHistoryCursor(digest,'a','1e4.abc'),null);
});

test('older pages remain ordered and non-overlapping after new messages arrive',async()=>{
 let rows=Array.from({length:103},(_,i)=>({id:idFor(i+1),seq:String(i+1),sender:'member',ciphertext:'fixture',created:String(i+1)}));
 const query=async(sql,[conversation,user,before])=>{
  assert.match(sql,/JOIN conversations/);
  assert.match(sql,/c\.creator=\$2 OR c\.recipient=\$2/);
  assert.equal(conversation,'a');assert.equal(user,'member');
  if(before!==undefined)assert.match(sql,/m\.seq<\(SELECT seq FROM messages WHERE conversation=\$1 AND id=\$3::uuid\)/);
  return {rows:rows.filter(r=>before===undefined||BigInt(r.seq)<BigInt(rows.find(message=>message.id===before).seq)).slice().reverse().slice(0,51)};
 };
 const get=before=>readChatHistoryPage(query,{digest,conversation:'a',userId:'member',before});
 const one=await get(null);
 assert.equal(one.messages.length,50);
 assert.deepEqual(one.messages[0],{id:idFor(54),sender:'member',ciphertext:'fixture',created:54});
 rows.push({...rows.at(-1),id:idFor(104),seq:'104'});
 const two=await get(parseChatHistoryCursor(digest,'a',one.nextBefore));
 const three=await get(parseChatHistoryCursor(digest,'a',two.nextBefore));
 assert.deepEqual([...three.messages,...two.messages,...one.messages].map(row=>row.created),Array.from({length:103},(_,i)=>i+1));
 assert.equal(three.nextBefore,null);
});

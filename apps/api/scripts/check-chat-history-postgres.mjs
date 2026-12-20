// Offline PostgreSQL-engine check. Pass the PGlite JS entry explicitly when
// installed in a temporary directory, or install it alongside the API.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {chatDeltaCursor,parseChatHistoryCursor,readChatHistoryPage} from '../src/chat-history.mjs';

const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite');
const db=new PGlite();
const digest=(scope,value)=>createHmac('sha256','fictional local test key').update(scope+'\0'+value).digest('hex');
try{
 const baseline=await readFile(new URL('../migrations/001-baseline.sql',import.meta.url),'utf8');
 await db.exec(baseline);
 await db.exec(`INSERT INTO users(id,name,email,nric_digest,created) VALUES
  ('alice','Alice','alice@example.invalid','a',1),('bob','Bob','bob@example.invalid','b',1),('stranger','Stranger','s@example.invalid','s',1);
  INSERT INTO conversations(id,creator,target_email,recipient,created) VALUES
  ('chat-a','alice','bob@example.invalid','bob',1),('chat-b','bob','stranger@example.invalid','stranger',1);
  INSERT INTO messages(id,conversation,sender,ciphertext,created)
  SELECT '80ba9abc-de01-4781-a413-' || lpad(n::text,12,'0'),'chat-a','alice','fictional-ciphertext',n
  FROM generate_series(1,103) n ORDER BY n;
  INSERT INTO messages(id,conversation,sender,ciphertext,created)
  VALUES ('41abaabc-de01-4781-a413-000000000001','chat-b','stranger','other-room-ciphertext',1)`);
 const page=(userId,before=null)=>readChatHistoryPage(db.query.bind(db),{digest,conversation:'chat-a',userId,before});
 const head=await page('alice');
 assert.equal(head.messages.length,50);
 assert.equal(head.messages[0].created,54);
 assert.equal(head.nextAfter,chatDeltaCursor(digest,'chat-a','alice',head.messages.at(-1).id));
 assert.equal(head.hasMore,false);
 assert.deepEqual(await page('stranger'),{
  messages:[],nextBefore:null,nextAfter:chatDeltaCursor(digest,'chat-a','stranger','start'),hasMore:false,
 });
 const before=parseChatHistoryCursor(digest,'chat-a',head.nextBefore);
 assert.ok(before);
 assert.equal(parseChatHistoryCursor(digest,'chat-b',head.nextBefore),null);
 const second=await page('bob',before);
 const last=await page('bob',parseChatHistoryCursor(digest,'chat-a',second.nextBefore));
 assert.deepEqual([...last.messages,...second.messages,...head.messages].map(message=>message.created),Array.from({length:103},(_,n)=>n+1));
 assert.equal(last.nextBefore,null);
 assert.ok(!('nextAfter' in second)&&!('nextAfter' in last));
 assert.ok(second.messages.every(message=>message.ciphertext==='fictional-ciphertext'&&!('seq' in message)));
 assert.deepEqual(await page('bob','41abaabc-de01-4781-a413-000000000001'),{messages:[],nextBefore:null});
 await db.exec("UPDATE conversations SET recipient=NULL WHERE id='chat-a'");
 assert.deepEqual(await page('bob',before),{messages:[],nextBefore:null});
 console.log('Local PostgreSQL engine: real schema, cursor pagination, membership and revocation passed.');
}finally{await db.close()}

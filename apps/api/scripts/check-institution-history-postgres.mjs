// Offline SQL verification with PGlite. Pass its installed JS entry if needed.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {parseRoomHistoryCursor,readInstitutionHistoryPage} from '../src/institution-history.mjs';

const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite');
const db=new PGlite();
const digest=(scope,value)=>createHmac('sha256','fictional local test key').update(scope+'\0'+value).digest('hex');
const idFor=i=>'80ba9abc-de01-4781-a413-'+String(i).padStart(12,'0');
try{
 for(const file of ['001-baseline.sql','003-institution-rooms.sql','026-room-message-actions.sql']){
  await db.exec(await readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
 }
 await db.exec(`INSERT INTO users(id,name,email,nric_digest,created) VALUES
 ('member','Member','m@example.invalid','m',1),('teacher','Teacher','t@example.invalid','t',1),
 ('outsider','Outsider','o@example.invalid','o',1);
 INSERT INTO institutions(id,name,kind) VALUES ('school','Fixture School','school');
 INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES ('room','school','Class','class'),('other-room','school','Other','class');
 INSERT INTO institution_room_members(room_id,user_id,role) VALUES
 ('room','member','student'),('room','teacher','teacher'),('other-room','member','student');
 INSERT INTO institution_room_messages(id,room_id,sender_id,body,created)
 SELECT '80ba9abc-de01-4781-a413-'||lpad(n::text,12,'0'),'room','teacher','fixture '||n,n
 FROM generate_series(1,103) n ORDER BY n;
 INSERT INTO institution_room_messages(id,room_id,sender_id,body,created)
 VALUES ('81ba9abc-de01-4781-a413-000000000001','other-room','teacher','other room',1)`);
 const query=(userId,before=null,room='room')=>readInstitutionHistoryPage(db.query.bind(db),{digest,room,userId,before});
 const first=await query('member');
 assert.equal(first.messages.length,50);
 assert.equal(first.messages[0].created,54);
 const cursor=parseRoomHistoryCursor(digest,'room',first.nextBefore);
 assert.ok(cursor);
 assert.equal(parseRoomHistoryCursor(digest,'other-room',first.nextBefore),null);
 assert.equal(await query('outsider',cursor),null);
 const second=await query('member',cursor);
 assert.equal(second.messages.at(-1).created,53);
 const third=await query('member',parseRoomHistoryCursor(digest,'room',second.nextBefore));
 assert.deepEqual([...third.messages,...second.messages,...first.messages].map(m=>m.created),Array.from({length:103},(_,i)=>i+1));
 await db.query("UPDATE institution_room_messages SET hidden=true WHERE id=$1",[idFor(53)]);
 await db.query("INSERT INTO room_message_hides(message_id,user_id) VALUES ($1,'member')",[idFor(52)]);
 await db.query("INSERT INTO room_message_reactions(message_id,user_id,emoji) VALUES ($1,'member','👍')",[idFor(51)]);
 const refreshed=await query('member',cursor);
 assert.equal(refreshed.messages.at(-1).created,51);
 assert.deepEqual(refreshed.messages.at(-1).reactions,[{emoji:'👍',count:1,mine:true}]);
 assert.ok((await query('teacher',cursor)).messages.some(m=>m.created===52));
 const search=(userId,term,before=null)=>readInstitutionHistoryPage(db.query.bind(db),{digest,room:'room',userId,before,search:term});
 const matches=await search('member','fixture');
 assert.equal(matches.messages.length,50);
 assert.equal(parseRoomHistoryCursor(digest,'room',matches.nextBefore,'other query'),null);
 const searchBefore=parseRoomHistoryCursor(digest,'room',matches.nextBefore,'fixture');
 assert.ok(searchBefore);
 assert.equal((await search('member','fixture',searchBefore)).messages.length,50);
 assert.deepEqual((await search('member','fixture 51')).messages.map(m=>m.id),[idFor(51)]);
 assert.equal((await search('member','fixture 52')).messages.length,0);
 assert.equal((await search('member','fixture 53')).messages.length,0);
 assert.equal(await search('outsider','fixture'),null);
 const empty=await query('member','81ba9abc-de01-4781-a413-000000000001');
 assert.deepEqual(empty,{messages:[],messageActions:true,nextBefore:null});
 await db.exec("UPDATE institution_room_members SET active=false WHERE user_id='member' AND room_id='room'");
 assert.equal(await query('member',cursor),null);
 await db.exec("UPDATE institutions SET active=false WHERE id='school'");
 assert.equal(await query('teacher',cursor),null);
 console.log('Local PostgreSQL: room paging, revalidation, hides, deletion, full-text search, reactions and revocation passed.');
}finally{await db.close()}

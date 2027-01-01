// Offline SQL verification with PGlite (optional module path) or an empty,
// loopback-only disposable PostgreSQL database via --postgres.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createServer} from 'node:http';
import {createAccountRoutes} from '../src/accounts.mjs';
import {databaseConfig} from '../src/database.mjs';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {parseRoomHistoryCursor,readInstitutionHistoryPage,reconcileRoomHistoryCache} from '../src/institution-history.mjs';

async function fixture(){
 if(process.argv[2]!=='--postgres'){
  const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite');
  return new PGlite();
 }
 const config=databaseConfig(process.env,{allowLocalTest:true});
 if(process.env.SCHOOLDAY_DB_LOCAL_TEST!=='yes'||config?.ssl!==false||!['127.0.0.1','localhost'].includes(config.host)){
  throw Error('Expected a disposable loopback PostgreSQL database');
 }
 const {Client}=await import('pg');
 const client=new Client(config);
 await client.connect();
 const db={exec:sql=>client.query(sql),query:(sql,args)=>client.query(sql,args),close:()=>client.end()};
 try{
  const {rows:[row]}=await db.query("SELECT count(*)::int AS tables FROM pg_tables WHERE schemaname='public'");
  if(row.tables!==0)throw Error('Expected an empty disposable PostgreSQL database');
  return db;
 }catch(error){
  await db.close();
  throw error;
 }
}
const db=await fixture();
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
 // Synthetic scoped caches: visible, hidden for one member, deleted,
 // unrelated-room, and absent all share one authoritative DB read.
 await db.exec(`INSERT INTO sessions(digest,user_id,expires) VALUES
 ('fixture-member','member',10),('fixture-teacher','teacher',10),
 ('fixture-outsider','outsider',10)`);
 const reconcile=(userId,sessionDigest,ids,now=5)=>reconcileRoomHistoryCache(db.query.bind(db),{room:'room',userId,sessionDigest,now,ids});
 const unrelated='81ba9abc-de01-4781-a413-000000000001';
 const known=[idFor(51),idFor(52),idFor(53),unrelated,idFor(104)];
 assert.deepEqual(await reconcile('member','fixture-member',known),{removeIds:known.slice(1)});
 assert.deepEqual(await reconcile('teacher','fixture-teacher',known),{removeIds:known.slice(2)});
 assert.deepEqual(await reconcile('member','fixture-member',[idFor(104)]),{removeIds:[idFor(104)]});
 assert.equal(await reconcile('outsider','fixture-outsider',known),null);
 assert.equal(await reconcile('member','fixture-teacher',known),null);
 assert.equal(await reconcile('member','fixture-member',known,10),null);
 const routeSecret='e'.repeat(64),token='a'.repeat(64),expired='b'.repeat(64),outside='c'.repeat(64),teacherToken='d'.repeat(64);
 const sessionHash=value=>createHmac('sha256',Buffer.from(routeSecret,'hex')).update('session\0'+value).digest('hex');
 for(const [t,u,expires] of [[token,'member',10],[expired,'member',5],[outside,'outsider',10],[teacherToken,'teacher',10]]){
  await db.query('INSERT INTO sessions(digest,user_id,expires) VALUES ($1,$2,$3)',[sessionHash(t),u,expires]);
 }
 // The disposable fixture uses one database connection in both modes.
 // Serialize pool clients and standalone queries so BEGIN/COMMIT and
 // account advisory locks run on the same connection as the route queries.
 let tail=Promise.resolve();
 const queryResult=async(...args)=>{const result=await db.query(...args);return {...result,rowCount:result.rowCount??result.affectedRows??result.rows.length};};
 const connect=async()=>{
  const ready=tail;let release;
  tail=new Promise(resolve=>{release=resolve});
  await ready;
  return {query:queryResult,release};
 };
 const pool={connect,async query(...args){const client=await connect();try{return await client.query(...args)}finally{client.release()}}};
 const route=createAccountRoutes({pool,clock:()=>5,secret:routeSecret,sendCode:async()=>{},restrictLogin:false,registrationEnabled:false,institutionRoomsEnabled:true,origins:['https://fixture.invalid']});
 const server=createServer((req,res)=>void route(req,res,new URL(req.url,'http://127.0.0.1').pathname));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const send=async({ids,tok=token,method='POST',account='member',browser=false}={})=>{
   const result=await fetch('http://127.0.0.1:'+server.address().port+'/v1/rooms/room/history-cache-reconcile',{
    method,headers:{'Content-Type':'application/json',...(account===null?{}:{'X-Schoolday-Expected-Account':account}),
     ...(tok?(browser?{Origin:'https://fixture.invalid','X-Schoolday-Client':'web',Cookie:'__Host-schoolday_session='+tok}:{Authorization:'Bearer '+tok}):{})},
    ...(method==='POST'?{body:JSON.stringify({ids})}:{})
   });
   return {status:result.status,body:await result.json(),cache:result.headers.get('cache-control')};
  };
  const searchRoom=async(query,{tok=token,room='room',before}={})=>{
   const result=await fetch('http://127.0.0.1:'+server.address().port+'/v1/rooms/'+room+'/history-search',{
    method:'POST',headers:{'Content-Type':'application/json',...(tok?{Authorization:'Bearer '+tok}:{})},
    body:JSON.stringify({query,...(before===undefined?{}:{before})})
   });
   return {status:result.status,body:await result.json(),cache:result.headers.get('cache-control')};
  };
  const found=await searchRoom('  fixture  ');
  assert.equal(found.status,200);
  assert.equal(found.cache,'no-store');
  assert.equal(found.body.messages.length,50);
  const older=await searchRoom('fixture',{before:found.body.nextBefore});
  assert.equal(older.status,200);
  assert.equal(older.body.messages.length,50);
  assert.equal(new Set([...found.body.messages,...older.body.messages].map(m=>m.id)).size,100);
  assert.deepEqual((await searchRoom('fixture 52')).body.messages,[]);
  assert.deepEqual((await searchRoom('fixture 52',{tok:teacherToken})).body.messages.map(m=>m.id),[idFor(52)]);
  assert.deepEqual((await searchRoom('fixture 53',{tok:teacherToken})).body.messages,[]);
  assert.deepEqual((await searchRoom('other room')).body.messages,[]);
  assert.deepEqual((await searchRoom('other room',{room:'other-room'})).body.messages.map(m=>m.id),[unrelated]);
  assert.equal((await searchRoom('fixture',{tok:null})).status,401);
  assert.equal((await searchRoom('fixture',{tok:expired})).status,401);
  assert.equal((await searchRoom('fixture',{tok:outside})).status,404);
  assert.deepEqual(await send({ids:known}),{status:200,body:{removeIds:known.slice(1)},cache:'no-store'});
  assert.equal((await send({ids:known,tok:null})).status,401);
  assert.equal((await send({ids:known,tok:expired})).status,401);
  assert.equal((await send({ids:known,tok:outside,account:'outsider'})).status,404);
  assert.equal((await send({ids:known,account:null})).status,400);
  assert.equal((await send({ids:known,browser:true})).status,200);
  // Both accounts belong to the room, so membership alone cannot detect
  // a different account's browser cookie or protect its per-user hide decisions.
  const swapped=await send({ids:known,tok:teacherToken,browser:true});
  assert.equal(swapped.status,409);
  assert.equal(swapped.cache,'no-store');
  assert.deepEqual(Object.keys(swapped.body),['error']);
  assert.deepEqual(await send({ids:known,tok:teacherToken,account:'teacher',browser:true}),{status:200,body:{removeIds:known.slice(2)},cache:'no-store'});
  assert.equal((await send({ids:known,tok:teacherToken})).status,409);
  assert.equal((await send({ids:known,method:'GET'})).status,405);
  assert.equal((await send({ids:[idFor(51),idFor(51)]})).status,400);
  await db.exec("UPDATE institution_room_members SET active=false WHERE user_id='member' AND room_id='room'");
  assert.equal((await send({ids:known})).status,404);
  assert.equal((await searchRoom('fixture',{before:found.body.nextBefore})).status,404);
  await db.exec("UPDATE institution_room_members SET active=true WHERE user_id='member' AND room_id='room'");
  await db.exec("ALTER TABLE room_message_hides RENAME TO fixture_room_hides");
  assert.equal((await send({ids:known})).status,503);
  assert.equal((await searchRoom('fixture')).status,503);
  await db.exec("ALTER TABLE fixture_room_hides RENAME TO room_message_hides");
 }finally{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
 }
 const empty=await query('member','81ba9abc-de01-4781-a413-000000000001');
 assert.deepEqual(empty,{messages:[],messageActions:true,nextBefore:null});
 await db.exec("UPDATE institution_room_members SET active=false WHERE user_id='member' AND room_id='room'");
 assert.equal(await query('member',cursor),null);
 assert.equal(await reconcile('member','fixture-member',known),null);
 await db.exec("UPDATE institutions SET active=false WHERE id='school'");
 assert.equal(await query('teacher',cursor),null);
 assert.equal(await reconcile('teacher','fixture-teacher',known),null);
 console.log('Local PostgreSQL: room paging, revalidation, hides, deletion, full-text search, reactions, cache reconciliation and revocation passed.');
}finally{await db.close()}

import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createHmac,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {createAccountRoutes} from '../src/accounts.mjs';

const secret='a'.repeat(64),origin='https://app.example.invalid',now=100000;
const tokens={a:'b'.repeat(64),b:'c'.repeat(64),other:'d'.repeat(64)};
const digest=token=>createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
const path='/v1/rooms/test-class/messages';
async function fixture(t){
 const db=new PGlite();t.after(()=>db.close());
 for(const name of ['001-baseline.sql','003-institution-rooms.sql','026-room-message-actions.sql','021-connect.sql'])
  await db.exec(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));
 const raw=async(sql,args=[])=>{const r=await db.query(sql,args);return {...r,rowCount:r.affectedRows??r.rows.length}};
 for(const [id,token] of Object.entries(tokens)){
  await raw('INSERT INTO users(id,name,email,nric_digest,created) VALUES($1,$1,$2,$1,1)',[id,id+'@example.invalid']);
  await raw('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[digest(token),id,now+60000]);
 }
 await raw("INSERT INTO institutions(id,name,kind) VALUES('test-school','Fixture School','school')");
 await raw("INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES('test-class','test-school','Fixture Class','class')");
 await raw("INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES('test-class','a','teacher',true),('test-class','b','student',true)");
 await db.exec(`CREATE ROLE messaging_runtime;
 GRANT SELECT ON conversations,messages,connect_contacts,users,sessions,institutions,institution_rooms,institution_room_members,institution_room_messages,room_message_reactions,room_message_hides TO messaging_runtime;
 GRANT DELETE ON sessions,room_message_reactions TO messaging_runtime;
 GRANT INSERT ON institution_room_messages,room_message_reactions,room_message_hides TO messaging_runtime;
 GRANT INSERT,UPDATE ON conversations TO messaging_runtime;
 GRANT INSERT ON messages TO messaging_runtime;
 GRANT UPDATE (status) ON connect_contacts TO messaging_runtime;
 GRANT USAGE ON SEQUENCE messages_seq_seq TO messaging_runtime;
 GRANT UPDATE (active,can_post,role) ON institution_room_members TO messaging_runtime;
 GRANT UPDATE (hidden) ON institution_room_messages TO messaging_runtime;
 GRANT UPDATE (emoji) ON room_message_reactions TO messaging_runtime;
 GRANT SELECT,INSERT,UPDATE ON limits TO messaging_runtime;
 GRANT USAGE ON SEQUENCE institution_room_messages_seq_seq TO messaging_runtime;`);
 let retire=null;
 const trace=[];
 const runtime=async(sql,args=[])=>{await db.exec('SET ROLE messaging_runtime');try{return await raw(sql,args)}finally{await db.exec('RESET ROLE')}};
 const query=async(sql,args=[])=>{
  const result=await runtime(sql,args);
  // Simulate revocation after the first session lookup, at the subsequent
  // rate-limit query, but before the message transaction.
  if(retire&&sql.includes('INSERT INTO limits')){const token=retire;retire=null;await raw('DELETE FROM sessions WHERE digest=$1',[digest(token)])}
  return result;
 };
 const pool={query,connect:async()=>{await db.exec('SET ROLE messaging_runtime');return {query:async(sql,args=[])=>{trace.push({sql,args});try{return await raw(sql,args)}finally{if(sql==='COMMIT'||sql==='ROLLBACK')await db.exec('RESET ROLE')}},release(){}}}};
 const routes=createAccountRoutes({pool,secret,sendCode:async()=>{},registrationEnabled:false,restrictLogin:false,institutionRoomsEnabled:true,messagingEnabled:true,clock:()=>now,origins:[origin]});
 async function call({user='a',expected=user,body,url=path,cookie=false}={}){
  const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);
  req.url=url;req.method=body===undefined?'GET':'POST';
  req.headers={...(cookie?{origin,'x-schoolday-client':'web',cookie:'__Host-schoolday_session='+tokens[user]}:{authorization:'Bearer '+tokens[user]}),...(expected===null?{}:{'x-schoolday-expected-account':expected}),'content-type':'application/json'};
  const res={headers:{},setHeader(k,v){this.headers[k]=v},writeHead(status){this.status=status;this.headersSent=true},end(data){this.data=JSON.parse(data);this.writableEnded=true}};
  await routes(req,res,new URL(url,'http://localhost').pathname);
  return {status:res.status,data:res.data};
 }
 return {call,raw,trace,retire:user=>{retire=tokens[user]},restore:async user=>raw('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3) ON CONFLICT(digest) DO NOTHING',[digest(tokens[user]),user,now+60000])};
}
test('two authorized accounts exchange direct room text; retries are idempotent and foreign access denied',async t=>{
 const f=await fixture(t);const msg={id:randomUUID(),text:'synthetic room message'};
 assert.equal((await f.call({body:msg})).status,200);
 assert.equal((await f.call({body:msg})).status,200);
 const b=await f.call({user:'b',url:path+'?page=1'});
 assert.equal(b.status,200);assert.deepEqual(b.data.messages.map(x=>[x.id,x.text,x.own]),[[msg.id,msg.text,false]]);
 assert.equal((await f.call({user:'other'})).status,404);
 // Existing native bearer clients without the header remain compatible.
 assert.equal((await f.call({user:'b',expected:null})).status,200);
 // Reconnect with the same authenticated account (new request, not cached state).
 const reply={id:randomUUID(),text:'synthetic reply after reconnect'};
 assert.equal((await f.call({user:'b',body:reply})).status,200);
 assert.equal((await f.call({user:'b',body:reply})).status,200);
 const reconnected=await f.call({user:'a',cookie:true});
 assert.equal(reconnected.status,200);
 assert.deepEqual(reconnected.data.messages.map(x=>[x.id,x.text,x.own]),[[msg.id,msg.text,true],[reply.id,reply.text,false]]);
 assert.equal((await f.raw('SELECT count(*)::int AS n FROM institution_room_messages')).rows[0].n,2);
 await f.raw("UPDATE institution_room_members SET active=false WHERE user_id='b'");
 assert.equal((await f.call({user:'b'})).status,404);
 assert.equal((await f.call({user:'b',body:{id:randomUUID(),text:'denied'}})).status,404);
});
test('cookie account switch cannot read, post, search, or mutate the old account room view',async t=>{
 const f=await fixture(t);const msg={id:randomUUID(),text:'synthetic message'};
 assert.equal((await f.call({body:msg})).status,200);
 for(const args of [{url:path},{body:{id:randomUUID(),text:'wrong account'}},{url:'/v1/rooms/test-class/history-search',body:{query:'synthetic'}},{url:path+'/'+msg.id+'/actions',body:{action:'react',emoji:'👍'}}]){
  const r=await f.call({user:'b',expected:'a',cookie:true,...args});assert.equal(r.status,409);
 }
 assert.equal((await f.raw('SELECT count(*)::int AS n FROM institution_room_messages')).rows[0].n,1);
 assert.equal((await f.raw('SELECT count(*)::int AS n FROM room_message_reactions')).rows[0].n,0);
});
test('session revoked after initial authentication cannot read, send, search, or react',async t=>{
 const f=await fixture(t);const msg={id:randomUUID(),text:'synthetic stable message'};
 assert.equal((await f.call({body:msg})).status,200);
 for(const args of [{url:path},{url:path+'?page=1'},{body:{id:randomUUID(),text:'must not insert'}},{url:'/v1/rooms/test-class/history-search',body:{query:'synthetic'}},{url:path+'/'+msg.id+'/actions',body:{action:'react',emoji:'👍'}}]){
  for(const expected of ['a',null]){
   f.retire('a');const r=await f.call({expected,...args});assert.equal(r.status,401);await f.restore('a');
  }
 }
 assert.equal((await f.raw('SELECT count(*)::int AS n FROM institution_room_messages')).rows[0].n,1);
 assert.equal((await f.raw('SELECT count(*)::int AS n FROM room_message_reactions')).rows[0].n,0);
});

test('logout and message access acquire the same existing account advisory lock',async t=>{
 const f=await fixture(t);
 const msg={id:randomUUID(),text:'fixture'};
 assert.equal((await f.call({body:msg})).status,200);
 assert.equal((await f.call({url:'/v1/auth/logout',body:{}})).status,200);
 assert.equal((await f.call()).status,401);
 const locks=f.trace.filter(x=>x.sql.includes('pg_advisory_xact_lock'));
 assert.ok(locks.length>=2);
 assert.deepEqual(locks[0].args,['schoolday-auth:a@example.invalid']);
 assert.deepEqual(locks.at(-1).args,locks[0].args);
 assert.ok(f.trace.findIndex(x=>x.sql.includes('pg_advisory_xact_lock')) < f.trace.findIndex(x=>x.sql.includes('INSERT INTO institution_room_messages')));
});

test('restricted runtime sends and reads private ciphertext; retired session cannot retry',async t=>{
 const old=process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS;
 process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS='a@example.invalid,b@example.invalid';
 t.after(()=>{if(old===undefined)delete process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS;else process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS=old});
 const f=await fixture(t),chat=randomUUID(),id=randomUUID(),ciphertext='ab'.repeat(30);
 await f.raw("INSERT INTO connect_contacts (id,requester_id,recipient_id,status,created) VALUES('fixture','a','b','accepted',1)");
 await f.raw("INSERT INTO conversations(id,creator,target_email,recipient,created) VALUES($1,'a','b@example.invalid','b',1)",[chat]);
 const url='/v1/chat/'+chat+'/messages';
 assert.equal((await f.call({url,body:{id,ciphertext}})).status,200);
 const read=await f.call({url,user:'b'});assert.equal(read.status,200);assert.equal(read.data.messages[0].ciphertext,ciphertext);
 f.retire('a');assert.equal((await f.call({url,body:{id:randomUUID(),ciphertext}})).status,401);
 assert.equal((await f.raw('SELECT count(*)::int AS n FROM messages')).rows[0].n,1);
});

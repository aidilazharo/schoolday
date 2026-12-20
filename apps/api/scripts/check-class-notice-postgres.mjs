// Run only on a disposable localhost PostgreSQL after approved baseline migrations.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {createAccountRoutes} from '../src/accounts.mjs';
import {createApi} from '../src/server.mjs';

assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
const config=databaseConfig(process.env,{allowLocalTest:true});
assert.equal(config?.ssl,false,'A disposable loopback PostgreSQL instance is required');
const admin=new pg.Pool(config),runtime=new pg.Pool({...config,options:'-c role=sd020_fixture_runtime'});
const secret='a7'.repeat(32),clock=()=>1700420100000,origin='https://app.example.invalid',servers=[];
const mail=async()=>assert.fail('Class notices must not send email');
const actors=Object.fromEntries(['teacher','reader','minor','guardian','fake','quiet','outsider'].map((role,i)=>[role,{id:'sd020-fixture-'+role,token:(50+i).toString(16).repeat(32)}]));
const digest=token=>createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
const enrollment={teacher:randomUUID(),reader:randomUUID(),minor:randomUUID(),guardian:randomUUID(),quiet:randomUUID()},guard= randomUUID();
const noticeId=randomUUID(),crossId=randomUUID(),otherId=randomUUID();
const path='/v1/rooms/sd020-class/pinned-notice';
async function start(options={}){
 const accountRoutes=createAccountRoutes({pool:runtime,secret,clock,sendCode:mail,restrictLogin:false,registrationEnabled:false,registrationMode:'closed',origins:[origin],institutionRoomsEnabled:true,...options});
 const server=createApi({origins:[origin],accountRoutes});servers.push(server);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return 'http://127.0.0.1:'+server.address().port;
}
const lookup=(url,actor,target=path)=>fetch(url+target,{headers:actor?{Authorization:'Bearer '+actor.token}:{}});
const update=(url,actor,body,target=path,source=origin)=>fetch(url+target,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+actor.token,Origin:source},body:JSON.stringify(body)});
try{
 await admin.query(`CREATE ROLE sd020_fixture_runtime;
 GRANT USAGE ON SCHEMA public TO sd020_fixture_runtime;
 GRANT SELECT ON users,sessions,institutions,institution_rooms,institution_room_members,institution_room_messages,
  room_message_hides,room_message_reactions,subgroup_details,institution_enrollments,institution_guardianships,institution_guardian_decisions
  TO sd020_fixture_runtime;
 GRANT SELECT,INSERT,UPDATE ON limits TO sd020_fixture_runtime;
 INSERT INTO institutions(id,name,kind) VALUES ('sd020-institution','Synthetic institution','school'),('sd020-elsewhere','Another fixture','school');
 INSERT INTO institution_rooms(id,institution_id,name,kind,community_group) VALUES
  ('sd020-class','sd020-institution','Synthetic class','class',false),
  ('sd020-private-other','sd020-elsewhere','Another class','course',false),
  ('sd020-community','sd020-institution','Synthetic community','wall',true),
  ('sd020-ordinary-looking','sd020-institution','User-created class with ordinary ID','class',false);
 INSERT INTO subgroup_details(room_id,private,session) VALUES ('sd020-ordinary-looking',false,'');`);
 for(const [role,actor] of Object.entries(actors)){
  await admin.query('INSERT INTO users(id,name,email,nric_digest,created) VALUES($1,$2,$3,$4,1)',[actor.id,'Synthetic '+role,role+'-sd020@example.invalid','sd020-digest-'+role]);
  await admin.query('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[digest(actor.token),actor.id,clock()+3600000]);
 }
 for(const [name,role,canPost] of [['teacher','teacher',true],['reader','student',true],['minor','student',true],['guardian','parent',false],['fake','teacher',true],['quiet','teacher',false]]){
  await admin.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES('sd020-class',$1,$2,$3)",[actors[name].id,role,canPost]);
  if(!enrollment[name])continue;
  await admin.query("INSERT INTO institution_enrollments(id,institution_id,user_id,role,age_band,verified_at) VALUES($1,'sd020-institution',$2,$3,$4,10)",[enrollment[name],actors[name].id,role,name==='minor'?'minor':'adult']);
 }
 await admin.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES('sd020-community',$1,'teacher',true),('sd020-ordinary-looking',$1,'teacher',true)",[actors.teacher.id]);
 await admin.query("INSERT INTO institution_guardianships(id,institution_id,guardian_enrollment_id,student_enrollment_id,verified_at,expires_at) VALUES($1,'sd020-institution',$2,$3,10,$4)",[guard,enrollment.guardian,enrollment.minor,clock()+1000]);
 await admin.query("INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES($1,'sd020-class',$4,'Synthetic class notice',100),($2,'sd020-private-other',$4,'Other room notice',100),($3,'sd020-class',$5,'Another member message',101)",[noticeId,crossId,otherId,actors.teacher.id,actors.reader.id]);

 const off=await start(),on=await start({classNoticeEnabled:true}),roomsOff=await start({classNoticeEnabled:true,institutionRoomsEnabled:false});
 assert.equal((await admin.query("SELECT to_regclass('public.institution_class_notice_pins') AS table")).rows[0].table,null);
 assert.equal((await lookup(off,actors.teacher)).status,404);
 assert.equal((await update(off,actors.teacher,{messageId:noticeId})).status,404);
 assert.equal((await lookup(off,actors.reader,'/v1/rooms/sd020-class/messages')).status,200);
 assert.equal((await lookup(on,actors.teacher)).status,503);
 const roomList=async(url,actor)=>{
  const response=await lookup(url,actor,'/v1/rooms/list');
  assert.equal(response.status,200,await response.clone().text());
  return (await response.json()).rooms;
 };
 assert.ok((await roomList(off,actors.teacher)).every(room=>!Object.hasOwn(room,'classNoticeCandidate')));
 assert.ok((await roomList(on,actors.teacher)).every(room=>!Object.hasOwn(room,'classNoticeCandidate')));
 assert.equal((await lookup(roomsOff,actors.teacher)).status,503);
 await admin.query(await readFile(new URL('../experimental/sd020-pinned-class-notice.sql',import.meta.url),'utf8'));
 await admin.query('GRANT SELECT ON institution_class_notice_pins TO sd020_fixture_runtime');
 await admin.query('REVOKE SELECT ON subgroup_details FROM sd020_fixture_runtime');
 assert.ok((await roomList(on,actors.teacher)).every(room=>!Object.hasOwn(room,'classNoticeCandidate')));
 assert.equal((await lookup(on,actors.teacher)).status,503);
 await admin.query('GRANT SELECT ON subgroup_details TO sd020_fixture_runtime');
 assert.deepEqual(await (await lookup(on,actors.teacher)).json(),{canManage:true,notice:null});
 const teacherRooms=await roomList(on,actors.teacher);
 assert.deepEqual(teacherRooms.filter(room=>room.classNoticeCandidate===true).map(room=>room.id),['sd020-class']);
 assert.ok(teacherRooms.some(room=>room.id==='sd020-ordinary-looking'&&!Object.hasOwn(room,'classNoticeCandidate')));
 const subgroupPath='/v1/rooms/sd020-ordinary-looking/pinned-notice';
 assert.equal((await lookup(on,actors.teacher,subgroupPath)).status,404);
 assert.equal((await update(on,actors.teacher,{messageId:noticeId})).status,503);
 await admin.query('GRANT INSERT, UPDATE (message_id) ON institution_class_notice_pins TO sd020_fixture_runtime');
 const subgroupMessage=randomUUID();
 await admin.query("INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES($1,'sd020-ordinary-looking',$2,'Excluded subgroup fixture',100)",[subgroupMessage,actors.teacher.id]);
 assert.equal((await update(on,actors.teacher,{messageId:subgroupMessage},subgroupPath)).status,404);
 assert.equal((await update(on,actors.teacher,{messageId:null},subgroupPath)).status,404);
 await assert.rejects(runtime.query("DELETE FROM institution_class_notice_pins WHERE room_id='sd020-class'"),{code:'42501'});
 await assert.rejects(runtime.query("UPDATE institution_class_notice_pins SET room_id='different'"),{code:'42501'});
 assert.equal((await lookup(on,null)).status,401);
 assert.equal((await update(on,actors.teacher,{messageId:noticeId},path,'https://untrusted.example.invalid')).status,403);
 for(const actor of [actors.outsider,actors.fake,actors.guardian,actors.minor])assert.equal((await lookup(on,actor)).status,404);
 for(const actor of [actors.reader,actors.quiet,actors.fake,actors.guardian])assert.equal((await update(on,actor,{messageId:noticeId})).status,404);
 assert.equal((await lookup(on,actors.teacher,'/v1/rooms/sd020-community/pinned-notice')).status,404);
 assert.equal((await update(on,actors.teacher,{messageId:noticeId},'/v1/rooms/sd020-community/pinned-notice')).status,404);
 assert.equal((await update(on,actors.teacher,{messageId:crossId})).status,404);
 assert.equal((await update(on,actors.teacher,{messageId:otherId})).status,404);
 assert.equal((await update(on,actors.teacher,{messageId:noticeId,text:'Unreviewed content'})).status,400);
 assert.equal((await update(on,actors.teacher,{messageId:'invalid'})).status,400);

 await admin.query('UPDATE institution_room_messages SET hidden=true WHERE id=$1',[noticeId]);
 assert.equal((await update(on,actors.teacher,{messageId:noticeId})).status,404);
 await admin.query('UPDATE institution_room_messages SET hidden=false WHERE id=$1',[noticeId]);
 const race=await Promise.all([update(on,actors.teacher,{messageId:noticeId}),update(on,actors.teacher,{messageId:noticeId})]);
 for(const r of race){assert.equal(r.status,200,await r.clone().text());assert.deepEqual(await r.json(),{ok:true});}
 assert.equal(Number((await admin.query('SELECT count(*) AS n FROM institution_class_notice_pins')).rows[0].n),1);
 const result=await lookup(on,actors.reader);
 assert.equal(result.headers.get('cache-control'),'no-store');
 assert.deepEqual(await result.json(),{canManage:false,notice:{id:noticeId,text:'Synthetic class notice',created:100}});
 assert.equal((await lookup(on,actors.minor)).status,404);
 await admin.query("INSERT INTO institution_guardian_decisions(guardianship_id,policy_version,decision,recorded_at) VALUES($1,1,'grant',$2)",[guard,clock()-1]);
 assert.equal((await (await lookup(on,actors.minor)).json()).notice.id,noticeId);
 await admin.query("INSERT INTO institution_guardian_decisions(guardianship_id,policy_version,decision,recorded_at) VALUES($1,1,'revoke',$2)",[guard,clock()]);
 assert.equal((await lookup(on,actors.minor)).status,404);
 await admin.query('INSERT INTO room_message_hides(message_id,user_id) VALUES($1,$2)',[noticeId,actors.reader.id]);
 assert.deepEqual(await (await lookup(on,actors.reader)).json(),{canManage:false,notice:null});
 assert.equal((await (await lookup(on,actors.teacher)).json()).notice.id,noticeId);
 await admin.query('DELETE FROM room_message_hides WHERE message_id=$1',[noticeId]);
 await admin.query('UPDATE institution_room_messages SET hidden=true WHERE id=$1',[noticeId]);
 assert.deepEqual(await (await lookup(on,actors.reader)).json(),{canManage:false,notice:null});
 assert.equal((await update(on,actors.teacher,{messageId:null})).status,200);
 assert.equal((await admin.query("SELECT message_id FROM institution_class_notice_pins WHERE room_id='sd020-class'")).rows[0].message_id,null);
 assert.equal((await admin.query('SELECT hidden FROM institution_room_messages WHERE id=$1',[noticeId])).rows[0].hidden,true);
 await admin.query('UPDATE institution_room_messages SET hidden=false WHERE id=$1',[noticeId]);
 assert.equal((await update(on,actors.teacher,{messageId:noticeId})).status,200);
 await admin.query('UPDATE institution_enrollments SET revoked_at=$2 WHERE id=$1',[enrollment.teacher,clock()]);
 assert.equal((await lookup(on,actors.teacher)).status,404);
 assert.equal((await update(on,actors.teacher,{messageId:null})).status,404);
 assert.deepEqual(await (await lookup(on,actors.reader)).json(),{canManage:false,notice:null});
 await admin.query("UPDATE institution_room_members SET active=false WHERE room_id='sd020-class' AND user_id=$1",[actors.reader.id]);
 assert.equal((await lookup(on,actors.reader)).status,404);
 console.log('SD-020 class notice API passed: no-manifest/default-off gates, exact authorization, visibility, moderation, consent/revocation, canonical subgroup exclusion, room-list hints and constrained grants.');
}finally{
 for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 await runtime.end();await admin.end();
}

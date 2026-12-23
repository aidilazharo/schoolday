// Run after migrations against a fresh local disposable PostgreSQL database, never production.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {createAccountRoutes} from '../src/accounts.mjs';
import {createApi} from '../src/server.mjs';
import {expiredAuthRetention} from './privacy-retention.mjs';

import {previewPrivacyRequest} from './privacy-preview.mjs';
assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
const config=databaseConfig(process.env,{allowLocalTest:true});
assert.equal(config?.ssl,false,'A disposable loopback PostgreSQL instance is required');
const pool=new pg.Pool(config);
const db=await pool.connect();
const runtime=new pg.Pool({...config,options:'-c role=sd_privacy_fixture_runtime'});
const clock=()=>1700000000000,secret='ab'.repeat(32),owner='12'.repeat(32),other='34'.repeat(32),expired='56'.repeat(32);
const bearer=token=>({Authorization:'Bearer '+token});
const sessionDigest=token=>createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
const origin='https://app.example.invalid';
const server=createApi({origins:[origin],accountRoutes:createAccountRoutes({pool:runtime,secret,sendCode:async()=>assert.fail('No real email'),clock,origins:[origin],registrationEnabled:false,registrationMode:'closed',restrictLogin:false})});
try{
 assert.equal(Number((await db.query("SELECT count(*) AS n FROM users WHERE id IN ('privacy-fixture-owner','privacy-fixture-other')")).rows[0].n),0);
 await db.query(`INSERT INTO users(id,name,email,nric_digest,created) VALUES
  ('privacy-fixture-owner','Synthetic Owner','privacy-owner@example.invalid','test-privacy-digest-a',1),
  ('privacy-fixture-other','Synthetic Other','privacy-other@example.invalid','test-privacy-digest-b',1),
  ('privacy-third','Synthetic Third','privacy-third@example.invalid','test-privacy-digest-c',1);
 INSERT INTO sessions(digest,user_id,expires) VALUES
  ('${sessionDigest(owner)}','privacy-fixture-owner',${clock()+1}),
  ('${sessionDigest(other)}','privacy-fixture-other',${clock()+100000}),
  ('${sessionDigest(expired)}','privacy-fixture-owner',${clock()});
 INSERT INTO challenges(id,email,kind,code_digest,expires) VALUES
  ('privacy-expired-a','privacy-owner@example.invalid','login','test-private-otp',${clock()-1}),
  ('privacy-expired-b','privacy-other@example.invalid','recover','another-private-otp',${clock()-2}),
  ('privacy-live','privacy-other@example.invalid','register','test-live-otp',${clock()+1});
 INSERT INTO limits(bucket,count,expires) VALUES ('privacy-expired-limit',1,${clock()-1}),('privacy-live-limit',1,${clock()+1});
 INSERT INTO notification_devices(id,user_id,session_digest,platform,subscription,updated)
 VALUES('privacy-expired-device','privacy-fixture-owner','${sessionDigest(expired)}','web','test-only',1),
 ('privacy-other-device','privacy-fixture-other','${sessionDigest(other)}','ios','sensitive-subscription',1);
 INSERT INTO notifications(id,user_id,kind,source_id,created) VALUES
 ('privacy-owner-notification','privacy-fixture-owner','test','sensitive-notice-owner',1),
 ('privacy-other-notification','privacy-fixture-other','test','sensitive-notice-other',1);
 INSERT INTO connect_preferences(user_id,discoverable) VALUES
 ('privacy-fixture-other',true);
 INSERT INTO leaderboard_members(user_id,enabled,updated) VALUES
 ('privacy-fixture-owner',true,1),('privacy-fixture-other',false,1);
 INSERT INTO family_links(id,requester_id,target_email,recipient_id,status,expires,created,updated) VALUES
 ('privacy-family-in','privacy-fixture-other','privacy-owner@example.invalid','privacy-fixture-owner','accepted',2,1,1),
 ('privacy-family-out','privacy-fixture-owner','privacy-third@example.invalid','privacy-third','accepted',2,1,1),
 ('privacy-family-unrelated','privacy-third','privacy-other@example.invalid','privacy-fixture-other','accepted',2,1,1);
 INSERT INTO connect_contacts(id,requester_id,recipient_id,status,created) VALUES
 ('privacy-friend-in','privacy-fixture-other','privacy-fixture-owner','accepted',1),
 ('privacy-friend-out','privacy-fixture-owner','privacy-third','accepted',1),
 ('privacy-friend-unrelated','privacy-third','privacy-fixture-other','accepted',1);
 INSERT INTO conversations(id,creator,target_email,recipient,created) VALUES
 ('privacy-shared-in','privacy-fixture-other','privacy-owner@example.invalid','privacy-fixture-owner',1),
 ('privacy-shared-out','privacy-fixture-owner','privacy-third@example.invalid','privacy-third',1),
 ('privacy-shared-self','privacy-fixture-owner','privacy-owner@example.invalid','privacy-fixture-owner',1),
 ('privacy-shared-unrelated','privacy-third','privacy-other@example.invalid','privacy-fixture-other',1);`);
 await db.query(`CREATE ROLE sd_privacy_fixture_runtime;
 GRANT USAGE ON SCHEMA public TO sd_privacy_fixture_runtime;
 GRANT SELECT ON users,sessions TO sd_privacy_fixture_runtime;
 GRANT SELECT,INSERT ON support_requests TO sd_privacy_fixture_runtime;
 GRANT SELECT,INSERT,UPDATE ON limits TO sd_privacy_fixture_runtime;
 CREATE ROLE sd_privacy_fixture_operator;
 GRANT USAGE ON SCHEMA public TO sd_privacy_fixture_operator;
 GRANT SELECT (id,user_id,category,subject,details,status) ON support_requests TO sd_privacy_fixture_operator;
 GRANT SELECT (user_id) ON sessions,institution_room_members,learning_records,award_records,production_payment_orders TO sd_privacy_fixture_operator;
 GRANT SELECT (id) ON users TO sd_privacy_fixture_operator;
 GRANT SELECT (user_id) ON connect_preferences,leaderboard_members,notification_devices,notifications,account_avatars TO sd_privacy_fixture_operator;
 GRANT SELECT (requester_id,recipient_id) ON family_links,connect_contacts TO sd_privacy_fixture_operator;
 GRANT SELECT (creator,recipient) ON conversations TO sd_privacy_fixture_operator;
 GRANT SELECT (sender) ON messages TO sd_privacy_fixture_operator;
 GRANT SELECT (sender_id) ON institution_room_messages TO sd_privacy_fixture_operator;
 GRANT SELECT (owner_id) ON storage_files TO sd_privacy_fixture_operator;
 GRANT SELECT (reporter_id) ON institution_message_reports TO sd_privacy_fixture_operator;
 GRANT SELECT (moderator_id) ON institution_moderator_decisions TO sd_privacy_fixture_operator;
 GRANT SELECT (reviewer_id) ON institution_appeal_decisions TO sd_privacy_fixture_operator;`);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port+'/v1/auth/me';
 const path='/privacy/requests';
 const get=(headers)=>fetch(base+path,{headers});
 const post=(headers,value,where=path)=>fetch(base+where,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(value)});
 assert.equal((await get()).status,401);
 assert.equal((await get(bearer(expired))).status,401);
 assert.equal((await get({...bearer(owner),Origin:'https://untrusted.example.invalid'})).status,403);
 assert.equal((await post(bearer(owner),{kind:'delete',confirmed:false})).status,400);
 assert.equal((await post(bearer(owner),{kind:'delete',confirmed:true,userId:'other'})).status,400);
 assert.equal((await post(bearer(owner),{kind:'other',confirmed:true})).status,400);
 assert.equal((await post(bearer(owner),{kind:'export',confirmed:true,details:'private data'})).status,400);
 assert.equal((await post(bearer(owner),{id:'796ddec0-817d-491e-a7b3-0c80fd8de602',category:'privacy',subject:'Account data export',details:'Authenticated owner requested an account data export.'},'/support/create')).status,400);
 const webHeaders={Origin:origin,'X-Schoolday-Client':'web',Cookie:'__Host-schoolday_session='+owner};
 const creation=await post(webHeaders,{kind:'delete',confirmed:true});
 assert.equal(creation.status,201,await creation.clone().text());
 assert.equal(creation.headers.get('cache-control'),'no-store');
 const initial=await creation.json();
 assert.equal(initial.request.status,'submitted');
 assert.equal(initial.request.kind,'delete');
 assert.equal(initial.alreadyOpen,false);
 await db.query("UPDATE support_requests SET status='in_review' WHERE id=$1",[initial.request.reference]);
 const repeat=await post(bearer(owner),{kind:'delete',confirmed:true});
 assert.equal(repeat.status,200);
 assert.deepEqual(await repeat.json(),{request:{...initial.request,status:'in_review'},alreadyOpen:true});
 const exports=await Promise.all([
  post(bearer(owner),{kind:'export',confirmed:true}),
  post(webHeaders,{kind:'export',confirmed:true})
 ]);
 assert.deepEqual(exports.map(r=>r.status).sort(),[200,201]);
 const exported=await Promise.all(exports.map(r=>r.json()));
 assert.equal(exported[0].request.reference,exported[1].request.reference);
 const data=await (await get(webHeaders)).json();
 assert.equal(data.requests.length,2);
 assert.deepEqual(Object.keys(data.requests[0]).sort(),['created','kind','reference','status']);
 assert.deepEqual(await (await get(bearer(other))).json(),{requests:[]});
 assert.equal(await (await get(webHeaders)).clone().json().then(r=>JSON.stringify(r).includes('example.invalid')),false);
 assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM users WHERE id LIKE 'privacy-fixture-%'")).rows[0].n),2);
 assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM sessions WHERE user_id LIKE 'privacy-fixture-%'")).rows[0].n),3);
 await db.query('SET ROLE sd_privacy_fixture_operator');
 const operator=await previewPrivacyRequest(db,initial.request.reference);
 assert.deepEqual({reference:operator.reference,kind:operator.kind,status:operator.status,complete:operator.complete},{reference:initial.request.reference,kind:'delete',status:'in_review',complete:false});
 assert.equal(operator.inventory.support,2);
 assert.equal(operator.inventory.auth,2);
 assert.equal('exportManifest' in operator,false);
 const preview=await previewPrivacyRequest(db,exported[0].request.reference);
 assert.deepEqual(preview.exportManifest.candidates,{
  profile:{rows:1,fields:['name','email','created']},
  discoveryPreferences:{rows:0,fields:['discoverable']},
  leaderboardPreferences:{rows:1,fields:['enabled']}
 });
 assert.equal(preview.exportManifest.reviewOnly,true);
 assert.deepEqual(Object.keys(preview.exportManifest.exclusions).sort(),['credentials','other','provider','shared']);
 assert.doesNotMatch(JSON.stringify(preview),/privacy-fixture-|example\.invalid|sensitive-|privacy-shared-/);
 for(const request of [operator,preview]){
  assert.equal(request.inventory.discoveryPreferences,0);
  assert.equal(request.inventory.leaderboardPreferences,1);
  assert.equal(request.complete,false);
 }
 await assert.rejects(db.query('SELECT discoverable FROM connect_preferences'),{code:'42501'});
 await assert.rejects(db.query('SELECT enabled FROM leaderboard_members'),{code:'42501'});
 assert.deepEqual(Object.fromEntries(['profile','deviceSubscriptions','notificationInbox','familyLinks','friendLinks','linkedConversations','profileAvatar'].map(key=>[key,operator.inventory[key]])),{
  profile:1,deviceSubscriptions:1,notificationInbox:1,familyLinks:2,friendLinks:2,linkedConversations:3,profileAvatar:0
 });
 assert.doesNotMatch(JSON.stringify(operator),/privacy-fixture-|example\.invalid|sensitive-|privacy-shared-/);
 await assert.rejects(db.query('SELECT subscription FROM notification_devices'),{code:'42501'});
 await assert.rejects(db.query('SELECT target_email FROM family_links'),{code:'42501'});
 await assert.rejects(previewPrivacyRequest(db,'658fb0df-7100-419e-bdcb-a172a15be3b7'));
 await assert.rejects(db.query("UPDATE support_requests SET status='closed' WHERE id=$1",[initial.request.reference]),{code:'42501'});
 await db.query('RESET ROLE');
 await db.query("UPDATE support_requests SET status='closed' WHERE id=$1",[initial.request.reference]);
 await assert.rejects(previewPrivacyRequest(db,initial.request.reference));
 const dry=await expiredAuthRetention(db,{now:clock()});
 assert.deepEqual(dry,{mode:'dry-run',cutoff:clock(),sessions:1,challenges:2,limits:1});
 assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM sessions WHERE user_id LIKE 'privacy-fixture-%'")).rows[0].n),3);
 const applied=await expiredAuthRetention(db,{now:clock(),apply:true,batch:1});
 assert.deepEqual(applied,{mode:'applied',cutoff:clock(),sessions:1,challenges:1,limits:1});
 assert.deepEqual(await expiredAuthRetention(db,{now:clock(),apply:true}),{mode:'applied',cutoff:clock(),sessions:0,challenges:1,limits:0});
 assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM sessions WHERE user_id LIKE 'privacy-fixture-%'")).rows[0].n),2);
 assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM support_requests WHERE user_id LIKE 'privacy-fixture-%'")).rows[0].n),2);
 assert.equal((await db.query("SELECT id FROM challenges WHERE id LIKE 'privacy-%'")).rows[0].id,'privacy-live');
 assert.equal((await get(bearer(owner))).status,200);
 assert.equal((await db.query("SELECT 1 FROM notification_devices WHERE id='privacy-expired-device'")).rowCount,0);
 console.log('Schoolday privacy: authenticated request intake, privacy isolation and expired-row retention passed.');
}finally{
 if(server.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 await runtime.end();db.release();await pool.end();
}

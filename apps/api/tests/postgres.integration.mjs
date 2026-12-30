import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {communityFixtureDatabaseConfig} from './community-fixture-config.mjs';
import {createAccountRoutes} from '../src/accounts.mjs';
import {createApi} from '../src/server.mjs';
import {activityBalance} from '../src/activity-games.mjs';
import {notificationBrandJoin,notificationPresentation,apnsNotificationPayload} from '../src/notification-presentation.mjs';
import {hasVerifiedPurchaseAuthorization,recordVerifiedAdjustment,recordVerifiedPurchase} from '../src/production-settlement.mjs';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {migrate} from '../scripts/migrate-postgres.mjs';
test('PostgreSQL registration, reusable login codes, duplicate identity, atomic registration and logout',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const pool=new pg.Pool(databaseConfig(process.env,{allowLocalTest:true}));
  const mail=new Map(),email='pilot@example.invalid',other='duplicate@example.invalid';
  let now=Date.now();
  const routes=createAccountRoutes({pool,clock:()=>now,secret:'a'.repeat(64),allowedEmails:[email,other],origins:['https://app.schoolday.my'],sendCode:async(e,c)=>mail.set(e,c)});
  const server=createApi({pool,accountRoutes:routes,registrationEnabled:true,origins:['https://app.schoolday.my'],mode:'production'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end()});
  const call=async(path,data,token)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});return {status:r.status,data:await r.json()}};
  const register={email,fullName:'Synthetic adult tester',nric:'900101010099',adult:true,consent:true};
  assert.equal((await call('/v1/auth/register',{...register,consent:false})).status,400);
  const start=await call('/v1/auth/register',register);assert.equal(start.status,200);
  const code=mail.get(email);let requestId=start.data.requestId;
  assert.equal((await call('/v1/auth/verify',{requestId,code:code==='000000'?'000001':'000000'})).status,400);
  const attempts=await pool.query('SELECT attempts FROM challenges WHERE id=$1',[requestId]);assert.equal(Number(attempts.rows[0].attempts),1);
  const originalExpiry=now+30*86400000;now+=11*60000;
  const resend=await call('/v1/auth/register',register);assert.equal(resend.status,200);assert.equal(mail.get(email),code);assert.notEqual(resend.data.requestId,requestId);
  const repeated=(await pool.query('SELECT expires,attempts FROM challenges WHERE id=$1',[resend.data.requestId])).rows[0];assert.equal(Number(repeated.expires),originalExpiry);assert.equal(Number(repeated.attempts),1);requestId=resend.data.requestId;
  const results=await Promise.all([call('/v1/auth/verify',{requestId,code}),call('/v1/auth/verify',{requestId,code})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  const session=results.find(r=>r.status===200).data;
  assert.equal(session.expiresAt,now+30*86400000);
  const restore=async(token)=>fetch('http://127.0.0.1:'+server.address().port+'/v1/auth/session',{headers:{Authorization:'Bearer '+token}});
  assert.equal((await restore(session.token)).status,200);
  const row=(await pool.query('SELECT nric_digest FROM users WHERE id=$1',[session.user.id])).rows[0];assert.equal(row.nric_digest.length,64);assert.notEqual(row.nric_digest,register.nric);
  assert.equal((await call('/v1/auth/register',{...register,email:other})).status,200);assert.equal(mail.has(other),false);
  assert.equal((await call('/v1/auth/startup-quiz',{})).status,401);
  const quiz=await call('/v1/auth/startup-quiz',{},session.token);
  assert.equal(quiz.status,200);assert.equal(quiz.data.balance,100);
  assert.equal(quiz.data.settled,false);assert.equal('correct' in quiz.data,false);
  const [a,b]=quiz.data.prompt.match(/\d+/g).map(Number);
  const answer=a+b;
  const attempt={slot:quiz.data.slot,answer};
  const scored=await Promise.all([call('/v1/auth/startup-quiz/answer',attempt,session.token),call('/v1/auth/startup-quiz/answer',attempt,session.token)]);
  for(const v of scored){assert.equal(v.status,200);assert.equal(v.data.delta,1);assert.equal(v.data.balance,101);}
  assert.equal((await call('/v1/auth/startup-quiz',{},session.token)).data.settled,true);
  now+=300000;
  const next=await call('/v1/auth/startup-quiz',{},session.token);
  assert.equal(next.data.balance,101);assert.equal(next.data.settled,false);
  const [x,y]=next.data.prompt.match(/\d+/g).map(Number);
  const wrong=await call('/v1/auth/startup-quiz/answer',{slot:next.data.slot,answer:next.data.options.find(n=>n!==x+y)},session.token);
  assert.equal(wrong.status,200);assert.equal(wrong.data.correct,false);assert.equal(wrong.data.delta,-1);assert.equal(wrong.data.balance,100);
  now+=300000;
  const skipped=await call('/v1/auth/startup-quiz',{},session.token);
  assert.equal(skipped.data.balance,100);assert.equal(skipped.data.settled,false);
  assert.equal((await pool.query('SELECT COUNT(*) FROM startup_quiz_attempts WHERE user_id=$1',[session.user.id])).rows[0].count,'2');
  assert.equal((await pool.query('SELECT COUNT(*) FROM point_ledger WHERE user_id=$1',[session.user.id])).rows[0].count,'0');
  const richer=await call('/v1/auth/startup-quiz/v2',{},session.token);
  assert.equal(richer.status,200);assert.equal(richer.data.settled,false);
  assert.equal('correctAnswer' in richer.data,false);assert.equal('explanation' in richer.data,false);
  assert.equal(typeof richer.data.options[0].text,'string');
  const richerAttempt={slot:richer.data.slot,bankVersion:richer.data.bankVersion,questionId:richer.data.id,answer:richer.data.options[0].id};
  assert.equal((await call('/v1/auth/startup-quiz/v2/answer',{...richerAttempt,questionId:'wrong'},session.token)).status,400);
  const pair=await Promise.all([call('/v1/auth/startup-quiz/v2/answer',richerAttempt,session.token),call('/v1/auth/startup-quiz/v2/answer',richerAttempt,session.token)]);
  assert.deepEqual(pair.map(r=>r.data.alreadySettled).sort(),[false,true]);
  assert.equal(pair[0].data.balance,pair[1].data.balance);
  assert.equal((await call('/v1/auth/startup-quiz',{},session.token)).data.settled,true);
  assert.equal((await call('/v1/auth/logout',{},session.token)).status,200);
  assert.equal((await pool.query('SELECT count(*) FROM sessions WHERE user_id=$1',[session.user.id])).rows[0].count,'0');
  assert.equal((await restore(session.token)).status,401);
  const pending=await call('/v1/auth/register',{...register,email:other,nric:'900101010098'});
  assert.equal(pending.status,200);assert.ok(mail.get(other));
  const closedRoutes=createAccountRoutes({pool,secret:'a'.repeat(64),allowedEmails:[],registrationEnabled:false,restrictLogin:false,origins:[],sendCode:async(e,c)=>mail.set(e,c)});
  const closedServer=createApi({pool,accountRoutes:closedRoutes,mode:'production'});
  await new Promise(resolve=>closedServer.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{closedServer.closeAllConnections();await new Promise(resolve=>closedServer.close(resolve))});
  const closed=async(path,data)=>{const r=await fetch('http://127.0.0.1:'+closedServer.address().port+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});return {status:r.status,data:await r.json()}};
  assert.equal((await closed('/v1/auth/register',register)).status,403);
  assert.equal((await closed('/v1/auth/verify',{requestId:pending.data.requestId,code:mail.get(other)})).status,400);
  const login=await closed('/v1/auth/login',{email});assert.equal(login.status,200);assert.equal(mail.get(email),code);
  const firstLogin=await closed('/v1/auth/verify',{requestId:login.data.requestId,code});assert.equal(firstLogin.status,200);assert.equal(firstLogin.data.welcomePointsGranted,0);
  const anotherLogin=await closed('/v1/auth/verify',{requestId:login.data.requestId,code});assert.equal(anotherLogin.status,200);assert.equal(anotherLogin.data.user.id,session.user.id);assert.notEqual(anotherLogin.data.token,firstLogin.data.token);
  const sentAgain=await call('/v1/auth/login',{email});assert.equal(sentAgain.status,200);assert.equal(mail.get(email),code);
  const retained=(await pool.query('SELECT expires,attempts FROM challenges WHERE id=$1',[sentAgain.data.requestId])).rows[0];assert.equal(Number(retained.expires),originalExpiry);assert.equal(Number(retained.attempts),1);
  assert.equal((await call('/v1/auth/verify',{requestId:sentAgain.data.requestId,code})).status,200);
  now=originalExpiry;
  assert.equal((await call('/v1/auth/verify',{requestId:sentAgain.data.requestId,code})).status,400);
  const renewed=await call('/v1/auth/login',{email});assert.equal(renewed.status,200);
  const fresh=(await pool.query('SELECT expires,attempts FROM challenges WHERE id=$1',[renewed.data.requestId])).rows[0];assert.equal(Number(fresh.expires),now+30*86400000);assert.equal(Number(fresh.attempts),0);
  const renewedSession=await call('/v1/auth/verify',{requestId:renewed.data.requestId,code:mail.get(email)});assert.equal(renewedSession.status,200);
  assert.equal((await call('/v1/auth/login-code/revoke',{},renewedSession.data.token)).status,200);
  assert.equal((await call('/v1/auth/verify',{requestId:renewed.data.requestId,code:mail.get(email)})).status,400);
});

test('public registration accepts new emails without approval and preserves login-code and duplicate protections',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const pool=new pg.Pool(databaseConfig(process.env,{allowLocalTest:true}));
  const mail=new Map();
  const routes=createAccountRoutes({pool,secret:'a'.repeat(64),allowedEmails:[],registrationMode:'public',registrationEnabled:true,restrictLogin:false,origins:['https://app.schoolday.my'],sendCode:async(e,c)=>mail.set(e,c)});
  const server=createApi({pool,accountRoutes:routes,registrationEnabled:true,registrationMode:'public',mode:'production',origins:['https://app.schoolday.my']});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end()});
  const base='http://127.0.0.1:'+server.address().port;
  const call=async(path,data)=>{const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://app.schoolday.my'},body:JSON.stringify(data)});return {status:r.status,data:await r.json()}};
  assert.equal((await(await fetch(base+'/v1/auth/status')).json()).registrationMode,'public');
  const register={email:'public@example.invalid',fullName:'Synthetic public account',nric:'910101010088',adult:true,consent:true};
  assert.equal((await call('/v1/auth/register',{...register,consent:false})).status,400);
  assert.equal(mail.size,0);
  const start=await call('/v1/auth/register',register);assert.equal(start.status,200);
  const code=mail.get(register.email);assert.match(code,/^\d{6}$/);
  assert.equal((await pool.query('SELECT id FROM users WHERE email=$1',[register.email])).rowCount,0);
  assert.equal((await call('/v1/auth/verify',{requestId:start.data.requestId,code:code==='000000'?'000001':'000000'})).status,400);
  const verified=await call('/v1/auth/verify',{requestId:start.data.requestId,code});assert.equal(verified.status,200);
  assert.equal(verified.data.user.email,register.email);
  assert.equal((await call('/v1/auth/verify',{requestId:start.data.requestId,code})).status,400);
  mail.clear();
  assert.equal((await call('/v1/auth/register',{...register,email:'another-public@example.invalid'})).status,200);
  assert.equal(mail.size,0);
  assert.equal((await call('/v1/auth/register',{...register,nric:'910101010087'})).status,200);
  assert.equal(mail.size,0);
  const login=await call('/v1/auth/login',{email:register.email});assert.equal(login.status,200);assert.equal(mail.get(register.email),code);
  assert.equal((await call('/v1/auth/verify',{requestId:login.data.requestId,code:mail.get(register.email)})).status,200);
  // A valid younger user can register without an adult assertion; forged assertions never grant adult eligibility.
  const minorYear=new Date().getUTCFullYear()-12;
  const minor={email:'public-minor@example.invalid',fullName:'Synthetic younger account',nric:String(minorYear%100).padStart(2,'0')+'0101010086',birthYear:minorYear,consent:true,adult:true};
  assert.equal((await call('/v1/auth/register',{...minor,birthYear:minorYear+1})).status,400);
  const minorStart=await call('/v1/auth/register',minor);assert.equal(minorStart.status,200);
  assert.match(mail.get(minor.email),/^\d{6}$/);
  const minorVerified=await call('/v1/auth/verify',{requestId:minorStart.data.requestId,code:mail.get(minor.email)});assert.equal(minorVerified.status,200);
  const minorRow=(await pool.query('SELECT nric_adult_confirmed FROM users WHERE id=$1',[minorVerified.data.user.id])).rows[0];assert.equal(minorRow.nric_adult_confirmed,false);
  const minorLogin=await call('/v1/auth/login',{email:minor.email});assert.equal(minorLogin.status,200);
  assert.equal((await call('/v1/auth/verify',{requestId:minorLogin.data.requestId,code:mail.get(minor.email)})).status,200);
});

test('PostgreSQL contact discovery requires unambiguous adults, opt-in and an unblocked pair',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const pool=new pg.Pool(databaseConfig(process.env,{allowLocalTest:true}));
  const mail=new Map();
  const routes=createAccountRoutes({pool,secret:'b'.repeat(64),registrationMode:'public',restrictLogin:false,messagingEnabled:true,institutionRoomsEnabled:true,sendCode:async(e,c)=>mail.set(e,c)});
  const server=createApi({pool,accountRoutes:routes,messagingEnabled:true,institutionRoomsEnabled:true,registrationEnabled:true,registrationMode:'public',mode:'production'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end()});
  const base='http://127.0.0.1:'+server.address().port;
  async function call(path,data,token){
    const r=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});
    return {status:r.status,data:await r.json()};
  }
  async function register(email,nric){
    const r=await call('/v1/auth/register',{email,nric,fullName:'Synthetic adult',adult:true,consent:true});
    const v=await call('/v1/auth/verify',{requestId:r.data.requestId,code:mail.get(email)});
    assert.equal(v.status,200);return v.data;
  }
  const a=await register('sender@example.invalid','900101010081');
  const b=await register('recipient@example.invalid','900101010082');
  const adults='SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS',students='SCHOOLDAY_VERIFIED_STUDENT_FRIEND_COHORTS';
  for(const key of [adults,students]){
    const original=process.env[key];
    t.after(()=>{if(original===undefined)delete process.env[key];else process.env[key]=original});
  }
  process.env[adults]=[a.user.email,b.user.email].join(',');
  process.env[students]='{}';
  const connect=(actor,op,data)=>call('/v1/auth/me/connect/'+op,data,actor.token);
  assert.equal((await connect(a,'contacts')).data.canInvite,true);
  const invite=()=>connect(a,'invite',{email:b.user.email});
  const list=async actor=>(await connect(actor,'contacts')).data.contacts;
  const receipt={status:200,data:{ok:true}};
  assert.deepEqual(await invite(),receipt);
  assert.deepEqual(await list(b),[]);
  assert.equal((await connect(b,'preferences',{discoverable:true})).status,200);
  assert.equal((await connect(a,'invite',{email:b.user.email,contacts:['extra@example.invalid']})).status,400);
  process.env[students]=JSON.stringify({[b.user.email]:'teen-16-17'});
  assert.equal((await connect(b,'preferences',{discoverable:true})).status,403);
  assert.deepEqual(await invite(),receipt);
  process.env[students]='{}';
  assert.deepEqual(await list(b),[]);
  assert.deepEqual(await invite(),receipt);
  const [request]=await list(b);
  assert.equal(request.status,'pending');
  assert.equal(request.outgoing,false);
  assert.equal('email' in request,false);
  const id=request.id;
  assert.equal((await connect(a,'contact',{id,action:'accept'})).status,409);
  assert.equal((await connect(b,'contact',{id,action:'accept'})).status,200);
  assert.equal((await list(a))[0].status,'accepted');
  assert.equal((await connect(b,'contact',{id,action:'block'})).status,200);
  assert.deepEqual(await invite(),receipt);
  assert.deepEqual(await list(a),[]);
  assert.deepEqual(await list(b),[]);
});

test('PostgreSQL private messaging enforces invitation recipient, membership and idempotent delivery',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const pool=new pg.Pool(databaseConfig(process.env,{allowLocalTest:true}));
  const mail=new Map();
  const fixtureOrigin='https://schoolday-ci.example.invalid';
  const routes=createAccountRoutes({pool,origins:[fixtureOrigin],secret:'b'.repeat(64),registrationMode:'public',restrictLogin:false,messagingEnabled:true,institutionRoomsEnabled:true,sendCode:async(e,c)=>mail.set(e,c)});
  const server=createApi({pool,origins:[fixtureOrigin],accountRoutes:routes,messagingEnabled:true,institutionRoomsEnabled:true,registrationEnabled:true,registrationMode:'public',mode:'production'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end()});
  const base='http://127.0.0.1:'+server.address().port;
  async function call(path,data,token,expectedAccount){
    const r=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{}),...(expectedAccount?{'X-Schoolday-Expected-Account':expectedAccount}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});
    return {status:r.status,data:await r.json()};
  }
  async function register(email,nric){
    const r=await call('/v1/auth/register',{email,nric,fullName:'Synthetic adult',adult:true,consent:true});
    const v=await call('/v1/auth/verify',{requestId:r.data.requestId,code:mail.get(email)});
    assert.equal(v.status,200);return v.data;
  }
  const a=await register('lan-a@example.invalid','900101010071');
  const b=await register('lan-b@example.invalid','900101010072');
  const stranger=await register('lan-c@example.invalid','900101010073');
  const oldVerified=process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS;
  process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS=[a.user.email,b.user.email,stranger.user.email].join(',');
  t.after(()=>{if(oldVerified===undefined)delete process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS;else process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS=oldVerified});
  assert.equal((await call('/v1/auth/status')).data.capabilities.institutionRooms,true);
  await pool.query("INSERT INTO institutions(id,name,kind) VALUES('test-school','Fixture School','school'),('test-university','Fixture University','university')");
  await pool.query("INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES('test-class','test-school','Class 5 Ruby','class'),('test-course','test-university','Research Methods','course')");
  await pool.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES('test-class',$1,'teacher',true),('test-class',$2,'parent',false),('test-course',$1,'student',true)",[a.user.id,b.user.id]);
  const roomList='/v1/rooms/list',roomPath='/v1/rooms/test-class/messages';
  assert.equal((await call(roomList)).status,401);
  assert.deepEqual((await call(roomList,undefined,stranger.token)).data.rooms,[]);
  assert.equal((await call(roomList,undefined,a.token)).data.rooms.length,2);
  const parent=(await call(roomList,undefined,b.token)).data.rooms;
  assert.equal(parent.length,1);assert.equal(parent[0].role,'parent');assert.equal(parent[0].canPost,false);
  assert.equal((await call('/v1/rooms/test-course/messages',undefined,b.token)).status,404);
  assert.equal((await call(roomPath,undefined,stranger.token)).status,404);
  const groupMessage={id:'96388e2c-763a-4580-b9a8-bcba13e85a01',text:'Fixture group message'};
  assert.equal((await call(roomPath,groupMessage,b.token)).status,403);
  assert.equal((await call(roomPath,groupMessage,stranger.token)).status,404);
  assert.deepEqual((await call(roomPath,undefined,a.token)).data.messages,[]);
  const posts=await Promise.all([call(roomPath,groupMessage,a.token),call(roomPath,groupMessage,a.token)]);
  assert.deepEqual(posts.map(r=>r.status),[200,200]);
  assert.equal((await call(roomPath,{...groupMessage,text:'changed'},a.token)).status,409);
  const preview=(await call(roomList,undefined,b.token)).data.rooms[0].lastMessage;
  assert.equal(preview.id,groupMessage.id);assert.equal(preview.text,groupMessage.text);assert.equal(preview.own,false);assert.ok(Number.isSafeInteger(preview.created));
  assert.equal((await call(roomList,undefined,a.token)).data.rooms.find(r=>r.id==='test-class').lastMessage.own,true);
  assert.deepEqual((await call(roomList,undefined,stranger.token)).data.rooms,[]);
  const history=(await call(roomPath,undefined,b.token)).data.messages;
  assert.equal(history.length,1);assert.equal(history[0].text,groupMessage.text);assert.equal(history[0].own,false);
  const notifications='/v1/auth/notifications';
  assert.equal((await call(notifications)).status,401);
  const groupAlerts=await call(notifications,undefined,b.token);
  assert.equal(groupAlerts.status,200);assert.equal(groupAlerts.data.unread,1);
  assert.equal(groupAlerts.data.items[0].kind,'group');
  assert.deepEqual(Object.keys(groupAlerts.data.items[0]).sort(),['body','created','id','kind','logoKey','read','title']);
  assert.equal((await call(notifications,undefined,a.token)).data.unread,0);
  assert.equal((await call(notifications,undefined,stranger.token)).data.unread,0);
  assert.equal((await call(notifications+'/read',{},b.token)).status,200);
  assert.equal((await call(notifications,undefined,b.token)).data.unread,0);
  const actions=roomPath+'/'+groupMessage.id+'/actions';
  assert.equal((await call(actions,{action:'react',emoji:'👍'},stranger.token)).status,404);
  assert.equal((await call(actions,{action:'deleteForEveryone'},b.token)).status,403);
  assert.equal((await call(actions,{action:'react',emoji:'👍'},a.token)).status,200);
  assert.deepEqual((await call(roomPath,undefined,b.token)).data.messages[0].reactions,[{emoji:'👍',count:1,mine:false}]);
  assert.equal((await call(actions,{action:'react',emoji:'❤️'},a.token)).status,200);
  assert.deepEqual((await call(roomPath,undefined,a.token)).data.messages[0].reactions,[{emoji:'❤️',count:1,mine:true}]);
  assert.equal((await call(actions,{action:'react',emoji:null},a.token)).status,200);
  assert.deepEqual((await call(roomPath,undefined,a.token)).data.messages[0].reactions,[]);
  assert.equal((await call(actions,{action:'deleteForMe'},b.token)).status,200);
  assert.deepEqual((await call(roomPath,undefined,b.token)).data.messages,[]);
  assert.equal((await call(roomPath,undefined,a.token)).data.messages.length,1);
  assert.equal((await call(actions,{action:'deleteForEveryone'},a.token)).status,200);
  assert.equal((await call(roomList,undefined,b.token)).data.rooms[0].lastMessage,null);
  assert.deepEqual((await call(roomPath,undefined,b.token)).data.messages,[]);
  // Two visible messages let each verified room member reach the other's profile without exposing an email.
  const fromA='96388e2c-763a-4580-b9a8-bcba13e85a02',fromB='96388e2c-763a-4580-b9a8-bcba13e85a03';
  await pool.query("INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES($1,'test-class',$2,'Fixture friend A',$5),($3,'test-class',$4,'Fixture friend B',$5)",[fromA,a.user.id,fromB,b.user.id,Date.now()]);
  const aProfile=roomPath+'/'+fromB+'/friend',bProfile=roomPath+'/'+fromA+'/friend';
  assert.equal((await call(aProfile,undefined,a.token)).data.state,'none');
  assert.equal((await call(aProfile,undefined,stranger.token)).status,404);
  assert.equal((await call('/v1/chat/invite',{email:b.user.email},a.token)).status,403);
  assert.equal((await call(aProfile,{action:'chat'},a.token)).status,403);
  assert.equal((await call(aProfile,{action:'add'},a.token)).data.state,'outgoing');
  assert.equal((await call(aProfile,{action:'accept'},a.token)).status,409);
  assert.equal((await call(bProfile,undefined,b.token)).data.state,'incoming');
  assert.equal((await call(bProfile,{action:'accept'},b.token)).data.state,'accepted');
  assert.equal((await call(aProfile,undefined,a.token)).data.state,'accepted');
  await pool.query("UPDATE institution_room_members SET active=false WHERE room_id='test-class' AND user_id=$1",[b.user.id]);
  assert.equal((await call(roomPath,undefined,b.token)).status,404);
  assert.deepEqual((await call(roomList,undefined,b.token)).data.rooms,[]);

  assert.equal((await call('/v1/auth/status')).data.capabilities.privateSync,true);
  const invite=await call('/v1/chat/invite',{email:b.user.email},a.token);
  assert.equal(invite.status,200);
  const id=invite.data.conversationId,path='/v1/chat/'+id+'/messages';
  const preflight=await fetch(base+path,{method:'OPTIONS',headers:{Origin:fixtureOrigin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'x-schoolday-expected-account,content-type'}});
  assert.equal(preflight.status,204);
  assert.match(preflight.headers.get('access-control-allow-headers'),/x-schoolday-expected-account/i);
  assert.equal(preflight.headers.get('access-control-allow-origin'),fixtureOrigin);

  const list=token=>call('/v1/chat/list',undefined,token);
  assert.equal((await list()).status,401);
  assert.deepEqual((await list(stranger.token)).data.conversations,[]);
  const outgoing=(await list(a.token)).data.conversations;
  assert.equal(outgoing.length,1);assert.equal(outgoing[0].id,id);
  assert.equal(outgoing[0].peerEmail,b.user.fullName);assert.equal(outgoing[0].accepted,false);assert.equal(outgoing[0].incoming,false);
  const incoming=(await list(b.token)).data.conversations;
  assert.equal(incoming.length,1);assert.equal(incoming[0].id,id);
  assert.equal(incoming[0].peerEmail,a.user.fullName);assert.equal(incoming[0].incoming,true);
  assert.equal('ciphertext' in incoming[0],false);
  assert.equal((await call(path,undefined,a.token)).data.accepted,false);
  assert.equal((await call('/v1/chat/join',{conversationId:id},stranger.token)).status,404);
  assert.equal((await call(path,undefined,stranger.token)).status,404);
  assert.equal((await call(path,undefined)).status,401);
  assert.equal((await call('/v1/chat/join',{conversationId:id},b.token)).status,200);
  assert.equal((await call(path,undefined,a.token)).data.peerId,b.user.id);
  assert.equal((await list(a.token)).data.conversations[0].accepted,true);
  assert.equal((await list(b.token)).data.conversations[0].accepted,true);
  assert.deepEqual((await list(stranger.token)).data.conversations,[]);
  const payload={id:'c034e763-2490-4f7d-9ce7-e360133b8d1a',ciphertext:'ab'.repeat(40)};
  // Both accounts belong to this same conversation. A stale browser
  // cookie must not permit the former account's queued command to post as
  // the newly signed-in account, even when membership would allow it.
  assert.equal((await call(path,undefined,b.token,a.user.id)).status,409);
  assert.equal((await call(path,payload,b.token,a.user.id)).status,409);
  assert.equal((await call('/v1/chat/list',undefined,b.token,a.user.id)).status,409);
  const initial=await call(path+'?sync=1',undefined,a.token,a.user.id);
  assert.equal(initial.status,200);assert.deepEqual(initial.data.messages,[]);
  assert.match(initial.data.nextAfter,/^start\.[0-9a-f]{64}$/);
  assert.equal((await call(path+'?sync=1&sync=1',undefined,a.token)).status,400);
  assert.equal((await call(path+'?sync=1&page=1',undefined,a.token)).status,400);
  assert.equal((await call(path+'?sync=1&after='+initial.data.nextAfter,undefined,a.token)).status,400);
  const responses=await Promise.all([call(path,payload,a.token),call(path,payload,a.token)]);
  assert.deepEqual(responses.map(x=>x.status),[200,200]);
  assert.equal((await call(path,{...payload,ciphertext:'cd'.repeat(40)},a.token)).status,409);
  assert.equal((await call(path,payload,stranger.token)).status,404);
  const delta=await call(path+'?after='+initial.data.nextAfter,undefined,a.token,a.user.id);
  assert.equal(delta.status,200);assert.equal(delta.data.messages.length,1);
  assert.equal(delta.data.messages[0].id,payload.id);
  const snapshot=await call(path+'?sync=1',undefined,b.token,b.user.id);
  assert.equal(snapshot.status,200);assert.equal(snapshot.data.messages.length,1);
  assert.equal((await call(path+'?after='+snapshot.data.nextAfter,undefined,a.token,a.user.id)).status,400);
  const empty=await call(path+'?after='+delta.data.nextAfter,undefined,a.token,a.user.id);
  assert.deepEqual(empty.data.messages,[]);assert.equal(empty.data.nextAfter,delta.data.nextAfter);
  const inbox=await call(path,undefined,b.token);
  assert.equal(inbox.data.peerId,a.user.id);assert.equal(inbox.data.messages.length,1);
  assert.equal(inbox.data.messages[0].ciphertext,payload.ciphertext);
  assert.equal(inbox.data.messages[0].sender,a.user.id);
  const alerts=await call(notifications,undefined,b.token);
  assert.equal(alerts.data.unread,1);assert.equal(alerts.data.items.filter(x=>x.kind==='private').length,1);
  assert.equal((await call(notifications,undefined,stranger.token)).data.items.length,0);
  assert.equal((await call(notifications+'/test',{},b.token)).status,200);
  assert.equal((await call(notifications,undefined,b.token)).data.unread,2);
  await pool.query("UPDATE connect_contacts SET status='blocked' WHERE requester_id=$1 AND recipient_id=$2",[a.user.id,b.user.id]);
  assert.equal((await call(path,payload,a.token)).status,403);
  assert.equal((await call(path,undefined,b.token)).status,403);
  assert.deepEqual((await list(a.token)).data.conversations,[]);
  // Hold the same contact lock until authentication is completed, retire
  // the sender's session, then allow the deferred write to continue.
  await pool.query("UPDATE connect_contacts SET status='accepted' WHERE requester_id=$1 AND recipient_id=$2",[a.user.id,b.user.id]);
  const delayedPayload={id:randomUUID(),ciphertext:'ab'.repeat(40)};
  const blocker=await pool.connect();
  let deferred;
  try{
    await blocker.query('BEGIN');
    await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['contact:'+ [a.user.id,b.user.id].sort().join(':')]);
    deferred=call(path,delayedPayload,a.token,a.user.id);
    let waiting=false;
    for(let i=0;i<100;i++){
      const check=await pool.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'SELECT pg_advisory_xact_lock(hashtextextended%') AS waiting");
      if(check.rows[0].waiting){waiting=true;break}
      await delay(50);
    }
    assert.equal(waiting,true,'send must reach the contact lock before retirement');
    await pool.query('DELETE FROM sessions WHERE user_id=$1',[a.user.id]);
  }finally{await blocker.query('ROLLBACK');blocker.release()}
  assert.equal((await deferred).status,401);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM messages WHERE id=$1',[delayedPayload.id])).rows[0].n,0);
});

test('self-join community groups serialize first five admins and require four unique removal votes',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const pool=new pg.Pool(communityFixtureDatabaseConfig(process.env));
  const mail=new Map(),directory={institutions:[{id:'synthetic-community',name:'Synthetic community test',kind:'school'}]};
  const routes=createAccountRoutes({pool,secret:'c'.repeat(64),registrationMode:'public',restrictLogin:false,institutionRoomsEnabled:true,directory,sendCode:async(e,c)=>mail.set(e,c)});
  const server=createApi({pool,accountRoutes:routes,institutionRoomsEnabled:true,registrationEnabled:true,registrationMode:'public',mode:'production'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end()});
  const base='http://127.0.0.1:'+server.address().port;
  async function call(path,data,token){
    const r=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});
    return {status:r.status,data:await r.json()};
  }
  const accounts=[];
  for(let i=0;i<7;i++){
    const email='community-'+i+'@example.invalid';
    const start=await call('/v1/auth/register',{email,nric:'9001010101'+String(i).padStart(2,'0'),fullName:'Synthetic adult '+i,adult:true,consent:true});
    assert.equal(start.status,200,`Synthetic community registration ${i+1}/7 must succeed`);
    assert.match(mail.get(email)??'',/^\d{6}$/,`Synthetic community registration ${i+1}/7 must deliver a mock code`);
    const verified=await call('/v1/auth/verify',{requestId:start.data.requestId,code:mail.get(email)});
    assert.equal(verified.status,200,`Synthetic community verification ${i+1}/7 must succeed`);accounts.push(verified.data);
  }
  const join='/v1/rooms/community/join';
  assert.equal((await call(join,{institutionId:'unlisted'},accounts[0].token)).status,404);
  const joined=await Promise.all(accounts.slice(0,6).map(a=>call(join,{institutionId:'synthetic-community'},a.token)));
  assert.ok(joined.every(r=>r.status===200));assert.equal(joined.filter(r=>r.data.role==='administrator').length,5);
  const id=joined[0].data.roomId,path='/v1/rooms/'+id+'/community';
  assert.equal((await call(path,undefined,accounts[6].token)).status,404);
  const admins=accounts.filter((_,i)=>joined[i]?.data.role==='administrator');
  const member=accounts.find((_,i)=>joined[i]?.data.role==='member');
  assert.equal((await call(join,{institutionId:'synthetic-community'},member.token)).data.role,'member');
  await pool.query("UPDATE institutions SET name='Maktab Rendah Sains MARA Example' WHERE id='synthetic-community'");
  await pool.query("UPDATE institution_rooms SET name='Maktab Rendah Sains MARA Example' WHERE id=$1",[id]);
  const room=(await call('/v1/rooms/list',undefined,member.token)).data.rooms.find(r=>r.id===id);
  assert.equal(room.institutionId,'synthetic-community');
  assert.equal(room.institutionName,'MRSM Example');
  assert.equal(room.name,'MRSM Example');
  const groups='/v1/rooms/'+id+'/subgroups';
  const create=session=>({action:'create',name:'History',kind:'course',session});
  const admin=admins[0].token;
  assert.equal((await call(groups,create('2025'),member.token)).status,403);
  const first=await call(groups,create('2025'),admin);
  assert.equal(first.status,200);
  assert.equal((await call(groups,{action:'join',id:first.data.roomId},member.token)).status,200);
  const attempts=await Promise.all([1,2].map(()=>call(groups,create('2026'),admin)));
  assert.deepEqual(attempts.map(x=>x.status).sort(),[200,409]);
  for(const kind of ['standard','form','subject','faculty','department','programme','teacher','parent','alumni']){
    assert.equal((await call(groups,{action:'create',kind,name:'Synthetic '+kind},admin)).status,200);
  }
  const list=async()=> (await call(groups,undefined,member.token)).data.groups;
  const rows=await list();
  const old=rows.find(g=>g.session==='2025'),current=rows.find(g=>g.session==='2026');
  assert.ok(old.templateId && old.cohortId && old.sessionId);
  assert.equal(old.templateId,current.templateId);
  assert.notEqual(old.cohortId,current.cohortId);
  assert.notEqual(old.sessionId,current.sessionId);
  assert.equal(old.joined,true);
  assert.equal(current.joined,false);
  assert.equal(old.memberCount,2);
  assert.equal(current.memberCount,null);
  for(const kind of ['standard','form','subject','faculty','department','programme','teacher','parent','alumni']){
    assert.ok(rows.some(g=>g.kind===kind && !g.joined && g.memberCount===null));
  }
  assert.deepEqual(await list(),rows);
  const sync=async(known,token=member.token)=>call(groups,{action:'sync',known},token);
  for(const action of ['sync','join']){
    const mismatch=await fetch(base+groups,{method:'POST',headers:{Authorization:'Bearer '+member.token,
      'Content-Type':'application/json','X-Schoolday-Expected-Account':admins[0].user.id},
      body:JSON.stringify({action,known:[],id:current.id})});
    assert.equal(mismatch.status,409);
    assert.equal((await mismatch.text()).includes(current.name),false);
  }
  const snapshot=await sync([]);
  assert.equal(snapshot.status,200);
  assert.equal(snapshot.data.schema,1);
  assert.ok(Number.isSafeInteger(snapshot.data.sessionRemainingMs)&&snapshot.data.sessionRemainingMs>0);
  assert.deepEqual(snapshot.data.upserts.map(x=>x.group),rows);
  const known=snapshot.data.order;
  assert.deepEqual(known,snapshot.data.upserts.map(x=>x.revision));
  assert.deepEqual((await sync(known)).data.upserts,[]);
  assert.equal((await sync(known,accounts[6].token)).status,404);
  const hiddenRevision=known[rows.indexOf(current)];
  await pool.query('UPDATE subgroup_details SET private=true WHERE room_id=$1',[current.id]);
  try{
    const delta=(await sync(known)).data;
    assert.deepEqual(delta.tombstones,[hiddenRevision]);
    assert.deepEqual(delta.upserts,[]);
    assert.deepEqual(delta.order,known.filter(v=>v!==hiddenRevision));
    assert.ok(!JSON.stringify(delta).includes(current.id));
    assert.deepEqual((await sync(delta.order)).data.tombstones,[]);
  }finally{
    await pool.query('UPDATE subgroup_details SET private=false WHERE room_id=$1',[current.id]);
  }
  const events=await pool.query('SELECT action FROM subgroup_events WHERE room_id=$1 ORDER BY action',[old.id]);
  assert.deepEqual(events.rows,[{action:'create'},{action:'join'}]);
  await assert.rejects(pool.query('INSERT INTO subgroup_templates(institution_id,kind,purpose) VALUES($1,$2,$3)',['synthetic-community','course','history']),{code:'23505'});
  const message=randomUUID();
  await pool.query('INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES($1,$2,$3,$4,$5)',[message,old.id,admins[0].user.id,'fixture',Date.now()]);
  for(const account of [member,admins[1]]){
    await pool.query("INSERT INTO notifications(id,user_id,kind,source_id,created) VALUES($1,$2,'group',$3,$4)",[randomUUID(),account.user.id,message,Date.now()]);
    const inbox=await call('/v1/auth/notifications',undefined,account.token);
    assert.equal(inbox.status,200);
    assert.equal(inbox.data.items[0].title,account===member?'History · 2025':'Schoolday');
  }
  const prior=process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS;
  try{
    process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS='community-'+accounts.indexOf(admins[0])+'@example.invalid';
    assert.equal((await call(groups,{action:'close',id:old.id},admin)).status,200);
    assert.equal((await call(groups,{action:'join',id:old.id},admins[1].token)).status,409);
    const changed=(await sync(known)).data;
    assert.deepEqual(changed.tombstones,[known[rows.indexOf(old)]]);
    assert.equal(changed.upserts.length,1);
    assert.equal(changed.upserts[0].group.closed,true);
    const history=await list();
    assert.equal(history.find(g=>g.id===old.id).closed,true);
    assert.equal(history.find(g=>g.id===current.id).closed,false);
    const membership=await pool.query('SELECT active,can_post FROM institution_room_members WHERE room_id=$1 AND user_id=$2',[old.id,member.user.id]);
    assert.deepEqual(membership.rows,[{active:true,can_post:false}]);
  }finally{
    if(prior===undefined)delete process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS;
    else process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS=prior;
  }
  assert.equal((await call(path,{action:'removeVote',targetId:admins[0].user.id},member.token)).status,403);
  for(let i=1;i<5;i++){
    const action={action:'removeVote',targetId:admins[0].user.id};
    const r=await call(path,action,admins[i].token);assert.equal(r.status,200);assert.equal(r.data.removed,i===4);
    if(i===1)assert.equal((await call(path,action,admins[i].token)).data.votes,1);
  }
  const roster=(await call(path,undefined,member.token)).data.members;
  assert.equal(roster.find(m=>m.id===admins[0].user.id).role,'member');
  assert.equal(roster.find(m=>m.id===member.user.id).role,'administrator');
  assert.equal((await call(path,{action:'resign'},member.token)).status,200);
  assert.equal((await call(join,{institutionId:'synthetic-community'},member.token)).data.role,'member');
});

test('community registration fixture tolerates a bounded local database scheduling delay',{timeout:20000},async t=>{
 const config=communityFixtureDatabaseConfig(process.env);
 const pool=new pg.Pool({...config,application_name:'schoolday-community-delay-fixture'});
 const blocker=new pg.Client(config);
 const mail=new Map(),email='community-delay-'+randomUUID()+'@example.invalid';
 const routes=createAccountRoutes({pool,secret:'9'.repeat(64),registrationMode:'public',restrictLogin:false,sendCode:async(e,c)=>mail.set(e,c)});
 const server=createApi({pool,accountRoutes:routes,registrationEnabled:true,registrationMode:'public',mode:'production'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 await blocker.connect();
 t.after(async()=>{
  await blocker.query('ROLLBACK').catch(()=>{});
  await blocker.end();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end();
 });
 // Hold only the disposable fixture's rate ledger. Observe the actual wait
 // before releasing it, rather than assuming that the HTTP request started.
 await blocker.query('BEGIN');
 await blocker.query('LOCK TABLE limits IN ACCESS EXCLUSIVE MODE');
 const request=fetch('http://127.0.0.1:'+server.address().port+'/v1/auth/register',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({email,nric:'900101010198',fullName:'Synthetic delay fixture',adult:true,consent:true})
 });
 try{
  let waiting=false;
  const deadline=Date.now()+2500;
  while(Date.now()<deadline){
   await blocker.query('SELECT pg_stat_clear_snapshot()');
   const found=await blocker.query("SELECT 1 FROM pg_stat_activity WHERE application_name='schoolday-community-delay-fixture' AND wait_event_type='Lock'");
   if(found.rowCount){waiting=true;break}
   await delay(20);
  }
  assert.equal(waiting,true,'registration must be waiting on the fixture lock');
  // Longer than the production pool's 3-second client timeout, shorter than
  // the explicit 10-second test-only budget. The response must still be 200.
  await delay(3300);
 }finally{await blocker.query('ROLLBACK')}
 const response=await request;
 assert.equal(response.status,200,'synthetic registration must survive bounded fixture delay');
 assert.match(mail.get(email)??'',/^\d{6}$/,'the same registration must deliver a mock code');
});

test('joined-room offline metadata uses exact current account, session and active membership only',async t=>{
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 const pool=new pg.Pool(databaseConfig(process.env,{allowLocalTest:true}));
 const secret='e'.repeat(64),origin='https://app.schoolday.my';
 let now=Date.now();
 const accounts=['joined-metadata-owner','joined-metadata-stranger'];
 const tokens=[randomBytes(32).toString('hex'),randomBytes(32).toString('hex'),randomBytes(32).toString('hex')];
 const sessionDigest=token=>createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
 const school='joined-metadata-school',otherSchool='joined-metadata-other';
 const parent='community-'+randomBytes(32).toString('hex'),group='subgroup-'+randomUUID(),unjoined='subgroup-'+randomUUID(),closed='subgroup-'+randomUUID(),other='subgroup-'+randomUUID(),legacy='joined-metadata-legacy';
 for(const id of accounts)await pool.query('INSERT INTO users(id,name,email,nric_digest,created) VALUES($1,$2,$3,$1,$4)',[id,'Synthetic offline metadata',id+'@example.invalid',now]);
 for(const [i,token] of tokens.entries())await pool.query('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[sessionDigest(token),accounts[i===1?1:0],now+600000]);
 await pool.query("INSERT INTO institutions(id,name,kind,logo_key) VALUES($1,'Synthetic school','school','smk'),($2,'Synthetic other school','school',NULL)",[school,otherSchool]);
 await pool.query("INSERT INTO institution_rooms(id,institution_id,name,kind,community_group) VALUES($1,$2,'Synthetic parent','wall',true),($3,$2,'Joined room','class',false),($4,$2,'Unjoined room','class',false),($5,$2,'Closed room','class',false),($6,$7,'No parent membership','class',false),($8,$2,'Provisioned room','class',false)",[parent,school,group,unjoined,closed,other,otherSchool,legacy]);
 await pool.query('INSERT INTO subgroup_details(room_id,private,closed) VALUES($1,true,false),($2,true,false),($3,true,true),($4,true,false)',[group,unjoined,closed,other]);
 for(const id of [parent,group,closed,other,legacy])await pool.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES($1,$2,'member',true)",[id,accounts[0]]);
 await pool.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES($1,$2,'member',true)",[parent,accounts[1]]);
 await pool.query('INSERT INTO subgroup_invites(room_id,user_id) VALUES($1,$2)',[unjoined,accounts[0]]);
 await pool.query('INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES($1,$2,$3,$4,$5)',[randomUUID(),group,accounts[0],'Synthetic private message',now]);
 const config={pool,secret,clock:()=>now,registrationEnabled:false,restrictLogin:false,institutionRoomsEnabled:true,origins:[origin],sendCode:async()=>{throw Error('No email expected')}};
 const off=createApi({pool,accountRoutes:createAccountRoutes(config),institutionRoomsEnabled:true,mode:'production',origins:[origin]});
 const server=createApi({pool,accountRoutes:createAccountRoutes({...config,offlineRoomMetadataEnabled:true}),institutionRoomsEnabled:true,mode:'production',origins:[origin]});
 for(const svc of [off,server])await new Promise(resolve=>svc.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{for(const svc of [off,server]){svc.closeAllConnections();await new Promise(resolve=>svc.close(resolve))}await pool.end()});
 const call=async({token=tokens[0],expected=accounts[0],known=[],cookie=false,svc=server,method='POST'}={})=>{
  const r=await fetch('http://127.0.0.1:'+svc.address().port+'/v1/rooms/joined-metadata/sync',{method,headers:{
   ...(cookie?{Origin:origin,'X-Schoolday-Client':'web',Cookie:'__Host-schoolday_session='+token}:{Authorization:'Bearer '+token}),
   'Content-Type':'application/json',...(expected===null?{}:{'X-Schoolday-Expected-Account':expected})},...(method==='POST'?{body:JSON.stringify({known})}:{})});
  assert.equal(r.headers.get('cache-control'),'no-store');
  return {status:r.status,data:await r.json()};
 };
 const disabledHealth=await (await fetch('http://127.0.0.1:'+off.address().port+'/health')).json();
 const enabledHealth=await (await fetch('http://127.0.0.1:'+server.address().port+'/health')).json();
 assert.notEqual(disabledHealth.capabilities.offlineRoomMetadata,true);
 assert.equal(enabledHealth.capabilities.offlineRoomMetadata,true);
 const wrongList=await fetch('http://127.0.0.1:'+server.address().port+'/v1/rooms/list',{headers:{Authorization:'Bearer '+tokens[0],'X-Schoolday-Expected-Account':accounts[1]}});
 assert.equal(wrongList.status,409);
 assert.equal((await call({svc:off})).status,404);
 assert.equal((await call({expected:null})).status,400);
 assert.equal((await call({expected:accounts[1]})).status,409);
 assert.equal((await call({method:'GET'})).status,405);
 const a=await call({cookie:true});
 assert.equal(a.status,200);
 assert.deepEqual(a.data.upserts.map(v=>v.room.id).sort(),[parent,group,legacy].sort());
 assert.equal(a.data.expiresAt-now,75000);
 assert.equal(a.data.account,accounts[0]);
 for(const secretValue of [tokens[0],sessionDigest(tokens[0]),unjoined,closed,other,'Synthetic private message','memberCount','canPost','role','invited'])assert.equal(JSON.stringify(a.data).includes(secretValue),false);
 assert.deepEqual((await call({known:a.data.order})).data.upserts,[]);
 const stranger=await call({token:tokens[1],expected:accounts[1],known:a.data.order});
 assert.equal(stranger.status,200);
 assert.deepEqual(stranger.data.upserts.map(v=>v.room.id),[parent]);
 assert.deepEqual(stranger.data.tombstones,a.data.order);
 assert.notEqual(stranger.data.scope,a.data.scope);
 const newSession=await call({token:tokens[2],known:a.data.order});
 assert.notEqual(newSession.data.scope,a.data.scope);
 assert.deepEqual(newSession.data.tombstones,a.data.order);
 await pool.query('UPDATE institution_room_members SET active=false WHERE room_id=$1 AND user_id=$2',[group,accounts[0]]);
 const b=await call({known:a.data.order});
 assert.deepEqual(b.data.tombstones,[a.data.upserts.find(v=>v.room.id===group).revision]);
 assert.equal(b.data.upserts.length,0);
 assert.equal(JSON.stringify(b.data).includes(group),false);
 await pool.query('UPDATE institution_room_members SET active=true WHERE room_id=$1 AND user_id=$2',[group,accounts[0]]);
 const c=await call({known:b.data.order});
 assert.deepEqual(c.data.upserts.map(v=>v.room.id),[group]);
 await pool.query('UPDATE institution_room_members SET active=false WHERE room_id=$1 AND user_id=$2',[parent,accounts[0]]);
 const d=await call({known:c.data.order});
 assert.deepEqual(d.data.order,[a.data.upserts.find(v=>v.room.id===legacy).revision]);
 assert.equal(d.data.tombstones.length,2);
 await pool.query('UPDATE institutions SET active=false WHERE id=$1',[school]);
 const e=await call({known:d.data.order});
 assert.deepEqual(e.data.order,[]);assert.deepEqual(e.data.tombstones,d.data.order);
 await pool.query('UPDATE sessions SET expires=$1 WHERE digest=$2',[now+1000,sessionDigest(tokens[0])]);
 assert.equal((await call()).data.expiresAt,now+1000);
 now+=1000;assert.equal((await call()).status,401);
 await pool.query('DELETE FROM sessions WHERE digest=$1',[sessionDigest(tokens[2])]);
 assert.equal((await call({token:tokens[2]})).status,401);
});

test('activity balance supports databases before quiz and games are installed',async()=>{
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 const db=new pg.Client(databaseConfig(process.env,{allowLocalTest:true}));
 await db.connect();
 try{
  await db.query('BEGIN');
  await db.query('SET LOCAL search_path=pg_temp');
  await db.query('CREATE TEMP TABLE users(id text PRIMARY KEY)');
  assert.equal(await activityBalance(db,'earlier-fixture'),0);
  await db.query(`CREATE TEMP TABLE startup_quiz_attempts(user_id text,slot bigint,delta bigint,created bigint);
   INSERT INTO startup_quiz_attempts VALUES('earlier-fixture',1,-1,1),('other-fixture',1,1,1)`);
  assert.equal(await activityBalance(db,'earlier-fixture'),-1);
  assert.equal(await activityBalance(db,'other-fixture'),1);
 }finally{try{await db.query('ROLLBACK')}finally{await db.end()}}
});
test('welcome points granted once and concurrent tic-tac-toe winning moves settle exactly once',async t=>{
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 const pool=new pg.Pool({...databaseConfig(process.env,{allowLocalTest:true}),query_timeout:10000});
 const mail=new Map(),routes=createAccountRoutes({pool,secret:'d'.repeat(64),registrationMode:'public',restrictLogin:false,sendCode:async(e,c)=>mail.set(e,c)});
 const server=createApi({pool,accountRoutes:routes,registrationEnabled:true,registrationMode:'public',mode:'production'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end()});
 async function call(path,data,token){const r=await fetch('http://127.0.0.1:'+server.address().port+path,{method:data===undefined?'GET':'POST',headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});return {status:r.status,data:await r.json()}}
 async function register(i){const email='tic-'+i+'@example.invalid';const start=await call('/v1/auth/register',{email,nric:'9001010102'+String(i).padStart(2,'0'),fullName:'Game tester '+i,adult:true,consent:true});const v=await call('/v1/auth/verify',{requestId:start.data.requestId,code:mail.get(email)});assert.equal(v.status,200);assert.equal(v.data.welcomePointsGranted,100);return v.data.token}
 const a=await register(1),b=await register(2),c=await register(3);
 const root='/v1/auth/games/tic',id='ac1d0000-0000-4000-8000-000000000001';
 const bal=async token=>{const r=await call('/v1/auth/activity-points',undefined,token);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.balance};
 assert.equal(await bal(a),100);assert.equal(await bal(b),100);

 const paymentRoot='/v1/auth/payments';
 assert.equal((await call(paymentRoot)).status,401);
 const paymentView=await call(paymentRoot,undefined,a);
 assert.equal(paymentView.status,200);assert.equal(paymentView.data.balance,0);assert.equal(paymentView.data.packages.length,10);
 assert.equal((await call(paymentRoot+'/stripe/checkout',{productId:'points_100',orderId:'ac1d0000-0000-4000-8000-000000000021'},a)).status,403);
 assert.equal((await call(paymentRoot+'/google/verify',{productId:'points_100',token:'fake_token'},a)).status,403);
 assert.equal((await call(paymentRoot+'/apple/verify',{productId:'points_100',transactionId:'123'},a)).status,403);
 const awards='/v1/auth/awards';
 assert.equal((await call(awards+'/wallet',undefined)).status,401);
 const wallet=await call(awards+'/wallet',undefined,a);assert.equal(wallet.status,200);assert.equal(wallet.data.balance,100);assert.equal(wallet.data.history[0].kind,'welcome');assert.equal(wallet.data.history[0].delta,100);
 const record={id:'ac1d0000-0000-4000-8000-000000000099',kind:'credentials',title:'Example certificate',organization:'Example institution',details:'Self-reported',status:'recorded'};
 assert.equal((await call(awards+'/save',{...record,status:'verified'},a)).status,400);
 assert.equal((await call(awards+'/save',record,a)).status,200);
 assert.equal((await call(awards+'/save',{...record,title:'Edited certificate'},a)).status,200);
 assert.equal((await call(awards+'/records',undefined,a)).data.records[0].title,'Edited certificate');
 assert.deepEqual((await call(awards+'/records',undefined,b)).data.records,[]);
 assert.equal((await call(awards+'/save',record,b)).status,409);
 assert.equal((await call(awards+'/delete',{id:record.id},b)).status,200);
 assert.equal((await call(awards+'/records',undefined,a)).data.records.length,1);
 assert.equal((await call(awards+'/delete',{id:record.id},a)).status,200);
 assert.deepEqual((await call(awards+'/records',undefined,a)).data.records,[]);
 for(const [i,kind,status] of [[1,'portfolio','completed'],[2,'career','applied']]){
  const item={...record,id:'ac1d0000-0000-4000-8000-00000000009'+i,kind,status};assert.equal((await call(awards+'/save',item,a)).status,200);
 }
 assert.equal((await call(awards+'/records',undefined,a)).data.records.length,2);

 assert.equal((await call(root+'/create',{id},a)).status,200);
 assert.equal((await call(root+'/join',{id},a)).status,400);
 assert.equal((await call(root+'/join',{id},b)).status,200);
 assert.equal((await call(root+'/'+id,undefined,c)).status,404);
 assert.equal((await call(root+'/move',{id,index:0,revision:0},b)).status,409);
 for(const [rev,index,token] of [[0,0,a],[1,3,b],[2,1,a],[3,4,b]])assert.equal((await call(root+'/move',{id,index,revision:rev},token)).status,200);
 const hold=await pool.connect();
 let duplicateMoves;
 try{
  await hold.query('BEGIN');
  await hold.query('SELECT id FROM tic_tac_toe_games WHERE id=$1 FOR UPDATE',[id]);
  const winningMove={id,index:2,revision:4};
  duplicateMoves=Promise.allSettled([call(root+'/move',winningMove,a),call(root+'/move',winningMove,a)]);
  // Make both requests reach the locked row before either can settle.
  const deadline=Date.now()+5000;
  let waiting=0;
  do{
   await hold.query('SELECT pg_stat_clear_snapshot()');
   const {rows:[row]}=await hold.query(
    'SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type=$1 AND query=$2',
    ['Lock','SELECT * FROM tic_tac_toe_games WHERE id=$1 FOR UPDATE']);
   waiting=row.waiting;
   if(waiting===2)break;
   await delay(20);
  }while(Date.now()<deadline);
  assert.equal(waiting,2,'both winning-move requests must contend on the database row');
 }finally{
  try{await hold.query('ROLLBACK')}finally{hold.release()}
 }
 const moves=(await duplicateMoves).map(result=>{
  assert.equal(result.status,'fulfilled');
  return result.value;
 });
 assert.deepEqual(moves.map(move=>move.status).sort(),[200,409]);
 const accepted=moves.find(move=>move.status===200).data;
 assert.equal(accepted.game.result,'X');
 assert.equal(accepted.game.revision,5);
 assert.equal(accepted.balance,101);
 const persisted=await call(root+'/'+id,undefined,a);
 assert.equal(persisted.data.game.result,'X');
 assert.equal(persisted.data.game.revision,5);
 assert.equal(await bal(a),101);assert.equal(await bal(b),99);assert.equal(await bal(c),100);
 assert.equal((await call(awards+'/wallet',undefined,a)).data.balance,101);
 assert.equal((await call(awards+'/wallet',undefined,b)).data.balance,99);
 assert.equal((await call(root+'/move',{id,index:8,revision:5},a)).status,409);
 assert.equal(await bal(a),101);assert.equal(await bal(b),99);
 const draw='ac1d0000-0000-4000-8000-000000000002';
 assert.equal((await call(root+'/create',{id:draw},a)).status,200);
 const cutoverRoutes=createAccountRoutes({pool,secret:'d'.repeat(64),registrationMode:'public',restrictLogin:false,sendCode:async(e,c)=>mail.set(e,c),worldCutover:true});
 const cutoverServer=createApi({pool,accountRoutes:cutoverRoutes,registrationEnabled:true,registrationMode:'public',mode:'production'});
 await new Promise(resolve=>cutoverServer.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{cutoverServer.closeAllConnections();await new Promise(resolve=>cutoverServer.close(resolve))});
 async function afterCutover(path,data,token){const r=await fetch('http://127.0.0.1:'+cutoverServer.address().port+path,{method:data===undefined?'GET':'POST',headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});return {status:r.status,data:await r.json()}}
 const refused='ac1d0000-0000-4000-8000-000000000003';
 assert.equal((await afterCutover(root+'/create',{id:refused},a)).status,410);
 assert.equal((await pool.query('SELECT id FROM tic_tac_toe_games WHERE id=$1',[refused])).rowCount,0);
 assert.equal((await afterCutover(root+'/create',{id:draw},a)).status,200);
 assert.equal((await afterCutover(root+'/create',{id:draw},c)).status,404);
 const history=await afterCutover(root+'/list',undefined,a);
 assert.equal(history.status,200);assert.equal(history.data.newGamesAllowed,false);
 assert.equal(history.data.games.find(g=>g.id===id).result,'X');assert.equal(history.data.balance,101);
 assert.equal((await afterCutover(root+'/join',{id:draw},b)).status,200);
 for(const [rev,index,token] of [[0,0,a],[1,1,b],[2,2,a],[3,4,b],[4,3,a],[5,5,b],[6,7,a],[7,6,b],[8,8,a]])assert.equal((await afterCutover(root+'/move',{id:draw,index,revision:rev},token)).status,200);
 assert.equal((await call(root+'/'+draw,undefined,a)).data.game.result,'draw');
 assert.equal(await bal(a),101);assert.equal(await bal(b),99);
 const login=await call('/v1/auth/login',{email:'tic-1@example.invalid'});
 const re=await call('/v1/auth/verify',{requestId:login.data.requestId,code:mail.get('tic-1@example.invalid')});
 assert.equal(re.data.welcomePointsGranted,0);assert.equal(await bal(re.data.token),101);


 const rank=awards+'/leaderboard';
 assert.equal((await call(rank,undefined)).status,401);
 const initial=(await call(rank,undefined,a)).data;
 assert.equal(initial.automatic,true);
 assert.ok(initial.leaders.some(r=>r.fullName==='GAME TESTER 1'&&r.points===101));
 assert.equal((await call(rank+'/visibility',{enabled:'true'},a)).status,400);
 // Earn a real fixture point so the viewer does not tie with unrelated
 // 100-point registrations and fall outside the ten displayed accounts.
 const rankQuiz=await call('/v1/auth/startup-quiz',{},c);
 assert.equal(rankQuiz.status,200);
 const [left,right]=rankQuiz.data.prompt.match(/\d+/g).map(Number);
 const rankAward=await call('/v1/auth/startup-quiz/answer',{slot:rankQuiz.data.slot,answer:left+right},c);
 assert.equal(rankAward.status,200);
 assert.equal(rankAward.data.delta,1);
 assert.equal(await bal(c),101);
 const leaders=(await call(rank,undefined,c)).data.leaders;
 // Top ten includes every account; unverified peers use session-scoped display names.
 const {rows:[{count:participantCount}]}=await pool.query('SELECT count(*)::int AS count FROM users');
 assert.ok(participantCount>=3);
 assert.equal(leaders.length,Math.min(participantCount,10));
 assert.deepEqual(leaders.map(r=>r.rank),leaders.map((_,i)=>i+1));
 assert.ok(leaders.every((r,i)=>i===0||leaders[i-1].points>=r.points));
 assert.ok(leaders.some(r=>r.fullName==='GAME TESTER 3'&&r.points===101));
 assert.ok(leaders.some(r=>r.fullName.startsWith('Learner ')));
 assert.ok(leaders.every(r=>r.institutions.length===0&&r.displayName===r.fullName&&(r.fullName==='GAME TESTER 3'||r.fullName==='Learner '+r.id.slice(0,6).toUpperCase())));
 assert.deepEqual(Object.keys(leaders[0]).sort(),['displayName','fullName','id','institutions','points','publicProfile','rank']);
 assert.ok(leaders.every(r=>r.publicProfile===false));
 assert.equal((await call(rank+'/profile/'+leaders[0].id,undefined,c)).data.profile.points,leaders[0].points);
 assert.equal((await call(rank+'/profile/'+leaders[0].id,undefined,a)).status,404);
 assert.equal((await call(rank+'/visibility',{enabled:false},a)).data.automatic,true);
 assert.deepEqual((await call(rank,undefined,c)).data.leaders,leaders);
 // 104 synthetic quiz results make recent history a strict subset of the
 // ledger. The same viewer also has an O win and unrelated sandbox credits.
 const {rows:pointsAccounts}=await pool.query("SELECT id,email FROM users WHERE email IN ('tic-1@example.invalid','tic-2@example.invalid') ORDER BY email");
 const [first,second]=pointsAccounts.map(r=>r.id);
 const pointsAt=Date.now()+1000;
 await pool.query(`INSERT INTO startup_quiz_attempts(user_id,slot,correct,delta,created)
  SELECT $1,-n,n<=76,CASE WHEN n<=76 THEN 1 ELSE -1 END,$2::bigint+n FROM generate_series(1,104) n`,[first,pointsAt]);
 await pool.query(`INSERT INTO tic_tac_toe_games(id,player_x,player_o,result,created,updated)
  VALUES('activity-parity-o-win',$1,$2,'O',$3,$3)`,[second,first,pointsAt]);
 await pool.query(`INSERT INTO sandbox_payment_orders(id,user_id,product_id,credits,amount_sen,provider,status,created)
  VALUES('activity-parity-paid',$1,'points_100',100,1000,'stripe','paid',$2)`,[first,pointsAt]);
 await pool.query(`INSERT INTO sandbox_payment_ledger(order_id,kind,delta,created)
  VALUES('activity-parity-paid','credit',100,$1)`,[pointsAt]);
 const bounded=await call(awards+'/wallet',undefined,a);
 assert.equal(bounded.status,200);
 assert.equal(bounded.data.history.length,100);
 assert.ok(bounded.data.history.every(r=>r.kind==='quiz'));
 assert.equal(bounded.data.history.reduce((subtotal,r)=>subtotal+r.delta,0),44);
 assert.equal(bounded.data.balance,150);
 assert.equal(await bal(a),150);
 assert.equal((await call(rank,undefined,a)).data.leaders.find(r=>r.fullName==='GAME TESTER 1').points,150);
 assert.equal(await bal(b),98);
 const otherWallet=(await call(awards+'/wallet',undefined,b)).data;
 assert.equal(otherWallet.balance,98);
 assert.equal(otherWallet.history.find(r=>r.id==='activity-parity-o-win').delta,-1);
 const learn='/v1/auth/learn';
 const study={id:'ac1d0000-0000-4000-8000-000000000077',kind:'tasks',title:'Synthetic task',subject:'Science',notes:'Private note',link:'https://example.invalid/resource',dueDate:'2027-01-01',status:'pending'};
 assert.equal((await call(learn+'/records',undefined)).status,401);
 assert.equal((await call(learn+'/save',{...study,link:'javascript:alert(1)'},a)).status,400);
 assert.equal((await call(learn+'/save',{...study,dueDate:'2027-02-30'},a)).status,400);
 assert.equal((await call(learn+'/save',study,a)).status,200);
 assert.equal((await call(learn+'/save',{...study,status:'completed'},a)).status,200);
 assert.equal((await call(learn+'/save',study,b)).status,409);
 assert.deepEqual((await call(learn+'/records',undefined,b)).data.records,[]);
 assert.equal((await call(learn+'/delete',{id:study.id},b)).status,200);
 assert.equal((await call(learn+'/records',undefined,a)).data.records.length,1);
 assert.deepEqual((await call(learn+'/progress',undefined,a)).data.counts.find(r=>r.kind==='tasks'),{kind:'tasks',total:1,done:1});
 assert.equal((await call(learn+'/delete',{id:study.id},a)).status,200);
 assert.deepEqual((await call(learn+'/records',undefined,a)).data.records,[]);

 const me='/v1/auth/me';
 assert.equal((await call(me+'/settings',undefined)).status,401);
 const settings=await call(me+'/settings',undefined,a);
 assert.equal(settings.status,200);assert.equal(settings.data.sessions.length,2);
 assert.equal(settings.data.sessions.filter(s=>s.current).length,1);
 assert.ok(settings.data.sessions.every(s=>!('digest' in s)&&!('token' in s)));
 assert.equal((await call(me+'/sessions/revoke-others',{},a)).data.revoked,1);
 assert.equal((await call(me+'/settings',undefined,re.data.token)).status,401);
 assert.equal((await call(me+'/settings',undefined,a)).data.sessions.length,1);
 assert.equal((await call(me+'/settings',undefined,b)).status,200);
 assert.equal((await call(me+'/family/invite',{email:'tic-1@example.invalid'},a)).status,400);
 await pool.query("INSERT INTO institutions(id,name,kind) VALUES('family-fixture-school','Family Fixture School','school')");
 await pool.query("INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES('family-fixture-class','family-fixture-school','Family Fixture Class','class')");
 await pool.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post) SELECT 'family-fixture-class',id,'student',true FROM users WHERE email='tic-2@example.invalid'");
 assert.equal((await call(me+'/family/invite',{email:'tic-2@example.invalid'},a)).status,200);
 const outgoing=(await call(me+'/family',undefined,a)).data.links[0];
 assert.equal(outgoing.status,'pending');assert.equal(outgoing.outgoing,true);
 assert.deepEqual(outgoing.institutions,[]);
 const incoming=(await call(me+'/family',undefined,b)).data.links[0];
 assert.equal(incoming.id,outgoing.id);assert.equal(incoming.outgoing,false);
 assert.deepEqual((await call(me+'/family',undefined,c)).data.links,[]);
 assert.equal((await call(me+'/family/respond',{id:outgoing.id,action:'accept'},a)).status,409);
 assert.equal((await call(me+'/family/respond',{id:outgoing.id,action:'accept'},c)).status,404);
 assert.equal((await call(me+'/family/respond',{id:outgoing.id,action:'accept'},b)).status,200);
 const approved=(await call(me+'/family',undefined,a)).data.links[0];
 assert.equal(approved.status,'accepted');assert.deepEqual(approved.institutions,['Family Fixture School']);
 assert.deepEqual((await call(me+'/family',undefined,b)).data.links[0].institutions,[]);
 assert.equal((await call(me+'/family/respond',{id:outgoing.id,action:'revoke'},b)).status,200);
 assert.equal((await call(me+'/family',undefined,a)).data.links[0].status,'revoked');
 assert.deepEqual((await call(me+'/family',undefined,a)).data.links[0].institutions,[]);
 assert.equal((await call(me+'/family/invite',{email:'tic-2@example.invalid'},a)).status,200);
 await pool.query('UPDATE family_links SET expires=0 WHERE id=$1',[outgoing.id]);
 assert.equal((await call(me+'/family',undefined,b)).data.links[0].status,'expired');
 assert.equal((await call(me+'/family/respond',{id:outgoing.id,action:'accept'},b)).status,409);
 const ticket={id:'ac1d0000-0000-4000-8000-000000000088',category:'safety',subject:'Test issue',details:'Synthetic support details'};
 assert.equal((await call(me+'/support/create',{...ticket,category:'invalid'},a)).status,400);
 assert.equal((await call(me+'/support/create',ticket,a)).status,200);
 assert.equal((await call(me+'/support/create',ticket,a)).status,200);
 assert.equal((await call(me+'/support',undefined,a)).data.requests.length,1);
 assert.equal((await call(me+'/support',undefined,a)).data.requests[0].status,'submitted');
 assert.deepEqual((await call(me+'/support',undefined,b)).data.requests,[]);
 assert.equal((await call(me+'/support/create',ticket,b)).status,409);
});

test('one-time primary institution backfill preserves existing selections',async()=>{
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 const pool=new pg.Pool(databaseConfig(process.env,{allowLocalTest:true}));
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  await db.query('CREATE TEMP TABLE users (id text PRIMARY KEY, primary_institution_id text) ON COMMIT DROP');
  await db.query("INSERT INTO users VALUES ('null',NULL),('blank',''),('space','  '),('existing','my-upm'),('um','my-um')");
  const {readFile}=await import('node:fs/promises');
  const sql=await readFile(new URL('../migrations/029-default-primary-institution.sql',import.meta.url),'utf8');
  assert.equal((await db.query(sql)).rowCount,3);
  assert.equal((await db.query(sql)).rowCount,0);
  const rows=(await db.query('SELECT id,primary_institution_id FROM users ORDER BY id')).rows;
  assert.deepEqual(Object.fromEntries(rows.map(r=>[r.id,r.primary_institution_id])),{blank:'my-um',existing:'my-upm',null:'my-um',space:'my-um',um:'my-um'});
 }finally{try{await db.query('ROLLBACK')}finally{db.release();await pool.end()}}
});

test('email recovery consumes its code and atomically revokes only the recovered account’s previous sessions',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const config=databaseConfig(process.env,{allowLocalTest:true});
  assert.ok(config&&config.ssl===false&&['127.0.0.1','localhost'].includes(config.host));
  const pool=new pg.Pool(config);
  const email='recovery-owner@example.invalid',other='recovery-other@example.invalid',nativeEmail='recovery-native@example.invalid';
  const sent=new Map(),webOrigin='https://schoolday-recovery.example.invalid';
  let now=Date.now(),failReplacementSession=false,failedReplacementWrites=0;
  // Inject an ordinary application-visible write failure only in this test's
  // real PostgreSQL transaction, after recovery deletes but before replacement.
  const accountPool={
    query:pool.query.bind(pool),
    async connect(){
      const db=await pool.connect();
      return {
        query(sql,...args){
          if(failReplacementSession&&/^INSERT INTO sessions\b/i.test(sql)){
            failReplacementSession=false;
            failedReplacementWrites++;
            throw Error('Synthetic replacement-session write failed');
          }
          return db.query(sql,...args);
        },
        release:db.release.bind(db),
      };
    },
  };
  const routes=createAccountRoutes({pool:accountPool,clock:()=>now,secret:'f'.repeat(64),allowedEmails:[email,other,nativeEmail],origins:[webOrigin],
    sendCode:async(to,code,metadata)=>sent.set(to,{code,...metadata})});
  const server=createApi({pool,accountRoutes:routes,origins:[webOrigin],mode:'production'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end()});
  const origin='http://127.0.0.1:'+server.address().port;
  const call=async(path,data,token,{web=false,cookie}={})=>{
    const response=await fetch(origin+'/v1/auth/'+path,{method:data?'POST':'GET',
      headers:{...(data?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{}),
        ...(web?{Origin:webOrigin,'X-Schoolday-Client':'web'}:{}),...(cookie?{Cookie:cookie}:{})},
      ...(data?{body:JSON.stringify(data)}:{})});
    return {status:response.status,data:await response.json(),cookie:response.headers.get('Set-Cookie')};
  };
  const verify=(issued,code,options)=>call('verify',{requestId:issued.data.requestId,code},undefined,options);
  const web={web:true};
  function browserCookie(response){
    assert.equal(response.status,200);
    assert.equal(response.data.token,'cookie');
    assert.match(response.cookie,/^__Host-schoolday_session=[a-f0-9]{64}; Max-Age=2592000; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
    return response.cookie.split(';')[0];
  }
  const browserSession=cookie=>call('session',undefined,undefined,{...web,cookie});
  const register=async (email,nric)=>{
    const issued=await call('register',{email,nric,fullName:'Synthetic account',consent:true});
    assert.equal(issued.status,200);
    const verified=await verify(issued,sent.get(email).code);
    assert.equal(verified.status,200);
    return verified.data;
  };
  const first=await register(email,'900101010791');
  const unaffected=await register(other,'900101010792');
  const login=await call('login',{email}),loginCode=sent.get(email).code;
  const second=await verify(login,loginCode);
  assert.equal(second.status,200);
  const oldCookie=browserCookie(await verify(login,loginCode,web));
  assert.equal((await browserSession(oldCookie)).data.user.id,first.user.id);
  const unknown=await call('recover',{email:'not-registered-recovery@example.invalid'});
  assert.equal(unknown.status,200);
  assert.equal(sent.has('not-registered-recovery@example.invalid'),false);
  const original=await call('recover',{email});
  const {code,kind,expiresAt}=sent.get(email);
  assert.equal(original.data.message,unknown.data.message);
  assert.equal(kind,'recover');
  assert.equal(expiresAt,now+10*60*1000);
  assert.equal((await call('session',undefined,first.token)).status,200);
  now=expiresAt;
  assert.equal((await verify(original,code)).status,400);
  assert.equal((await call('session',undefined,first.token)).status,200);
  const requested=await call('recover',{email}), recoveryCode=sent.get(email).code;
  const results=await Promise.all([verify(requested,recoveryCode,web),verify(requested,recoveryCode,web)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  assert.equal(results.find(r=>r.status===400).cookie,null);
  const success=results.find(r=>r.status===200),replacement=success.data;
  const newCookie=browserCookie(success);
  assert.notEqual(newCookie,oldCookie);
  assert.equal(replacement.recovered,true);
  assert.equal(replacement.welcomePointsGranted,0);
  assert.equal(replacement.user.id,first.user.id);
  assert.equal((await call('session',undefined,first.token)).status,401);
  assert.equal((await call('session',undefined,second.data.token)).status,401);
  assert.equal((await verify(login,loginCode)).status,400);
  assert.equal((await call('session',undefined,unaffected.token)).status,200);
  assert.equal((await browserSession(oldCookie)).status,401);
  assert.equal((await browserSession(newCookie)).data.user.id,first.user.id);
  const logout=await call('logout',{},undefined,{...web,cookie:newCookie});
  assert.equal(logout.status,200);
  assert.match(logout.cookie,/^__Host-schoolday_session=; Max-Age=0; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  assert.equal((await browserSession(newCookie)).status,401);
  assert.equal((await call('session',undefined,unaffected.token)).status,200);

  await t.test('native recovery issues a bearer session without a web cookie',async()=>{
    const oldNative=await register(nativeEmail,'900101010793');
    const login=await call('login',{email:nativeEmail});
    assert.equal(login.status,200);
    const oldWebCookie=browserCookie(await verify(login,sent.get(nativeEmail).code,web));
    assert.equal((await call('session',undefined,oldNative.token)).status,200);
    assert.equal((await browserSession(oldWebCookie)).status,200);
    const requested=await call('recover',{email:nativeEmail});
    assert.equal(requested.status,200);
    const code=sent.get(nativeEmail).code;
    const response=await verify(requested,code);
    assert.equal(response.status,200);
    assert.equal(response.cookie,null);
    assert.equal(response.data.recovered,true);
    assert.equal(response.data.welcomePointsGranted,0);
    assert.match(response.data.token,/^[a-f0-9]{64}$/);
    assert.equal(response.data.user.id,oldNative.user.id);
    const restored=await call('session',undefined,response.data.token);
    assert.equal(restored.status,200);
    assert.equal(restored.cookie,null);
    assert.equal(restored.data.user.id,oldNative.user.id);
    assert.equal((await call('session',undefined,oldNative.token)).status,401);
    assert.equal((await browserSession(oldWebCookie)).status,401);
    assert.equal((await verify(requested,code)).status,400);
    assert.equal((await call('session',undefined,unaffected.token)).status,200);

    const newLogin=await call('login',{email:nativeEmail});
    assert.equal(newLogin.status,200);
    const stillCurrentCookie=browserCookie(await verify(newLogin,sent.get(nativeEmail).code,web));
    const retryRequest=await call('recover',{email:nativeEmail});
    assert.equal(retryRequest.status,200);
    const retryCode=sent.get(nativeEmail).code;
    failReplacementSession=true;
    const failed=await verify(retryRequest,retryCode,web);
    assert.equal(failReplacementSession,false,'the fixture must reach the session insertion exactly once');
    assert.equal(failedReplacementWrites,1);
    assert.deepEqual(failed,{status:500,data:{error:'Service unavailable'},cookie:null});
    assert.equal((await call('session',undefined,response.data.token)).status,200);
    assert.equal((await browserSession(stillCurrentCookie)).status,200);

    const retryResponse=await verify(retryRequest,retryCode,web);
    const retryCookie=browserCookie(retryResponse);
    assert.equal(retryResponse.data.recovered,true);
    assert.equal((await browserSession(retryCookie)).data.user.id,oldNative.user.id);
    assert.equal((await call('session',undefined,response.data.token)).status,401);
    assert.equal((await browserSession(stillCurrentCookie)).status,401);
    assert.equal((await verify(retryRequest,retryCode,web)).status,400);
    assert.equal((await call('session',undefined,unaffected.token)).status,200);
  });

  // A read must not silently extend another account's legitimate session.
  now=unaffected.expiresAt-1;
  const beforeExpiry=await call('session',undefined,unaffected.token);
  assert.equal(beforeExpiry.status,200);
  assert.equal(beforeExpiry.data.expiresAt,unaffected.expiresAt);
  assert.equal(beforeExpiry.data.user.id,unaffected.user.id);
  now=unaffected.expiresAt;
  const expired=await call('session',undefined,unaffected.token);
  assert.equal(expired.status,401);
  assert.equal(expired.cookie,null);
  assert.equal('user' in expired.data,false);
  assert.equal('token' in expired.data,false);
});


test('verified institution roles and guardian decisions are scoped and revocable',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const config=databaseConfig(process.env,{allowLocalTest:true});
  assert.ok(config&&config.ssl===false&&['127.0.0.1','localhost'].includes(config.host));
  const pool=new pg.Pool(config);
  const secret='c'.repeat(64),now=Date.now(),suffix=randomUUID();
  let currentTime=now;
  const actor=role=>({id:randomUUID(),token:randomBytes(32).toString('hex'),enrollment:randomUUID(),email:role+'.'+suffix+'@example.invalid'});
  const student=actor('student'),teacher=actor('teacher'),parent=actor('parent'),secondParent=actor('second-parent'),outsider=actor('outsider'),unknown=actor('unknown');
  const actors=[student,teacher,parent,secondParent,outsider,unknown];
  const a='fixture-a-'+suffix,b='fixture-b-'+suffix,roomA=a+'-class',roomB=b+'-class',roomACourse=a+'-course';
  const guardian=randomUUID(),otherGuardian=randomUUID(),secondGuardian=randomUUID();
  const routes=createAccountRoutes({pool,clock:()=>currentTime,secret,registrationEnabled:false,registrationMode:'closed',restrictLogin:false,institutionRoomsEnabled:true,sendCode:async()=>{throw Error('Email is not part of these fixtures')}});
  const server=createApi({pool,accountRoutes:routes,institutionRoomsEnabled:true,mode:'production'});
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    try{
      await pool.query('DELETE FROM institution_room_members WHERE room_id=ANY($1::text[])',[[roomA,roomB,roomACourse]]);
      await pool.query('DELETE FROM institution_rooms WHERE id=ANY($1::text[])',[[roomA,roomB,roomACourse]]);
      await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::text[])',[actors.map(x=>x.id)]);
      await pool.query('DELETE FROM users WHERE id=ANY($1::text[])',[actors.map(x=>x.id)]);
      await pool.query('DELETE FROM institutions WHERE id=ANY($1::text[])',[[a,b]]);
    }finally{await pool.end()}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port+'/v1/auth/institution-access';
  async function call(who,path,decision){
    const response=await fetch(origin+path,{method:decision?'POST':'GET',
      headers:{...(who?{Authorization:'Bearer '+who.token}:{}),...(decision?{'Content-Type':'application/json'}:{})},
      body:decision&&JSON.stringify(decision)});
    return{status:response.status,data:await response.json()};
  }
  for(const who of actors){
    await pool.query('INSERT INTO users(id,name,email,nric_digest,created) VALUES($1,$2,$3,$4,$5)',[who.id,'Synthetic fixture',who.email,who.id,now]);
    const digest=createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+who.token).digest('hex');
    await pool.query('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[digest,who.id,now+86400000]);
  }
  await pool.query("INSERT INTO institutions(id,name,kind) VALUES($1,'Fixture A','school'),($2,'Fixture B','school')",[a,b]);
  await pool.query("INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES($1,$2,'Class A','class'),($3,$4,'Class B','class')",[roomA,a,roomB,b]);
  for(const [who,school,role,age] of [[student,a,'student','minor'],[teacher,a,'teacher','adult'],[parent,a,'parent','adult'],[secondParent,a,'parent','adult'],[outsider,b,'parent','adult'],[unknown,a,'student','unknown']]){
    await pool.query('INSERT INTO institution_enrollments(id,institution_id,user_id,role,age_band,verified_at) VALUES($1,$2,$3,$4,$5,$6)',[who.enrollment,school,who.id,role,age,now-1000]);
  }
  await pool.query("INSERT INTO institution_room_members(room_id,user_id,role) VALUES($1,$2,'student'),($1,$3,'teacher'),($1,$4,'student'),($5,$2,'student')",[roomA,student.id,teacher.id,unknown.id,roomB]);
  const link='INSERT INTO institution_guardianships(id,institution_id,guardian_enrollment_id,student_enrollment_id,verified_at,expires_at) VALUES($1,$2,$3,$4,$5,$6)';
  await pool.query(link,[guardian,a,parent.enrollment,student.enrollment,now-500,now+100000]);
  await assert.rejects(pool.query(link,[otherGuardian,a,outsider.enrollment,student.enrollment,now-500,now+100000]),{code:'23503'});
  const list=school=>'/class-activities/'+school+'/rooms';
  const choice=decision=>({guardianshipId:guardian,scope:'class-activities',policyVersion:1,decision});

  assert.equal((await call(null,'/enrollments')).status,401);
  assert.deepEqual((await call(teacher,'/enrollments')).data.enrollments.map(x=>x.role),['teacher']);
  assert.equal((await call(student,list(a))).status,404);
  assert.equal((await call(unknown,list(a))).status,404);
  assert.equal((await call(parent,list(a))).status,404);
  assert.equal((await call(teacher,list(b))).status,404);
  assert.deepEqual((await call(teacher,list(a))).data.rooms.map(r=>r.id),[roomA]);
  assert.deepEqual((await call(outsider,'/guardianships')).data.guardianships,[]);
  assert.equal((await call(outsider,'/consent',choice('grant'))).status,404);
  assert.equal((await call(student,'/consent',choice('grant'))).status,404);
  assert.equal((await call(parent,'/consent',{...choice('grant'),policyVersion:2})).status,400);
  assert.equal((await call(parent,'/consent',choice('grant'))).status,200);
  assert.deepEqual((await call(student,list(a))).data.rooms.map(r=>r.id),[roomA]);
  assert.equal((await call(student,list(b))).status,404);
  assert.deepEqual((await call(parent,'/guardianships')).data.guardianships,[{id:guardian,institutionId:a,granted:true}]);
  assert.equal((await call(parent,'/consent',choice('revoke'))).status,200);
  assert.equal((await call(student,list(a))).status,404);
  assert.equal((await call(parent,'/consent',choice('grant'))).status,200);
  // Each verified guardian controls their own current grant. The last grant
  // ends at its relationship expiry, even with a still-valid student session.
  const secondExpiry=now+750;
  await pool.query(link,[secondGuardian,a,secondParent.enrollment,student.enrollment,now-500,secondExpiry]);
  const secondChoice={...choice('grant'),guardianshipId:secondGuardian};
  assert.equal((await call(secondParent,'/consent',secondChoice)).status,200);
  assert.deepEqual((await call(secondParent,'/guardianships')).data.guardianships,[
    {id:secondGuardian,institutionId:a,granted:true},
  ]);
  assert.equal((await call(parent,'/consent',choice('revoke'))).status,200);
  assert.deepEqual((await call(parent,'/guardianships')).data.guardianships,[
    {id:guardian,institutionId:a,granted:false},
  ]);
  assert.deepEqual((await call(student,list(a))).data.rooms.map(r=>r.id),[roomA]);
  currentTime=secondExpiry-1;
  assert.deepEqual((await call(student,list(a))).data.rooms.map(r=>r.id),[roomA]);
  currentTime=secondExpiry;
  assert.equal((await call(student,list(a))).status,404);
  assert.deepEqual((await call(secondParent,'/guardianships')).data.guardianships,[]);

  // Restore the first grant solely to preserve the existing operator test.
  assert.equal((await call(parent,'/consent',choice('grant'))).status,200);
  assert.deepEqual((await call(student,list(a))).data.rooms.map(r=>r.id),[roomA]);
  await pool.query('UPDATE institution_guardianships SET revoked_at=$2 WHERE id=$1',[guardian,currentTime]);
  assert.equal((await call(student,list(a))).status,404);
  assert.equal((await call(parent,'/consent',choice('grant'))).status,404);
  // Keep two verified roles for one authenticated account independent. The
  // member can be a teacher at A and study as an adult at B, but must not
  // gain B access before verification or lose B when the A role is revoked.
  const studyEnrollment=randomUUID(),studyVerifiedAt=now+1000;
  await pool.query(`INSERT INTO institution_enrollments(id,institution_id,user_id,role,age_band,verified_at)
    VALUES($1,$2,$3,'student','adult',$4)`,[studyEnrollment,b,teacher.id,studyVerifiedAt]);
  await pool.query("INSERT INTO institution_room_members(room_id,user_id,role) VALUES($1,$2,'student')",[roomB,teacher.id]);
  await pool.query("UPDATE institutions SET name='Sekolah Kebangsaan Example' WHERE id=$1",[a]);
  assert.deepEqual((await call(teacher,'/enrollments')).data.enrollments,[
    {institutionId:a,institutionName:'SK Example',role:'teacher'},
  ]);
  await pool.query("UPDATE institutions SET name='Fixture A' WHERE id=$1",[a]);
  currentTime=studyVerifiedAt-1;
  assert.equal((await call(teacher,list(b))).status,404);
  assert.deepEqual((await call(teacher,'/enrollments')).data.enrollments,[
    {institutionId:a,institutionName:'Fixture A',role:'teacher'},
  ]);
  currentTime=studyVerifiedAt;
  assert.deepEqual((await call(teacher,list(a))).data.rooms.map(r=>r.id),[roomA]);
  assert.deepEqual((await call(teacher,list(b))).data.rooms.map(r=>r.id),[roomB]);
  assert.deepEqual((await call(teacher,'/enrollments')).data.enrollments,[
    {institutionId:a,institutionName:'Fixture A',role:'teacher'},
    {institutionId:b,institutionName:'Fixture B',role:'student'},
  ]);
  // Revoke the requesting session after authentication but before the guarded
  // read. Another valid login for the same account must not authorize this one.
  const query=pool.query.bind(pool);
  const login=async token=>{
    const digest=createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
    await query('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[digest,teacher.id,now+86400000]);
    return digest;
  };
  for(const path of ['/enrollments',list(b)]){
    const device={...teacher,token:randomBytes(32).toString('hex')};
    const digest=await login(device.token);
    let revoked=false;
    pool.query=async(sql,...args)=>{
      const result=await query(sql,...args);
      if(!revoked&&sql.includes("to_regclass('public.institution_enrollments')")){
        await query('DELETE FROM sessions WHERE digest=$1',[digest]);
        revoked=true;
      }
      return result;
    };
    try{
      const response=await call(device,path);
      assert.ok(revoked);
      if(path==='/enrollments')assert.deepEqual(response.data.enrollments,[]);
      else assert.equal(response.status,404);
    }finally{pool.query=query}
    assert.equal((await call(teacher,path)).status,200);
  }
  // A teacher can also study at the same institution. Revoke the teacher
  // enrollment without changing the separately verified student assignment.
  await pool.query(`INSERT INTO institution_enrollments(id,institution_id,user_id,role,age_band,verified_at)
    VALUES($1,$2,$3,'student','adult',$4)`,[randomUUID(),a,teacher.id,currentTime]);
  await pool.query("INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES($1,$2,'Course A','course')",[roomACourse,a]);
  await pool.query("INSERT INTO institution_room_members(room_id,user_id,role) VALUES($1,$2,'student')",[roomACourse,teacher.id]);
  assert.deepEqual((await call(teacher,list(a))).data.rooms.map(r=>r.id),[roomA,roomACourse]);
  await pool.query('UPDATE institution_enrollments SET revoked_at=$2 WHERE id=$1',[teacher.enrollment,currentTime]);
  assert.deepEqual((await call(teacher,list(a))).data.rooms.map(r=>r.id),[roomACourse]);
  assert.deepEqual((await call(teacher,list(b))).data.rooms.map(r=>r.id),[roomB]);
  assert.deepEqual((await call(teacher,'/enrollments')).data.enrollments,[
    {institutionId:a,institutionName:'Fixture A',role:'student'},
    {institutionId:b,institutionName:'Fixture B',role:'student'},
  ]);
  await pool.query('UPDATE institution_room_members SET active=false WHERE room_id=$1 AND user_id=$2',[roomACourse,teacher.id]);
  const inactiveMembership=await call(teacher,list(a));
  assert.equal(inactiveMembership.status,200);
  assert.deepEqual(inactiveMembership.data.rooms,[]);
  assert.ok((await call(teacher,'/enrollments')).data.enrollments.some(e=>e.institutionId===a&&e.role==='student'));
  await pool.query('UPDATE institution_rooms SET active=false WHERE id=$1',[roomB]);
  assert.deepEqual((await call(teacher,list(b))).data.rooms,[],'A closed class must not remain visible through an active enrollment');
  // Keep both sessions and the relationship valid beyond the consent window.
  const renewal=randomUUID(),expiry=currentTime+365*24*60*60*1000;
  await pool.query('UPDATE sessions SET expires=$1 WHERE user_id IN ($2,$3)',[expiry+60000,parent.id,student.id]);
  await pool.query(link,[renewal,a,parent.enrollment,student.enrollment,currentTime,expiry+60000]);
  const renew={...choice('grant'),guardianshipId:renewal};
  assert.equal((await call(parent,'/consent',renew)).status,200);
  currentTime=expiry-1;
  assert.deepEqual((await call(student,list(a))).data.rooms.map(r=>r.id),[roomA]);
  assert.deepEqual((await call(parent,'/guardianships')).data.guardianships,[{id:renewal,institutionId:a,granted:true}]);
  currentTime=expiry;
  assert.equal((await call(student,list(a))).status,404);
  assert.deepEqual((await call(parent,'/guardianships')).data.guardianships,[{id:renewal,institutionId:a,granted:false}]);
  assert.equal((await call(parent,'/consent',renew)).status,200);
  assert.deepEqual((await call(student,list(a))).data.rooms.map(r=>r.id),[roomA]);
});

test('push opt-out, logout and device reassignment clear only the affected delivery queue across transports',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const config=databaseConfig(process.env,{allowLocalTest:true});
  assert.equal(config?.ssl,false,'notification lifecycle fixture requires local PostgreSQL');
  const project='schoolday-fixture';
  const localFetch=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async(input,...args)=>{
    assert.equal(new URL(input).hostname,'127.0.0.1','fixture must not contact providers');
    return localFetch(input,...args);
  });
  const env={
    SCHOOLDAY_VAPID_PUBLIC_KEY:'fixture-public',SCHOOLDAY_VAPID_PRIVATE_KEY:'fixture-private',
    SCHOOLDAY_VAPID_SUBJECT:'mailto:fixture@example.invalid',SCHOOLDAY_FCM_PROJECT_ID:project,
    SCHOOLDAY_FCM_SERVICE_ACCOUNT_BASE64:Buffer.from(JSON.stringify({type:'service_account',project_id:project,client_email:'fixture@schoolday-fixture.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nFIXTURE\n-----END PRIVATE KEY-----\n',token_uri:'https://oauth2.googleapis.com/token'})).toString('base64'),
    SCHOOLDAY_APNS_KEY_ID:'fixture',SCHOOLDAY_APNS_TEAM_ID:'fixture',SCHOOLDAY_APNS_KEY_PEM:'fixture',SCHOOLDAY_APNS_TOPIC:'invalid.schoolday.fixture',SCHOOLDAY_APNS_ENV:'sandbox'
  };
  for(const [key,value] of Object.entries(env)){
    const old=process.env[key];process.env[key]=value;
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old});
  }
  const pool=new pg.Pool(config);
  const secret='c'.repeat(64),now=Date.now(),users=[];
  const origin='https://schoolday.example.invalid';
  const routes=createAccountRoutes({pool,secret,clock:()=>now,origins:[origin],registrationEnabled:false,restrictLogin:false,sendCode:()=>{throw Error('Email disabled in fixture')}});
  const server=createApi({pool,accountRoutes:routes,origins:[origin],mode:'production'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    try{
      await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::text[])',[users]);
      await pool.query('DELETE FROM users WHERE id=ANY($1::text[])',[users]);
    }finally{await pool.end()}
  });
  const createUser=async()=>{
    const id=randomUUID();users.push(id);
    await pool.query('INSERT INTO users(id,name,email,nric_digest,created) VALUES($1,$2,$3,$1,$4)',[id,'Synthetic push fixture',id+'@example.invalid',now]);
    return id;
  };
  const createSession=async(id,platform)=>{
    const token=randomBytes(32).toString('hex');
    const digest=createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
    await pool.query('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[digest,id,now+3600000]);
    return {token,digest,platform};
  };
  const call=async(session,action,data={},status=200,expectedAccount)=>{
    const auth=session.platform==='web'?{Origin:origin,'X-Schoolday-Client':'web',Cookie:'__Host-schoolday_session='+session.token}:{Authorization:'Bearer '+session.token};
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/v1/auth/'+action,{method:'POST',headers:{...auth,'Content-Type':'application/json',...(expectedAccount===undefined?{}:{'X-Schoolday-Expected-Account':expectedAccount})},body:JSON.stringify(data)});
    assert.equal(r.status,status,action+': '+await r.text());
  };
  const notify=(session,action,data,status,expectedAccount)=>call(session,'notifications/'+action,data,status,expectedAccount);

  const preference=async(session)=>{
    const auth=session.platform==='web'?{Origin:origin,'X-Schoolday-Client':'web',Cookie:'__Host-schoolday_session='+session.token}:{Authorization:'Bearer '+session.token};
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/v1/auth/notifications',{headers:auth});
    assert.equal(r.status,200);
    const data=await r.json();
    assert.equal(data.institutionBranding,true);
    return [data.devices,data.showInstitution];
  };
  const count=async(session)=>{
    const {rows:[row]}=await pool.query('SELECT count(DISTINCT d.id)::int AS devices,count(j.id)::int AS deliveries FROM notification_devices d LEFT JOIN notification_deliveries j ON j.device_id=d.id WHERE d.session_digest=$1',[session.digest]);
    return [row.devices,row.deliveries];
  };
  for(const platform of ['web','android','ios'])await t.test(platform,async()=>{
    const user=await createUser(),otherUser=await createUser();
    const [session,untouched,replacement]=await Promise.all([createSession(user,platform),createSession(user,'android'),createSession(otherUser,platform)]);
    const suffix=randomBytes(20).toString('hex');
    const device=platform==='web'?{platform,subscription:{endpoint:'https://fcm.googleapis.com/fcm/send/'+suffix,keys:{p256dh:'A'.repeat(87),auth:'A'.repeat(22)}}}:{platform,token:suffix};
    const independent={platform:'android',token:randomBytes(20).toString('hex')};
    await notify(session,'register',{...device,institutionNamesDefault:true});
    await notify(untouched,'register',independent);
    assert.deepEqual(await preference(session),[1,true]);
    assert.deepEqual(await preference(untouched),[1,false]);
    await notify(session,'branding',{showInstitution:false});
    await notify(session,'register',{...device,institutionNamesDefault:true});
    assert.deepEqual(await preference(session),[1,false]);
    await notify(session,'branding',{showInstitution:true});
    assert.deepEqual(await preference(session),[1,true]);
    assert.deepEqual(await preference(untouched),[1,false]);
    await notify(session,'test');await notify(untouched,'test');
    assert.deepEqual(await count(session),[1,1]);assert.deepEqual(await count(untouched),[1,1]);
    // A stale Settings screen naming a prior account must not act on this
    // cookie/bearer session. Exercise the real authenticated route.
    await notify(session,'disable',{},409,otherUser);
    await notify(session,'register',device,409,otherUser);
    await notify(session,'branding',{showInstitution:false},409,otherUser);
    await notify(session,'test',{},409,otherUser);
    await notify(session,'read',{},409,otherUser);
    const auth=session.platform==='web'?{Origin:origin,'X-Schoolday-Client':'web',Cookie:'__Host-schoolday_session='+session.token}:{Authorization:'Bearer '+session.token};
    const inbox=expected=>fetch('http://127.0.0.1:'+server.address().port+'/v1/auth/notifications',{headers:{...auth,'X-Schoolday-Expected-Account':expected}});
    assert.equal((await inbox(otherUser)).status,409);
    const ownInbox=await inbox(user);assert.equal(ownInbox.status,200);
    assert.equal((await ownInbox.json()).devices,1);
    assert.deepEqual(await count(session),[1,1]);
    assert.deepEqual(await count(untouched),[1,1]);

    await notify(session,'disable',{},200,user);
    assert.deepEqual(await count(session),[0,0]);assert.deepEqual(await count(untouched),[1,1]);
    await notify(session,'test');
    assert.deepEqual(await count(session),[0,0]);

    await notify(session,'register',{...device,institutionNamesDefault:true});await notify(session,'test');
    assert.deepEqual(await preference(session),[1,true]);
    assert.deepEqual(await count(session),[1,1]);
    await notify(replacement,'register',{...device,institutionNamesDefault:true});
    assert.deepEqual(await preference(replacement),[1,false]);
    assert.deepEqual(await preference(session),[0,false]);
    assert.deepEqual(await preference(untouched),[1,false]);
    assert.deepEqual(await count(session),[0,0]);assert.deepEqual(await count(replacement),[1,0]);
    await notify(replacement,'test');
    assert.deepEqual(await count(replacement),[1,1]);
    await call(replacement,'logout');
    assert.deepEqual(await count(replacement),[0,0]);assert.deepEqual(await count(untouched),[1,1]);
    await notify(replacement,'register',device,401);
  });
});

test('notification branding rechecks subgroup and parent membership on disposable PostgreSQL',async()=>{
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 const config=databaseConfig(process.env,{allowLocalTest:true});
 assert.equal(config.ssl,false);
 const db=new pg.Client(config);await db.connect();
 const suffix=randomUUID(),institution='fixture-'+suffix,parent='community-'+suffix,subgroup='subgroup-'+suffix;
 const sender=randomUUID(),recipient=randomUUID(),message=randomUUID(),notice=randomUUID(),now=Date.now();
 try{
  await db.query('BEGIN');
  for(const id of [sender,recipient])await db.query('INSERT INTO users(id,name,email,nric_digest,created) VALUES($1,$2,$3,$1,$4)',[id,'Synthetic notification fixture',id+'@example.invalid',now]);
  await db.query("INSERT INTO institutions(id,name,kind) VALUES($1,'Fixture School','school')",[institution]);
  await db.query("INSERT INTO institution_rooms(id,institution_id,name,kind,community_group) VALUES($1,$3,'Community','wall',true),($2,$3,'History','course',false)",[parent,subgroup,institution]);
  await db.query("INSERT INTO subgroup_details(room_id,private,session) VALUES($1,true,'2026 Term 1')",[subgroup]);
  await db.query("INSERT INTO institution_room_members(room_id,user_id,role) VALUES($1,$3,'member'),($2,$3,'member')",[parent,subgroup,recipient]);
  await db.query("INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES($1,$2,$3,'Synthetic private body',$4)",[message,subgroup,sender,now]);
  await db.query("INSERT INTO notifications(id,user_id,kind,source_id,created) VALUES($1,$2,'group',$3,$4)",[notice,recipient,message,now]);
  const row=async()=> (await db.query(`SELECT n.kind,true AS show_institution,brand.* FROM notifications n ${notificationBrandJoin} WHERE n.id=$1`,[notice])).rows[0];
  const authorized=await row();
  assert.equal(authorized.institution_id,institution);
  assert.deepEqual(notificationPresentation(authorized),{title:'History · 2026 Term 1',body:'You have a new notification.',logoKey:'schoolday'});
  assert.equal(apnsNotificationPayload(authorized).conversationId,undefined,'unknown artwork must not enable an extension');
  const generic=async()=> {
   const r=await row();
   assert.equal(r.institution_id,null);
   assert.deepEqual(notificationPresentation(r),{title:'Schoolday',body:'You have a new notification.',logoKey:'schoolday'});
   assert.equal(apnsNotificationPayload(r).conversationId,undefined);
  };
  await db.query('UPDATE institution_room_members SET active=false WHERE room_id=$1 AND user_id=$2',[parent,recipient]);await generic();
  await db.query('UPDATE institution_room_members SET active=true WHERE room_id=$1 AND user_id=$2',[parent,recipient]);
  await db.query('UPDATE institution_room_members SET active=false WHERE room_id=$1 AND user_id=$2',[subgroup,recipient]);await generic();
  await db.query('UPDATE institution_room_members SET active=true WHERE room_id=$1 AND user_id=$2',[subgroup,recipient]);
  await db.query('UPDATE institution_room_messages SET hidden=true WHERE id=$1',[message]);await generic();
  await db.query('UPDATE institution_room_messages SET hidden=false WHERE id=$1',[message]);
  await db.query('UPDATE institution_rooms SET active=false WHERE id=$1',[parent]);await generic();
  await db.query('UPDATE institution_rooms SET active=true WHERE id=$1',[parent]);
  assert.equal(notificationPresentation(await row()).title,'History · 2026 Term 1');
 }finally{await db.query('ROLLBACK');await db.end()}
});

test('PostgreSQL receipt and refund writes serialize behind an uncommitted synthetic order',async t=>{
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 const pool=new pg.Pool({...databaseConfig(process.env,{allowLocalTest:true}),query_timeout:10000});
 t.after(()=>pool.end());
 const userId=randomUUID(),now=Date.now();
 await pool.query('INSERT INTO users(id,name,email,nric_digest,created) VALUES($1,$2,$3,$1,$4)',
  [userId,'Synthetic receipt fixture',userId+'@example.invalid',now]);
 // Direct database fixtures only: no checkout, providers or live receipts.
 const purchase={provider:'stripe',receiptId:'synthetic-'+userId,userId,productId:'points_100',credits:100,currency:'MYR',amountMinor:1000};
 const refund={provider:purchase.provider,receiptId:purchase.receiptId,eventId:'refund-'+userId,kind:'refund',cumulativeRefundMinor:250};
 const original=await pool.connect(),retry=await pool.connect(),adjust=await pool.connect();
 const inTransaction=async(db,work)=>{
  await db.query('BEGIN');
  try{const result=await work(db);await db.query('COMMIT');return result}
  catch(error){await db.query('ROLLBACK');throw error}
 };
 let order,contenders,committed=false;
 try{
  await original.query('BEGIN');
  order=await recordVerifiedPurchase(original,purchase,now);
  assert.equal(order.duplicate,false);
  assert.equal(order.retainedCredits,100);
  const backend=async db=>(await db.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const [retryPid,adjustPid]=await Promise.all([backend(retry),backend(adjust)]);
  contenders=Promise.allSettled([
   inTransaction(retry,db=>recordVerifiedPurchase(db,purchase,now+1)),
   inTransaction(adjust,db=>recordVerifiedAdjustment(db,refund,now+2)),
  ]);
  const deadline=Date.now()+5000;
  let blocked=false;
  do{
   const {rows:[state]}=await original.query(
    'SELECT cardinality(pg_blocking_pids($1))>0 AND cardinality(pg_blocking_pids($2))>0 AS blocked',[retryPid,adjustPid]);
   blocked=state.blocked;
   if(blocked)break;
   await delay(20);
  }while(Date.now()<deadline);
  assert.equal(blocked,true,'both transactions must be blocked before the original commits');
  await original.query('COMMIT');
  committed=true;
 }finally{
  try{
   if(!committed)await original.query('ROLLBACK');
  }finally{
   await contenders;
   original.release();retry.release();adjust.release();
  }
 }
 const [duplicate,adjustment]=(await contenders).map(result=>{
  if(result.status==='rejected')throw result.reason;
  return result.value;
 });
 assert.equal(duplicate.orderId,order.orderId);
 assert.equal(duplicate.duplicate,true);
 assert.deepEqual(adjustment,{duplicate:false,retainedCredits:75});
 const client=await pool.connect();
 try{
  assert.deepEqual(await inTransaction(client,db=>recordVerifiedPurchase(db,purchase,now+3)),
   {orderId:order.orderId,duplicate:true,retainedCredits:75});
  assert.deepEqual(await inTransaction(client,db=>recordVerifiedAdjustment(db,refund,now+4)),
   {duplicate:true,retainedCredits:75});
 }finally{client.release()}
 const {rows:[counts]}=await pool.query(`SELECT
  (SELECT count(*)::int FROM production_payment_orders WHERE provider=$1 AND receipt_id=$2) AS orders,
  (SELECT count(*)::int FROM production_payment_adjustments WHERE provider=$1 AND receipt_id=$2) AS adjustments,
  (SELECT count(*)::int FROM point_ledger WHERE user_id=$3) AS legacy,
  (SELECT count(*)::int FROM sandbox_payment_orders WHERE user_id=$3) AS sandbox`,[purchase.provider,purchase.receiptId,userId]);
 assert.deepEqual(counts,{orders:1,adjustments:1,legacy:0,sandbox:0});
});

test('failed PostgreSQL migration rolls back data and schema, then retries without reapplying earlier steps',async t=>{
 const config=databaseConfig(process.env,{allowLocalTest:true});
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 assert.ok(['127.0.0.1','localhost'].includes(config?.host)&&config.ssl===false,'disposable loopback database required');
 const schema='sd_migration_fixture_'+randomUUID().replaceAll('-','');
 const folder=await mkdtemp(join(tmpdir(),'schoolday-transaction-fixture-'));
 const directory=pathToFileURL(folder+sep);
 t.after(()=>rm(folder,{recursive:true,force:true}));
 const admin=new pg.Pool(config);
 const pool=new pg.Pool({...config,options:'-c search_path='+schema});
 let schemaCreated=false;
 t.after(async()=>{
  try{
   await pool.end();
   if(schemaCreated)await admin.query('DROP SCHEMA '+schema+' CASCADE');
  }finally{await admin.end()}
 });
 await admin.query('CREATE SCHEMA '+schema);
 schemaCreated=true;
 assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name,schema);

 const first='001-fixture.sql',second='002-follow-up.sql';
 const initial='CREATE TABLE migration_probe(value integer NOT NULL); INSERT INTO migration_probe VALUES (10);';
 const update='UPDATE migration_probe SET value=value+5; CREATE TABLE migration_probe_follow_up(id integer);';
 await writeFile(new URL(first,directory),initial);
 await writeFile(new URL(second,directory),update+" SELECT 'synthetic migration error'::integer;");
 const probe=async()=>({
  value:(await pool.query('SELECT value FROM migration_probe')).rows[0].value,
  followUp:(await pool.query("SELECT to_regclass('migration_probe_follow_up') IS NOT NULL AS exists")).rows[0].exists,
  recorded:(await pool.query('SELECT id FROM schema_migrations ORDER BY id')).rows.map(row=>row.id),
 });
 await assert.rejects(migrate(pool,{directory}),{code:'22P02'});
 assert.deepEqual(await probe(),{value:10,followUp:false,recorded:[first]});

 await writeFile(new URL(second,directory),update);
 await migrate(pool,{directory});
 const finished={value:15,followUp:true,recorded:[first,second]};
 assert.deepEqual(await probe(),finished);
 await migrate(pool,{directory});
 assert.deepEqual(await probe(),finished);

 await writeFile(new URL(first,directory),initial+' UPDATE migration_probe SET value=999;');
 await assert.rejects(migrate(pool,{directory}),/Migration checksum mismatch: 001-fixture\.sql/);
 assert.deepEqual(await probe(),finished);
});

test('local PostgreSQL enforces starting time, expiry, account scope and revocation for web checkout authorization',async t=>{
 const config=databaseConfig(process.env,{allowLocalTest:true});
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 assert.ok(['127.0.0.1','localhost'].includes(config?.host)&&config.ssl===false,'disposable loopback database required');
 const pool=new pg.Pool(config);
 t.after(()=>pool.end());
 const adult=randomUUID(),pending=randomUUID(),other=randomUUID(),missing=randomUUID(),now=Date.now();
 for(const [id,adultConfirmed] of [[adult,true],[pending,false],[other,false]]){
  await pool.query(
   'INSERT INTO users(id,name,email,nric_digest,created,nric_adult_confirmed) VALUES($1,$2,$3,$1,$4,$5)',
   [id,'Synthetic authorization fixture',id+'@example.invalid',now,adultConfirmed]);
 }
 const web=(id,time=now)=>hasVerifiedPurchaseAuthorization(pool,id,time,'stripe');
 assert.equal(await web(missing),false);
 assert.equal(await web(adult),true);
 assert.equal(await web(pending),false);
 const authorize=(id,start,expiry)=>pool.query(
  'INSERT INTO production_payment_authorizations(user_id,verified_at,expires_at) VALUES($1,$2,$3)',[id,start,expiry]);

 await authorize(pending,now+10,now+20);
 assert.equal(await web(pending,now+9),false);
 assert.equal(await web(pending,now+10),true);
 assert.equal(await web(other,now+10),false,'one account must not inherit another grant');
 assert.equal(await web(pending,now+19),true);
 assert.equal(await web(pending,now+20),false);

 await authorize(adult,now,now+100);
 assert.equal(await web(adult,now+99),true);
 assert.equal(await web(adult,now+100),false,'an expired restriction must not fall back to the adult grant');
 await authorize(other,now,now+100);
 await pool.query('UPDATE production_payment_authorizations SET revoked_at=$2 WHERE user_id=$1',[adult,now+30]);
 assert.equal(await web(adult,now+30),false);
 assert.equal(await web(other,now+30),true,'revoking one account must not revoke another');

 // The helper must not write orders or start checkout.
 const {rows:[{count}]}=await pool.query('SELECT count(*)::int AS count FROM production_payment_orders WHERE user_id=ANY($1)',[[adult,pending,other]]);
 assert.equal(count,0);
});

test('room poll creation retries safely after its deadline',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const config=databaseConfig(process.env,{allowLocalTest:true});
  assert.ok(config&&config.ssl===false&&['127.0.0.1','localhost'].includes(config.host));
  const pool=new pg.Pool(config),secret='d'.repeat(64);
  const school='fixture-poll-'+randomUUID(),room=school+'-class';
  const author=randomUUID(),recipient=randomUUID(),pollId=randomUUID(),expiredId=randomUUID(),device=randomUUID();
  const started=Date.UTC(2026,0,1),deadline=started+60000;
  let now=started;
  const route=createAccountRoutes({pool,secret,clock:()=>now,registrationEnabled:false,restrictLogin:false,institutionRoomsEnabled:true,sendCode:()=>{throw Error('Mail disabled')}});
  const server=createApi({pool,accountRoutes:route,institutionRoomsEnabled:true,mode:'production'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    try {
      await pool.query('DELETE FROM room_polls WHERE message_id=ANY($1::text[])',[[pollId,expiredId]]);
      await pool.query('DELETE FROM institution_room_messages WHERE room_id=$1',[room]);
      await pool.query('DELETE FROM institution_room_members WHERE room_id=$1',[room]);
      await pool.query('DELETE FROM institution_rooms WHERE id=$1',[room]);
      await pool.query('DELETE FROM institutions WHERE id=$1',[school]);
      await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::text[])',[[author,recipient]]);
      await pool.query('DELETE FROM users WHERE id=ANY($1::text[])',[[author,recipient]]);
    }finally{await pool.end()}
  });
  await pool.query("INSERT INTO institutions(id,name,kind) VALUES($1,'Synthetic poll school','school')",[school]);
  await pool.query("INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES($1,$2,'Synthetic poll class','class')",[room,school]);
  async function session(id,role){
    const token=randomBytes(32).toString('hex');
    const digest=createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
    await pool.query('INSERT INTO users(id,name,email,nric_digest,created) VALUES($1,$2,$3,$1,$4)',[id,'Synthetic poll account',id+'@example.invalid',started]);
    await pool.query('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[digest,id,started+3600000]);
    await pool.query('INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES($1,$2,$3,true)',[room,id,role]);
    return {token,digest};
  }
  const authorSession=await session(author,'teacher'),recipientSession=await session(recipient,'student');
  await pool.query("INSERT INTO notification_devices(id,user_id,session_digest,platform,subscription,updated) VALUES($1,$2,$3,'android','{}'::jsonb,$4)",[device,recipient,recipientSession.digest,started]);
  const endpoint='http://127.0.0.1:'+server.address().port+'/v1/rooms/'+room+'/polls';
  async function call(data) {
    const response=await fetch(endpoint,{method:data?'POST':'GET',headers:{
      Authorization:'Bearer '+(data?authorSession.token:recipientSession.token),
      ...(data?{'Content-Type':'application/json'}:{})
    },...(data?{body:JSON.stringify(data)}:{})});
    return {status:response.status,data:await response.json()};
  }
  async function persisted(){
    const {rows}=await pool.query(`SELECT m.id,m.created,p.ends,n.id AS notification,d.id AS delivery
      FROM institution_room_messages m JOIN room_polls p ON p.message_id=m.id
      LEFT JOIN notifications n ON n.source_id=m.id AND n.kind='group'
      LEFT JOIN notification_deliveries d ON d.notification_id=n.id WHERE m.room_id=$1`,[room]);
    return rows;
  }
  const poll={kind:'poll',id:pollId,question:'Which day for the synthetic class activity?',options:['Monday','Tuesday'],multiple:false,ends:deadline};
  assert.deepEqual(await call(poll),{status:200,data:{ok:true}});
  const fresh=await call();
  assert.equal(fresh.status,200);
  assert.equal(fresh.data.polls[0].closed,false);
  const before=await persisted();
  assert.equal(before.length,1);
  assert.equal(before[0].id,pollId);
  assert.equal(Number(before[0].created),started);
  assert.equal(Number(before[0].ends),deadline);
  assert.ok(before[0].notification&&before[0].delivery);

  now=deadline+1;
  assert.deepEqual(await call(poll),{status:200,data:{ok:true}});
  assert.equal((await call({...poll,id:expiredId})).status,400);
  assert.equal((await call({...poll,question:'Which other day?'})).status,409);
  const closed=await call();
  assert.equal(closed.status,200);
  assert.deepEqual(closed.data.polls,[{...fresh.data.polls[0],closed:true}]);
  assert.deepEqual(await persisted(),before);
});

test('device linking requires matching approval and browser, survives no replay or logout',async t=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const config=databaseConfig(process.env,{allowLocalTest:true});
  assert.equal(config.ssl,false);
  const schema='links_'+randomBytes(8).toString('hex');
  const pool=new pg.Pool({...config,options:'-c search_path='+schema+',public'});
  await pool.query('CREATE SCHEMA '+schema);
  t.after(async()=>{await pool.query('DROP SCHEMA '+schema+' CASCADE');await pool.end()});
  const {readFile}=await import('node:fs/promises');
  await pool.query(await readFile(new URL('../experimental/sd013-device-links.sql',import.meta.url),'utf8'));
  const email='link@example.invalid',origin='https://app.schoolday.my';
  let now=Date.now(),code;
  const options={pool,clock:()=>now,secret:randomBytes(32).toString('hex'),allowedEmails:[email],origins:[origin],sendCode:async(e,c)=>{code=c}};
  const routes=createAccountRoutes({...options,deviceLinkEnabled:true});
  const disabled=createAccountRoutes(options);
  let enabled=false;
  const server=createApi({pool,accountRoutes:(...args)=>(enabled?routes:disabled)(...args),registrationEnabled:true,origins:[origin],mode:'production'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();server.close()});
  const call=async(path,data,headers={})=>{
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/v1/auth/'+path,{
      method:data?'POST':'GET',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
    return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')};
  };
  const web={origin,'x-schoolday-client':'web'};
  const start=(target=email)=>call('device-link/start',{email:target},web);
  assert.equal((await start()).status,404);
  enabled=true;
  const registration=await call('register',{email,fullName:'Link Tester',nric:'900101010087',adult:true,consent:true});
  const login=await call('verify',{requestId:registration.data.requestId,code});
  assert.equal(login.status,200);
  const auth={authorization:'Bearer '+login.data.token,'x-schoolday-expected-account':login.data.user.id};
  const approve=(link,headers=auth,confirm=true)=>call('device-link/approve',{challenge:link.data.challenge,confirm},headers);
  const redeem=(link,browser=link)=>call('device-link/redeem',{challenge:link.data.challenge},{...web,cookie:browser.cookie.split(';')[0]});
  const link=await start(),other=await start('other@example.invalid');
  assert.equal(link.status,200);
  assert.match(link.cookie,/Secure; HttpOnly; SameSite=Strict/);
  assert.equal((await approve(other)).status,400);
  assert.equal((await approve(link,{})).status,401);
  assert.equal((await approve(link,auth,false)).status,400);
  assert.equal((await approve(link,{...auth,'x-schoolday-expected-account':'wrong-account'})).status,400);
  assert.equal((await redeem(link)).status,400);
  const browserFor=browser=>({...web,cookie:browser.cookie.split(';')[0]});
  const status=(link,browser=link)=>call('device-link/status',{challenge:link.data.challenge},browserFor(browser));
  const list=(headers=auth)=>call('device-link/list',{},headers);
  assert.equal((await status(link)).data.state,'pending');
  assert.equal((await status(link,other)).status,400);
  const refreshed=await call('device-link/start',{email},browserFor(other));
  assert.equal((await approve(other)).status,400);
  assert.equal((await status(refreshed)).data.state,'pending');
  const staleCancel=await call('device-link/cancel',{challenge:other.data.challenge},browserFor(refreshed));
  assert.equal(staleCancel.status,200);assert.equal(staleCancel.cookie,null);
  assert.equal((await status(refreshed)).data.state,'pending');
  assert.equal((await call('device-link/cancel',{challenge:refreshed.data.challenge},browserFor(refreshed))).status,200);
  assert.equal((await status(refreshed)).status,400);
  assert.equal((await approve(link)).status,200);
  assert.equal((await status(link)).data.state,'approved');
  const approvedDevices=(await list()).data.devices;
  assert.equal(approvedDevices.length,1);
  assert.deepEqual(Object.keys(approvedDevices[0]).sort(),['expiresAt','id','state']);
  assert.notEqual(approvedDevices[0].id,link.data.challenge);
  assert.equal(approvedDevices[0].state,'approved');
  assert.equal((await list({...auth,'x-schoolday-expected-account':'wrong-account'})).status,400);
  assert.equal((await approve(link)).status,400);
  assert.equal((await redeem(link,other)).status,400);
  const attempts=await Promise.all([redeem(link),redeem(link)]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,400]);
  const winner=attempts.find(r=>r.status===200);
  assert.equal(winner.data.token,'cookie');
  assert.match(winner.cookie,/Secure; HttpOnly; SameSite=Strict/);
  const restored=await call('session',undefined,{...web,cookie:winner.cookie.split(';')[0]});
  assert.equal(restored.data.user.id,login.data.user.id);
  assert.equal((await list()).data.devices[0].state,'linked');
  assert.deepEqual((await list({...web,cookie:winner.cookie.split(';')[0]})).data.devices,[]);
  const deviceId=approvedDevices[0].id;
  assert.equal((await call('device-link/revoke-device',{id:deviceId,confirm:true},{...web,cookie:winner.cookie.split(';')[0]})).status,400);
  assert.equal((await call('device-link/revoke-device',{id:deviceId,confirm:false},auth)).status,400);
  assert.equal((await call('device-link/revoke-device',{id:deviceId,confirm:true},{...auth,'x-schoolday-expected-account':'wrong-account'})).status,400);
  assert.equal((await redeem(link)).status,400);
  const expired=await start(),pending=await start();
  assert.equal((await approve(expired)).status,200);
  now+=120000;
  assert.equal((await approve(pending)).status,400);
  assert.equal((await redeem(expired)).status,400);
  const revoke=(target,headers=auth,confirm=true)=>call('device-link/revoke',{challenge:target.data.challenge,confirm},headers);
  const cancelled=await start();
  assert.equal((await approve(cancelled)).status,200);
  assert.equal((await revoke(cancelled)).status,200);
  assert.equal((await redeem(cancelled)).status,400);
  const linkedBrowser={...web,cookie:winner.cookie.split(';')[0]};
  assert.equal((await revoke(link,{})).status,401);
  assert.equal((await revoke(link,auth,false)).status,400);
  assert.equal((await revoke(link,linkedBrowser)).status,400);
  assert.equal((await call('session',undefined,linkedBrowser)).status,200);
  assert.deepEqual((await call('device-link/revoke-device',{id:deviceId,confirm:true},auth)).data,{revoked:true});
  assert.equal((await revoke(link)).status,400);
  assert.equal((await call('session',undefined,linkedBrowser)).status,401);
  assert.equal((await call('device-link/start',{email},linkedBrowser)).status,200); // revoked cookie is signed out
  assert.equal((await call('device-link/start',{email},{...web,cookie:'__Host-schoolday_session='+login.data.token})).status,403);
  assert.equal((await call('session',undefined,auth)).status,200);
  const revoked=await start();
  assert.equal((await approve(revoked)).status,200);
  assert.equal((await call('logout',{},auth)).status,200);
  assert.equal((await redeem(revoked)).status,400);
  await call('logout',{}, {...web,cookie:winner.cookie.split(';')[0]});
});

test('subgroup upgrade preserves historical rooms and isolates identical purposes by institution',async()=>{
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 const config=databaseConfig(process.env,{allowLocalTest:true});
 assert.equal(config.ssl,false);
 const db=new pg.Client(config);
 await db.connect();
 try{
  await db.query('BEGIN');
  await db.query(`CREATE SCHEMA cohort_upgrade_fixture;
    SET LOCAL search_path=cohort_upgrade_fixture;
    CREATE TABLE institutions(id text PRIMARY KEY);
    CREATE TABLE users(id text PRIMARY KEY);
    CREATE TABLE institution_rooms(id text PRIMARY KEY,institution_id text,name text,kind text,community_group boolean);
    CREATE TABLE subgroup_details(room_id text PRIMARY KEY,session text);
    INSERT INTO institutions VALUES ('a'),('b');
    INSERT INTO institution_rooms VALUES
     ('community-parent','a','Community','wall',true),
     ('subgroup-old','a','History','course',false),
     ('subgroup-new','a','HISTORY','course',false),
     ('subgroup-other','b','History','course',false);
    INSERT INTO subgroup_details VALUES ('subgroup-old','2025'),('subgroup-new','2026'),('subgroup-other','2026')`);
  const {readFile}=await import('node:fs/promises');
  await db.query(await readFile(new URL('../migrations/033-subgroup-cohorts.sql',import.meta.url),'utf8'));
  const {rows}=await db.query('SELECT * FROM subgroup_cohorts ORDER BY room_id');
  assert.deepEqual(rows.map(r=>r.room_id),['subgroup-new','subgroup-old','subgroup-other']);
  assert.equal(rows[0].template_id,rows[1].template_id);
  assert.notEqual(rows[0].template_id,rows[2].template_id);
  assert.notEqual(rows[0].session_id,rows[2].session_id);
  await assert.rejects(db.query('UPDATE subgroup_cohorts SET session_id=$1 WHERE room_id=$2',[rows[2].session_id,rows[0].room_id]),{code:'23503'});
 }finally{
  await db.query('ROLLBACK');
  await db.end();
 }
});

test('migration 013 preserves IDs and custom rooms and seeds the bundled MRSM catalogue once',async()=>{
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const db=new pg.Client(databaseConfig(process.env,{allowLocalTest:true}));
  const {readFile}=await import('node:fs/promises');
  const sql=await readFile(new URL('../migrations/013-institution-names-mrsm.sql',import.meta.url),'utf8');
  const catalogue=await readFile(new URL('../src/malaysia-mrsm.json',import.meta.url),'utf8');
  assert.deepEqual(JSON.parse(catalogue),JSON.parse(await readFile(new URL('../../app/src/data/malaysia-mrsm.json',import.meta.url),'utf8')));
  await db.connect();
  try{
    await db.query(`CREATE TEMP TABLE institutions(id text PRIMARY KEY,name text,kind text);
      CREATE TEMP TABLE institution_rooms(id text PRIMARY KEY,institution_id text,name text,community_group boolean);
      INSERT INTO institutions VALUES ('legacy','SEKOLAH KEBANGSAAN SAMPLE','school'),
        ('legacy-u','Universiti Islam Antarabangsa Malaysia (UIA / UIAM)','university');
      INSERT INTO institution_rooms VALUES ('a','legacy','old',true),('b','legacy','Class A',false),('c','legacy-u','old',true)`);
    await db.query(sql);
    await db.query(sql);
    assert.deepEqual((await db.query('SELECT institution_id,name FROM institution_rooms ORDER BY id')).rows,[
      {institution_id:'legacy',name:'SK SAMPLE'},
      {institution_id:'legacy',name:'Class A'},
      {institution_id:'legacy-u',name:'UNIVERSITI ISLAM ANTARABANGSA MALAYSIA'},
    ]);
    const rows=(await db.query("SELECT id,name FROM institutions WHERE kind='school' AND id<>'legacy'")).rows;
    assert.deepEqual(new Map(rows.map(r=>[r.id,r.name])),new Map(JSON.parse(catalogue).schools));
  }finally{await db.end()}
});

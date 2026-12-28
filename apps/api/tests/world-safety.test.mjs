import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createAccountRoutes} from '../src/accounts.mjs';
import {createHmac,generateKeyPairSync,randomBytes,verify} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const room=id(90);
test('World authorization and moderation using real institution and World tables',async t=>{
 const db=new PGlite();
 const secret=randomBytes(32).toString('hex'),tokens={};
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 t.after(()=>db.close());
 await db.exec(`CREATE TABLE users(id text PRIMARY KEY,email text); CREATE TABLE limits(bucket text PRIMARY KEY,count int,expires bigint);CREATE TABLE institutions(id text PRIMARY KEY,active boolean);
 CREATE TABLE sessions(digest text,user_id text,expires bigint);
 INSERT INTO institutions VALUES('school',true),('other',true);`);
 for(const file of ['migrations/030-verified-institution-access','experimental/sd093-world-safety']){
  await db.exec(readFileSync(new URL('../'+file+'.sql',import.meta.url),'utf8'));
 }
 for(const [i,user] of ['amy','ben','parent','staff','adult','guest'].entries()){
  await db.query('INSERT INTO users VALUES($1,$2)',[user,user+'@example.invalid']);
  tokens[user]=randomBytes(32).toString('hex');
  const digest=createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+tokens[user]).digest('hex');
  await db.query('INSERT INTO sessions VALUES($1,$2,9000)',[digest,user]);
  if(user!=='guest')await db.query('INSERT INTO institution_enrollments(id,institution_id,user_id,role,age_band,verified_at) VALUES($1,$2,$3,$4,$5,1)',
   [id(i),'school',user,['student','student','parent','teacher','student'][i],i<2?'minor':'adult']);
 }
 for(const seat of [0,1]){
  await db.query("INSERT INTO institution_guardianships(id,institution_id,guardian_enrollment_id,student_enrollment_id,verified_at,expires_at) VALUES($1,'school',$2,$3,2,7000)",[id(10+seat),id(2),id(seat)]);
  await db.query("INSERT INTO world_seats(room,seat,institution_id,student,teacher,guardian,minor_until,school_until) VALUES($1,$2,'school',$3,$4,$5,6000,5000)",[room,seat,id(seat),id(3),id(10+seat)]);
 }
 let now=100;
 const pool={query:db.query.bind(db),connect:async()=>({...pool,release(){}})};
 const opts={registrationEnabled:false,restrictLogin:false,institutionRoomsEnabled:true,clock:()=>now,secret,pool,sendCode:()=>{}};
 const closed=createAccountRoutes(opts),opened=createAccountRoutes({...opts,worldSigningKey:privateKey});
 let handler=closed;
 const path='/v1/auth/institution-access/world';
 const server=createServer((req,res)=>handler(req,res,req.url));
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const call=async(user,a)=>{
  const res=await fetch('http://127.0.0.1:'+server.address().port+path,{method:'POST',headers:{authorization:'Bearer '+tokens[user],'content-type':'application/json'},body:JSON.stringify(a)});
  if(!res.ok)throw Error(String(res.status));
  return res.json();
 };
 const join={room,type:'join',avatar:'teal'},offline={type:'offline',challenge:randomBytes(32).toString('hex')},step={room,type:'step',direction:'up'};
 const grant={type:'grant',scope:'world-private-v1',room,seat:0,until:4000};
 const deny=(user,a)=>assert.rejects(call(user,a),/^Error: 403$/);
 await deny('amy',offline);
 handler=opened;
 await assert.rejects(call('missing',offline),/401/);
 await deny('amy',offline);
 for(const seat of [0,1])await call('staff',{room,seat,type:'resume'});
 const signed=await call('amy',offline);
 assert.equal(signed.message,'world-offline-v1.'+offline.challenge+'.100.5000');
 assert.ok(verify('sha256',Buffer.from(signed.message),publicKey,Buffer.from(signed.signature,'base64')));
 await deny('amy',{type:'offline',challenge:'bad'});
 for(const user of ['staff','parent','adult','guest']){await deny(user,offline);await deny(user,join)}
 await deny('amy',join);
 await deny('staff',grant);
 await deny('parent',{...grant,scope:'class-activities'});
 for(const seat of [0,1])await call('parent',{...grant,seat});
 handler=closed;await deny('amy',join);handler=opened;

 assert.deepEqual(await call('amy',join),{ok:true});
 await call('ben',step);
 for(const a of [{...join,avatar:'url'},{...step,chat:'hello'},{...join,adult:false},{...join,room:id(91)}])await deny('amy',a);
 for(const [column,value,restore] of [['age_band',"'adult'","'minor'"],['revoked_at','80','NULL']]){
  await db.exec("UPDATE institution_enrollments SET "+column+"="+value+" WHERE user_id='ben'");
  await deny('amy',step);await deny('ben',offline);
  await db.exec("UPDATE institution_enrollments SET "+column+"="+restore+" WHERE user_id='ben'");
 }
 await db.exec("UPDATE world_seats SET institution_id='other' WHERE seat=1");
 await deny('amy',step);await deny('ben',offline);
 await db.exec("UPDATE world_seats SET institution_id='school' WHERE seat=1");
 await db.exec("UPDATE institution_guardianships SET revoked_at=90");
 await deny('amy',step);
 await db.exec("UPDATE institution_guardianships SET revoked_at=NULL");
 now=4000;await deny('amy',step);
 now=5000;await deny('amy',offline);
 now=200;
 await call('parent',{type:'revoke',scope:grant.scope,seat:0,room});
 await deny('ben',step);
 await call('parent',grant);
 await call('staff',{type:'pause',seat:1,room});
 await deny('amy',step);
 await call('staff',{type:'resume',seat:1,room});
 await call('amy',{room,type:'block'});
 await deny('ben',join);await deny('amy',step);
 const report={room,type:'report',reason:'safety'};
 for(let i=0;i<6;i++)await call('amy',report);
 await assert.rejects(call('amy',report),/429/);
 const events=(await db.query('SELECT * FROM world_events ORDER BY seq')).rows;
 assert.equal(events.filter(e=>e.action==='report').length,6);
 assert.equal(events.at(-1).target,id(1));
 assert.ok(!JSON.stringify(events).includes('amy'));
 const panel=await call('staff',{type:'panel'});
 const reportId=panel.items[0].reports[0].report;
 const action={type:'review',room,seat:0,report:reportId,decision:'upheld'};
 await deny('parent',action);await deny('amy',action);await deny('staff',{...action,seat:1});
 await call('staff',action);await deny('staff',action);
 assert.equal((await call('staff',{type:'panel'})).items[0].reports.length,5);
 assert.equal((await db.query('SELECT reviewer FROM world_reviews')).rows[0].reviewer,id(3));
 assert.deepEqual(await call('guest',{type:'panel'}),{items:[]});
 assert.equal((await call('parent',{type:'panel'})).items[0].reports,undefined);
 if(process.env.SCHOOLDAY_TEST_CHROMIUM){
  const {exerciseControls}=await import('../../app/scripts/check-world-controls.mjs');
  await exerciseControls(call);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM world_reviews')).rows[0].n,2);
 }
 await db.exec("DELETE FROM sessions WHERE user_id='amy'");
 await assert.rejects(call('amy',offline),/401/);
});

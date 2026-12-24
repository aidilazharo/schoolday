// Local disposable PostgreSQL only. An optional PGlite JS entry loads an in-memory engine.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {createAccountRoutes} from '../src/accounts.mjs';
import {createApi} from '../src/server.mjs';

async function fixture(){
 if(process.argv[2]){
  const {PGlite}=await import(pathToFileURL(process.argv[2]).href);
  const db=new PGlite();
  const schema=await readFile(new URL('../migrations/001-baseline.sql',import.meta.url),'utf8');
  await db.exec(schema);
  for(const file of ['008-account-family-support','010-awards-leaderboard','021-connect']){
   await db.exec(await readFile(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8'));
  }
  let tail=Promise.resolve();
  async function lock(){
   let release; const ready=tail;tail=new Promise(resolve=>release=resolve);await ready;
   try{await db.query('SET ROLE sd_profile_copy_fixture')}catch(error){release();throw error}
   return {async query(...args){const result=await db.query(...args);return {...result,rowCount:result.affectedRows}},async release(){try{await db.query('RESET ROLE')}finally{release()}}};
  }
  const runtime={connect:lock,async query(...args){const db=await lock();try{return await db.query(...args)}finally{await db.release()}}};
  return {admin:db,runtime,async close(){await db.close()}};
 }
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 const config=databaseConfig(process.env,{allowLocalTest:true});
 assert.equal(config?.ssl,false,'A disposable loopback PostgreSQL instance is required');
 const admin=new pg.Pool(config);
 const runtime=new pg.Pool({...config,options:'-c role=sd_profile_copy_fixture'});
 return {admin,runtime,async close(){await runtime.end();await admin.end()}};
}
const {admin,runtime,close}=await fixture();
const secret='ac'.repeat(32),owner='aa'.repeat(32),alternate='bb'.repeat(32),other='cc'.repeat(32);
let now=1700000100000;
const origin='https://app.example.invalid',sent=[],servers=[];
const key=token=>createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
const opts={pool:runtime,secret,clock:()=>now,origins:[origin],registrationEnabled:false,registrationMode:'closed',restrictLogin:false,sendCode:async(recipient,code,meta)=>sent.push({recipient,code,meta})};
async function start(options={}){
 const server=createApi({origins:[origin],accountRoutes:createAccountRoutes({...opts,...options})});
 servers.push(server);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return 'http://127.0.0.1:'+server.address().port;
}
try{
 const setup=`CREATE ROLE sd_profile_copy_fixture;
 GRANT USAGE ON SCHEMA public TO sd_profile_copy_fixture;
 GRANT SELECT ON users,sessions,support_requests,connect_preferences,leaderboard_members TO sd_profile_copy_fixture;
 GRANT SELECT,INSERT,UPDATE,DELETE ON challenges TO sd_profile_copy_fixture;
 GRANT SELECT,INSERT,UPDATE ON limits TO sd_profile_copy_fixture;
 INSERT INTO users(id,name,email,nric_digest,created) VALUES
 ('copy-fixture-owner','Synthetic Copy Owner','copy-owner@example.invalid','private-identity-copy-a',123),
 ('copy-fixture-other','Synthetic Copy Other','copy-other@example.invalid','private-identity-copy-b',456);
 INSERT INTO sessions(digest,user_id,expires) VALUES
 ('${key(owner)}','copy-fixture-owner',${now+604800000}),
 ('${key(alternate)}','copy-fixture-owner',${now+604800000}),
 ('${key(other)}','copy-fixture-other',${now+604800000});`;
 if(admin.exec)await admin.exec(setup);else await admin.query(setup);
 const base=await start({profileCopyEnabled:true}),disabled=await start();
 const path='/v1/auth/me/privacy/profile-copy';
 const web={Origin:origin,'X-Schoolday-Client':'web',Cookie:'__Host-schoolday_session='+owner};
 const bearer=token=>({Authorization:'Bearer '+token});
 const get=(url=base,headers=web)=>fetch(url+path,{headers});
 const post=(action,data,headers=web,url=base,root=path)=>fetch(url+root+action,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(data)});
 assert.equal((await get(base,{})).status,401);
 assert.equal((await get(base,{...web,Origin:'https://untrusted.example.invalid'})).status,403);
 assert.deepEqual(await (await get(disabled)).json(),{available:false});
 assert.equal((await post('/start',{confirmed:true},web,disabled)).status,404);
 assert.deepEqual(await (await get()).json(),{available:true});
 assert.equal((await post('/start',{confirmed:false})).status,400);
 assert.equal((await post('/start',{confirmed:true,email:'copy-other@example.invalid'})).status,400);
 assert.equal(sent.length,0);
 const startResponse=await post('/start',{confirmed:true});
 assert.equal(startResponse.status,200,await startResponse.clone().text());
 assert.equal(startResponse.headers.get('cache-control'),'no-store');
 const challenge=await startResponse.json(),requestId=challenge.requestId;
 assert.deepEqual(Object.keys(challenge).sort(),['expiresAt','requestId']);
 assert.equal(challenge.expiresAt,now+600000);
 const {code,recipient,meta}=sent[0];
 assert.equal(recipient,'copy-owner@example.invalid');
 assert.deepEqual(meta,{kind:'profile-copy',expiresAt:challenge.expiresAt});
 assert.equal((await post('/verify',{requestId,code},bearer(other))).status,400);
 assert.equal((await post('/verify',{requestId,code},bearer(alternate))).status,400);
 assert.equal((await post('/verify',{requestId,code},web,base,'/v1/auth')).status,400);
 const stored=(await admin.query('SELECT code_digest,attempts FROM challenges WHERE id=$1',[requestId])).rows[0];
 assert.match(stored.code_digest,/^[a-f0-9]{64}:[a-f0-9]{64}$/);
 assert.equal(Number(stored.attempts),0);
 const wrong=code==='000000'?'000001':'000000';
 assert.equal((await post('/verify',{requestId,code:wrong})).status,400);
 assert.equal(Number((await admin.query('SELECT attempts FROM challenges WHERE id=$1',[requestId])).rows[0].attempts),1);
 const race=await Promise.all([post('/verify',{requestId,code}),post('/verify',{requestId,code})]);
 assert.deepEqual(race.map(r=>r.status).sort(),[200,400]);
 const delivery=race.find(r=>r.status===200);
 assert.equal(delivery.headers.get('cache-control'),'no-store');
 assert.equal(delivery.headers.get('set-cookie'),null);
 assert.deepEqual(await delivery.json(),{scope:'basic-profile',profile:{accountId:'copy-fixture-owner',fullName:'Synthetic Copy Owner',email:'copy-owner@example.invalid',created:123}});
 const expiring=await (await post('/start',{confirmed:true})).json();
 now+=600000;
 assert.equal((await post('/verify',{requestId:expiring.requestId,code:sent[1].code})).status,400);
 const limited=await (await post('/start',{confirmed:true})).json();
 const wrong2=sent[2].code==='000000'?'000001':'000000';
 for(let i=0;i<5;i++)assert.equal((await post('/verify',{requestId:limited.requestId,code:wrong2})).status,400);
 assert.equal((await post('/verify',{requestId:limited.requestId,code:sent[2].code})).status,400);
 assert.equal((await post('/start',{confirmed:true})).status,429);
 assert.equal(sent.length,3);
 assert.equal(Number((await admin.query("SELECT COUNT(*) AS n FROM sessions WHERE user_id='copy-fixture-owner'")).rows[0].n),2);
 now+=16*60000;
 const enabled=await start({profileCopyEnabled:true,ownerExportEnabled:true});
 const exportReference='aaaa0000-0000-4000-8000-111111111111';
 const deletion='aaaa0000-0000-4000-8000-222222222222';
 await admin.query(`INSERT INTO support_requests(id,user_id,category,subject,details,created) VALUES
 ($1,'copy-fixture-owner','privacy','Account data export','Authenticated owner requested an account data export.',123),
 ($2,'copy-fixture-owner','privacy','Account deletion','Authenticated owner requested account and associated data deletion.',123)`,[exportReference,deletion]);
 await admin.query("INSERT INTO connect_preferences(user_id,discoverable) VALUES ('copy-fixture-owner',false),('copy-fixture-other',true)");
 await admin.query("INSERT INTO leaderboard_members(user_id,enabled,updated) VALUES ('copy-fixture-other',true,123)");
 const begin={confirmed:true,exportReference};
 assert.equal((await post('/start',begin)).status,404);
 assert.equal((await post('/start',begin,bearer(other),enabled)).status,404);
 assert.equal((await post('/start',{...begin,exportReference:deletion},web,enabled)).status,404);
 assert.equal(sent.length,3);
 const issue=async()=>{
  const response=await post('/start',begin,web,enabled);
  assert.equal(response.status,200);
  assert.equal(sent.at(-1).meta.ownerExport,true);
  return {requestId:(await response.json()).requestId,code:sent.at(-1).code};
 };
 const proof=await issue(),payload={...proof,exportReference};
 const verify=(data,headers=web)=>post('/verify',data,headers,enabled);
 assert.equal((await verify(proof)).status,400);
 assert.equal((await verify({...proof,exportReference:deletion})).status,400);
 assert.equal((await verify(payload,bearer(other))).status,400);
 assert.equal((await verify(payload,bearer(alternate))).status,400);
 const copy=await verify(payload);
 assert.equal(copy.status,200);
 assert.equal(copy.headers.get('cache-control'),'no-store');
 assert.deepEqual(await copy.json(),{scope:'owner-profile-preferences',
  profile:{name:'Synthetic Copy Owner',email:'copy-owner@example.invalid',created:123},
  discoveryPreferences:{discoverable:false},leaderboardPreferences:null});
 assert.equal((await verify(payload)).status,400);
 const pending=await issue();
 await admin.query("UPDATE support_requests SET status='closed' WHERE id=$1",[exportReference]);
 assert.equal((await verify({...pending,exportReference})).status,404);
 console.log('Owner export checks passed: separate flag, binding, exclusions, closure, isolation and replay.');
 console.log('Profile copy HTTP checks passed: default off, session-bound OTP, isolation, attempts, expiry, replay and exact projection.');
}finally{
 for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 await close();
}

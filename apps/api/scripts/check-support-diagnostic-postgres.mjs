// Synthetic loopback PostgreSQL integration. The web runtime is deliberately restricted.
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {createAccountRoutes} from '../src/accounts.mjs';
import {createApi} from '../src/server.mjs';

assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
const database=databaseConfig(process.env,{allowLocalTest:true});
assert.equal(database?.ssl,false,'Use a disposable loopback PostgreSQL fixture');
const admin=new pg.Pool(database);
const runtime=new pg.Pool({...database,options:'-c role=sd_support_fixture'});
const secret='c7'.repeat(32),owner='71'.repeat(32),other='72'.repeat(32),expired='73'.repeat(32);
const mail=async()=>assert.fail('Support diagnostics must not send email');
let now=1700020000000;
const clock=()=>now,day=86400000,origin='https://app.example.invalid',servers=[];
const digest=token=>createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+token).digest('hex');
async function start({supportDiagnosticsEnabled=false}={}){
 const routes=createAccountRoutes({pool:runtime,clock,secret,sendCode:mail,restrictLogin:false,registrationEnabled:false,registrationMode:'closed',origins:[origin],supportDiagnosticsEnabled});
 const server=createApi({origins:[origin],accountRoutes:routes});servers.push(server);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return 'http://127.0.0.1:'+server.address().port+'/v1/auth/me/support';
}
const logs=[];
const originals=Object.fromEntries(['log','info','warn','error'].map(level=>[level,console[level]]));
for(const level of Object.keys(originals))console[level]=(...args)=>logs.push(args.map(String).join(' '));
try{
 await admin.query(`CREATE ROLE sd_support_fixture;
 GRANT USAGE ON SCHEMA public TO sd_support_fixture;
 GRANT SELECT,UPDATE ON users TO sd_support_fixture;
 GRANT SELECT ON sessions TO sd_support_fixture;
 GRANT SELECT,INSERT,UPDATE ON limits TO sd_support_fixture;
 GRANT SELECT,INSERT ON support_requests TO sd_support_fixture;
 INSERT INTO users(id,name,email,nric_digest,created) VALUES
 ('sd-support-owner','Synthetic Support Owner','sd-support-owner@example.invalid','owner-private-digest',123),
 ('sd-support-other','Synthetic Support Other','sd-support-other@example.invalid','other-private-digest',456);
 INSERT INTO sessions(digest,user_id,expires) VALUES
 ('${digest(owner)}','sd-support-owner',${now+10*day}),
 ('${digest(other)}','sd-support-other',${now+10*day}),
 ('${digest(expired)}','sd-support-owner',${now});`);
 const active=await start({supportDiagnosticsEnabled:true}),inactive=await start();
 const token=who=>({Authorization:'Bearer '+who});
 const web={Origin:origin,'X-Schoolday-Client':'web',Cookie:'__Host-schoolday_session='+owner,'X-Fictional-Private-Header':'TOKEN-MUST-NOT-STORE'};
 const post=(url,payload,headers=web)=>fetch(url+'/create',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(payload)});
 const get=(url,headers=web)=>fetch(url,{headers});
 const id=randomUUID(),diagnostic={platform:'web',area:'notifications',symptom:'not_loading',consent:true};
 const payload={id,diagnostic};
 assert.equal((await get(active,{})).status,401);
 assert.equal((await post(active,payload,token(expired))).status,401);
 assert.equal((await post(active,payload,{...web,Origin:'https://untrusted.example.invalid'})).status,403);
 assert.deepEqual(await (await get(inactive)).json(),{requests:[]});
 assert.equal((await post(inactive,payload)).status,404);
 assert.deepEqual(await (await get(active)).json(),{requests:[],diagnosticsAvailable:true});
 for(const attempted of [
  {...payload,attachment:'HIDDEN-ATTACHMENT'},
  {...payload,diagnostic:{...diagnostic,consent:false}},
  {...payload,diagnostic:{...diagnostic,symptom:'PRIVATE-CHAT-TEXT'}},
  {...payload,diagnostic:{...diagnostic,childId:'PRIVATE-CHILD-ID'}}
 ]){
  const result=await post(active,attempted);
  assert.equal(result.status,400);
  assert.deepEqual(await result.json(),{error:'Review the selected diagnostic details and confirm consent.'});
 }
 assert.equal((await admin.query('SELECT id FROM support_requests WHERE id=$1',[id])).rowCount,0);
 now+=day+1;
 const [first,repeat]=await Promise.all([post(active,payload),post(active,payload)]);
 for(const r of [first,repeat]){
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.deepEqual(await r.json(),{ok:true,reference:id});
 }
 const persisted=(await admin.query('SELECT * FROM support_requests WHERE id=$1',[id])).rows;
 assert.deepEqual(persisted,[{id,user_id:'sd-support-owner',category:'technical',subject:'Consented technical diagnostic',details:'Platform: Web; Area: Notifications; Symptom: Does not load.',status:'submitted',created:String(now)}]);
 assert.equal((await post(active,{...payload,diagnostic:{...diagnostic,symptom:'slow'}})).status,409);
 assert.equal((await post(active,payload,token(other))).status,409);
 assert.deepEqual((await (await get(active,token(other))).json()).requests,[]);
 assert.equal((await post(active,{id:randomUUID(),category:'technical',subject:'Consented technical diagnostic',details:'UNTRUSTED-GENERIC-PAYLOAD'})).status,400);
 await assert.rejects(runtime.query("UPDATE support_requests SET status='closed' WHERE id=$1",[id]),{code:'42501'});
 await admin.query("UPDATE support_requests SET status='in_review' WHERE id=$1",[id]);
 const ownerResponse=await get(active);
 assert.equal(ownerResponse.headers.get('cache-control'),'no-store');
 const history=await ownerResponse.json();
 assert.deepEqual(history.requests,[{id,category:'technical',subject:'Consented technical diagnostic',details:'Platform: Web; Area: Notifications; Symptom: Does not load.',status:'in_review',created:now}]);
 // The native clients use bearer sessions, not the web cookie, and the same exact allowlisted payload.
 now+=day+1;
 for(const [platform,label] of [['android','Android'],['ios','iOS']]){
  now+=day+1; // Preserve the existing five-write daily limit for each fixture platform.
  const native={id:randomUUID(),diagnostic:{platform,area:'navigation',symptom:'unexpected',consent:true}};
  assert.equal((await post(inactive,native,token(owner))).status,404);
  assert.equal((await post(active,native,token(expired))).status,401);
  assert.equal((await post(active,{...native,diagnostic:{...native.diagnostic,consent:false}},token(owner))).status,400);
  for(const response of [await post(active,native,token(owner)),await post(active,native,token(owner))]){
   assert.equal(response.status,200);
   assert.deepEqual(await response.json(),{ok:true,reference:native.id});
  }
  assert.equal((await post(active,{...native,diagnostic:{...native.diagnostic,symptom:'slow'}},token(owner))).status,409);
  assert.equal((await post(active,native,token(other))).status,409);
  assert.deepEqual((await (await get(active,token(other))).json()).requests,[]);
  const row=(await admin.query('SELECT * FROM support_requests WHERE id=$1',[native.id])).rows;
  assert.deepEqual(row,[{id:native.id,user_id:'sd-support-owner',category:'technical',subject:'Consented technical diagnostic',details:'Platform: '+label+'; Area: Navigation; Symptom: Unexpected behaviour.',status:'submitted',created:String(now)}]);
  const own=(await (await get(active,token(owner))).json()).requests;
  assert.ok(own.some(x=>x.id===native.id&&x.status==='submitted'));
 }
 now+=day+1;
 const general={id:randomUUID(),category:'account',subject:'Synthetic original',details:'Original description'};
 const created=await post(active,general);
 const repeated=await post(active,{...general,subject:'  '+general.subject+'  '});
 for(const result of [created,repeated]){
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{ok:true,reference:general.id});
 }
 const rejected=await post(active,{...general,details:'Changed description'});
 assert.equal(rejected.status,409);
 assert.deepEqual(await rejected.json(),{error:'Request unavailable'});
 const edited={...general,id:randomUUID(),details:'Changed description'};
 assert.equal((await post(active,edited)).status,200);
 const generalRows=await admin.query('SELECT id,details FROM support_requests WHERE id=ANY($1)',[[general.id,edited.id]]);
 assert.deepEqual(Object.fromEntries(generalRows.rows.map(r=>[r.id,r.details])),{
  [general.id]:general.details,[edited.id]:edited.details
 });
 assert.deepEqual(logs,[],'Support diagnostics must not write to application logs');
}finally{
 for(const level of Object.keys(originals))console[level]=originals[level];
 for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 await runtime.end();await admin.end();
}
console.log('Support diagnostic verified: explicit consent, exact stored labels, private status, idempotency, default off and no headers, logs or email; generic retries preserve exact content.');

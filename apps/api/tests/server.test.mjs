import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, databaseConfig, startupDiagnostic, safeInstitutionDirectory } from '../src/server.mjs';
async function serve(t, options) {
  const server = createApi(options);
  await new Promise((resolve,reject) => { server.once('error',reject);server.listen(0,'127.0.0.1',resolve); });
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  return 'http://127.0.0.1:'+server.address().port;
}
test('infrastructure health never claims authentication or unsigned content',async t=>{
  const url=await serve(t,{});
  const health=await (await fetch(url+'/health')).json();
  assert.equal(health.status,'ok');
  assert.equal(health.capabilities.accountAuthentication,false);
  assert.equal(health.capabilities.publicQuizDownloads,false);
  assert.equal((await fetch(url+'/health/ready')).status,503);
  assert.equal((await fetch(url+'/v1/manifest.json')).status,503);
  assert.equal((await fetch(url+'/v1/auth/login',{method:'POST'})).status,503);
});
test('readiness follows actual database probe',async t=>{
  let available=true;
  const url=await serve(t,{pool:{async query(sql){assert.equal(sql,'SELECT 1');if(!available)throw Error('private connection failure');}}});
  assert.equal((await fetch(url+'/health/ready')).status,200);
  available=false;
  const response=await fetch(url+'/health/ready');assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{status:'not_ready',database:'unavailable'});
});
test('database configuration requires TLS and preserves CA verification',()=>{
  const env={DATABASE_URL:'postgresql://schoolday_api:a%40b@db.example:25060/schoolday?sslmode=require',DATABASE_CA_CERT:'test-ca'};
  const config=databaseConfig(env);
  assert.equal(config.password,'a@b');assert.equal(config.port,25060);
  assert.equal(config.database,'schoolday');assert.equal(config.ssl.rejectUnauthorized,true);assert.equal(config.ssl.ca,'test-ca');
  assert.throws(()=>databaseConfig({...env,DATABASE_URL:env.DATABASE_URL.replace('require','disable')}));
  assert.throws(()=>databaseConfig({...env,DATABASE_URL:env.DATABASE_URL+'&sslcert=other'}));
  assert.equal(databaseConfig({}),null);
});

test('production reports real capabilities and handles disabled authentication CORS',async t=>{
  const origin='https://app.schoolday.my';
  const url=await serve(t,{mode:'production',origins:[origin]});
  const health=await (await fetch(url+'/health')).json();
  assert.equal(health.mode,'production');
  assert.equal(health.capabilities.accountAuthentication,false);
  assert.equal(health.capabilities.accountRegistration,false);
  const status=await fetch(url+'/v1/auth/status',{headers:{Origin:origin}});
  assert.equal(status.headers.get('access-control-allow-origin'),origin);
  assert.equal((await status.json()).registrationMode,'closed');
  const preflight=await fetch(url+'/v1/auth/register',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  const disabled=await fetch(url+'/v1/auth/register',{method:'POST',headers:{Origin:origin}});
  assert.equal(disabled.status,503);
  assert.equal(disabled.headers.get('access-control-allow-origin'),origin);
  const rejected=await fetch(url+'/v1/auth/status',{headers:{Origin:'https://untrusted.example'}});
  assert.equal(rejected.status,403);
  assert.equal(rejected.headers.get('access-control-allow-origin'),null);
});

test('public registration status reflects configured account routes',async t=>{
 const url=await serve(t,{mode:'production',accountRoutes:async(_req,res)=>{res.writeHead(200);res.end('{}')},registrationEnabled:true,registrationMode:'public'});
 const status=await(await fetch(url+'/v1/auth/status')).json();
 assert.equal(status.registrationMode,'public');
 assert.equal(status.capabilities.accountAuthentication,true);
 assert.equal(status.capabilities.accountRegistration,true);
});

test('service status distinguishes disabled auth and database readiness without leaking details',async t=>{
 const unavailable=await serve(t,{mode:'production',pool:{async query(){throw Error('private database error')}},emailConfigured:false});
 const status=await(await fetch(unavailable+'/v1/auth/status')).json();
 assert.deepEqual(status.serviceHealth,{database:'unavailable',authentication:'disabled',email:'not_configured'});
 assert.equal(JSON.stringify(status).includes('private database error'),false);
 const ready=await serve(t,{mode:'production',pool:{async query(){return {rows:[]}}},accountRoutes:async()=>{},emailConfigured:true});
 const healthy=await(await fetch(ready+'/v1/auth/status')).json();
 assert.deepEqual(healthy.serviceHealth,{database:'ready',authentication:'ready',email:'configured'});
});

test('startup diagnostics identify safe categories without leaking secrets',()=>{
 const e=Object.assign(new Error('postgres://private:secret@host/database'),{code:'28P01'});
 assert.equal(startupDiagnostic('database-connectivity',e),'Database credentials rejected.');
 assert.match(startupDiagnostic('database-schema',{code:'42501'}),/privileges/);
 assert.match(startupDiagnostic('database-schema',{code:'SCHOOLDAY_BASELINE_MISSING'}),/001-baseline/);
 assert.match(startupDiagnostic('content-key',e),/Ed25519/);
 assert.match(startupDiagnostic('auth-secret',e),/64 hexadecimal/);
 assert.equal(startupDiagnostic('database-connectivity',new Error('private secret')).includes('private secret'),false);
});

test('quick practice API downloads non-rewarded general knowledge questions with explanations',async t=>{
 const origin='https://app.schoolday.my',url=await serve(t,{origins:[origin]});
 const response=await fetch(url+'/v1/quiz/quick-practice',{headers:{Origin:origin}});
 assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),origin);
 const pack=await response.json();assert.equal(pack.rewardPoints,0);assert.equal(pack.mode,'practice');
 assert.ok(pack.questions.some(q=>q.subject==='Malaysia'));assert.ok(pack.questions.some(q=>q.subject==='World'));
 for(const q of pack.questions){assert.ok(q.options.some(o=>o.id===q.correctAnswer));assert.ok(q.explanation)}
 assert.equal((await fetch(url+'/v1/quiz/quick-practice',{headers:{Origin:'https://untrusted.example'}})).status,403);
});

test('Malaysia institution directory serves featured institutions without membership',async t=>{
 const url=await serve(t,{});const response=await fetch(url+'/v1/institutions/MY');
 assert.equal(response.status,200);const pack=await response.json();
 assert.equal(pack.country,'MY');assert.equal(pack.coverage,'bundled-snapshot');
 assert.equal(pack.institutions.filter(i=>i.kind==='school').length,10288);
 assert.equal(pack.institutions.filter(i=>i.source==='MARA').length,58);
 assert.ok(pack.institutions.some(i=>i.id==='my-mrsm-dungun'&&i.name==='MRSM DUNGUN'&&i.state==='Terengganu'));
 assert.ok(pack.institutions.some(i=>i.id==='my-uia'&&i.name==='UNIVERSITI ISLAM ANTARABANGSA MALAYSIA'));
 assert.ok(pack.institutions.some(i=>i.name==='SK LUBOK'&&i.canonicalName==='SEKOLAH KEBANGSAAN LUBOK'));
 assert.equal(pack.institutions.filter(i=>i.source==='JPT').length,20);
 assert.equal(new Set(pack.institutions.map(i=>i.id)).size,pack.institutions.length);
 assert.equal(new Set(pack.institutions.filter(i=>i.kind==='school').map(i=>i.state)).size,16);
 assert.equal(pack.institutions.filter(i=>i.featured).length,8);
 assert.ok(pack.institutions.some(i=>i.name==='SMK Cyberjaya'));
 assert.ok(pack.institutions.some(i=>i.name.includes('Universiti Malaya')));
 assert.equal((await fetch(url+'/v1/institutions/MY',{headers:{'If-None-Match':response.headers.get('etag')}})).status,304);
 assert.deepEqual(await (await fetch(url+'/v1/institutions/MY?version='+pack.version)).json(),{unchanged:true,version:pack.version});
 assert.equal((await (await fetch(url+'/v1/institutions/MY?version=old')).json()).institutions.length,pack.institutions.length);
});

test('invalid optional institution snapshot falls back without leaking its path',async t=>{
  const warnings=[];
  const directory=safeInstitutionDirectory('/missing-private-directory/secret.json',message=>warnings.push(message));
  assert.equal(directory.coverage,'featured-only');
  assert.equal(directory.institutions.length,8);
  assert.equal(warnings.length,1);
  assert.match(warnings[0],/\[institution-directory\]/);
  assert.ok(!warnings[0].includes('secret.json'));
  const url=await serve(t,{institutionDirectory:directory});
  assert.equal((await fetch(url+'/health')).status,200);
  assert.equal((await fetch(url+'/v1/institutions/MY')).status,200);
});

test('storage status is independently gated; disabled storage does not block health',async t=>{
  const url=await serve(t,{});
  assert.equal((await fetch(url+'/health')).status,200);
  const status=await (await fetch(url+'/v1/storage/status')).json();
  assert.equal(status.available,false);assert.equal(status.uploadsEnabled,false);assert.equal(status.scanPipelineReady,false);
  assert.equal((await fetch(url+'/v1/storage/files')).status,503);
});

test('schema health checks live ledger and rejects missing or altered migrations',async t=>{
 const {manifest,planHash}=await import('../scripts/production-db.mjs');
 const rows=await manifest();let installed=rows.map(({id,checksum})=>({id,checksum})),calls=0;
 const url=await serve(t,{pool:{async query(sql){assert.match(sql,/public\.schema_migrations/);calls++;return {rows:installed}}}});
 for(const path of ['/health/schema','/v1/health/schema']){
  const response=await fetch(url+path);assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{status:'ready',schemaPlan:planHash(rows)});
 }
 assert.equal(calls,2);
 installed=installed.slice(0,-1);
 let response=await fetch(url+'/health/schema');assert.equal(response.status,503);assert.equal((await response.json()).reason,'migration');
 installed=[{id:rows[0].id,checksum:'invalid'}];
 response=await fetch(url+'/v1/health/schema');assert.equal(response.status,503);assert.equal((await response.json()).reason,'schema');
});
test('schema health times out safely, coalesces stalled probes and recovers',async t=>{
 const {createSchemaHealth}=await import('../src/schema-health.mjs');
 const rows=[{id:'001-baseline.sql',checksum:'fixture'}];let release,calls=0,loads=0;
 const pool={query(){calls++;return new Promise(resolve=>{release=resolve})}};
 const probe=createSchemaHealth(pool,{timeoutMs:20,loadManifest:async()=>{loads++;return rows}});
 const [a,b]=await Promise.all([probe(),probe()]);
 for(const result of [a,b])assert.deepEqual(result,{status:503,body:{status:'not_ready',reason:'timeout'}});
 assert.equal(calls,1);assert.equal(loads,1);
 assert.equal((await probe()).body.reason,'timeout');assert.equal(calls,1);
 release({rows});await new Promise(resolve=>setImmediate(resolve));
 const fresh=probe();await new Promise(resolve=>setImmediate(resolve));release({rows});
 assert.equal((await fresh).status,200);assert.equal(calls,2);assert.equal(loads,1);
});

test('subject practice API covers every school year without points',async t=>{const url=await serve(t,{});const response=await fetch(url+'/v1/quiz/subject-practice');assert.equal(response.status,200);const p=await response.json();assert.equal(p.rewardPoints,0);assert.equal(p.levels.length,11);for(const level of p.levels){assert.ok(p.questions.some(q=>q.minLevel<=level.id&&q.maxLevel>=level.id&&q.subject==='Matematik'))}});

test('payment health reports independent provider readiness without claiming transaction verification',async t=>{
 const {generateKeyPairSync}=await import('node:crypto');
 const rsa=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'}}).privateKey;
 const account={type:'service_account',project_id:'test',client_email:'test@test.iam.gserviceaccount.com',private_key:rsa,token_uri:'https://oauth2.googleapis.com/token'};
 const env={SCHOOLDAY_PAYMENTS_MODE:'production',SCHOOLDAY_STRIPE_LIVE_CHECKOUT:'true',STRIPE_SECRET_KEY:'rk_live_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',SCHOOLDAY_GOOGLE_LIVE_CHECKOUT:'true',SCHOOLDAY_GOOGLE_BILLING_B64:Buffer.from(JSON.stringify(account)).toString('base64')};
 let probes=0;
 const pool={query:async sql=>({rows:[sql.includes('count(*)')?{count:5}:{allowed:true}]})};
 const url=await serve(t,{pool,accountRoutes:async()=>{},mode:'production',paymentEnv:env,paymentPreflight:async()=>{probes++;return {providers:{stripe:{status:'ok'},google:{status:'ok'},apple:{status:'http_error'}},appleSandbox:{status:'ok'}}}});
 const initial=await(await fetch(url+'/health')).json();assert.equal(initial.capabilities.walletSettlement,false);assert.equal(probes,0);
 const h=await(await fetch(url+'/health/payments')).json();
 assert.equal(h.ledger,'ready');assert.equal(h.walletSettlement,true);assert.equal(h.allProvidersReady,false);
 assert.equal(h.providers.stripe.readyForPurchaseVerification,true);assert.equal(h.providers.google.readyForPurchaseVerification,true);assert.equal(h.providers.apple.readyForPurchaseVerification,false);
 assert.equal(h.liveTransactionVerified,false);assert.equal(h.appleSandbox,'ok');
 assert.equal((await(await fetch(url+'/health')).json()).capabilities.walletSettlement,true);
 await fetch(url+'/health/payments');assert.equal(probes,1);
 assert.equal(JSON.stringify(h).includes('fixture'),false);
});

test('account-bound browser group joins are advertised only for active institution rooms', async t=>{
 const accountRoutes=async()=>{};
 for(const [routes,rooms,expected] of [[null,false,false],[null,true,false],[accountRoutes,false,false],[accountRoutes,true,true]]){
  const url=await serve(t,{mode:'production',accountRoutes:routes,institutionRoomsEnabled:rooms});
  const status=await fetch(url+'/v1/auth/status');
  assert.equal(status.status,200);
  const {capabilities}=await status.json();
  assert.equal(capabilities.institutionRooms,expected);
  assert.equal(capabilities.accountBoundGroupJoin,expected);
 }
});

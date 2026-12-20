import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {migrate} from '../scripts/migrate-postgres.mjs';

const container=process.env.SCHOOLDAY_POSTGRES_FIXTURE_CONTAINER;
const fromCI=process.env.GITHUB_ACTIONS==='true';
function fixtureConnection() {
 const value=databaseConfig(process.env,{allowLocalTest:true});
 assert.ok(process.env.SCHOOLDAY_DB_LOCAL_TEST==='yes'&&value?.ssl===false&&
  ['localhost','127.0.0.1'].includes(value.host)&&value.database==='schoolday_fixture_backup_admin',
  'An explicit loopback schoolday_fixture_backup_admin database is required');
 if(fromCI||container)assert.ok(fromCI&&/^[a-f0-9]{64}$/.test(container??''),'Expected the isolated CI service container ID');
 return value;
}
function runTool(program,args,config,input){
 // Never inherit credentials/settings that could reroute the operation.
 const env={
   PATH:process.env.PATH||'/usr/bin:/bin',LC_ALL:'C', PGPASSFILE:'/dev/null',
   PGCONNECT_TIMEOUT:'5',PGHOST:container?'127.0.0.1':config.host,PGPORT:container?'5432':String(config.port),
   PGUSER:config.user,PGPASSWORD:config.password,PGDATABASE:config.database,PGSSLMODE:'disable',
 };
 const command=container?'docker':program;
 const flags=container?['exec','-i',...Object.keys(env).filter(k=>k.startsWith('PG')).flatMap(k=>['--env',k]),container,program,...args]:args;
 const result=spawnSync(command,flags,{env,input,timeout:30000,maxBuffer:16*1024*1024});
 if(result.error||result.signal)throw Error(program+' could not start or complete');
 return result;
}
async function snapshot(db){
 const statements=[
  'SELECT id,checksum,applied_at::text FROM schema_migrations ORDER BY id',
  "SELECT m.room_id,m.user_id,m.role,r.institution_id,m.can_post FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id WHERE m.room_id LIKE 'fixture-room-%' ORDER BY m.room_id,m.user_id",
  "SELECT seq,id,room_id,sender_id,body FROM institution_room_messages WHERE room_id LIKE 'fixture-room-%' ORDER BY seq",
  "SELECT id,user_id,order_id,kind,delta FROM point_ledger WHERE user_id LIKE 'fixture-user-%' ORDER BY id",
  "SELECT id,email,welcome_points FROM users WHERE id LIKE 'fixture-user-%' ORDER BY id",
 ];
 return Promise.all(statements.map(sql=>db.query(sql).then(result=>result.rows)));
}

async function verifyRestoredMigrationIntegrity(restored,expected){
 const scratch=await mkdtemp(join(tmpdir(),'schoolday-fixture-restore-migrations-'));
 const directory=pathToFileURL(scratch+sep);
 const migrationDir=new URL('../migrations/',import.meta.url);
 const next='999-fixture-post-restore.sql';
 const statements='CREATE TABLE fixture_post_restore (id integer PRIMARY KEY); INSERT INTO fixture_post_restore VALUES (1);';
 try{
  // Deliberately change an applied file in the scratch copy, never in the source tree.
  const id=expected[0][0].id;
  const original=await readFile(new URL(id,migrationDir),'utf8');
  await writeFile(new URL(id,directory),original+'\n-- synthetic checksum mismatch\n');
  await assert.rejects(migrate(restored,{directory}),new RegExp('Migration checksum mismatch: '+id));
  assert.deepEqual(await snapshot(restored),expected,'checksum mismatch leaves restored data and ledger unchanged');
  await rm(new URL(id,directory));

  // A failed statement must roll back previous statements in this migration.
  const candidate=new URL(next,directory);
  await writeFile(candidate,statements+' INSERT INTO fixture_post_restore VALUES (1);');
  await assert.rejects(migrate(restored,{directory}),{code:'23505'});
  const {rows:[rolledBack]}=await restored.query("SELECT to_regclass('public.fixture_post_restore') AS relation");
  assert.equal(rolledBack.relation,null,'failed forward migration cannot leave a partial table');
  assert.deepEqual(await snapshot(restored),expected,'failed forward migration must not record an applied checksum');

  await writeFile(candidate,statements);
  await migrate(restored,{directory});
  await migrate(restored,{directory});
  const {rows:rowsAfter}=await restored.query('SELECT id FROM fixture_post_restore');
  assert.deepEqual(rowsAfter,[{id:1}],'corrected migration applies once');
  const after=await snapshot(restored);
  assert.equal(after[0].at(-1).id,next);
  assert.deepEqual(after[0].slice(0,-1),expected[0],'prior ledger entries are unchanged');
  assert.deepEqual(after.slice(1),expected.slice(1),'prior data survives the forward migration');
 }finally{await rm(scratch,{recursive:true,force:true});}
}

async function waitForFixturePoolsToDisconnect(admin,names,lingeringPID){
 // pg.Pool.end() can resolve while its sockets are still closing. Let
 // PostgreSQL retire those backends before sending any forced termination.
 const deadline=performance.now()+5000;
 do {
  const {rows:[row]}=await admin.query(
   "SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=ANY($1::text[]) AND ($2::int IS NULL OR pid<>$2)",
   [names,lingeringPID??null]);
  if(row.count===0)return;
  await delay(25);
 }while(performance.now()<deadline);
 throw Error('Fixture pool sessions did not disconnect');
}

test('PostgreSQL restores a synthetic backup independently and rejects a truncated archive',async()=>{
 const cfg=fixtureConnection();
 const admin=new pg.Client({...cfg,query_timeout:5000});
 const suffix=randomBytes(6).toString('hex');
 const created=[];
 const open=[];
 let lingering, lingeringPID, testError;
 let terminatingLingering=false;
 const cleanupErrors=[];
 const noteCleanup=(step,error)=>{
  const code=/^[0-9A-Z]{5}$/.test(error?.code??'')?error.code:'unknown';
  cleanupErrors.push(`${step} (SQLSTATE ${code})`);
 };
 try {
  await admin.connect();
  const {rows:[id]}=await admin.query("SELECT current_database() AS name, to_regclass('public.users') IS NULL AS empty");
  assert.equal(id.name,'schoolday_fixture_backup_admin');
  assert.equal(id.empty,true,'The fixture admin database must not hold Schoolday accounts');
  for(const label of ['source','restore','corrupt']){
   const database='schoolday_fixture_'+label+'_'+suffix;
   await admin.query('CREATE DATABASE '+database+' TEMPLATE template0');
   created.push(database);
   open.push(new pg.Pool({...cfg,database,query_timeout:5000}));
  }
  const [source,restored,corrupt]=open;
  await migrate(source);
  await source.query(`
   INSERT INTO institutions(id,name,kind) VALUES ('fixture-campus-a','Campus A','school'),('fixture-campus-b','Campus B','school');
   INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES
    ('fixture-room-a','fixture-campus-a','Class A','class'),('fixture-room-b','fixture-campus-b','Class B','class');
   INSERT INTO users(id,name,email,nric_digest,created,welcome_points) VALUES
    ('fixture-user-a','Fixture A','alpha@example.invalid','fixture-digest-a',1,0),
    ('fixture-user-b','Fixture B','beta@example.invalid','fixture-digest-b',1,0);
   INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES
    ('fixture-room-a','fixture-user-a','student',true),('fixture-room-b','fixture-user-b','teacher',true);
   INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES
    ('fixture-message-a','fixture-room-a','fixture-user-a','Message A',1),
    ('fixture-message-b','fixture-room-b','fixture-user-b','Message B',2);
   INSERT INTO point_orders(id,user_id,package_id,points,amount_sen,provider,status,created)
     VALUES('fixture-order-a','fixture-user-a','points_100',100,1000,'stripe','paid',1);
   INSERT INTO point_ledger(id,user_id,order_id,kind,delta,created)
     VALUES('fixture-ledger-a','fixture-user-a','fixture-order-a','credit',100,1);
  `);
  const expected=await snapshot(source);
  assert.deepEqual(expected[1].map(row=>[row.institution_id,row.user_id]),[
   ['fixture-campus-a','fixture-user-a'],['fixture-campus-b','fixture-user-b'],
  ]);
  assert.deepEqual(expected[3].map(row=>row.delta),['100']);
  const destination=database=>({...cfg,database});
  const dump=runTool('pg_dump',['--format=custom','--no-password'],destination(created[0]));
  assert.equal(dump.status,0,'pg_dump must finish successfully');
  assert.equal(dump.stdout.subarray(0,5).toString(),'PGDMP');
  const restoreArgs=['--exit-on-error','--single-transaction','--no-owner','--no-privileges','--no-password'];
  // An explicit database name is required by pg_restore to perform a real restore.
  const good=runTool('pg_restore',[...restoreArgs,'--dbname='+created[1]],destination(created[1]),dump.stdout);
  assert.equal(good.status,0,'pg_restore must finish successfully');
  assert.deepEqual(await snapshot(restored),expected);
  await migrate(restored);
  assert.deepEqual(await snapshot(restored),expected,'migrations remain idempotent after restoring');
  await verifyRestoredMigrationIntegrity(restored,expected);
  await assert.rejects(restored.query("INSERT INTO point_ledger(id,user_id,order_id,kind,delta,created) VALUES('duplicate','fixture-user-a','fixture-order-a','credit',100,1)"),{code:'23505'});
  await assert.rejects(restored.query("INSERT INTO institution_room_members(room_id,user_id,role) VALUES('fixture-room-missing','fixture-user-a','student')"),{code:'23503'});
  await assert.rejects(restored.query("INSERT INTO institution_room_members(room_id,user_id,role) VALUES('fixture-room-b','fixture-user-a','invalid')"),{code:'23514'});
  const next=await restored.query("INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES('next','fixture-room-a','fixture-user-a','After restore',3) RETURNING seq");
  assert.ok(BigInt(next.rows[0].seq)>BigInt(expected[2].at(-1).seq),'restored identity sequence must continue');
  const bad=runTool('pg_restore',[...restoreArgs,'--dbname='+created[2]],destination(created[2]),dump.stdout.subarray(0,Math.floor(dump.stdout.length/2)));
  assert.ok(bad.status!==null&&bad.status!==0,'A corrupted archive must fail');
  const {rows:[empty]}=await corrupt.query("SELECT count(*)::int AS remaining FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'");
  assert.equal(empty.remaining,0,'failed restore must not leave schema objects behind');
  assert.deepEqual(await snapshot(source),expected,'backup leaves its source unchanged');
  // Regression: a client can still be connected when fixture teardown starts.
  lingering=new pg.Client(destination(created[2]));
  lingering.on('error',error=>{
   // pg can emit the server's shutdown error and a separate socket-close
   // error for this intentionally terminated client.
   const expected=terminatingLingering&&(error.code==='57P01'||
    (error.code==null&&error.message==='Connection terminated unexpectedly'));
   if(!expected)noteCleanup('fixture client error',error);
  });
  await lingering.connect();
  const {rows:[session]}=await lingering.query('SELECT current_database() AS name, pg_backend_pid() AS pid');
  assert.equal(session.name,created[2]);
  lingeringPID=session.pid;
 }catch(error){
  testError=error;
 }finally{
  const pools=await Promise.allSettled(open.map(pool=>pool.end()));
  pools.forEach((result,index)=>{
   if(result.status==='rejected')noteCleanup(`pool ${index+1} close`,result.reason);
  });
  let poolsDisconnected=false;
  try {
   if(created.length)await waitForFixturePoolsToDisconnect(admin,created,lingeringPID);
   poolsDisconnected=true;
  }catch(error){noteCleanup('verify fixture pools disconnected',error);}
  if(!poolsDisconnected||lingeringPID==null){
   try {await lingering?.end();lingering=null;}catch(error){noteCleanup('fixture client close',error);}
  }
  for(const name of [...created].reverse()){
   try {
    // Only drop exact names successfully created above, in the checked loopback fixture.
    assert.ok(/^schoolday_fixture_(source|restore|corrupt)_[a-f0-9]{12}$/.test(name));
    // Force is exclusively for the explicitly observed synthetic client;
    // ordinary test pools must never be force-terminated while closing.
    const force=poolsDisconnected&&lingeringPID!=null&&name===created[2];
    if(force)terminatingLingering=true;
    await admin.query('DROP DATABASE '+name+(force?' WITH (FORCE)':''));
   }catch(error){noteCleanup('fixture database drop',error);}
  }
  try {
   if(created.length){
    const {rows:[remaining]}=await admin.query(
     'SELECT count(*)::int AS count FROM pg_database WHERE datname=ANY($1::text[])',[created]);
    assert.equal(remaining.count,0,'fixture databases must be removed');
   }
  }catch(error){noteCleanup('fixture database absence check',error);}
  try {await lingering?.end();}catch(error){noteCleanup('fixture client close',error);}
  try {await admin.end();}catch(error){noteCleanup('fixture admin close',error);}
 }
 if(testError&&cleanupErrors.length){
  console.error('Independent fixture cleanup failure: '+cleanupErrors.join('; '));
 }
 if(testError)throw testError;
 assert.equal(cleanupErrors.length,0,'Fixture cleanup failure: '+cleanupErrors.join('; '));
});

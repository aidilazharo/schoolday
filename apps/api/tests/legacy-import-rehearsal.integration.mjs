import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {migrate as migrateLegacy} from '../../messaging/migrate.mjs';
import {migrate as migrateTarget} from '../scripts/migrate-postgres.mjs';
import {databaseConfig} from '../src/database.mjs';
import {rehearseLegacyImport} from '../scripts/rehearse-legacy-import.mjs';

function fixture(t,adjust=()=>{}){
 const folder=mkdtempSync(join(tmpdir(),'schoolday-legacy-import-fixture-'));
 t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const path=join(folder,'fictional.sqlite');
 const db=new DatabaseSync(path);
 try{
  migrateLegacy(db);
  db.exec(`
  INSERT INTO users VALUES
    ('fixture-a','Fixture A','a@example.invalid','fixture-digest-a',1),
    ('fixture-b','Fixture B','b@example.invalid','fixture-digest-b',2);
  INSERT INTO conversations VALUES
    ('fixture-thread','fixture-a','b@example.invalid','fixture-b',3),
    ('fixture-pending','fixture-a','unjoined@example.invalid',NULL,4);
  INSERT INTO messages VALUES
    (9007199254740992,'fixture-message-a','fixture-thread','fixture-a','fixture-cipher-a',5),
    (9007199254740993,'fixture-message-b','fixture-thread','fixture-b','fixture-cipher-b',6),
    (9007199254740998,'fixture-deleted','fixture-thread','fixture-a','fixture-cipher-deleted',7);
  DELETE FROM messages WHERE id='fixture-deleted';
  INSERT INTO sessions VALUES ('fixture-not-transferred','fixture-a',8);
  INSERT INTO challenges VALUES ('fixture-not-transferred','a@example.invalid','login',NULL,NULL,'fixture-verify',8,0);
  INSERT INTO limits VALUES ('fixture-not-transferred',1,8);
  INSERT INTO point_orders VALUES
    ('fixture-paid','fixture-a','fixture-pack',100,500,'fixture','fixture-s1','fixture-p1','paid',10),
    ('fixture-reversed','fixture-b','fixture-pack',100,500,'fixture','fixture-s2','fixture-p2','reversed',11),
    ('fixture-pending-order','fixture-a','fixture-pack',100,500,'fixture','fixture-s3',NULL,'pending',12);
  INSERT INTO point_reversals VALUES ('fixture-p2',13),('fixture-early-reversal',14);
  INSERT INTO point_ledger VALUES
    ('fixture-credit-a','fixture-a','fixture-paid','credit',100,10),
    ('fixture-credit-b','fixture-b','fixture-reversed','credit',100,11),
    ('fixture-reversal-b','fixture-b','fixture-reversed','reversal',-100,13);
  `);
  adjust(db);
 }finally{db.close()}
 return path;
}
const names=['conversations','messages','point_orders','point_ledger','point_reversals','sessions','challenges','limits'];
async function destinationState(client){
 const state={};
 for(const name of ['users',...names,'schema_migrations','messages_seq_seq']){
  state[name]=(await client.query('SELECT * FROM '+name+' ORDER BY 1')).rows;
 }
 return state;
}

// Include every migrated public table and sequence in the independent archive
// proof, not just the mapped SQLite relations. Report digests, never row data.
async function archiveInventory(db){
 const relations=(await db.query("SELECT c.relname,c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','S') ORDER BY c.relname")).rows;
 const inventory={};
 for(const {relname,relkind} of relations){
  assert.match(relname,/^[a-z0-9_]+$/);
  if(relkind==='S'){
   inventory[relname]={kind:relkind,state:(await db.query('SELECT last_value,is_called FROM public."'+relname+'"')).rows};
  }else{
   // PostgreSQL textual jsonb keeps integer precision and an unambiguous
   // canonical field order. Sorting in C collation makes rows order-independent.
   const {rows}=await db.query('SELECT to_jsonb(t)::text AS row FROM public."'+relname+'" t ORDER BY (to_jsonb(t)::text) COLLATE "C"');
   const hash=createHash('sha256');
   for(const {row} of rows)hash.update(row+'\n');
   inventory[relname]={kind:relkind,count:rows.length,sha256:hash.digest('hex')};
  }
 }
 return inventory;
}

// The only external binaries are PostgreSQL's matching-major client tools.
// No inherited PG environment, provider secrets, output file or production URL.
function fixtureTool(program,args,config,input){
 const container=process.env.SCHOOLDAY_POSTGRES_FIXTURE_CONTAINER;
 if(process.env.GITHUB_ACTIONS==='true'||container){
  assert.ok(process.env.GITHUB_ACTIONS==='true'&&/^[a-f0-9]{64}$/.test(container??''),'Expected the isolated CI PostgreSQL service');
 }
 assert.ok(['pg_dump','pg_restore'].includes(program));
 assert.ok(['127.0.0.1','localhost'].includes(config.host)&&config.ssl===false);
 assert.match(config.database,/^schoolday_fixture_legacy_(import|before_[a-f0-9]{12}|after_[a-f0-9]{12}|corrupt_[a-f0-9]{12})$/);
 const env={PATH:process.env.PATH||'/usr/bin:/bin',LC_ALL:'C',PGPASSFILE:'/dev/null',PGCONNECT_TIMEOUT:'5',
  PGHOST:container?'127.0.0.1':config.host,PGPORT:container?'5432':String(config.port),
  PGUSER:config.user,PGPASSWORD:config.password,PGDATABASE:config.database,PGSSLMODE:'disable'};
 const executable=container?'docker':program;
 const flags=container?['exec','-i',...Object.keys(env).filter(k=>k.startsWith('PG')).flatMap(k=>['--env',k]),container,program,...args]:args;
 const result=spawnSync(executable,flags,{env,input,timeout:30000,maxBuffer:32*1024*1024});
 assert.ok(!result.error&&!result.signal,program+' did not finish');
 return result;
}
function dumpFixture(config){
 const result=fixtureTool('pg_dump',['--format=custom','--no-password'],config);
 assert.equal(result.status,0,'fixture backup must succeed');
 assert.equal(result.stdout.subarray(0,5).toString(),'PGDMP');
 return result.stdout;
}
async function restoreIndependentCopies(admin,config,beforeDump,afterDump,baseline,imported,beforeInventory,afterInventory){
 const suffix=randomBytes(6).toString('hex');
 const created=[],clients=[];
 const cleanup=[];
 let failure;
 try{
  for(const label of ['before','after','corrupt']){
   const database='schoolday_fixture_legacy_'+label+'_'+suffix;
   // Generated exact fixture names, never replace or drop existing databases.
   await admin.query('CREATE DATABASE '+database+' TEMPLATE template0');
   created.push(database);
   const client=new pg.Pool({...config,database,max:1,query_timeout:15000});
   clients.push(client);
   assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name,database);
   const {rows:[empty]}=await client.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'");
   assert.equal(empty.n,0);
  }
  const [before,after,corrupt]=clients;
  const options=['--exit-on-error','--single-transaction','--no-owner','--no-privileges','--no-password'];
  const restore=(database,archive)=>fixtureTool('pg_restore',[...options,'--dbname='+database],{...config,database},archive);
  assert.equal(restore(created[0],beforeDump).status,0,'restore before transfer');
  assert.deepEqual(await destinationState(before),baseline,'rollback snapshot reproduces the original migrated database');
  assert.equal(restore(created[1],afterDump).status,0,'restore committed transfer');
  assert.deepEqual(await destinationState(after),imported,'copied fields and sequence survive an independent backup');
  assert.deepEqual(await archiveInventory(before),beforeInventory,'all migrated relations and sequences survive rollback restore');
  assert.deepEqual(await archiveInventory(after),afterInventory,'all migrated relations and sequences survive post-transfer restore');
  await migrateTarget(before);
  await migrateTarget(after);
  assert.deepEqual(await destinationState(before),baseline,'rollback snapshot remains migration-idempotent');
  assert.deepEqual(await destinationState(after),imported,'committed snapshot remains migration-idempotent');
  assert.deepEqual(await archiveInventory(before),beforeInventory);
  assert.deepEqual(await archiveInventory(after),afterInventory);
  // First insertion proves the restored sequence itself holds the high-water
  // mark, without any new reseed or adjustment on the restored database.
  const originalCursor=BigInt(imported.messages_seq_seq[0].last_value);
  assert.equal(imported.messages_seq_seq[0].is_called,false);
  const next=(await after.query("INSERT INTO messages(id,conversation,sender,ciphertext,created) VALUES ('fixture-after-restore','fixture-thread','fixture-a','fixture-after-restore',21) RETURNING seq")).rows[0].seq;
  assert.equal(next,originalCursor.toString(),'restored cursor preserves the deleted legacy high-water mark');
  // Restored DB enforces the real constraints, not just matching rows.
  await assert.rejects(after.query("INSERT INTO point_ledger(id,user_id,order_id,kind,delta,created) VALUES ('fixture-duplicate','fixture-a','fixture-paid','credit',100,20)"),{code:'23505'});
  await assert.rejects(after.query("INSERT INTO messages(id,conversation,sender,ciphertext,created) VALUES ('fixture-orphan','fixture-missing','fixture-a','fixture-orphan',20)"),{code:'23503'});
  const bad=restore(created[2],afterDump.subarray(0,Math.floor(afterDump.length/2)));
  assert.ok(bad.status!==null&&bad.status!==0,'truncated import backup must be rejected');
  const {rows:[empty]}=await corrupt.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'");
  assert.equal(empty.n,0,'failed restore leaves no partial schema or rows');
  // The source remains fully committed until separately approved rollback; the
  // pre-transfer copy was restored independently and never overwrites it.
  assert.deepEqual(await destinationState(admin),imported);
  assert.deepEqual(await archiveInventory(admin),afterInventory);
 }catch(error){failure=error;}
 finally{
  for(const client of clients)try{await client.end()}catch{cleanup.push('close')}
  // Wait for their own sockets to retire, then drop only our generated databases.
  if(created.length){
   try{
    const deadline=performance.now()+5000;
    let active;
    do{
     active=(await admin.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=ANY($1::text[])',[created])).rows[0].n;
     if(!active)break;
     await delay(25);
    }while(performance.now()<deadline);
    assert.equal(active,0,'fixture sessions still connected');
    for(const database of [...created].reverse()){
     assert.match(database,/^schoolday_fixture_legacy_(before|after|corrupt)_[a-f0-9]{12}$/);
     await admin.query('DROP DATABASE '+database);
    }
    assert.equal((await admin.query('SELECT count(*)::int AS n FROM pg_database WHERE datname=ANY($1::text[])',[created])).rows[0].n,0);
   }catch{cleanup.push('drop or verify absence')}
  }
 }
 if(failure)throw failure;
 assert.equal(cleanup.length,0,'backup fixture cleanup must succeed');
}

test('actual SQLite file copy to migrated PostgreSQL, independent readback, rollback and conflict checks',async t=>{
 const config=databaseConfig(process.env,{allowLocalTest:true});
 assert.ok(process.env.SCHOOLDAY_DB_LOCAL_TEST==='yes'&&config?.ssl===false&&
  ['localhost','127.0.0.1'].includes(config.host)&&config.database==='schoolday_fixture_legacy_import',
  'Use only an empty disposable loopback legacy import fixture');
 const pool=new pg.Pool({...config,max:1,query_timeout:15000});
 try{
  const {rows:[target]}=await pool.query("SELECT current_database() AS name, count(*)::int AS tables FROM pg_tables WHERE schemaname='public'");
  assert.equal(target.name,config.database);
  assert.equal(target.tables,0);
  await migrateTarget(pool);
  const src=fixture(t), original=readFileSync(src);
  const baseline=await destinationState(pool);
  const beforeInventory=await archiveInventory(pool);
  const beforeDump=dumpFixture(config);

  await t.test('source review rejects inconsistent ledger, identity, membership, schema, and sequence before transfer',async()=>{
   for(const [mutate,label] of [
    [db=>db.exec("UPDATE point_ledger SET delta=-110 WHERE id='fixture-reversal-b'"),'legacy_ledger_invariant'],
    [db=>db.exec("UPDATE point_orders SET status='pending' WHERE id='fixture-paid'"),'legacy_ledger_invariant'],
    [db=>db.exec("UPDATE users SET email='not-a-fixture@example.com' WHERE id='fixture-a'"),'non_fixture_identity'],
    [db=>db.exec("UPDATE conversations SET recipient=NULL WHERE id='fixture-thread'"),'source_preflight_failed'],
    [db=>db.exec("CREATE TABLE unexpected(x TEXT)"),'source_preflight_failed'],
    [db=>db.exec("UPDATE sqlite_sequence SET seq=1 WHERE name='messages'"),'legacy_sequence_invalid'],
   ]){
    const bad=fixture(t,mutate),bytes=readFileSync(bad);
    await assert.rejects(rehearseLegacyImport(bad),new RegExp('^Error: '+label+'$'));
    assert.deepEqual(readFileSync(bad),bytes);
    assert.deepEqual(await destinationState(pool),baseline);
   }
  });
  await t.test('fixture guard refuses nonfixture database and nonloopback target before reading SQLite',async()=>{
   for(const url of [
    'postgresql://fixture:fixture@127.0.0.1/schoolday?sslmode=disable',
    'postgresql://fixture:fixture@192.0.2.1/schoolday_fixture_legacy_import?sslmode=require',
   ])await assert.rejects(rehearseLegacyImport('missing.sqlite',{env:{DATABASE_URL:url,SCHOOLDAY_DB_LOCAL_TEST:'yes'}}),/Explicit isolated loopback/);
  });
  await t.test('target schema drift is rejected without changing data or cursors',async()=>{
   await pool.query('ALTER TABLE messages ADD COLUMN fixture_unmapped text');
   try{
    await assert.rejects(rehearseLegacyImport(src,{rollbackOnly:false}),/target_schema_drift/);
   }finally{await pool.query('ALTER TABLE messages DROP COLUMN fixture_unmapped')}
   assert.deepEqual(await destinationState(pool),baseline);
  });
  await t.test('default dry run transfers all mapped rows and rolls back the whole transaction including cursor',async()=>{
   const result=await rehearseLegacyImport(src);
   assert.deepEqual(result,{mode:'synthetic_fixture_only',rolledBack:true,eligibleForImport:false,
    counts:{users:2,conversations:2,messages:2,point_orders:3,point_reversals:2,point_ledger:3},nextMessageCursor:'9007199254740999'});
   assert.deepEqual(await destinationState(pool),baseline);
   assert.deepEqual(readFileSync(src),original);
  });
  await t.test('constraint failure after users and conversations leaves no partial transfer',async()=>{
   // A synthetic constraint on the disposable target forces a late failure.
   await pool.query("ALTER TABLE messages ADD CONSTRAINT fixture_refuse_message CHECK (id<>'fixture-message-b')");
   try{
    await assert.rejects(rehearseLegacyImport(src,{rollbackOnly:false}),/fixture_transfer_failed/);
    assert.deepEqual(await destinationState(pool),baseline);
   }finally{await pool.query('ALTER TABLE messages DROP CONSTRAINT fixture_refuse_message')}
  });
  await t.test('target content mutation is detected before commit and sequence restart rolls back',async()=>{
   await pool.query(`CREATE FUNCTION fixture_mutate_message() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.ciphertext := 'fixture-corrupted'; RETURN NEW; END $$;
    CREATE TRIGGER fixture_mutate BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION fixture_mutate_message()`);
   try{
    await assert.rejects(rehearseLegacyImport(src,{rollbackOnly:false}),/reconciliation_mismatch:messages/);
    assert.deepEqual(await destinationState(pool),baseline);
   }finally{await pool.query('DROP TRIGGER fixture_mutate ON messages; DROP FUNCTION fixture_mutate_message()')}
  });
  await t.test('committed transfer, independent archive restore and rollback preserve rows, restrictions and message cursors',async()=>{
   const result=await rehearseLegacyImport(src,{rollbackOnly:false});
   assert.equal(result.rolledBack,false);
   assert.equal(result.eligibleForImport,false);
   const users=(await pool.query("SELECT id,email,welcome_points,nric_adult_confirmed,primary_institution_id FROM users WHERE id LIKE 'fixture-%' ORDER BY id")).rows;
   assert.deepEqual(users,[
    {id:'fixture-a',email:'a@example.invalid',welcome_points:'0',nric_adult_confirmed:false,primary_institution_id:null},
    {id:'fixture-b',email:'b@example.invalid',welcome_points:'0',nric_adult_confirmed:false,primary_institution_id:null},
   ]);
   assert.deepEqual((await pool.query('SELECT seq,id,ciphertext FROM messages ORDER BY seq')).rows,[
    {seq:'9007199254740992',id:'fixture-message-a',ciphertext:'fixture-cipher-a'},
    {seq:'9007199254740993',id:'fixture-message-b',ciphertext:'fixture-cipher-b'},
   ]);
   assert.equal((await pool.query("SELECT recipient FROM conversations WHERE id='fixture-pending'")).rows[0].recipient,null);
   assert.deepEqual((await pool.query('SELECT user_id,sum(delta)::text AS balance FROM point_ledger GROUP BY user_id ORDER BY user_id')).rows,
    [{user_id:'fixture-a',balance:'100'},{user_id:'fixture-b',balance:'0'}]);
   assert.equal((await pool.query('SELECT count(*)::int AS n FROM point_reversals')).rows[0].n,2);
   for(const table of ['sessions','challenges','limits'])assert.equal((await pool.query('SELECT count(*)::int AS n FROM '+table)).rows[0].n,0);
   assert.deepEqual((await pool.query("SELECT * FROM users WHERE id NOT LIKE 'fixture-%' ORDER BY id")).rows,baseline.users);
   assert.deepEqual((await pool.query('SELECT * FROM schema_migrations ORDER BY id')).rows,baseline.schema_migrations);
   const beforeRetry=await destinationState(pool);
   await assert.rejects(rehearseLegacyImport(src,{rollbackOnly:false}),/target_not_empty/);
   assert.deepEqual(await destinationState(pool),beforeRetry);
   const afterInventory=await archiveInventory(pool);
   const afterDump=dumpFixture(config);
   await restoreIndependentCopies(pool,config,beforeDump,afterDump,baseline,beforeRetry,beforeInventory,afterInventory);
   assert.deepEqual(await destinationState(pool),beforeRetry);
   const next=(await pool.query("INSERT INTO messages(id,conversation,sender,ciphertext,created) VALUES ('fixture-next','fixture-thread','fixture-a','fixture-next',15) RETURNING seq")).rows[0].seq;
   assert.equal(next,'9007199254740999');
   assert.deepEqual(readFileSync(src),original);
  });
 }finally{await pool.end()}
});

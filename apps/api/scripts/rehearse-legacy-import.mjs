// Non-live rehearsal only. No runtime wiring or production import entry point.
// The caller must create its own disposable database and fictional SQLite file.
// This exercises the mapped copy, exact reconciliation and transaction rollback.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { databaseConfig } from '../src/database.mjs';
import { inspectLegacySqliteSnapshot } from '../src/legacy-sqlite-preflight.mjs';
import pg from 'pg';

const inventory = JSON.parse(readFileSync(new URL('../../../database/contracts/legacy-server-sqlite-postgres.json', import.meta.url), 'utf8'));
const tables = ['users','conversations','messages','point_orders','point_reversals','point_ledger'];
const keys = {users:'id',conversations:'id',messages:'seq',point_orders:'id',point_reversals:'payment_id',point_ledger:'id'};
const transients = ['challenges','sessions','limits'];
const integerColumns = new Set(['created','seq','points','amount_sen','delta','expires','attempts','count']);
const ident = x => '"' + x.replaceAll('"','""') + '"';
const checksum = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const normal = rows => rows.map(row => Object.fromEntries(Object.entries(row).map(([field,value]) => [field,typeof value==='bigint'?value.toString():value])));
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const sortable = (rows,key) => rows.sort((a,b) => key==='seq' ? (BigInt(a[key])<BigInt(b[key])?-1:BigInt(a[key])>BigInt(b[key])?1:0) : a[key]<b[key]?-1:a[key]>b[key]?1:0);

function selectRows(db,table){
 const q=db.prepare('SELECT '+inventory.tables[table].columns.map(ident).join(',')+' FROM '+ident(table));
 q.setReadBigInts(true);
 return sortable(normal(q.all()),keys[table]);
}
function fixtureConfig(env){
 const config=databaseConfig(env,{allowLocalTest:true});
 if(env.SCHOOLDAY_DB_LOCAL_TEST!=='yes'||config?.ssl!==false||
   !['127.0.0.1','localhost'].includes(config.host)||config.database!=='schoolday_fixture_legacy_import'){
  throw Error('Explicit isolated loopback legacy import fixture required');
 }
 return config;
}
function reject(reason){throw Error(reason)}
function verifySynthetic(rows){
 // No real account, identity digest, message, settlement or provider material.
 // Only the generated fictional inventory is eligible for a rehearsal.
 for(const row of rows.users){
  if(!row.id.startsWith('fixture-')||!row.email.endsWith('@example.invalid')||
    !row.nric_digest.startsWith('fixture-')||!row.name.startsWith('Fixture '))reject('non_fixture_identity');
 }
 for(const table of tables.filter(t=>t!=='users')){
  for(const row of rows[table]){
   if(table==='messages'){
    if(!row.id.startsWith('fixture-')||!row.ciphertext.startsWith('fixture-'))reject('non_fixture_message');
   }else if(!row[keys[table]].startsWith('fixture-'))reject('non_fixture_reference');
   if(table==='conversations'&&!row.target_email.endsWith('@example.invalid'))reject('non_fixture_invitation');
   if(table==='point_orders'&&(row.provider!=='fixture'||!row.package_id.startsWith('fixture-')||
     [row.session_id,row.payment_id].some(x=>x!==null&&!x.startsWith('fixture-'))))reject('non_fixture_order');
  }
 }
}
function validateLedger(db){
 // Exact parity cannot legitimize an invalid historical ledger.
 const invalid=db.prepare(`SELECT 1 FROM point_ledger l JOIN point_orders o ON o.id=l.order_id
 WHERE o.points<=0 OR (l.kind='credit' AND l.delta<>o.points)
 OR (l.kind='reversal' AND l.delta<>-o.points) OR l.kind NOT IN ('credit','reversal') LIMIT 1`).get();
 const state=db.prepare(`SELECT 1 FROM point_orders o
 LEFT JOIN point_ledger c ON c.order_id=o.id AND c.kind='credit'
 LEFT JOIN point_ledger r ON r.order_id=o.id AND r.kind='reversal'
 LEFT JOIN point_reversals v ON v.payment_id=o.payment_id
 WHERE o.points<=0 OR o.amount_sen<0 OR
 (o.status='pending' AND (o.payment_id IS NOT NULL OR c.order_id IS NOT NULL OR r.order_id IS NOT NULL))
 OR (o.status IN ('paid','reversed') AND (o.session_id IS NULL OR o.payment_id IS NULL OR c.order_id IS NULL))
 OR (o.status='paid' AND (r.order_id IS NOT NULL OR v.payment_id IS NOT NULL))
 OR (o.status='reversed' AND (r.order_id IS NULL OR v.payment_id IS NULL))
 OR o.status NOT IN ('pending','paid','reversed') LIMIT 1`).get();
 if(invalid||state)reject('legacy_ledger_invariant');
}
async function verifyTargetLayout(client){
 const {rows:columns}=await client.query("SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public'");
 for(const [table,entry] of Object.entries(inventory.tables)){
  if(entry.targetOnly===null)continue;
  const actual=columns.filter(c=>c.table_name===table);
  if(!same(actual.map(c=>c.column_name).sort(),[...entry.columns,...entry.targetOnly].sort()))reject('target_schema_drift');
  if(entry.policy!=='do_not_copy_engine_metadata'){
   for(const col of entry.columns){
    const expected=integerColumns.has(col)?'bigint':'text';
    if(actual.find(c=>c.column_name===col)?.data_type!==expected)reject('target_schema_drift');
   }
  }
 }
 // PostgreSQL migration seeds one reserved demo identity. Preserve it;
 // no other accounts, payment rows or messages are allowed in this fixture.
 const {rowCount}=await client.query("SELECT 1 FROM users WHERE id <> 'd38a90b1-12a4-4e88-9a20-000000000001' LIMIT 1");
 if(rowCount)reject('target_not_empty');
 for(const table of [...tables.filter(t=>t!=='users'),...transients]){
  if((await client.query('SELECT 1 FROM '+ident(table)+' LIMIT 1')).rowCount)reject('target_not_empty');
 }
}

export async function rehearseLegacyImport(path,{env=process.env,rollbackOnly=true}={}){
 const config=fixtureConfig(env);
 if(typeof rollbackOnly!=='boolean')reject('invalid_rehearsal_mode');
 const preflight=inspectLegacySqliteSnapshot(path);
 if(!preflight.schemaMatches||preflight.issues.length)reject('source_preflight_failed');
 const before=checksum(path);
 const legacy=new DatabaseSync(path,{readOnly:true});
 const client=new pg.Client({...config,query_timeout:15000});
 let connected=false,inTransaction=false;
 try{
  legacy.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
  const rows=Object.fromEntries(tables.map(table=>[table,selectRows(legacy,table)]));
  verifySynthetic(rows);
  validateLedger(legacy);
  const getSeq=legacy.prepare("SELECT seq FROM sqlite_sequence WHERE name='messages'");
  getSeq.setReadBigInts(true);
  const stored=getSeq.get()?.seq??0n;
  const max=rows.messages.reduce((n,r)=>BigInt(r.seq)>n?BigInt(r.seq):n,0n);
  if(stored<max||stored<0n||stored>=9223372036854775807n)reject('legacy_sequence_invalid');
  const restart=(stored+1n).toString();
  if(checksum(path)!==before)reject('source_changed');
  await client.connect();connected=true;
  const {rows:[target]}=await client.query('SELECT current_database() AS name');
  if(target.name!==config.database)reject('wrong_target');
  await client.query('BEGIN');inTransaction=true;
  await client.query("SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='10s'");
  await client.query('LOCK TABLE '+[...tables,...transients].map(ident).join(',')+' IN ACCESS EXCLUSIVE MODE');
  await verifyTargetLayout(client);
  const {rows:originalUsers}=await client.query("SELECT * FROM users ORDER BY id");
  const {rows:originalLedger}=await client.query("SELECT id,checksum,applied_at FROM schema_migrations ORDER BY id");
  for(const table of tables){
   const cols=inventory.tables[table].columns;
   for(const row of rows[table]){
    // Never infer target-only entitlements or institutional membership.
    const extra=table==='users'?',welcome_points,nric_adult_confirmed,primary_institution_id':'';
    const values=cols.map((_,i)=>'$'+(i+1)).join(',')+(table==='users'?',0,false,NULL':'');
    await client.query('INSERT INTO '+ident(table)+'('+cols.map(ident).join(',')+extra+') VALUES('+values+')',cols.map(c=>row[c]));
   }
  }
  // Unlike setval(), ALTER ... RESTART is transaction-bound: a dry run
  // must not advance the destination identity high-water mark.
  await client.query('ALTER TABLE messages ALTER COLUMN seq RESTART WITH '+restart);
  for(const table of tables){
   const columns=inventory.tables[table].columns.map(ident).join(',');
   const filter=table==='users'?" WHERE id LIKE 'fixture-%'":'';
   const targetRows=sortable(normal((await client.query('SELECT '+columns+' FROM '+ident(table)+filter)).rows),keys[table]);
   if(!same(rows[table],targetRows))reject('reconciliation_mismatch:'+table);
  }
  if((await client.query("SELECT 1 FROM users WHERE id LIKE 'fixture-%' AND (welcome_points<>0 OR nric_adult_confirmed OR primary_institution_id IS NOT NULL)")).rowCount)reject('unexpected_entitlement');
  if(!same(originalUsers,(await client.query("SELECT * FROM users WHERE id NOT LIKE 'fixture-%' ORDER BY id")).rows)||
    !same(originalLedger,(await client.query("SELECT id,checksum,applied_at FROM schema_migrations ORDER BY id")).rows))reject('target_baseline_changed');
  for(const table of transients)if((await client.query('SELECT 1 FROM '+ident(table)+' LIMIT 1')).rowCount)reject('transient_copied');
  if(checksum(path)!==before)reject('source_changed');
  await client.query(rollbackOnly?'ROLLBACK':'COMMIT');inTransaction=false;
  return {mode:'synthetic_fixture_only',rolledBack:rollbackOnly,eligibleForImport:false,
    counts:Object.fromEntries(tables.map(t=>[t,rows[t].length])),nextMessageCursor:restart};
 }catch(error){
  // No raw row values or database details are emitted to operational logs.
  if(inTransaction)await client.query('ROLLBACK');
  const label=/^[a-z_]+(?::[a-z_]+)?$/.test(error?.message??'')?error.message:'fixture_transfer_failed';
  throw Error(label);
 }finally{
  legacy.close();
  if(connected)await client.end();
 }
}

import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import pg from 'pg';
import {migrate as migrateLegacy} from '../../messaging/migrate.mjs';
import {migrate as migratePostgres} from '../scripts/migrate-postgres.mjs';
import {databaseConfig} from '../src/database.mjs';

// Test data only: each engine is independently seeded. This is intentionally
// not an importer and has no file input, production mode or reusable DSN.
const comparisons = {
 // Migration-owned PostgreSQL accounts are not legacy rows.
 accounts: "SELECT id,name,email,nric_digest,created FROM users WHERE id LIKE 'fixture-%' ORDER BY id",
 conversations: 'SELECT id,creator,target_email,recipient,created FROM conversations ORDER BY id',
 messages: 'SELECT seq,id,conversation,sender,ciphertext,created FROM messages ORDER BY seq',
 orders: 'SELECT id,user_id,package_id,points,amount_sen,provider,session_id,payment_id,status,created FROM point_orders ORDER BY id',
 reversals: 'SELECT payment_id,created FROM point_reversals ORDER BY payment_id',
 ledger: 'SELECT id,user_id,order_id,kind,delta,created FROM point_ledger ORDER BY id',
 balances: 'SELECT user_id,SUM(delta) AS balance FROM point_ledger GROUP BY user_id ORDER BY user_id',
};
const fixtures = [
 "INSERT INTO users(id,name,email,nric_digest,created) VALUES ('fixture-a','Test A','a@example.invalid','fixture-digest-a',1),('fixture-b','Test B','b@example.invalid','fixture-digest-b',2),('fixture-c','Test C','c@example.invalid','fixture-digest-c',2)",
 "INSERT INTO conversations(id,creator,target_email,recipient,created) VALUES ('fixture-thread','fixture-a','b@example.invalid','fixture-b',3),('fixture-pending','fixture-a','c@example.invalid',NULL,3)",
 "INSERT INTO messages(seq,id,conversation,sender,ciphertext,created) VALUES (9007199254740992,'fixture-msg-a','fixture-thread','fixture-a','fixture-cipher-a',9007199254740992),(9007199254740993,'fixture-msg-b','fixture-thread','fixture-b','fixture-cipher-b',9007199254740993)",
 "INSERT INTO point_orders(id,user_id,package_id,points,amount_sen,provider,session_id,payment_id,status,created) VALUES ('fixture-order-a','fixture-a','fixture-test',100,500,'fixture','fixture-session-a','fixture-payment-a','paid',1),('fixture-order-b','fixture-b','fixture-test',100,500,'fixture','fixture-session-b','fixture-payment-b','paid',2),('fixture-order-c','fixture-c','fixture-test',100,500,'fixture','fixture-session-c','fixture-payment-c','reversed',3),('fixture-order-pending','fixture-a','fixture-test',100,500,'fixture','fixture-session-pending',NULL,'pending',3)",
 "INSERT INTO point_reversals(payment_id,created) VALUES ('fixture-payment-c',4),('fixture-reversal-before-order',3)",
 "INSERT INTO point_ledger(id,user_id,order_id,kind,delta,created) VALUES ('fixture-credit-a','fixture-a','fixture-order-a','credit',100,1),('fixture-credit-b','fixture-b','fixture-order-b','credit',100,2),('fixture-credit-c','fixture-c','fixture-order-c','credit',100,3),('fixture-reversed-c','fixture-c','fixture-order-c','reversal',-100,4)",
];
const quoteIdentifier=name=>'"'+name.replaceAll('"','""')+'"';
function missingSourceKeys(legacy,keyColumns){
 const issues=[];
 for(const {relation,column} of keyColumns){
  // Identifiers are from the verified schema inventory, not records.
  const {nullRows}=legacy.prepare(
   'SELECT COUNT(*) AS nullRows FROM '+quoteIdentifier(relation)+' WHERE '+quoteIdentifier(column)+' IS NULL').get();
  if(nullRows)issues.push({relation,column,nullRows});
 }
 return issues;
}
function sqliteRows(db,sql) {
 const statement=db.prepare(sql);
 statement.setReadBigInts(true);
 return statement.all();
}
const normal = rows => rows.map(row=>Object.fromEntries(Object.entries(row).map(([field,value])=>[field,typeof value==='bigint'?value.toString():value])));
// Compare referential ownership independently of row equality. The same
// bad reference in both fixture stores is not a successful reconciliation.
const invalidLedgerOwnership=`SELECT 1 FROM point_ledger l LEFT JOIN point_orders o ON o.id=l.order_id
 WHERE o.id IS NULL OR o.user_id IS NULL OR l.user_id IS NULL OR o.user_id<>l.user_id LIMIT 1`;
// The legacy writer credits the full order and reverses that exact delta.
// Check each magnitude, not just the user's balance after a full reversal.
const invalidLedgerAmounts=`SELECT 1 FROM point_ledger l JOIN point_orders o ON o.id=l.order_id
 WHERE CASE WHEN o.points<=0 THEN TRUE WHEN l.kind='credit' THEN l.delta<>o.points
            WHEN l.kind='reversal' THEN l.delta<>-o.points ELSE TRUE END LIMIT 1`;
// The legacy writer commits order status and ledger rows together. An
// unmatched reversal marker is valid: the provider event may arrive first.
const invalidLedgerState=`SELECT 1 FROM point_orders o
 LEFT JOIN point_ledger c ON c.order_id=o.id AND c.kind='credit'
 LEFT JOIN point_ledger r ON r.order_id=o.id AND r.kind='reversal'
 LEFT JOIN point_reversals v ON v.payment_id=o.payment_id
 WHERE (o.status='pending' AND (o.payment_id IS NOT NULL OR c.order_id IS NOT NULL OR r.order_id IS NOT NULL))
    OR (o.status IN ('paid','reversed') AND (o.session_id IS NULL OR o.payment_id IS NULL OR c.order_id IS NULL))
    OR (o.status='paid' AND (r.order_id IS NOT NULL OR v.payment_id IS NOT NULL))
    OR (o.status='reversed' AND (r.order_id IS NULL OR v.payment_id IS NULL))
 LIMIT 1`;
// Both relay versions require acceptance and a participant as sender.
// Compare only the existence of bad rows, never content or identifiers.
const invalidMessageMembership=`SELECT 1 FROM messages m LEFT JOIN conversations c ON c.id=m.conversation
 WHERE c.id IS NULL OR c.recipient IS NULL OR (m.sender<>c.creator AND m.sender<>c.recipient) LIMIT 1`;
async function differingRelations(sqlite,db) {
 const different=[];
 for(const [label,sql] of Object.entries(comparisons)){
  const legacy=normal(sqliteRows(sqlite,sql));
  const target=normal((await db.query(sql)).rows);
  if(JSON.stringify(legacy)!==JSON.stringify(target))different.push(label);
 }
 if(sqlite.prepare(invalidLedgerOwnership).get())different.push('sqliteLedgerOwnership');
 if((await db.query(invalidLedgerOwnership)).rowCount)different.push('postgresLedgerOwnership');
 if(sqlite.prepare(invalidLedgerAmounts).get())different.push('sqliteLedgerAmounts');
 if((await db.query(invalidLedgerAmounts)).rowCount)different.push('postgresLedgerAmounts');
 if(sqlite.prepare(invalidLedgerState).get())different.push('sqliteLedgerState');
 if((await db.query(invalidLedgerState)).rowCount)different.push('postgresLedgerState');
 if(sqlite.prepare(invalidMessageMembership).get())different.push('sqliteMessageMembership');
 if((await db.query(invalidMessageMembership)).rowCount)different.push('postgresMessageMembership');
 return different;
}
// Compare metadata only. New source tables and new columns on either mapped
// side require an explicit review classification, rather than silent copying.
async function verifyMappingInventory(legacy,db){
 const {tables}=JSON.parse(readFileSync(new URL('../../../database/contracts/legacy-server-sqlite-postgres.json',import.meta.url),'utf8'));
 const sourceNames=legacy.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(r=>r.name);
 assert.deepEqual(sourceNames.sort(),Object.keys(tables).sort(),'unclassified legacy relation');
 const validPolicies=new Set(['review_candidate','exclude_transient','ledger_review_hold','do_not_copy_engine_metadata']);
 const destination=(await db.query("SELECT table_name,column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema='public'")).rows;
 const keyColumns=[];
 for(const [name,entry] of Object.entries(tables)){
  assert.ok(validPolicies.has(entry.policy),'unclassified policy: '+name);
  const source=legacy.prepare('SELECT name,type,pk,[notnull] AS required FROM pragma_table_info(?)').all(name);
  assert.deepEqual(source.map(r=>r.name).sort(),[...entry.columns].sort(),'legacy columns drifted: '+name);
  const target=destination.filter(r=>r.table_name===name);
  if(entry.targetOnly===null){
   assert.equal(target.length,0,'unexpected PostgreSQL relation: '+name);
   continue;
  }
  assert.deepEqual(target.map(r=>r.column_name).sort(),[...entry.columns,...entry.targetOnly].sort(),'target columns drifted: '+name);
  if(entry.policy==='do_not_copy_engine_metadata')continue;
  for(const column of source){
   const type={TEXT:'text',INTEGER:'bigint'}[column.type];
   assert.ok(type,'unclassified legacy column type: '+name+'.'+column.name);
   const mapped=target.find(r=>r.column_name===column.name);
   assert.equal(mapped?.data_type,type,'target type drifted: '+name+'.'+column.name);
   if((entry.policy==='review_candidate'||entry.policy==='ledger_review_hold')&&
    column.type==='TEXT'&&column.pk>0&&!column.required&&mapped.is_nullable==='NO'){
    keyColumns.push({relation:name,column:column.name});
   }
  }
 }
 return keyColumns;
}

test('synthetic SQLite and PostgreSQL reconciliation detects row drift even when totals match',async()=>{
 const config=databaseConfig(process.env,{allowLocalTest:true});
 assert.ok(process.env.SCHOOLDAY_DB_LOCAL_TEST==='yes' && config?.ssl===false &&
   ['127.0.0.1','localhost'].includes(config.host) && config.database==='schoolday_fixture_sqlite_parity',
   'An explicit empty loopback schoolday_fixture_sqlite_parity database is required');
 const db=new pg.Pool({...config,max:1,query_timeout:5000});
 const legacy=new DatabaseSync(':memory:');
 try{
  const {rows:[target]}=await db.query("SELECT current_database() AS name, count(*)::int AS tables FROM pg_tables WHERE schemaname='public'");
  assert.equal(target.name,'schoolday_fixture_sqlite_parity');
  assert.equal(target.tables,0,'Expected an empty PostgreSQL fixture');
  migrateLegacy(legacy);
  await migratePostgres(db);
  const keyColumns=await verifyMappingInventory(legacy,db);
  for(const sql of fixtures){
   legacy.exec(sql);
   await db.query(sql);
  }

  assert.deepEqual(missingSourceKeys(legacy,keyColumns),[]);
  // The legacy rowid tables admit NULL in these TEXT primary keys. Use only
  // fictional rows, then roll back so the parity cases below stay independent.
  const nullThread="INSERT INTO conversations(id,creator,target_email,recipient,created) VALUES (NULL,'fixture-a','null-key@example.invalid',NULL,7)";
  const nullReversal="INSERT INTO point_reversals(payment_id,created) VALUES (NULL,8)";
  legacy.exec('BEGIN');
  try{
   legacy.exec(nullThread);
   legacy.exec(nullThread);
   legacy.exec(nullReversal);
   legacy.exec("INSERT INTO limits(bucket,count,expires) VALUES (NULL,1,9)");
   await assert.rejects(db.query(nullThread),{code:'23502'});
   await assert.rejects(db.query(nullReversal),{code:'23502'});
   assert.deepEqual(missingSourceKeys(legacy,keyColumns),[
    {relation:'conversations',column:'id',nullRows:2},
    {relation:'point_reversals',column:'payment_id',nullRows:1},
   ]);
  }finally{legacy.exec('ROLLBACK')}
  assert.deepEqual(missingSourceKeys(legacy,keyColumns),[]);
  assert.deepEqual(await differingRelations(legacy,db),[]);
  const messageOrder=normal(sqliteRows(legacy,comparisons.messages)).map(row=>row.seq);
  assert.deepEqual(messageOrder,['9007199254740992','9007199254740993'],'adjacent 64-bit IDs must stay distinct');
  // Explicit 64-bit IDs in the disposable target don't update its sequence.
  // Align the untouched fixture sequence to the seeded maximum, then use
  // ordinary inserts on both engines. This is not a production import step.
  const {rows:[sequence]}=await db.query(
   "SELECT pg_get_serial_sequence('public.messages','seq') AS name, MAX(seq)::text AS maximum FROM messages");
  assert.ok(sequence.name,'The target message cursor must have an owned sequence');
  assert.equal(sequence.maximum,messageOrder.at(-1));
  await db.query('SELECT setval($1::regclass,$2::bigint,true)',[sequence.name,sequence.maximum]);
  const appended="INSERT INTO messages(id,conversation,sender,ciphertext,created) VALUES ('fixture-msg-next','fixture-thread','fixture-a','fixture-cipher-next',4)";
  legacy.exec(appended);
  const {rows:[generated]}=await db.query(appended+' RETURNING seq::text AS seq');
  const expected=(BigInt(sequence.maximum)+1n).toString();
  assert.equal(generated.seq,expected,'The new target cursor must sort after all imported cursors');
  assert.deepEqual(normal(sqliteRows(legacy,comparisons.messages)).map(row=>row.seq),[...messageOrder,expected]);
  assert.deepEqual(await differingRelations(legacy,db),[]);
  // Make one synthetic field inconsistent while preserving every row count.
  for(const [label,alter,restore] of [
   ['accounts',"UPDATE users SET email='different-owner@example.invalid' WHERE id='fixture-b'",
     "UPDATE users SET email='b@example.invalid' WHERE id='fixture-b'"],
   ['accounts',"UPDATE users SET name='Different fixture name' WHERE id='fixture-b'",
     "UPDATE users SET name='Test B' WHERE id='fixture-b'"],
   ['accounts',"UPDATE users SET nric_digest='other-opaque-fixture' WHERE id='fixture-b'",
     "UPDATE users SET nric_digest='fixture-digest-b' WHERE id='fixture-b'"],
   ['conversations',"UPDATE conversations SET recipient=NULL WHERE id='fixture-thread'",
     "UPDATE conversations SET recipient='fixture-b' WHERE id='fixture-thread'"],
   ['messages',"UPDATE messages SET ciphertext='fixture-cipher-drift' WHERE id='fixture-msg-b'",
     "UPDATE messages SET ciphertext='fixture-cipher-b' WHERE id='fixture-msg-b'"],
   ['orders',"UPDATE point_orders SET payment_id='fixture-payment-drift' WHERE id='fixture-order-b'",
     "UPDATE point_orders SET payment_id='fixture-payment-b' WHERE id='fixture-order-b'"],
   ['reversals',"UPDATE point_reversals SET created=5 WHERE payment_id='fixture-payment-c'",
     "UPDATE point_reversals SET created=4 WHERE payment_id='fixture-payment-c'"],
  ]){
   assert.equal((await db.query(alter)).rowCount,1);
   // Clearing this fixture's recipient also invalidates its stored messages.
   assert.deepEqual(await differingRelations(legacy,db),label==='conversations'
    ?['conversations','postgresMessageMembership']:[label]);
   assert.equal((await db.query(restore)).rowCount,1);
   assert.deepEqual(await differingRelations(legacy,db),[]);
  }
  // Compare application membership independently from equal rows and foreign keys.
  const unrelatedSender="UPDATE messages SET sender='fixture-c' WHERE id='fixture-msg-b'";
  const restoreSender="UPDATE messages SET sender='fixture-b' WHERE id='fixture-msg-b'";
  legacy.exec(unrelatedSender);
  assert.deepEqual(await differingRelations(legacy,db),['messages','sqliteMessageMembership']);
  assert.equal((await db.query(unrelatedSender)).rowCount,1);
  assert.deepEqual(await differingRelations(legacy,db),['sqliteMessageMembership','postgresMessageMembership']);
  legacy.exec(restoreSender);
  assert.deepEqual(await differingRelations(legacy,db),['messages','postgresMessageMembership']);
  assert.equal((await db.query(restoreSender)).rowCount,1);
  assert.deepEqual(await differingRelations(legacy,db),[]);

  // An empty pending conversation is valid; a pending conversation with
  // messages must not reconcile even if both sides agree.
  const unaccept="UPDATE conversations SET recipient=NULL WHERE id='fixture-thread'";
  const reaccept="UPDATE conversations SET recipient='fixture-b' WHERE id='fixture-thread'";
  legacy.exec(unaccept);
  assert.equal((await db.query(unaccept)).rowCount,1);
  assert.deepEqual(await differingRelations(legacy,db),['sqliteMessageMembership','postgresMessageMembership']);
  legacy.exec(reaccept);
  assert.equal((await db.query(reaccept)).rowCount,1);
  assert.deepEqual(await differingRelations(legacy,db),[]);

  // Inflate a credit and its full reversal by the same amount: counts,
  // ownership, net balance, and (once both stores agree) row parity are intact.
  const wrongAmount="UPDATE point_ledger SET delta=CASE kind WHEN 'credit' THEN 110 ELSE -110 END WHERE order_id='fixture-order-c'";
  const correctAmount="UPDATE point_ledger SET delta=CASE kind WHEN 'credit' THEN 100 ELSE -100 END WHERE order_id='fixture-order-c'";
  assert.equal((await db.query(wrongAmount)).rowCount,2);
  assert.deepEqual(await differingRelations(legacy,db),['ledger','postgresLedgerAmounts']);
  legacy.exec(wrongAmount);
  assert.deepEqual(await differingRelations(legacy,db),['sqliteLedgerAmounts','postgresLedgerAmounts']);
  assert.equal((await db.query(correctAmount)).rowCount,2);
  assert.deepEqual(await differingRelations(legacy,db),['ledger','sqliteLedgerAmounts']);
  legacy.exec(correctAmount);
  assert.deepEqual(await differingRelations(legacy,db),[]);

  // A reversed order with both its credit and reversal incorrectly removed
  // leaves the user's net balance at zero. Independent state checks must
  // still flag it even after both engines contain exactly the same data.
  const missingEntries="DELETE FROM point_ledger WHERE order_id='fixture-order-c'";
  const restoreEntries="INSERT INTO point_ledger(id,user_id,order_id,kind,delta,created) VALUES ('fixture-credit-c','fixture-c','fixture-order-c','credit',100,3),('fixture-reversed-c','fixture-c','fixture-order-c','reversal',-100,4)";
  legacy.exec(missingEntries);
  assert.deepEqual(await differingRelations(legacy,db),['ledger','balances','sqliteLedgerState']);
  assert.equal((await db.query(missingEntries)).rowCount,2);
  assert.deepEqual(await differingRelations(legacy,db),['sqliteLedgerState','postgresLedgerState']);
  legacy.exec(restoreEntries);
  assert.equal((await db.query(restoreEntries)).rowCount,2);
  assert.deepEqual(await differingRelations(legacy,db),[]);

  for(const [change,restore,relation] of [
   ["UPDATE point_orders SET status='pending' WHERE id='fixture-order-a'",
    "UPDATE point_orders SET status='paid' WHERE id='fixture-order-a'",'orders'],
   ["UPDATE point_orders SET status='paid' WHERE id='fixture-order-c'",
    "UPDATE point_orders SET status='reversed' WHERE id='fixture-order-c'",'orders'],
   ["DELETE FROM point_reversals WHERE payment_id='fixture-payment-c'",
    "INSERT INTO point_reversals VALUES('fixture-payment-c',4)",'reversals'],
  ]){
   assert.equal((await db.query(change)).rowCount,1);
   assert.deepEqual(await differingRelations(legacy,db),[relation,'postgresLedgerState']);
   legacy.exec(change);
   assert.deepEqual(await differingRelations(legacy,db),['sqliteLedgerState','postgresLedgerState']);
   assert.equal((await db.query(restore)).rowCount,1);
   legacy.exec(restore);
   assert.deepEqual(await differingRelations(legacy,db),[]);
  }

  const swap="UPDATE point_ledger SET user_id=CASE id WHEN 'fixture-credit-a' THEN 'fixture-b' ELSE 'fixture-a' END WHERE id IN ('fixture-credit-a','fixture-credit-b')";
  const restore="UPDATE point_ledger SET user_id=CASE id WHEN 'fixture-credit-a' THEN 'fixture-a' ELSE 'fixture-b' END WHERE id IN ('fixture-credit-a','fixture-credit-b')";
  assert.equal((await db.query(swap)).rowCount,2);
  assert.deepEqual(await differingRelations(legacy,db),['ledger','postgresLedgerOwnership'],'equal balances and row counts cannot make swapped order links reconcile');
  legacy.exec(swap);
  assert.deepEqual(await differingRelations(legacy,db),['sqliteLedgerOwnership','postgresLedgerOwnership'],
   'identical incorrect ledger rows must not reconcile');
  assert.equal((await db.query(restore)).rowCount,2);
  assert.deepEqual(await differingRelations(legacy,db),['ledger','sqliteLedgerOwnership']);
  legacy.exec(restore);
  assert.deepEqual(await differingRelations(legacy,db),[]);
  assert.equal((await db.query(swap)).rowCount,2);
  await db.query("DELETE FROM messages WHERE id='fixture-msg-b'");
  assert.deepEqual(await differingRelations(legacy,db),['messages','ledger','postgresLedgerOwnership']);
 }finally{
  legacy.close();
  await db.end();
 }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from '../../messaging/migrate.mjs';
import { inspectLegacySqliteSnapshot } from '../src/legacy-sqlite-preflight.mjs';

function fixture(t, mutate=()=>{}){
 const folder=mkdtempSync(join(tmpdir(),'sd046-offline-'));
 t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const path=join(folder,'synthetic.sqlite');
 const db=new DatabaseSync(path);
 try{
  migrate(db);
  db.exec("INSERT INTO users VALUES ('fixture-a','Fictional A','a@example.invalid','fake-identity-a',1),('fixture-b','Fictional B','b@example.invalid','fake-identity-b',2),('fixture-c','Fictional C','c@example.invalid','fake-identity-c',3)");
  db.exec("INSERT INTO conversations VALUES ('fictional-thread','fixture-a','b@example.invalid','fixture-b',4)");
  db.exec("INSERT INTO messages VALUES (9007199254740993,'fictional-id','fictional-thread','fixture-a','fake-ciphertext',5)");
  db.exec("INSERT INTO sessions VALUES ('fake-session-secret','fixture-a',6)");
  db.exec("INSERT INTO point_orders VALUES ('fictional-order','fixture-a','fixture-package',10,100,'fixture-provider','fixture-checkout','fixture-payment','paid',7)");
  db.exec("INSERT INTO point_ledger VALUES ('fixture-credit','fixture-a','fictional-order','credit',10,7)");
  mutate(db);
 }finally{db.close()}
 return path;
}
test('offline file review uses the actual legacy migrations, preserves bytes and excludes data and credentials',t=>{
 const path=fixture(t),before=readFileSync(path);
 const report=inspectLegacySqliteSnapshot(path);
 assert.deepEqual(readFileSync(path),before);
 assert.equal(report.schemaMatches,true);
 assert.equal(report.eligibleForImport,false);
 assert.deepEqual(report.issues,[]);
 const byName=new Map(report.tables.map(row=>[row.relation,row]));
 assert.equal(byName.size,11);
 assert.equal(byName.get('messages').count,'1');
 assert.equal(byName.get('point_ledger').policy,'ledger_review_hold');
 assert.equal(byName.get('sessions').count,undefined);
 assert.equal(byName.get('sqlite_sequence').count,undefined);
 assert.doesNotMatch(JSON.stringify(report),/example.invalid|Fictional A|fake-|fixture-payment|9007199254740993/);
});
test('schema, including migration checksums, is checked before any data counts',t=>{
 for(const mutate of [
  db=>db.exec('CREATE TABLE unrelated(secret TEXT)'),
  db=>db.exec('ALTER TABLE messages ADD COLUMN unexpected TEXT'),
  db=>db.exec("UPDATE schema_migrations SET checksum='broken'"),
 ]){
  const path=fixture(t,mutate);
  const report=inspectLegacySqliteSnapshot(path);
  assert.equal(report.schemaMatches,false);
  assert.deepEqual(report.tables,[]);
  assert.deepEqual(report.issues,['schema_or_migration_drift']);
 }
});
test('nullable text primary keys and noninteger affinity are reported without disclosing values',t=>{
 const path=fixture(t,db=>{
  db.exec("INSERT INTO conversations VALUES (NULL,'fixture-a','b@example.invalid',NULL,5)");
  db.exec("UPDATE messages SET created='not-an-integer'");
 });
 const report=inspectLegacySqliteSnapshot(path);
 assert.equal(report.schemaMatches,true);
 assert.deepEqual(report.tables.find(x=>x.relation==='conversations').invalidColumns,[{column:'id',count:'1'}]);
 assert.deepEqual(report.tables.find(x=>x.relation==='messages').invalidColumns,[{column:'created',count:'1'}]);
 assert.doesNotMatch(JSON.stringify(report),/not-an-integer|fixture-a/);
});
test('valid foreign keys do not prove message participation or wallet ownership',t=>{
 const path=fixture(t,db=>{
  db.exec("UPDATE messages SET sender='fixture-c'");
  db.exec("UPDATE point_ledger SET user_id='fixture-b'");
 });
 const report=inspectLegacySqliteSnapshot(path);
 assert.ok(report.issues.includes('message_membership'));
 assert.ok(report.issues.includes('ledger_ownership'));
 assert.equal(report.eligibleForImport,false);
});
test('nonexistent or special inputs cannot create a database',t=>{
 const path=fixture(t)+'-absent';
 assert.throws(()=>inspectLegacySqliteSnapshot(path),/^Error: Offline SQLite review failed$/);
 for(const path of [':memory:','file:',''])assert.throws(()=>inspectLegacySqliteSnapshot(path),/Explicit offline SQLite file required/);
});
test('foreign-key violations in a copied legacy file are surfaced as a static label',t=>{
 const path=fixture(t,db=>{
  db.exec('PRAGMA foreign_keys=OFF');
  db.exec("UPDATE messages SET conversation='missing-fictional-thread'");
 });
 const report=inspectLegacySqliteSnapshot(path);
 assert.ok(report.issues.includes('foreign_key_integrity'));
 assert.ok(report.issues.includes('message_membership'));
 assert.doesNotMatch(JSON.stringify(report),/missing-fictional-thread/);
});
test('WAL-mode copies are refused before SQLite opens the review connection',t=>{
 const path=fixture(t);
 const db=new DatabaseSync(path);
 try{db.exec('PRAGMA journal_mode=WAL')}finally{db.close()}
 const before=readFileSync(path);
 assert.throws(()=>inspectLegacySqliteSnapshot(path),/Offline SQLite review failed/);
 assert.deepEqual(readFileSync(path),before);
});

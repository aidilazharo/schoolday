import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {migrate,schemaVersion} from '../migrate.mjs';
test('adopt previous accounts and wallet without losing existing data; repeat safely',()=>{
 const db=new DatabaseSync(':memory:');
 try {
  db.exec('PRAGMA foreign_keys=ON');
  for(const file of ['001-accounts.sql','002-wallet.sql'])db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  db.exec("INSERT INTO users VALUES('a','Test','a@example.invalid','digest',1); INSERT INTO point_orders(id,user_id,package_id,points,amount_sen,provider,status,created) VALUES('o','a','points_100',100,1000,'stripe','paid',1); INSERT INTO point_ledger VALUES('l','a','o','credit',100,1)");
  migrate(db);migrate(db);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM schema_migrations').get().n,schemaVersion);
  assert.equal(db.prepare('SELECT sum(delta) n FROM point_ledger').get().n,100);
  assert.equal(db.prepare("SELECT email FROM users WHERE id='a'").get().email,'a@example.invalid');
  assert.throws(()=>db.exec("INSERT INTO point_ledger VALUES('l2','a','o','credit',100,2)"));
  db.exec("UPDATE schema_migrations SET checksum='invalid' WHERE id='001-accounts.sql'");
  assert.throws(()=>migrate(db),/modified migration/);
  assert.equal(db.prepare('SELECT sum(delta) n FROM point_ledger').get().n,100);
 }finally{db.close()}
});

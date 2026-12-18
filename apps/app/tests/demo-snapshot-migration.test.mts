import {test} from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import {stageDemoSnapshot} from '../src/demoSnapshotMigration.ts';
import type {SnapshotStageIO} from '../src/demoSnapshotMigration.ts';
import {validateLegacyDemoDatabase,verifiedDemoSnapshot} from '../src/demoSnapshotPersistence.ts';

const SQL = await initSqlJs();
const db = new SQL.Database();
db.run("CREATE TABLE fixture (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO fixture VALUES (1, 'demo')");
const source = db.export();
db.close();

test('only opens OPFS bytes matching the same IndexedDB commit', () => {
 const mirror=source.slice();
 const stale=source.slice();
 stale[100]^=1;
 assert.strictEqual(verifiedDemoSnapshot(source,mirror),mirror);
 assert.strictEqual(verifiedDemoSnapshot(source,stale),source);
 assert.strictEqual(verifiedDemoSnapshot(source,undefined),source);
 assert.strictEqual(verifiedDemoSnapshot(undefined,mirror),undefined);
});

test('a structurally valid unrelated SQLite file is not a demo migration source', () => {
 const unrelated=new SQL.Database(source);
 const legacy=new SQL.Database();
 try{
  assert.throws(()=>validateLegacyDemoDatabase(unrelated),/Unrecognized demo/);
  legacy.run('CREATE TABLE users(id text); CREATE TABLE channels(id text); CREATE TABLE memberships(user_id text, channel_id text);');
  assert.doesNotThrow(()=>validateLegacyDemoDatabase(legacy));
 }finally{unrelated.close();legacy.close()}
});
async function validate(bytes: Uint8Array) {
 const candidate = new SQL.Database(bytes);
 try {
  assert.deepEqual(candidate.exec('PRAGMA integrity_check')[0]?.values, [['ok']]);
  assert.deepEqual(candidate.exec('SELECT * FROM fixture')[0]?.values, [[1, 'demo']]);
 } finally { candidate.close(); }
}

test('stages a real sql.js snapshot, verifies the readback, and does not rewrite on retry', async () => {
 let staged: Uint8Array | undefined;
 let commits = 0;
 const io: SnapshotStageIO = {
  legacy: async () => source,
  read: async () => staged,
  commit: async bytes => { commits++; staged = bytes.slice(); },
  validate,
 };
 assert.equal(await stageDemoSnapshot(io), 'staged');
 assert.equal(await stageDemoSnapshot(io), 'already-staged');
 assert.equal(commits, 1);
 assert.deepEqual(staged, source);
});

test('failed import leaves the legacy snapshot untouched and can be retried', async () => {
 const original = source.slice();
 let staged: Uint8Array | undefined;
 const io: SnapshotStageIO = {
  legacy: async () => source,
  read: async () => staged,
  commit: async () => { throw Error('Disk full'); },
  validate,
 };
 await assert.rejects(stageDemoSnapshot(io), /Disk full/);
 assert.deepEqual(source, original);
 assert.equal(staged, undefined);
 io.commit = async bytes => { staged = bytes.slice(); };
 assert.equal(await stageDemoSnapshot(io), 'staged');
});

test('does not replace a competing staged snapshot or promote corrupt bytes', async () => {
 const other = source.slice();
 other[100] ^= 1;
 let commits = 0;
 const io: SnapshotStageIO = {
  legacy: async () => source,
  read: async () => other,
  commit: async () => { commits++; },
  validate,
 };
 await assert.rejects(stageDemoSnapshot(io), /Existing staged snapshot differs/);
 assert.equal(commits, 0);
 io.read = async () => commits ? other : undefined;
 await assert.rejects(stageDemoSnapshot(io), /could not be verified/);
 assert.equal(commits, 1);
});

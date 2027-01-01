import test from 'node:test';
import assert from 'node:assert/strict';
import {manifest,pendingMigrations,planHash,hasPassingMigrationCI,automaticMode,REVIEWED} from '../scripts/production-db.mjs';

test('production plan reports exact missing migrations and stable checksum',async()=>{
 const rows=await manifest();
 assert.ok(rows.length>=6);
 const installed=rows.slice(0,3).map(({id,checksum})=>({id,checksum}));
 const pending=pendingMigrations(rows,installed);
 assert.deepEqual(pending.map(x=>x.id),rows.slice(3).map(x=>x.id));
 assert.match(planHash(rows),/^[a-f0-9]{64}$/);
 assert.equal(planHash(rows),planHash(await manifest()));
 assert.notEqual(planHash(rows),planHash(rows.slice(0,-1)));
 assert.deepEqual(pendingMigrations(rows,rows),[]);
});
test('production migration rejects checksum drift, unknown history and gaps',async()=>{
 const rows=await manifest();
 assert.throws(()=>pendingMigrations(rows,[{id:rows[0].id,checksum:'0'.repeat(64)}]),/ledger mismatch/);
 assert.throws(()=>pendingMigrations(rows,[{id:'999-unknown.sql',checksum:'x'}]),/ledger mismatch/);
 assert.throws(()=>pendingMigrations(rows,[rows[1]]),/gap/);
 assert.throws(()=>pendingMigrations(rows,[rows[0],rows[0]]),/Duplicate/);
});

test('automatic migration approval requires completed successful database CI on the exact source',()=>{
 const head='a'.repeat(40),other='b'.repeat(40);
 assert.equal(hasPassingMigrationCI([{headSha:head,status:'completed',conclusion:'success'}],head),true);
 assert.equal(hasPassingMigrationCI([{headSha:other,status:'completed',conclusion:'success'}],head),false);
 assert.equal(hasPassingMigrationCI([{headSha:head,status:'in_progress',conclusion:null}],head),false);
 assert.equal(hasPassingMigrationCI([{headSha:head,status:'completed',conclusion:'failure'}],head),false);
 assert.equal(hasPassingMigrationCI([],head),false);
 assert.equal(hasPassingMigrationCI(null,head),false);
});

 test('automatic migration defaults on only with a configured administrator; explicit no is respected',()=>{
 assert.equal(automaticMode(undefined),'migrate');
 assert.equal(automaticMode('yes'),'migrate');
 assert.equal(automaticMode('no'),'verify');
 assert.throws(()=>automaticMode('true'),/yes or no/);
 });

test('reviewed production grant policy covers the exact numbered migration manifest',async()=>{
 const rows=await manifest();
 const ids=rows.map(r=>r.id);
 assert.deepEqual(ids,REVIEWED);
 assert.equal(new Set(ids.map(id=>id.slice(0,3))).size,ids.length);
 const installed=rows.filter(r=>Number(r.id.slice(0,3))<=22);
 assert.deepEqual(pendingMigrations(rows,installed).map(r=>r.id),['023-nric-adult-purchase-eligibility.sql','024-group-video-storage.sql','025-primary-institution.sql','026-room-message-actions.sql','027-room-calls.sql','028-apple-review-demo-user.sql','029-default-primary-institution.sql','030-verified-institution-access.sql','031-institution-moderation.sql','032-institution-moderation-appeals.sql','033-subgroup-cohorts.sql','034-subgroup-categories.sql','035-institution-name-prefixes.sql']);
 assert.deepEqual(pendingMigrations(rows,rows.slice(0,-5)).map(r=>r.id),['031-institution-moderation.sql','032-institution-moderation-appeals.sql','033-subgroup-cohorts.sql','034-subgroup-categories.sql','035-institution-name-prefixes.sql']);
 assert.throws(()=>pendingMigrations(rows,rows.filter(r=>r.id!=='031-institution-moderation.sql')), /Migration ledger has a gap/);
});

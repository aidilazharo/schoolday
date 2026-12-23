import assert from 'node:assert/strict';
import test from 'node:test';
import {previewPrivacyRequest} from '../scripts/privacy-preview.mjs';

const reference='658fb0df-7100-419e-bdcb-a172a15be3b7';
const row={user_id:'synthetic-owner',subject:'Account deletion',details:'Authenticated owner requested account and associated data deletion.',status:'in_review'};

test('privacy preview uses a single read-only snapshot and counts shared relationships once',async()=>{
 const calls=[];
 const result=await previewPrivacyRequest({async query(sql,params){
  calls.push({sql,params});
  if(sql.startsWith('SELECT user_id,'))return {rows:[row]};
  if(sql.startsWith('SELECT COUNT(*)'))return {rows:[{n:'1'}]};
  return {rows:[]};
 }},reference);
 assert.equal(calls[0].sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.deepEqual(calls[1].params,[reference]);
 assert.equal(calls.at(-1).sql,'COMMIT');
 assert.ok(calls.slice(2,-1).every(({sql,params})=>sql.startsWith('SELECT COUNT(*)')&&params.length===1&&params[0]===row.user_id));
 for(const table of ['family_links','connect_contacts']){
  assert.ok(calls.some(({sql})=>sql===`SELECT COUNT(*) AS n FROM public.${table} WHERE requester_id=$1 OR recipient_id=$1`));
 }
 assert.ok(calls.some(({sql})=>sql==='SELECT COUNT(*) AS n FROM public.conversations WHERE creator=$1 OR recipient=$1'));
 assert.equal(result.inventory.linkedConversations,1);
 assert.equal(result.inventory.discoveryPreferences,1);
 assert.equal(result.inventory.leaderboardPreferences,1);
 for(const table of ['connect_preferences','leaderboard_members']){
  assert.ok(calls.some(({sql})=>sql===`SELECT COUNT(*) AS n FROM public.${table} WHERE user_id=$1`));
 }
 assert.equal(result.complete,false);
 assert.doesNotMatch(JSON.stringify(result),/synthetic-owner/);
});

test('a missing grant rolls back instead of producing a misleading zero count',async()=>{
 const calls=[];
 const db={async query(sql){
  calls.push(sql);
  if(sql.startsWith('SELECT user_id,'))return {rows:[row]};
  if(sql.startsWith('SELECT COUNT(*)'))throw Error('permission denied');
  return {rows:[]};
 }};
 await assert.rejects(previewPrivacyRequest(db,reference),/permission denied/);
 assert.equal(calls.at(-1),'ROLLBACK');
 assert.ok(!calls.includes('COMMIT'));
});

test('export scope fails closed on missing owner or ambiguous owner rows',async()=>{
 for(const [user_id,n] of [[null,'1'],['synthetic-owner','0'],['synthetic-owner','2']]){
  const calls=[];
  const db={async query(sql){
   calls.push(sql);
   if(sql.startsWith('SELECT user_id,'))return {rows:[{user_id,status:'submitted',subject:'Account data export',details:'Authenticated owner requested an account data export.'}]};
   return {rows:[{n}]};
  }};
  await assert.rejects(previewPrivacyRequest(db,reference),/unavailable/);
  assert.equal(calls.at(-1),'ROLLBACK');
  assert.ok(!calls.includes('COMMIT'));
 }
});

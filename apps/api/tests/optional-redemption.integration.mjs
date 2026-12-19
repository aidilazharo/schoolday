import assert from 'node:assert/strict';
import {test} from 'node:test';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {createOptionalRedemptionFixture} from '../experimental/optional-redemption.mjs';

const adult='fixture-adult',freeAdult='fixture-free-adult',minor='fixture-minor';
const initial=(actorId)=>({actorId,requestId:'fixture-initial',action:'avatar_initial',preset:'blue'});
const change=(actorId,requestId,preset='violet')=>({actorId,requestId,action:'avatar_change',preset});

async function openFixture(t){
  assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
  const config=databaseConfig(process.env,{allowLocalTest:true});
  assert.ok(config&&config.ssl===false&&['127.0.0.1','localhost'].includes(config.host));
  assert.equal(config.database,'schoolday_optional_redemption_fixture');
  const client=new pg.Client(config);
  await client.connect();
  t.after(()=>client.end());
  return createOptionalRedemptionFixture(client);
}

test('optional fixture redemption is atomic and exact retry does not debit twice',async t=>{
  const {redeem,snapshot}=await openFixture(t);
  const before=await snapshot(adult);
  assert.ok(before.balance>0);
  assert.deepEqual(await redeem(initial(adult)),{status:'fulfilled',points:0,preset:'blue'});
  assert.deepEqual(await snapshot(adult),{balance:before.balance,avatar:'blue',fulfillments:1,ledgerEntries:0});

  const request=change(adult,'fixture-change');
  const result=await redeem(request);
  assert.equal(result.status,'fulfilled');
  assert.equal(result.preset,'violet');
  assert.ok(result.points>0&&Number.isInteger(result.points));
  const after={balance:before.balance-result.points,avatar:'violet',fulfillments:2,ledgerEntries:1};
  assert.deepEqual(await snapshot(adult),after);
  assert.deepEqual(await redeem(request),{...result,status:'replayed'});
  await assert.rejects(redeem({...request,preset:'teal'}),/Redemption request conflict/);
  assert.deepEqual(await snapshot(adult),after);
});

test('a synthetic fulfillment failure rolls the reservation and debit back together',async t=>{
  const {redeem,snapshot}=await openFixture(t);
  await redeem(initial(adult));
  const before=await snapshot(adult);
  const request=change(adult,'fixture-failure','teal');
  await assert.rejects(redeem(request,{failFulfillment:true}),/Injected fixture fulfillment failure/);
  assert.deepEqual(await snapshot(adult),before);
  const result=await redeem(request);
  assert.equal(result.status,'fulfilled');
  assert.ok(result.points>0);
  assert.deepEqual(await snapshot(adult),{balance:before.balance-result.points,avatar:'teal',
    fulfillments:before.fulfillments+1,ledgerEntries:before.ledgerEntries+1});
});

test('the fixture starter is free at zero balance and a minor cannot redeem an optional change',async t=>{
  const {redeem,snapshot}=await openFixture(t);
  assert.deepEqual(await snapshot(freeAdult),{balance:0,avatar:null,fulfillments:0,ledgerEntries:0});
  assert.deepEqual(await redeem(initial(freeAdult)),{status:'fulfilled',points:0,preset:'blue'});
  assert.deepEqual(await snapshot(freeAdult),{balance:0,avatar:'blue',fulfillments:1,ledgerEntries:0});
  await assert.rejects(redeem(change(freeAdult,'fixture-no-balance')),/Insufficient fixture points/);
  assert.deepEqual(await snapshot(freeAdult),{balance:0,avatar:'blue',fulfillments:1,ledgerEntries:0});

  const minorBefore=await snapshot(minor);
  assert.ok(minorBefore.balance>0,'optional change is denied independently of balance');
  assert.deepEqual(await redeem(initial(minor)),{status:'fulfilled',points:0,preset:'blue'});
  await assert.rejects(redeem(change(minor,'fixture-minor-change')),/Optional redemption requires an adult fixture/);
  assert.deepEqual(await snapshot(minor),{balance:minorBefore.balance,avatar:'blue',fulfillments:1,ledgerEntries:0});
});

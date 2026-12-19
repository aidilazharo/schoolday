import assert from 'node:assert/strict';
import {test} from 'node:test';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {createOptionalGuardianDecisionFixture} from '../experimental/optional-guardian-decision.mjs';
import {createOptionalRedemptionFixture} from '../experimental/optional-redemption.mjs';

const childId='fixture-minor',guardianId='fixture-guardian',otherAdult='fixture-other-adult';
const request=(requestId,preset='violet')=>({childId,requestId,preset});
const decision=(requestId,which='approve',actor=guardianId)=>({childId,requestId,guardianId:actor,decision:which});
const guard=()=>({childId,guardianId});

async function openFixture(t){
 const config=databaseConfig(process.env,{allowLocalTest:true});
 assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
 assert.ok(config&&config.ssl===false&&['127.0.0.1','localhost'].includes(config.host));
 assert.equal(config.database,'schoolday_optional_redemption_fixture');
 const client=new pg.Client(config);
 await client.connect();
 t.after(()=>client.end());
 return {client,workflow:await createOptionalGuardianDecisionFixture(client)};
}

test('a guardian can approve exactly once, without changing an avatar, ledger or balance',async t=>{
 const {client,workflow:f}=await openFixture(t);
 const redemption=await createOptionalRedemptionFixture(client);
 assert.equal((await redemption.redeem({actorId:childId,requestId:'fixture-starter',action:'avatar_initial',preset:'blue'})).status,'fulfilled');
 const before=await redemption.snapshot(childId);
 assert.ok(before.balance>0);
 assert.equal(before.avatar,'blue');

 const id='fixture-approve', req=request(id);
 assert.deepEqual(await f.snapshot(childId),{guardianActive:true,requests:[],auditCount:0});
 assert.deepEqual(await f.request(req),{status:'pending'});
 assert.deepEqual(await f.request(req),{status:'pending'});
 const awaiting={guardianActive:true,requests:[{requestId:id,preset:'violet',status:'pending'}],auditCount:1};
 assert.deepEqual(await f.snapshot(childId),awaiting);
 await assert.rejects(f.request({...req,preset:'teal'}),/Guardian request conflict/);
 await assert.rejects(f.decide(decision(id,'approve',otherAdult)),/Guardian relationship unavailable/);
 await assert.rejects(f.decide(decision('fixture-missing')),/Guardian request unavailable/);
 assert.deepEqual(await f.snapshot(childId),awaiting);

 const [one,two]=await Promise.all([f.decide(decision(id)),f.decide(decision(id))]);
 assert.deepEqual(one,{status:'approved'});
 assert.deepEqual(two,one);
 assert.deepEqual(await f.request(req),one);
 const approved={...awaiting,requests:[{...awaiting.requests[0],status:'approved'}],auditCount:2};
 await assert.rejects(f.decide(decision(id,'decline')),/Guardian decision conflict/);
 await assert.rejects(f.withdraw({childId,requestId:id}),/Guardian decision conflict/);
 assert.deepEqual(await f.snapshot(childId),approved);
 assert.deepEqual(await redemption.snapshot(childId),before);
 await assert.rejects(redemption.redeem({actorId:childId,requestId:id,action:'avatar_change',preset:'violet'}),
  /Optional redemption requires an adult fixture/);
 assert.deepEqual(await redemption.snapshot(childId),before);
});

test('decline and child withdrawal are final and exact replays do not add audit entries',async t=>{
 const {workflow:f}=await openFixture(t);
 const decline='fixture-decline',withdraw='fixture-withdraw';
 await f.request(request(decline,'teal'));
 await f.request(request(withdraw));
 assert.deepEqual(await f.decide(decision(decline,'decline')),{status:'declined'});
 assert.deepEqual(await f.decide(decision(decline,'decline')),{status:'declined'});
 assert.deepEqual(await f.withdraw({childId,requestId:withdraw}),{status:'withdrawn'});
 assert.deepEqual(await f.withdraw({childId,requestId:withdraw}),{status:'withdrawn'});
 const closed={guardianActive:true,requests:[
  {requestId:decline,preset:'teal',status:'declined'},
  {requestId:withdraw,preset:'violet',status:'withdrawn'},
 ],auditCount:4};
 assert.deepEqual(await f.snapshot(childId),closed);
 await assert.rejects(f.decide(decision(decline)),/Guardian decision conflict/);
 await assert.rejects(f.decide(decision(withdraw)),/Guardian decision conflict/);
 await assert.rejects(f.withdraw({childId,requestId:'fixture-unknown'}),/Guardian request unavailable/);
 assert.deepEqual(await f.snapshot(childId),closed);
});

test('relationship eligibility is rechecked both before first decision and before replay',async t=>{
 const {workflow:f}=await openFixture(t);
 const early='fixture-earlier',later='fixture-later';
 await f.request(request(early));
 await f.request(request(later,'teal'));
 await f.decide(decision(early));
 const before=await f.snapshot(childId);
 await assert.rejects(f.revokeGuardian({...guard(),guardianId:otherAdult}),/Guardian relationship unavailable/);
 assert.deepEqual(await f.snapshot(childId),before);

 assert.deepEqual(await f.revokeGuardian(guard()),{status:'revoked'});
 assert.deepEqual(await f.revokeGuardian(guard()),{status:'revoked'});
 const revoked={...before,guardianActive:false,auditCount:before.auditCount+1};
 assert.deepEqual(await f.snapshot(childId),revoked);
 await assert.rejects(f.decide(decision(later)),/Guardian relationship unavailable/);
 await assert.rejects(f.decide(decision(early)),/Guardian relationship unavailable/);
 assert.deepEqual(await f.snapshot(childId),revoked);
 assert.deepEqual(await f.withdraw({childId,requestId:later}),{status:'withdrawn'});
 assert.deepEqual(await f.snapshot(childId),{guardianActive:false,requests:[
  {requestId:early,preset:'violet',status:'approved'},
  {requestId:later,preset:'teal',status:'withdrawn'},
 ],auditCount:before.auditCount+2});
});

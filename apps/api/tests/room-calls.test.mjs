import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {turnConfig,turnCredentials,roomCallRoute} from '../src/room-calls.mjs';
test('TURN defaults disabled and rejects malformed configuration',()=>{
 assert.equal(turnConfig({}),null);
 assert.equal(turnConfig({SCHOOLDAY_CALLS_ENABLED:'true'}),null);
 assert.equal(turnConfig({SCHOOLDAY_CALLS_ENABLED:'true',SCHOOLDAY_TURN_SECRET:'x'.repeat(64),SCHOOLDAY_TURN_URL:'turn:evil.example'}),null);
 assert.equal(turnConfig({SCHOOLDAY_CALLS_ENABLED:'true',SCHOOLDAY_TURN_SECRET:'x'.repeat(64),SCHOOLDAY_TURN_CREDENTIAL_TTL:'86400'}),null);
});
test('Coturn credentials match HMAC without exposing static secret',()=>{
 const secret='a'.repeat(64),config=turnConfig({SCHOOLDAY_CALLS_ENABLED:'true',SCHOOLDAY_TURN_SECRET:secret});
 const result=turnCredentials(config,'test-id',1700000000000);
 assert.equal(result.expiresAt,1700003600000);
 assert.equal(result.iceServers[1].username,'1700003600:test-id');
 assert.equal(result.iceServers[1].credential,createHmac('sha1',secret).update('1700003600:test-id').digest('base64'));
 assert.equal(result.iceServers[1].urls,'turn:turn.schoolday.my:3478');
 assert.ok(!JSON.stringify(result).includes(secret));
});
test('unverified users cannot obtain TURN credentials',async()=>{
 await assert.rejects(roomCallRoute({path:'/v1/rooms/test/calls',req:{method:'POST'},user:{id:'u',email:'outside@example.invalid'},clock:()=>1,env:{SCHOOLDAY_CALLS_ENABLED:'true',SCHOOLDAY_TURN_SECRET:'a'.repeat(64),SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS:'adult@example.invalid',SCHOOLDAY_CALL_PILOT_EMAILS:'outside@example.invalid'},fail:(status,message)=>{throw Object.assign(Error(message),{status})}}),{status:403});
});

test('production verified adult does not require a pilot allowlist',async()=>{
 const env={SCHOOLDAY_CALLS_ENABLED:'true',SCHOOLDAY_TURN_SECRET:'a'.repeat(64),SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS:'adult@example.invalid,peer@example.invalid'};
 let result,queries=[];
 await roomCallRoute({path:'/v1/rooms/test/calls',req:{method:'POST'},user:{id:'u',email:'adult@example.invalid'},clock:()=>1000,env,pool:{},body:async()=>({action:'ice'}),rate:async()=>{},one:async(db,sql,args)=>{queries.push({sql,args});return {ready:true}},send:(res,status,data)=>{result={status,data}},fail:(status,message)=>{throw Object.assign(Error(message),{status})}});
 assert.equal(result.status,200);
 assert.ok(result.data.iceServers[1].credential);
 assert.deepEqual(queries.at(-1).args,['u','test',['adult@example.invalid','peer@example.invalid']]);
 assert.match(queries.at(-1).sql,/c.status='accepted'/);
 assert.match(queries.at(-1).sql,/m.active/);
});
test('conflicting student classification denies adult calling even with old pilot entry',async()=>{
 const env={SCHOOLDAY_CALLS_ENABLED:'true',SCHOOLDAY_TURN_SECRET:'a'.repeat(64),SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS:'student@example.invalid',SCHOOLDAY_VERIFIED_STUDENT_FRIEND_COHORTS:JSON.stringify({'student@example.invalid':'teen-13-15'}),SCHOOLDAY_CALL_PILOT_EMAILS:'student@example.invalid'};
 await assert.rejects(roomCallRoute({path:'/v1/rooms/test/calls',req:{method:'POST'},user:{id:'u',email:'student@example.invalid'},clock:()=>1,env,fail:(status,message)=>{throw Object.assign(Error(message),{status})}}),{status:403});
});

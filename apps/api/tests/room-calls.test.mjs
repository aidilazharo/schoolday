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
test('non-pilot users cannot obtain TURN credentials',async()=>{
 await assert.rejects(roomCallRoute({path:'/v1/rooms/test/calls',req:{method:'POST'},user:{id:'u',email:'outside@example.invalid'},clock:()=>1,env:{SCHOOLDAY_CALLS_ENABLED:'true',SCHOOLDAY_TURN_SECRET:'a'.repeat(64),SCHOOLDAY_CALL_PILOT_EMAILS:'pilot@example.invalid'},fail:(status,message)=>{throw Object.assign(Error(message),{status})}}),{status:403});
});

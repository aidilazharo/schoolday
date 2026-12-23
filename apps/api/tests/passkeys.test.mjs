import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePasskeyFixture,revokeRecoveredPasskeys} from '../src/passkeys.mjs';
test('passkeys are disabled by default and exact loopback host/origin only',()=>{
 assert.equal(validatePasskeyFixture(undefined,[]),null);
 const origin='http://localhost:12345';
 assert.deepEqual(validatePasskeyFixture({rpID:'localhost',origins:[origin]},[origin]),{rpID:'localhost',origins:new Set([origin])});
 for(const config of [{rpID:'schoolday.my',origins:[origin]},{rpID:'localhost',origins:[]},{rpID:'localhost',origins:['http://localhost:12345/']},{rpID:'localhost',origins:['https://app.schoolday.my']},{rpID:'localhost',origins:['http://localhost.evil.invalid:12345']},{rpID:'localhost',origins:['http://localhost:99999']}]){
  assert.throws(()=>validatePasskeyFixture(config,[...config.origins,origin]));
 }
 assert.throws(()=>validatePasskeyFixture({rpID:'localhost',origins:[origin]},['http://localhost:12346']));
});
test('ordinary recovery purges only recovered account passkeys and challenges if schema exists',async()=>{
 const writes=[],db={query:async(sql,args)=>writes.push([sql,args])};
 const user={id:'synthetic-user',email:'synthetic@example.invalid'};
 await revokeRecoveredPasskeys(db,async()=>({ready:false}),user);
 assert.deepEqual(writes,[]);
 await revokeRecoveredPasskeys(db,async()=>({ready:true}),user);
 assert.deepEqual(writes,[['DELETE FROM sd012_credentials WHERE user_id=$1',[user.id]],['DELETE FROM sd012_challenges WHERE account=$1',[user.email]]]);
});

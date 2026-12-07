import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serviceConfig} from '../src/service-config.mjs';
test('production is independent of feature flags and fails closed',()=>{
 const env={SCHOOLDAY_ENV:'production'};
 const c=serviceConfig(env);assert.equal(c.mode,'production');assert.equal(c.authEnabled,false);assert.equal(c.registrationEnabled,false);assert.deepEqual(c.origins,['https://app.schoolday.my']);
 const login=serviceConfig({...env,SCHOOLDAY_AUTH_ENABLED:'true'});
 assert.equal(login.authEnabled,true);assert.equal(login.registrationMode,'closed');assert.equal(login.restrictLogin,false);
 assert.throws(()=>serviceConfig({...env,SCHOOLDAY_AUTH_ENABLED:'true',SCHOOLDAY_REGISTRATION_ENABLED:'true'}),/allowlist/);
 assert.throws(()=>serviceConfig({...env,SCHOOLDAY_REGISTRATION_MODE:'public'}),/not supported/);
 assert.throws(()=>serviceConfig({...env,SCHOOLDAY_WEB_ORIGINS:'*'}));
});
test('explicit flags override legacy settings',()=>{
 const env={SCHOOLDAY_ENV:'production',SCHOOLDAY_PILOT_ENABLED:'false',SCHOOLDAY_PILOT_EMAILS:'adult@example.invalid',SCHOOLDAY_AUTH_ENABLED:'true',SCHOOLDAY_REGISTRATION_ENABLED:'true',SCHOOLDAY_REGISTRATION_MODE:'allowlist'};
 const c=serviceConfig(env);assert.equal(c.authEnabled,true);assert.equal(c.registrationEnabled,true);assert.equal(c.restrictLogin,false);assert.deepEqual(c.registrationEmails,['adult@example.invalid']);
 const legacy=serviceConfig({SCHOOLDAY_PILOT_ENABLED:'true',SCHOOLDAY_PILOT_EMAILS:'adult@example.invalid'});
 assert.equal(legacy.restrictLogin,true);assert.equal(legacy.registrationEnabled,true);
});

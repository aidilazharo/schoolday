import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serviceConfig} from '../src/service-config.mjs';
test('production is independent of feature flags and fails closed',()=>{
 const env={SCHOOLDAY_ENV:'production'};
 const c=serviceConfig(env);assert.equal(c.mode,'production');assert.equal(c.authEnabled,false);assert.equal(c.registrationEnabled,false);assert.deepEqual(c.origins,['https://app.schoolday.my']);
 const login=serviceConfig({...env,SCHOOLDAY_AUTH_ENABLED:'true'});
 assert.equal(login.authEnabled,true);assert.equal(login.registrationMode,'closed');assert.equal(login.restrictLogin,false);
 const open=serviceConfig({...env,SCHOOLDAY_AUTH_ENABLED:'true',SCHOOLDAY_REGISTRATION_ENABLED:'true'});
 assert.equal(open.registrationMode,'public');assert.equal(open.registrationEnabled,true);assert.deepEqual(open.registrationEmails,[]);assert.equal(open.restrictLogin,false);
 assert.throws(()=>serviceConfig({...env,SCHOOLDAY_AUTH_ENABLED:'true',SCHOOLDAY_REGISTRATION_ENABLED:'true',SCHOOLDAY_REGISTRATION_MODE:'allowlist'}),/allowlist/);
 assert.throws(()=>serviceConfig({...env,SCHOOLDAY_AUTH_ENABLED:'true',SCHOOLDAY_REGISTRATION_ENABLED:'true',SCHOOLDAY_REGISTRATION_MODE:'closed'}),/Registration requires/);
 assert.equal(serviceConfig({...env,SCHOOLDAY_REGISTRATION_MODE:'public'}).registrationMode,'closed');
 assert.throws(()=>serviceConfig({...env,SCHOOLDAY_WEB_ORIGINS:'*'}));
});
test('explicit flags override legacy settings',()=>{
 const env={SCHOOLDAY_ENV:'production',SCHOOLDAY_PILOT_ENABLED:'false',SCHOOLDAY_PILOT_EMAILS:'adult@example.invalid',SCHOOLDAY_AUTH_ENABLED:'true',SCHOOLDAY_REGISTRATION_ENABLED:'true',SCHOOLDAY_REGISTRATION_MODE:'allowlist'};
 const c=serviceConfig(env);assert.equal(c.authEnabled,true);assert.equal(c.registrationEnabled,true);assert.equal(c.restrictLogin,false);assert.deepEqual(c.registrationEmails,['adult@example.invalid']);
 const legacy=serviceConfig({SCHOOLDAY_PILOT_ENABLED:'true',SCHOOLDAY_PILOT_EMAILS:'adult@example.invalid'});
 assert.equal(legacy.restrictLogin,true);assert.equal(legacy.registrationEnabled,true);
});

test('public registration does not need an email allowlist and ignores it for eligibility',()=>{
 const env={SCHOOLDAY_ENV:'production',SCHOOLDAY_AUTH_ENABLED:'true',SCHOOLDAY_REGISTRATION_ENABLED:'true',SCHOOLDAY_REGISTRATION_MODE:'public'};
 const c=serviceConfig(env);assert.equal(c.registrationMode,'public');assert.equal(c.registrationEnabled,true);assert.equal(c.restrictLogin,false);
 assert.deepEqual(c.registrationEmails,[]);
 assert.equal(serviceConfig({...env,SCHOOLDAY_REGISTRATION_ENABLED:'false'}).registrationMode,'closed');
});

test('explicit public production flags ignore invalid obsolete pilot settings',()=>{
 const c=serviceConfig({SCHOOLDAY_ENV:'production',SCHOOLDAY_AUTH_ENABLED:'true',SCHOOLDAY_REGISTRATION_ENABLED:'true',SCHOOLDAY_REGISTRATION_MODE:'public',SCHOOLDAY_MESSAGING_ENABLED:'true',SCHOOLDAY_PILOT_ENABLED:'obsolete',SCHOOLDAY_PILOT_EMAILS:'obsolete'});
 assert.equal(c.authEnabled,true);assert.equal(c.registrationEnabled,true);assert.equal(c.messagingEnabled,true);assert.deepEqual(c.registrationEmails,[]);
 assert.throws(()=>serviceConfig({SCHOOLDAY_WEB_ORIGINS:'https://app.schoolday.my/'}),/SCHOOLDAY_WEB_ORIGINS/);
 assert.throws(()=>serviceConfig({SCHOOLDAY_AUTH_ENABLED:'TRUE'}),/SCHOOLDAY_AUTH_ENABLED/);
});

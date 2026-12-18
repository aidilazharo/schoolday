import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {issueLoginCode,readLoginCodeDigest,promoteRegistrationCode,issueDemoLoginCode,isDemoChallenge,configuredDemoCode,DEMO_EMAIL,DEMO_USER_ID} from '../src/login-code.mjs';
const digest=(p,v)=>createHmac('sha256','synthetic-test-secret').update(p+'\0'+v).digest('hex');
const ttl=30*86400000,base={digest,id:'first',email:'fixture@example.invalid',kind:'login',name:null,nricDigest:null,now:1000,ttl};
const row=(v,patch={})=>({id:'first',name:null,nric_digest:null,code_digest:v.stored,expires:v.expires,attempts:2,...patch});
test('resend keeps original code, expiry and attempts with a fresh challenge ID',()=>{
 const first=issueLoginCode(base),next=issueLoginCode({...base,id:'second',now:1000+86400000,previous:row(first)});
 assert.match(first.code,/^\d{6}$/);assert.equal(next.code,first.code);assert.equal(next.expires,1000+ttl);assert.equal(next.attempts,2);
 assert.equal(readLoginCodeDigest(next.stored),digest('otp','second:'+next.code));
 assert.notEqual(next.stored,first.stored);
});
test('expired, locked, legacy or changed registration challenges rotate',()=>{
 const first=issueLoginCode(base);
 for(const previous of [row(first,{expires:1000}),row(first,{attempts:5}),row(first,{code_digest:'a'.repeat(64)}),row(first,{name:'CHANGED'})]){
   const next=issueLoginCode({...base,id:'second',now:2000,previous});assert.equal(next.expires,2000+ttl);assert.equal(next.attempts,0);assert.notEqual(next.stored.split(':')[1],first.stored.split(':')[1]);
 }
 assert.equal(readLoginCodeDigest('a'.repeat(64)),'a'.repeat(64));assert.equal(readLoginCodeDigest('bad'),'');
});

test('registration promotion retains code, expiry and attempts with new login request IDs',()=>{
 const registration={...base,kind:'register',name:'TEST',nricDigest:'synthetic'};
 const first=issueLoginCode(registration);
 const previous={...row(first),email:base.email,kind:'register',name:registration.name,nric_digest:registration.nricDigest};
 const stored=promoteRegistrationCode({digest,previous,id:'promoted',code:first.code});
 assert.match(stored,/^v3:register:/);
 assert.equal(readLoginCodeDigest(stored),digest('otp','promoted:'+first.code));
 const login=issueLoginCode({...base,id:'login-resend',now:2000,previous:row(first,{id:'promoted',code_digest:stored})});
 assert.equal(login.code,first.code);assert.equal(login.expires,first.expires);assert.equal(login.attempts,2);
 assert.equal(readLoginCodeDigest(login.stored),digest('otp','login-resend:'+login.code));
 assert.equal(promoteRegistrationCode({digest,previous:{...previous,code_digest:'a'.repeat(64)},id:'legacy',code:first.code}),null);
});

const demoEnv={SCHOOLDAY_ENV:'staging',SCHOOLDAY_DEMO_LOGIN_ENABLED:'true',SCHOOLDAY_DEMO_LOGIN_CODE:'123456'};
const demoBase={...base,email:DEMO_EMAIL,userId:DEMO_USER_ID,env:demoEnv};
test('review code is bound to the seeded login account',()=>{
 const first=issueDemoLoginCode(demoBase);
 assert.equal(first.code,'123456');
 assert.equal(first.demo,true);
 assert.equal(first.expires,1000+ttl);
 assert.ok(isDemoChallenge(first.stored));
 assert.equal(readLoginCodeDigest(first.stored),digest('otp','first:123456'));
 assert.notEqual(readLoginCodeDigest(first.stored),digest('otp','first:000000'));
 for(const change of [{email:base.email},{kind:'register'},{userId:'different'},{env:{}},{env:{...demoEnv,SCHOOLDAY_DEMO_LOGIN_ENABLED:'false'}},{env:{...demoEnv,SCHOOLDAY_DEMO_LOGIN_CODE:'invalid'}}]){
   assert.equal(issueDemoLoginCode({...demoBase,...change}),null);
 }
 assert.equal(configuredDemoCode({...demoBase,env:{...demoEnv,SCHOOLDAY_DEMO_LOGIN_CODE:'123000'}}),'123000');
});
test('fixed review credential stays disabled in production and needs an explicit staging opt-in',()=>{
 for(const env of [{...demoEnv,SCHOOLDAY_ENV:'production'},{...demoEnv,SCHOOLDAY_ENV:'infrastructure'},
                   {...demoEnv,SCHOOLDAY_ENV:undefined},{...demoEnv,SCHOOLDAY_DEMO_LOGIN_ENABLED:undefined}]){
  assert.equal(configuredDemoCode({...demoBase,env}),null);
  assert.equal(issueDemoLoginCode({...demoBase,env}),null);
 }
});
test('review resend preserves expiry and failed attempts; renewal keeps configured code',()=>{
 const first=issueDemoLoginCode(demoBase);
 const next=issueDemoLoginCode({...demoBase,id:'second',now:2000,previous:row(first,{attempts:5})});
 assert.equal(next.code,first.code);assert.equal(next.expires,first.expires);assert.equal(next.attempts,5);
 assert.equal(readLoginCodeDigest(next.stored),digest('otp','second:123456'));
 const renewal=issueDemoLoginCode({...demoBase,id:'third',now:first.expires,previous:row(first)});
 assert.equal(renewal.code,first.code);assert.equal(renewal.attempts,0);assert.equal(renewal.expires,first.expires+ttl);
 assert.equal(issueDemoLoginCode({...demoBase,previous:row(first),env:{...demoEnv,SCHOOLDAY_DEMO_LOGIN_ENABLED:'false'}}),null);
});

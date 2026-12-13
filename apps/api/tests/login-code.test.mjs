import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {issueLoginCode,readLoginCodeDigest} from '../src/login-code.mjs';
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

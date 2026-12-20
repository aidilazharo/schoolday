import assert from 'node:assert/strict';
import test from 'node:test';
import {createLocalPasskeyFixture} from './ceremony.mjs';

test('fixture accepts only its normalized local HTTP origin',()=>{
 for(const origin of [null,'http://localhost','https://localhost:4321','http://localhost:4321/path','http://fixture.invalid:4321','http://localhost:65536']){
  assert.throws(()=>createLocalPasskeyFixture(origin),/Expected a normalized HTTP localhost fixture origin/);
 }
 assert.doesNotThrow(()=>createLocalPasskeyFixture('http://localhost:4321'));
});

test('registration is started once and requires user verification',async()=>{
 const fixture=createLocalPasskeyFixture('http://localhost:4321');
 const options=await fixture.registrationOptions();
 assert.equal(options.rp.id,'localhost');
 assert.equal(options.authenticatorSelection.userVerification,'required');
 assert.equal(options.authenticatorSelection.residentKey,'required');
 assert.ok(typeof options.challenge==='string'&&options.challenge.length>0);
 await assert.rejects(fixture.registrationOptions(),/ceremony is unavailable/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const web=readFileSync(new URL('../src/LiveApp.tsx',import.meta.url),'utf8');
const ios=readFileSync(new URL('../../ios/Schoolday/LiveSchooldayView.swift',import.meta.url),'utf8');
const android=readFileSync(new URL('../../android/app/src/main/java/com/schoolday/app/LiveSchoolday.kt',import.meta.url),'utf8');
test('registration forms use compact privacy consent and validate NRIC birth year',()=>{
 for(const source of [web,ios,android]){
  assert.ok(source.includes('Send login code'));
  assert.ok(source.includes('I agree to registration data processing.'));
  assert.ok(source.includes('Birth year (YYYY)'));
  assert.ok(source.includes('registrationNricError'));
  assert.ok(source.includes('https://schoolday.my/privacy/'));
  assert.ok(!source.includes('By requesting a code, you confirm you are 18 or older'));
  assert.ok(!source.includes('I am 18+ and agree'));
 }
 assert.ok(web.includes('consent:registrationConsent'));
 assert.ok(android.includes('.put("consent",registrationConsent)'));
 assert.ok(ios.includes('b["consent"]=registrationConsent'));
});

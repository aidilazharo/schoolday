import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const web=readFileSync(new URL('../src/LiveApp.tsx',import.meta.url),'utf8');
const ios=readFileSync(new URL('../../ios/Schoolday/LiveSchooldayView.swift',import.meta.url),'utf8');
const android=readFileSync(new URL('../../android/app/src/main/java/com/schoolday/app/LiveSchoolday.kt',import.meta.url),'utf8');
test('registration forms use inline age and privacy disclosure without a confirmation popup',()=>{
 for(const source of [web,ios,android]){
  assert.ok(source.includes('Send login code'));
  assert.ok(source.includes('By requesting a code, you confirm you are 18 or older'));
  assert.ok(source.includes('Only a keyed NRIC digest is stored'));
  assert.ok(source.includes('https://schoolday.my/privacy/'));
  assert.ok(!source.includes('Confirm and send code'));
  assert.ok(!source.includes('confirmRegistration'));
 }
 assert.ok(!web.includes('window.confirm("Registration'));
 assert.ok(web.includes('adult:true,consent:true'));
 assert.ok(android.includes('.put("adult",true).put("consent",true)'));
 assert.ok(ios.includes('b["adult"]=true; b["consent"]=true'));
 assert.ok(web.includes('live-auth-version'));
});

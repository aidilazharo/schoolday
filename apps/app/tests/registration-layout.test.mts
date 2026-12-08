import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const web=readFileSync(new URL('../src/LiveApp.tsx',import.meta.url),'utf8');
const ios=readFileSync(new URL('../../ios/Schoolday/LiveSchooldayView.swift',import.meta.url),'utf8');
const android=readFileSync(new URL('../../android/app/src/main/java/com/schoolday/app/LiveSchoolday.kt',import.meta.url),'utf8');
test('registration forms omit inline adult and consent controls while preserving explicit confirmation',()=>{
 for(const source of [web,ios,android]){
  assert.ok(!source.includes('I am 18 or older'));
  assert.ok(!source.includes('I consent to the account data processing described above'));
  assert.ok(source.includes('Send login code'));
  assert.ok(source.includes('By confirming, you declare that you are 18 or older'));
 }
 assert.ok(web.includes('window.confirm('));
 assert.ok(web.includes('live-auth-version'));
 assert.ok(ios.includes('Confirm and send code'));
 assert.ok(android.includes('Confirm and send code'));
});

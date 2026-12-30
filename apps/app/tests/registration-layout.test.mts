import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const web=readFileSync(new URL('../src/LiveApp.tsx',import.meta.url),'utf8');
const ios=readFileSync(new URL('../../ios/Schoolday/LiveSchooldayView.swift',import.meta.url),'utf8');
const android=readFileSync(new URL('../../android/app/src/main/java/com/schoolday/app/LiveSchoolday.kt',import.meta.url),'utf8');
test('registration forms use compact privacy consent and validate NRIC birth year',()=>{
 for(const source of [web,ios,android]){
  assert.ok(source.includes('Send login code'));
  assert.ok(source.includes('I agree to registration data processing and the Terms of Service.'));
  assert.ok(source.includes('Confirm birth year'));
  assert.ok(source.includes('registrationNricError'));
  assert.ok(source.includes('NRIC birthplace code is not recognized.'));
  assert.ok(source.includes('Invalid NRIC birth date.'));
  assert.ok(source.includes('01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 74 75 76 77 78 79 82 83 84 85 86 87 88 89 90 91 92 93 98 99'));
  assert.ok(source.includes('https://schoolday.my/privacy/'));
  assert.ok(source.includes('https://schoolday.my/terms'));
  assert.ok(source.includes('Birth date'));
  assert.ok(source.includes('Birth state'));
  assert.ok(source.includes('NRIC sex indicator (estimated)'));
  assert.ok(!source.includes('Verify your email once to stay signed in'));
  assert.ok(!source.includes('Birth year (YYYY)'));
  assert.ok(!source.includes('By requesting a code, you confirm you are 18 or older'));
  assert.ok(!source.includes('I am 18+ and agree'));
  assert.ok(!source.includes('Registration age requirement not met.'));
 }
 assert.ok(web.includes('consent:registrationConsent'));
 assert.ok(android.includes('.put("consent",registrationConsent)'));
 assert.ok(ios.includes('b["consent"]=registrationConsent'));
});

test('registration reference uses segmented controls, plain rows, consent switch, and issue footer',()=>{
 for(const source of [web,ios,android]){
  assert.ok(source.includes('Send registration code'));
  assert.ok(source.includes('Registration Code'));
  assert.ok(source.includes('Country'));
  assert.ok(source.includes('Malaysia'));
  assert.ok(source.includes('Report Issues'));
  assert.ok(source.includes('mailto:cs@schoolday.my'));
 }
 const webForm=web.slice(web.indexOf('className="live-card schoolday-registration-card"'),web.indexOf("panel==='contacts'"));
 const iosForm=ios.slice(ios.indexOf('Text("Schoolday").font(.system(size:42'),ios.indexOf('if session == nil && !PracticeVault.pin.isEmpty'));
 const androidForm=android.slice(android.indexOf('else if(s==null){'),android.indexOf('if(page=="Profile")'));
 function ordered(source:string,terms:string[]){
  let pos=-1;
  for(const term of terms){const next=source.indexOf(term,pos+1);assert.ok(next>pos,term+' missing or out of order');pos=next}
 }
 for(const form of [webForm,iosForm,androidForm]){
  ordered(form,['Full name','Email','NRIC (12 digits)','Search primary institution','Institution','Language','Country','I agree to registration data processing and the Terms of Service.','Registration Code']);
  const addresses=form.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)??[];
  assert.ok(addresses.every(address=>address==='cs@schoolday.my'), 'registration must not embed a personal email address');
 }
 assert.ok(web.includes('schoolday-registration-submit'));
 assert.ok(web.includes('id="registration-consent" type="checkbox"'));
 assert.ok(ios.includes('Toggle(isOn:$registrationConsent)'));
 assert.ok(android.includes('Switch(checked=registrationConsent'));
 assert.ok(android.includes('SingleChoiceSegmentedButtonRow'));
 assert.ok(!iosForm.includes('registrationIcon("person")'));
 assert.ok(!androidForm.includes('leadingIcon={LiveNavigationIcon("RegistrationId",false)}'));
});

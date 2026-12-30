import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRegistrationDraft,updateRegistrationDraft,consentRegistrationDraft,type RegistrationDraft} from '../src/registrationDraft.ts';

test('every registration identity change atomically retires consent',()=>{
 const draft:RegistrationDraft={register:true,fullName:'Synthetic User',nric:'010101140000',email:'fixture@example.invalid',birthYear:'2001',primaryInstitutionId:'fixture',registrationConsent:true};
 const changes=[['register',false],['fullName','Edited'],['nric','010101140001'],['email','edited@example.invalid'],['birthYear','1901'],['primaryInstitutionId','other']] as const;
 for(const [key,value] of changes){
  const next=updateRegistrationDraft(draft,key,value);
  assert.equal(next[key],value);
  assert.equal(next.registrationConsent,false,key+' change must retire consent immediately');
  assert.equal(updateRegistrationDraft(next,key,draft[key]).registrationConsent,false,'reverting '+key+' must not restore consent');
 }
 assert.equal(updateRegistrationDraft(draft,'fullName',draft.fullName),draft);
 assert.equal(draft.registrationConsent,true,'previous state remains immutable');
});
test('consent is explicit and impossible outside registration mode',()=>{
 const login=createRegistrationDraft();
 assert.equal(consentRegistrationDraft(login,true).registrationConsent,false);
 const register=updateRegistrationDraft(login,'register',true);
 assert.equal(register.registrationConsent,false);
 const checked=consentRegistrationDraft(register,true);
 assert.equal(checked.registrationConsent,true);
 assert.equal(consentRegistrationDraft(checked,false).registrationConsent,false);
 assert.equal(updateRegistrationDraft(updateRegistrationDraft(checked,'register',false),'register',true).registrationConsent,false);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {institutionLogoChannel,matchesRegistrationInstitution,registrationInstitutionName} from '../src/registrationInstitutionNames.ts';

test('registration uses the same school abbreviations online and offline',()=>{
 for(const [raw,expected] of [
  ['SEKOLAH JENIS KEBANGSAAN (TAMIL) MAJU','SJK(T) MAJU'],
  ['SEKOLAH JENIS KEBANGSAAN (CINA) MAJU','SJK(C) MAJU'],
  ['SEKOLAH MENENGAH KEBANGSAAN MAJU','SMK MAJU'],
  ['SEKOLAH KEBANGSAAN MAJU','SK MAJU'],
  ['SEKOLAH MENENGAH AGAMA MAJU','SMA MAJU'],
  ['SEKOLAH BERASRAMA PENUH INTEGRASI MAJU','SBPI MAJU'],
  ['MAKTAB RENDAH SAINS MARA MAJU','MRSM MAJU'],
  ['SEKOLAH MENENGAH AGAMAX','SEKOLAH MENENGAH AGAMAX'],
  ['UNIVERSITI KUALA LUMPUR (UniKL)','UNIVERSITI KUALA LUMPUR (UniKL)'],
  ['UNIVERSITI ISLAM ANTARABANGSA MALAYSIA (UIA / UIAM)','UNIVERSITI ISLAM ANTARABANGSA MALAYSIA'],
 ]){
  assert.equal(registrationInstitutionName(raw),expected);
  assert.equal(registrationInstitutionName(expected),expected);
 }
});

test('canonical aliases and legacy names remain searchable without changing IDs',()=>{
 const school={id:'test-school',name:'SJK(C) MAJU',canonicalName:'Sekolah Jenis Kebangsaan (Cina) Maju'};
 const uia={id:'my-uia',name:'UNIVERSITI ISLAM ANTARABANGSA MALAYSIA'};
 for(const query of ['sjkc maju','sekolah   jenis','SJK(C)'])assert.ok(matchesRegistrationInstitution(school,query));
 for(const query of ['uia','uiam','iium'])assert.ok(matchesRegistrationInstitution(uia,query));
 assert.equal(matchesRegistrationInstitution(school,'unrelated'),false);
 assert.equal(school.id,'test-school');
});

test('live crests use exact institution IDs and never demo channel aliases',()=>{
 for(const [id,key] of [['my-sk-cyberjaya','school'],['my-smk-cyberjaya','secondary'],['my-um','university'],['my-uia','my-uia'],['my-other','my-other']]){
  assert.equal(institutionLogoChannel(id),key);
 }
 for(const alias of ['sk','smk','um','school','secondary','university','class','staff','uni-course','support-um','constructor','']){
  assert.equal(institutionLogoChannel(alias),'');
 }
});

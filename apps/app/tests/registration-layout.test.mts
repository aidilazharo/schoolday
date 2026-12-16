import test from 'node:test';
import assert from 'node:assert/strict';
import {registrationInstitutionName,supportAvailable} from '../src/registrationLayout.ts';
test('school abbreviations are retained and university suffixes removed',()=>{
 assert.equal(registrationInstitutionName('Universiti Malaya (UM)'),'Universiti Malaya');
 assert.equal(registrationInstitutionName('Universiti Malaya-Wales (UM-Wales)'),'Universiti Malaya-Wales');
 assert.equal(registrationInstitutionName('SJK(C) MALAYAN'),'SJK(C) MALAYAN');
 assert.equal(registrationInstitutionName('SMK Cyberjaya'),'SMK Cyberjaya');
});
test('24 hour support cooldown',()=>{assert.equal(supportAvailable(0,100),true);assert.equal(supportAvailable(100,86400099),false);assert.equal(supportAvailable(100,86400100),true);assert.equal(supportAvailable(200,100),false)});

test('full school prefixes normalize to standard abbreviations',()=>{
 for(const [full,short] of [['Sekolah Kebangsaan','SK'],['Sekolah Menengah Kebangsaan','SMK'],['Sekolah Menengah Agama','SMA'],['Sekolah Menenggah Agama','SMA'],['Sekolah Berasrama Penuh Integrasi','SBPI'],['Maktab Rendah Sains Mara','MRSM'],['Sekolah Jenis Kebangsaan (Tamil)','SJK(T)']]){
  assert.equal(registrationInstitutionName(full+' Contoh'),short+' Contoh');
  assert.equal(registrationInstitutionName(short+' Contoh'),short+' Contoh');
 }
 assert.equal(registrationInstitutionName('SKY Academy'),'SKY Academy');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {registrationInstitutionName,supportAvailable} from '../src/registrationLayout.ts';
test('institution names are expanded',()=>{
 assert.equal(registrationInstitutionName('Universiti Malaya (UM)'),'Universiti Malaya');
 assert.equal(registrationInstitutionName('Universiti Malaya-Wales (UM-Wales)'),'Universiti Malaya-Wales');
 assert.equal(registrationInstitutionName('SJK(C) MALAYAN'),'Sekolah Jenis Kebangsaan (Cina) MALAYAN');
 assert.equal(registrationInstitutionName('SMK Cyberjaya'),'Sekolah Menengah Kebangsaan Cyberjaya');
});
test('24 hour support cooldown',()=>{assert.equal(supportAvailable(0,100),true);assert.equal(supportAvailable(100,86400099),false);assert.equal(supportAvailable(100,86400100),true);assert.equal(supportAvailable(200,100),false)});

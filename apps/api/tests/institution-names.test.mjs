import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInstitutionName} from '../src/institution-names.mjs';
test('institution abbreviations preserve suffixes and are idempotent',()=>{
 for(const [original,expected] of [
 ['SEKOLAH JENIS KEBANGSAAN (TAMIL) LADANG TUN DR ISMAIL','SJK(T) LADANG TUN DR ISMAIL'],
 ['SEKOLAH JENIS KEBANGSAAN (CINA) ABC','SJK(C) ABC'],
 ['SEKOLAH JENIS KEBANGSAAN (C) ABC','SJK(C) ABC'],
 ['SEKOLAH JENIS KEBANGSAAN (T) ABC','SJK(T) ABC'],
 ['SEKOLAH KEBANGSAAN ISMAIL (2)','SK ISMAIL (2)'],
 ['SEKOLAH MENENGAH KEBANGSAAN ABC','SMK ABC'],
 ['SEKOLAH MENENGAH AGAMA ABC','SMA ABC'],
 ['SEKOLAH BERASRAMA PENUH INTEGRASI ABC','SBPI ABC'],
 ['MAKTAB RENDAH SAINS MARA DUNGUN','MRSM DUNGUN'],
 ['MRSM FELDA (TROLAK)','MRSM FELDA (TROLAK)']]){
 assert.equal(normalizeInstitutionName(original,'school'),expected);
 assert.equal(normalizeInstitutionName(expected,'school'),expected);
 }
 assert.equal(normalizeInstitutionName('Universiti Islam Antarabangsa Malaysia (UIA / UIAM)','university'),'UNIVERSITI ISLAM ANTARABANGSA MALAYSIA');
 assert.equal(normalizeInstitutionName('Universiti Malaya','university'),'Universiti Malaya');
});

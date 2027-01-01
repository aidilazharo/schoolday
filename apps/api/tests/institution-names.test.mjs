import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInstitutionName} from '../src/institution-names.mjs';
test('institution abbreviations preserve suffixes and are idempotent',()=>{
 for(const [original,expected] of [
 ["SEKOLAH MENENGAH SAINS SULTAN ISKANDAR","SMS SULTAN ISKANDAR"],
 ["SEKOLAH AGAMA AL-ISLAHIYAH (MENENGAH)","SA AL-ISLAHIYAH (MENENGAH)"],
 ["SEKOLAH MENENGAH RENDAH AGAMA JOHOL","SMRA JOHOL"],
 ["SEKOLAH RENDAH AGAMA BERSEPADU BATU PAHAT","SRAB BATU PAHAT"],
 ["SEKOLAH RENDAH AGAMA TENGKU AMALIN A'ISHAH PUTRI","SRA TENGKU AMALIN A'ISHAH PUTRI"],
 ["KOLEJ VOKASIONAL SERI ISKANDAR","KV SERI ISKANDAR"],
 ["SEKOLAH RENDAH AGAMAX","SEKOLAH RENDAH AGAMAX"],
 ["SEKOLAH AGAMAX","SEKOLAH AGAMAX"],
 ["kolej  vokasional   Contoh","KV Contoh"],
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
 assert.equal(normalizeInstitutionName('KOLEJ VOKASIONAL SERI ISKANDAR','college'),'KV SERI ISKANDAR');
 assert.equal(normalizeInstitutionName('SEKOLAH MENENGAH SAINS ABC','university'),'SEKOLAH MENENGAH SAINS ABC');
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {institutionLogoChannel,matchesRegistrationInstitution,registrationInstitutionName,registrationInstitutionOptions} from '../src/registrationInstitutionNames.ts';

test('registration uses the same school abbreviations online and offline',()=>{
 for(const [raw,expected] of [
  ["SEKOLAH MENENGAH SAINS SULTAN ISKANDAR","SMS SULTAN ISKANDAR"],
  ["SEKOLAH AGAMA AL-ISLAHIYAH (MENENGAH)","SA AL-ISLAHIYAH (MENENGAH)"],
  ["SEKOLAH MENENGAH RENDAH AGAMA JOHOL","SMRA JOHOL"],
  ["SEKOLAH RENDAH AGAMA BERSEPADU BATU PAHAT","SRAB BATU PAHAT"],
  ["SEKOLAH RENDAH AGAMA TENGKU AMALIN A'ISHAH PUTRI","SRA TENGKU AMALIN A'ISHAH PUTRI"],
  ["KOLEJ VOKASIONAL SERI ISKANDAR","KV SERI ISKANDAR"],
  ["SEKOLAH RENDAH AGAMAX","SEKOLAH RENDAH AGAMAX"],
  ["SEKOLAH AGAMAX","SEKOLAH AGAMAX"],
  ["kolej  vokasional   Contoh","KV Contoh"],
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

test('an imported catalogue round trip retains MRSM full-name and short-name search',async t=>{
 const {mkdtemp,rm,writeFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {loadDirectory}=await import('../../api/src/institution-directory.mjs');
 const {validInstitutionPack}=await import('../src/institutionCacheTypes.ts');
 const dir=await mkdtemp(join(tmpdir(),'schoolday-offline-aliases-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'import.json');
 const id='my-directory-fixture-dungun';
 await writeFile(path,JSON.stringify({schemaVersion:1,asOf:'2026-01-01',institutions:[
  {id,name:'Maktab Rendah Sains Mara Dungun',state:'Terengganu',kind:'school',level:'secondary',country:'MY',source:'KPM'},
 ]}));
 const cached=JSON.parse(JSON.stringify(loadDirectory(path)));
 assert.ok(validInstitutionPack(cached));
 for(const query of ['mrsm dungun','maktab rendah sains mara dungun']){
  assert.deepEqual(cached.institutions.filter(item=>matchesRegistrationInstitution(item,query)).map(item=>item.id),[id]);
 }
});

test('cached UIAM import remains discoverable under all aliases without a second featured entry',async t=>{
 const {mkdtemp,rm,writeFile}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {loadDirectory}=await import('../../api/src/institution-directory.mjs');
 const {validInstitutionPack}=await import('../src/institutionCacheTypes.ts');
 const dir=await mkdtemp(join(tmpdir(),'schoolday-uiam-fixture-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'import.json');
 const id='my-directory-fixture-uiam';
 await writeFile(path,JSON.stringify({schemaVersion:1,asOf:'2026-01-01',institutions:[
  {id,name:'Universiti Islam Antarabangsa Malaysia',kind:'university',level:'higher',country:'MY',source:'JPT'},
 ]}));
 const cached=JSON.parse(JSON.stringify(loadDirectory(path)));
 assert.ok(validInstitutionPack(cached));
 for(const query of ['uia','uiam','iium','universiti islam antarabangsa malaysia']){
  assert.deepEqual(cached.institutions.filter(item=>matchesRegistrationInstitution(item,query)).map(item=>item.id),[id]);
 }
});

test('registration keeps a selected ID outside the capped search results',()=>{
 const items=Array.from({length:120},(_,i)=>({id:'school-'+i,name:'Fictional school '+i}));
 const selected={id:'selected-school',name:'Selected institution'};
 items.push(selected);
 assert.deepEqual(registrationInstitutionOptions(items,'',selected.id),[...items.slice(0,99),selected]);
 assert.deepEqual(registrationInstitutionOptions(items,'not matching',selected.id),[selected]);
 assert.deepEqual(registrationInstitutionOptions(items,'',items[17].id),items.slice(0,100));
 assert.deepEqual(registrationInstitutionOptions(items,'not matching','not in catalogue'),[]);
 assert.equal(items.length,121);
});

test('public catalogue cache projects only bounded public fields even with cyclic extras', async()=>{
 const {projectInstitutionPack}=await import('../src/institutionCacheTypes.ts');
 const row={id:'fixture',name:'Fixture',kind:'school',level:'primary',featured:true,state:'Selangor',privateAccount:{token:'synthetic-secret'}};
 const raw={schemaVersion:1,country:'MY',version:'0123456789abcdef',coverage:'imported-snapshot',institutions:[row],unrelated:{members:['synthetic']}};
 (raw as any).cycle=raw;
 const expected={schemaVersion:1,country:'MY',version:'0123456789abcdef',coverage:'imported-snapshot',institutions:[{id:'fixture',name:'Fixture',kind:'school',level:'primary',featured:true,state:'Selangor'}]};
 assert.deepEqual(projectInstitutionPack(raw),expected);
 assert.equal(projectInstitutionPack({...raw,institutions:[{...row,code:'x'.repeat(161)}]}),null);
 assert.equal(projectInstitutionPack({...raw,institutions:[{...row,featured:'true'}]}),null);
});

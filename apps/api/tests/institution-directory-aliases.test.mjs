import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadDirectory} from '../src/institution-directory.mjs';

const row=(id,name,state)=>({id,name,state,level:'secondary',kind:'school',country:'MY',source:'KPM'});
async function imported(t,institutions,asOf='2026-01-01'){
 const dir=await mkdtemp(join(tmpdir(),'schoolday-institution-fixture-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'catalogue.json');
 await writeFile(path,JSON.stringify({schemaVersion:1,asOf,institutions}));
 return {pack:loadDirectory(path),path};
}
test('an imported full MRSM name takes precedence without changing the importer ID',async t=>{
 const original='Maktab  Rendah Sains Mara Dungun';
 const {pack,path}=await imported(t,[row('my-imported-dungun',original,'terengganu')]);
 const hits=pack.institutions.filter(x=>x.name.toUpperCase().replace(/\s+/g,' ')==='MRSM DUNGUN');
 assert.deepEqual(hits.map(x=>x.id),['my-imported-dungun']);
 assert.equal(hits[0].canonicalName,original);
 assert.equal(pack.coverage,'imported-snapshot');
 assert.match(pack.version,/^[a-f0-9]{16}$/);
 assert.equal(loadDirectory(path).version,pack.version);
});
test('similarly named schools with different known states are not treated as the same institution',async t=>{
 const {pack}=await imported(t,[row('my-fixture-other-state','MRSM DUNGUN','Selangor')]);
 const hits=pack.institutions.filter(x=>x.name==='MRSM DUNGUN');
 assert.deepEqual(hits.map(x=>x.id).sort(),['my-fixture-other-state','my-mrsm-dungun']);
 assert.ok(hits.every(x=>x.canonicalName==='MAKTAB RENDAH SAINS MARA DUNGUN'));
});
test('bundled school and university aliases remain available under their existing IDs',()=>{
 const pack=loadDirectory();
 const byId=new Map(pack.institutions.map(x=>[x.id,x]));
 assert.equal(byId.size,pack.institutions.length);
 assert.equal(byId.get('my-mrsm-dungun').canonicalName,'MAKTAB RENDAH SAINS MARA DUNGUN');
 assert.match(byId.get('my-uia').canonicalName,/UIA \/ UIAM/);
 assert.equal(byId.get('my-mrsm-dungun').name,'MRSM DUNGUN');
});

test('an exact parent UIAM alias replaces only the featured fallback and keeps the importer ID',async t=>{
 const uiam={...row('my-fixture-uiam','Universiti Islam Antarabangsa Malaysia (IIUM)','Selangor'),kind:'university',level:'higher',source:'JPT'};
 const campus={...uiam,id:'my-fixture-uiam-campus',name:'Universiti Islam Antarabangsa Malaysia Kampus Gambang'};
 const {pack,path}=await imported(t,[uiam,campus]);
 const byId=new Map(pack.institutions.map(item=>[item.id,item]));
 assert.equal(byId.has('my-uia'),false);
 assert.equal(byId.get(uiam.id).name,'UNIVERSITI ISLAM ANTARABANGSA MALAYSIA');
 assert.equal(byId.get(uiam.id).featured,true);
 for(const alias of ['UIA','UIAM','IIUM'])assert.match(byId.get(uiam.id).canonicalName,new RegExp('\\b'+alias+'\\b'));
 assert.equal(byId.get(campus.id).name,campus.name);
 assert.equal(byId.get(campus.id).featured,false);
 assert.equal(loadDirectory(path).version,pack.version);
});

test('a separately imported UIAM ID is never dropped when replacing a featured fallback',async t=>{
 const uiam={...row('my-uia','Universiti Islam Antarabangsa Malaysia','Selangor'),kind:'university',level:'higher',source:'JPT'};
 const other={...uiam,id:'my-fixture-partner-uiam',name:'Universiti Islam Antarabangsa Malaysia (UIAM)'};
 const {pack}=await imported(t,[uiam,other]);
 assert.deepEqual(pack.institutions.filter(item=>item.name==='UNIVERSITI ISLAM ANTARABANGSA MALAYSIA').map(item=>item.id).sort(),
  [other.id,uiam.id].sort());
});

test('imported IDs must be strings, without implicit conversion or trimming',async t=>{
 for(const id of [123,['my-fixture'],null,' my-fixture ','']){
  await assert.rejects(imported(t,[row(id,'Fixture School','Selangor')]),/Invalid institution record/);
 }
 const {pack}=await imported(t,[row('00123','Fixture School','Selangor')]);
 assert.ok(pack.institutions.some(item=>item.id==='00123'));
});

test('imported snapshots require a real ISO calendar date and preserve valid leap-day versions',async t=>{
 const institutions=[row('my-fixture-date','Fixture School','Selangor')];
 for(const date of ['2026-02-29','2024-02-30','2024-13-01','2024-04-31','2024-01-01T00:00:00Z','2024-01-01\n',null]){
  await assert.rejects(imported(t,institutions,date),/Invalid directory snapshot/);
 }
 const {pack,path}=await imported(t,institutions,'2024-02-29');
 assert.equal(pack.asOf,'2024-02-29');
 assert.equal(loadDirectory(path).version,pack.version);
 const next=await imported(t,institutions,'2024-03-01');
 assert.notEqual(next.pack.version,pack.version);
});

test('a matching imported school alias replaces the featured fallback without changing the imported ID',async t=>{
 const original='Sekolah Menengah Kebangsaan Cyberjaya';
 const known={...row('my-fixture-school',original,' selangor '),code:'bea9609'};
 const different={...row('my-fixture-other-campus',original+' 2','Selangor'),code:'BEA9609'};
 const stateOnly={...row('my-fixture-sk-jerantut','Sekolah Kebangsaan Jerantut','Pahang'),level:'primary'};
 const {pack}=await imported(t,[known,different,stateOnly]);
 const byId=new Map(pack.institutions.map(item=>[item.id,item]));
 assert.equal(byId.has('my-smk-cyberjaya'),false);
 assert.equal(byId.get(known.id).name,'SMK Cyberjaya');
 assert.equal(byId.get(known.id).canonicalName,original);
 assert.equal(byId.get(known.id).featured,true);
 assert.equal(byId.get(different.id).name,'SMK Cyberjaya 2');
 assert.equal(byId.get(different.id).featured,false);
 assert.equal(byId.has('my-sk-jerantut'),false);
 assert.equal(byId.get(stateOnly.id).featured,true);
});

test('same school name with conflicting metadata does not replace the featured school',async t=>{
 const name='SMK Cyberjaya';
 const rows=[
  {...row('my-fixture-school-mismatched-code',name,'Selangor'),code:'ZZZ1234'},
  {...row('my-fixture-school-mismatched-state',name,'Johor'),code:'BEA9609'},
  row('my-fixture-school-no-proof',name,undefined),
  {...row('my-fixture-school-wrong-level',name,'Selangor'),level:'primary',code:'BEA9609'},
 ];
 const {pack}=await imported(t,rows);
 const byId=new Map(pack.institutions.map(item=>[item.id,item]));
 assert.ok(byId.get('my-smk-cyberjaya')?.featured,'the fallback stays when no match is confirmed');
 for(const fixture of rows)assert.equal(byId.get(fixture.id).featured,false);
});

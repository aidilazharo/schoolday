import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadDirectory} from '../src/institution-directory.mjs';

const row=(id,name,state)=>({id,name,state,level:'secondary',kind:'school',country:'MY',source:'KPM'});
async function imported(t,institutions){
 const dir=await mkdtemp(join(tmpdir(),'schoolday-institution-fixture-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'catalogue.json');
 await writeFile(path,JSON.stringify({schemaVersion:1,asOf:'2026-01-01',institutions}));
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

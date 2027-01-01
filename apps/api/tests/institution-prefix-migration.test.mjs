import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {loadDirectory} from '../src/institution-directory.mjs';
import {normalizeInstitutionName} from '../src/institution-names.mjs';
const fixtures=[
 ['SEKOLAH MENENGAH SAINS SULTAN ISKANDAR','SMS SULTAN ISKANDAR','school'],
 ['SEKOLAH AGAMA AL-ISLAHIYAH (MENENGAH)','SA AL-ISLAHIYAH (MENENGAH)','school'],
 ['SEKOLAH MENENGAH RENDAH AGAMA JOHOL','SMRA JOHOL','school'],
 ['SEKOLAH RENDAH AGAMA BERSEPADU BATU PAHAT','SRAB BATU PAHAT','school'],
 ["SEKOLAH RENDAH AGAMA TENGKU AMALIN A'ISHAH PUTRI","SRA TENGKU AMALIN A'ISHAH PUTRI",'school'],
 ['KOLEJ VOKASIONAL SERI ISKANDAR','KV SERI ISKANDAR','school'],
 ['kolej  vokasional   Contoh','KV Contoh','college'],
 ['SEKOLAH RENDAH AGAMAX','SEKOLAH RENDAH AGAMAX','school'],
 ['SEKOLAH AGAMA EXAMPLE','SEKOLAH AGAMA EXAMPLE','university'],
 ['SK CYBERJAYA','SK CYBERJAYA','school'],
];
test('all six prefixes use exact catalogue IDs and keep full names searchable',()=>{
 const pack=loadDirectory();
 const rows=pack.institutions.filter(row=>row.canonicalName&&fixtures.slice(0,6).some(([name])=>row.canonicalName.toUpperCase()===name));
 assert.equal(rows.length,6);
 for(const [raw,expected] of fixtures.slice(0,6)){
  const row=rows.find(item=>item.canonicalName.toUpperCase()===raw);
  assert.equal(row.name.toUpperCase(),expected);
  assert.equal(pack.institutions.filter(item=>item.id===row.id).length,1);
 }
});
test('migration 035 renames institutions and existing community rooms only, retains membership and history, and is idempotent',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 for(const migration of ['001-baseline.sql','003-institution-rooms.sql','005-community-groups.sql']){
  await db.exec(await readFile(new URL('../migrations/'+migration,import.meta.url),'utf8'));
 }
 await db.query("INSERT INTO users(id,name,email,nric_digest,created) VALUES('fixture','Fixture','fixture@example.invalid','fixture',1)");
 for(const [n,[name,expected,kind]] of fixtures.entries()){
  const id='school-'+n,room='community-'+n;
  await db.query('INSERT INTO institutions(id,name,kind) VALUES($1,$2,$3)',[id,name,kind]);
  await db.query("INSERT INTO institution_rooms(id,institution_id,name,kind,community_group) VALUES($1,$2,$3,'wall',true)",[room,id,name]);
  await db.query("INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES($1,$2,$3,'class')",['class-'+n,id,name]);
  await db.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post) VALUES($1,'fixture','administrator',true)",[room]);
  await db.query("INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES($1,$2,'fixture','Existing message',1)",['message-'+n,room]);
  assert.equal(normalizeInstitutionName(name,kind),expected);
 }
 await db.query("UPDATE institutions SET name='SMS SULTAN ISKANDAR' WHERE id='school-0'"); // already named, existing chat stale
 const membership=await db.query('SELECT * FROM institution_room_members ORDER BY room_id');
 const history=await db.query('SELECT * FROM institution_room_messages ORDER BY id');
 const migration=await readFile(new URL('../migrations/035-institution-name-prefixes.sql',import.meta.url),'utf8');
 for(let count=0;count<2;count++){
  await db.exec(migration);
  const schools=(await db.query('SELECT id,name FROM institutions ORDER BY id')).rows;
  const rooms=(await db.query('SELECT id,name FROM institution_rooms ORDER BY id')).rows;
  for(const [n,[name,expected]] of fixtures.entries()){
   assert.equal(schools.find(x=>x.id==='school-'+n).name,expected);
   assert.equal(rooms.find(x=>x.id==='community-'+n).name,expected);
   assert.equal(rooms.find(x=>x.id==='class-'+n).name,name);
  }
  assert.deepEqual((await db.query('SELECT * FROM institution_room_members ORDER BY room_id')).rows,membership.rows);
  assert.deepEqual((await db.query('SELECT * FROM institution_room_messages ORDER BY id')).rows,history.rows);
 }
});

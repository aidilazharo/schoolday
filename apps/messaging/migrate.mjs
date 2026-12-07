import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const versions=[['001-accounts.sql','accounts'],['002-wallet.sql','wallet'],['003-indexes.sql','accounts']];
const checksum=sql=>createHash('sha256').update(sql).digest('hex');
export function migrate(db,scope='all'){
 const selected=versions.filter(([_,s])=>scope==='all'||s===scope);
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(id TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at INTEGER NOT NULL)');
  const all=new Map(versions.map(([id])=>[id,checksum(readFileSync(new URL('./migrations/'+id,import.meta.url),'utf8'))]));
  for(const row of db.prepare('SELECT id,checksum FROM schema_migrations').all()){
   if(!all.has(row.id)||all.get(row.id)!==row.checksum)throw Error('Unknown or modified migration: '+row.id);
  }
  for(const [id] of selected){
   const sql=readFileSync(new URL('./migrations/'+id,import.meta.url),'utf8');
   if(db.prepare('SELECT 1 FROM schema_migrations WHERE id=?').get(id))continue;
   db.exec(sql);
   db.prepare('INSERT INTO schema_migrations VALUES(?,?,?)').run(id,checksum(sql),Date.now());
  }
  if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Foreign key integrity check failed');
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
}
export const schemaVersion=versions.length;

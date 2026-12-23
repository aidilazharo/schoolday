// Offline source-side review only. This module never connects to PostgreSQL,
// copies rows, opens a production service, or authorizes any import.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, lstatSync, existsSync, openSync, readSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';

const inventory = JSON.parse(readFileSync(new URL('../../../database/contracts/legacy-server-sqlite-postgres.json',import.meta.url),'utf8'));
const expectedMigrations = ['001-accounts.sql','002-wallet.sql','003-indexes.sql'];
const qi = name => '"' + name.replaceAll('"','""') + '"';
const same = (a,b) => JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
const expectedPrimaryKeys = {users:'id',challenges:'id',sessions:'digest',limits:'bucket',conversations:'id',messages:'seq',point_orders:'id',point_ledger:'id',point_reversals:'payment_id',schema_migrations:'id',sqlite_sequence:null};
const integerNames = new Set(['created','seq','points','amount_sen','delta','applied_at','expires','attempts','count']);
const count = (db,sql) => {
 const statement=db.prepare(sql);
 statement.setReadBigInts(true);
 return statement.get().n.toString();
};

function schemaMatches(db) {
 const actual=db.prepare("SELECT name,type FROM pragma_table_list WHERE schema='main' AND name<>'sqlite_schema'").all();
 if(actual.some(row=>row.type!=='table')||!same(actual.map(row=>row.name),Object.keys(inventory.tables)))return false;
 for(const [name,entry] of Object.entries(inventory.tables)){
  const columns=db.prepare('SELECT name,type,hidden,pk FROM pragma_table_xinfo(?)').all(name);
  if(!same(columns.map(c=>c.name),entry.columns)||!same(columns.filter(c=>c.pk>0).map(c=>c.name),expectedPrimaryKeys[name]?[expectedPrimaryKeys[name]]:[])||columns.some(c=>c.hidden!==0||
   // sqlite_sequence is engine-owned and has untyped columns.
   (name!=='sqlite_sequence'&&c.type!==(integerNames.has(c.name)?'INTEGER':'TEXT'))))return false;
 }
 const ledger=db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n;
 if(ledger!==expectedMigrations.length)return false;
 for(const name of expectedMigrations){
  const checksum=createHash('sha256').update(readFileSync(new URL('../../messaging/migrations/'+name,import.meta.url))).digest('hex');
  if(!db.prepare('SELECT 1 FROM schema_migrations WHERE id=? AND checksum=?').get(name,checksum))return false;
 }
 return true;
}

function review(db) {
 // All reads see one consistent SQLite snapshot. The conservative early
 // return deliberately avoids inspecting row data if the inventory drifts.
 if(!schemaMatches(db))return {schemaVersion:1,mode:'source_review_only',schemaMatches:false,eligibleForImport:false,tables:[],issues:['schema_or_migration_drift']};
 const result={schemaVersion:1,mode:'source_review_only',schemaMatches:true,eligibleForImport:false,tables:[],issues:[]};
 if(db.prepare('PRAGMA quick_check').all().some(row=>Object.values(row)[0]!=='ok'))result.issues.push('sqlite_integrity');
 // Counts alone, never user identifiers, reference values, ciphertext,
 // authentication material or provider references.
 if(count(db,'SELECT COUNT(*) AS n FROM pragma_foreign_key_check')!=='0')result.issues.push('foreign_key_integrity');
 for(const [name,entry] of Object.entries(inventory.tables)){
  const row={relation:name,policy:entry.policy};
  if(entry.policy==='review_candidate'||entry.policy==='ledger_review_hold'){
   row.count=count(db,'SELECT COUNT(*) AS n FROM '+qi(name));
   // SQLite non-STRICT TEXT/INTEGER affinities can admit unexpected values;
   // rowid TEXT primary keys can even be NULL. Do not coerce either.
   const invalid=[];
   for(const c of db.prepare('SELECT name,type,pk,[notnull] AS required FROM pragma_table_info(?)').all(name)){
    const col=qi(c.name),expected=c.type==='INTEGER'?'integer':'text';
    const predicate=(c.pk>0||c.required?col+' IS NULL OR ':'')+
      '('+col+' IS NOT NULL AND typeof('+col+')<>\''+expected+'\')';
    const n=count(db,'SELECT COUNT(*) AS n FROM '+qi(name)+' WHERE '+predicate);
    if(n!=='0')invalid.push({column:c.name,count:n});
   }
   if(invalid.length){row.invalidColumns=invalid;result.issues.push('invalid_source_columns:'+name);}
  }
  result.tables.push(row); // Excluded transients/metadata contain no counts.
 }
 if(count(db,`SELECT COUNT(*) AS n FROM messages m LEFT JOIN conversations c ON c.id=m.conversation
  WHERE c.id IS NULL OR c.recipient IS NULL OR (m.sender<>c.creator AND m.sender<>c.recipient)`)!=='0')result.issues.push('message_membership');
 if(count(db,`SELECT COUNT(*) AS n FROM point_ledger l LEFT JOIN point_orders o ON o.id=l.order_id
  WHERE o.id IS NULL OR o.user_id IS NULL OR l.user_id IS NULL OR o.user_id<>l.user_id`)!=='0')result.issues.push('ledger_ownership');
 return result;
}

// Only an explicitly supplied offline copy may be reviewed. SQLite opens
// the file read-only, without migrating it or accessing a destination DB.
// Return only static failure labels if SQLite rejects an input.
function requireCheckpointedFile(path) {
 if(!lstatSync(path).isFile()||['-wal','-shm','-journal'].some(suffix=>existsSync(path+suffix)))throw Error('Not an offline checkpointed copy');
 const fd=openSync(path,'r');
 try{
  const header=Buffer.alloc(100);
  if(readSync(fd,header,0,header.length,0)!==header.length||
    header.subarray(0,16).toString('latin1')!=='SQLite format 3\0'||
    // Reject WAL-format copies: opening even read-only may need sidecars.
    header[18]!==1||header[19]!==1)throw Error('Not an offline checkpointed copy');
 }finally{closeSync(fd)}
}
export function inspectLegacySqliteSnapshot(path) {
 if(typeof path!=='string'||!path||path===':memory:'||path.startsWith('file:'))throw Error('Explicit offline SQLite file required');
 let db;
 try{
  requireCheckpointedFile(path);
  db=new DatabaseSync(path,{readOnly:true});
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
  const result=review(db);
  db.exec('ROLLBACK');
  return result;
 }catch{
  throw Error('Offline SQLite review failed');
 }finally{
  db?.close();
 }
}

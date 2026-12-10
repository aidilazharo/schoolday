import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
export async function migrate(pool,{directory=new URL('../migrations/',import.meta.url)}={}){
  const names=(await readdir(directory)).filter(n=>n.endsWith('.sql')).sort();
  if(!names.length)throw Error('No migrations');
  if(names.some(n=>!/^\d{3}-[a-z0-9-]+\.sql$/.test(n)))throw Error('Invalid migration filename');
  const db=await pool.connect();
  try{
    for(const id of names){
      const raw=await readFile(new URL(id,directory));
      const checksum=createHash('sha256').update(raw).digest('hex');
      await db.query('BEGIN');
      try{
        await db.query('SELECT pg_advisory_xact_lock(723914202)');
        await db.query('CREATE TABLE IF NOT EXISTS schema_migrations(id text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
        const existing=(await db.query('SELECT checksum FROM schema_migrations WHERE id=$1',[id])).rows[0];
        if(existing && existing.checksum!==checksum)throw Error('Migration checksum mismatch: '+id);
        if(!existing){await db.query(raw.toString('utf8'));await db.query('INSERT INTO schema_migrations(id,checksum) VALUES($1,$2)',[id,checksum]);}
        await db.query('COMMIT');
      }catch(error){await db.query('ROLLBACK').catch(()=>{});const code=/^[0-9A-Z]{5}$/.test(error?.code||'')?error.code:'unknown';console.error('PostgreSQL migration failed: '+id+' SQLSTATE='+code);throw error}
    }
  }finally{db.release()}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  if(process.env.SCHOOLDAY_ALLOW_DATABASE_MIGRATION!=='yes')throw Error('Migration approval required');
  const config=databaseConfig(process.env,{allowLocalTest:true});if(!config)throw Error('Database configuration required');
  const pool=new pg.Pool({...config,query_timeout:30000});
  try{await migrate(pool);console.log('PostgreSQL migrations verified/applied')}catch(error){const code=/^[0-9A-Z]{5}$/.test(error?.code||'')?error.code:'unknown';console.error('PostgreSQL migration failed; SQLSTATE='+code+'; inspect permissions, connectivity and checksums');process.exitCode=1}finally{await pool.end()}
}

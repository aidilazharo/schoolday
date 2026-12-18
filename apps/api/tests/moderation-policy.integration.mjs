import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
import {checkModerationPrivileges,MODERATION_TABLES} from '../scripts/production-db.mjs';

test('disposable PostgreSQL preserves append-only moderation grants',async()=>{
 const cfg=databaseConfig(process.env,{allowLocalTest:true});
 assert.ok(process.env.SCHOOLDAY_DB_LOCAL_TEST==='yes'&&cfg?.ssl===false&&
   ['127.0.0.1','localhost'].includes(cfg.host)&&cfg.database==='schoolday_fixture_moderation',
   'Use a disposable loopback schoolday_fixture_moderation database with all migrations installed');
 const db=new pg.Client(cfg);
 const role='schoolday_mod_fixture_'+randomBytes(5).toString('hex');
 await db.connect();
 try{
  await db.query('BEGIN');
  await db.query('CREATE ROLE '+role+' NOLOGIN');
  for(const table of MODERATION_TABLES){
   await db.query('GRANT SELECT,INSERT ON public.'+table+' TO '+role);
   const {rows:[r]}=await db.query(`SELECT
      has_table_privilege($1,$2,'SELECT') AS reading,
      has_table_privilege($1,$2,'INSERT') AS appending,
      has_any_column_privilege($1,$2,'UPDATE,REFERENCES') AS rewriting,
      has_table_privilege($1,$2,'DELETE,TRUNCATE,TRIGGER') AS deleting`,[role,'public.'+table]);
   assert.deepEqual(r,{reading:true,appending:true,rewriting:false,deleting:false});
  }
  await checkModerationPrivileges(db,role);
  await db.query('GRANT UPDATE(outcome) ON public.institution_appeal_decisions TO '+role);
  await assert.rejects(checkModerationPrivileges(db,role),/Unsafe runtime privilege: institution_appeal_decisions write/);
  await db.query('REVOKE UPDATE(outcome) ON public.institution_appeal_decisions FROM '+role);
  await db.query('GRANT DELETE ON public.institution_message_reports TO '+role);
  await assert.rejects(checkModerationPrivileges(db,role),/Unsafe runtime privilege: institution_message_reports write/);
 }finally{
  await db.query('ROLLBACK').finally(()=>db.end());
 }
});

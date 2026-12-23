import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {roomModerationRoute} from '../src/room-moderation.mjs';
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
  const queue=async (name,status)=>{
   await db.query('SET LOCAL ROLE '+role);
   try{
    await assert.rejects(roomModerationRoute({
     path:'/v1/rooms/fixture/moderation/'+name,req:{method:'GET'},user:{id:'00000000-0000-4000-8000-000000000001'},
     pool:db,rate:async()=>{},one:async(pool,sql,args)=>(await pool.query(sql,args)).rows[0],
     fail:code=>{throw Object.assign(new Error('queue denied'),{code})}
    }),{code:status});
   }finally{await db.query('RESET ROLE')}
  };
  await db.query('GRANT SELECT ON institutions,institution_rooms,institution_room_members,institution_room_messages TO '+role);
  // With safe grants the non-member reaches the room authorization check.
  await queue('reports',404);
  await queue('appeals',404);
  await db.query('GRANT UPDATE(outcome) ON public.institution_appeal_decisions TO '+role);
  await assert.rejects(checkModerationPrivileges(db,role),/Unsafe runtime privilege: institution_appeal_decisions write/);
  await queue('appeals',503);
  await db.query('REVOKE UPDATE(outcome) ON public.institution_appeal_decisions FROM '+role);
  await db.query('GRANT DELETE ON public.institution_message_reports TO '+role);
  await queue('reports',503);
  await queue('appeals',503);
  await assert.rejects(checkModerationPrivileges(db,role),/Unsafe runtime privilege: institution_message_reports write/);
 }finally{
  await db.query('ROLLBACK').finally(()=>db.end());
 }
});

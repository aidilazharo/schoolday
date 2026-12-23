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
  await db.query('GRANT SELECT ON room_message_hides TO '+role);
  await exerciseModeration(db,role);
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

async function exerciseModeration(db,role){
 const message='00000000-0000-4000-8000-000000000002';
 await db.query(`INSERT INTO institutions(id,name,kind) VALUES ('fixture','Test','school');
   INSERT INTO institution_rooms(id,institution_id,name,kind) VALUES ('fixture','fixture','Test','class')`);
 for(const id of ['author','reporter','moderator','reviewer']){
  await db.query("INSERT INTO users(id,name,email,nric_digest,created) VALUES ($1,$1,$1||'@example.invalid',$1,1)",[id]);
  await db.query("INSERT INTO institution_room_members(room_id,user_id,role) VALUES ('fixture',$1,$2)",
   [id,id==='reporter'?'student':'administrator']);
 }
 await db.query("INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) VALUES ($1,'fixture','author','fixture text',1)",[message]);
 await db.query('SET LOCAL ROLE '+role);
 try{
  async function call(id,path,status,data){
   let response;
   const request=roomModerationRoute({
    path:'/v1/rooms/fixture/'+path,user:{id},req:{method:data?'POST':'GET'},pool:db,
    clock:()=>2,body:async()=>data,rate:async()=>{},
    one:async(pool,sql,args)=>(await pool.query(sql,args)).rows[0],
    send:(_,code,value)=>{assert.equal(code,status);response=value},
    fail:code=>{throw Object.assign(new Error('denied'),{code})}
   });
   if(status>=400)return assert.rejects(request,{code:status});
   assert.equal(await request,true);
   assert.ok(response);
   return response;
  }
  const submit='messages/'+message+'/report',reason={reason:'safety'};
  const queue='moderation/reports',own='moderation/my-reports',appeals='moderation/appeals';
  await call('author',submit,404,reason);
  await call('reporter',submit,201,reason);
  await call('reporter',submit,200,reason);
  await call('reporter',queue,404);
  assert.deepEqual(await call('author',queue,200),{reports:[]});
  assert.deepEqual(await call('author',own,200),{reports:[]});
  const {reports}=await call('moderator',queue,200);
  assert.equal(reports.length,1);
  const {id}=reports[0];
  assert.deepEqual(reports[0],{id,messageId:message,reason:'safety',text:'fixture text',created:2,outcome:null,decided:null});
  const decide=queue+'/'+id+'/decision',appeal=own+'/'+id+'/appeal',review=appeals+'/'+id+'/decision';
  const context={reason:'safety_context'},dismiss={outcome:'dismissed'},uphold={outcome:'upheld'};
  await call('reporter',appeal,404,context);
  await call('author',decide,404,dismiss);
  await call('moderator',decide,201,dismiss);
  await call('reviewer',decide,409,uphold);
  await call('author',appeal,404,context);
  await call('reporter',appeal,201,context);
  await call('reporter',appeal,409,context);
  for(const actor of ['author','moderator']){
   assert.deepEqual(await call(actor,appeals,200),{appeals:[]});
   await call(actor,review,404,uphold);
  }
  assert.equal((await call('reviewer',appeals,200)).appeals[0].reportId,id);
  await call('reviewer',review,201,uphold);
  await call('reviewer',review,409,dismiss);
  assert.deepEqual(await call('reporter',own,200),{reports:[
   {id,reason:'safety',created:2,outcome:'dismissed',appealed:true,appealOutcome:'upheld'}
  ]});
 }finally{await db.query('RESET ROLE')}
}

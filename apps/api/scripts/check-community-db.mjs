// Read-only diagnostics using the API runtime database identity, never a migration owner.
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
let pool;
let failed=false;
function report(label,scope='readiness'){console.log('SCHOOLDAY_CLOUD api '+scope+' '+label);failed=true}
try{
 const config=databaseConfig(process.env);
 if(!config)throw Error('Missing database configuration');
 pool=new pg.Pool({...config,max:1});
 const client=await pool.connect();
 try{
  await client.query('BEGIN READ ONLY');
  const migration=await client.query("SELECT EXISTS(SELECT 1 FROM public.schema_migrations WHERE id='005-community-groups.sql') AS installed");
  if(!migration.rows[0]?.installed)report('database-schema');
  else{
   console.log('Schoolday community DB: migration 005 installed');
   const required={institutions:['SELECT','INSERT'],institution_rooms:['SELECT','INSERT'],institution_room_members:['SELECT','INSERT'],institution_room_messages:['SELECT','INSERT'],community_admin_votes:['SELECT','INSERT','DELETE']};
   for(const [table,privileges] of Object.entries(required)){
    for(const privilege of privileges){
     const q=await client.query('SELECT has_table_privilege(current_user,$1,$2) AS allowed',['public.'+table,privilege]);
     if(q.rows[0]?.allowed!==true){console.log('Schoolday community DB: missing '+privilege+' on '+table);report('database-privilege')}
    }
   }
   for(const column of ['role','community_admin_retired']){
    const q=await client.query("SELECT has_column_privilege(current_user,'public.institution_room_members',$1,'UPDATE') AS allowed",[column]);
    if(q.rows[0]?.allowed!==true){console.log('Schoolday community DB: missing UPDATE on '+column);report('database-privilege')}
   }
   const seq=await client.query("SELECT COALESCE(has_sequence_privilege(current_user,pg_get_serial_sequence('public.institution_room_messages','seq'),'USAGE'),false) AS allowed");
   if(seq.rows[0]?.allowed!==true)report('database-privilege');
  }
  await client.query('ROLLBACK');
 } finally {client.release()}
}catch(error){
 report(error?.code==='42501'?'database-privilege':['42P01','42703'].includes(error?.code)?'database-schema':'database-connection');
}finally{await pool?.end().catch(()=>{});}
if(!failed)console.log('Schoolday community DB: read-only checks passed');
process.exitCode=failed?1:0;

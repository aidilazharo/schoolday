import {manifest,planHash,pendingMigrations} from '../scripts/production-db.mjs';

const unavailable=reason=>({status:503,body:{status:'not_ready',reason}});
export function createSchemaHealth(pool,{timeoutMs=4000,loadManifest=manifest}={}){
 // Migration files are immutable within a deployed process. Retry failed reads,
 // but avoid re-reading the entire SQL directory on each probe.
 let localManifest=null,active=null;
 function getManifest(){
   if(!localManifest)localManifest=Promise.resolve().then(()=>loadManifest()).catch(error=>{localManifest=null;throw error});
   return localManifest;
 }
 async function inspect(){
   try{
     const rows=await getManifest();
     const installed=(await pool.query('SELECT id,checksum FROM public.schema_migrations ORDER BY id')).rows;
     const pending=pendingMigrations(rows,installed);
     if(pending.length)return {status:503,body:{status:'not_ready',reason:'migration',pending:pending.map(r=>r.id)}};
     return {status:200,body:{status:'ready',schemaPlan:planHash(rows)}};
   }catch{return unavailable('schema')}
 }
 return async function schemaHealth(){
   if(!pool)return unavailable('database');
   // Single-flight, even after an HTTP deadline expires. Never queue more
   // ledger probes behind a stuck connection, and never cache PASS.
   if(!active)active=inspect().finally(()=>{active=null});
   let timer;
   try{
     return await Promise.race([active,new Promise(resolve=>{timer=setTimeout(()=>resolve(unavailable('timeout')),timeoutMs)})]);
   }finally{clearTimeout(timer)}
 };
}

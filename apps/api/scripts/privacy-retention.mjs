import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {databaseConfig} from '../src/database.mjs';

const tables=Object.freeze([['sessions','digest'],['challenges','id'],['limits','bucket']]);
const maximumBatch=10000;
const batchSize=1000;

// This job intentionally does not delete profile, messages, support, payments, moderation,
// backups or storage records. Delete only rows past an immutable server-side cutoff.
export async function expiredAuthRetention(db,{now=Date.now(),apply=false,batch=batchSize}={}){
 if(!Number.isSafeInteger(now)||now<=0||!Number.isSafeInteger(batch)||batch<1||batch>maximumBatch)throw Error('Invalid retention bounds');
 const result={mode:apply?'applied':'dry-run',cutoff:now};
 await db.query(apply?'BEGIN':'BEGIN READ ONLY');
 try{
  // Keep table order fixed, report aggregates only and avoid waiting on active transactions.
  for(const [table,key] of tables){
   const operation=apply
    ? `WITH expired AS (SELECT ${key} FROM ${table} WHERE expires<=$1 ORDER BY expires,${key} LIMIT $2 FOR UPDATE SKIP LOCKED), removed AS (DELETE FROM ${table} t USING expired e WHERE t.${key}=e.${key} AND t.expires<=$1 RETURNING 1) SELECT count(*) AS count FROM removed`
    : `SELECT count(*) AS count FROM (SELECT 1 FROM ${table} WHERE expires<=$1 ORDER BY expires,${key} LIMIT $2) expired`;
   result[table]=Number((await db.query(operation,[now,batch])).rows[0].count);
  }
  await db.query('COMMIT');
  return result;
 }catch(error){
  await db.query('ROLLBACK').catch(()=>{});
  throw error;
 }
}

async function main(){
 const args=process.argv.slice(2);
 if(args.length>1||(args.length===1&&args[0]!=='--apply'))throw Error('Invalid retention command');
 const apply=args[0]==='--apply';
 if(apply&&process.env.SCHOOLDAY_PRIVACY_RETENTION_APPROVED!=='yes')throw Error('Retention apply requires operator approval');
 const config=databaseConfig(process.env);
 if(!config)throw Error('Approved PostgreSQL connection is required');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool(config);
 try{
  const db=await pool.connect();
  try{console.log(JSON.stringify(await expiredAuthRetention(db,{apply})))}
  finally{db.release()}
 }finally{await pool.end()}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(()=>{
  // No raw SQL, rows, credentials, exception, or connection identifiers in diagnostics.
  console.error('Schoolday authentication retention did not complete. Verify operator approval, database connection and grants.');
  process.exitCode=1;
 });
}

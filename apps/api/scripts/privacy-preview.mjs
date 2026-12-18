// Operator-side inventory for a typed privacy request. No export, erasure or raw records.
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {databaseConfig} from '../src/database.mjs';
import {authenticatedPrivacyKind} from '../src/privacy-requests.mjs';

const referencePattern=/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/;
const inventory=Object.freeze([
 ['auth','sessions','user_id'],
 ['memberships','institution_room_members','user_id'],
 ['learning','learning_records','user_id'],
 ['awards','award_records','user_id'],
 ['privateMessages','messages','sender'],
 ['sharedRoomMessages','institution_room_messages','sender_id'],
 ['storageMetadata','storage_files','owner_id'],
 ['billing','production_payment_orders','user_id'],
 ['support','support_requests','user_id'],
 ['reports','institution_message_reports','reporter_id'],
 ['moderationActions','institution_moderator_decisions','moderator_id'],
 ['appealDecisions','institution_appeal_decisions','reviewer_id']
]);
export async function previewPrivacyRequest(db,reference) {
 if(typeof reference!=='string'||!referencePattern.test(reference))throw Error('Invalid privacy request reference');
 await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try {
  const row=(await db.query(
    "SELECT user_id,subject,details,status FROM public.support_requests WHERE id=$1 AND category='privacy'",[reference]
  )).rows[0];
  const kind=authenticatedPrivacyKind(row);
  if(!kind||!['submitted','in_review'].includes(row.status))throw Error('Open authenticated privacy request unavailable');
  const counts={};
  for(const [label,table,column] of inventory){
   const {rows}=await db.query(`SELECT COUNT(*) AS n FROM public.${table} WHERE ${column}=$1`,[row.user_id]);
   counts[label]=Number(rows[0].n);
  }
  await db.query('COMMIT');
  return {reference,kind,status:row.status,inventory:counts,complete:false};
 }catch(error){
  await db.query('ROLLBACK').catch(()=>{});
  throw error;
 }
}
async function main(){
 const [reference,...extra]=process.argv.slice(2);
 if(!referencePattern.test(reference??'')||extra.length)throw Error('Pass only a privacy request reference');
 const config=databaseConfig(process.env);
 if(!config)throw Error('Approved database connection required');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool(config);
 try{
  const db=await pool.connect();
  try{console.log(JSON.stringify(await previewPrivacyRequest(db,reference)))}
  finally{db.release()}
 }finally{await pool.end()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(()=>{
  console.error('Schoolday privacy preview did not complete. Verify the open request reference, schema and read-only access.');
  process.exitCode=1;
 });
}

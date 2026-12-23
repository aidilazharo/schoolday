// Operator-side inventory for a typed privacy request. No export, erasure or raw records.
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {databaseConfig} from '../src/database.mjs';
import {authenticatedPrivacyKind} from '../src/privacy-requests.mjs';

const referencePattern=/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/;
const inventory=Object.freeze([
 ['profile','users','id'],
 ['discoveryPreferences','connect_preferences','user_id'],
 ['leaderboardPreferences','leaderboard_members','user_id'],
 ['auth','sessions','user_id'],
 ['deviceSubscriptions','notification_devices','user_id'],
 ['notificationInbox','notifications','user_id'],
 ['familyLinks','family_links','requester_id','recipient_id'],
 ['friendLinks','connect_contacts','requester_id','recipient_id'],
 ['linkedConversations','conversations','creator','recipient'],
 ['profileAvatar','account_avatars','user_id'],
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
// Only named first-party fields are candidates. Never derive this list from
// inventory keys, which also cover shared records and sensitive systems.
function ownerManifest(counts){
 if(counts.profile!==1||![counts.discoveryPreferences,counts.leaderboardPreferences].every(n=>n===0||n===1)){
  throw Error('Owner scope unavailable');
 }
 return {
  reviewOnly:true,
  candidates:{
   profile:{rows:counts.profile,fields:['name','email','created']},
   discoveryPreferences:{rows:counts.discoveryPreferences,fields:['discoverable']},
   leaderboardPreferences:{rows:counts.leaderboardPreferences,fields:['enabled']}
  },
  exclusions:{
   credentials:'Authentication material and identity digests are never included',
   shared:'Relationships, messages and third-party records require separate review',
   provider:'Provider objects and payment records require separate review',
   other:'All unlisted data is excluded by default'
  }
 };
}

export async function previewPrivacyRequest(db,reference) {
 if(typeof reference!=='string'||!referencePattern.test(reference))throw Error('Invalid privacy request reference');
 await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try {
  const row=(await db.query(
    "SELECT user_id,subject,details,status FROM public.support_requests WHERE id=$1 AND category='privacy'",[reference]
  )).rows[0];
  const kind=authenticatedPrivacyKind(row);
  if(!row?.user_id||!kind||!['submitted','in_review'].includes(row.status))throw Error('Open authenticated privacy request unavailable');
  const counts={};
  for(const [label,table,...columns] of inventory){
   // Use only hard-coded schema columns. OR counts one relationship once
   // even if the account occupies more than one role on that row.
   const condition=columns.map(column=>column+'=$1').join(' OR ');
   const {rows}=await db.query(`SELECT COUNT(*) AS n FROM public.${table} WHERE ${condition}`,[row.user_id]);
   counts[label]=Number(rows[0].n);
  }
  const scope=kind==='export'?{exportManifest:ownerManifest(counts)}:{};
  await db.query('COMMIT');
  return {reference,kind,status:row.status,inventory:counts,...scope,complete:false};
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

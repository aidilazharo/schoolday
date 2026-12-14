import {leaderboardRoute} from './leaderboard.mjs';
import {activityBalance} from './activity-games.mjs';
const kinds=new Set(['credentials','portfolio','career']);
const statuses={credentials:new Set(['recorded']),portfolio:new Set(['planned','in_progress','completed']),career:new Set(['planned','applied','interview','offer','closed'])};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function validAward(input){
 const {id,kind,status}=input;
 if(typeof id!=='string'||!uuid.test(id)||!kinds.has(kind)||!statuses[kind].has(status))return null;
 const clean=(value,max,required=false)=>typeof value==='string'&&value.trim().length<=max&&(!required||value.trim().length>0)&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)?value.trim():null;
 const title=clean(input.title,160,true),organization=clean(input.organization,160),details=clean(input.details,2000);
 return title===null||organization===null||details===null?null:{id,kind,status,title,organization,details};
}
const present=r=>({id:r.id,kind:r.kind,title:r.title,organization:r.organization,details:r.details,status:r.status,created:Number(r.created),updated:Number(r.updated)});
export async function awardsRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,currentDigest,directory}){
 const root='/v1/auth/awards',id=user.id;
 if(path===root+'/leaderboard'||path.startsWith(root+'/leaderboard/'))return leaderboardRoute({path,req,res,user,pool,one,body,rate,send,fail,clock,currentDigest,directory});
 if(path===root+'/wallet'&&req.method==='GET'){
  await rate('awards:wallet:'+id,360);
  const installed=await one(pool,"SELECT to_regclass('tic_tac_toe_games') IS NOT NULL AS ready",[]);
  if(!installed?.ready)fail(503,'Activity points require database migration 006');
  const wallet=await transaction(async db=>{
   await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const balance=await activityBalance(db,id);
   const {rows}=await db.query(`SELECT * FROM (
    SELECT 'welcome' AS kind,'welcome' AS id,welcome_points AS delta,created FROM users WHERE id=$1 AND welcome_points>0
    UNION ALL SELECT 'quiz',slot::text,delta,created FROM startup_quiz_attempts WHERE user_id=$1
    UNION ALL SELECT 'game',id,CASE WHEN result='draw' THEN 0 WHEN (result='X' AND player_x=$1) OR (result='O' AND player_o=$1) THEN 1 ELSE -1 END,updated FROM tic_tac_toe_games WHERE result IS NOT NULL AND (player_x=$1 OR player_o=$1)
   ) history ORDER BY created DESC,kind,id LIMIT 100`,[id]);
   return {balance,history:rows.map(r=>({kind:r.kind,id:r.id,delta:Number(r.delta),created:Number(r.created)})),purchasedCreditsEnabled:false};
  });
  return send(res,200,wallet);
 }
 const installed=await one(pool,"SELECT to_regclass('award_records') IS NOT NULL AS ready",[]);
 if(!installed?.ready)fail(503,'Awards records require database migration 007');
 if(path===root+'/records'&&req.method==='GET'){
  await rate('awards:read:'+id,360);
  const {rows}=await pool.query('SELECT id,kind,title,organization,details,status,created,updated FROM award_records WHERE user_id=$1 ORDER BY updated DESC,id LIMIT 300',[id]);
  return send(res,200,{records:rows.map(present)});
 }
 if(req.method!=='POST'||![root+'/save',root+'/delete'].includes(path))fail(404,'Awards action unavailable');
 await rate('awards:write:'+id,120);
 const b=await body(req);
 if(path===root+'/delete'){
  if(typeof b.id!=='string'||!uuid.test(b.id))fail(400,'Invalid record');
  await pool.query('DELETE FROM award_records WHERE id=$1 AND user_id=$2',[b.id,id]);
  return send(res,200,{ok:true});
 }
 const record=validAward(b);if(!record)fail(400,'Enter a valid title, record type and status');
 const saved=await transaction(async db=>{
  // Serialize quota and record writes per owner; never accept owner IDs from clients.
  await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
  const old=await one(db,'SELECT id,kind FROM award_records WHERE id=$1 AND user_id=$2',[record.id,id]);
  if(old&&old.kind!==record.kind)fail(409,'Record type cannot change');
  if(!old){
   const count=await one(db,'SELECT count(*) AS n FROM award_records WHERE user_id=$1 AND kind=$2',[id,record.kind]);
   if(Number(count.n)>=100)fail(409,'Record limit reached (100 per section)');
  }
  const r=await one(db,`INSERT INTO award_records(id,user_id,kind,title,organization,details,status,created,updated)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)
   ON CONFLICT(id) DO UPDATE SET title=excluded.title,organization=excluded.organization,details=excluded.details,status=excluded.status,updated=excluded.updated
   WHERE award_records.user_id=excluded.user_id AND award_records.kind=excluded.kind
   RETURNING id,kind,title,organization,details,status,created,updated`,[record.id,id,record.kind,record.title,record.organization,record.details,record.status,clock()]);
  if(!r)fail(409,'Record unavailable');
  return present(r);
 });
 return send(res,200,{record:saved});
}

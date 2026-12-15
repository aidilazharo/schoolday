import {createHmac} from 'node:crypto';
const root='/v1/auth/awards/leaderboard';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const query=`WITH participants AS (
 SELECT u.id,u.welcome_points FROM users u
), quiz AS (
 SELECT q.user_id,sum(q.delta) AS points FROM startup_quiz_attempts q JOIN participants p ON p.id=q.user_id GROUP BY q.user_id
), game AS (
 SELECT player,sum(delta) AS points FROM (
 SELECT player_x AS player,CASE result WHEN 'X' THEN 1 WHEN 'O' THEN -1 ELSE 0 END AS delta FROM tic_tac_toe_games WHERE result IS NOT NULL
 UNION ALL SELECT player_o,CASE result WHEN 'O' THEN 1 WHEN 'X' THEN -1 ELSE 0 END FROM tic_tac_toe_games WHERE result IS NOT NULL
 ) g JOIN participants p ON p.id=g.player GROUP BY player
), ranked AS (
 SELECT p.id,p.welcome_points+COALESCE(q.points,0)+COALESCE(g.points,0) AS points
 FROM participants p LEFT JOIN quiz q ON q.user_id=p.id LEFT JOIN game g ON g.player=p.id
), selected AS (
 SELECT *,row_number() OVER(ORDER BY points DESC,id) AS rank FROM ranked
)
SELECT s.id,s.points,s.rank,u.name,u.email,to_jsonb(u)->>'primary_institution_id' AS primary_institution_id,m.enabled AS name_consent FROM selected s JOIN users u ON u.id=s.id LEFT JOIN leaderboard_members m ON m.user_id=s.id WHERE `;
 // Session-scoped opaque identifiers prevent public ranking entries exposing user IDs.
export function defaultNameAdults(env=process.env){
 const explicit=(env.SCHOOLDAY_PUBLIC_PROFILE_DEFAULT_VISIBLE_ADULT_EMAILS||'').split(',');
 // Enable the verified adult list as the default only after an operator confirms notice and free opt-out.
 const informed=env.SCHOOLDAY_PUBLIC_PROFILE_DEFAULT_NOTICE_CONFIRMED==='true'?(env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS||'').split(','):[];
 return new Set([...explicit,...informed].map(x=>x.trim().toLowerCase()).filter(Boolean));
}
export function nameVisible(consent,email,verifiedAdults,defaultAdults=new Set()){
 if(typeof email!=='string'||!verifiedAdults.has(email.toLowerCase()))return false;
 return consent===true||(consent==null&&defaultAdults.has(email.toLowerCase()));
}
export function rankingView(r,viewerId,sessionKey,verifiedAdults=new Set(),defaultAdults=new Set()){
 const visible=nameVisible(r.name_consent,r.email,verifiedAdults,defaultAdults)&&typeof r.name==='string';
 const hex=createHmac('sha256',sessionKey).update('schoolday-rank:'+r.id).digest('hex').slice(0,32);
 const id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 return {id,fullName:(visible||r.id===viewerId)&&typeof r.name==='string'?r.name.toUpperCase():r.id===viewerId?'You':'Member '+Number(r.rank),points:Number(r.points),rank:Number(r.rank),institutions:[],publicProfile:visible};
}
// Leaderboard identity is separate from access to the full public profile.
// A session-scoped non-identifying display name is always available; never infer
// permission to expose a child's legal name from registration or group membership.
export function rankingDisplay(view,row,viewerId){
 if(view.publicProfile||row.id===viewerId)return {...view,displayName:view.fullName};
 const alias='Learner '+view.id.slice(0,6).toUpperCase();
 return {...view,fullName:alias,displayName:alias};
}
// Resolve a visible chat message to its sender without exposing raw account IDs.
export async function roomSenderPublicProfile({pool,viewerId,roomId,messageId,sessionKey,verifiedAdults}){
 if(!uuid.test(messageId)||!sessionKey)return null;
 const {rows}=await pool.query(query+`EXISTS (
 SELECT 1 FROM institution_room_messages msg
 JOIN institution_rooms room ON room.id=msg.room_id
 JOIN institutions institution ON institution.id=room.institution_id
 JOIN institution_room_members viewer ON viewer.room_id=room.id
 WHERE msg.id=$3 AND msg.room_id=$2 AND msg.sender_id=s.id AND NOT msg.hidden
 AND viewer.user_id=$1 AND viewer.active AND room.active AND institution.active
 )`,[viewerId,roomId,messageId]);
 const row=rows[0];
 if(!row)return null;
 const profile=rankingView(row,viewerId,sessionKey,verifiedAdults,defaultNameAdults());
 // The authenticated viewer can already see the sender name on this message.
 // A room-scoped card must not disclose global rank, points or other profile fields
 // unless the sender separately qualifies for public-name visibility.
 if(profile.publicProfile)return profile;
 const showRoomName=row.name_consent!==false&&typeof row.name==='string'&&row.name.trim().length>0;
 return {fullName:showRoomName?row.name.toUpperCase():'Schoolday member',publicProfile:false};
}
export function rankingInstitution(view,row,viewerId,directory){
 const selected=(view.publicProfile||row.id===viewerId)&&row.primary_institution_id?directory?.institutions?.find(i=>i.id===row.primary_institution_id):null;
 return selected?{...view,primaryInstitution:{id:selected.id,name:selected.name}}:view;
}
export function primaryInstitutionSelection(value,directory){if(value===null||value==='')return null;if(typeof value!=='string'||value.length>100||!directory?.institutions?.some(i=>i.id===value))return undefined;return value;}
export async function leaderboardRoute({path,req,res,user,pool,one,body,rate,send,fail,clock,currentDigest,directory}){
 const id=user.id;
 const verifiedAdults=new Set((process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean));
 const defaultAdults=defaultNameAdults();
 const eligible=typeof user.email==='string'&&verifiedAdults.has(user.email.toLowerCase());
 if(typeof currentDigest!=='string'||!currentDigest)fail(503,'Rankings unavailable');
 const top=async()=>{const {rows}=await pool.query(query+'s.rank<=10 ORDER BY s.rank');return rows.map(r=>{const view=rankingView(r,id,currentDigest,verifiedAdults,defaultAdults);return rankingDisplay(rankingInstitution(view,r,id,directory),r,id);});};
 const ready=await one(pool,"SELECT to_regclass('leaderboard_members') IS NOT NULL AS ready",[]);
 if(!ready?.ready)fail(503,'Rankings require database migration 010');
 if(path===root&&req.method==='GET'){
  await rate('rank:read:'+id,120);
  const consent=eligible?await one(pool,'SELECT enabled FROM leaderboard_members WHERE user_id=$1',[id]):null;
  return send(res,200,{leaders:await top(),enabled:true,automatic:true,publicProfileEligible:eligible,publicProfileEnabled:nameVisible(consent?.enabled,user.email,verifiedAdults,defaultAdults)});
 }
 if(path===root+'/visibility'&&req.method==='POST'){
  await rate('rank:visibility:'+id,20);
  const b=await body(req);
  if(typeof b?.enabled!=='boolean')fail(400,'Choose whether to share your profile');
  if(b.enabled&&!eligible)fail(403,'Public names require independently verified adult eligibility.');
  if(b.enabled&&b.confirmPublicName!==true)fail(400,'Explicit public name consent required');
  await pool.query('INSERT INTO leaderboard_members(user_id,enabled,updated) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled,updated=excluded.updated',[id,b.enabled,clock()]);
  return send(res,200,{enabled:true,automatic:true,publicProfileEnabled:b.enabled});
 }
 if(path===root+'/primary-institution'){
  if(req.method==='GET'){
   await rate('rank:institution-read:'+id,120);
   const row=await one(pool,"SELECT to_jsonb(u)->>'primary_institution_id' AS selected FROM users u WHERE u.id=$1",[id]);
   const school=directory?.institutions?.find(i=>i.id===row?.selected);
   return send(res,200,{primaryInstitution:school?{id:school.id,name:school.name}:null});
  }
  if(req.method==='POST'){
   await rate('rank:institution-write:'+id,20);
   const b=await body(req),selected=primaryInstitutionSelection(b?.primaryInstitutionId,directory);
   if(selected===undefined)fail(400,'Choose a valid institution.');
   const installed=await one(pool,"SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='primary_institution_id') AS ready",[]);
   if(!installed?.ready)fail(503,'Primary institution requires migration 025.');
   await pool.query('UPDATE users SET primary_institution_id=$1 WHERE id=$2',[selected,id]);
   const school=directory?.institutions?.find(i=>i.id===selected);
   return send(res,200,{primaryInstitution:school?{id:school.id,name:school.name}:null});
  }
  fail(405,'Method not allowed');
 }
 const prefix=root+'/profile/';
 if(req.method==='GET'&&path.startsWith(prefix)){
  await rate('rank:profile:'+id,120);
  const target=path.slice(prefix.length);
  if(!uuid.test(target))fail(404,'Profile unavailable');
  const profile=(await top()).find(r=>r.id===target);
  if(!profile)fail(404,'Profile unavailable');
  return send(res,200,{profile});
 }
 fail(404,'Ranking action unavailable');
}

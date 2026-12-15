import {randomUUID} from 'node:crypto';
import {messageActionsReady,visibleToMember} from './room-message-actions.mjs';
import {contactTransition} from './connect.mjs';
import {friendPolicy,friendPairAllowed} from './friend-policy.mjs';
const DAY=86400000;
export const friendState=(row,uid,now)=>!row?'none':row.status==='pending'?(Number(row.created)<=now-30*DAY?'unavailable':row.requester_id===uid?'outgoing':'incoming'):row.status==='accepted'?'accepted':'unavailable';
export const verifiedFriendEmails=(env=process.env)=>new Set((env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean));
export const acceptedFriendSql="SELECT f.id,a.email AS a_email,b.email AS b_email FROM connect_contacts f JOIN users a ON a.id=$1 JOIN users b ON b.id=$2 WHERE f.status='accepted' AND ((f.requester_id=$1 AND f.recipient_id=$2) OR (f.requester_id=$2 AND f.recipient_id=$1)) FOR SHARE OF f";
// Transactional callers hold a shared row lock until their message/invitation commits.
export async function acceptedFriend(db,one,a,b,policy=friendPolicy()){if(!b)return false;const row=await one(db,acceptedFriendSql,[a,b]);return !!row?.id&&await friendPairAllowed(db,one,{id:a,email:row.a_email},{id:b,email:row.b_email},policy)}
export async function roomFriendRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,messagingEnabled}){
 const match=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/messages\/([0-9a-f-]{36})\/friend$/.exec(path);
 if(!match)return false;
 const [,room,message]=match,uid=user.id,now=clock(),policy=friendPolicy();
 if(!['GET','POST'].includes(req.method))fail(405,'Method not allowed');
 if(!(await one(pool,"SELECT to_regclass('public.connect_contacts') IS NOT NULL AS ready",[]))?.ready)fail(503,'Friends require migration 021');
 await rate('room-friend:'+uid,req.method==='GET'?180:30);
 const actionsReady=await messageActionsReady(pool);
 const target=async db=>one(db,`SELECT u.id,u.email FROM institution_room_messages x JOIN institution_rooms r ON r.id=x.room_id AND r.active JOIN institutions i ON i.id=r.institution_id AND i.active JOIN institution_room_members viewer ON viewer.room_id=x.room_id AND viewer.user_id=$1 AND viewer.active JOIN institution_room_members sender ON sender.room_id=x.room_id AND sender.user_id=x.sender_id AND sender.active JOIN users u ON u.id=x.sender_id WHERE x.room_id=$2 AND x.id=$3 AND NOT x.hidden${actionsReady?visibleToMember:''}`,[uid,room,message]);
 const allowed=(db,p)=>friendPairAllowed(db,one,user,p,policy);
 const contact=(db,peer,lock=false)=>one(db,'SELECT * FROM connect_contacts WHERE (requester_id=$1 AND recipient_id=$2) OR (requester_id=$2 AND recipient_id=$1)'+(lock?' FOR UPDATE':''),[uid,peer]);
 if(req.method==='GET'){
  const p=await target(pool);if(!p)fail(404,'Profile unavailable');
  send(res,200,{state:await allowed(pool,p)?friendState(await contact(pool,p.id),uid,now):'unavailable',chatEnabled:messagingEnabled});return true;
 }
 const b=await body(req);
 const result=await transaction(async db=>{
  const p=await target(db);if(!p||p.id===uid)fail(404,'Profile unavailable');
  if(!['block','remove','decline','report'].includes(b.action)&&!await allowed(db,p))fail(403,'Friend requests are unavailable for this account');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['contact:'+ [uid,p.id].sort().join(':')]);
  const row=await contact(db,p.id,true),state=friendState(row,uid,now);
  if(b.action==='report'){
   await rate('friend:report:'+uid,5,DAY);
   await db.query("INSERT INTO support_requests(id,user_id,category,subject,details,created) VALUES($1,$2,'safety','Friend safety report',$3,$4)",[randomUUID(),uid,'Reported room message '+message+' in '+room,now]);
   return {state:await allowed(db,p)?state:'unavailable',chatEnabled:messagingEnabled,reported:true};
  }
  if(b.action==='block'&&!row){await db.query("INSERT INTO connect_contacts(id,requester_id,recipient_id,status,created) VALUES($1,$2,$3,'blocked',$4)",[randomUUID(),uid,p.id,now]);return {state:'unavailable',chatEnabled:false};}
  if(b.action==='add'){
   await rate('friend:add:'+uid,10,DAY);
   if(state!=='none')fail(409,'Friend request unavailable');
   const cap=await one(db,'SELECT count(*)::int n FROM connect_contacts WHERE requester_id=$1 OR recipient_id=$1',[uid]);
   if(cap.n>=200)fail(409,'Friend limit reached');
   await db.query("INSERT INTO connect_contacts(id,requester_id,recipient_id,status,created) VALUES($1,$2,$3,'pending',$4)",[randomUUID(),uid,p.id,now]);
   return {state:'outgoing',chatEnabled:messagingEnabled};
  }
  if(b.action==='chat'){
   if(state!=='accepted'||!messagingEnabled)fail(403,'An accepted friend is required');
   const id=randomUUID();
   await db.query('INSERT INTO conversations(id,creator,target_email,created) VALUES($1,$2,$3,$4)',[id,uid,p.email,now]);
   return {state,chatEnabled:true,conversationId:id};
  }
  if(!row||(state==='unavailable'&&b.action!=='block'&&b.action!=='remove'))fail(409,'Friend action unavailable');
  const next=contactTransition(row.status,row.requester_id===uid,b.action);
  if(!next)fail(409,'Friend action unavailable');
  await db.query('UPDATE connect_contacts SET status=$2 WHERE id=$1',[row.id,next]);
  return {state:next==='accepted'?'accepted':'unavailable',chatEnabled:messagingEnabled};
 });
 send(res,200,result);return true;
}

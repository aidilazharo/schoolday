import {createHmac} from 'node:crypto';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function turnConfig(env=process.env){
 if(env.SCHOOLDAY_CALLS_ENABLED!=='true')return null;
 const secret=env.SCHOOLDAY_TURN_SECRET;
 const stun=env.SCHOOLDAY_STUN_URL||'stun:turn.schoolday.my:3478';
 const turn=env.SCHOOLDAY_TURN_URL||'turn:turn.schoolday.my:3478';
 const ttl=Number(env.SCHOOLDAY_TURN_CREDENTIAL_TTL||3600);
 if(typeof secret!=='string'||secret.length<32||!/^stun:turn\.schoolday\.my(?::[0-9]{1,5})?$/.test(stun)||!/^turns?:turn\.schoolday\.my(?::[0-9]{1,5})?(?:\?transport=(?:udp|tcp))?$/.test(turn)||!Number.isInteger(ttl)||ttl<300||ttl>3600)return null;
 return {secret,stun,turn,ttl};
}
export function turnCredentials(config,id,now){
 const expires=Math.floor(now/1000)+config.ttl;
 const username=expires+':'+id;
 const credential=createHmac('sha1',config.secret).update(username).digest('base64');
 return {expiresAt:expires*1000,iceServers:[{urls:config.stun},{urls:config.turn,username,credential}]};
}
const sdp=v=>typeof v==='string'&&v.startsWith('v=0')&&Buffer.byteLength(v)<=16000;
const contactsSql=" FROM connect_contacts c JOIN users u ON u.id=CASE WHEN c.requester_id=$1 THEN c.recipient_id ELSE c.requester_id END JOIN institution_room_members m ON m.user_id=u.id AND m.room_id=$2 AND m.active WHERE c.status='accepted' AND (c.requester_id=$1 OR c.recipient_id=$1) AND lower(u.email)=ANY($3::text[])";
const eligibleSql=" JOIN connect_contacts c ON c.id=x.contact_id AND c.status='accepted' AND ((c.requester_id=x.caller_id AND c.recipient_id=x.callee_id) OR (c.recipient_id=x.caller_id AND c.requester_id=x.callee_id)) JOIN users a ON a.id=x.caller_id JOIN users b ON b.id=x.callee_id JOIN institution_room_members ma ON ma.room_id=x.room_id AND ma.user_id=a.id AND ma.active JOIN institution_room_members mb ON mb.room_id=x.room_id AND mb.user_id=b.id AND mb.active JOIN institution_rooms r ON r.id=x.room_id AND r.active JOIN institutions i ON i.id=r.institution_id AND i.active";
export async function roomCallRoute({req,res,path,user,pool,transaction,rate,one,send,fail,body,clock,currentDigest,env=process.env}){
 const match=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/calls$/.exec(path);
 if(!match)return false;
 const room=match[1],uid=user.id,now=clock(),config=turnConfig(env);
 if(!config)fail(503,'Calling is disabled or TURN is not configured');
 const verified=[...new Set((env.SCHOOLDAY_CALL_PILOT_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean))];
 if(!verified.includes(user.email.toLowerCase()))fail(403,'Calling is limited to independently verified adult pilot accounts');
 const ready=await one(pool,"SELECT to_regclass('public.room_call_sessions') IS NOT NULL AS ready",[]);
 if(!ready?.ready)fail(503,'Calling requires migration 027');
 if(!await one(pool,"SELECT 1 FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id AND r.active JOIN institutions i ON i.id=r.institution_id AND i.active WHERE m.user_id=$1 AND m.room_id=$2 AND m.active",[uid,room]))fail(404,'Group unavailable');
 if(req.method==='GET'){
  await rate('calls:read:'+uid,1800);
  const contacts=(await pool.query("SELECT c.id,u.name"+contactsSql+" ORDER BY u.name LIMIT 100",[uid,room,verified])).rows;
  const rows=(await pool.query("SELECT x.id,x.contact_id,x.caller_id,x.video,x.status,x.expires,x.caller_session,x.callee_session,CASE WHEN x.caller_id=$1 AND x.caller_session=$5 THEN x.answer WHEN x.callee_id=$1 AND x.callee_session=$5 THEN x.offer ELSE NULL END AS description,CASE WHEN x.caller_id=$1 THEN b.name ELSE a.name END AS name FROM room_call_sessions x"+eligibleSql+" WHERE x.room_id=$2 AND (x.caller_id=$1 OR x.callee_id=$1) AND x.expires>$3 AND lower(a.email)=ANY($4::text[]) AND lower(b.email)=ANY($4::text[]) ORDER BY x.expires DESC LIMIT 20",[uid,room,now,verified,currentDigest])).rows;
  send(res,200,{contacts,calls:rows.map(x=>({id:x.id,contactId:x.contact_id,outgoing:x.caller_id===uid,video:x.video,status:x.status,expiresAt:Number(x.expires),name:x.name,owned:x.caller_id===uid?x.caller_session===currentDigest:x.callee_session===currentDigest,description:x.description}))});return true;
 }
 if(req.method!=='POST')fail(405,'Method not allowed');
 const b=await body(req);await rate('calls:write:'+uid,120);
 if(b.action==='ice'){
  if(!await one(pool,"SELECT 1"+contactsSql+" LIMIT 1",[uid,room,verified]))fail(403,'An accepted eligible contact in this group is required');
  send(res,200,turnCredentials(config,uid,now));return true;
 }
 if(typeof b.id!=='string'||!uuid.test(b.id))fail(400,'Invalid call ID');
 await transaction(async db=>{
  await db.query("DELETE FROM room_call_sessions WHERE expires<=$1",[now]);
  if(b.action==='start'){
   if(typeof b.contactId!=='string'||!uuid.test(b.contactId)||typeof b.video!=='boolean'||!sdp(b.offer))fail(400,'Invalid call offer');
   const peer=await one(db,"SELECT u.id"+contactsSql+" AND c.id=$4",[uid,room,verified,b.contactId]);
   if(!peer)fail(404,'Contact unavailable');
   for(const id of [uid,peer.id].sort())await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",['schoolday-call:'+id]);
   if(await one(db,"SELECT 1 FROM room_call_sessions WHERE expires>$1 AND (caller_id IN ($2,$3) OR callee_id IN ($2,$3)) LIMIT 1",[now,uid,peer.id]))fail(409,'A call is already active');
   await db.query("INSERT INTO room_call_sessions(id,room_id,contact_id,caller_id,callee_id,caller_session,video,status,offer,expires) VALUES($1,$2,$3,$4,$5,$6,$7,'ringing',$8,$9)",[b.id,room,b.contactId,uid,peer.id,currentDigest,b.video,b.offer,now+90000]);
   return;
  }
  const row=await one(db,"SELECT x.* FROM room_call_sessions x"+eligibleSql+" WHERE x.id=$1 AND x.room_id=$2 AND (x.caller_id=$3 OR x.callee_id=$3) AND x.expires>$4 AND lower(a.email)=ANY($5::text[]) AND lower(b.email)=ANY($5::text[]) FOR UPDATE OF x",[b.id,room,uid,now,verified]);
  if(!row)fail(404,'Call unavailable');
  if(b.action==='accept'&&row.callee_id===uid&&row.status==='ringing'){
   await db.query("UPDATE room_call_sessions SET status='accepted',callee_session=$2,expires=$3 WHERE id=$1",[b.id,currentDigest,now+30*60000]);return;
  }
  const owner=row.caller_id===uid?row.caller_session===currentDigest:row.callee_session===currentDigest;
  if(b.action==='answer'&&owner&&row.callee_id===uid&&row.status==='accepted'&&row.answer===null&&sdp(b.answer)){
   await db.query("UPDATE room_call_sessions SET answer=$2 WHERE id=$1",[b.id,b.answer]);return;
  }
  if(b.action==='end'&&(owner||(row.callee_id===uid&&row.status==='ringing'))){
   await db.query("DELETE FROM room_call_sessions WHERE id=$1",[b.id]);return;
  }
  fail(409,'Call action unavailable');
 });
 send(res,200,{ok:true});return true;
}

import {enqueueMessage} from './notifications.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const access=' FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.user_id=$1 AND r.id=$2 AND m.active AND r.active AND i.active';
export function normalizePoll(b,now){
 const question=typeof b?.question==='string'?b.question.trim():'';
 const options=Array.isArray(b?.options)&&b.options.every(x=>typeof x==='string')?b.options.map(x=>x.trim()):[];
 const ends=b?.ends??null;
 if(!uuid.test(b?.id||'')||!question||question.length>200||options.length<2||options.length>12||options.some(x=>!x||x.length>100)||new Set(options.map(x=>x.toLowerCase())).size!==options.length||typeof b.multiple!=='boolean'||(ends!==null&&(!Number.isSafeInteger(ends)||ends<=now||ends>now+366*86400000)))return null;
 return {id:b.id,question,options,multiple:b.multiple,ends};
}
export function validChoices(choices,p){
 return Array.isArray(choices)&&choices.length<=(p.multiple?p.options.length:1)&&new Set(choices).size===choices.length&&choices.every(x=>Number.isInteger(x)&&x>=0&&x<p.options.length);
}
export async function roomPollRoute({req,res,path,user,pool,transaction,rate,one,send,fail,body,clock}){
 const match=/^\/v1\/rooms\/([A-Za-z0-9_-]{1,100})\/polls(?:\/([a-f0-9-]{36})\/vote)?$/.exec(path);
 if(!match)return false;
 const room=match[1],id=match[2],now=clock(),uid=user.id;
 if(!(await one(pool,"SELECT to_regclass('public.room_polls') IS NOT NULL AND to_regclass('public.room_poll_votes') IS NOT NULL AS ready",[]))?.ready)fail(503,'Polls require migration 018');
 const member=await one(pool,'SELECT m.can_post'+access,[uid,room]);if(!member)fail(404,'Room unavailable');
 if(req.method==='GET'&&!id){
  await rate('poll:read:'+uid,1000);
  const {rows}=await pool.query(`SELECT p.*,COALESCE(v.counts,'{}'::jsonb) AS counts,COALESCE(v.mine,'[]'::jsonb) AS mine
 FROM room_polls p JOIN institution_room_messages x ON x.id=p.message_id
 JOIN institution_room_members m ON m.room_id=x.room_id AND m.user_id=$1 AND m.active JOIN institution_rooms r ON r.id=x.room_id AND r.active JOIN institutions i ON i.id=r.institution_id AND i.active
 LEFT JOIN LATERAL (SELECT jsonb_object_agg(choice,n) AS counts,COALESCE(jsonb_agg(choice) FILTER(WHERE mine),'[]'::jsonb) AS mine FROM
 (SELECT v.choice,count(*)::int n,bool_or(v.user_id=$1) mine FROM room_poll_votes v JOIN institution_room_members active_member ON active_member.room_id=x.room_id AND active_member.user_id=v.user_id AND active_member.active WHERE v.message_id=p.message_id GROUP BY v.choice) a) v ON true
 WHERE x.room_id=$2 AND NOT x.hidden ORDER BY x.seq DESC LIMIT 100`,[uid,room]);
  send(res,200,{polls:rows.map(p=>({id:p.message_id,question:p.question,options:p.options,multiple:p.multiple,ends:p.ends===null?null:Number(p.ends),closed:p.ends!==null&&Number(p.ends)<=now,counts:p.options.map((_,n)=>Number(p.counts[n]||0)),selected:p.mine}))});return true;
 }
 if(req.method!=='POST')fail(405,'Poll action unavailable');
 if(!member.can_post)fail(403,'Read-only room');
 await rate('poll:write:'+uid,120);
 const b=await body(req);
 await transaction(async db=>{
  if(!(await one(db,'SELECT m.can_post'+access,[uid,room]))?.can_post)fail(403,'Room unavailable');
  if(id){
   if(!uuid.test(id))fail(404,'Poll unavailable');
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['poll:'+id]);
   const p=await one(db,'SELECT p.* FROM room_polls p JOIN institution_room_messages x ON x.id=p.message_id WHERE p.message_id=$1 AND x.room_id=$2 AND NOT x.hidden',[id,room]);
   if(!p)fail(404,'Poll unavailable');if(p.ends!==null&&Number(p.ends)<=clock())fail(409,'Poll closed');
   if(!validChoices(b.choices,p))fail(400,'Invalid vote');
   await db.query('DELETE FROM room_poll_votes WHERE message_id=$1 AND user_id=$2',[id,uid]);
   for(const choice of b.choices)await db.query('INSERT INTO room_poll_votes(message_id,user_id,choice) VALUES($1,$2,$3)',[id,uid,choice]);
  }else{
   const p=normalizePoll(b,now);if(!p)fail(400,'Invalid poll');
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['poll:'+p.id]);
   const old=await one(db,'SELECT x.room_id,x.sender_id,p.question,p.options,p.multiple,p.ends FROM institution_room_messages x LEFT JOIN room_polls p ON p.message_id=x.id WHERE x.id=$1',[p.id]);
   if(old){if(old.room_id!==room||old.sender_id!==uid||old.question!==p.question||JSON.stringify(old.options)!==JSON.stringify(p.options)||old.multiple!==p.multiple||(old.ends===null?null:Number(old.ends))!==p.ends)fail(409,'Poll ID conflict');return;}
   const inserted=await db.query('INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) SELECT $1,$2,$3,$4,$5 FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.room_id=$2 AND m.user_id=$3 AND m.active AND m.can_post AND r.active AND i.active ON CONFLICT(id) DO NOTHING',[p.id,room,uid,'Poll: '+p.question,now]);
   if(!inserted.rowCount)fail(409,'Room unavailable');
   await db.query('INSERT INTO room_polls(message_id,question,options,multiple,ends) VALUES($1,$2,$3::jsonb,$4,$5)',[p.id,p.question,JSON.stringify(p.options),p.multiple,p.ends]);
   await enqueueMessage(db,'group',p.id,uid,room,now);
  }
 });
 send(res,200,{ok:true});return true;
}

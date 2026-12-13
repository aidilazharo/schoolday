// Open, institution-scoped community sub-groups only. No academic enrollment or private cohort inference.
import {randomUUID} from 'node:crypto';
const kinds=new Set(['class','course','club','research','support']);
export function subgroupInput(b){
 const name=typeof b?.name==='string'?b.name.trim():'';
 return name.length>=2&&name.length<=100&&!/[\p{Cc}\p{Cf}]/u.test(name)&&kinds.has(b.kind)?{name,kind:b.kind}:null;
}
export async function subgroupRoute({req,res,path,user,pool,transaction,rate,one,send,fail,body,clock}){
 const match=/^\/v1\/rooms\/(community-[a-f0-9]{64})\/subgroups$/.exec(path);
 if(!match)return false;
 const parent=match[1],uid=user.id;
 const member=async db=>one(db,"SELECT m.role,r.institution_id FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.room_id=$1 AND m.user_id=$2 AND m.active AND r.active AND r.community_group AND i.active",[parent,uid]);
 const me=await member(pool);if(!me)fail(404,'Group unavailable');
 await rate('subgroups:'+uid,120);
 if(req.method==='GET'){
  const {rows}=await pool.query("SELECT r.id,r.name,r.kind,COALESCE(m.active,false) AS joined FROM institution_rooms r JOIN institutions i ON i.id=r.institution_id AND i.active LEFT JOIN institution_room_members m ON m.room_id=r.id AND m.user_id=$2 WHERE r.institution_id=$1 AND r.active AND NOT r.community_group AND r.id LIKE 'subgroup-%' ORDER BY r.name,r.id LIMIT 200",[me.institution_id,uid]);
  send(res,200,{groups:rows,canCreate:me.role==='administrator'});return true;
 }
 if(req.method!=='POST')fail(405,'Method not allowed');
 const b=await body(req);
 const result=await transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[parent]);
  const m=await member(db);if(!m)fail(404,'Group unavailable');
  if(b.action==='create'){
   if(m.role!=='administrator')fail(403,'Institution group administrator required');
   const value=subgroupInput(b);if(!value)fail(400,'Enter a valid name and category');
   const count=await one(db,"SELECT count(*)::int AS n FROM institution_rooms WHERE institution_id=$1 AND id LIKE 'subgroup-%' AND active",[m.institution_id]);
   if(count.n>=200)fail(409,'Sub-group limit reached');
   const existing=await one(db,"SELECT id FROM institution_rooms WHERE institution_id=$1 AND id LIKE 'subgroup-%' AND active AND lower(name)=lower($2) AND kind=$3",[m.institution_id,value.name,value.kind]);
   if(existing)fail(409,'A sub-group with this name already exists');
   const id='subgroup-'+randomUUID();
   await db.query('INSERT INTO institution_rooms(id,institution_id,name,kind,community_group) VALUES($1,$2,$3,$4,false)',[id,m.institution_id,value.name,value.kind]);
   await db.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post,community_joined) VALUES($1,$2,'administrator',true,$3)",[id,uid,clock()]);
   return {roomId:id};
  }
  if(b.action==='join'){
   if(typeof b.id!=='string'||!/^subgroup-[a-f0-9-]{36}$/.test(b.id))fail(400,'Invalid sub-group');
   const group=await one(db,"SELECT id FROM institution_rooms WHERE id=$1 AND institution_id=$2 AND active AND NOT community_group",[b.id,m.institution_id]);if(!group)fail(404,'Sub-group unavailable');
   const old=await one(db,'SELECT active FROM institution_room_members WHERE room_id=$1 AND user_id=$2',[b.id,uid]);
   if(old&&!old.active)fail(403,'Membership unavailable');
   if(!old)await db.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post,community_joined) VALUES($1,$2,'member',true,$3) ON CONFLICT DO NOTHING",[b.id,uid,clock()]);
   return {roomId:b.id};
  }
  fail(400,'Invalid sub-group action');
 });
 send(res,200,result);return true;
}

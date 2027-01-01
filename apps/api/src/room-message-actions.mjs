export const reactionEmojis=Object.freeze(["👍","❤️","😂","😮","😢","🙏","🔥","🎉","😍","👏","😡","💯"]);
export async function messageActionsReady(db){
 const {rows:[r]}=await db.query("SELECT to_regclass('public.room_message_reactions') IS NOT NULL AND to_regclass('public.room_message_hides') IS NOT NULL AS ready");
 return r?.ready===true;
}
export const visibleToMember=" AND NOT EXISTS(SELECT 1 FROM room_message_hides h WHERE h.message_id=x.id AND h.user_id=$1)";
export const reactionSelect=",COALESCE((SELECT json_agg(json_build_object('emoji',z.emoji,'count',z.total,'mine',z.mine) ORDER BY z.emoji) FROM (SELECT t.emoji,count(*)::int AS total,bool_or(t.user_id=$1) AS mine FROM room_message_reactions t JOIN institution_room_members rm ON rm.room_id=x.room_id AND rm.user_id=t.user_id AND rm.active WHERE t.message_id=x.id GROUP BY t.emoji) z),'[]'::json) AS reactions";
export async function messageActionRoute({path,req,res,user,pool,transaction,rate,one,send,fail,body}){
 const match=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/messages\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/actions$/.exec(path);
 if(!match)return false;
 if(req.method!=='POST')fail(405,'Method not allowed');
 if(!await messageActionsReady(pool))fail(503,'Message actions require migration 026');
 const [,room,id]=match,uid=user.id,b=await body(req);
 if(!['react','deleteForMe','deleteForEveryone'].includes(b.action)||b.action==='react'&&b.emoji!==null&&!reactionEmojis.includes(b.emoji))fail(400,'Invalid message action');
 await rate('rooms:actions:'+uid,300);
 await transaction(async db=>{
  const row=await one(db,'SELECT x.sender_id,x.hidden,m.can_post FROM institution_room_messages x JOIN institution_rooms r ON r.id=x.room_id JOIN institutions i ON i.id=r.institution_id JOIN institution_room_members m ON m.room_id=r.id AND m.user_id=$1 WHERE x.id=$2 AND r.id=$3 AND m.active AND r.active AND i.active FOR UPDATE OF x FOR SHARE OF m',[uid,id,room]);
  if(!row)fail(404,'Message unavailable');
  if(b.action==='deleteForEveryone'){
   if(row.sender_id!==uid)fail(403,'Only the sender may delete this message for everyone');
   if(!row.hidden)await db.query('UPDATE institution_room_messages SET hidden=true WHERE id=$1 AND sender_id=$2',[id,uid]);
   await db.query('DELETE FROM room_message_reactions WHERE message_id=$1',[id]);
   return;
  }
  if(row.hidden)fail(404,'Message unavailable');
  if(b.action==='deleteForMe'){
   await db.query('INSERT INTO room_message_hides(message_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,uid]);
   return;
  }
  if(!row.can_post)fail(403,'This room is read-only for your account');
  if(await one(db,'SELECT 1 FROM room_message_hides WHERE message_id=$1 AND user_id=$2',[id,uid]))fail(404,'Message unavailable');
  if(b.emoji===null)await db.query('DELETE FROM room_message_reactions WHERE message_id=$1 AND user_id=$2',[id,uid]);
  else await db.query('INSERT INTO room_message_reactions(message_id,user_id,emoji) VALUES($1,$2,$3) ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=excluded.emoji',[id,uid,b.emoji]);
 });
 send(res,200,{ok:true});return true;
}

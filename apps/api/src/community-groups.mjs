import {createHash} from 'node:crypto';
export const communityRoomId=id=>'community-'+createHash('sha256').update(id).digest('hex');
export async function communityRoute({req,res,path,u,pool,transaction,rate,one,send,fail,body,clock,directory,stage=()=>{}}){
 const joining=path==='/v1/rooms/community/join';
 const match=/^\/v1\/rooms\/(community-[a-f0-9]{64})\/community$/.exec(path);
 if(!joining&&!match)return false;
 // A queued browser request can outlive a cookie change in another tab.
 // Keep older/natively authenticated clients compatible when no guard is sent.
 const expectedAccount=req.headers?.['x-schoolday-expected-account'];
 if(joining&&expectedAccount!==undefined&&expectedAccount!==u.id)fail(409,'Account changed; reopen Schoolday and try again.');
 stage('migration-check');
 const installed=await one(pool,'SELECT id FROM schema_migrations WHERE id=$1',['005-community-groups.sql']);
 if(!installed)fail(503,'Group joining unavailable: database migration 005 has not been applied.');
 stage('rate-limit');
 await rate('community:'+u.id,120);
 if(joining){
   if(req.method!=='POST')fail(405,'Method not allowed');
   stage('request-body');
   const b=await body(req);
   const item=directory?.institutions.find(x=>x.id===b.institutionId);
   if(!item)fail(404,'Institution not found');
   const id=communityRoomId(item.id);
   let role;
   stage('transaction-connect');
   try {role=await transaction(async db=>{
     stage('transaction-timeouts');
     await db.query("SET LOCAL lock_timeout = '1500ms'");
     await db.query("SET LOCAL statement_timeout = '2500ms'");
     stage('group-lock');
     await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
     stage('institution-upsert');
     await db.query('INSERT INTO institutions(id,name,kind) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',[item.id,item.name,item.kind]);
     const institution=await one(db,'SELECT active FROM institutions WHERE id=$1',[item.id]);
     if(!institution?.active)fail(404,'Group unavailable');
     stage('room-upsert');
     await db.query("INSERT INTO institution_rooms(id,institution_id,name,kind,community_group) VALUES($1,$2,$3,'wall',true) ON CONFLICT(id) DO NOTHING",[id,item.id,item.name.slice(0,120)]);
     const room=await one(db,'SELECT active,community_group,institution_id FROM institution_rooms WHERE id=$1',[id]);
     if(!room?.active||!room.community_group||room.institution_id!==item.id)fail(404,'Group unavailable');
     stage('membership-check');
     const existing=await one(db,'SELECT role,active FROM institution_room_members WHERE room_id=$1 AND user_id=$2',[id,u.id]);
     if(existing){if(!existing.active)fail(403,'Membership unavailable');return existing.role}
     const count=await one(db,"SELECT count(*)::int AS n FROM institution_room_members WHERE room_id=$1 AND active AND role='administrator'",[id]);
     const role=count.n<5?'administrator':'member';
     stage('membership-insert');
     await db.query('INSERT INTO institution_room_members(room_id,user_id,role,can_post,community_joined) VALUES($1,$2,$3,true,$4)',[id,u.id,role,clock()]);
     stage('administrator-votes');
     if(role==='administrator')await db.query('DELETE FROM community_admin_votes WHERE room_id=$1',[id]);
     return role;
   });} catch(error){if(error?.code==='42501')fail(503,'Group joining unavailable: database permissions are not configured.');throw error}
   stage('response');
   send(res,200,{roomId:id,role});return true;
 }
 const id=match[1];
 const membership=async db=>one(db,'SELECT m.role FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.room_id=$1 AND m.user_id=$2 AND m.active AND r.active AND r.community_group AND i.active',[id,u.id]);
 if(req.method==='GET'){
   if(!await membership(pool))fail(404,'Group unavailable');
   const members=(await pool.query('SELECT m.user_id AS id,u.name,m.role FROM institution_room_members m JOIN users u ON u.id=m.user_id WHERE m.room_id=$1 AND m.active ORDER BY m.community_joined,m.user_id LIMIT 500',[id])).rows;
   send(res,200,{members,ownId:u.id});return true;
 }
 if(req.method!=='POST')fail(405,'Method not allowed');
 const b=await body(req);
 const result=await transaction(async db=>{
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[id]);
   const me=await membership(db);
   if(me?.role!=='administrator')fail(403,'Administrator required');
   let target=u.id;
   if(b.action==='removeVote'){
     target=b.targetId;
     if(typeof target!=='string'||target===u.id)fail(400,'Choose another administrator');
     const other=await one(db,"SELECT user_id FROM institution_room_members WHERE room_id=$1 AND user_id=$2 AND active AND role='administrator'",[id,target]);
     if(!other)fail(404,'Administrator unavailable');
     await db.query('INSERT INTO community_admin_votes(room_id,target_id,voter_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,target,u.id]);
     const votes=await one(db,"SELECT count(*)::int AS n FROM community_admin_votes v JOIN institution_room_members m ON m.room_id=v.room_id AND m.user_id=v.voter_id WHERE v.room_id=$1 AND v.target_id=$2 AND m.active AND m.role='administrator'",[id,target]);
     if(votes.n<4)return {removed:false,votes:votes.n};
   }else if(b.action!=='resign')fail(400,'Invalid action');
   await db.query("UPDATE institution_room_members SET role='member',community_admin_retired=true WHERE room_id=$1 AND user_id=$2",[id,target]);
   await db.query('DELETE FROM community_admin_votes WHERE room_id=$1',[id]);
   // Fill vacancies with the earliest eligible existing member, never a retired admin.
   await db.query("UPDATE institution_room_members SET role='administrator' WHERE room_id=$1 AND user_id=(SELECT user_id FROM institution_room_members WHERE room_id=$1 AND active AND role='member' AND NOT community_admin_retired ORDER BY community_joined,user_id LIMIT 1)",[id]);
   return {removed:true};
 });
 send(res,200,result);return true;
}

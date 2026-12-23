// Institution-scoped groups. Private invitations and academic sessions are isolated by room ID.
import {createHash,randomUUID} from 'node:crypto';
import {schoolActivities,availableSchoolActivities} from './school-activities.mjs';
const kinds=new Set(['class','course','club','research','support','standard','form','subject','faculty','department','programme','teacher','parent','alumni']);
export function subgroupInput(b){
 const name=typeof b?.name==='string'?b.name.trim():'';
 return name.length>=2&&name.length<=100&&!/[\p{Cc}\p{Cf}]/u.test(name)&&kinds.has(b.kind)?{name,kind:b.kind}:null;
}
export async function subgroupRoute({req,res,path,user,pool,transaction,rate,one,send,fail,body,clock}){
 const match=/^\/v1\/rooms\/(community-[a-f0-9]{64})\/subgroups$/.exec(path);
 if(!match)return false;
 const parent=match[1],uid=user.id;
 const expected=req.headers?.['x-schoolday-expected-account'];
 if(expected!==undefined && expected!==uid)fail(409,'Account changed; reopen Schoolday.');
 const member=async (db,lock=false)=>one(db,"SELECT m.role,r.institution_id FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.room_id=$1 AND m.user_id=$2 AND m.active AND r.active AND r.community_group AND i.active"+(lock?' FOR SHARE OF m':''),[parent,uid]);
 if(!await member(pool))fail(404,'Group unavailable');
 const ready=await one(pool,`SELECT to_regclass('public.subgroup_details') IS NOT NULL AND to_regclass('public.subgroup_invites') IS NOT NULL AS ready,
 to_regclass('public.subgroup_cohorts') IS NOT NULL AS cohorts`,[]);if(!ready?.ready)fail(503,'Groups require migration 019');
 const verified=new Set((process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean));
 const adult=verified.has(user.email?.toLowerCase());
 await rate('subgroups:'+uid,120);
 if(!['GET','POST'].includes(req.method))fail(405,'Method not allowed');
 const b=req.method==='POST'?await body(req):null;
 const sync=b?.action==='sync';
 if(sync||req.method==='GET'){
  // Only compare opaque revisions against the caller's current authorized window.
  // Never look up a client-supplied subgroup, even when reconciling removals.
  const known=sync?(b.known===undefined?[]:b.known):[];
  if(!Array.isArray(known)||known.length>200||known.some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))||new Set(known).size!==known.length)fail(400,'Invalid catalogue revisions');
  const ids=ready.cohorts?'c.id AS "cohortId",c.template_id AS "templateId",c.session_id AS "sessionId",':'';
  const cohorts=ready.cohorts?'LEFT JOIN subgroup_cohorts c ON c.room_id=r.id AND c.institution_id=r.institution_id':'';
  // Admission precedes rate limiting and body parsing. Recheck and hold the
  // parent membership through the snapshot, including its current role.
  const {me,rows}=await transaction(async db=>{
   const me=await member(db,true);
   if(!me)fail(404,'Group unavailable');
   const {rows}=await db.query(`SELECT r.id,r.name,r.kind,${ids}COALESCE(m.active,false) AS joined,CASE WHEN m.active THEN (SELECT count(*)::int FROM institution_room_members active_member WHERE active_member.room_id=r.id AND active_member.active) END AS "memberCount",COALESCE(d.private,false) AS private,COALESCE(d.session,'') AS session,COALESCE(d.closed,false) AS closed,COALESCE(m.active AND m.role='administrator' AND $3,false) AS manage,EXISTS(SELECT 1 FROM subgroup_invites v WHERE v.room_id=r.id AND v.user_id=$2) AS invited FROM institution_rooms r JOIN institutions i ON i.id=r.institution_id AND i.active LEFT JOIN institution_room_members m ON m.room_id=r.id AND m.user_id=$2 LEFT JOIN subgroup_details d ON d.room_id=r.id ${cohorts} WHERE r.institution_id=$1 AND r.active AND NOT r.community_group AND r.id LIKE 'subgroup-%' AND (NOT COALESCE(d.private,false) OR m.active OR EXISTS(SELECT 1 FROM subgroup_invites v WHERE v.room_id=r.id AND v.user_id=$2)) ORDER BY "memberCount" DESC NULLS LAST,lower(r.name),r.id LIMIT 200`,[me.institution_id,uid,adult]);
   return {me,rows};
  });
  const permissions={canCreate:me.role==='administrator',canCreatePrivate:me.role==='administrator'&&adult,availableActivities:me.role==='administrator'?availableSchoolActivities(rows):[]};
  if(!sync){send(res,200,{groups:rows,...permissions});return true}
  const obsolete=new Set(known),order=[],upserts=[];
  for(const group of rows){
   const revision=createHash('sha256').update(JSON.stringify([1,uid,parent,group])).digest('hex');
   order.push(revision);
   if(!obsolete.delete(revision))upserts.push({revision,group});
  }
  // Apply tombstones before replacements and use order as the complete manifest.
  const sessionRemainingMs=Number(user.expires)-clock();
  if(!Number.isSafeInteger(sessionRemainingMs)||sessionRemainingMs<=0)fail(401,'Please sign in again');
  send(res,200,{schema:1,sessionRemainingMs,order,upserts,tombstones:[...obsolete],...permissions});
  return true;
 }
 const result=await transaction(async db=>{
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[parent]);
  const m=await member(db,true);if(!m)fail(404,'Group unavailable');
  const audit=async (room,target=null)=>{
   if(!ready.cohorts)return;
   await db.query('INSERT INTO subgroup_events(room_id,actor_id,target_id,action) VALUES($1,$2,$3,$4)',[room,uid,target,b.action]);
  };
  if(b.action==='create'){
   if(m.role!=='administrator')fail(403,'Institution group administrator required');
   const standard=typeof b.activity==='string'?schoolActivities.find(a=>a.name===b.activity):null;
   if(b.activity!==undefined&&!standard)fail(400,'Invalid school activity');
   if(standard&&await one(db,"SELECT r.id FROM institution_rooms r LEFT JOIN subgroup_details d ON d.room_id=r.id WHERE r.institution_id=$1 AND r.id LIKE 'subgroup-%' AND r.active AND lower(r.name)=lower($2) AND NOT COALESCE(d.private,false)",[m.institution_id,standard.name]))fail(409,'This school activity has already been added');
   const value=subgroupInput(standard?{name:standard.name,kind:'club'}:b);if(!value)fail(400,'Enter a valid name and category');
   const privateGroup=!standard&&b.private===true,session=typeof b.session==='string'?b.session.trim():'';
   if(session.length>40||/[\p{Cc}\p{Cf}]/u.test(session))fail(400,'Invalid academic session');
   if(privateGroup&&!adult)fail(403,'Verified adult administrator required for private groups');
   const count=await one(db,"SELECT count(*)::int AS n FROM institution_rooms WHERE institution_id=$1 AND id LIKE 'subgroup-%' AND active",[m.institution_id]);
   if(count.n>=200)fail(409,'Group limit reached');
   const existing=await one(db,"SELECT r.id FROM institution_rooms r LEFT JOIN subgroup_details d ON d.room_id=r.id WHERE r.institution_id=$1 AND r.id LIKE 'subgroup-%' AND r.active AND lower(r.name)=lower($2) AND r.kind=$3 AND COALESCE(d.session,'')=$4",[m.institution_id,value.name,value.kind,session]);
   if(existing)fail(409,'A group with this name already exists');
   const id='subgroup-'+randomUUID();
   await db.query('INSERT INTO institution_rooms(id,institution_id,name,kind,community_group) VALUES($1,$2,$3,$4,false)',[id,m.institution_id,value.name,value.kind]);
   await db.query('INSERT INTO subgroup_details(room_id,private,session) VALUES($1,$2,$3)',[id,privateGroup,session]);
   await db.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post,community_joined) VALUES($1,$2,'administrator',true,$3)",[id,uid,clock()]);
   if(ready.cohorts){
    // The parent advisory lock serializes creation. Never inherit old participants.
    const args=[m.institution_id,value.kind,value.name];
    await db.query('INSERT INTO subgroup_templates(institution_id,kind,purpose) VALUES($1,$2,lower(btrim($3))) ON CONFLICT DO NOTHING',args);
    await db.query('INSERT INTO subgroup_sessions(institution_id,label) VALUES($1,$2) ON CONFLICT DO NOTHING',[m.institution_id,session]);
    await db.query(`INSERT INTO subgroup_cohorts(institution_id,template_id,session_id,room_id)
     SELECT t.institution_id,t.id,s.id,$5 FROM subgroup_templates t
     JOIN subgroup_sessions s ON s.institution_id=t.institution_id
     WHERE t.institution_id=$1 AND t.kind=$2 AND t.purpose=lower(btrim($3)) AND s.label=$4`,[...args,session,id]);
    await audit(id);
   }
   return {roomId:id};
  }
  if(typeof b.id!=='string'||!/^subgroup-[a-f0-9-]{36}$/.test(b.id))fail(400,'Invalid group');
  const group=await one(db,"SELECT r.id,COALESCE(d.private,false) AS private,COALESCE(d.closed,false) AS closed FROM institution_rooms r LEFT JOIN subgroup_details d ON d.room_id=r.id WHERE r.id=$1 AND r.institution_id=$2 AND r.active AND NOT r.community_group",[b.id,m.institution_id]);if(!group)fail(404,'Group unavailable');
  const actor=await one(db,'SELECT role,active FROM institution_room_members WHERE room_id=$1 AND user_id=$2 FOR SHARE',[b.id,uid]);
  // Match catalogue visibility before disclosing lifecycle or administrator status.
  const invited=group.private&&!actor?.active&&await one(db,'SELECT user_id FROM subgroup_invites WHERE room_id=$1 AND user_id=$2',[b.id,uid]);
  if(group.private&&!actor?.active&&!invited)fail(404,'Group unavailable');
  if(b.action==='join'){
   if(group.closed)fail(409,'Academic session closed');
   if(actor&&!actor.active){
    if(!invited)fail(403,'Membership unavailable');
    await db.query('UPDATE institution_room_members SET active=true,can_post=true WHERE room_id=$1 AND user_id=$2',[b.id,uid]);
   }
   if(!actor)await db.query("INSERT INTO institution_room_members(room_id,user_id,role,can_post,community_joined) VALUES($1,$2,'member',true,$3) ON CONFLICT DO NOTHING",[b.id,uid,clock()]);
   await db.query('DELETE FROM subgroup_invites WHERE room_id=$1 AND user_id=$2',[b.id,uid]);
   await audit(b.id);
   return {roomId:b.id};
  }
  if(!adult||!actor?.active||actor.role!=='administrator')fail(403,'Verified group administrator required');
  if(b.action==='close'){
   await db.query('INSERT INTO subgroup_details(room_id,private,session,closed) VALUES($1,false,\'\',true) ON CONFLICT(room_id) DO UPDATE SET closed=true',[b.id]);
   await db.query('UPDATE institution_room_members SET can_post=false WHERE room_id=$1',[b.id]);
   await db.query('DELETE FROM subgroup_invites WHERE room_id=$1',[b.id]);
   await audit(b.id);
   return {roomId:b.id};
  }
  if(group.closed)fail(409,'Academic session closed');
  if(b.action==='invite'||b.action==='remove'){
   if(!group.private)fail(409,'Private group required');
   const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
   if(!email||email.length>254||!email.includes('@'))fail(400,'Enter a member email');
   const target=await one(db,'SELECT u.id FROM users u JOIN institution_room_members m ON m.user_id=u.id AND m.active WHERE u.email=$1 AND m.room_id=$2',[email,parent]);
   if(target&&target.id!==uid){
    if(b.action==='invite'){
     const existing=await one(db,'SELECT active FROM institution_room_members WHERE room_id=$1 AND user_id=$2',[b.id,target.id]);
     if(!existing?.active)await db.query('INSERT INTO subgroup_invites(room_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[b.id,target.id]);
    }else{
     await db.query('DELETE FROM subgroup_invites WHERE room_id=$1 AND user_id=$2',[b.id,target.id]);
     await db.query("UPDATE institution_room_members SET active=false,can_post=false WHERE room_id=$1 AND user_id=$2 AND role<>'administrator'",[b.id,target.id]);
    }
    await audit(b.id,target.id);
   }
   // Generic success avoids leaking membership or registered email lookup.
   return {roomId:b.id};
  }
  fail(400,'Invalid group action');
 });
 send(res,200,result);return true;
}

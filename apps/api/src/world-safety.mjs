import {sign} from 'node:crypto';
// Closed until the school issuer, offline credential and retention policy
// have been approved. No request field or environment flag enables the lab.
const controls=['pause','resume','grant','revoke'];
const shapes={offline:['challenge'],panel:[],review:['room','seat','report','decision'],join:['room','avatar'],step:['room','direction'],report:['room','reason'],block:['room'],
 pause:['room','seat'],resume:['room','seat'],grant:['room','seat','scope','until'],revoke:['room','seat','scope']};
const seats=`SELECT w.*,s.user_id AS player,p.user_id AS parent,t.user_id AS staff,
 least(w.minor_until,w.school_until,g.expires_at) AS deadline
 FROM world_seats w JOIN institutions i ON i.id=w.institution_id AND i.active
 JOIN institution_enrollments s ON s.id=w.student AND s.institution_id=i.id AND s.role='student' AND s.age_band='minor'
 JOIN institution_enrollments t ON t.id=w.teacher AND t.institution_id=i.id AND t.role='teacher' AND t.age_band='adult'
 JOIN institution_guardianships g ON g.id=w.guardian AND g.student_enrollment_id=s.id AND g.institution_id=i.id
 JOIN institution_enrollments p ON p.id=g.guardian_enrollment_id AND p.institution_id=i.id AND p.role='parent' AND p.age_band='adult'
 WHERE s.revoked_at IS NULL AND t.revoked_at IS NULL AND p.revoked_at IS NULL AND g.revoked_at IS NULL
 AND greatest(s.verified_at,t.verified_at,p.verified_at,g.verified_at)<=$1
 AND least(w.minor_until,w.school_until,g.expires_at)>$1
 AND s.user_id NOT IN (t.user_id,p.user_id) AND t.user_id<>p.user_id
 AND NOT EXISTS (SELECT 1 FROM institution_enrollments a WHERE a.user_id=s.user_id AND a.age_band='adult' AND a.revoked_at IS NULL)`;

export async function worldRoute({req,res,user,body,transaction,rate,send,fail,clock,currentDigest},key=null){
 if(key?.type!=='private'||key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength!==2048)fail(403,'World unavailable');
 if(req.method!=='POST')fail(405,'POST required');
 await rate('world:request:'+user.id,720,60000);
 const a=await body(req),op=a?.type;
 const deny=()=>fail(403,'World unavailable');
 if(typeof op!=='string'||!Object.hasOwn(shapes,op)||!shapes[op].every(k=>Object.hasOwn(a,k))||
    Object.keys(a).length!==shapes[op].length+1)deny();
 if(op==='offline'&&(typeof a.challenge!=='string'||!/^[0-9a-f]{64}$/.test(a.challenge)))deny();
 if(op==='review'&&(!['upheld','dismissed'].includes(a.decision)||typeof a.report!=='string'||!/^\d{1,18}$/.test(a.report)))deny();
 if(op!=='panel'&&op!=='offline'&&(typeof a.room!=='string'||! /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(a.room)))deny();
 if(op==='join'&&!['blue','violet','teal'].includes(a.avatar))deny();
 if(op==='step'&&!['left','right','up','down'].includes(a.direction))deny();
 if(op==='report'&&!['safety','harassment','spam'].includes(a.reason))deny();
 await rate('world:'+op+':'+user.id,op==='step'?10:op==='report'?6:20,op==='step'?1000:60000);
 const result=await transaction(async db=>{
  const rows=async (sql,args)=>(await db.query(sql,args)).rows;
  if(op!=='panel'&&op!=='offline')await rows('SELECT seat FROM world_seats WHERE room=$1 ORDER BY seat FOR UPDATE',[a.room]);
  const now=clock();
  const [session]=await rows('SELECT expires FROM sessions WHERE digest=$1 AND user_id=$2 AND expires>$3',[currentDigest,user.id,now]);
  if(!session)deny();
  if(op==='panel'){
   const member=await rows(seats+' AND $2 IN (s.user_id,t.user_id,p.user_id) ORDER BY w.room,w.seat LIMIT 50',[now,user.id]);
   const items=[];
   for(const m of member){
    const role=m.staff===user.id?'teacher':m.parent===user.id?'guardian':'student';
    const item={room:m.room,seat:m.seat,role};
    if(role==='teacher'){
     item.paused=m.suspended;
     item.reports=await rows(`SELECT e.seq::text AS report,e.reason FROM world_events e
      WHERE e.room=$1 AND e.student=$2 AND e.action='report'
      AND NOT EXISTS(SELECT 1 FROM world_reviews r WHERE r.report=e.seq)
      ORDER BY e.seq LIMIT 20`,[m.room,m.student]);
    }
    if(role==='guardian'){
     item.granted=Number(m.consent_until)>now;
     item.until=Math.min(Number(m.deadline),now+3600000);
    }
    items.push(item);
   }
   return {items};
  }
  if(op==='offline'){
   const [row]=await rows(seats+' AND s.user_id=$2 AND NOT w.suspended ORDER BY deadline LIMIT 1',[now,user.id]);
   if(!row)deny();
   const expires=Math.min(now+60000,Number(session.expires),Number(row.deadline));
   const message=['world-offline-v1',a.challenge,now,expires].join('.');
   return {message,signature:sign('sha256',Buffer.from(message),key).toString('base64')};
  }
  const list=await rows(seats+' AND w.room=$2',[now,a.room]);
  const control=controls.includes(op)||op==='review';
  const me=list.find(r=>control?r.seat===a.seat:r.player===user.id);
  if(!me)deny();
  let actor=me.student,target=null;
  if(op==='review'){
   if(me.staff!==user.id)deny();
   const [saved]=await rows(`INSERT INTO world_reviews(report,reviewer,decision,recorded_at)
    SELECT seq,$1,$2,$3 FROM world_events WHERE room=$4 AND student=$5 AND action='report' AND seq=$6
    ON CONFLICT DO NOTHING RETURNING report`,[me.teacher,a.decision,now,a.room,me.student,a.report]);
   if(!saved)deny();
   return {ok:true};
  }
  if(control){
   if(op==='grant'||op==='revoke'){
    if(me.parent!==user.id||a.scope!=='world-private-v1')deny();
    if(op==='grant'&&(!Number.isSafeInteger(a.until)||a.until<=now||a.until>Number(me.deadline)))deny();
    actor=me.guardian;
    await rows('UPDATE world_seats SET consent_until=$1 WHERE room=$2 AND seat=$3',[op==='grant'?a.until:0,a.room,a.seat]);
   }else{
    if(me.staff!==user.id)deny();
    actor=me.teacher;
    await rows('UPDATE world_seats SET suspended=$1 WHERE room=$2 AND seat=$3',[op==='pause',a.room,a.seat]);
   }
  }else{
   const peer=list.find(r=>r.player!==me.player);
   if(!peer||peer.institution_id!==me.institution_id)deny();
   target=peer.student;
   if(op==='join'||op==='step'){
    if(list.some(r=>r.suspended||Number(r.consent_until)<=now))deny();
    if((await rows("SELECT 1 FROM world_events WHERE action='block' AND ((student=$1 AND target=$2) OR (student=$2 AND target=$1)) LIMIT 1",[me.student,target])).length)deny();
    return {ok:true};
   }
  }
  await rows('INSERT INTO world_events(room,student,actor,target,recorded_at,action,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
   [a.room,me.student,actor,target,now,op,a.reason??null]);
  return {ok:true};
 });
 return send(res,200,result);
}

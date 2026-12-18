import {connectRoute} from './connect.mjs';
import {avatarRoute} from './avatars.mjs';
import {randomUUID} from 'node:crypto';
import {diagnosticSubject,supportDiagnostic} from './support-diagnostic.mjs';
import {privacyRequestRoute,isReservedPrivacySubject} from './privacy-requests.mjs';
const root='/v1/auth/me',DAY=86400000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const clean=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)?v.trim():null;
const emailOf=v=>typeof v==='string'&&v.trim().length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())?v.trim().toLowerCase():null;
const categories=new Set(['technical','safety','account','privacy','feedback']);
export async function meRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,currentDigest,storage,lockAccount,supportDiagnosticsEnabled=false}){
 const id=user.id,now=clock();
 if(path===root+'/privacy/requests')return privacyRequestRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,lockAccount,currentDigest});
 if(path.startsWith(root+'/connect/'))return connectRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock});
 if(path===root+'/avatar')return avatarRoute({req,res,user,pool,one,body,transaction,rate,send,fail,clock,storage});
 if(path===root+'/settings'&&req.method==='GET'){
  await rate('me:settings:'+id,120);
  const {rows}=await pool.query('SELECT expires,(digest=$2) AS current FROM sessions WHERE user_id=$1 AND expires>$3 ORDER BY (digest=$2) DESC,expires DESC LIMIT 100',[id,currentDigest,now]);
  return send(res,200,{sessions:rows.map(r=>({expiresAt:Number(r.expires),current:r.current})),sessionDays:30});
 }
 if(path===root+'/sessions/revoke-others'&&req.method==='POST'){
  await rate('me:revoke:'+id,15);
  const result=await transaction(async db=>{
   await lockAccount(db,user.email);
   const current=await one(db,'SELECT 1 FROM sessions WHERE user_id=$1 AND digest=$2 AND expires>$3',[id,currentDigest,clock()]);
   if(!current)fail(401,'Please sign in again');
   return db.query('DELETE FROM sessions WHERE user_id=$1 AND digest<>$2',[id,currentDigest]);
  });
  return send(res,200,{ok:true,revoked:result.rowCount});
 }
 const installed=await one(pool,"SELECT to_regclass('family_links') IS NOT NULL AND to_regclass('support_requests') IS NOT NULL AS ready",[]);
 if(!installed?.ready)fail(503,'Family and support require database migration 008');
 if(path===root+'/family'&&req.method==='GET'){
  await rate('me:family:'+id,120);
  // One snapshot, one bounded query: no membership exposure before explicit consent or after expiry.
  const {rows}=await pool.query(`SELECT f.id,f.requester_id=$1 AS outgoing,
    CASE WHEN f.expires<=$3 AND f.status IN ('pending','accepted') THEN 'expired' ELSE f.status END AS status,
    f.expires,f.target_email,u.name AS requester_name,u.email AS requester_email,
    ARRAY(SELECT DISTINCT i.name FROM institution_room_members m
      JOIN institution_rooms rm ON rm.id=m.room_id JOIN institutions i ON i.id=rm.institution_id
      WHERE f.requester_id=$1 AND f.status='accepted' AND f.expires>$3
      AND m.user_id=f.recipient_id AND m.active AND rm.active AND i.active ORDER BY i.name LIMIT 100) AS institutions
    FROM family_links f JOIN users u ON u.id=f.requester_id
    WHERE f.requester_id=$1 OR (f.target_email=$2 AND (f.recipient_id IS NULL OR f.recipient_id=$1))
    ORDER BY f.updated DESC LIMIT 200`,[id,user.email,now]);
  const records=rows.map(r=>({id:r.id,outgoing:r.outgoing,contact:r.outgoing?r.target_email:r.requester_email,name:r.outgoing?'':r.requester_name,status:r.status,expiresAt:Number(r.expires),institutions:r.institutions}));
  return send(res,200,{links:records});
 }
 if(path===root+'/family/invite'&&req.method==='POST'){
  await rate('me:invite:'+id,10,DAY);
  const b=await body(req),email=emailOf(b.email);
  if(!email||email===user.email)fail(400,'Enter a different adult family member’s email');
  await transaction(async db=>{
   await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
   const old=await one(db,'SELECT id,status,expires FROM family_links WHERE requester_id=$1 AND target_email=$2',[id,email]);
   if(old&&['pending','accepted'].includes(old.status)&&Number(old.expires)>now)return;
   if(!old){
    const count=await one(db,'SELECT count(*) AS n FROM family_links WHERE requester_id=$1',[id]);
    if(Number(count.n)>=50)fail(409,'Family request limit reached');
   }
   await db.query(`INSERT INTO family_links(id,requester_id,target_email,status,expires,created,updated)
     VALUES($1,$2,$3,'pending',$4,$5,$5)
     ON CONFLICT(requester_id,target_email) DO UPDATE SET recipient_id=NULL,status='pending',expires=excluded.expires,updated=excluded.updated`,[randomUUID(),id,email,now+30*DAY,now]);
  });
  // No email delivery or account-existence disclosure.
  return send(res,200,{ok:true});
 }
 if(path===root+'/family/respond'&&req.method==='POST'){
  await rate('me:respond:'+id,60);
  const b=await body(req);if(typeof b.id!=='string'||!uuid.test(b.id)||!['accept','decline','revoke'].includes(b.action))fail(400,'Invalid family action');
  const r=await transaction(async db=>{
   const link=await one(db,'SELECT * FROM family_links WHERE id=$1 AND (requester_id=$2 OR (target_email=$3 AND (recipient_id IS NULL OR recipient_id=$2))) FOR UPDATE',[b.id,id,user.email]);
   if(!link)fail(404,'Family request unavailable');
   const outgoing=link.requester_id===id;
   if(b.action==='revoke'){
    if(!['pending','accepted'].includes(link.status))return true;
    await db.query("UPDATE family_links SET status='revoked',updated=$2 WHERE id=$1",[link.id,now]);return true;
   }
   if(outgoing||link.target_email!==user.email||link.status!=='pending'||Number(link.expires)<=now)fail(409,'Family request is no longer pending');
   await db.query('UPDATE family_links SET recipient_id=$2,status=$3,expires=$4,updated=$5 WHERE id=$1',[link.id,id,b.action==='accept'?'accepted':'declined',now+30*DAY,now]);return true;
  });
  return send(res,200,{ok:r});
 }
 if(path===root+'/support'&&req.method==='GET'){
  await rate('me:support:'+id,120);
  const {rows}=await pool.query('SELECT id,category,subject,details,status,created FROM support_requests WHERE user_id=$1 ORDER BY created DESC,id LIMIT 100',[id]);
  return send(res,200,{requests:rows.map(r=>({...r,created:Number(r.created)})),...(supportDiagnosticsEnabled===true?{diagnosticsAvailable:true}:{})});
 }
 if(path===root+'/support/create'&&req.method==='POST'){
  await rate('me:support-create:'+id,5,DAY);
  const b=await body(req),hasDiagnostic=Object.hasOwn(b,'diagnostic');
  if(hasDiagnostic&&supportDiagnosticsEnabled!==true)fail(404,'Structured diagnostics are unavailable.');
  if(typeof b.id!=='string'||!uuid.test(b.id))fail(400,'Invalid support request reference.');
  const structured=hasDiagnostic&&Object.keys(b).length===2?supportDiagnostic(b.diagnostic):null;
  if(hasDiagnostic&&!structured)fail(400,'Review the selected diagnostic details and confirm consent.');
  const {category,subject,details}=structured??{category:b.category,subject:clean(b.subject,160),details:clean(b.details,2000)};
  if(!categories.has(category)||!subject||!details)fail(400,'Enter a category, subject and description');
  if(!structured&&subject.toLowerCase()===diagnosticSubject.toLowerCase())fail(400,'Use the structured diagnostic form for this type of request.');
  if(category==='privacy'&&isReservedPrivacySubject(subject))fail(400,'Use the privacy controls in Settings for account deletion or data export.');
  await transaction(async db=>{
   if(structured){
    await lockAccount(db,user.email);
    if(!await one(db,'SELECT 1 FROM sessions WHERE user_id=$1 AND digest=$2 AND expires>$3',[id,currentDigest,clock()]))fail(401,'Please sign in again');
   }
   await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
   const previous=await one(db,'SELECT id,category,subject,details FROM support_requests WHERE id=$1 AND user_id=$2',[b.id,id]);
   if(previous){
    if(previous.subject===diagnosticSubject||structured){
     if(!structured||previous.category!==category||previous.subject!==subject||previous.details!==details)fail(409,'Request unavailable');
    }
    return;
   }
   const count=await one(db,'SELECT count(*) AS n FROM support_requests WHERE user_id=$1',[id]);
   if(Number(count.n)>=100)fail(409,'Support history limit reached; contact cs@schoolday.my');
   const result=await db.query('INSERT INTO support_requests(id,user_id,category,subject,details,created) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING',[b.id,id,category,subject,details,now]);
   if(!result.rowCount)fail(409,'Request unavailable');
  });
  return send(res,200,{ok:true,reference:b.id});
 }
 fail(404,'Account feature unavailable');
}

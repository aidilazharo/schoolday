import {randomUUID} from 'node:crypto';
import {friendPolicy,friendPairAllowed} from './friend-policy.mjs';
const ROOT='/v1/auth/me/connect/',DAY=86400000;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export function meetingLink(v){
 if(typeof v!=='string'||v.length>512||/[\s\p{Cc}\p{Cf}]/u.test(v))return null;
 try{const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)return null;
 const h=u.hostname;
 if(h==='meet.google.com'&&/^\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(u.pathname)&&!u.search)return u.href;
 if((h==='zoom.us'||/^[a-z0-9-]+\.zoom\.us$/.test(h))&&/^\/j\/\d{9,11}$/.test(u.pathname)&&[...u.searchParams.keys()].every(k=>k==='pwd')&&u.searchParams.getAll('pwd').length<=1)return u.href;
 if(h==='teams.microsoft.com'&&/^\/l\/meetup-join\/[A-Za-z0-9%._~-]+\/0$/.test(u.pathname)&&[...u.searchParams.keys()].every(k=>k==='context')&&u.searchParams.getAll('context').length<=1)return u.href;
 return null;
 }catch{return null}
}
export function meetingInput(b,now){
 const title=typeof b?.title==='string'?b.title.trim():'',url=meetingLink(b?.url);
 if(!title||title.length>100||/[\p{Cc}\p{Cf}]/u.test(title)||!url||!Number.isSafeInteger(b.starts)||b.starts<now-60000||b.starts>now+365*DAY||!Number.isInteger(b.duration)||b.duration<15||b.duration>180)return null;
 return {title,url,starts:b.starts,duration:b.duration};
}
export function contactTransition(status,outgoing,action){
 if(action==='block'&&status!=='blocked')return 'blocked';
 if(action==='remove'&&['pending','accepted'].includes(status))return 'revoked';
 if(!outgoing&&status==='pending'&&action==='accept')return 'accepted';
 if(!outgoing&&status==='pending'&&action==='decline')return 'declined';
 return null;
}
export async function connectRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock}){
 const id=user.id,now=clock(),op=path.slice(ROOT.length);
 const policy=friendPolicy();
 // The shared policy excludes conflicting student/adult classifications.
 const verified=[...policy.adults];
 const adult=verified.includes(user.email?.toLowerCase());
 if(!adult&&(!policy.classified(user.email)||!['contacts','contact'].includes(op)))fail(403,'Verified friendship eligibility required; meetings and email discovery remain adult-only.');
 if(!(await one(pool,"SELECT to_regclass('public.connect_contacts') IS NOT NULL AND to_regclass('public.connect_preferences') IS NOT NULL AND to_regclass('public.connect_meetings') IS NOT NULL AS ready",[]))?.ready)fail(503,'Connect requires migration 021');
 if(req.method==='GET'){
  await rate('connect:read:'+id,180);
  if(op==='contacts'){
   const pref=await one(pool,'SELECT discoverable FROM connect_preferences WHERE user_id=$1',[id]);
   const {rows}=await pool.query("SELECT c.id,c.requester_id=$1 AS outgoing,c.status,u.name,u.id AS peer_id,u.email AS peer_email FROM connect_contacts c JOIN users u ON u.id=CASE WHEN c.requester_id=$1 THEN c.recipient_id ELSE c.requester_id END WHERE (c.requester_id=$1 OR c.recipient_id=$1) AND (c.status='accepted' OR (c.status='pending' AND c.created>$2)) ORDER BY c.created DESC LIMIT 200",[id,now-30*DAY]);
   const contacts=[];for(const r of rows){if(await friendPairAllowed(pool,one,user,{id:r.peer_id,email:r.peer_email},policy))contacts.push({id:r.id,outgoing:r.outgoing,status:r.status,name:r.name});}
   return send(res,200,{canInvite:adult,discoverable:adult&&pref?.discoverable===true,contacts});
  }
  if(op==='meetings'){
   const {rows}=await pool.query("SELECT m.id,m.contact_id AS contact,m.title,m.starts,m.duration,m.status,m.organizer_id=$1 AS outgoing,u.name,CASE WHEN m.status='accepted' THEN m.url ELSE NULL END AS url FROM connect_meetings m JOIN connect_contacts c ON c.id=m.contact_id AND c.status='accepted' JOIN users u ON u.id=CASE WHEN c.requester_id=$1 THEN c.recipient_id ELSE c.requester_id END WHERE (c.requester_id=$1 OR c.recipient_id=$1) AND lower(u.email)=ANY($2::text[]) AND m.starts+m.duration*60000>$3 ORDER BY m.starts LIMIT 100",[id,verified,now-7*DAY]);
   return send(res,200,{meetings:rows.map(r=>({...r,starts:Number(r.starts),url:meetingLink(r.url)}))});
  }
  fail(404,'Connect action unavailable');
 }
 if(req.method!=='POST')fail(405,'Method not allowed');
 await rate('connect:write:'+id,60);
 const b=await body(req);
 if(op==='preferences'){
  if(typeof b.discoverable!=='boolean')fail(400,'Choose discoverability');
  await pool.query('INSERT INTO connect_preferences(user_id,discoverable) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET discoverable=excluded.discoverable',[id,b.discoverable]);
 }else if(op==='invite'){
  await rate('connect:invite:'+id,10,DAY);
  const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
  if(Object.keys(b).length!==1||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||email===user.email)fail(400,'Enter a different member email');
  await transaction(async db=>{
   const target=verified.includes(email)&&await one(db,'SELECT u.id FROM users u JOIN connect_preferences p ON p.user_id=u.id AND p.discoverable WHERE lower(u.email)=$1 FOR SHARE OF p',[email]);
   if(!target||target.id===id)return;
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['contact:'+ [id,target.id].sort().join(':')]);
   const cap=await one(db,'SELECT count(*)::int n FROM connect_contacts WHERE requester_id=$1 OR recipient_id=$1',[id]);if(cap.n>=200)return;
   await db.query("INSERT INTO connect_contacts(id,requester_id,recipient_id,status,created) VALUES($1,$2,$3,'pending',$4) ON CONFLICT DO NOTHING",[randomUUID(),id,target.id,now]);
  });
  // Avoid exposing account existence/discoverability from the invite response.
  return send(res,200,{ok:true});
 }else if(op==='contact'){
  if(typeof b.id!=='string'||!uuid.test(b.id))fail(400,'Invalid contact');
  await transaction(async db=>{
   const r=await one(db,'SELECT c.*,u.id AS peer_id,u.email AS peer_email FROM connect_contacts c JOIN users u ON u.id=CASE WHEN c.requester_id=$2 THEN c.recipient_id ELSE c.requester_id END WHERE c.id=$1 AND (c.requester_id=$2 OR c.recipient_id=$2) FOR UPDATE OF c',[b.id,id]);
   if(!r)fail(404,'Contact unavailable');
   const next=contactTransition(r.status,r.requester_id===id,b.action);
   if(!next||next==='accepted'&&(!await friendPairAllowed(db,one,user,{id:r.peer_id,email:r.peer_email},policy)||Number(r.created)<=now-30*DAY))fail(409,'Contact action unavailable');
   await db.query('UPDATE connect_contacts SET status=$2 WHERE id=$1',[r.id,next]);
  });
 }else if(op==='schedule'){
  if(typeof b.contact!=='string'||!uuid.test(b.contact)||typeof b.id!=='string'||!uuid.test(b.id))fail(400,'Invalid meeting');
  const v=meetingInput(b,now);if(!v)fail(400,'Enter a valid title, future time, duration and supported meeting link');
  await transaction(async db=>{
   const r=await one(db,"SELECT c.*,u.email AS peer_email FROM connect_contacts c JOIN users u ON u.id=CASE WHEN c.requester_id=$2 THEN c.recipient_id ELSE c.requester_id END WHERE c.id=$1 AND c.status='accepted' AND (c.requester_id=$2 OR c.recipient_id=$2) FOR UPDATE OF c",[b.contact,id]);
   if(!r||!verified.includes(r.peer_email.toLowerCase()))fail(404,'Contact unavailable');
   const old=await one(db,'SELECT * FROM connect_meetings WHERE id=$1',[b.id]);
   if(old){if(old.organizer_id!==id||old.contact_id!==r.id||old.title!==v.title||Number(old.starts)!==v.starts||old.duration!==v.duration||old.url!==v.url)fail(409,'Meeting ID conflict');return}
   const cap=await one(db,"SELECT count(*)::int n FROM connect_meetings WHERE contact_id=$1 AND starts+duration*60000>$2 AND status IN ('pending','accepted')",[r.id,now]);
   if(cap.n>=30)fail(409,'Meeting limit reached');
   const inserted=await db.query("INSERT INTO connect_meetings(id,contact_id,organizer_id,title,starts,duration,url,status,created) VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8) ON CONFLICT DO NOTHING",[b.id,r.id,id,v.title,v.starts,v.duration,v.url,now]);
   if(!inserted.rowCount)fail(409,'Meeting ID conflict');
  });
 }else if(op==='meeting'){
  if(typeof b.id!=='string'||!uuid.test(b.id))fail(400,'Invalid meeting');
  await transaction(async db=>{
   const m=await one(db,"SELECT m.*,u.email AS peer_email FROM connect_meetings m JOIN connect_contacts c ON c.id=m.contact_id AND c.status='accepted' JOIN users u ON u.id=CASE WHEN c.requester_id=$2 THEN c.recipient_id ELSE c.requester_id END WHERE m.id=$1 AND (c.requester_id=$2 OR c.recipient_id=$2) FOR UPDATE OF c,m",[b.id,id]);
   if(!m||!verified.includes(m.peer_email.toLowerCase()))fail(404,'Meeting unavailable');
   let next=null;
   if(m.organizer_id===id&&b.action==='cancel'&&['pending','accepted'].includes(m.status))next='cancelled';
   if(m.organizer_id!==id&&m.status==='pending'&&Number(m.starts)+m.duration*60000>now&&['accept','decline'].includes(b.action))next=b.action==='accept'?'accepted':'declined';
   if(m.organizer_id!==id&&m.status==='accepted'&&b.action==='decline')next='declined';
   if(!next)fail(409,'Meeting action unavailable');
   await db.query('UPDATE connect_meetings SET status=$2 WHERE id=$1',[m.id,next]);
  });
 }else fail(404,'Connect action unavailable');
 return send(res,200,{ok:true});
}

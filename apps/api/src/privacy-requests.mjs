import {randomUUID} from 'node:crypto';
// The existing restricted support queue is the operator handoff. No raw input, credentials,
// message content or third-party data belongs in an authenticated privacy request.
const kinds=Object.freeze(['export','delete']);
const subjects=Object.freeze({export:'Account data export',delete:'Account deletion'});
const details=Object.freeze({export:'Authenticated owner requested an account data export.',delete:'Authenticated owner requested account and associated data deletion.'});
const privacyPath='/v1/auth/me/privacy/requests';
export const isReservedPrivacySubject=value=>Object.values(subjects).some(subject=>subject.toLowerCase()===value?.toLowerCase());
export function authenticatedPrivacyKind(row){
 return kinds.find(kind=>row?.subject===subjects[kind]&&row?.details===details[kind])??null;
}
const toRequest=row=>({reference:row.id,kind:row.subject===subjects.export?'export':'delete',status:row.status,created:Number(row.created)});

export async function privacyRequestRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,lockAccount,currentDigest}){
 if(path!==privacyPath)return false;
 if(!['GET','POST'].includes(req.method))fail(405,'Method not allowed');
 const id=user.id;
 await rate('me:privacy:'+req.method+':'+id,req.method==='GET'?120:15);
 const installed=await one(pool,"SELECT to_regclass('support_requests') IS NOT NULL AS ready",[]);
 if(!installed?.ready)fail(503,'Privacy requests are unavailable. Contact cs@schoolday.my.');
 if(req.method==='GET'){
  const {rows}=await pool.query("SELECT id,subject,status,created FROM support_requests WHERE user_id=$1 AND category='privacy' AND ((subject=$2 AND details=$3) OR (subject=$4 AND details=$5)) ORDER BY created DESC,id LIMIT 30",[id,subjects.export,details.export,subjects.delete,details.delete]);
  send(res,200,{requests:rows.map(toRequest)});
  return true;
 }
 const b=await body(req);
 if(Object.keys(b).length!==2||!kinds.includes(b.kind)||b.confirmed!==true)fail(400,'Choose a privacy request and confirm submission.');
 const result=await transaction(async db=>{
  // Serialize against recovery/revocation on the account lock, and recheck the active session after parsing.
  await lockAccount(db,user.email);
  const active=await one(db,'SELECT 1 FROM sessions WHERE user_id=$1 AND digest=$2 AND expires>$3',[id,currentDigest,clock()]);
  if(!active)fail(401,'Please sign in again');
  const subject=subjects[b.kind];
  const existing=await one(db,"SELECT id,subject,status,created FROM support_requests WHERE user_id=$1 AND category='privacy' AND subject=$2 AND details=$3 AND status IN ('submitted','in_review') ORDER BY created DESC,id LIMIT 1",[id,subject,details[b.kind]]);
  if(existing)return {request:toRequest(existing),alreadyOpen:true};
  const created=clock(),reference=randomUUID();
  const row=await one(db,"INSERT INTO support_requests(id,user_id,category,subject,details,created) VALUES($1,$2,'privacy',$3,$4,$5) RETURNING id,subject,status,created",[reference,id,subject,details[b.kind],created]);
  return {request:toRequest(row),alreadyOpen:false};
 });
 send(res,result.alreadyOpen?200:201,result);
 return true;
}

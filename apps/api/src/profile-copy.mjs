import {randomInt,randomUUID,timingSafeEqual} from 'node:crypto';
import {DEMO_EMAIL} from './login-code.mjs';

export const profileCopyRoot='/v1/auth/me/privacy/profile-copy';
const kind='profile-copy',minute=60000,ttl=10*minute,attempts=5;
const uuid=/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/;
const proof=/^([a-f\d]{64}):([a-f\d]{64})$/;
const shape=(value,keys)=>Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const matches=(a,b)=>timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));

// The explicit projection is the complete response scope. Never include identity digests,
// sessions, third-party material, free text records, moderation, or account diagnostics.
const selectProfile=`SELECT u.id,u.name,u.email,u.created FROM users u JOIN sessions s ON s.user_id=u.id
 WHERE u.id=$1 AND u.email=$2 AND s.digest=$3 AND s.expires>$4`;
export async function profileCopyRoute({path,req,res,user,one,body,transaction,rate,send,fail,clock,lockAccount,currentDigest,digest,sendCode,profileCopyEnabled}){
 const available=profileCopyEnabled===true&&user.email!==DEMO_EMAIL;
 if(path===profileCopyRoot&&req.method==='GET')return send(res,200,{available});
 if(!available)fail(404,'Profile copy is unavailable');
 if(req.method!=='POST')fail(405,'Method not allowed');
 const active=db=>one(db,selectProfile,[user.id,user.email,currentDigest,clock()]);
 const keyed=(purpose,id,code)=>digest(purpose,JSON.stringify([user.id,currentDigest,id,code??null]));
 if(path===profileCopyRoot+'/start'){
  const b=await body(req);
  if(!shape(b,['confirmed'])||b.confirmed!==true)fail(400,'Confirm that you want a basic profile copy.');
  await rate('profile-copy:start:'+user.id,3,15*minute);
  await rate('profile-copy:start:global',120,15*minute);
  const id=randomUUID(),code=String(randomInt(0,1000000)).padStart(6,'0');
  const expiresAt=await transaction(async db=>{
   await lockAccount(db,user.email);
   if(!await active(db))fail(401,'Please sign in again');
   const expires=clock()+ttl;
   await db.query('DELETE FROM challenges WHERE email=$1 AND kind=$2',[user.email,kind]);
   const stored=keyed('profile-copy-session',id)+':'+keyed('profile-copy-code',id,code);
   await db.query('INSERT INTO challenges(id,email,kind,code_digest,expires) VALUES($1,$2,$3,$4,$5)',[id,user.email,kind,stored,expires]);
   return expires;
  });
  try{await sendCode(user.email,code,{kind,expiresAt})}
  catch{fail(503,'Unable to send the verification code. Try again later.')}
  return send(res,200,{requestId:id,expiresAt});
 }
 if(path!==profileCopyRoot+'/verify')fail(404,'Profile copy is unavailable');
 const b=await body(req);
 const problem='Invalid or expired profile copy code.';
 if(!shape(b,['requestId','code'])||typeof b.requestId!=='string'||!uuid.test(b.requestId)||typeof b.code!=='string'||!/^\d{6}$/.test(b.code))fail(400,problem);
 await rate('profile-copy:verify:'+user.id,15,15*minute);
 const profile=await transaction(async db=>{
  await lockAccount(db,user.email);
  const account=await active(db);
  if(!account)fail(401,'Please sign in again');
  const params=[b.requestId,user.email,kind];
  const row=await one(db,'SELECT code_digest,expires,attempts FROM challenges WHERE id=$1 AND email=$2 AND kind=$3 FOR UPDATE',params);
  if(!row||Number(row.expires)<=clock()||Number(row.attempts)>=attempts)return null;
  const stored=proof.exec(row.code_digest);
  if(!stored||!matches(stored[1],keyed('profile-copy-session',b.requestId)))return null;
  if(!matches(stored[2],keyed('profile-copy-code',b.requestId,b.code))){
   await db.query('UPDATE challenges SET attempts=attempts+1 WHERE id=$1 AND email=$2 AND kind=$3',params);
   return null;
  }
  await db.query('DELETE FROM challenges WHERE id=$1 AND email=$2 AND kind=$3',params);
  return {accountId:account.id,fullName:account.name,email:account.email,created:Number(account.created)};
 });
 if(!profile)fail(400,problem);
 return send(res,200,{scope:'basic-profile',profile});
}

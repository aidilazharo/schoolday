import {randomBytes,randomInt,randomUUID,timingSafeEqual} from 'node:crypto';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {DEMO_EMAIL} from './login-code.mjs';
const root='/v1/auth/passkeys/';
const minute=60000;
const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,1024}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const userHandle=id=>Buffer.from(id).toString('base64url');
const browserCookie='__Host-schoolday_passkey';
export function validatePasskeyFixture(config,origins) {
 if(config===undefined||config===false)return null;
 if(!config||config.rpID!=='localhost'||!Array.isArray(config.origins)||config.origins.length===0||config.origins.some(o=>typeof o!=='string'||!/^http:\/\/localhost:[1-9][0-9]{0,4}$/.test(o)||!URL.canParse(o)||new URL(o).origin!==o||!origins.includes(o)))throw Error('Passkeys require exact internal loopback origin configuration');
 return {rpID:'localhost',origins:new Set(config.origins)};
}
// Called even for ordinary recovery when the optional schema exists; never retain a recovered credential.
export async function revokeRecoveredPasskeys(db,one,user){
 const installed=await one(db,"SELECT to_regclass('sd012_credentials') IS NOT NULL AS ready",[]);
 if(installed?.ready){await db.query('DELETE FROM sd012_credentials WHERE user_id=$1',[user.id]);await db.query('DELETE FROM sd012_challenges WHERE account=$1',[user.email]);}
}
export async function passkeyRoute(ctx){
 const {req,res,path,config,body,send,fail,webClient,sessionMatch,emailOf,rate,transaction,one,clock,digest,eligible,lockAccount,cookie,sessionAge,sendCode,pool}=ctx;
 const action=path.slice(root.length),origin=req.headers.origin;
 if(!config||!config.origins.has(origin)||!webClient(req)||req.headers.authorization)fail(404,'Passkeys unavailable');
 if(req.method!=='POST')fail(405,'Method not allowed');
 const b=await body(req),bad=()=>fail(400,'Invalid or expired passkey request');
 const match=sessionMatch(req),session=match?digest('session',match[1]):null;
 const active=db=>one(db,'SELECT u.id,u.email,u.name FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[session,clock()]);
 const signedIn=async()=>{const user=session&&await active(pool);if(!user||req.headers['x-schoolday-expected-account']!==user.id||user.email===DEMO_EMAIL||!eligible('login',user.email))fail(401,'Please sign in again');return user};
 const lockUser=async(db,user)=>{await lockAccount(db,user.email);const current=await active(db);if(!current||current.id!==user.id||!eligible('login',current.email))fail(401,'Please sign in again');return current};
 const cleanup=db=>db.query('DELETE FROM sd012_challenges WHERE expires <= $1',[clock()]);
 await rate('passkey:global',600);
 if(action==='list'){
  const user=await signedIn();
  const credentials=await transaction(async db=>{await lockUser(db,user);return (await db.query('SELECT id,created FROM sd012_credentials WHERE user_id=$1 ORDER BY created,id',[user.id])).rows});
  return send(res,200,{credentials:credentials.map(c=>({id:c.id,created:Number(c.created)}))});
 }
 if(action==='email'){
  const user=await signedIn(),kind=b.action;
  if(!['enroll','remove'].includes(kind)||kind==='remove'&&!validId(b.id)||kind==='enroll'&&b.id!==undefined)bad();
  await rate('passkey:email:'+user.id,3,15*minute);
  const id=randomUUID(),code=String(randomInt(1000000)).padStart(6,'0'),expiresAt=clock()+10*minute;
  await transaction(async db=>{
   await lockUser(db,user);await cleanup(db);
   if(kind==='remove'&&!await one(db,'SELECT id FROM sd012_credentials WHERE id=$1 AND user_id=$2',[b.id,user.id]))bad();
   await db.query('DELETE FROM sd012_challenges WHERE account=$1 AND action IN (\'enroll\',\'remove\')',[user.email]);
   await db.query('INSERT INTO sd012_challenges(id,account,action,session_digest,origin,code_digest,target,expires) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,user.email,kind,session,origin,digest('passkey-email',id+':'+code),b.id??null,expiresAt]);
  });
  try{await sendCode(user.email,code,{kind:'passkey-management',expiresAt})}catch{fail(503,'Unable to send verification code. Try again.')}
  return send(res,200,{requestId:id,expiresAt});
 }
 if(action==='confirm'){
  const user=await signedIn();if(!uuid(b.requestId)||typeof b.code!=='string'||!/^\d{6}$/.test(b.code))bad();
  await rate('passkey:confirm:'+user.id,15,15*minute);
  const result=await transaction(async db=>{
   await lockUser(db,user);
   const row=await one(db,"SELECT * FROM sd012_challenges WHERE id=$1 AND account=$2 AND action IN ('enroll','remove') FOR UPDATE",[b.requestId,user.email]);
   if(!row||row.session_digest!==session||row.origin!==origin||!row.code_digest||Number(row.expires)<=clock()||row.attempts>=5)return null;
   if(!safeEqual(row.code_digest,digest('passkey-email',b.requestId+':'+b.code))){await db.query('UPDATE sd012_challenges SET attempts=attempts+1 WHERE id=$1',[b.requestId]);return null;}
   if(row.action==='remove'){
    await db.query('DELETE FROM sd012_challenges WHERE id=$1',[row.id]);
    const deleted=await db.query('DELETE FROM sd012_credentials WHERE id=$1 AND user_id=$2',[row.target,user.id]);
    return deleted.rowCount?{removed:true}:null;
   }
   const keys=(await db.query('SELECT id FROM sd012_credentials WHERE user_id=$1',[user.id])).rows;
   if(keys.length>=10)return null;
   const options=await generateRegistrationOptions({rpName:'Schoolday',rpID:config.rpID,userName:user.email,userID:Buffer.from(user.id),attestationType:'none',excludeCredentials:keys.map(c=>({id:c.id})),authenticatorSelection:{residentKey:'required',userVerification:'required'}});
   await db.query('UPDATE sd012_challenges SET code_digest=NULL,challenge=$1,expires=$2 WHERE id=$3',[options.challenge,clock()+minute,row.id]);
   return {requestId:row.id,options};
  });
  if(!result)bad();return send(res,200,result);
 }
 if(action==='enroll'){
  const user=await signedIn();if(!uuid(b.requestId))bad();
  await rate('passkey:enroll:'+user.id,15,15*minute);
  const result=await transaction(async db=>{
   await lockUser(db,user);
   const row=await one(db,"SELECT * FROM sd012_challenges WHERE id=$1 AND account=$2 AND action='enroll' FOR UPDATE",[b.requestId,user.email]);
   if(!row||row.session_digest!==session||row.origin!==origin||row.code_digest||!row.challenge)return null;
   await db.query('DELETE FROM sd012_challenges WHERE id=$1',[row.id]);
   if(Number(row.expires)<=clock())return null;
   let verified;try{verified=await verifyRegistrationResponse({response:b.response,expectedChallenge:row.challenge,expectedOrigin:origin,expectedRPID:config.rpID,requireUserVerification:true});}catch{return null}
   const key=verified.registrationInfo?.credential;
   if(!verified.verified||!key||!validId(key.id)||Number(row.expires)<=clock())return null;
   const count=await one(db,'SELECT count(*)::int AS n FROM sd012_credentials WHERE user_id=$1',[user.id]);
   if(count.n>=10)return null;
   const saved=await db.query('INSERT INTO sd012_credentials(id,user_id,public_key,counter,created) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[key.id,user.id,Buffer.from(key.publicKey),key.counter,clock()]);
   return saved.rowCount===1?{enrolled:true}:null;
  });
  if(!result)bad();return send(res,200,result);
 }
 if(action==='login-options'){
  if(match&&await active(pool))fail(403,'Use a signed-out browser');
  const email=emailOf(b.email);if(!email||email===DEMO_EMAIL)bad();
  await rate('passkey:login-options:'+email,10,15*minute);
  await rate('passkey:ip:'+req.socket.remoteAddress,60,15*minute);
  const id=randomUUID(),binding=randomBytes(32).toString('hex'),options=await generateAuthenticationOptions({rpID:config.rpID,userVerification:'required'});
  await transaction(async db=>{
   await lockAccount(db,email);await cleanup(db);
   await db.query("INSERT INTO sd012_challenges(id,account,action,binding_digest,origin,challenge,expires) VALUES($1,$2,'login',$3,$4,$5,$6)",[id,email,digest('passkey-browser',binding),origin,options.challenge,clock()+minute]);
  });
  res.setHeader('Set-Cookie',browserCookie+'='+binding+'; Max-Age=60; Path=/; Secure; HttpOnly; SameSite=Strict');
  return send(res,200,{requestId:id,options});
 }
 if(action==='login'){
  if((match&&await active(pool))||!uuid(b.requestId))bad();
  const binding=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(browserCookie+'='))?.slice(browserCookie.length+1);
  if(!/^[a-f0-9]{64}$/.test(binding||''))bad();
  const pending=await one(pool,"SELECT account FROM sd012_challenges WHERE id=$1 AND action='login'",[b.requestId]);
  if(!pending)bad();
  await rate('passkey:login:'+pending.account,15,15*minute);
  const result=await transaction(async db=>{
   await lockAccount(db,pending.account);
   const row=await one(db,"SELECT * FROM sd012_challenges WHERE id=$1 AND account=$2 AND action='login' FOR UPDATE",[b.requestId,pending.account]);
   if(!row||row.origin!==origin||row.binding_digest!==digest('passkey-browser',binding))return null;
   await db.query('DELETE FROM sd012_challenges WHERE id=$1',[row.id]);
   if(Number(row.expires)<=clock()||!eligible('login',pending.account))return null;
   const response=b.response;
   if(!validId(response?.id)||response.id!==response.rawId)return null;
   const key=await one(db,'SELECT k.*,u.name,u.email FROM sd012_credentials k JOIN users u ON u.id=k.user_id WHERE k.id=$1 AND u.email=$2 FOR UPDATE OF k',[response.id,pending.account]);
   if(!key||response.response?.userHandle!==userHandle(key.user_id))return null;
   let verified;try{verified=await verifyAuthenticationResponse({response,expectedChallenge:row.challenge,expectedOrigin:origin,expectedRPID:config.rpID,requireUserVerification:true,credential:{id:key.id,publicKey:new Uint8Array(key.public_key),counter:Number(key.counter)}})}catch{return null}
   if(!verified.verified||Number(row.expires)<=clock())return null;
   await db.query('UPDATE sd012_credentials SET counter=$1 WHERE id=$2',[verified.authenticationInfo.newCounter,key.id]);
   const token=randomBytes(32).toString('hex'),expiresAt=clock()+sessionAge;
   await db.query('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[digest('session',token),key.user_id,expiresAt]);
   return {token,expiresAt,user:{id:key.user_id,email:key.email,fullName:key.name.toUpperCase()}};
  });
  if(!result)bad();cookie(res,result.token,sessionAge/1000);res.setHeader('Set-Cookie',[res.getHeader('Set-Cookie'),browserCookie+'=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict']);return send(res,200,{...result,token:'cookie'});
 }
 fail(404,'Passkeys unavailable');
}

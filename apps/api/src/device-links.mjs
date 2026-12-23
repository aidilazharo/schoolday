import {randomBytes} from 'node:crypto';

const fresh=()=>randomBytes(32).toString('hex');
const binding='__Host-schoolday_link';
const ttl=120000;

export async function deviceLink({path,req,res,body,fail,send,webClient,sessionMatch,emailOf,
  rate,transaction,one,clock,digest,eligible,lockAccount,cookie,sessionAge}){
  const action=path.slice('/v1/auth/device-link/'.length);
  if(!['start','approve','redeem','revoke'].includes(action))fail(404,'Not found');
  const input=await body(req);
  const invalid=()=>fail(400,'Invalid or expired device link');
  if((action==='redeem'||action==='start')&&(!webClient(req)||req.headers.authorization||sessionMatch(req)))
    fail(403,'Use a signed-out browser');
  if(action==='start'){
    const email=emailOf(input.email);
    if(!email)invalid();
    await rate('link-start:'+req.socket.remoteAddress,30,60000);
    const challenge=fresh(),browser=fresh(),expiresAt=clock()+ttl;
    await transaction(async db=>{
      await db.query('DELETE FROM device_links WHERE expires <= $1',[clock()]);
      await db.query('INSERT INTO device_links(challenge,browser,account,expires) VALUES($1,$2,$3,$4)',
        [digest('link',challenge),digest('browser',browser),digest('account',email),expiresAt]);
    });
    res.setHeader('Set-Cookie',binding+'='+browser+'; Max-Age=120; Path=/; Secure; HttpOnly; SameSite=Strict');
    return send(res,200,{challenge,expiresAt});
  }
  if(typeof input.challenge!=='string'||! /^[a-f0-9]{64}$/.test(input.challenge))invalid();
  const key=digest('link',input.challenge);
  const approve=action==='approve',revoke=action==='revoke';
  let session,browser;
  if(approve||revoke){
    const match=sessionMatch(req);
    if(!match)fail(401,'Please sign in again');
    if(input.confirm!==true)invalid();
    session=digest('session',match[1]);
  }else{
    browser=(req.headers.cookie||'').split(';').map(s=>s.trim())
      .find(s=>s.startsWith(binding+'='))?.slice(binding.length+1);
    if(!browser||!/^[a-f0-9]{64}$/.test(browser))invalid();
  }
  await rate('link-'+action+':'+req.socket.remoteAddress,120,60000);
  const result=await transaction(async db=>{
    if(!approve&&!revoke){
      const link=await one(db,'SELECT approver FROM device_links WHERE challenge=$1 AND browser=$2 AND linked_session IS NULL AND expires>$3',
        [key,digest('browser',browser),clock()]);
      if(!link?.approver)invalid();
      session=link.approver;
    }
    const lookup='SELECT u.email,s.expires FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1';
    const owner=await one(db,lookup,[session]);
    if(!owner||!eligible('login',owner.email))invalid();
    await lockAccount(db,owner.email);
    // Keep logout/recovery serialized with consumption and session creation.
    const current=await one(db,lookup+' FOR UPDATE OF s,u',[session]);
    if(!current||current.email!==owner.email||Number(current.expires)<=clock())invalid();
    const account=digest('account',owner.email);
    const row=await one(db,'SELECT * FROM device_links WHERE challenge=$1 FOR UPDATE',[key]);
    if(!row||row.account!==account||Number(row.expires)<=clock())invalid();
    // Serialize cancellation with redemption under the same account lock.
    if(revoke){
      if(row.approver!==session)invalid();
      if(row.linked_session){
        await db.query('DELETE FROM sessions WHERE digest=$1',[row.linked_session]);
      }else{
        await db.query('DELETE FROM device_links WHERE challenge=$1',[key]);
      }
      return {revoked:true};
    }
    if(row.linked_session)invalid();
    if(approve){
      if(row.approver)invalid();
      await db.query('UPDATE device_links SET approver=$2 WHERE challenge=$1',[key,session]);
      return {approved:true};
    }
    if(row.approver!==session||row.browser!==digest('browser',browser))invalid();
    const token=fresh(),expiresAt=Math.min(clock()+sessionAge,Number(current.expires));
    await db.query('INSERT INTO sessions(digest,user_id,expires) SELECT $1,user_id,$2 FROM sessions WHERE digest=$3',
      [digest('session',token),expiresAt,session]);
    // Retain only digests for targeted revocation until session expiry.
    await db.query('UPDATE device_links SET linked_session=$2,expires=$3 WHERE challenge=$1',
      [key,digest('session',token),expiresAt]);
    return {token,expiresAt};
  });
  if(approve||revoke)return send(res,200,result);
  cookie(res,result.token,Math.floor((result.expiresAt-clock())/1000));
  return send(res,200,{token:'cookie',expiresAt:result.expiresAt});
}

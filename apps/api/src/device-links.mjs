import {randomBytes} from 'node:crypto';

const fresh=()=>randomBytes(32).toString('hex');
const binding='__Host-schoolday_link';
const ttl=120000;
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const browserBinding=req=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(binding+'='))?.slice(binding.length+1);

export async function deviceLink({path,req,res,body,fail,send,webClient,sessionMatch,emailOf,
  rate,transaction,one,clock,digest,eligible,lockAccount,cookie,sessionAge}){
  const action=path.slice('/v1/auth/device-link/'.length);
  if(!['start','approve','redeem','revoke','status','cancel','list','revoke-device'].includes(action))fail(404,'Not found');
  if(req.method!=='POST')fail(405,'Method not allowed');
  const input=await body(req);
  const invalid=()=>fail(400,'Invalid or expired device link');
  if(['redeem','start','status','cancel'].includes(action)){
    if(!webClient(req)||req.headers.authorization)fail(403,'Use a signed-out browser');
    // A revoked cookie is not a signed-in session. Never overwrite a current live session.
    const match=sessionMatch(req);
    if(match&&await transaction(db=>one(db,'SELECT 1 FROM sessions WHERE digest=$1 AND expires>$2',[digest('session',match[1]),clock()])))
      fail(403,'Use a signed-out browser');
  }
  if(action==='start'){
    const email=emailOf(input.email);
    if(!email)invalid();
    await rate('link-start:'+req.socket.remoteAddress,30,60000);
    const challenge=fresh(),browser=fresh(),expiresAt=clock()+ttl;
    const previous=browserBinding(req);
    await transaction(async db=>{
      await db.query('DELETE FROM device_links WHERE expires <= $1',[clock()]);
      if(hex(previous))await db.query('DELETE FROM device_links WHERE browser=$1 AND linked_session IS NULL',[digest('browser',previous)]);
      await db.query('INSERT INTO device_links(challenge,browser,account,expires,management_id) VALUES($1,$2,$3,$4,$5)',
        [digest('link',challenge),digest('browser',browser),digest('account',email),expiresAt,fresh()]);
    });
    res.setHeader('Set-Cookie',binding+'='+browser+'; Max-Age=120; Path=/; Secure; HttpOnly; SameSite=Strict');
    return send(res,200,{challenge,expiresAt});
  }
  if(action==='list'||action==='revoke-device'){
    const match=sessionMatch(req);
    if(!match)fail(401,'Please sign in again');
    if(action==='revoke-device'&&(!hex(input.id)||input.confirm!==true))invalid();
    const session=digest('session',match[1]);
    await rate('link-'+action+':'+req.socket.remoteAddress,120,60000);
    const result=await transaction(async db=>{
      const lookup='SELECT u.id,u.email,s.expires FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1';
      const owner=await one(db,lookup,[session]);
      if(!owner||!eligible('login',owner.email))invalid();
      await lockAccount(db,owner.email);
      const current=await one(db,lookup+' FOR UPDATE OF s,u',[session]);
      if(!current||current.email!==owner.email||Number(current.expires)<=clock())invalid();
      if(req.headers['x-schoolday-expected-account']!==undefined&&req.headers['x-schoolday-expected-account']!==current.id)invalid();
      const account=digest('account',owner.email);
      if(action==='list'){
        const rows=(await db.query('SELECT l.management_id,l.expires,l.linked_session FROM device_links l LEFT JOIN sessions linked ON linked.digest=l.linked_session WHERE l.approver=$1 AND l.account=$2 AND l.expires>$3 AND (l.linked_session IS NULL OR linked.expires>$3) ORDER BY l.expires DESC,l.management_id LIMIT 200',[session,account,clock()])).rows;
        return {devices:rows.map(row=>({id:row.management_id,expiresAt:Number(row.expires),state:row.linked_session?'linked':'approved'}))};
      }
      const row=await one(db,'SELECT challenge,linked_session FROM device_links WHERE management_id=$1 AND approver=$2 AND account=$3 AND expires>$4 FOR UPDATE',[input.id,session,account,clock()]);
      if(!row)invalid();
      if(row.linked_session)await db.query('DELETE FROM sessions WHERE digest=$1',[row.linked_session]);
      else await db.query('DELETE FROM device_links WHERE challenge=$1',[row.challenge]);
      return {revoked:true};
    });
    return send(res,200,result);
  }
  if(action==='status'||action==='cancel'){
    const browser=browserBinding(req);
    if(!hex(browser)||!hex(input.challenge))invalid();
    await rate('link-'+action+':'+req.socket.remoteAddress,120,60000);
    const key=digest('link',input.challenge),bound=digest('browser',browser);
    if(action==='cancel'){
      const result=await transaction(db=>db.query('DELETE FROM device_links WHERE challenge=$1 AND browser=$2 AND linked_session IS NULL',[key,bound]));
      // A stale code in another tab must not clear the fresh browser binding.
      if(result.rowCount===1)res.setHeader('Set-Cookie',binding+'=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict');
      return send(res,200,{cancelled:true});
    }
    const result=await transaction(async db=>{
      const row=await one(db,'SELECT l.approver,l.expires,s.expires AS approver_expires,u.email FROM device_links l LEFT JOIN sessions s ON s.digest=l.approver LEFT JOIN users u ON u.id=s.user_id WHERE l.challenge=$1 AND l.browser=$2 AND l.linked_session IS NULL AND l.expires>$3',[key,bound,clock()]);
      if(!row)invalid();
      if(row.approver&&(!row.email||!eligible('login',row.email)||Number(row.approver_expires)<=clock()))invalid();
      return {state:row.approver?'approved':'pending',expiresAt:Number(row.expires)};
    });
    return send(res,200,result);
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
    const lookup='SELECT u.id,u.email,s.expires FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1';
    const owner=await one(db,lookup,[session]);
    if(!owner||!eligible('login',owner.email))invalid();
    await lockAccount(db,owner.email);
    // Keep logout/recovery serialized with consumption and session creation.
    const current=await one(db,lookup+' FOR UPDATE OF s,u',[session]);
    if(!current||current.email!==owner.email||Number(current.expires)<=clock())invalid();
    if((approve||revoke)&&req.headers['x-schoolday-expected-account']!==undefined&&req.headers['x-schoolday-expected-account']!==current.id)invalid();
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
  res.setHeader('Set-Cookie',[res.getHeader('Set-Cookie'),binding+'=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict']);
  return send(res,200,{token:'cookie',expiresAt:result.expiresAt});
}

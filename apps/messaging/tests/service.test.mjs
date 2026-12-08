import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createService} from '../server.mjs';
import {randomUUID,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
test('verified accounts, one-use OTP, NRIC digest, invite authorization and encrypted relay',async()=>{
 const mail=new Map();let now=Date.now();const s=createService({dbPath:':memory:',secret:'a'.repeat(64),enabled:true,clock:()=>now,sendCode:async(e,c)=>mail.set(e,c)});
 await new Promise(resolve=>s.http.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+s.http.address().port;
 async function req(path,b,token){const r=await fetch(base+path,{method:b===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(b===undefined?{}:{body:JSON.stringify(b)})});return {status:r.status,data:await r.json()}}
 async function register(email,nric){
   const r=await req('/v1/auth/register',{email,nric,fullName:'Fictional Tester',adult:true,consent:true});assert.equal(r.status,200);
   const code=mail.get(email);assert.equal((await req('/v1/auth/verify',{requestId:r.data.requestId,code:code==='000000'?'000001':'000000'})).status,400);
   const a=await req('/v1/auth/verify',{requestId:r.data.requestId,code});assert.equal(a.status,200);assert.equal((await req('/v1/auth/verify',{requestId:r.data.requestId,code})).status,400);return a.data;
 }
 try{
  const a=await register('a@example.invalid','900101010001'),b=await register('b@example.invalid','900101010002'),c=await register('c@example.invalid','900101010003');
  assert.equal(a.expiresAt,now+30*86400000);
  assert.equal((await req('/v1/auth/session',undefined,a.token)).status,200);
  assert.equal(s.db.prepare('SELECT nric_digest FROM users WHERE email=?').get(a.user.email).nric_digest.length,64);
  assert.equal((await req('/v1/auth/register',{email:'d@example.invalid',nric:'900101010001',fullName:'Duplicate',adult:true,consent:true})).status,200);assert.equal(mail.has('d@example.invalid'),false);
  const x=await req('/v1/chat/invite',{email:b.user.email},a.token);assert.equal(x.status,200);const id=x.data.conversationId;
  assert.equal((await req('/v1/chat/join',{conversationId:id},c.token)).status,404);
  assert.equal((await req('/v1/chat/join',{conversationId:id},b.token)).status,200);
  const messageId=randomUUID(),key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(id+'|'+messageId+'|'+a.user.id));
  const payload=Buffer.concat([iv,cipher.update('Hello from phone A'),cipher.final(),cipher.getAuthTag()]).toString('hex');
  const path='/v1/chat/'+id+'/messages';
  assert.equal((await req(path,{id:messageId,ciphertext:payload},a.token)).status,200);
  assert.equal((await req(path,{id:messageId,ciphertext:payload},a.token)).status,200);
  assert.equal((await req(path,undefined,c.token)).status,404);
  const messages=(await req(path,undefined,b.token)).data.messages;assert.equal(messages.length,1);
  const raw=Buffer.from(messages[0].ciphertext,'hex'),dec=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12));dec.setAAD(Buffer.from(id+'|'+messageId+'|'+a.user.id));dec.setAuthTag(raw.subarray(-16));assert.equal(Buffer.concat([dec.update(raw.subarray(12,-16)),dec.final()]).toString(),'Hello from phone A');
  assert.equal((await req('/v1/auth/logout',{},a.token)).status,200);assert.equal((await req(path,undefined,a.token)).status,401);
  const login=await req('/v1/auth/login',{email:b.user.email});assert.equal((await req('/v1/auth/verify',{requestId:login.data.requestId,code:mail.get(b.user.email)})).status,200);
  now=c.expiresAt-1;assert.equal((await req('/v1/auth/session',undefined,c.token)).status,200);
  now++;assert.equal((await req('/v1/auth/session',undefined,c.token)).status,401);
 }finally{s.close()}
});

test('browser session is an HttpOnly cookie, expires after 30 days, and requires an allowed origin',async()=>{
 const origin='https://app.schoolday.my',mail=new Map();let now=Date.now();
 const s=createService({dbPath:':memory:',secret:'b'.repeat(64),enabled:true,origins:[origin],clock:()=>now,sendCode:async(e,c)=>mail.set(e,c)});
 await new Promise(resolve=>s.http.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+s.http.address().port;
 const headers={Origin:origin,'X-Schoolday-Client':'web','Content-Type':'application/json'};
 const post=(path,body,extra={})=>fetch(base+path,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)});
 try{
  const email='browser@example.invalid';
  const start=await post('/v1/auth/register',{email,nric:'900101010012',fullName:'Browser Tester',adult:true,consent:true});
  assert.equal(start.status,200);
  const {requestId}=await start.json();
  const verified=await post('/v1/auth/verify',{requestId,code:mail.get(email)});
  assert.equal(verified.status,200);
  const result=await verified.json();assert.equal(result.token,'cookie');assert.equal(result.expiresAt,now+30*86400000);
  const setCookie=verified.headers.get('set-cookie');
  assert.match(setCookie,/Max-Age=2592000/);assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/Secure/);assert.match(setCookie,/SameSite=Strict/);
  const Cookie=setCookie.split(';')[0];
  const restore=(extra={})=>fetch(base+'/v1/auth/session',{headers:{...headers,Cookie,...extra}});
  assert.equal((await restore()).status,200);
  assert.equal((await restore({Origin:'https://untrusted.example'})).status,403);
  assert.equal((await fetch(base+'/v1/auth/session',{headers:{Cookie}})).status,401);
  const logout=await post('/v1/auth/logout',{},{Cookie});assert.equal(logout.status,200);assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await restore()).status,401);
 }finally{s.close()}
});

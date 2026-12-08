import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createHmac,randomInt,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createWallet,WalletError} from './wallet.mjs';
import {migrate,schemaVersion} from './migrate.mjs';
const TTL=10*60_000, HOUR=3600_000, DAY=24*HOUR;
const SESSION_AGE=30*DAY, COOKIE='__Host-schoolday_session';
const webClient=req=>Boolean(req.headers.origin&&req.headers['x-schoolday-client']==='web');
const sessionMatch=req=>{
  if(req.headers.authorization)return /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization);
  if(!webClient(req))return null;
  return (req.headers.cookie||'').split(';').map(s=>s.trim()).map(s=>/^__Host-schoolday_session=([0-9a-f]{64})$/.exec(s)).find(Boolean)||null;
};
const cookie=(res,token,age)=>res.setHeader('Set-Cookie',COOKIE+'='+token+'; Max-Age='+age+'; Path=/; Secure; HttpOnly; SameSite=Strict');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const emailOf=v=>typeof v==='string'&&v.trim().length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())?v.trim().toLowerCase():null;
const nricOf=v=>typeof v==='string'&&/^(?:\d{12}|\d{6}-\d{2}-\d{4})$/.test(v.trim())?v.trim().replaceAll('-',''):null;
const nameOf=v=>typeof v==='string'&&v.trim().length>=2&&v.trim().length<=120&&!/[\p{Cc}\p{Cf}]/u.test(v)?v.trim():null;
class Problem extends Error {constructor(status,message){super(message);this.status=status}}
const fail=(s,m)=>{throw new Problem(s,m)};
const body=async req=>{
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail(415,'JSON required');
 let size=0,parts=[];for await(const p of req){size+=p.length;if(size>24576)fail(413,'Request too large');parts.push(p)}
 try{const v=JSON.parse(Buffer.concat(parts).toString());if(!v||Array.isArray(v)||typeof v!=='object')throw 0;return v}catch{fail(400,'Invalid request')}
};
export function createService({dbPath,secret,sendCode,origins=[],allowedEmails=null,enabled=false,clock=Date.now,walletOptions={}}){
 if(typeof secret!=='string'||!/^[0-9a-f]{64}$/i.test(secret))throw Error('SCHOOLDAY_AUTH_SECRET must be 32 random bytes in hex');
 const db=new DatabaseSync(dbPath);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
 try{migrate(db)}catch(e){db.close();throw e}
 const wallet=createWallet(db,{...walletOptions,clock});
 const digest=(purpose,v)=>createHmac('sha256',Buffer.from(secret,'hex')).update(purpose+'\0'+v).digest('hex');
 const now=()=>clock();
 const rate=(key,max,window=HOUR)=>{
   const n=now(), bucket=digest('rate',key);
   const row=db.prepare('SELECT count,expires FROM limits WHERE bucket=?').get(bucket);
   if(row&&row.expires>n&&row.count>=max)fail(429,'Too many requests. Try again later.');
   db.prepare('INSERT INTO limits VALUES(?,?,?) ON CONFLICT(bucket) DO UPDATE SET count=excluded.count,expires=excluded.expires').run(bucket,row&&row.expires>n?row.count+1:1,row&&row.expires>n?row.expires:n+window);
 };
 function cleanup(){
   const n=now();
   db.prepare('DELETE FROM challenges WHERE expires<=?').run(n);
   db.prepare('DELETE FROM sessions WHERE expires<=?').run(n);
   db.prepare('DELETE FROM limits WHERE expires<=?').run(n);
   db.prepare('DELETE FROM conversations WHERE recipient IS NULL AND created<?').run(n-DAY);
 }
 const cleanupTimer=setInterval(cleanup,60000);cleanupTimer.unref();
 const eligible=email=>allowedEmails===null||allowedEmails.includes(email);
 const lookup=email=>db.prepare('SELECT * FROM users WHERE email=?').get(email);
 const tokenFor=user=>{
   const token=randomBytes(32).toString('hex'),expiresAt=now()+SESSION_AGE;
   db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest('session',token),user.id,expiresAt);
   return {token,expiresAt,user:{id:user.id,fullName:user.name,email:user.email}};
 };
 const authenticate=req=>{
   const match=sessionMatch(req);
   if(!match)fail(401,'Please sign in again');
   const d=digest('session',match[1]);
   const u=db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=? AND s.expires>?').get(d,now());
   if(!u||!eligible(u.email))fail(401,'Please sign in again');return {u,d};
 };
 const conversation=(id,u,accepted=true)=>{
   if(!UUID.test(id))fail(404,'Conversation unavailable');
   const c=db.prepare('SELECT * FROM conversations WHERE id=?').get(id);
   if(!c||!(c.creator===u.id||c.recipient===u.id)||accepted&&!c.recipient)fail(404,'Conversation unavailable');
   return c;
 };
 const respond=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))};
 async function route(req,res){
   const origin=req.headers.origin;
   if(origin){if(!origins.includes(origin))fail(403,'Origin not allowed');res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Access-Control-Allow-Credentials','true');res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, X-Schoolday-Client');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS')}
   if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
   const path=new URL(req.url,'http://local').pathname;
   if(req.method==='GET'&&path==='/health'){respond(res,200,{status:'ok',registrationEnabled:enabled,schemaVersion});return}
   // Stripe sends signed raw bytes, independent of browser sessions.
   if(req.method==='POST'&&path==='/v1/payments/stripe/webhook'){
     let size=0;const chunks=[];
     for await(const p of req){size+=p.length;if(size>262144)fail(413,'Request too large');chunks.push(p)}
     respond(res,200,wallet.webhook(Buffer.concat(chunks),req.headers['stripe-signature']));return;
   }
   if(!enabled)fail(503,'Schoolday account service is not enabled');
   if(req.method==='POST'&&['/v1/auth/register','/v1/auth/login'].includes(path)){
     const b=await body(req),email=emailOf(b.email),kind=path.endsWith('register')?'register':'login';
     if(!email)fail(400,'Enter a valid email address');
     const name=kind==='register'?nameOf(b.fullName):null,nric=kind==='register'?nricOf(b.nric):null;
     if(kind==='register'&&(!name||!nric||b.adult!==true||b.consent!==true))fail(400,'Full name, 12-digit NRIC and adult pilot consent required');
     rate('auth:global',120);rate('auth:email:'+email,5);
     const nricDigest=nric?digest('nric',nric):null;
     if(nricDigest)rate('auth:nric:'+nricDigest,5);
     const existing=lookup(email),duplicate=nricDigest&&db.prepare('SELECT id FROM users WHERE nric_digest=?').get(nricDigest);
     const canSend=eligible(email)&&(kind==='login'?!!existing:!existing&&!duplicate);
     const id=randomUUID(),code=String(randomInt(0,1_000_000)).padStart(6,'0');
     if(canSend){
       db.prepare('DELETE FROM challenges WHERE email=? AND kind=?').run(email,kind);
       db.prepare('INSERT INTO challenges(id,email,kind,name,nric_digest,code_digest,expires) VALUES(?,?,?,?,?,?,?)').run(id,email,kind,name,nricDigest,digest('otp',id+':'+code),now()+TTL);
       try{await sendCode(email,code)}catch{db.prepare('DELETE FROM challenges WHERE id=?').run(id);fail(503,'Email delivery unavailable. Try again later.')}
     }
     respond(res,200,{requestId:id,message:'If eligible, a login code has been sent.'});return;
   }
   if(req.method==='POST'&&path==='/v1/auth/verify'){
     const b=await body(req);
     if(typeof b.requestId!=='string'||!UUID.test(b.requestId)||typeof b.code!=='string'||!/^\d{6}$/.test(b.code))fail(400,'Invalid or expired code');
     rate('verify:global',600);
     const r=db.prepare('SELECT * FROM challenges WHERE id=?').get(b.requestId);
     if(!r||r.expires<=now()||r.attempts>=5)fail(400,'Invalid or expired code');
     const wanted=Buffer.from(r.code_digest,'hex'),got=Buffer.from(digest('otp',r.id+':'+b.code),'hex');
     if(!timingSafeEqual(wanted,got)){db.prepare('UPDATE challenges SET attempts=attempts+1 WHERE id=?').run(r.id);fail(400,'Invalid or expired code')}
     db.exec('BEGIN IMMEDIATE');
     try{
       db.prepare('DELETE FROM challenges WHERE id=?').run(r.id);
       if(r.kind==='register'){
         if(lookup(r.email)||db.prepare('SELECT id FROM users WHERE nric_digest=?').get(r.nric_digest))fail(400,'Unable to register. Try signing in.');
         db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(randomUUID(),r.name,r.email,r.nric_digest,now());
       }
       const u=lookup(r.email);if(!u||!eligible(u.email))fail(400,'Invalid or expired code');
       const session=tokenFor(u);db.exec('COMMIT');if(webClient(req)){cookie(res,session.token,SESSION_AGE/1000);session.token='cookie';}respond(res,200,session);
     }catch(e){db.exec('ROLLBACK');throw e}return;
   }
   const {u,d}=authenticate(req);
   if(req.method==='GET'&&path==='/v1/auth/session'){
     const expiresAt=db.prepare('SELECT expires FROM sessions WHERE digest=?').get(d).expires;
     respond(res,200,{token:webClient(req)?'cookie':sessionMatch(req)[1],expiresAt,user:{id:u.id,fullName:u.name,email:u.email}});return;
   }
   if(req.method==='GET'&&path==='/v1/wallet'){respond(res,200,wallet.view(u));return}
   if(req.method==='POST'&&path==='/v1/wallet/stripe/checkout'){rate('checkout:'+u.id,5);const b=await body(req);respond(res,200,await wallet.checkout(u,b.packageId));return}
   if(path.startsWith('/v1/wallet/'))fail(404,'This payment or redemption method is not enabled');
   if(req.method==='POST'&&path==='/v1/auth/logout'){db.prepare('DELETE FROM sessions WHERE digest=?').run(d);if(webClient(req))cookie(res,'',0);respond(res,200,{ok:true});return}
   if(req.method==='POST'&&path==='/v1/chat/invite'){
     const b=await body(req),email=emailOf(b.email);
     if(!email||email===u.email||!eligible(email))fail(400,'Recipient unavailable in this pilot');
     rate('invite:'+u.id,20);const id=randomUUID();
     db.prepare('INSERT INTO conversations VALUES(?,?,?,?,?)').run(id,u.id,email,null,now());
     respond(res,200,{conversationId:id});return;
   }
   if(req.method==='POST'&&path==='/v1/chat/join'){
     const b=await body(req),id=b.conversationId;
     if(typeof id!=='string'||!UUID.test(id))fail(404,'Conversation unavailable');
     rate('join:'+u.id,60);
     const c=db.prepare('SELECT * FROM conversations WHERE id=?').get(id);
     if(!c||!(c.creator===u.id||c.target_email===u.email)||(!c.recipient&&c.created<now()-DAY))fail(404,'Conversation unavailable');
     if(c.target_email===u.email&&!c.recipient)db.prepare('UPDATE conversations SET recipient=? WHERE id=? AND recipient IS NULL').run(u.id,id);
     respond(res,200,{conversationId:id});return;
   }
   const match=/^\/v1\/chat\/([0-9a-f-]+)\/messages$/.exec(path);
   if(match){
     const c=conversation(match[1],u,false);
     if(req.method==='GET'){
       rate('read:'+u.id,1800);
       if(!c.recipient){respond(res,200,{accepted:false,messages:[]});return}
       const rows=db.prepare('SELECT id,sender,ciphertext,created FROM messages WHERE conversation=? ORDER BY seq DESC LIMIT 200').all(c.id).reverse();
       respond(res,200,{accepted:true,messages:rows});return;
     }
     if(req.method==='POST'){
       if(!c.recipient)fail(409,'Recipient has not joined yet');
       const b=await body(req);
       if(typeof b.id!=='string'||!UUID.test(b.id)||typeof b.ciphertext!=='string'||!/^[0-9a-f]{58,8248}$/.test(b.ciphertext)||b.ciphertext.length%2)fail(400,'Invalid encrypted message');
       rate('send:'+u.id,240);
       const previous=db.prepare('SELECT conversation,sender,ciphertext FROM messages WHERE id=?').get(b.id);
       if(previous){if(previous.conversation!==c.id||previous.sender!==u.id||previous.ciphertext!==b.ciphertext)fail(409,'Message ID conflict')}
       else db.prepare('INSERT INTO messages(id,conversation,sender,ciphertext,created) VALUES(?,?,?,?,?)').run(b.id,c.id,u.id,b.ciphertext,now());
       respond(res,200,{ok:true});return;
     }
   }
   fail(404,'Not found');
 }
 const http=createServer((req,res)=>{route(req,res).catch(e=>{if(!res.headersSent)respond(res,(e instanceof Problem||e instanceof WalletError)?e.status:500,{error:(e instanceof Problem||e instanceof WalletError)?e.message:'Service unavailable'});else res.end()})});
 http.requestTimeout=15000;http.headersTimeout=10000;
 return {http,db,close:()=>{clearInterval(cleanupTimer);http.close();db.close()}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {SCHOOLDAY_AUTH_SECRET,RESEND_API_KEY,SCHOOLDAY_FROM,SCHOOLDAY_PILOT_ENABLED,SCHOOLDAY_WEB_ORIGINS,SCHOOLDAY_PILOT_EMAILS}=process.env;
 const enabled=SCHOOLDAY_PILOT_ENABLED==='true';
 const allowedEmails=(SCHOOLDAY_PILOT_EMAILS||'').split(',').map(emailOf).filter(Boolean);
 if(enabled&&(!RESEND_API_KEY||!SCHOOLDAY_FROM||allowedEmails.length===0))throw Error('Email configuration and adult pilot allowlist required');
 const sendCode=async(email,code)=>{
   const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:SCHOOLDAY_FROM,to:[email],subject:'Schoolday login code',text:'Your Schoolday login code is '+code+'. It expires in 10 minutes. Do not share it.'}),signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw Error('Mail delivery failed');
 };
 const service=createService({dbPath:process.env.SCHOOLDAY_DB||'schoolday-accounts.sqlite',secret:SCHOOLDAY_AUTH_SECRET,sendCode,enabled,allowedEmails,walletOptions:{stripeKey:process.env.STRIPE_SECRET_KEY,webhookSecret:process.env.STRIPE_WEBHOOK_SECRET,purchaserEmails:(process.env.SCHOOLDAY_PARENT_TEST_EMAILS||'').split(',').map(emailOf).filter(Boolean)},origins:(SCHOOLDAY_WEB_ORIGINS||'').split(',').filter(Boolean)});
 service.http.listen(Number(process.env.PORT||8790),process.env.HOST||'127.0.0.1',()=>console.log('Schoolday identity and encrypted relay ready'));
}

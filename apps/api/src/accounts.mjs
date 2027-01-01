import {worldRoute} from './world-safety.mjs';
import {normalizeInstitutionName} from './institution-names.mjs';
import {passkeyRoute,validatePasskeyFixture,revokeRecoveredPasskeys} from './passkeys.mjs';
import {deviceLink} from './device-links.mjs';
import {parseRoomHistoryCacheIds,parseRoomHistoryCursor,readInstitutionHistoryPage,reconcileRoomHistoryCache} from './institution-history.mjs';
import {parseChatDeltaCursor,parseChatHistoryCursor,readChatDelta,readChatHistoryPage,readChatSyncSnapshot} from './chat-history.mjs';
import {createHmac,randomInt,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {bankVersion,scoredQuestion,publicQuestion,answerText} from './quick-quiz.mjs';
import {storageRoute,disabledStorage} from './storage.mjs';
import {subgroupRoute} from './subgroups.mjs';
import {joinedRoomMetadataRoute} from './joined-room-metadata.mjs';
import {roomCallRoute} from './room-calls.mjs';
import {messageActionRoute,messageActionsReady,visibleToMember,reactionSelect} from './room-message-actions.mjs';
import {roomModerationRoute} from './room-moderation.mjs';
import {classNoticeOfficialRoom,classNoticeReadiness,classNoticeRoute} from './class-notice.mjs';
import {roomPollRoute} from './room-polls.mjs';
import {groupPhotoRoute} from './group-photos.mjs';
import {communityRoute} from './community-groups.mjs';
import {activityBalance,activityRoute} from './activity-games.mjs';
import {awardsRoute} from './awards.mjs';
import {meRoute} from './me.mjs';
import {profileCopyRoot,profileCopyRoute} from './profile-copy.mjs';
import {notificationRoute,enqueueMessage} from './notifications.mjs';
import {paymentRoute,paymentWebhook} from './payments.mjs';
import {learnRoute} from './learn.mjs';
import {institutionAccessRoute} from './institution-access.mjs';
import {roomSenderPublicProfile} from './leaderboard.mjs';
import {roomSenderAvatar} from './avatars.mjs';
import {roomFriendRoute,acceptedFriend} from './room-friends.mjs';
import {registrationIdentity,validRegistrationBirthplace} from './private-identity.mjs';
import {issueLoginCode,readLoginCodeDigest,promoteRegistrationCode,issueDemoLoginCode,isDemoChallenge,configuredDemoCode,DEMO_EMAIL,DEMO_USER_ID} from './login-code.mjs';
const HOUR=3600000, DAY=24*HOUR, TTL=30*DAY;
const RECOVERY_TTL=10*60*1000;
const SESSION_AGE=30*DAY, COOKIE='__Host-schoolday_session';
const webClient=req=>Boolean(req.headers.origin&&req.headers['x-schoolday-client']==='web');
const sessionMatch=req=>{
  if(req.headers.authorization)return /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization);
  if(!webClient(req))return null;
  return (req.headers.cookie||'').split(';').map(s=>s.trim()).map(s=>/^__Host-schoolday_session=([0-9a-f]{64})$/.exec(s)).find(Boolean)||null;
};
const cookie=(res,token,age)=>res.setHeader('Set-Cookie',COOKIE+'='+token+'; Max-Age='+age+'; Path=/; Secure; HttpOnly; SameSite=Strict');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const emailOf=v=>typeof v==='string'&&v.trim().length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())?v.trim().toLowerCase():null;
const nricOf=v=>typeof v==='string'&&/^(?:\d{12}|\d{6}-\d{2}-\d{4})$/.test(v.trim())?v.trim().replaceAll('-',''):null;
const nameOf=v=>typeof v==='string'&&v.trim().length>=2&&v.trim().length<=120&&!/[\p{Cc}\p{Cf}]/u.test(v)?v.trim().toUpperCase():null;
class Problem extends Error {constructor(status,message){super(message);this.status=status}}
const fail=(s,m)=>{throw new Problem(s,m)};
async function body(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail(415,'JSON required');
  let size=0;const chunks=[];
  // Bound input without logging or returning it. Close oversized requests.
  for await(const chunk of req){size+=chunk.length;if(size>24576)fail(413,'Request too large');chunks.push(chunk)}
  try{const value=JSON.parse(Buffer.concat(chunks).toString());if(!value||Array.isArray(value)||typeof value!=='object')throw Error();return value}catch{fail(400,'Invalid request')}
}
export function createAccountRoutes({worldSigningKey=null,passkeyFixture=false,deviceLinkEnabled=false,pool,secret,sendCode,allowedEmails=[],origins=[],registrationEnabled=true,registrationMode='allowlist',restrictLogin=true,messagingEnabled=false,institutionRoomsEnabled=false,directory=null,storage=disabledStorage,clock=Date.now,ownerExportEnabled=false,profileCopyEnabled=false,supportDiagnosticsEnabled=false,classNoticeEnabled=false,worldCutover=false,offlineRoomMetadataEnabled=false}){
  if(!/^[0-9a-f]{64}$/i.test(secret||'')||typeof sendCode!=='function')throw Error('Account authentication configuration invalid');
  const allow=new Set(allowedEmails.map(emailOf).filter(Boolean));
  if(!['public','allowlist','closed'].includes(registrationMode)||registrationEnabled&&registrationMode==='closed')throw Error('Invalid registration mode');
  if(((registrationEnabled&&registrationMode==='allowlist')||restrictLogin)&&!allow.size)throw Error('Adult account allowlist required');
  const eligible=(kind,email)=>{
    if(email===DEMO_EMAIL&&!configuredDemoCode({email,kind,userId:DEMO_USER_ID}))return false;
    return kind==='register'?registrationEnabled&&(registrationMode==='public'||allow.has(email)):!restrictLogin||allow.has(email);
  };
  const passkeyConfig=validatePasskeyFixture(passkeyFixture,origins);
  const allowedOrigins=new Set(origins.map(v=>v.trim()).filter(Boolean));
  const digest=(purpose,value)=>createHmac('sha256',Buffer.from(secret,'hex')).update(purpose+'\0'+value).digest('hex');
  const transaction=async fn=>{const db=await pool.connect();try{await db.query('BEGIN');const result=await fn(db);await db.query('COMMIT');return result}catch(error){await db.query('ROLLBACK').catch(()=>{});throw error}finally{db.release()}};
  const rate=async(key,max,window=HOUR)=>{
    const now=clock();
    const r=await pool.query(`INSERT INTO limits(bucket,count,expires) VALUES($1,1,$2)
      ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN limits.expires<=$3 THEN 1 ELSE limits.count+1 END,
      expires=CASE WHEN limits.expires<=$3 THEN excluded.expires ELSE limits.expires END
      WHERE limits.expires<=$3 OR limits.count<$4 RETURNING count`,[digest('rate',key),now+window,now,max]);
    if(!r.rowCount)fail(429,'Too many requests. Try again later.');
  };
  const lockAccount=(db,email)=>db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['schoolday-auth:'+email]);
  const one=async(db,sql,args)=>(await db.query(sql,args)).rows[0];
  const send=(res,status,data)=>{if(res.headersSent||res.destroyed||res.writableEnded)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))};
  const route=async function route(req,res,path){
    let joinTrace=null,joinTimer;
    const stage=name=>{if(!joinTrace)return;if(joinTrace.expired)fail(503,'Group joining timed out. Retry safely.');joinTrace.stage=name;};
    try{
      const origin=req.headers.origin;
      if(origin){if(!allowedOrigins.has(origin))fail(403,'Origin not allowed');res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Access-Control-Allow-Credentials','true');res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, X-Schoolday-Client, X-Schoolday-Filename, X-Schoolday-Expected-Account');res.setHeader('Access-Control-Allow-Methods','GET, POST, DELETE, OPTIONS')}
      if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
      if(path==='/v1/payments/stripe/webhook')return await paymentWebhook({req,res,pool,one,transaction,send,fail,clock});
      if(path.startsWith('/v1/storage/')){
        if(!storage.available)fail(503,'Private storage is unavailable');
        const match=sessionMatch(req);
        if(!match)fail(401,'Please sign in again');
        const u=await one(pool,'SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[digest('session',match[1]),clock()]);
        if(!u||!eligible('login',u.email))fail(401,'Please sign in again');
        return await storageRoute({req,res,path,storage,user:u,pool,transaction,rate,one,send,fail,clock});
      }
      if(path.startsWith('/v1/rooms/')){
        if(!institutionRoomsEnabled)fail(503,'Institution rooms are not enabled');
        const match=sessionMatch(req);
        if(!match)fail(401,'Please sign in again');
        if(path==='/v1/rooms/community/join'&&req.method==='POST'){
          joinTrace={reference:randomUUID(),stage:'session-lookup',started:Date.now(),expired:false};
          console.info('Schoolday community join received reference='+joinTrace.reference);
          joinTimer=setTimeout(()=>{
            joinTrace.expired=true;
            console.error('Schoolday community join failed [database-timeout] stage='+joinTrace.stage+' elapsed_ms='+(Date.now()-joinTrace.started)+' reference='+joinTrace.reference);
            send(res,503,{error:'Group joining timed out. Retry safely.',reference:joinTrace.reference});
          },7000);
          joinTimer.unref();
        }
        const u=await one(pool,'SELECT u.id,u.email,s.expires FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[digest('session',match[1]),clock()]);
        if(!u||!eligible('login',u.email))fail(401,'Please sign in again');
        // Bind text operations to the initiating account and recheck the
        // exact session inside the transaction, after any delayed rate check.
        const roomTextRoute=/^\/v1\/rooms\/[a-zA-Z0-9_-]{1,100}\/(?:history-search|messages(?:\/[0-9a-f-]{36}\/actions)?)$/.test(path);
        const expectedRoomAccount=req.headers['x-schoolday-expected-account'];
        if(roomTextRoute&&expectedRoomAccount!==undefined&&expectedRoomAccount!==u.id)fail(409,'Account changed; reopen Schoolday.');
        const requireRoomSession=async db=>{
          if(!await one(db,'SELECT 1 FROM sessions WHERE digest=$1 AND user_id=$2 AND expires>$3',[digest('session',match[1]),u.id,clock()]))fail(401,'Please sign in again');
        };
        const roomTextTransaction=fn=>transaction(async db=>{
          // Same account lock as recovery, revoke-others, device revocation and logout.
          // The sessions table intentionally has no runtime UPDATE privilege.
          await lockAccount(db,u.email);
          await requireRoomSession(db);
          const result=await fn(db);
          await requireRoomSession(db);
          return result;
        });
        if(await joinedRoomMetadataRoute({path,req,res,user:u,transaction,rate,body,send,fail,clock,currentDigest:digest('session',match[1]),digest,lockAccount,offlineRoomMetadataEnabled}))return;
        if(path==='/v1/rooms/list'&&req.method==='GET'){
          const expected=req.headers['x-schoolday-expected-account'];
          if(expected!==undefined&&expected!==u.id)fail(409,'Account changed; reopen Schoolday.');
          await rate('rooms:list:'+u.id,300);
          const actionsReady=await messageActionsReady(pool);
          // Hint only, not authorization. Without schema/grants the unchanged
          // ordinary authenticated room list remains available.
          const noticeCandidate=classNoticeEnabled===true&&await classNoticeReadiness(pool,one).catch(()=>false)
            ?`(${classNoticeOfficialRoom} AND m.role IN ('student','teacher')) AS class_notice_candidate,`:'';
          const rows=(await pool.query(
            `SELECT r.id,r.name,r.kind,r.community_group,i.id AS institution_id,i.name AS institution_name,i.kind AS institution_kind,i.logo_key,m.role,m.can_post,${noticeCandidate}last.id AS last_id,last.body AS last_body,last.sender_id AS last_sender,last.name AS last_name,last.created AS last_created FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id LEFT JOIN LATERAL (SELECT x.id,left(x.body,160) AS body,x.sender_id,s.name,x.created FROM institution_room_messages x JOIN users s ON s.id=x.sender_id WHERE x.room_id=r.id AND NOT x.hidden${actionsReady?visibleToMember:''} ORDER BY x.seq DESC LIMIT 1) last ON true WHERE m.user_id=$1 AND m.active AND r.active AND i.active ORDER BY last.created DESC NULLS LAST,i.name,r.kind,r.name,r.id LIMIT 500`,[u.id])).rows;
          return send(res,200,{rooms:rows.map(r=>({id:r.id,name:r.community_group?normalizeInstitutionName(r.name,r.institution_kind):r.name,kind:r.kind,institutionId:r.institution_id,institutionName:normalizeInstitutionName(r.institution_name,r.institution_kind),institutionKind:r.institution_kind,logoKey:r.logo_key,role:r.role,canPost:r.can_post,...(r.class_notice_candidate===true?{classNoticeCandidate:true}:{}),lastMessage:r.last_id?{id:r.last_id,text:r.last_body,senderName:r.last_name,own:r.last_sender===u.id,created:Number(r.last_created)}:null}))});
        }
        if(await roomFriendRoute({path,req,res,user:u,pool,one,body,transaction,rate,send,fail,clock,messagingEnabled}))return;
        const senderAvatar=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/messages\/([0-9a-f-]{36})\/avatar$/.exec(path);
        if(senderAvatar&&req.method==='GET'){
          await rate('rooms:avatar:'+u.id,1200);
          const image=await roomSenderAvatar({pool,one,storage,viewerId:u.id,roomId:senderAvatar[1],messageId:senderAvatar[2]});
          return send(res,200,{image});
        }
        const senderProfile=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/messages\/([0-9a-f-]{36})\/profile$/.exec(path);
        if(senderProfile&&req.method==='GET'){
          await rate('rooms:profile:'+u.id,120);
          const ready=await one(pool,"SELECT to_regclass('leaderboard_members') IS NOT NULL AS ready",[]);
          if(!ready?.ready)fail(503,'Public profile unavailable');
          const verifiedAdults=new Set((process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean));
          const profile=await roomSenderPublicProfile({pool,viewerId:u.id,roomId:senderProfile[1],messageId:senderProfile[2],sessionKey:digest('session',match[1]),verifiedAdults});
          if(!profile)fail(404,'Public profile unavailable');
          return send(res,200,{profile});
        }
        if(await messageActionRoute({req,res,path,user:u,pool,transaction:roomTextTransaction,rate,one,send,fail,body}))return;
        if(await roomCallRoute({req,res,path,user:u,pool,transaction,rate,one,send,fail,body,clock,currentDigest:digest('session',match[1])}))return;
        if(await subgroupRoute({req,res,path,user:u,pool,transaction,rate,one,send,fail,body,clock}))return;
        if(await roomModerationRoute({path,req,res,user:u,pool,one,body,rate,send,fail,clock}))return;
        if(await classNoticeRoute({path,req,res,user:u,pool,one,body,rate,send,fail,clock,currentDigest:digest('session',match[1]),classNoticeEnabled}))return;
        if(await roomPollRoute({req,res,path,user:u,pool,transaction,rate,one,send,fail,body,clock,storage}))return;
        if(await groupPhotoRoute({req,res,path,user:u,pool,transaction,rate,one,send,fail,body,clock,storage}))return;
        if(await communityRoute({req,res,path,u,pool,transaction,rate,one,send,fail,body,clock,directory,stage}))return;
        const roomCache=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/history-cache-reconcile$/.exec(path);
        if(roomCache){
          if(req.method!=='POST')fail(405,'Method not allowed');
          // A cookie may now authenticate another member of this same room.
          // Bind decisions to the owner of the candidate cache before reading IDs.
          const expectedAccount=req.headers['x-schoolday-expected-account'];
          if(typeof expectedAccount!=='string'||!expectedAccount)fail(400,'Expected account is required for room cache reconciliation');
          if(expectedAccount!==u.id)fail(409,'Account changed; reopen Schoolday before reconciling room history.');
          const ids=parseRoomHistoryCacheIds(await body(req));
          if(!ids)fail(400,'Invalid room cache reconciliation request');
          await rate('rooms:history-cache-reconcile:'+u.id,120);
          if(!await messageActionsReady(pool))fail(503,'Room history reconciliation is unavailable');
          const result=await reconcileRoomHistoryCache(pool.query.bind(pool),{room:roomCache[1],userId:u.id,sessionDigest:digest('session',match[1]),now:clock(),ids});
          if(!result)fail(404,'Room unavailable');
          return send(res,200,result);
        }
        const roomSearch=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/history-search$/.exec(path);
        if(roomSearch){
          if(req.method!=='POST')fail(405,'Method not allowed');
          const b=await body(req);
          const search=typeof b.query==='string'?b.query.trim().replace(/\s+/gu,' '):'';
          if(!search||Buffer.byteLength(search)>320||search.split(' ').length>16||(b.before!=null&&typeof b.before!=='string'))fail(400,'Invalid room search');
          await rate('rooms:history-search:'+u.id,600);
          if(!await messageActionsReady(pool))fail(503,'Room history search is unavailable');
          const id=roomSearch[1],before=b.before==null?null:parseRoomHistoryCursor(digest,id,b.before,search);
          if(b.before!=null&&before===null)fail(400,'Invalid room search cursor');
          const result=await roomTextTransaction(db=>readInstitutionHistoryPage(db.query.bind(db),{digest,room:id,userId:u.id,before,search}));
          if(!result)fail(404,'Room unavailable');
          return send(res,200,result);
        }
        const matchRoom=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/messages$/.exec(path);
        if(!matchRoom)fail(404,'Room unavailable');
        const id=matchRoom[1];
        if(req.method==='GET'){
          await rate('rooms:read:'+u.id,1000);
          const actionsReady=await messageActionsReady(pool);
          const search=new URL(req.url||'/', 'http://localhost').searchParams;
          if(search.has('page')||search.has('before')){
            if(search.getAll('page').length!==1||search.get('page')!=='1'||search.getAll('before').length>1)fail(400,'Invalid room history page');
            const before=search.has('before')?parseRoomHistoryCursor(digest,id,search.get('before')):null;
            if(search.has('before')&&before===null)fail(400,'Invalid room history cursor');
            if(actionsReady){
              const page=await roomTextTransaction(db=>readInstitutionHistoryPage(db.query.bind(db),{digest,room:id,userId:u.id,before}));
              if(!page)fail(404,'Room unavailable');
              return send(res,200,page);
            }
            if(before!==null)fail(503,'Room history is unavailable');
          }
          // Membership and active institution checked in the same statement as message retrieval.
          const result=await roomTextTransaction(async db=>(await db.query(
            `SELECT a.id,a.name,a.body,a.created,a.sender_id${actionsReady?',a.reactions':''} FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id LEFT JOIN LATERAL (SELECT x.id,s.name,x.body,x.created,x.sender_id,x.seq${actionsReady?reactionSelect:''} FROM institution_room_messages x JOIN users s ON s.id=x.sender_id WHERE x.room_id=r.id AND NOT x.hidden${actionsReady?visibleToMember:''} ORDER BY x.seq DESC LIMIT 100) a ON true WHERE m.user_id=$1 AND r.id=$2 AND m.active AND r.active AND i.active ORDER BY a.seq ASC`,[u.id,id])).rows);
          if(!result.length)fail(404,'Room unavailable');
          return send(res,200,{messages:result.filter(r=>r.id!==null).map(r=>({id:r.id,senderName:r.name,own:r.sender_id===u.id,text:r.body,created:Number(r.created),reactions:r.reactions??[]})),messageActions:actionsReady});
        }
        if(req.method==='POST'){
          const b=await body(req),text=typeof b.text==='string'?b.text.trim():'';
          if(typeof b.id!=='string'||!uuid.test(b.id)||!text||Buffer.byteLength(text)>4096)fail(400,'Invalid message');
          await rate('rooms:send:'+u.id,120);
          await roomTextTransaction(async db=>{
            const member=await one(db,'SELECT m.can_post FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.user_id=$1 AND r.id=$2 AND m.active AND r.active AND i.active FOR SHARE OF m',[u.id,id]);
            if(!member)fail(404,'Room unavailable');
            if(!member.can_post)fail(403,'This room is read-only for your account');
            const inserted=await db.query('INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) SELECT $1,$2,$3,$4,$5 FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.room_id=$2 AND m.user_id=$3 AND m.active AND m.can_post AND r.active AND i.active ON CONFLICT(id) DO NOTHING',[b.id,id,u.id,text,clock()]);
            const old=await one(db,'SELECT room_id,sender_id,body FROM institution_room_messages WHERE id=$1',[b.id]);
            if(!old)fail(404,'Room unavailable');
            if(old.room_id!==id||old.sender_id!==u.id||old.body!==text)fail(409,'Message ID conflict');
            if(inserted.rowCount)await enqueueMessage(db,'group',b.id,u.id,id,clock());
          });
          return send(res,200,{ok:true});
        }
        fail(405,'Method not allowed');
      }
      if(path.startsWith('/v1/chat/')){
        if(!messagingEnabled)fail(503,'Private messaging is currently unavailable');
        const match=sessionMatch(req);
        if(!match)fail(401,'Please sign in again');
        const u=await one(pool,'SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[digest('session',match[1]),clock()]);
        if(!u||!eligible('login',u.email))fail(401,'Please sign in again');
        const expected=req.headers['x-schoolday-expected-account'];
        if(expected!==undefined&&expected!==u.id)fail(409,'Account changed; reopen Schoolday.');
        // Account lock precedes the existing contact/conversation locks. All
        // application session retirement paths use the account lock.
        const requireChatSession=async db=>{
          if(!await one(db,'SELECT 1 FROM sessions WHERE digest=$1 AND user_id=$2 AND expires>$3',[digest('session',match[1]),u.id,clock()]))
            fail(401,'Please sign in again');
        };
        const chatTransaction=fn=>transaction(async db=>{
          await lockAccount(db,u.email);
          await requireChatSession(db);
          const result=await fn(db);
          await requireChatSession(db);
          return result;
        });
        if(path==='/v1/chat/list'&&req.method==='GET'){
          await rate('chat:list:'+u.id,300);
          // List only conversations between accepted friends; never expose their email from a room-profile invitation.
          const rows=(await pool.query(`
            SELECT c.id,c.creator,c.recipient,c.created,target.id AS target_id,
                   CASE WHEN c.creator=$1 THEN target.name ELSE sender.name END AS peer_email,
                   COALESCE(last_message.created,c.created) AS activity
            FROM conversations c JOIN users sender ON sender.id=c.creator
            JOIN users target ON target.id=c.recipient OR (c.recipient IS NULL AND target.email=c.target_email)
            JOIN connect_contacts f ON f.status='accepted' AND ((f.requester_id=c.creator AND f.recipient_id=target.id) OR (f.recipient_id=c.creator AND f.requester_id=target.id))
            LEFT JOIN LATERAL (SELECT created FROM messages WHERE conversation=c.id ORDER BY seq DESC LIMIT 1) last_message ON true
            WHERE (c.creator=$1 OR c.recipient=$1 OR (c.recipient IS NULL AND c.target_email=$2))
              AND (c.recipient IS NOT NULL OR c.created >= $3)
            ORDER BY activity DESC,c.id LIMIT 200
          `,[u.id,u.email,clock()-DAY])).rows;
          const visible=[];for(const c of rows)if(await acceptedFriend(pool,one,c.creator,c.target_id))visible.push(c);
          return send(res,200,{conversations:visible.map(c=>({id:c.id,peerEmail:c.peer_email,accepted:Boolean(c.recipient),incoming:c.creator!==u.id,updated:Number(c.activity)}))});
        }
        if(path==='/v1/chat/invite'&&req.method==='POST'){
          const b=await body(req),email=emailOf(b.email);
          if(!email||email===u.email)fail(400,'Invalid recipient');
          await rate('chat:invite:'+u.id,20);
          const id=randomUUID();
          await chatTransaction(async db=>{
            const target=await one(db,'SELECT id,email FROM users WHERE email=$1',[email]);
            if(!target)fail(403,'An accepted friend is required');
            await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['contact:'+ [u.id,target.id].sort().join(':')]);
            await requireChatSession(db);
            if(!await acceptedFriend(db,one,u.id,target.id))fail(403,'An accepted friend is required');
            await db.query('INSERT INTO conversations(id,creator,target_email,created) VALUES($1,$2,$3,$4)',[id,u.id,email,clock()]);
          });
          return send(res,200,{conversationId:id});
        }
        if(path==='/v1/chat/join'&&req.method==='POST'){
          const b=await body(req),id=b.conversationId;
          if(typeof id!=='string'||!uuid.test(id))fail(404,'Conversation unavailable');
          await rate('chat:join:'+u.id,60);
          await chatTransaction(async db=>{
            const c=await one(db,'SELECT * FROM conversations WHERE id=$1 FOR UPDATE',[id]);
            await requireChatSession(db);
            if(!c||!(c.creator===u.id||c.recipient===u.id||c.target_email===u.email)||(!c.recipient&&Number(c.created)<clock()-DAY))fail(404,'Conversation unavailable');
            const target=c.recipient?{id:c.recipient}:await one(db,'SELECT id FROM users WHERE email=$1',[c.target_email]);
            if(!target||!await acceptedFriend(db,one,c.creator,target.id))fail(403,'An accepted friend is required');
            if(c.target_email===u.email&&!c.recipient)await db.query('UPDATE conversations SET recipient=$1 WHERE id=$2',[u.id,id]);
          });
          return send(res,200,{conversationId:id});
        }
        const m=/^\/v1\/chat\/([0-9a-f-]+)\/messages$/.exec(path);
        if(!m||!uuid.test(m[1]))fail(404,'Conversation unavailable');
        const c=await one(pool,'SELECT id,creator,recipient FROM conversations WHERE id=$1 AND (creator=$2 OR recipient=$2)',[m[1],u.id]);
        if(!c)fail(404,'Conversation unavailable');
        if(req.method==='GET'){
          await rate('chat:read:'+u.id,1800);
          if(!c.recipient)return send(res,200,{accepted:false,messages:[]});
          const search=new URL(req.url||'/', 'http://localhost').searchParams;
          const after=search.has('after')?parseChatDeltaCursor(digest,c.id,u.id,search.get('after')):null;
          const before=search.has('before')?parseChatHistoryCursor(digest,c.id,search.get('before')):null;
          if(search.has('sync')&&(search.getAll('sync').length!==1||search.get('sync')!=='1'||search.has('after')||search.has('page')||search.has('before')))
            fail(400,'Invalid chat sync snapshot');
          if(search.has('after')&&(search.getAll('after').length!==1||after===null||search.has('before')||search.has('page')))
            fail(400,'Invalid chat sync cursor');
          if((search.has('page')||search.has('before'))&&(search.getAll('page').length!==1||search.get('page')!=='1'||search.getAll('before').length>1))
            fail(400,'Invalid chat history page');
          if(search.has('before')&&before===null)fail(400,'Invalid chat history cursor');
          const inbox=await chatTransaction(async db=>{
            // Use the same lock as message sends and contact transitions. A
            // later sequence cannot become visible before a lower sequence
            // in this conversation, and blocks are checked before every poll.
            await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['contact:'+ [c.creator,c.recipient].sort().join(':')]);
            await requireChatSession(db);
            if(!await acceptedFriend(db,one,c.creator,c.recipient))fail(403,'An accepted friend is required');
            const query=db.query.bind(db);
            if(after!==null){
              const delta=await readChatDelta(query,{digest,conversation:c.id,userId:u.id,after});
              if(delta===null)fail(400,'Chat sync cursor expired; reload the latest page');
              return delta;
            }
            if(search.has('sync'))return readChatSyncSnapshot(query,{digest,conversation:c.id,userId:u.id});
            if(search.has('page'))return readChatHistoryPage(query,{digest,conversation:c.id,userId:u.id,before});
            const rows=(await query('SELECT id,sender,ciphertext,created FROM messages WHERE conversation=$1 ORDER BY seq DESC LIMIT 200',[c.id])).rows.reverse();
            return {messages:rows.map(r=>({...r,created:Number(r.created)}))};
          });
          return send(res,200,{accepted:true,peerId:c.creator===u.id?c.recipient:c.creator,...inbox});
        }
        if(req.method==='POST'){
          if(!c.recipient)fail(409,'Recipient has not joined');
          const b=await body(req);
          if(typeof b.id!=='string'||!uuid.test(b.id)||typeof b.ciphertext!=='string'||!/^[0-9a-f]{58,8248}$/.test(b.ciphertext)||b.ciphertext.length%2)fail(400,'Invalid encrypted message');
          await rate('chat:send:'+u.id,240);
          await chatTransaction(async db=>{
            await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['contact:'+ [c.creator,c.recipient].sort().join(':')]);
            await requireChatSession(db);
            if(!await acceptedFriend(db,one,c.creator,c.recipient))fail(403,'An accepted friend is required');
            const inserted=await db.query('INSERT INTO messages(id,conversation,sender,ciphertext,created) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING',[b.id,c.id,u.id,b.ciphertext,clock()]);
            const old=await one(db,'SELECT conversation,sender,ciphertext FROM messages WHERE id=$1',[b.id]);
            if(!old||old.conversation!==c.id||old.sender!==u.id||old.ciphertext!==b.ciphertext)fail(409,'Message ID conflict');
            if(inserted.rowCount)await enqueueMessage(db,'private',b.id,u.id,c.id,clock());
          });
          return send(res,200,{ok:true});
        }
        fail(405,'Method not allowed');
      }
      if(path==='/v1/auth/session'&&req.method==='GET'){
        const match=sessionMatch(req);if(!match)fail(401,'Please sign in again');
        const u=await one(pool,'SELECT u.id,u.name,u.email,s.expires FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[digest('session',match[1]),clock()]);
        if(!u||!eligible('login',u.email))fail(401,'Please sign in again');
        return send(res,200,{token:webClient(req)?'cookie':match[1],expiresAt:Number(u.expires),user:{id:u.id,fullName:u.name.toUpperCase(),email:u.email}});
      }
      if(path==='/v1/auth/me/identity-preview'&&req.method==='POST'){
        const match=sessionMatch(req);if(!match)fail(401,'Please sign in again');
        const u=await one(pool,'SELECT u.id,u.email,u.nric_digest FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[digest('session',match[1]),clock()]);
        if(!u||!eligible('login',u.email))fail(401,'Please sign in again');
        await rate('me:identity-preview:'+u.id,5);
        const b=await body(req),nric=nricOf(b.nric);
        const expected=Buffer.from(u.nric_digest||'','hex'),actual=nric?Buffer.from(digest('nric',nric),'hex'):Buffer.alloc(0);
        if(!nric||expected.length!==32||actual.length!==expected.length||!timingSafeEqual(expected,actual))fail(400,'Enter the NRIC used during your registration.');
        const profile=Number.isInteger(b.birthYear)?registrationIdentity(nric,b.birthYear,new Date(clock())):null;
        if(!profile)fail(400,'Confirm the full birth year and valid NRIC birth date.');
        // Match the registration digest and require an unambiguous adult date; never store raw NRIC or date of birth.
        const adultConfirmed=profile.age>=18 && registrationIdentity(nric,undefined,new Date(clock()))!==null;
        await pool.query('UPDATE users SET nric_adult_confirmed=$2 WHERE id=$1',[u.id,adultConfirmed]);
        const birthDate=`${nric.slice(4,6)}/${nric.slice(2,4)}/${b.birthYear}`;
        return send(res,200,{profile:{...profile,birthDate},adult:profile.age>=18,registrationMatched:true,adultAgeConfirmed:adultConfirmed});
      }
      if(path.startsWith('/v1/auth/institution-access/')){
        const match=sessionMatch(req);if(!match)fail(401,'Please sign in again');
        const currentDigest=digest('session',match[1]);
        const user=await one(pool,'SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[currentDigest,clock()]);
        if(!user||!eligible('login',user.email))fail(401,'Please sign in again');
        if(!institutionRoomsEnabled)fail(503,'Institution access is not enabled');
        if(path==='/v1/auth/institution-access/world')return await worldRoute({req,res,user,body,transaction,rate,send,fail,clock,currentDigest},worldSigningKey);
        return await institutionAccessRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,lockAccount,currentDigest});
      }
      if(path==='/v1/auth/activity-points'||path.startsWith('/v1/auth/games/tic/')||path.startsWith('/v1/auth/awards/')||path.startsWith('/v1/auth/me/')||path.startsWith('/v1/auth/learn/')||path.startsWith('/v1/auth/notifications')||path.startsWith('/v1/auth/payments')){
        const match=sessionMatch(req);if(!match)fail(401,'Please sign in again');
        const user=await one(pool,'SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[digest('session',match[1]),clock()]);
        if(!user||!eligible('login',user.email))fail(401,'Please sign in again');
        if(path===profileCopyRoot||path.startsWith(profileCopyRoot+'/'))return await profileCopyRoute({path,req,res,user,one,body,transaction,rate,send,fail,clock,lockAccount,currentDigest:digest('session',match[1]),digest,sendCode,profileCopyEnabled,ownerExportEnabled});
        return await (path.startsWith('/v1/auth/payments')?paymentRoute:path.startsWith('/v1/auth/notifications')?notificationRoute:path.startsWith('/v1/auth/learn/')?learnRoute:path.startsWith('/v1/auth/me/')?meRoute:path.startsWith('/v1/auth/awards/')?awardsRoute:activityRoute)({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,storage,directory,lockAccount,supportDiagnosticsEnabled,worldCutover,currentDigest:digest('session',match[1])});
      }
      if(req.method!=='POST')fail(405,'Method not allowed');
      if(passkeyConfig&&path.startsWith('/v1/auth/passkeys/'))return await passkeyRoute({path,req,res,body,fail,send,webClient,sessionMatch,emailOf,rate,transaction,one,clock,digest,eligible,lockAccount,cookie,sessionAge:SESSION_AGE,sendCode,pool,config:passkeyConfig});
      if(deviceLinkEnabled===true&&path.startsWith('/v1/auth/device-link/'))return await deviceLink({path,req,res,body,fail,send,webClient,sessionMatch,emailOf,rate,transaction,one,clock,digest,eligible,lockAccount,cookie,sessionAge:SESSION_AGE});
      if(path==='/v1/auth/register'||path==='/v1/auth/login'||path==='/v1/auth/recover'){
        const b=await body(req),email=emailOf(b.email),kind=path.slice('/v1/auth/'.length);
        if(kind==='register'&&!registrationEnabled)fail(403,'New account registration is currently closed.');
        if(!email)fail(400,'Enter a valid email address');
        const name=kind==='register'?nameOf(b.fullName):null,nric=kind==='register'?nricOf(b.nric):null;
        let identity=null;
        if(kind==='register'){
          if(!name||!nric||b.consent!==true)fail(400,'Full name, valid NRIC and registration consent required');
          if(!validRegistrationBirthplace(nric))fail(400,'NRIC birthplace code is not recognized. Check your number or contact support.');
          identity=registrationIdentity(nric,b.birthYear,new Date(clock()));
          if(!identity)fail(400,'Enter a valid NRIC and matching birth year.');
        }
        await rate('auth:global',120);await rate('auth:email:'+email,5);
        const primaryInstitutionId=kind==='register'&&typeof b.primaryInstitutionId==='string'&&b.primaryInstitutionId?b.primaryInstitutionId:null;
        if(primaryInstitutionId&&!directory?.institutions?.some(i=>i.id===primaryInstitutionId))fail(400,'Choose a valid primary institution from the directory.');
        const nd=nric?digest('nric',nric):null;
        const adultConfirmed=Boolean(identity && identity.age>=18 && registrationIdentity(nric,undefined,new Date(clock()))!==null);
        if(nd)await rate('auth:nric:'+nd,5);
        const id=randomUUID();
        const delivery=eligible(kind,email)&&await transaction(async db=>{
          await lockAccount(db,email);
          const existing=await one(db,'SELECT id FROM users WHERE email=$1',[email]);
          const duplicate=nd&&await one(db,'SELECT id FROM users WHERE nric_digest=$1',[nd]);
          if(kind==='register'?existing||duplicate:!existing)return false;
          const previous=await one(db,'SELECT * FROM challenges WHERE email=$1 AND kind=$2 ORDER BY expires DESC LIMIT 1 FOR UPDATE',[email,kind]);
          const options={digest,id,email,kind,name,nricDigest:nd,previous,now:clock(),ttl:kind==='recover'?RECOVERY_TTL:TTL};
          const issued=email===DEMO_EMAIL?issueDemoLoginCode({...options,userId:existing?.id}):issueLoginCode(options);
          if(!issued)return false;
          await db.query('DELETE FROM challenges WHERE email=$1 AND kind=$2',[email,kind]);
          await db.query('INSERT INTO challenges(id,email,kind,name,nric_digest,code_digest,expires,attempts,nric_adult_confirmed,primary_institution_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[id,email,kind,name,nd,issued.stored,issued.expires,issued.attempts,adultConfirmed,primaryInstitutionId]);
          return issued;
        });
        // Keep the challenge on temporary delivery failure so a retry can resend it.
        if(delivery){try{await sendCode(email,delivery.code,{expiresAt:delivery.expires,kind})}catch{
          // Do not disclose whether an account exists through a recovery delivery error.
          if(kind!=='recover')fail(503,'Email delivery unavailable. Try again later.');
        }}
        return send(res,200,{requestId:id,message:kind==='recover'?'If eligible, a recovery code has been sent.':'If eligible, a login code has been sent.'});
      }
      if(path==='/v1/auth/login-code/revoke'){
        const match=sessionMatch(req);if(!match)fail(401,'Please sign in again');
        const u=await one(pool,'SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[digest('session',match[1]),clock()]);
        if(!u||!eligible('login',u.email))fail(401,'Please sign in again');
        await rate('login-code:revoke:'+u.id,5,DAY);
        await transaction(async db=>{
          await lockAccount(db,u.email);
          const current=await one(db,'SELECT 1 FROM sessions WHERE digest=$1 AND user_id=$2 AND expires>$3',[digest('session',match[1]),u.id,clock()]);
          if(!current)fail(401,'Please sign in again');
          await db.query('DELETE FROM challenges WHERE email=$1 AND kind=$2',[u.email,'login']);
        });
        return send(res,200,{revoked:true});
      }
      if(path==='/v1/auth/verify'){
        const b=await body(req);
        if(typeof b.requestId!=='string'||!uuid.test(b.requestId)||typeof b.code!=='string'||!/^\d{6}$/.test(b.code))fail(400,'Invalid or expired code');
        await rate('verify:global',600);
        const pending=await one(pool,'SELECT email FROM challenges WHERE id=$1',[b.requestId]);
        if(pending)await rate('verify:account:'+pending.email,10,DAY);
        const result=await transaction(async db=>{
          if(!pending)return null;
          // Share the same account lock as challenge issuance and session revocation.
          await lockAccount(db,pending.email);
          const r=await one(db,'SELECT * FROM challenges WHERE id=$1 FOR UPDATE',[b.requestId]);
          if(!r||r.email!==pending.email||!['login','register','recover'].includes(r.kind)||Number(r.expires)<=clock()||Number(r.attempts)>=5||!eligible(r.kind,r.email))return null;
          if(r.email===DEMO_EMAIL&&!isDemoChallenge(r.code_digest))return null;
          // A demo challenge cannot be redeemed after the feature is disabled, the code rotates, or the account changes.
          if(isDemoChallenge(r.code_digest)){
            if(r.email!==DEMO_EMAIL||r.kind!=='login')return null;
            const demoUser=await one(db,'SELECT id FROM users WHERE email=$1',[r.email]);
            const current=configuredDemoCode({email:r.email,kind:r.kind,userId:demoUser?.id});
            if(!current||readLoginCodeDigest(r.code_digest)!==digest('otp',r.id+':'+current))return null;
          }
          const wanted=Buffer.from(readLoginCodeDigest(r.code_digest),'hex'),got=Buffer.from(digest('otp',r.id+':'+b.code),'hex');
          if(wanted.length!==got.length||!timingSafeEqual(wanted,got)){
            await db.query('UPDATE challenges SET attempts=attempts+1 WHERE id=$1',[r.id]);return null;
          }
          let welcomePointsGranted=0;
          if(r.kind==='register'){
            // Registration remains single-use; login codes remain reusable until their fixed expiry.
            await db.query('DELETE FROM challenges WHERE id=$1',[r.id]);
            // Read the actual database default from the newly inserted row. Legacy schemas report zero; never invent or re-award points on login.
            const u=await db.query("INSERT INTO users(id,name,email,nric_digest,created,nric_adult_confirmed,primary_institution_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id, COALESCE((to_jsonb(users)->>'welcome_points')::integer,0) AS welcome_points",[randomUUID(),r.name,r.email,r.nric_digest,clock(),r.nric_adult_confirmed===true,r.primary_institution_id??null]);
            if(!u.rowCount)return null;
            welcomePointsGranted=Number(u.rows[0].welcome_points);
            if(eligible('login',r.email)){
              const loginId=randomUUID(),stored=promoteRegistrationCode({digest,previous:r,id:loginId,code:b.code});
              if(stored){
                await db.query('DELETE FROM challenges WHERE email=$1 AND kind=$2',[r.email,'login']);
                await db.query('INSERT INTO challenges(id,email,kind,name,nric_digest,code_digest,expires,attempts,nric_adult_confirmed,primary_institution_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[loginId,r.email,'login',null,null,stored,r.expires,r.attempts,false,null]);
              }
            }
          }
          const u=await one(db,'SELECT id,name,email FROM users WHERE email=$1',[r.email]);if(!u)return null;
          if(r.kind==='recover'){
            // Email ownership was verified. Consume recovery and terminate all previous sessions and sign-in codes atomically.
            await db.query('DELETE FROM challenges WHERE email=$1',[r.email]);
            await revokeRecoveredPasskeys(db,one,u);
            await db.query('DELETE FROM sessions WHERE user_id=$1',[u.id]);
          }
          const token=randomBytes(32).toString('hex'),expiresAt=clock()+SESSION_AGE;
          await db.query('INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,$3)',[digest('session',token),u.id,expiresAt]);
          return {token,expiresAt,welcomePointsGranted,...(r.kind==='recover'?{recovered:true}:{}),user:{id:u.id,fullName:u.name.toUpperCase(),email:u.email}};
        });
        if(!result)fail(400,'Invalid or expired code');
        if(webClient(req)){cookie(res,result.token,SESSION_AGE/1000);result.token='cookie';}
        return send(res,200,result);
      }
      // v2 supports text and image questions while keeping the v1 arithmetic contract.
      if(path==='/v1/auth/startup-quiz/v2'||path==='/v1/auth/startup-quiz/v2/answer'){
        const match=sessionMatch(req);
        if(!match)fail(401,'Please sign in again');
        const user=await one(pool,'SELECT u.id AS user_id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1 AND s.expires>$2',[digest('session',match[1]),clock()]);
        if(!user||!eligible('login',user.email))fail(401,'Please sign in again');
        const installed=await one(pool,"SELECT to_regclass('startup_quiz_attempts') AS name",[]);
        if(!installed?.name)fail(503,'Quiz points are temporarily unavailable');
        const slot=Math.floor(clock()/300000);
        const question=s=>scoredQuestion(Buffer.from(digest('startup-quiz-v2:'+bankVersion,user.user_id+':'+s),'hex'));
        const balance=async db=>activityBalance(db,user.user_id);
        if(path==='/v1/auth/startup-quiz/v2'){
          await rate('startup-quiz:read:'+user.user_id,60);
          const old=await one(pool,'SELECT correct,delta FROM startup_quiz_attempts WHERE user_id=$1 AND slot=$2',[user.user_id,slot]);
          return send(res,200,{...publicQuestion(question(slot)),slot,bankVersion,settled:Boolean(old),balance:await balance(pool)});
        }
        const b=await body(req);
        if(!Number.isSafeInteger(b.slot)||b.slot>slot||b.slot<slot-1||b.bankVersion!==bankVersion)fail(400,'Quiz expired. Open a new question.');
        const q=question(b.slot);
        if(b.questionId!==q.id||typeof b.answer!=='string'||!q.options.some(o=>o.id===b.answer))fail(400,'Choose one of the displayed answers');
        await rate('startup-quiz:answer:'+user.user_id,60);
        const result=await transaction(async db=>{
          await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user.user_id]);
          const correct=b.answer===q.correctAnswer;
          const inserted=await db.query('INSERT INTO startup_quiz_attempts(user_id,slot,correct,delta,created) VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id,slot) DO NOTHING RETURNING correct,delta',[user.user_id,b.slot,correct,correct?1:-1,clock()]);
          if(!inserted.rowCount){
            const old=await one(db,'SELECT correct,delta FROM startup_quiz_attempts WHERE user_id=$1 AND slot=$2',[user.user_id,b.slot]);
            return {alreadySettled:true,correct:old.correct,delta:Number(old.delta),balance:await balance(db)};
          }
          return {alreadySettled:false,correct,delta:correct?1:-1,correctAnswer:answerText(q),explanation:q.explanation,balance:await balance(db)};
        });
        return send(res,200,result);
      }
      if(path==='/v1/auth/startup-quiz'||path==='/v1/auth/startup-quiz/answer'){
        const match=sessionMatch(req);
        if(!match)fail(401,'Please sign in again');
        const user=await one(pool,'SELECT user_id FROM sessions WHERE digest=$1 AND expires>$2',[digest('session',match[1]),clock()]);
        if(!user)fail(401,'Please sign in again');
        const installed=await one(pool,"SELECT to_regclass('startup_quiz_attempts') AS name",[]);
        if(!installed?.name)fail(503,'Quiz points are temporarily unavailable');
        const slot=Math.floor(clock()/300000);
        const question=(s)=>{
          const seed=Buffer.from(digest('startup-quiz-v1',user.user_id+':'+s),'hex');
          const a=2+seed[0]%8,b=1+seed[1]%9,correct=a+b;
          const options=[correct,correct+1,correct+2,correct-1];
          for(let i=options.length-1;i>0;i--){const j=seed[2+i]%(i+1);[options[i],options[j]]=[options[j],options[i]];}
          return {slot:s,prompt:a+' + '+b+' = ?',options,correct};
        };
        const balance=async db=>activityBalance(db,user.user_id);
        if(path==='/v1/auth/startup-quiz'){
          await rate('startup-quiz:read:'+user.user_id,60);
          const q=question(slot),old=await one(pool,'SELECT correct,delta FROM startup_quiz_attempts WHERE user_id=$1 AND slot=$2',[user.user_id,slot]);
          return send(res,200,{slot:q.slot,prompt:q.prompt,options:q.options,settled:Boolean(old),balance:await balance(pool)});
        }
        const b=await body(req);
        if(!Number.isSafeInteger(b.slot)||!Number.isSafeInteger(b.answer)||b.slot>slot||b.slot<slot-1)fail(400,'Quiz expired. Open a new question.');
        const q=question(b.slot);
        if(!q.options.includes(b.answer))fail(400,'Choose one of the displayed answers');
        await rate('startup-quiz:answer:'+user.user_id,60);
        const result=await transaction(async db=>{
          // Serialize per account and return the first settled answer on retries.
          await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user.user_id]);
          const correct=b.answer===q.correct;
          await db.query('INSERT INTO startup_quiz_attempts(user_id,slot,correct,delta,created) VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id,slot) DO NOTHING',[user.user_id,b.slot,correct,correct?1:-1,clock()]);
          const row=await one(db,'SELECT correct,delta FROM startup_quiz_attempts WHERE user_id=$1 AND slot=$2',[user.user_id,b.slot]);
          return {correct:row.correct,delta:Number(row.delta),correctAnswer:q.correct,balance:await balance(db)};
        });
        return send(res,200,result);
      }
      if(path==='/v1/auth/logout'){
        const match=sessionMatch(req);
        if(!match)fail(401,'Please sign in again');
        const currentDigest=digest('session',match[1]);
        // The lookup is a hint for the account lock, not proof of a live session.
        await transaction(async db=>{
          const owner=await one(db,'SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=$1',[currentDigest]);
          if(!owner)return; // logout remains idempotent for expired/retired tokens
          await lockAccount(db,owner.email);
          await db.query('DELETE FROM sessions WHERE digest=$1 AND user_id=$2',[currentDigest,owner.id]);
        });
        if(webClient(req))cookie(res,'',0);
        return send(res,200,{ok:true});
      }
      fail(404,'Not found');
    }catch(error){
      // Never record request bodies, account identifiers, SQL text or tokens.
      const communityJoin=path==='/v1/rooms/community/join';
      if(communityJoin&&(!(error instanceof Problem)||error.status>=500)){
        const reference=joinTrace?.reference||randomUUID();
        const code=typeof error?.code==='string'&&/^[0-9A-Z]{5}$/.test(error.code)?error.code:'unknown';
        const category=code==='42501'?'database-privilege':['42P01','42703'].includes(code)?'database-schema':['57014','55P03'].includes(code)?'database-timeout':'runtime-exception';
        if(!joinTrace?.expired)console.error('Schoolday community join failed ['+category+'] code='+code+' stage='+(joinTrace?.stage||'request')+' elapsed_ms='+(joinTrace?Date.now()-joinTrace.started:0)+' reference='+reference);
        if(!res.headersSent)return send(res,error instanceof Problem?error.status:503,{error:error instanceof Problem?error.message:'Group joining temporarily unavailable. Retry or contact support.',reference});
      }
      if(!res.headersSent)send(res,error instanceof Problem?error.status:500,{error:error instanceof Problem?error.message:'Service unavailable'});else res.end()
    }finally{clearTimeout(joinTimer);if(joinTrace)console.info('Schoolday community join finished status='+res.statusCode+' elapsed_ms='+(Date.now()-joinTrace.started)+' reference='+joinTrace.reference)}
  };
  route.passkeysAvailable=Boolean(passkeyConfig);
  route.offlineRoomMetadataAvailable=institutionRoomsEnabled===true&&offlineRoomMetadataEnabled===true;
  return route;
}

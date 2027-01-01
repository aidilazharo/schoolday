import {createHash,randomUUID} from 'node:crypto';
import {fcmCredentials} from './fcm-credentials.mjs';
import {notificationPresentation,notificationBrandJoin} from './notification-presentation.mjs';
import {menuNotificationCounts} from './menu-notification-counts.mjs';
const root='/v1/auth/notifications';
const hash=x=>createHash('sha256').update(x).digest('hex');
const hostAllowed=h=>h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h==='push.services.mozilla.com'||h==='web.push.apple.com'||h.endsWith('.push.apple.com')||h==='wns.notify.windows.com'||h.endsWith('.notify.windows.com');
export function validDevice(b){
 if(!b||typeof b!=='object')return null;
 if(b.platform==='web'){
  const s=b.subscription;if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2048||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string')return null;
  try{const u=new URL(s.endpoint);if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||!hostAllowed(u.hostname))return null}catch{return null}
  if(!/^[A-Za-z0-9_-]{87}$/.test(s.keys.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(s.keys.auth))return null;
  return {id:hash('web:'+s.endpoint),platform:'web',subscription:JSON.stringify({endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}})};
 }
 if(b.platform==='android'&&typeof b.token==='string'&&/^[A-Za-z0-9_:\-]{20,4096}$/.test(b.token))return {id:hash('android:'+b.token),platform:'android',subscription:b.token};
 if(b.platform==='ios'&&typeof b.token==='string'&&/^(?:[a-f0-9]{2}){16,256}$/.test(b.token))return {id:hash('ios:'+b.token),platform:'ios',subscription:b.token};
 return null;
}
export function pushConfig(env=process.env){
 return {web:!!(env.SCHOOLDAY_VAPID_PUBLIC_KEY&&env.SCHOOLDAY_VAPID_PRIVATE_KEY&&env.SCHOOLDAY_VAPID_SUBJECT),android:!!fcmCredentials(env),ios:!!(env.SCHOOLDAY_APNS_KEY_PEM&&env.SCHOOLDAY_APNS_KEY_ID&&env.SCHOOLDAY_APNS_TEAM_ID&&env.SCHOOLDAY_APNS_TOPIC&&['production','sandbox'].includes(env.SCHOOLDAY_APNS_ENV)),vapidPublicKey:env.SCHOOLDAY_VAPID_PUBLIC_KEY||''};
}
// Called only after a newly inserted, authorized message, inside the same transaction.
export async function enqueueMessage(db,kind,sourceId,sender,context,now){
 const {rows:[ready]}=await db.query("SELECT to_regclass('notifications') IS NOT NULL AS ready");
 if(!ready.ready)return; // backwards-compatible migration-first rollout
 const recipients=kind==='group'?`SELECT DISTINCT m.user_id FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.room_id=$4 AND m.user_id<>$3 AND m.active AND r.active AND i.active`:`SELECT CASE WHEN c.creator=$3 THEN c.recipient ELSE c.creator END AS user_id FROM conversations c WHERE c.id=$4 AND c.recipient IS NOT NULL AND (c.creator=$3 OR c.recipient=$3)`;
 await db.query(`WITH recipients AS (${recipients}), inserted AS (
 INSERT INTO notifications(id,user_id,kind,source_id,created)
 SELECT gen_random_uuid()::text,user_id,$1,$2,$5 FROM recipients WHERE user_id IS NOT NULL
 ON CONFLICT(user_id,kind,source_id) DO NOTHING RETURNING id,user_id
 ) INSERT INTO notification_deliveries(id,notification_id,device_id,next_attempt)
 SELECT gen_random_uuid()::text,n.id,d.id,$5 FROM inserted n JOIN notification_devices d ON d.user_id=n.user_id JOIN sessions s ON s.digest=d.session_digest AND s.user_id=d.user_id AND s.expires>$5 ON CONFLICT DO NOTHING`,[kind,sourceId,sender,context,now]);
}
// Updated clients advertise the default title policy. Older clients keep their previous default.
export function deviceBrandingInsert(b){return b?.institutionNamesDefault===true;}
export function notificationDeviceUpsert(branding){
 return branding
  ? 'INSERT INTO notification_devices(id,user_id,session_digest,platform,subscription,updated,show_institution) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,session_digest=excluded.session_digest,subscription=excluded.subscription,updated=excluded.updated,show_institution=CASE WHEN notification_devices.user_id=excluded.user_id THEN notification_devices.show_institution ELSE false END'
  : 'INSERT INTO notification_devices(id,user_id,session_digest,platform,subscription,updated) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,session_digest=excluded.session_digest,subscription=excluded.subscription,updated=excluded.updated';
}
export async function notificationRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,currentDigest}){
 const id=user.id; const now=clock();
 // The browser uses a shared cookie across account switches. Updated clients
 // bind each action/read to the account that opened the permission screen.
 // Old native/web versions remain compatible if they omit the header.
 const expected=req.headers?.['x-schoolday-expected-account'];
 if(expected!==undefined && (typeof expected!=='string'||expected!==id))fail(409,'Account changed; reopen notification settings.');
 if(path===root+'/menu-counts'){
  if(req.method!=='GET')fail(405,'Method not allowed');
  if(expected!==id)fail(409,'Account changed; reopen Connect.');
  await rate('notify:menu-counts:'+id,180);
  const counts=await menuNotificationCounts({pool,one,user,now});
  const active=await one(pool,'SELECT 1 AS active FROM sessions WHERE digest=$1 AND user_id=$2 AND expires>$3',[currentDigest,id,clock()]);
  if(!active?.active)fail(401,'Please sign in again');
  return send(res,200,{accountId:id,counts});
 }
 const installed=await one(pool,"SELECT to_regclass('notifications') IS NOT NULL AS ready",[]);
 if(!installed?.ready)fail(503,'Notifications require database migration 011');
 if(path===root&&req.method==='GET'){
  await rate('notify:read:'+id,720);
  const {rows}=await pool.query(`SELECT n.id,n.kind,n.created,n.read_at,brand.* FROM notifications n ${notificationBrandJoin} WHERE n.user_id=$1 AND n.created>$2 ORDER BY n.created DESC,n.id LIMIT 100`,[id,now-30*86400000]);
  const n=await one(pool,'SELECT count(*) AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL AND created>$2',[id,now-30*86400000]);
  const d=await one(pool,"SELECT count(*) AS n,COALESCE(bool_and(COALESCE((to_jsonb(d)->>'show_institution')::boolean,false)),false) AS branded FROM notification_devices d WHERE user_id=$1 AND session_digest=$2",[id,currentDigest]);
  const branding=await one(pool,"SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='notification_devices' AND column_name='show_institution') AS ready",[]);
  return send(res,200,{items:rows.map(r=>({id:r.id,kind:r.kind,created:Number(r.created),read:r.read_at!==null,...notificationPresentation({...r,show_institution:true})})),unread:Number(n.n),devices:Number(d.n),institutionBranding:branding?.ready===true,showInstitution:d.branded===true,providers:pushConfig()});
 }
 if(req.method!=='POST')fail(404,'Notification action unavailable');
 await rate('notify:write:'+id,120);
 const b=await body(req);
 if(path===root+'/register'){
  const d=validDevice(b);if(!d)fail(400,'Invalid push device');
  if(!pushConfig()[d.platform])fail(503,'Push provider is not configured');
  const branding=await one(pool,"SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='notification_devices' AND column_name='show_institution') AS ready",[]);
  await transaction(async db=>{
   await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
   
   const n=await one(db,'SELECT count(*) AS n FROM notification_devices WHERE user_id=$1 AND id<>$2',[id,d.id]);
   if(Number(n.n)>=20)fail(409,'Device limit reached; sign out unused sessions');
   // Remove previous account's deliveries before rebinding the physical device.
   await db.query('DELETE FROM notification_deliveries WHERE device_id=$1 AND EXISTS(SELECT 1 FROM notification_devices WHERE id=$1 AND (user_id<>$2 OR session_digest<>$3))',[d.id,id,currentDigest]);
   const branded=branding?.ready===true;
   const args=[d.id,id,currentDigest,d.platform,d.subscription,now];
   if(branded)args.push(deviceBrandingInsert(b));
   await db.query(notificationDeviceUpsert(branded),args);
  });
  return send(res,200,{ok:true});
 }
 if(path===root+'/branding'){
  if(typeof b.showInstitution!=='boolean')fail(400,'Choose notification privacy preference');
  const ready=await one(pool,"SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='notification_devices' AND column_name='show_institution') AS ready",[]);
  if(!ready?.ready)fail(503,'Notification branding requires migration 014');
  const result=await pool.query('UPDATE notification_devices SET show_institution=$3 WHERE user_id=$1 AND session_digest=$2',[id,currentDigest,b.showInstitution]);
  if(!result.rowCount)fail(409,'Register this device first');
  return send(res,200,{ok:true});
 }
 if(path===root+'/disable'){
  await pool.query('DELETE FROM notification_devices WHERE user_id=$1 AND session_digest=$2',[id,currentDigest]);
  return send(res,200,{ok:true});
 }
 if(path===root+'/read'){
  await pool.query('UPDATE notifications SET read_at=$2 WHERE user_id=$1 AND read_at IS NULL',[id,now]);
  return send(res,200,{ok:true});
 }
 if(path===root+'/test'){
  await rate('notify:test:'+id,5);
  const nid=randomUUID();
  await transaction(async db=>{
   await db.query("INSERT INTO notifications(id,user_id,kind,source_id,created) VALUES($1,$2,'test',$1,$3)",[nid,id,now]);
   await db.query('INSERT INTO notification_deliveries(id,notification_id,device_id,next_attempt) SELECT gen_random_uuid()::text,$1,d.id,$3 FROM notification_devices d JOIN sessions s ON s.digest=d.session_digest AND s.expires>$3 WHERE d.user_id=$2 AND d.session_digest=$4',[nid,id,now,currentDigest]);
  });
  return send(res,200,{ok:true});
 }
 fail(404,'Notification action unavailable');
}

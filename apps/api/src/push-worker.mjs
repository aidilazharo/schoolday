import {GoogleAuth} from 'google-auth-library';
import webpush from 'web-push';
import {connect} from 'node:http2';
import {createPrivateKey,sign} from 'node:crypto';
import {pushConfig,validDevice} from './notifications.mjs';
import {fcmCredentials} from './fcm-credentials.mjs';
import {notificationPresentation} from './notification-presentation.mjs';
const ttl=300;
const invalid=(error)=>Object.assign(new Error('Push device invalid'),{permanent:error===true});
export function makeSender(env=process.env){
 const config=pushConfig(env);
 const credentials=fcmCredentials(env);
 let auth,apnsToken='',apnsTime=0;
 const apnsJWT=()=>{
  const now=Math.floor(Date.now()/1000);
  if(apnsToken&&now-apnsTime<2400)return apnsToken;
  const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const data=enc({alg:'ES256',kid:env.SCHOOLDAY_APNS_KEY_ID})+'.'+enc({iss:env.SCHOOLDAY_APNS_TEAM_ID,iat:now});
  apnsToken=data+'.'+sign('sha256',Buffer.from(data),{key:createPrivateKey(env.SCHOOLDAY_APNS_KEY_PEM.replace(/\\n/g,'\n')),dsaEncoding:'ieee-p1363'}).toString('base64url');
  apnsTime=now;return apnsToken;
 };
 return async function send(row){
  if(!config[row.platform])throw Error('Provider not configured');
  const presentation=notificationPresentation(row);
  if(row.platform==='web'){
   const subscription=JSON.parse(row.subscription);
   if(!validDevice({platform:'web',subscription}))throw invalid(true);
   try{await webpush.sendNotification(subscription,JSON.stringify(presentation),{TTL:ttl,urgency:'normal',topic:'schoolday',timeout:10000,vapidDetails:{subject:env.SCHOOLDAY_VAPID_SUBJECT,publicKey:env.SCHOOLDAY_VAPID_PUBLIC_KEY,privateKey:env.SCHOOLDAY_VAPID_PRIVATE_KEY}})}
   catch(e){throw invalid([404,410].includes(e.statusCode))}
  }else if(row.platform==='android'){
   if(!validDevice({platform:'android',token:row.subscription}))throw invalid(true);
   auth??=new GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/firebase.messaging']});
   const token=await auth.getAccessToken();
   const response=await fetch('https://fcm.googleapis.com/v1/projects/'+encodeURIComponent(env.SCHOOLDAY_FCM_PROJECT_ID)+'/messages:send',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({message:{token:row.subscription,data:presentation,android:{priority:'high',ttl:ttl+'s',collapse_key:'schoolday'}}}),signal:AbortSignal.timeout(10000),redirect:'error'});
   if(!response.ok){const b=await response.json().catch(()=>null);throw invalid(response.status===404&&b?.error?.details?.some(d=>d.errorCode==='UNREGISTERED'))}
  }else if(row.platform==='ios'){
   if(!validDevice({platform:'ios',token:row.subscription}))throw invalid(true);
   const jwt=apnsJWT();
   await new Promise((resolve,reject)=>{
    const client=connect(env.SCHOOLDAY_APNS_ENV==='sandbox'?'https://api.sandbox.push.apple.com':'https://api.push.apple.com');
    let finished=false;const done=(e)=>{if(finished)return;finished=true;clearTimeout(timer);client.destroy();e?reject(e):resolve()};
    const timer=setTimeout(()=>done(Error('APNs timeout')),10000);client.on('error',()=>done(Error('APNs connection failed')));
    const req=client.request({':method':'POST',':path':'/3/device/'+row.subscription,authorization:'bearer '+jwt,'apns-topic':env.SCHOOLDAY_APNS_TOPIC,'apns-push-type':'alert','apns-priority':'10','apns-expiration':String(Math.floor(Date.now()/1000)+ttl),'apns-collapse-id':'schoolday'});
    let status=0,data='';req.on('response',h=>{status=Number(h[':status'])});req.setEncoding('utf8');req.on('data',v=>{if(data.length<4096)data+=v});req.on('error',()=>done(Error('APNs request failed')));req.on('end',()=>{let reason;try{reason=JSON.parse(data).reason}catch{}done(status===200?null:invalid(status===410||reason==='BadDeviceToken'||reason==='DeviceTokenNotForTopic'))});req.end(JSON.stringify({aps:{alert:{title:presentation.title,body:presentation.body},sound:'default'}}));
   });
  }else throw invalid(true);
 };
}
export function startPushWorker(pool,env=process.env){
 const config=pushConfig(env);
 if(!pool||![config.web,config.android,config.ios].some(Boolean))return ()=>{};
 const send=makeSender(env);let stopped=false,running=false,lastClean=0;
 const tick=async()=>{
  if(stopped||running)return;running=true;
  try{
   const now=Date.now();
   if(now-lastClean>3600000){
    await pool.query('DELETE FROM notification_deliveries WHERE attempts>=6 OR notification_id IN (SELECT id FROM notifications WHERE created<$1)',[now-86400000]);
    await pool.query('DELETE FROM notification_devices WHERE session_digest IN (SELECT digest FROM sessions WHERE expires<=$1)',[now]);
    await pool.query('DELETE FROM notifications WHERE created<$1',[now-30*86400000]);lastClean=now;
   }
   for(let i=0;i<8&&!stopped;i++){
    const {rows:[job]}=await pool.query(`WITH picked AS (SELECT id FROM notification_deliveries WHERE next_attempt<=$1 AND attempts<6 ORDER BY next_attempt,id FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE notification_deliveries j SET attempts=j.attempts+1,next_attempt=$2 FROM picked WHERE j.id=picked.id RETURNING j.*`,[Date.now(),Date.now()+120000]);
    if(!job)break;
    const {rows:[row]}=await pool.query(`SELECT d.id,d.platform,d.subscription,d.updated,n.kind,COALESCE((to_jsonb(d)->>'show_institution')::boolean,false) AS show_institution,brand.institution_id,brand.institution_name,brand.institution_kind FROM notification_devices d JOIN sessions s ON s.digest=d.session_digest AND s.user_id=d.user_id JOIN notifications n ON n.user_id=d.user_id JOIN notification_deliveries j ON j.notification_id=n.id AND j.device_id=d.id LEFT JOIN LATERAL (SELECT i.id AS institution_id,i.name AS institution_name,i.kind AS institution_kind FROM institution_room_messages m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id JOIN institution_room_members a ON a.room_id=r.id AND a.user_id=n.user_id WHERE n.kind='group' AND m.id=n.source_id AND NOT m.hidden AND r.active AND i.active AND a.active LIMIT 1) brand ON true WHERE j.id=$1 AND s.expires>$2 AND n.created>$3 AND (n.kind='test' OR (n.kind='private' AND EXISTS(SELECT 1 FROM messages m JOIN conversations c ON c.id=m.conversation WHERE m.id=n.source_id AND (c.creator=n.user_id OR c.recipient=n.user_id))) OR (n.kind='group' AND EXISTS(SELECT 1 FROM institution_room_messages m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id JOIN institution_room_members a ON a.room_id=r.id AND a.user_id=n.user_id WHERE m.id=n.source_id AND NOT m.hidden AND r.active AND i.active AND a.active)))`,[job.id,Date.now(),Date.now()-86400000]);
    if(!row){await pool.query('DELETE FROM notification_deliveries WHERE id=$1',[job.id]);continue}
    try{await send(row);await pool.query('DELETE FROM notification_deliveries WHERE id=$1',[job.id])}
    catch(e){if(e.permanent){await pool.query('DELETE FROM notification_devices WHERE id=$1 AND updated=$2',[row.id,row.updated]);await pool.query('DELETE FROM notification_deliveries WHERE id=$1',[job.id])}else{await pool.query('UPDATE notification_deliveries SET next_attempt=$2 WHERE id=$1',[job.id,Date.now()+Math.min(3600000,30000*2**job.attempts)]);console.warn('Schoolday push provider delivery failed; retry scheduled ('+row.platform+')')}}
   }
  }catch{console.warn('Schoolday push worker unavailable; check migration and runtime grants')}
  finally{running=false}
 };
 const timer=setInterval(()=>void tick(),10000);timer.unref();void tick();
 return ()=>{stopped=true;clearInterval(timer)};
}

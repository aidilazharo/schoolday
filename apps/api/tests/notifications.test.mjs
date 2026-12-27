import test from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import {GoogleAuth} from 'google-auth-library';
import {makeSender} from '../src/push-worker.mjs';
import {fcmCredentials} from '../src/fcm-credentials.mjs';
import {validDevice,pushConfig,enqueueMessage,deviceBrandingInsert,notificationDeviceUpsert,notificationRoute} from '../src/notifications.mjs';
import {notificationPresentation,notificationBrandJoin,apnsNotificationPayload} from '../src/notification-presentation.mjs';
test('push device validation rejects arbitrary URL hosts, credentials and invalid tokens',()=>{
 const keys={p256dh:'A'.repeat(87),auth:'A'.repeat(22)};
 for(const endpoint of ['https://127.0.0.1/push','https://fcm.googleapis.com.evil.invalid/push','http://fcm.googleapis.com/push','https://user:password@fcm.googleapis.com/push','https://fcm.googleapis.com:8443/push'])assert.equal(validDevice({platform:'web',subscription:{endpoint,keys}}),null);
 const endpoint='https://fcm.googleapis.com/fcm/send/synthetic';
 const d=validDevice({platform:'web',subscription:{endpoint,keys}});
 assert.equal(d.platform,'web');assert.match(d.id,/^[a-f0-9]{64}$/);
 assert.equal(validDevice({platform:'android',token:'x'.repeat(40)}).platform,'android');
 assert.equal(validDevice({platform:'ios',token:'ab'.repeat(32)}).platform,'ios');
 assert.equal(validDevice({platform:'ios',token:'not-a-token'}),null);
});
test('configuration advertises only configured transports and public VAPID key',()=>{
 assert.deepEqual(pushConfig({}),{web:false,android:false,ios:false,vapidPublicKey:''});
 const v=pushConfig({SCHOOLDAY_VAPID_PUBLIC_KEY:'public',SCHOOLDAY_VAPID_PRIVATE_KEY:'secret',SCHOOLDAY_VAPID_SUBJECT:'mailto:cs@schoolday.my'});
 assert.equal(v.web,true);assert.equal(v.vapidPublicKey,'public');assert.ok(!JSON.stringify(v).includes('secret'));
});
test('message enqueue is migration-compatible and binds recipients, source and sender as parameters',async()=>{
 const calls=[];
 const db={query:async(sql,args)=>{calls.push({sql,args});return {rows:[{ready:true}]}}};
 await enqueueMessage(db,'group','message','sender','room',123);
 assert.equal(calls.length,2);assert.deepEqual(calls[1].args,['group','message','sender','room',123]);assert.match(calls[1].sql,/m.user_id<>\$3/);assert.match(calls[1].sql,/ON CONFLICT\(user_id,kind,source_id\) DO NOTHING/);
 let count=0;await enqueueMessage({query:async()=>{count++;return {rows:[{ready:false}]}}},'private','m','s','c',1);assert.equal(count,1);
});

test('FCM supports Base64 and legacy JSON without exposing secrets',()=>{
 const fixture={type:'service_account',project_id:'synthetic-project',client_email:'fixture@synthetic-project.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nTEST-ONLY\n-----END PRIVATE KEY-----\n',token_uri:'https://oauth2.googleapis.com/token'};
 const raw=JSON.stringify(fixture),encoded=Buffer.from(raw).toString('base64');
 const project={SCHOOLDAY_FCM_PROJECT_ID:fixture.project_id};
 const base64={...project,SCHOOLDAY_FCM_SERVICE_ACCOUNT_BASE64:encoded};
 const legacy={...project,SCHOOLDAY_FCM_SERVICE_ACCOUNT_JSON:raw};
 assert.deepEqual(fcmCredentials(base64),fixture);
 assert.deepEqual(fcmCredentials(legacy),fixture);
 assert.equal(pushConfig(base64).android,true);
 assert.equal(pushConfig(legacy).android,true);
 assert.ok(!JSON.stringify(pushConfig(base64)).includes('TEST-ONLY'));
 for(const bad of ['not base64!','e30=',Buffer.from(JSON.stringify({...fixture,project_id:'wrong-project'})).toString('base64'),Buffer.from(JSON.stringify({...fixture,token_uri:'https://example.invalid/token'})).toString('base64')]){
  const env={...legacy,SCHOOLDAY_FCM_SERVICE_ACCOUNT_BASE64:bad};
  assert.equal(fcmCredentials(env),null);assert.equal(pushConfig(env).android,false);
 }
 assert.equal(fcmCredentials({...base64,SCHOOLDAY_FCM_PROJECT_ID:''}),null);
 assert.equal(fcmCredentials({...project,SCHOOLDAY_FCM_SERVICE_ACCOUNT_JSON:'{invalid'}),null);
});

test('institution branding only for opted-in authorized group metadata; generic fallback',()=>{
 const row={kind:'group',show_institution:true,institution_id:'my-smk-cyberjaya',institution_name:'SMK CYBERJAYA',institution_kind:'school'};
 assert.deepEqual(notificationPresentation(row),{title:'SMK Cyberjaya',body:'You have a new notification.',logoKey:'smk'});
 for(const changed of [{show_institution:false},{kind:'private'},{kind:'test'},{institution_name:null}])assert.equal(notificationPresentation({...row,...changed}).title,'Schoolday');
 assert.equal(notificationPresentation({...row,institution_id:'other',institution_name:'SEKOLAH KEBANGSAAN EXAMPLE'}).title,'SK EXAMPLE');
 assert.equal(notificationPresentation({...row,institution_id:'other'}).logoKey,'schoolday');
 for(const changed of [{show_institution:false},{kind:'private'},{kind:'test'},{institution_name:null}])assert.equal(notificationPresentation({...row,...changed}).logoKey,'schoolday');
 assert.equal(notificationPresentation({}).logoKey,'schoolday');
});

test('authorized subgroup uses its own title and parent institution logo',()=>{
 const row={kind:'group',show_institution:true,institution_id:'my-smk-cyberjaya',institution_name:'SMK CYBERJAYA',institution_kind:'school',subgroup_authorized:true,subgroup_name:'Form 4 Amanah'};
 assert.deepEqual(notificationPresentation(row),{title:'Form 4 Amanah',body:'You have a new notification.',logoKey:'smk'});
 assert.deepEqual(notificationPresentation({...row,institution_id:'unknown',institution_name:'Other School'}),{title:'Form 4 Amanah',body:'You have a new notification.',logoKey:'schoolday'});
 assert.equal(notificationPresentation({...row,subgroup_authorized:false}).title,'SMK Cyberjaya');
 assert.equal(notificationPresentation({...row,subgroup_authorized:undefined}).title,'SMK Cyberjaya');
 assert.equal(notificationPresentation({...row,subgroup_name:'  \n  '}).title,'SMK Cyberjaya');
 assert.equal(notificationPresentation({...row,subgroup_name:'Form 4\nAmanah'}).title,'Form 4 Amanah');
 for(const changed of [{show_institution:false},{kind:'private'},{kind:'test'}])assert.deepEqual(notificationPresentation({...row,...changed}),{title:'Schoolday',body:'You have a new notification.',logoKey:'schoolday'});
});

test('updated registrations default to institution titles without reversing stored same-account privacy choices',()=>{
 assert.equal(deviceBrandingInsert({institutionNamesDefault:true}),true);
 for(const b of [{},{institutionNamesDefault:false},{institutionNamesDefault:'true'},null])assert.equal(deviceBrandingInsert(b),false);
 const sql=notificationDeviceUpsert(true);
 assert.ok(sql.includes('updated,show_institution) VALUES($1,$2,$3,$4,$5,$6,$7)'));
 assert.ok(sql.includes('WHEN notification_devices.user_id=excluded.user_id THEN notification_devices.show_institution ELSE false END'));
 assert.ok(!notificationDeviceUpsert(false).includes('show_institution'));
});

test('shared branding SQL requires active exact membership and current parent for subgroups',()=>{
 assert.match(notificationBrandJoin,/a\.room_id=r\.id AND a\.user_id=n\.user_id/);
 assert.match(notificationBrandJoin,/NOT m\.hidden AND r\.active AND i\.active AND a\.active/);
 assert.match(notificationBrandJoin,/p\.community_group AND p\.active AND pm\.user_id=n\.user_id AND pm\.active/);
 assert.match(notificationBrandJoin,/r\.id LIKE 'subgroup-%'/);
});

test('APNs sends mutable group logo metadata only for opted-in branded group notifications',()=>{
 const row={kind:'group',show_institution:true,institution_id:'my-um',institution_name:'Universiti Malaya',institution_kind:'university',room_id:'community-my-um'};
 const branded=apnsNotificationPayload(row);
 assert.equal(branded.aps.alert.title,'Universiti Malaya');
 assert.equal(branded.aps.alert.body,'You have a new notification.');
 assert.equal(branded.aps['mutable-content'],1);
 assert.equal(branded.aps['thread-id'],row.room_id);
 assert.equal(branded.logoKey,'um');
 assert.equal(branded.conversationId,row.room_id);
 for(const patch of [{show_institution:false},{kind:'private'},{kind:'test'},{institution_id:'unknown'},{room_id:'invalid/path'}]){
  const p=apnsNotificationPayload({...row,...patch});
  assert.equal(p.logoKey,undefined);assert.equal(p.conversationId,undefined);assert.equal(p.aps['mutable-content'],undefined);
 }
});


test('saved Web Push subscriptions distinguish permanent local errors from provider retries',async t=>{
 const env={SCHOOLDAY_VAPID_PUBLIC_KEY:'fixture-public',SCHOOLDAY_VAPID_PRIVATE_KEY:'fixture-private',SCHOOLDAY_VAPID_SUBJECT:'mailto:fixture@example.invalid'};
 const send=makeSender(env);
 const fixture={endpoint:'https://fcm.googleapis.com/fcm/send/test-only',keys:{p256dh:'A'.repeat(87),auth:'A'.repeat(22)}};
 const row={platform:'web',kind:'test'};
 let providerStatus=200;
 const mock=t.mock.method(webpush,'sendNotification',async()=>{
  if(providerStatus!==200)throw Object.assign(new Error('Synthetic provider response'),{statusCode:providerStatus});
 });
 for(const subscription of ['{damaged',null,'null','{}']){
  await assert.rejects(send({...row,subscription}),{message:'Push device invalid',permanent:true});
 }
 assert.equal(mock.mock.callCount(),0);
 await send({...row,subscription:JSON.stringify(fixture)});
 assert.equal(mock.mock.callCount(),1);
 for(const status of [404,410,429,503]){
  providerStatus=status;
  await assert.rejects(send({...row,subscription:JSON.stringify(fixture)}),{message:'Push device invalid',permanent:[404,410].includes(status)});
 }
 assert.equal(mock.mock.callCount(),5);
});


test('stalled Android push authentication times out without sending a notification',async t=>{
 const project='synthetic-project';
 const credentials={type:'service_account',project_id:project,client_email:'fixture@synthetic-project.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nTEST-ONLY\n-----END PRIVATE KEY-----\n',token_uri:'https://oauth2.googleapis.com/token'};
 const env={SCHOOLDAY_FCM_PROJECT_ID:project,SCHOOLDAY_FCM_SERVICE_ACCOUNT_JSON:JSON.stringify(credentials)};
 const row={platform:'android',subscription:'fixture-device-only-token',kind:'test'};
 const send=makeSender(env,{androidAuthTimeoutMs:15});
 const provider=t.mock.method(globalThis,'fetch',async()=>({ok:true}));
 let offline=true,authConfig;
 const auth=t.mock.method(GoogleAuth.prototype,'getAccessToken',async function(){
  authConfig=(await this.getClient()).transporter.defaults;
  return offline?new Promise(()=>{}):'only-a-synthetic-access-token';
 });
 let timer;
 try{
  const settling=assert.rejects(send(row),{message:'Android push authentication unavailable'});
  await Promise.race([settling,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Synthetic authentication held the push queue')),250)})]);
 }finally{clearTimeout(timer)}
 assert.equal(auth.mock.callCount(),1);
 assert.equal(authConfig.timeout,15);
 assert.equal(authConfig.retry,false);
 assert.equal(provider.mock.callCount(),0,'A failed token lookup cannot send a push');
 offline=false;
 await send(row);
 assert.equal(provider.mock.callCount(),1);
 assert.equal(provider.mock.calls[0].arguments[1].headers.Authorization,'Bearer only-a-synthetic-access-token');
});

test('session title stays scoped to authorized subgroup branding',()=>{
 const row={kind:'group',show_institution:true,institution_id:'my-smk-cyberjaya',institution_name:'School',institution_kind:'school',subgroup_authorized:true,subgroup_name:'History',subgroup_session:' 2026\nTerm 1 '};
 assert.equal(notificationPresentation(row).title,'History · 2026 Term 1');
 assert.equal(apnsNotificationPayload(row).aps.alert.title,'History · 2026 Term 1');
 assert.equal(notificationPresentation({...row,subgroup_authorized:false}).title,'SMK Cyberjaya');
 assert.equal(notificationPresentation({...row,show_institution:false}).title,'Schoolday');
});

test('APNs builds the privacy envelope only from authorized server metadata',()=>{
 const row={kind:'group',show_institution:false,institution_id:'my-um',institution_name:'Universiti Malaya',room_id:'community-my-um'};
 // Legacy/internal callers must not be able to override the privacy decision.
 const injected={title:'Private sender',body:'Private message',logoKey:'um'};
 assert.deepEqual(apnsNotificationPayload(row,injected),{aps:{alert:{title:'Schoolday',body:'You have a new notification.'},sound:'default'}});
 assert.equal(apnsNotificationPayload({...row,show_institution:true},injected).aps.alert.body,'You have a new notification.');
 assert.equal(apnsNotificationPayload({...row,show_institution:true},injected).logoKey,'um');
});

test('brand titles remain bounded well-formed UTF-16 after normalization and subgroup session suffix',()=>{
 const row={kind:'group',show_institution:true,institution_id:'fixture-unknown',institution_name:'x'.repeat(119)+'😀',room_id:'community-fixture'};
 assert.equal(notificationPresentation(row).title,'x'.repeat(119));
 const cases=[
  {...row,institution_name:'Safe\ud800 Name\u0000\u202e'},
  {...row,subgroup_authorized:true,subgroup_name:'a'.repeat(111)+'😀',subgroup_session:'2026'},
  {...row,subgroup_authorized:true,subgroup_name:'a'.repeat(119)+'😀',subgroup_session:'😀'.repeat(20)},
 ];
 for(const candidate of cases){
  const {title,body}=apnsNotificationPayload(candidate).aps.alert;
  assert.ok(title.length<=120);
  assert.ok(title.isWellFormed());
  assert.equal(title.trim(),title);
  assert.doesNotMatch(title,/[\p{Cc}\p{Cf}\p{Cs}]/u);
  assert.equal(body,'You have a new notification.');
 }
 assert.equal(notificationPresentation(cases[0]).title,'Safe Name');
});

test('expected account rejects stale notification reads and mutations before touching database',async()=>{
 for(const route of ['', '/register','/disable','/branding','/test','/read']){
  for(const value of ['prior-account','', ['current-account']]){
   let touched=false;
   await assert.rejects(notificationRoute({
    path:'/v1/auth/notifications'+route,req:{method:route?'POST':'GET',headers:{'x-schoolday-expected-account':value}},
    user:{id:'current-account'},clock:()=>0,
    one:async()=>{touched=true;throw Error('unexpected database access')},
    fail:(status,message)=>{throw Object.assign(Error(message),{status})},
   }),{status:409});
   assert.equal(touched,false);
  }
 }
});

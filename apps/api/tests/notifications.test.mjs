import test from 'node:test';
import assert from 'node:assert/strict';
import {validDevice,pushConfig,enqueueMessage} from '../src/notifications.mjs';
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

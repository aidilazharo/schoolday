import test from 'node:test';
import assert from 'node:assert/strict';
import {photoTestAllowed,groupPhotoRoute} from '../src/group-photos.mjs';
const user={id:'user',email:'tester@example.invalid'},storage={available:true,uploadsEnabled:true,spaces:{signedDownload:async()=>{throw Error('must not sign')}}},env={SCHOOLDAY_GROUP_PHOTO_TEST_ENABLED:'yes',SCHOOLDAY_GROUP_PHOTO_TEST_EMAILS:user.email,SCHOOLDAY_GROUP_PHOTO_TEST_ROOMS:'test-room'};
test('photo testing requires explicit room, tester and private storage',()=>{
 assert.equal(photoTestAllowed(user,'test-room',storage,env),true);
 assert.equal(photoTestAllowed(user,'other',storage,env),false);
 assert.equal(photoTestAllowed({...user,email:'other@example.invalid'},'test-room',storage,env),false);
 assert.equal(photoTestAllowed(user,'test-room',storage,{}),false);
 assert.equal(photoTestAllowed(user,'test-room',{...storage,uploadsEnabled:false},env),false);
});
test('nonmembers cannot list or download group photo metadata',async()=>{
 const args={req:{method:'GET'},res:{},path:'/v1/rooms/test-room/photos',user,storage,env,one:async(_db,sql)=>sql.includes('to_regclass')?{ready:true}:null,fail:status=>{throw Object.assign(Error('denied'),{status})}};
 await assert.rejects(groupPhotoRoute(args),e=>e.status===404);
 await assert.rejects(groupPhotoRoute({...args,path:args.path+'/11111111-1111-4111-8111-111111111111'}),e=>e.status===404);
});
test('pending scan cannot be delivered or published',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const args={req:{method:'GET'},res:{},path:'/v1/rooms/test-room/photos/'+id,user,storage,env,rate:async()=>{},one:async(_db,sql)=>sql.includes('to_regclass')?{ready:true}:sql.startsWith('SELECT m.can_post')?{can_post:true}:{id,object_key:'schoolday/quarantine/'+id,content_type:'image/jpeg',state:'quarantined',scan_status:'pending'},fail:status=>{throw Object.assign(Error('denied'),{status})},body:async()=>({id,fileId:id}),transaction:async fn=>fn({})};
 await assert.rejects(groupPhotoRoute(args),e=>e.status===404);
 await assert.rejects(groupPhotoRoute({...args,req:{method:'POST'},path:'/v1/rooms/test-room/photos'}),e=>e.status===409);
});

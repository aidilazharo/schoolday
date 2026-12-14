import {enqueueMessage} from './notifications.mjs';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const list=v=>new Set((v||'').split(',').map(x=>x.trim()).filter(Boolean));
export function photoTestAllowed(user,room,storage,env=process.env){
 return env.SCHOOLDAY_GROUP_PHOTO_TEST_ENABLED==='yes'&&storage?.available===true&&storage.uploadsEnabled===true&&
 list(env.SCHOOLDAY_GROUP_PHOTO_TEST_ROOMS).has(room)&&list(env.SCHOOLDAY_GROUP_PHOTO_TEST_EMAILS?.toLowerCase()).has(user.email?.toLowerCase());
}
export function productionPhotoAllowed(storage,env=process.env){
 return env.SCHOOLDAY_GROUP_PHOTOS_ENABLED==='true'&&storage?.available===true&&storage.uploadsEnabled===true;
}
const access=' FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.user_id=$1 AND r.id=$2 AND m.active AND r.active AND i.active';
const clean=r=>r?.state==='quarantined'&&r.scan_status==='clean'&&['image/jpeg','image/png','video/mp4','application/pdf'].includes(r.content_type)&&r.object_key==='schoolday/quarantine/'+r.id;
export async function groupPhotoRoute({req,res,path,user,pool,transaction,rate,one,send,fail,body,clock,storage,env=process.env}){
 const match=/^\/v1\/rooms\/([A-Za-z0-9_-]{1,100})\/photos(?:\/([a-f0-9-]+))?$/.exec(path);
 if(!match)return false;
 const room=match[1],message=match[2];
 const ready=await one(pool,"SELECT to_regclass('public.institution_room_photos') IS NOT NULL AS ready",[]);
 if(!ready?.ready)fail(503,'Group photos require migration 015');
 const member=await one(pool,'SELECT m.can_post'+access,[user.id,room]);
 if(!member)fail(404,'Room unavailable');
 const production=productionPhotoAllowed(storage,env),allowed=production||photoTestAllowed(user,room,storage,env),enabled=allowed&&member.can_post===true;
 if(req.method==='GET'&&!message){
  const reason=!member.can_post?'read_only':!storage?.available?'storage_unavailable':!storage.uploadsEnabled?'uploads_disabled':!allowed?'photo_delivery_disabled':'ready';
  if(!allowed){send(res,200,{testSendEnabled:false,production:false,reason,videoSendEnabled:false,photos:[]});return true}
  await rate('room-photo:list:'+user.id,300);
  const {rows}=await pool.query("SELECT p.message_id AS id,f.content_type FROM institution_room_photos p JOIN institution_room_messages x ON x.id=p.message_id JOIN storage_files f ON f.id=p.file_id JOIN institution_room_members m ON m.room_id=x.room_id JOIN institution_rooms r ON r.id=x.room_id JOIN institutions i ON i.id=r.institution_id WHERE x.room_id=$2 AND m.user_id=$1 AND m.active AND r.active AND i.active AND NOT x.hidden AND f.state='quarantined' AND f.scan_status='clean' ORDER BY x.seq DESC LIMIT 100",[user.id,room]);
  send(res,200,{testSendEnabled:enabled,production,reason,videoSendEnabled:enabled&&storage.videoValidationReady===true,photos:rows.map(r=>({id:r.id,contentType:r.content_type}))});return true;
 }
 if(req.method==='GET'&&message&&uuid.test(message)){
  await rate('room-photo:download:'+user.id,300);
  if(!allowed)fail(404,'Photo unavailable');
  const row=await one(pool,"SELECT f.id,f.object_key,f.content_type,f.state,f.scan_status FROM institution_room_photos p JOIN institution_room_messages x ON x.id=p.message_id JOIN storage_files f ON f.id=p.file_id JOIN institution_room_members m ON m.room_id=x.room_id JOIN institution_rooms r ON r.id=x.room_id JOIN institutions i ON i.id=r.institution_id WHERE x.id=$3 AND x.room_id=$2 AND m.user_id=$1 AND m.active AND r.active AND i.active AND NOT x.hidden",[user.id,room,message]);
  if(!clean(row))fail(404,'Photo unavailable');
  send(res,200,{url:await storage.spaces.signedDownload(row.object_key,row.content_type),expiresIn:60});return true;
 }
 if(req.method==='POST'&&!message){
  if(!enabled)fail(503,'Group photo sending is not enabled for this account');
  await rate('room-photo:send:'+user.id,20);
  const b=await body(req),caption=typeof b.text==='string'?b.text.trim():'';
  if(typeof b.id!=='string'||typeof b.fileId!=='string'||!uuid.test(b.id)||!uuid.test(b.fileId)||Buffer.byteLength(caption)>4000)fail(400,'Invalid photo message');
  await transaction(async db=>{
   const file=await one(db,'SELECT id,object_key,content_type,state,scan_status FROM storage_files WHERE id=$1 AND owner_id=$2 FOR UPDATE',[b.fileId,user.id]);
   if(!file)fail(404,'Photo unavailable');
   if(!clean(file))fail(409,file.scan_status==='rejected'?'Media rejected by security validation':'Media is awaiting security validation');
   const label=file.content_type==='video/mp4'?'Video':file.content_type==='application/pdf'?'Document':'Photo',text=caption?label+' · '+caption:label;
   const existing=await one(db,'SELECT x.id,x.room_id,x.sender_id,x.body,p.file_id FROM institution_room_messages x LEFT JOIN institution_room_photos p ON p.message_id=x.id WHERE x.id=$1',[b.id]);
   if(existing){if(existing.room_id!==room||existing.sender_id!==user.id||existing.body!==text||existing.file_id!==b.fileId)fail(409,'Message ID conflict');return;}
   if(await one(db,'SELECT message_id FROM institution_room_photos WHERE file_id=$1',[b.fileId]))fail(409,'Photo already sent');
   const inserted=await db.query('INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) SELECT $1,$2,$3,$4,$5 FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.room_id=$2 AND m.user_id=$3 AND m.active AND m.can_post AND r.active AND i.active ON CONFLICT(id) DO NOTHING',[b.id,room,user.id,text,clock()]);
   if(!inserted.rowCount)fail(409,'Room or message unavailable');
   await db.query('INSERT INTO institution_room_photos(message_id,file_id) VALUES($1,$2)',[b.id,b.fileId]);
   await enqueueMessage(db,'group',b.id,user.id,room,clock());
  });
  send(res,200,{ok:true,testOnly:!production,pointsCharged:0});return true;
 }
 fail(405,'Photo action unavailable');
}

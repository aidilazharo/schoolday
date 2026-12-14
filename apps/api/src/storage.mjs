import {randomUUID,createHash} from 'node:crypto';
import {createSpaces,spacesConfig} from './spaces.mjs';
import {sanitizeImage,verifyImageValidator} from './image-validation.mjs';
import {sanitizeVideo,validVideoHeader,verifyVideoValidator} from './video-validation.mjs';

const MAX=10*1024*1024,QUOTA=100*1024*1024,COUNT=100;
const TYPES=new Set(['image/png','image/jpeg','application/pdf','video/mp4','video/quicktime']);
const isVideo=type=>type==='video/mp4'||type==='video/quicktime';
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const safeName=/^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,119}$/;
const keyFor=id=>'schoolday/quarantine/'+id;
export const disabledStorage=Object.freeze({available:false,uploadsEnabled:false,reason:'disabled',imageValidationReady:false,videoValidationReady:false,scanMode:null});
export async function initializeStorage({env,pool,authEnabled,makeSpaces=createSpaces,warn=console.warn}){
  if(env.SCHOOLDAY_STORAGE_ENABLED!=='true')return disabledStorage;
  let reason='configuration',spaces;
  try{
    if(!authEnabled||!pool)throw Error('Authentication required');
    const config=spacesConfig(env);
    const scanMode=env.SCHOOLDAY_STORAGE_SCAN_MODE??'image-validation';
    if(!['image-validation','clamav'].includes(scanMode))throw Error('Invalid storage scan mode');
    let imageValidationReady=false;
    if(scanMode==='image-validation'){
      reason='image-validation';
      imageValidationReady=await verifyImageValidator();
    }
    reason='migration';
    const migration=await pool.query("SELECT id FROM schema_migrations WHERE id='004-file-storage.sql'");
    if(migration.rowCount!==1)throw Error('Storage migration required');
    reason='permissions';
    const permissions=await pool.query("SELECT has_table_privilege(current_user,'storage_files','SELECT') AND has_table_privilege(current_user,'storage_files','INSERT') AND has_table_privilege(current_user,'storage_files','DELETE') AND has_column_privilege(current_user,'storage_files','state','UPDATE') AND has_column_privilege(current_user,'storage_files','updated','UPDATE') AS allowed");
    if(permissions.rows[0]?.allowed!==true)throw Error('Storage grants required');
    reason='spaces-connectivity';
    spaces=makeSpaces(config);
    await spaces.probe();
    let videoValidationReady=false;
    if(scanMode==='image-validation'&&env.SCHOOLDAY_VIDEO_VALIDATION_ENABLED==='true'){
      try{
        const installed=await pool.query("SELECT id FROM schema_migrations WHERE id='023-group-video-storage.sql'");
        if(installed.rowCount!==1)throw Error('Video migration required');
        videoValidationReady=await verifyVideoValidator();
      }catch{warn('Schoolday API warning [video-validation]: video uploads unavailable; photos unaffected.');}
    }
    return {available:true,uploadsEnabled:env.SCHOOLDAY_STORAGE_UPLOADS_ENABLED==='true',
      reason:'ready',spaces,scanMode,imageValidationReady,videoValidationReady};
  }catch{
    spaces?.close();
    warn('Schoolday API warning [storage-'+reason+']: private storage unavailable; other services unaffected.');
    return {available:false,uploadsEnabled:false,reason};
  }
}
export function validateFile(type,name,data){
  if(!TYPES.has(type)||typeof name!=='string'||!safeName.test(name)||name.includes('..')||!Buffer.isBuffer(data)||data.length<1||data.length>MAX)return false;
  if(type==='image/png')return data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&/\.png$/i.test(name);
  if(type==='image/jpeg')return data.length>=3&&data[0]===255&&data[1]===216&&data[2]===255&&/\.jpe?g$/i.test(name);
  if(isVideo(type))return validVideoHeader(data)&&(type==='video/mp4'?/\.mp4$/i.test(name):/\.mov$/i.test(name));
  if(type==='application/pdf')return data.subarray(0,5).toString('ascii')==='%PDF-'&&/\.pdf$/i.test(name);
  return false;
}
async function boundedBody(req,length,fail){
  const chunks=[];let n=0;
  for await(const chunk of req){n+=chunk.length;if(n>length||n>MAX)fail(413,'File too large');chunks.push(chunk)}
  if(n!==length)fail(400,'Invalid content length');
  return Buffer.concat(chunks,n);
}
const publicFile=r=>({id:r.id,filename:r.filename,contentType:r.content_type,sizeBytes:Number(r.size_bytes),
  state:r.state,scanStatus:r.scan_status,created:Number(r.created)});
let activeUploads=0;
export async function storageRoute({req,res,path,storage,user,pool,transaction,rate,one,send,fail,clock}){
  if(!storage?.available)fail(503,'Private storage is unavailable');
  const spaces=storage.spaces;
  if(path==='/v1/storage/upload'&&req.method==='POST'){
    if(!storage.uploadsEnabled)fail(503,'Storage uploads are not enabled');
    let type=req.headers['content-type'],name=req.headers['x-schoolday-filename'];
    const raw=req.headers['content-length'];
    if(typeof raw!=='string'||!/^[0-9]{1,8}$/.test(raw)||req.headers['transfer-encoding'])fail(411,'Content length required');
    const length=Number(raw);
    if(length<1||length>MAX)fail(413,'File too large');
    if(!TYPES.has(type)||typeof name!=='string'||!safeName.test(name)||name.includes('..'))fail(400,'Unsupported file');
    if(isVideo(type)&&storage.videoValidationReady!==true)fail(503,'Video validation unavailable');
    await rate('storage:global',120);await rate('storage:upload:'+user.id,20);
    if(activeUploads>=2)fail(429,'Upload capacity reached');
    activeUploads++;
    try{
      let bytes=await boundedBody(req,length,fail);
      if(!validateFile(type,name,bytes))fail(400,'File content or extension does not match');
      let scanStatus='pending';
      if(isVideo(type)){
        try{bytes=await sanitizeVideo(bytes)}catch{fail(400,'Invalid video. Use MP4 or MOV, up to 10 MB and 30 seconds.');}
        type='video/mp4';name='video.mp4';scanStatus='clean';
      }else if(storage.scanMode==='image-validation'&&type!=='application/pdf'){
        if(storage.imageValidationReady!==true)fail(503,'Image validation unavailable');
        try{bytes=await sanitizeImage(bytes,type)}catch{fail(400,'Invalid or unsupported image. Select a JPEG or PNG photo up to 20 megapixels.');}
        scanStatus='clean';
      }
      const storedLength=bytes.length;
      const id=randomUUID(),key=keyFor(id),digest=createHash('sha256').update(bytes).digest('hex'),now=clock();
      await transaction(async db=>{
        await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",['schoolday-storage:'+user.id]);
        const used=await one(db,'SELECT COUNT(*) AS count,COALESCE(SUM(size_bytes),0) AS bytes FROM storage_files WHERE owner_id=$1',[user.id]);
        if(Number(used.count)>=COUNT||Number(used.bytes)+storedLength>QUOTA)fail(413,'Storage quota exceeded');
        // The API can insert a decision only for bytes it has just sanitized. It never
        // updates scan_status on an existing file. Pending state prevents delivery until
        // the private object write is confirmed; PDFs and clamav-mode uploads stay pending.
        await db.query("INSERT INTO storage_files(id,owner_id,object_key,filename,content_type,size_bytes,sha256,state,created,updated,scan_status) VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8,$8,$9)",
          [id,user.id,key,name,type,storedLength,digest,now,scanStatus]);
      });
      try{
        await spaces.put(key,bytes);
        const object=await spaces.head(key);
        if(object.size!==storedLength)throw Error('Size mismatch');
        const confirmed=await pool.query("UPDATE storage_files SET state='quarantined',updated=$2 WHERE id=$1 AND state='pending'",[id,clock()]);
        if(confirmed.rowCount!==1)throw Error('Upload reservation unavailable');
      }catch{
        // Retain failed reservation for reconciliation; do not assume remote write did not happen.
        await pool.query("UPDATE storage_files SET state='failed',updated=$2 WHERE id=$1 AND state='pending'",[id,clock()]).catch(()=>{});
        fail(503,'Upload could not be confirmed; contact support');
      }
      return send(res,201,{id,filename:name,contentType:type,sizeBytes:storedLength,state:'quarantined',scanStatus});
    }finally{activeUploads--}
  }
  if(path==='/v1/storage/files'&&req.method==='GET'){
    await rate('storage:list:'+user.id,120);
    const rows=(await pool.query('SELECT id,filename,content_type,size_bytes,state,scan_status,created FROM storage_files WHERE owner_id=$1 ORDER BY created DESC,id LIMIT 100',[user.id])).rows;
    return send(res,200,{files:rows.map(publicFile)});
  }
  const match=/^\/v1\/storage\/files\/([a-f0-9-]+)(\/download)?$/.exec(path);
  if(!match||!ID.test(match[1]))fail(404,'File unavailable');
  await rate('storage:access:'+user.id,300);
  const row=await one(pool,'SELECT id,filename,content_type,size_bytes,state,scan_status,created,object_key FROM storage_files WHERE id=$1 AND owner_id=$2',[match[1],user.id]);
  if(!row||row.object_key!==keyFor(row.id))fail(404,'File unavailable');
  if(req.method==='GET'){
    if(!match[2])return send(res,200,publicFile(row));
    // Only server-sanitized new images or a trusted scanner can qualify as clean.
    if(row.state!=='quarantined'||row.scan_status!=='clean')fail(409,'File has not passed security scanning');
    return send(res,200,{url:await spaces.signedDownload(row.object_key),expiresIn:60});
  }
  if(req.method==='DELETE'&&!match[2]){
    if(row.state==='pending')fail(409,'Upload is still pending; contact support if it does not finish');
    await rate('storage:delete:'+user.id,60);
    const result=await transaction(async db=>{
      const locked=await one(db,'SELECT id FROM storage_files WHERE id=$1 AND owner_id=$2 FOR UPDATE',[row.id,user.id]);
      if(!locked)fail(404,'File unavailable');
      const schema=await one(db,"SELECT to_regclass('public.institution_room_photos') IS NOT NULL AS ready",[]);
      if(schema?.ready&&await one(db,'SELECT message_id FROM institution_room_photos WHERE file_id=$1',[row.id]))fail(409,'File is attached to a group message');
      const avatarSchema=await one(db,"SELECT to_regclass('public.account_avatars') IS NOT NULL AS ready",[]);
      if(avatarSchema?.ready&&await one(db,'SELECT user_id FROM account_avatars WHERE file_id=$1',[row.id]))fail(409,'Remove the avatar reference before deleting its file');
      return db.query("UPDATE storage_files SET state='deleting',updated=$3 WHERE id=$1 AND owner_id=$2 AND state IN ('quarantined','failed','deleting') RETURNING id",[row.id,user.id,clock()]);
    });
    if(!result.rowCount)fail(409,'File unavailable');
    try{await spaces.remove(row.object_key)}catch{fail(503,'Deletion could not be confirmed; retry later')}
    await pool.query("DELETE FROM storage_files WHERE id=$1 AND owner_id=$2 AND state='deleting'",[row.id,user.id]);
    return send(res,200,{ok:true});
  }
  fail(405,'Method not allowed');
}

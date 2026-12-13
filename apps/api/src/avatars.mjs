import {createHash} from 'node:crypto';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export function avatarState(f){
 if(!f)return 'none';
 if(f.state!=='quarantined'||f.scan_status==='rejected'||f.content_type!=='image/jpeg'||Number(f.size_bytes)>262144||Number(f.size_bytes)<1||f.object_key!=='schoolday/quarantine/'+f.id)return 'rejected';
 return f.scan_status==='clean'?'ready':'pending';
}
export async function avatarRoute({req,res,user,pool,one,body,transaction,rate,send,fail,clock,storage}){
 const id=user.id,uploadEnabled=storage?.available===true&&storage.uploadsEnabled===true;
 if(!(await one(pool,"SELECT to_regclass('public.account_avatars') IS NOT NULL AS ready",[]))?.ready)fail(503,'Avatar requires migration 020');
 if(req.method==='GET'){
  await rate('avatar:read:'+id,120);
  const f=await one(pool,'SELECT f.id,f.object_key,f.sha256,f.size_bytes,f.content_type,f.state,f.scan_status FROM account_avatars a JOIN storage_files f ON f.id=a.file_id AND f.owner_id=a.user_id WHERE a.user_id=$1',[id]);
  const state=avatarState(f);
  if(state!=='ready')return send(res,200,{state,uploadEnabled,image:null});
  if(!storage?.available)fail(503,'Avatar storage unavailable');
  if((await storage.spaces.head(f.object_key)).size!==Number(f.size_bytes))fail(503,'Avatar integrity check failed');
  const bytes=await storage.spaces.getSmall(f.object_key);
  if(bytes.length!==Number(f.size_bytes)||createHash('sha256').update(bytes).digest('hex')!==f.sha256)fail(503,'Avatar integrity check failed');
  return send(res,200,{state,uploadEnabled,image:bytes.toString('base64')});
 }
 if(req.method!=='POST')fail(405,'Avatar action unavailable');
 await rate('avatar:write:'+id,30);
 const b=await body(req);
 if(b.action==='remove'){await pool.query('DELETE FROM account_avatars WHERE user_id=$1',[id]);return send(res,200,{ok:true})}
 if(b.action!=='set'||typeof b.fileId!=='string'||!uuid.test(b.fileId))fail(400,'Invalid avatar');
 if(!uploadEnabled)fail(503,'Avatar uploads unavailable');
 await transaction(async db=>{
  const f=await one(db,'SELECT id,object_key,size_bytes,content_type,state,scan_status FROM storage_files WHERE id=$1 AND owner_id=$2 FOR UPDATE',[b.fileId,id]);
  if(!f)fail(404,'Avatar unavailable');
  if(!['pending','ready'].includes(avatarState(f)))fail(400,'Select a valid JPEG up to 256 KB');
  await db.query('INSERT INTO account_avatars(user_id,file_id,updated) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET file_id=excluded.file_id,updated=excluded.updated',[id,b.fileId,clock()]);
 });
 return send(res,200,{ok:true});
}

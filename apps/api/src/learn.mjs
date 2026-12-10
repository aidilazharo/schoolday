const root='/v1/auth/learn';
const statuses={courses:['planned','studying','completed'],resources:['saved','reviewed'],tasks:['pending','in_progress','completed'],research:['idea','researching','completed']};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const clean=(v,max,required=false)=>typeof v==='string'&&v.trim().length<=max&&(!required||v.trim().length>0)&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)?v.trim():null;
export function validateLearning(input){
 if(!input||typeof input!=='object'||typeof input.id!=='string'||!uuid.test(input.id)||!Object.hasOwn(statuses,input.kind)||!statuses[input.kind].includes(input.status))return null;
 const title=clean(input.title,160,true),subject=clean(input.subject,160),notes=clean(input.notes,4000),link=clean(input.link,2048),dueDate=clean(input.dueDate,10);
 if([title,subject,notes,link,dueDate].includes(null))return null;
 if(link){try{const url=new URL(link);if(url.protocol!=='https:'||url.username||url.password)return null}catch{return null}}
 if(dueDate){if(!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)||!Number.isFinite(Date.parse(dueDate+'T00:00:00Z'))||new Date(dueDate+'T00:00:00Z').toISOString().slice(0,10)!==dueDate)return null}
 return {id:input.id,kind:input.kind,status:input.status,title,subject,notes,link,dueDate};
}
const view=r=>({id:r.id,kind:r.kind,title:r.title,subject:r.subject,notes:r.notes,link:r.link,dueDate:r.due_date,status:r.status,created:Number(r.created),updated:Number(r.updated)});
export async function learnRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock}){
 const id=user.id;
 const ready=await one(pool,"SELECT to_regclass('learning_records') IS NOT NULL AS ready",[]);
 if(!ready?.ready)fail(503,'Learning records require database migration 009');
 if(path===root+'/records'&&req.method==='GET'){
  await rate('learn:read:'+id,360);
  const {rows}=await pool.query('SELECT * FROM learning_records WHERE user_id=$1 ORDER BY updated DESC,id LIMIT 400',[id]);
  return send(res,200,{records:rows.map(view)});
 }
 if(path===root+'/progress'&&req.method==='GET'){
  await rate('learn:progress:'+id,360);
  const data=await transaction(async db=>{
   await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const q=await one(db,'SELECT count(*) AS attempts,count(*) FILTER (WHERE correct) AS correct,COALESCE(sum(delta),0) AS points FROM startup_quiz_attempts WHERE user_id=$1',[id]);
   const {rows}=await db.query("SELECT kind,count(*) AS total,count(*) FILTER (WHERE status IN ('completed','reviewed')) AS done FROM learning_records WHERE user_id=$1 GROUP BY kind",[id]);
   const history=await db.query('SELECT slot,correct,delta,created FROM startup_quiz_attempts WHERE user_id=$1 ORDER BY created DESC,slot DESC LIMIT 50',[id]);
   return {attempts:Number(q.attempts),correct:Number(q.correct),quizPoints:Number(q.points),counts:Object.keys(statuses).map(kind=>{const r=rows.find(x=>x.kind===kind);return {kind,total:Number(r?.total||0),done:Number(r?.done||0)}}),history:history.rows.map(r=>({slot:String(r.slot),correct:r.correct,delta:Number(r.delta),created:Number(r.created)}))};
  });
  return send(res,200,data);
 }
 if(req.method!=='POST'||![root+'/save',root+'/delete'].includes(path))fail(404,'Learning action unavailable');
 await rate('learn:write:'+id,180);
 const b=await body(req);
 if(path===root+'/delete'){
  if(typeof b?.id!=='string'||!uuid.test(b.id))fail(400,'Invalid record');
  await pool.query('DELETE FROM learning_records WHERE id=$1 AND user_id=$2',[b.id,id]);
  return send(res,200,{ok:true});
 }
 const r=validateLearning(b);if(!r)fail(400,'Invalid learning record. Use a valid date and HTTPS link if provided.');
 const saved=await transaction(async db=>{
  await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
  const old=await one(db,'SELECT kind FROM learning_records WHERE id=$1 AND user_id=$2',[r.id,id]);
  if(old&&old.kind!==r.kind)fail(409,'Record type cannot change');
  if(!old){const n=await one(db,'SELECT count(*) AS n FROM learning_records WHERE user_id=$1 AND kind=$2',[id,r.kind]);if(Number(n.n)>=100)fail(409,'Maximum 100 records per learning section');}
  const result=await one(db,`INSERT INTO learning_records(id,user_id,kind,title,subject,notes,link,due_date,status,created,updated)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
   ON CONFLICT(id) DO UPDATE SET title=excluded.title,subject=excluded.subject,notes=excluded.notes,link=excluded.link,due_date=excluded.due_date,status=excluded.status,updated=excluded.updated
   WHERE learning_records.user_id=excluded.user_id AND learning_records.kind=excluded.kind RETURNING *`,[r.id,id,r.kind,r.title,r.subject,r.notes,r.link,r.dueDate,r.status,clock()]);
  if(!result)fail(409,'Record unavailable');
  return view(result);
 });
 return send(res,200,{record:saved});
}

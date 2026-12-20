import {enqueueMessage} from './notifications.mjs';
import {practiceBank} from './quick-quiz.mjs';
import {subjectBank} from './malaysia-quiz-bank.mjs';
import {avatarState} from './avatars.mjs';
import {createHash} from 'node:crypto';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const access=' FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.user_id=$1 AND r.id=$2 AND m.active AND r.active AND i.active';
const bank=[...practiceBank,...subjectBank].filter(q=>q.prompt.length<=200&&q.options.every(o=>o.text.length<=100));
export function roomQuizBank(){return bank.map(q=>({id:q.id,subject:q.subject,question:q.prompt,options:q.options.map(o=>o.text)}))}
function normalizePollPayload(b){
 if(b?.kind!==undefined&&!['poll','quiz'].includes(b.kind))return null;
 const quiz=b?.kind==='quiz';
 const source=quiz&&typeof b.bankId==='string'?bank.find(q=>q.id===b.bankId):null;
 if(b?.bankId!==undefined&&(!quiz||!source))return null;
 const question=source?.prompt??(typeof b?.question==='string'?b.question.trim():'');
 const options=source?source.options.map(o=>o.text):Array.isArray(b?.options)&&b.options.every(x=>typeof x==='string')?b.options.map(x=>x.trim()):[];
 const ends=b?.ends??null;
 const correct=quiz?(source?source.options.findIndex(o=>o.id===source.correctAnswer):b.correctChoice):null;
 const explanation=quiz?(source?.explanation??(typeof b.explanation==='string'?b.explanation.trim():'')):null;
 if(!uuid.test(b?.id||'')||!question||question.length>200||options.length<2||options.length>12||options.some(x=>!x||x.length>100)||new Set(options.map(x=>x.toLowerCase())).size!==options.length||(!quiz&&typeof b.multiple!=='boolean')||(b.anonymous!==undefined&&typeof b.anonymous!=='boolean')||(ends!==null&&!Number.isSafeInteger(ends))||(quiz&&(!Number.isInteger(correct)||correct<0||correct>=options.length||explanation.length>1000)))return null;
 return {id:b.id,question,options,multiple:quiz?false:b.multiple,ends,anonymous:quiz||b.anonymous!==false,correct,explanation};
}
function canCreatePoll(p,now){
 return p.ends===null||!(p.ends<=now||p.ends>now+366*86400000);
}
export function normalizePoll(input,now){
 const p=normalizePollPayload(input);
 return p&&canCreatePoll(p,now)?p:null;
}
export function validChoices(choices,p){
 return Array.isArray(choices)&&choices.length<=(p.multiple?p.options.length:1)&&new Set(choices).size===choices.length&&choices.every(x=>Number.isInteger(x)&&x>=0&&x<p.options.length);
}
export function serializePoll(p,now){
 const quiz=p.correct_choice!==null&&p.correct_choice!==undefined;
 const selected=p.mine??[];
 const revealed=!quiz||selected.length>0;
 return {id:p.message_id,question:p.question,options:p.options,multiple:p.multiple,ends:p.ends===null?null:Number(p.ends),closed:p.ends!==null&&Number(p.ends)<=now,
  kind:quiz?'quiz':'poll',anonymous:p.anonymous!==false,totalVotes:Number(p.total_votes||0),
  counts:p.options.map((_,n)=>revealed?Number(p.counts?.[n]||0):0),selected,
  voters:p.options.map((_,n)=>!quiz&&p.anonymous===false?(p.voters?.[n]??[]):[]),
  correctChoice:quiz&&selected.length?Number(p.correct_choice):null,explanation:quiz&&selected.length?p.explanation:null};
}
export async function roomPollRoute({req,res,path,user,pool,transaction,rate,one,send,fail,body,clock,storage}){
 const match=/^\/v1\/rooms\/([A-Za-z0-9_-]{1,100})\/polls(?:\/(bank|[a-f0-9-]{36})(?:\/(vote|avatar)(?:\/([A-Za-z0-9_-]{1,100}))?)?)?$/.exec(path);
 if(!match)return false;
 const [,room,id,action,voter]=match,now=clock(),uid=user.id;
 if(!(await one(pool,"SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='room_polls' AND column_name='correct_choice') AS ready",[]))?.ready)fail(503,'Polls and quizzes require migration 022');
 const member=await one(pool,'SELECT m.can_post'+access,[uid,room]);if(!member)fail(404,'Room unavailable');
 if(req.method==='GET'&&id==='bank'&&!action){
  await rate('poll:bank:'+uid,120);send(res,200,{questions:roomQuizBank()});return true;
 }
 if(req.method==='GET'&&action==='avatar'&&uuid.test(id)&&voter){
  await rate('poll:avatar:'+uid,600);
  const f=await one(pool,`SELECT f.id,f.object_key,f.sha256,f.size_bytes,f.content_type,f.state,f.scan_status
   FROM room_polls p JOIN institution_room_messages x ON x.id=p.message_id
   JOIN institution_room_members viewer ON viewer.room_id=x.room_id AND viewer.user_id=$1 AND viewer.active
   JOIN institution_room_members vm ON vm.room_id=x.room_id AND vm.user_id=$4 AND vm.active
   JOIN institution_rooms r ON r.id=x.room_id AND r.active JOIN institutions i ON i.id=r.institution_id AND i.active
   JOIN account_avatars a ON a.user_id=vm.user_id JOIN storage_files f ON f.id=a.file_id AND f.owner_id=a.user_id
   WHERE x.room_id=$2 AND p.message_id=$3 AND NOT x.hidden AND NOT p.anonymous AND p.correct_choice IS NULL
   AND EXISTS(SELECT 1 FROM room_poll_votes v WHERE v.message_id=p.message_id AND v.user_id=vm.user_id)`,[uid,room,id,voter]);
  let image=null;
  if(avatarState(f)==='ready'&&storage?.available){
   try{const bytes=await storage.spaces.getSmall(f.object_key);
    if(bytes.length===Number(f.size_bytes)&&createHash('sha256').update(bytes).digest('hex')===f.sha256)image=bytes.toString('base64');
   }catch{}
  }
  send(res,200,{image});return true;
 }
 if(req.method==='GET'&&!id){
  await rate('poll:read:'+uid,1000);
  const {rows}=await pool.query(`SELECT p.*,COALESCE(v.counts,'{}'::jsonb) AS counts,COALESCE(v.mine,'[]'::jsonb) AS mine,COALESCE(v.voters,'{}'::jsonb) AS voters,COALESCE(t.total_votes,0) AS total_votes
 FROM room_polls p JOIN institution_room_messages x ON x.id=p.message_id
 JOIN institution_room_members m ON m.room_id=x.room_id AND m.user_id=$1 AND m.active JOIN institution_rooms r ON r.id=x.room_id AND r.active JOIN institutions i ON i.id=r.institution_id AND i.active
 LEFT JOIN LATERAL (SELECT jsonb_object_agg(choice,n) AS counts,COALESCE(jsonb_agg(choice) FILTER(WHERE mine),'[]'::jsonb) AS mine,jsonb_object_agg(choice,preview) AS voters FROM
 (SELECT v.choice,count(*)::int n,bool_or(v.user_id=$1) mine,
 CASE WHEN NOT p.anonymous THEN to_jsonb((array_agg(jsonb_build_object('id',v.user_id,'name',u.name) ORDER BY v.user_id))[1:3]) ELSE '[]'::jsonb END preview
 FROM room_poll_votes v JOIN institution_room_members active_member ON active_member.room_id=x.room_id AND active_member.user_id=v.user_id AND active_member.active JOIN users u ON u.id=v.user_id WHERE v.message_id=p.message_id GROUP BY v.choice) a) v ON true
 LEFT JOIN LATERAL (SELECT count(DISTINCT v.user_id)::int AS total_votes FROM room_poll_votes v JOIN institution_room_members vm ON vm.room_id=x.room_id AND vm.user_id=v.user_id AND vm.active WHERE v.message_id=p.message_id) t ON true
 WHERE x.room_id=$2 AND NOT x.hidden ORDER BY x.seq DESC LIMIT 100`,[uid,room]);
  send(res,200,{polls:rows.map(p=>serializePoll(p,now)),features:{namedPolls:true,quizzes:true}});return true;
 }
 if(req.method!=='POST'||(id&&action!=='vote'))fail(405,'Poll action unavailable');
 if(!member.can_post)fail(403,'Read-only room');
 await rate('poll:write:'+uid,120);
 const b=await body(req);
 await transaction(async db=>{
  if(!(await one(db,'SELECT m.can_post'+access,[uid,room]))?.can_post)fail(403,'Room unavailable');
  if(id){
   if(!uuid.test(id))fail(404,'Poll unavailable');
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['poll:'+id]);
   const p=await one(db,'SELECT p.* FROM room_polls p JOIN institution_room_messages x ON x.id=p.message_id WHERE p.message_id=$1 AND x.room_id=$2 AND NOT x.hidden',[id,room]);
   if(!p)fail(404,'Poll unavailable');if(p.ends!==null&&Number(p.ends)<=clock())fail(409,'Poll closed');
   if(!validChoices(b.choices,p))fail(400,'Invalid vote');
   if(p.correct_choice!==null){
    if(b.quiz!==true||b.choices.length!==1)fail(400,'Submit one quiz answer');
    const old=await one(db,'SELECT choice FROM room_poll_votes WHERE message_id=$1 AND user_id=$2',[id,uid]);
    if(old){if(old.choice!==b.choices[0])fail(409,'Quiz already answered');return;}
   }else if(!p.anonymous&&b.visible!==true)fail(400,'Visible vote must be confirmed');
   await db.query('DELETE FROM room_poll_votes WHERE message_id=$1 AND user_id=$2',[id,uid]);
   for(const choice of b.choices)await db.query('INSERT INTO room_poll_votes(message_id,user_id,choice) VALUES($1,$2,$3)',[id,uid,choice]);
  }else{
   const p=normalizePollPayload(b);if(!p)fail(400,'Invalid poll or quiz');
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['poll:'+p.id]);
   const old=await one(db,'SELECT x.room_id,x.sender_id,p.question,p.options,p.multiple,p.ends,p.anonymous,p.correct_choice,p.explanation FROM institution_room_messages x LEFT JOIN room_polls p ON p.message_id=x.id WHERE x.id=$1',[p.id]);
   if(old){if(old.room_id!==room||old.sender_id!==uid||old.question!==p.question||JSON.stringify(old.options)!==JSON.stringify(p.options)||old.multiple!==p.multiple||(old.ends===null?null:Number(old.ends))!==p.ends||old.anonymous!==p.anonymous||old.correct_choice!==p.correct||old.explanation!==p.explanation)fail(409,'Poll ID conflict');return;}
   // Existing, matching writes can be acknowledged after their deadline.
   // New writes must still be timely after waiting for the per-poll lock.
   const created=clock();
   if(!canCreatePoll(p,created))fail(400,'Invalid poll or quiz');
   const inserted=await db.query('INSERT INTO institution_room_messages(id,room_id,sender_id,body,created) SELECT $1,$2,$3,$4,$5 FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id WHERE m.room_id=$2 AND m.user_id=$3 AND m.active AND m.can_post AND r.active AND i.active ON CONFLICT(id) DO NOTHING',[p.id,room,uid,(p.correct===null?'Poll: ':'Quiz: ')+p.question,created]);
   if(!inserted.rowCount)fail(409,'Room unavailable');
   await db.query('INSERT INTO room_polls(message_id,question,options,multiple,ends,anonymous,correct_choice,explanation) VALUES($1,$2,$3::jsonb,$4,$5,$6,$7,$8)',[p.id,p.question,JSON.stringify(p.options),p.multiple,p.ends,p.anonymous,p.correct,p.explanation]);
   await enqueueMessage(db,'group',p.id,uid,room,created);
  }
 });
 send(res,200,{ok:true});return true;
}

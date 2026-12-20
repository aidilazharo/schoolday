import {currentClassActivityEnrollment,institutionConsentPolicy} from './institution-access.mjs';

const pathFor=/^\/v1\/rooms\/([a-zA-Z0-9_-]{1,100})\/pinned-notice$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
// A user-created class/course writes subgroup_details in the same transaction.
export const classNoticeOfficialRoom=`NOT r.community_group AND r.kind IN ('class','course')
 AND NOT EXISTS(SELECT 1 FROM subgroup_details sd WHERE sd.room_id=r.id)`;
const eligibleRoom=`WITH eligible_room AS (
 SELECT r.id,r.institution_id,(m.role='teacher' AND m.can_post AND e.age_band='adult') AS can_manage
 FROM institution_rooms r
 JOIN institutions i ON i.id=r.institution_id AND i.active
 JOIN institution_room_members m ON m.room_id=r.id AND m.user_id=$1 AND m.active
 JOIN institution_enrollments e ON e.user_id=m.user_id AND e.role=m.role AND e.institution_id=r.institution_id
 WHERE r.id=$2 AND r.active AND ${classNoticeOfficialRoom}
   AND ${currentClassActivityEnrollment}
   AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id=m.user_id AND s.digest=$6 AND s.expires>$3)
)`;
const availableMessage=`NOT x.hidden AND NOT EXISTS(SELECT 1 FROM room_message_hides h WHERE h.message_id=x.id AND h.user_id=$1)`;
const verifiedAuthor=`EXISTS (SELECT 1 FROM institution_room_members a
 JOIN institution_enrollments ae ON ae.institution_id=r.institution_id AND ae.user_id=a.user_id
 WHERE a.room_id=r.id AND a.user_id=x.sender_id AND a.active AND a.role='teacher' AND a.can_post
   AND ae.role='teacher' AND ae.age_band='adult' AND ae.revoked_at IS NULL AND ae.verified_at<=$3)`;

async function ready(db,one,write){
 const row=await one(db,`SELECT
  COALESCE(has_table_privilege(current_user,to_regclass('public.institution_class_notice_pins'),'SELECT'),false)
  AND COALESCE(has_table_privilege(current_user,to_regclass('public.room_message_hides'),'SELECT'),false)
  AND COALESCE(has_table_privilege(current_user,to_regclass('public.subgroup_details'),'SELECT'),false)
  AND COALESCE(has_table_privilege(current_user,to_regclass('public.institution_enrollments'),'SELECT'),false)
  AND COALESCE(has_table_privilege(current_user,to_regclass('public.institution_guardianships'),'SELECT'),false)
  AND COALESCE(has_table_privilege(current_user,to_regclass('public.institution_guardian_decisions'),'SELECT'),false)
  AND (NOT $1::boolean OR (
   COALESCE(has_table_privilege(current_user,to_regclass('public.institution_class_notice_pins'),'INSERT'),false)
   AND COALESCE(has_column_privilege(current_user,to_regclass('public.institution_class_notice_pins'),'message_id','UPDATE'),false)
  )) AS ready`,[write]);
 return row?.ready===true;
}

export const classNoticeReadiness=(db,one)=>ready(db,one,false);

export async function classNoticeRoute({path,req,res,user,pool,one,body,rate,send,fail,clock,currentDigest,classNoticeEnabled}){
 const match=pathFor.exec(path);
 if(!match)return false;
 if(classNoticeEnabled!==true)fail(404,'Class notices unavailable');
 const write=req.method==='POST';
 if(!write&&req.method!=='GET')fail(405,'Method not allowed');
 await rate('rooms:pinned-notice:'+(write?'write':'read')+':'+user.id,write?20:240);
 if(!await ready(pool,one,write))fail(503,'Class notices are not configured');
 const now=clock(),{version,maximumAgeMs}=institutionConsentPolicy;
 const params=[user.id,match[1],now,version,now-maximumAgeMs,currentDigest];
 if(write){
  const b=await body(req);
  if(Object.keys(b).length!==1||!Object.hasOwn(b,'messageId')||(b.messageId!==null&&(typeof b.messageId!=='string'||!uuid.test(b.messageId))))fail(400,'Choose an existing class message or clear the notice');
  const recorded=clock();
  params[2]=recorded;
  params[4]=recorded-maximumAgeMs;
  const result=await one(pool,`${eligibleRoom}, target AS (
   SELECT r.id FROM eligible_room r WHERE r.can_manage AND ($7::text IS NULL OR EXISTS (
    SELECT 1 FROM institution_room_messages x
    WHERE x.id=$7 AND x.room_id=r.id AND x.sender_id=$1 AND ${availableMessage}
   ))
  ), changed AS (
   INSERT INTO institution_class_notice_pins AS current_pin (room_id,message_id)
    SELECT id,$7 FROM target
    ON CONFLICT (room_id) DO UPDATE SET message_id=excluded.message_id
     WHERE current_pin.message_id IS DISTINCT FROM excluded.message_id
    RETURNING 1
  ) SELECT EXISTS(SELECT 1 FROM target) AS available`,[...params,b.messageId]);
  if(!result?.available)fail(404,'Class notice unavailable');
  send(res,200,{ok:true});
  return true;
 }
 const row=await one(pool,`${eligibleRoom}
  SELECT r.can_manage,n.id,n.body,n.created FROM eligible_room r
  LEFT JOIN LATERAL (
   SELECT x.id,x.body,x.created FROM institution_class_notice_pins p
   JOIN institution_room_messages x ON x.id=p.message_id AND x.room_id=r.id
   WHERE p.room_id=r.id AND ${availableMessage} AND ${verifiedAuthor}
  ) n ON true`,params);
 if(!row)fail(404,'Class notice unavailable');
 send(res,200,{canManage:row.can_manage,notice:row.id?{id:row.id,text:row.body,created:Number(row.created)}:null});
 return true;
}

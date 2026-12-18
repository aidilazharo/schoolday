import {randomUUID} from 'node:crypto';
import {visibleToMember} from './room-message-actions.mjs';
import {roomAppealsRoute} from './room-moderation-appeals.mjs';

const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const submitPath=new RegExp('^/v1/rooms/([a-zA-Z0-9_-]{1,100})/messages/('+uuid+')/report$');
const queuePath=new RegExp('^/v1/rooms/([a-zA-Z0-9_-]{1,100})/moderation/reports(?:/('+uuid+')/decision)?$');
const reasons=new Set(['harassment','safety','spam','other']);
const outcomes=new Set(['upheld','dismissed']);
const activeMember=`FROM institution_rooms r
  JOIN institutions i ON i.id=r.institution_id AND i.active
  JOIN institution_room_members m ON m.room_id=r.id AND m.user_id=$1 AND m.active`;
const restrictedRoom='r.id=$2 AND r.active AND NOT r.community_group';
const moderator=`${restrictedRoom} AND m.role='administrator' AND NOT m.community_admin_retired`;
const moderatorCases=`${activeMember}
  JOIN institution_room_messages x ON x.room_id=r.id AND x.sender_id<>m.user_id
  JOIN institution_message_reports q ON q.message_id=x.id AND q.reporter_id<>m.user_id`;

async function schemaReady(pool){
  const {rows:[row]}=await pool.query(`SELECT
    COALESCE(has_table_privilege(current_user,to_regclass('public.institution_message_reports'),'SELECT'),false)
    AND COALESCE(has_table_privilege(current_user,to_regclass('public.institution_message_reports'),'INSERT'),false)
    AND COALESCE(has_table_privilege(current_user,to_regclass('public.institution_moderator_decisions'),'SELECT'),false)
    AND COALESCE(has_table_privilege(current_user,to_regclass('public.institution_moderator_decisions'),'INSERT'),false)
    AND NOT COALESCE(has_table_privilege(current_user,to_regclass('public.institution_moderator_decisions'),'UPDATE,DELETE,TRUNCATE'),false)
    AS ready`);
  return row?.ready===true;
}

export async function roomModerationRoute({path,req,res,user,pool,one,body,rate,send,fail,clock}){
  const submit=submitPath.exec(path), queue=queuePath.exec(path);
  if(!submit&&!queue)return roomAppealsRoute({path,req,res,user,pool,one,body,rate,send,fail,clock});
  const room=(submit||queue)[1], reportId=queue?.[2], uid=user.id;
  if(req.method!==(submit||reportId?'POST':'GET'))fail(405,'Method not allowed');
  await rate('rooms:moderation:'+(submit?'submit':reportId?'decision':'list')+':'+uid,submit?12:120);
  if(!await schemaReady(pool))fail(503,'Institution moderation unavailable');

  if(submit){
    const {reason}=await body(req);
    if(!reasons.has(reason))fail(400,'Invalid report reason');
    const record=await one(pool,`WITH target AS (
      SELECT x.id ${activeMember} JOIN institution_room_messages x ON x.room_id=r.id
      WHERE ${restrictedRoom} AND x.id=$3 AND NOT x.hidden AND x.sender_id<>$1${visibleToMember}
    ), saved AS (
      INSERT INTO institution_message_reports (id,message_id,reporter_id,reason,created)
        SELECT $4,id,$1,$5,$6 FROM target ON CONFLICT(message_id,reporter_id) DO NOTHING
        RETURNING id
    ) SELECT EXISTS(SELECT 1 FROM target) AS available, EXISTS(SELECT 1 FROM saved) AS saved`,
    [uid,room,submit[2],randomUUID(),reason,clock()]);
    if(!record?.available)fail(404,'Room message unavailable');
    send(res,record.saved?201:200,{reported:true});
    return true;
  }

  if(reportId){
    const {outcome}=await body(req);
    if(!outcomes.has(outcome))fail(400,'Invalid moderation decision');
    // An incident can be decided once. Recording it does not hide content
    // or change membership; those actions require separate explicit policy.
    const row=await one(pool,`WITH target AS (
      SELECT q.id ${moderatorCases} WHERE ${moderator} AND q.id=$3
    ), saved AS (
      INSERT INTO institution_moderator_decisions (report_id,moderator_id,outcome,created)
        SELECT id,$1,$4,$5 FROM target ON CONFLICT(report_id) DO NOTHING RETURNING report_id
    ) SELECT EXISTS(SELECT 1 FROM target) AS available, EXISTS(SELECT 1 FROM saved) AS saved`,
    [uid,room,reportId,outcome,clock()]);
    if(!row?.available)fail(404,'Moderation case unavailable');
    if(!row.saved)fail(409,'Moderation case already decided');
    send(res,201,{recorded:true});
    return true;
  }

  // The empty queue and the non-authorized query are distinct, without
  // exposing whether the room exists to an unauthorized account.
  const {rows}=await pool.query(`SELECT c.id,c.message_id,c.reason,c.created,c.body,c.outcome,c.decided
    ${activeMember} LEFT JOIN LATERAL (
      SELECT q.id,q.message_id,q.reason,q.created,x.body,d.outcome,d.created AS decided
      FROM institution_message_reports q JOIN institution_room_messages x ON x.id=q.message_id
      LEFT JOIN institution_moderator_decisions d ON d.report_id=q.id
      WHERE x.room_id=r.id AND q.reporter_id<>m.user_id AND x.sender_id<>m.user_id
      ORDER BY (d.report_id IS NOT NULL),q.created,q.id LIMIT 100
    ) c ON true WHERE ${moderator} ORDER BY (c.outcome IS NOT NULL),c.created,c.id`,[uid,room]);
  if(!rows.length)fail(404,'Moderation queue unavailable');
  send(res,200,{reports:rows.filter(r=>r.id).map(r=>({id:r.id,messageId:r.message_id,
    reason:r.reason,created:Number(r.created),text:r.body,outcome:r.outcome,
    decided:r.decided===null?null:Number(r.decided)}))});
  return true;
}

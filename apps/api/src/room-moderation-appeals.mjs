const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ownPath=new RegExp('^/v1/rooms/([a-zA-Z0-9_-]{1,100})/moderation/my-reports(?:/('+uuid+')/appeal)?$');
const reviewPath=new RegExp('^/v1/rooms/([a-zA-Z0-9_-]{1,100})/moderation/appeals(?:/('+uuid+')/decision)?$');
const reasons=new Set(['incorrect_disposition','safety_context','other']);
const outcomes=new Set(['upheld','dismissed']);
const activeMember=`FROM institution_rooms r
  JOIN institutions i ON i.id=r.institution_id AND i.active
  JOIN institution_room_members m ON m.room_id=r.id AND m.user_id=$1 AND m.active`;
const restrictedRoom='r.id=$2 AND r.active AND NOT r.community_group';
const moderator=`${restrictedRoom} AND m.role='administrator' AND NOT m.community_admin_retired`;
// Check both table and column grants on every request, including after a role change.
export const moderationReadySql=`SELECT COALESCE(bool_and(
  COALESCE(has_table_privilege(current_user,relation,'SELECT'),false)
  AND COALESCE(has_table_privilege(current_user,relation,'INSERT'),false)
  AND NOT has_any_column_privilege(current_user,relation,'UPDATE,REFERENCES')
  AND NOT has_table_privilege(current_user,relation,'DELETE,TRUNCATE,TRIGGER')
),false) AS ready
FROM (
  SELECT to_regclass(name) AS relation FROM unnest($1::text[]) AS names(name)
) tables`;
export const reportTables=['public.institution_message_reports','public.institution_moderator_decisions'];
const appealTables=[...reportTables,'public.institution_moderation_appeals','public.institution_appeal_decisions'];
const reviewerScope='q.reporter_id<>m.user_id AND x.sender_id<>m.user_id AND d.moderator_id<>m.user_id';

export async function roomAppealsRoute({path,req,res,user,pool,one,body,rate,send,fail,clock}){
  const own=ownPath.exec(path), review=reviewPath.exec(path);
  if(!own&&!review)return false;
  const [,room,id]=own||review,uid=user.id;
  if(req.method!==(id?'POST':'GET'))fail(405,'Method not allowed');
  await rate('rooms:moderation-appeals:'+uid,120);
  if(!(await one(pool,moderationReadySql,[appealTables]))?.ready)fail(503,'Institution moderation appeals unavailable');

  if(own&&id){
    const {reason}=await body(req);
    if(!reasons.has(reason))fail(400,'Invalid appeal reason');
    const row=await one(pool,`WITH target AS (
      SELECT q.id ${activeMember}
      JOIN institution_room_messages x ON x.room_id=r.id
      JOIN institution_message_reports q ON q.message_id=x.id AND q.reporter_id=m.user_id
      JOIN institution_moderator_decisions d ON d.report_id=q.id AND d.outcome='dismissed'
      WHERE ${restrictedRoom} AND q.id=$3
    ), saved AS (
      INSERT INTO institution_moderation_appeals (report_id,reason,created)
        SELECT id,$4,$5 FROM target ON CONFLICT(report_id) DO NOTHING RETURNING report_id
    ) SELECT EXISTS(SELECT 1 FROM target) AS available, EXISTS(SELECT 1 FROM saved) AS saved`,
    [uid,room,id,reason,clock()]);
    if(!row?.available)fail(404,'Report unavailable for appeal');
    if(!row.saved)fail(409,'This report has already been appealed');
    send(res,201,{appealed:true});
    return true;
  }

  if(own){
    const {rows}=await pool.query(`SELECT c.id,c.reason,c.created,c.outcome,c.appealed,c.appeal_outcome
      ${activeMember} LEFT JOIN LATERAL (
        SELECT q.id,q.reason,q.created,d.outcome,a.created AS appealed,v.outcome AS appeal_outcome
        FROM institution_message_reports q JOIN institution_room_messages x ON x.id=q.message_id
        LEFT JOIN institution_moderator_decisions d ON d.report_id=q.id
        LEFT JOIN institution_moderation_appeals a ON a.report_id=q.id
        LEFT JOIN institution_appeal_decisions v ON v.report_id=q.id
        WHERE x.room_id=r.id AND q.reporter_id=m.user_id
        ORDER BY q.created DESC,q.id LIMIT 50
      ) c ON true WHERE ${restrictedRoom} ORDER BY c.created DESC,c.id`,[uid,room]);
    if(!rows.length)fail(404,'Room unavailable');
    send(res,200,{reports:rows.filter(r=>r.id).map(r=>({id:r.id,reason:r.reason,
      created:Number(r.created),outcome:r.outcome,appealed:r.appealed!==null,
      appealOutcome:r.appeal_outcome}))});
    return true;
  }

  if(id){
    const {outcome}=await body(req);
    if(!outcomes.has(outcome))fail(400,'Invalid appeal decision');
    const row=await one(pool,`WITH target AS (
      SELECT q.id ${activeMember}
      JOIN institution_room_messages x ON x.room_id=r.id
      JOIN institution_message_reports q ON q.message_id=x.id
      JOIN institution_moderator_decisions d ON d.report_id=q.id AND d.outcome='dismissed'
      JOIN institution_moderation_appeals a ON a.report_id=q.id
      WHERE ${moderator} AND q.id=$3 AND ${reviewerScope}
    ), saved AS (
      INSERT INTO institution_appeal_decisions (report_id,reviewer_id,outcome,created)
        SELECT id,$1,$4,$5 FROM target ON CONFLICT(report_id) DO NOTHING RETURNING report_id
    ) SELECT EXISTS(SELECT 1 FROM target) AS available, EXISTS(SELECT 1 FROM saved) AS saved`,
    [uid,room,id,outcome,clock()]);
    if(!row?.available)fail(404,'Appeal unavailable');
    if(!row.saved)fail(409,'Appeal already decided');
    send(res,201,{recorded:true});
    return true;
  }

  const {rows}=await pool.query(`SELECT c.id,c.reason,c.report_reason,c.created,c.body,c.outcome
    ${activeMember} LEFT JOIN LATERAL (
      SELECT q.id,a.reason,q.reason AS report_reason,a.created,x.body,v.outcome
      FROM institution_moderation_appeals a JOIN institution_message_reports q ON q.id=a.report_id
      JOIN institution_room_messages x ON x.id=q.message_id
      JOIN institution_moderator_decisions d ON d.report_id=q.id AND d.outcome='dismissed'
      LEFT JOIN institution_appeal_decisions v ON v.report_id=q.id
      WHERE x.room_id=r.id AND ${reviewerScope}
      ORDER BY (v.report_id IS NOT NULL),a.created,q.id LIMIT 100
    ) c ON true WHERE ${moderator} ORDER BY (c.outcome IS NOT NULL),c.created,c.id`,[uid,room]);
  if(!rows.length)fail(404,'Appeal queue unavailable');
  send(res,200,{appeals:rows.filter(r=>r.id).map(r=>({reportId:r.id,reason:r.reason,
    reportReason:r.report_reason,created:Number(r.created),text:r.body,outcome:r.outcome}))});
  return true;
}

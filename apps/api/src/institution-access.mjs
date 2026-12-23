import {normalizeInstitutionName} from './institution-names.mjs';
const base='/v1/auth/institution-access';
const institutionId=/^[A-Za-z0-9_-]{1,100}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const scope='class-activities';
export const institutionConsentPolicy=Object.freeze({
  scope, version:1, maximumAgeMs:365*24*60*60*1000
});

// The eligibility predicate assumes a decision may be revoked at any time.
// Every guarded read checks current trusted facts in the same SQL snapshot.
const guardianRows=`
  FROM institution_guardianships g
  JOIN institution_enrollments p ON p.id=g.guardian_enrollment_id AND p.institution_id=g.institution_id
  JOIN institution_enrollments s ON s.id=g.student_enrollment_id AND s.institution_id=g.institution_id
  JOIN institutions i ON i.id=g.institution_id
`;
const activeGuardianship=`i.active AND p.role='parent' AND p.age_band='adult' AND s.role='student'
  AND p.user_id<>s.user_id AND p.revoked_at IS NULL AND s.revoked_at IS NULL AND g.revoked_at IS NULL
  AND p.verified_at<=$3 AND s.verified_at<=$3 AND g.verified_at<=$3 AND g.expires_at>$3`;
const latestDecision=`LEFT JOIN LATERAL (
  SELECT d.decision,d.recorded_at
  FROM institution_guardian_decisions d WHERE d.guardianship_id=g.id AND d.policy_version=$4
  ORDER BY d.seq DESC LIMIT 1
) consent ON true`;

// Grants are valid from verification until (but excluding) the age limit.
const currentGrant=`consent.decision='grant' AND consent.recorded_at BETWEEN g.verified_at AND $3
  AND consent.recorded_at>$5`;

// Shared class-activities eligibility across authorized class surfaces. The caller supplies
// an enrollment alias e, $3 = now, $4 = policy version and $5 = exclusive consent cutoff.
export const currentClassActivityEnrollment=`e.revoked_at IS NULL AND e.verified_at<=$3 AND (
  (e.role IN ('student','teacher') AND e.age_band='adult') OR
  (e.role='student' AND e.age_band='minor' AND EXISTS (
    SELECT 1 ${guardianRows} ${latestDecision}
    WHERE g.student_enrollment_id=e.id AND ${activeGuardianship} AND ${currentGrant}
  ))
)`;

export async function institutionAccessRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,lockAccount,currentDigest}) {
  const suffix=path.slice(base.length);
  const roomAccess=/^\/class-activities\/([^/]+)\/rooms$/.exec(suffix);
  const read=req.method==='GET'&&(suffix==='/enrollments'||suffix==='/guardianships'||roomAccess);
  const write=req.method==='POST'&&suffix==='/consent';
  if(!read&&!write)fail(404,'Institution access feature unavailable');
  if(roomAccess&&!institutionId.test(roomAccess[1]))fail(404,'Institution access unavailable');
  await rate('institution-access:'+user.id+(write?':change':':read'),write?30:180);
  const installed=await one(pool,`SELECT to_regclass('public.institution_enrollments') IS NOT NULL
    AND to_regclass('public.institution_guardianships') IS NOT NULL
    AND to_regclass('public.institution_guardian_decisions') IS NOT NULL AS ready`,[]);
  if(!installed?.ready)fail(503,'Institution access is not configured');

  const now=clock(),{version,maximumAgeMs}=institutionConsentPolicy;
  if(suffix==='/enrollments'){
    const {rows}=await pool.query(`SELECT e.institution_id,i.name,i.kind,e.role
      FROM institution_enrollments e JOIN institutions i ON i.id=e.institution_id
      WHERE e.user_id=$1 AND e.revoked_at IS NULL AND e.verified_at<=$2 AND i.active
        AND EXISTS (SELECT 1 FROM sessions ses WHERE ses.user_id=$1 AND ses.digest=$3 AND ses.expires>$2)
      ORDER BY e.institution_id,e.role LIMIT 200`,[user.id,now,currentDigest]);
    return send(res,200,{enrollments:rows.map(r=>({institutionId:r.institution_id,institutionName:normalizeInstitutionName(r.name,r.kind),role:r.role}))});
  }
  if(suffix==='/guardianships'){
    const {rows}=await pool.query(`SELECT g.id,g.institution_id,
      COALESCE(${currentGrant},false) AS granted
      ${guardianRows} ${latestDecision}
      WHERE p.user_id=$1 AND EXISTS (SELECT 1 FROM sessions ses WHERE ses.user_id=$1 AND ses.digest=$2 AND ses.expires>$3) AND ${activeGuardianship} AND s.age_band='minor'
      ORDER BY g.institution_id,g.id LIMIT 200`,[user.id,currentDigest,now,version,now-maximumAgeMs]);
    // A relationship UUID is sufficient for consent. No learner name, email, or age is returned.
    return send(res,200,{policyVersion:version,scope,guardianships:rows.map(r=>({id:r.id,institutionId:r.institution_id,granted:r.granted}))});
  }
  if(write){
    const b=await body(req);
    if(typeof b.guardianshipId!=='string'||!uuid.test(b.guardianshipId)||b.scope!==scope||
       b.policyVersion!==version||!['grant','revoke'].includes(b.decision))fail(400,'Choose a valid institution consent decision');
    await transaction(async db=>{
      // Serialize the guardian’s choices and re-check the session after any account recovery.
      await lockAccount(db,user.email);
      const recorded=clock();
      if(!await one(db,'SELECT 1 FROM sessions WHERE user_id=$1 AND digest=$2 AND expires>$3',[user.id,currentDigest,recorded]))fail(401,'Please sign in again');
      const result=await db.query(`INSERT INTO institution_guardian_decisions(guardianship_id,policy_version,decision,recorded_at)
        SELECT g.id,$4,$5,$3 ${guardianRows}
        WHERE p.user_id=$1 AND g.id=$2::uuid AND ${activeGuardianship}
          AND ($5='revoke' OR s.age_band='minor')`,[user.id,b.guardianshipId,recorded,version,b.decision]);
      if(!result.rowCount)fail(404,'Guardianship unavailable');
    });
    return send(res,200,{ok:true,scope,policyVersion:version,decision:b.decision});
  }

  const {rows}=await pool.query(`WITH eligible AS MATERIALIZED (
    SELECT e.user_id,e.role FROM institution_enrollments e JOIN institutions i ON i.id=e.institution_id
    WHERE e.user_id=$1 AND e.institution_id=$2 AND i.active AND ${currentClassActivityEnrollment}
      AND EXISTS (SELECT 1 FROM sessions ses WHERE ses.user_id=$1 AND ses.digest=$6 AND ses.expires>$3)
  )
  SELECT r.id,r.name,r.kind
  FROM eligible e
  LEFT JOIN LATERAL (
    SELECT rooms.id,rooms.name,rooms.kind
    FROM institution_room_members m JOIN institution_rooms rooms ON rooms.id=m.room_id
    WHERE m.user_id=e.user_id AND m.role=e.role AND m.active AND rooms.active
      AND rooms.institution_id=$2 AND NOT rooms.community_group AND rooms.kind IN ('class','course')
    ORDER BY rooms.id LIMIT 200
  ) r ON true
  ORDER BY r.id NULLS LAST LIMIT 200`,[user.id,roomAccess[1],now,version,now-maximumAgeMs,currentDigest]);
  if(!rows.length)fail(404,'Institution access unavailable');
  const rooms=rows.filter(r=>r.id!==null).map(r=>({id:r.id,name:r.name,kind:r.kind}));
  return send(res,200,{institutionId:roomAccess[1],rooms});
}

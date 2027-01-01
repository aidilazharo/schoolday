import {normalizeInstitutionName} from './institution-names.mjs';

// Match the existing subgroup stalled-refresh ceiling. This is a short,
// metadata-only lease, not proof of continuing membership while disconnected.
export const ROOM_METADATA_MAX_AGE_MS=75_000;
const LIMIT=200;
const revisionPattern=/^[a-f0-9]{64}$/;
const idPattern=/^[A-Za-z0-9_-]{1,160}$/;
const roomPattern=/^[A-Za-z0-9_-]{1,100}$/;
const institutions=new Set(['kindergarten','school','university','college']);
const kinds=new Set(['wall','class','course','club','research','staff','administration','support','standard','form','subject','faculty','department','programme','teacher','parent','alumni']);
const logos=new Set(['sk','smk','um']);
const validName=(value,limit)=>typeof value==='string'&&value.trim().length>0&&value.length<=limit&&!/[\p{Cc}\p{Cf}]/u.test(value);

export function parseKnownRoomRevisions(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!Object.hasOwn(value,'known'))return null;
 const known=value.known;
 return Array.isArray(known)&&known.length<=LIMIT&&known.every(x=>typeof x==='string'&&revisionPattern.test(x))&&new Set(known).size===known.length?known:null;
}
function publicProjection(row){
 if(!row||typeof row.id!=='string'||!roomPattern.test(row.id)||typeof row.institution_id!=='string'||!idPattern.test(row.institution_id)
  ||!institutions.has(row.institution_kind)||!kinds.has(row.kind)||!validName(row.name,120)||!validName(row.institution_name,160)
  ||(row.logo_key!==null&&!logos.has(row.logo_key)))return null;
 const institutionName=normalizeInstitutionName(row.institution_name,row.institution_kind);
 const name=row.id.startsWith('community-')?normalizeInstitutionName(row.name,row.institution_kind):row.name.trim();
 if(!validName(institutionName,160)||!validName(name,120))return null;
 return {id:row.id,name,kind:row.kind,institutionId:row.institution_id,institutionName,institutionKind:row.institution_kind,logoKey:row.logo_key};
}

export async function joinedRoomMetadataRoute({path,req,res,user,transaction,rate,body,send,fail,clock,currentDigest,digest,lockAccount,offlineRoomMetadataEnabled}){
 if(path!=='/v1/rooms/joined-metadata/sync')return false;
 if(offlineRoomMetadataEnabled!==true)fail(404,'Offline joined-room metadata unavailable');
 if(req.method!=='POST')fail(405,'Method not allowed');
 const expected=req.headers?.['x-schoolday-expected-account'];
 if(typeof expected!=='string'||!expected)fail(400,'Expected account is required');
 if(expected!==user.id)fail(409,'Account changed; reopen Schoolday.');
 const known=parseKnownRoomRevisions(await body(req));
 if(!known)fail(400,'Invalid metadata revisions');
 await rate('joined-room-metadata:'+user.id,120);
 const started=clock();
 if(!Number.isSafeInteger(started)||started<0||!Number.isSafeInteger(started+ROOM_METADATA_MAX_AGE_MS))fail(401,'Please sign in again');
 const {sessionExpires,rows}=await transaction(async db=>{
  // Serialize application retirement using the same account lock as logout.
  await lockAccount(db,user.email);
  // Recheck the exact authenticated session, not a client-supplied session ID.
  const session=(await db.query('SELECT expires FROM sessions WHERE digest=$1 AND user_id=$2 AND expires>$3',[currentDigest,user.id,started])).rows[0];
  const sessionExpires=Number(session?.expires);
  if(!Number.isSafeInteger(sessionExpires)||sessionExpires<=started)fail(401,'Please sign in again');
  // A single authorization snapshot: joined rooms only. A subgroup also
  // requires current parent membership, and closed groups are never leased.
  // Never query a caller-supplied room or revision; no previews, permissions,
  // participants, invite status or other private discovery fields.
  const {rows}=await db.query(`SELECT r.id,r.name,r.kind,i.id AS institution_id,i.name AS institution_name,i.kind AS institution_kind,i.logo_key
   FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id
   JOIN institutions i ON i.id=r.institution_id LEFT JOIN subgroup_details d ON d.room_id=r.id
   WHERE m.user_id=$1 AND m.active AND r.active AND i.active
   AND (r.id NOT LIKE 'subgroup-%' OR (d.room_id IS NOT NULL AND NOT d.closed
    AND EXISTS (SELECT 1 FROM institution_rooms parent JOIN institution_room_members parent_member ON parent_member.room_id=parent.id
     WHERE parent.institution_id=r.institution_id AND parent.community_group AND parent.active AND parent_member.user_id=$1 AND parent_member.active)))
   ORDER BY r.id LIMIT 200`,[user.id]);
  const current=(await db.query('SELECT expires FROM sessions WHERE digest=$1 AND user_id=$2 AND expires>$3',[currentDigest,user.id,started])).rows[0];
  if(!current||Number(current.expires)!==sessionExpires)fail(401,'Please sign in again');
  return {sessionExpires,rows};
 });
 const finished=clock(),expiresAt=Math.min(sessionExpires,started+ROOM_METADATA_MAX_AGE_MS);
 if(!Number.isSafeInteger(finished)||finished<started||finished>=expiresAt)fail(401,'Please sign in again');
 // This opaque label cannot authenticate requests; each new session gets
 // different revisions even when membership and display names are unchanged.
 const scope=digest('joined-room-metadata-scope',JSON.stringify([1,user.id,currentDigest]));
 const remaining=new Set(known),order=[],upserts=[],seen=new Set();
 for(const source of rows.slice(0,LIMIT)){
  const room=publicProjection(source);
  if(!room||seen.has(room.id))continue;
  seen.add(room.id);
  const revision=digest('joined-room-metadata-revision',JSON.stringify([scope,room]));
  order.push(revision);
  if(!remaining.delete(revision))upserts.push({revision,room});
 }
 // Complete manifest for this bounded authorized window. Tombstones only
 // echo opaque input revisions that no longer appear; they disclose no IDs.
 send(res,200,{schema:1,account:user.id,scope,issuedAt:started,serverTime:finished,expiresAt,order,upserts,tombstones:[...remaining]});
 return true;
}

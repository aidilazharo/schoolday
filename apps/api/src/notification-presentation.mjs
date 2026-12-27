import {normalizeInstitutionName} from './institution-names.mjs';
const known=Object.freeze({'my-sk-cyberjaya':'sk','my-smk-cyberjaya':'smk','my-um':'um'});
const knownNames=Object.freeze({'my-sk-cyberjaya':'SK Cyberjaya','my-smk-cyberjaya':'SMK Cyberjaya','my-um':'Universiti Malaya'});
// Bound labels by UTF-16 units without cutting a surrogate pair. Remove
// control/format characters and malformed lone surrogates before presentation.
function safeLabel(value,max){
 const cleaned=value.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,' ').replace(/\s+/g,' ').trim();
 let result='';
 for(const character of cleaned){if(result.length+character.length>max)break;result+=character}
 return result.trimEnd();
}
export function notificationPresentation(row){
 const generic={title:'Schoolday',body:'You have a new notification.',logoKey:'schoolday'};
 if(row.kind!=='group'||row.show_institution!==true||typeof row.institution_name!=='string'||typeof row.institution_id!=='string')return generic;
 const clean=safeLabel(normalizeInstitutionName(row.institution_name,row.institution_kind),120);
 if(!clean)return generic;
 // Subgroup metadata is supplied only by the server's active-membership join.
 const subgroup=row.subgroup_authorized===true&&typeof row.subgroup_name==='string'
  ?safeLabel(row.subgroup_name,120):'';
 const session=subgroup&&typeof row.subgroup_session==='string'
  ?safeLabel(row.subgroup_session,40):'';
 const title=session?safeLabel(subgroup,117-session.length)+' · '+session:subgroup;
 const institution=Object.hasOwn(knownNames,row.institution_id)?knownNames[row.institution_id]:clean;
 return {...generic,title:title||institution,logoKey:Object.hasOwn(known,row.institution_id)?known[row.institution_id]:'schoolday'};
}

// APNs requires mutable-content to invoke the iOS Notification Service Extension.
export function apnsNotificationPayload(row){
 const presentation=notificationPresentation(row);
 const payload={aps:{alert:{title:presentation.title,body:presentation.body},sound:'default'}};
 if(row.kind==='group'&&row.show_institution===true&&presentation.logoKey!=='schoolday'&&typeof row.room_id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(row.room_id)){
  payload.aps['mutable-content']=1;
  payload.aps['thread-id']=row.room_id;
  payload.logoKey=presentation.logoKey;
  payload.conversationId=row.room_id;
 }
 return payload;
}
// Shared inbox/push metadata. An exact active room membership is required;
// subgroup identity additionally requires current parent membership.
export const notificationBrandJoin = `LEFT JOIN LATERAL (
 SELECT r.id AS room_id,i.id AS institution_id,i.name AS institution_name,i.kind AS institution_kind,
 (r.id LIKE 'subgroup-%') AS subgroup_authorized,r.name AS subgroup_name,d.session AS subgroup_session
 FROM institution_room_messages m JOIN institution_rooms r ON r.id=m.room_id
 LEFT JOIN subgroup_details d ON d.room_id=r.id
 JOIN institutions i ON i.id=r.institution_id
 JOIN institution_room_members a ON a.room_id=r.id AND a.user_id=n.user_id
 WHERE n.kind='group' AND m.id=n.source_id AND NOT m.hidden AND r.active AND i.active AND a.active
 AND (r.id NOT LIKE 'subgroup-%' OR EXISTS (
 SELECT 1 FROM institution_rooms p JOIN institution_room_members pm ON pm.room_id=p.id
 WHERE p.institution_id=i.id AND p.community_group AND p.active AND pm.user_id=n.user_id AND pm.active))
 LIMIT 1
 ) brand ON true`;

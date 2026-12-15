// Operator-verified classifications only. Registration NRIC and self-joined rooms
// do not establish a child's age, guardianship or teacher credentials.
const normalize=v=>typeof v==='string'?v.trim().toLowerCase():'';
const validEmail=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const parse=(value,fallback)=>{try{return JSON.parse(value||'')}catch{return fallback}};
const bands=new Set(['child-under-6','child-6-9','child-10-12','teen-13-15','teen-16-17']);
export function friendPolicy(env=process.env){
 const adults=new Set((env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS||'').split(',').map(normalize).filter(validEmail));
 const raw=parse(env.SCHOOLDAY_VERIFIED_STUDENT_FRIEND_COHORTS,{});
 const students=new Map();
 if(raw&&typeof raw==='object'&&!Array.isArray(raw))for(const [email,band] of Object.entries(raw)){
  const e=normalize(email);if(validEmail(e)&&bands.has(band)){if(adults.has(e)){adults.delete(e);continue}students.set(e,band);}
 }
 const rawPairs=parse(env.SCHOOLDAY_VERIFIED_FRIEND_RELATIONSHIPS,[]);
 const pairs=new Map();
 if(Array.isArray(rawPairs))for(const p of rawPairs){
  const a=normalize(p?.adult),b=normalize(p?.student);
  if(adults.has(a)&&students.has(b)&&['guardian','teacher'].includes(p?.kind))pairs.set(a+'\0'+b,p.kind);
 }
 const classified=email=>adults.has(normalize(email))||students.has(normalize(email));
 return {adults,students,classified,decision(a,b){
  a=normalize(a);b=normalize(b);
  if(!a||a===b||!classified(a)||!classified(b))return 'deny';
  if(adults.has(a)&&adults.has(b))return 'allow';
  const relationship=pairs.get(a+'\0'+b)||pairs.get(b+'\0'+a);
  if(relationship==='guardian')return 'allow';
  if(relationship==='teacher'&&students.get(a)!=='child-under-6'&&students.get(b)!=='child-under-6')return 'shared-room';
  if(students.has(a)&&students.get(a)!=='child-under-6'&&students.get(a)===students.get(b))return 'shared-room';
  return 'deny';
 }};
}
export async function friendPairAllowed(db,one,a,b,policy=friendPolicy()){
 if(!a?.id||!b?.id||a.id===b.id)return false;
 const decision=policy.decision(a.email,b.email);
 if(decision==='allow')return true;
 if(decision!=='shared-room')return false;
 return !!(await one(db,`SELECT 1 AS allowed FROM institution_room_members a
 JOIN institution_room_members b ON b.room_id=a.room_id AND b.active
 JOIN institution_rooms r ON r.id=a.room_id AND r.active
 JOIN institutions i ON i.id=r.institution_id AND i.active
 WHERE a.user_id=$1 AND b.user_id=$2 AND a.active LIMIT 1`,[a.id,b.id]))?.allowed;
}

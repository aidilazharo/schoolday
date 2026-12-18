import type {Database} from 'sql.js';
import {accountById,channels,featureRows,nickname,points,feed,spaceMessages} from './database';
import {educationContextQuery} from './educationContext';

export function readDemoWorkspace(db:Database,account:string){
 const user=accountById(db,account);
 if(!user)return null;
 const eligibleRoles=new Set(user.roles.split(' + '));
 const contexts=featureRows(db,educationContextQuery,[user.id]).filter(row=>eligibleRoles.has(row[2]));
 return {
  user,nickname:nickname(db,user),points:points(db,user),contexts,
  age:Number(featureRows(db,"SELECT age FROM demographics WHERE user_id=?",[user.id])[0]?.[0]??0),
  chats:channels(db,user).map(channel=>({
   ...channel,
   last:featureRows(db,
    "SELECT p.body,p.created_at FROM wall_posts p JOIN memberships m ON m.channel_id=p.channel_id AND m.user_id=? WHERE p.channel_id=? ORDER BY p.created_at DESC,p.id DESC LIMIT 1",
    [user.id,channel.id])[0]??null,
  })),
 };
}

export function readDemoWall(db:Database,account:string,channel:string){
 const user=accountById(db,account);
 if(!user||!channels(db,user).some(c=>c.id===channel))return null;
 const support=channel.startsWith('support-');
 const posts=feed(db,user,channel);
 const banVotes=new Map<string,number>();
 return {
  posts:posts.map(post=>{
   if(!banVotes.has(post.authorId)){
    const count=featureRows(db,
     'SELECT count(DISTINCT voter) FROM eligible_ban_votes WHERE channel_id=? AND target=? AND round=1+COALESCE((SELECT MAX(round) FROM group_bans WHERE channel_id=? AND target=?),0)',
     [channel,post.authorId,channel,post.authorId])[0]?.[0];
    banVotes.set(post.authorId,Number(count??0));
   }
   const accepted=support?
    featureRows(db,'SELECT comment_id FROM support_acceptance WHERE post_id=?',[post.id])[0]?.[0]??null:
    null;
   return {...post,accepted,banVotes:banVotes.get(post.authorId)??0};
  }),
  drafts:spaceMessages(db,user,channel),
  balance:points(db,user),
  ban:featureRows(db,'SELECT ends_at FROM active_group_bans WHERE channel_id=? AND target=?',[channel,user.id])[0]?.[0]??null,
  eligibleAge:Number(featureRows(db,'SELECT age FROM demographics WHERE user_id=?',[user.id])[0]?.[0]??0)>=7,
 };
}

export function readDemoCalendar(db:Database,account:string,role:string){
 const user=accountById(db,account);
 if(!user||!user.roles.split(' + ').includes(role))return null;
 const args=[account,role];
 return {
  scopes:featureRows(db,"SELECT s.channel_id,c.title FROM calendar_scope_access s JOIN channels c ON c.id=s.channel_id WHERE s.user_id=? AND s.role=? AND s.role IN ('Teacher','School Admin') ORDER BY c.position",args),
  events:featureRows(db,"SELECT e.id,e.title,e.details,e.starts_at,e.ends_at,COALESCE(c.title,'Personal'),COALESCE(r.response,''),COALESCE(e.channel_id,'') FROM calendar_event_access a JOIN calendar_events e ON e.id=a.event_id LEFT JOIN channels c ON c.id=e.channel_id LEFT JOIN calendar_rsvps r ON r.event_id=e.id AND r.user_id=a.user_id WHERE a.user_id=? AND a.role=? ORDER BY e.starts_at,e.id",args),
 };
}

export function readDemoGroup(db:Database,account:string,channel:string){
 const members=featureRows(db,"SELECT u.id,u.name,COALESCE((SELECT group_concat(r.role,' + ') FROM roles r WHERE r.user_id=u.id),'Member'),CASE WHEN d.age>=18 THEN '1' ELSE '0' END FROM memberships m JOIN users u ON u.id=m.user_id LEFT JOIN demographics d ON d.user_id=u.id WHERE m.channel_id=? AND EXISTS(SELECT 1 FROM memberships access WHERE access.user_id=? AND access.channel_id=m.channel_id) ORDER BY u.name,u.id",[channel,account]);
 return {members};
}

export function readDemoGuardian(db:Database,account:string,child:string){
 const args=[account,child];
 return {
  policy:featureRows(db,"SELECT p.mask,p.minutes FROM gate_policies p JOIN family_links f ON f.child_id=p.child_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? ORDER BY p.rowid DESC LIMIT 1",args)[0]??null,
  institutions:featureRows(db,"SELECT DISTINCT e.institution,e.level FROM education_contexts e JOIN family_links f ON f.child_id=e.user_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? AND e.role='Student' ORDER BY e.institution,e.level",args),
  attendance:featureRows(db,"SELECT a.day FROM attendance_demo a JOIN family_links f ON f.child_id=a.student JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? ORDER BY a.day DESC LIMIT 5",args),
  completed:featureRows(db,"SELECT count(*) FROM quiz_attempts q JOIN family_links f ON f.child_id=q.user_id JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND f.child_id=? AND q.status='correct'",args)[0]?.[0]??'0',
 };
}

export function readDemoGate(db:Database,account:string){
 const user=accountById(db,account);
 if(!user)return null;
 return {
  question:featureRows(db,"SELECT q.prompt,q.a,q.b,q.c,q.d,q.correct,COALESCE(p.enabled,0),q.id FROM demographics d JOIN quiz_questions q ON d.age BETWEEN q.min_age AND q.max_age LEFT JOIN quiz_permissions p ON p.child_id=d.user_id WHERE d.user_id=? AND d.age<18 ORDER BY q.id LIMIT 1",[account])[0]??null,
  policy:featureRows(db,"SELECT id,mask,minutes FROM gate_policies WHERE child_id=? ORDER BY rowid DESC LIMIT 1",[account])[0]??null,
  expires:Number(featureRows(db,"SELECT g.created_at+p.minutes*60000 FROM gate_grants g JOIN gate_policies p ON p.id=g.policy_id WHERE g.child_id=? AND p.rowid=(SELECT MAX(rowid) FROM gate_policies WHERE child_id=g.child_id) ORDER BY g.rowid DESC LIMIT 1",[account,account])[0]?.[0]??0),
  points:points(db,user),
 };
}

export function readDemoDrafts(db:Database,account:string,kind:string){
 const user=accountById(db,account);
 if(!user||!user.roles.split(' + ').some(role=>role==='Teacher'||role==='School Admin'))return [];
 return featureRows(db,"SELECT id,title,details FROM workspace_drafts WHERE owner_id=? AND kind=? ORDER BY created_at DESC,id",[account,kind]);
}

const Q={"children":"SELECT u.id,u.name,d.age,p.balance,COALESCE(q.enabled,0) FROM family_links f JOIN users u ON u.id=f.child_id JOIN demographics d ON d.user_id=u.id JOIN points_accounts p ON p.user_id=u.id LEFT JOIN quiz_permissions q ON q.child_id=u.id JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=? AND d.age<18 ORDER BY d.age","parents":"SELECT u.name FROM family_links f JOIN users u ON u.id=f.parent_id WHERE f.child_id=? ORDER BY u.name","quiz":"SELECT q.id,q.prompt,q.a,q.b,q.c,q.d,COALESCE(t.status,''),CASE WHEN d.age<18 THEN COALESCE(p.enabled,0) ELSE 0 END FROM demographics d JOIN quiz_questions q ON d.age BETWEEN q.min_age AND q.max_age LEFT JOIN quiz_attempts t ON t.user_id=d.user_id AND t.question_id=q.id LEFT JOIN quiz_permissions p ON p.child_id=d.user_id WHERE d.user_id=? ORDER BY q.id","activity":"SELECT reason,delta FROM point_activity WHERE user_id=? ORDER BY created_at DESC,id DESC","requests":"SELECT r.actor,r.target,r.kind,r.status,u.name FROM identity_requests r JOIN users u ON u.id=CASE WHEN r.actor=? THEN r.target ELSE r.actor END WHERE r.actor=? OR r.target=?","avatar":"SELECT style FROM avatars WHERE user_id=?","token":"SELECT token FROM identity_tokens WHERE user_id=?","age":"SELECT age FROM demographics WHERE user_id=?","resolve":"SELECT user_id FROM identity_tokens WHERE token=?"};
export function readDemoFeatures(db:Database,account:string,guardianContext:boolean){
 const user=accountById(db,account);
 if(!user)return null;
 const own=[account],around=[account,account,account];
 const adults=featureRows(db,"SELECT f.parent_id,f.adult_id,u.name,COALESCE(c.status,'none') FROM adult_family_demo f JOIN users u ON u.id=CASE WHEN f.parent_id=? THEN f.adult_id ELSE f.parent_id END LEFT JOIN adult_consent_current c ON c.parent_id=f.parent_id AND c.adult_id=f.adult_id WHERE f.parent_id=? OR f.adult_id=? ORDER BY u.name",around)
  .filter(row=>row[0]!==account||guardianContext);
 return {
  adults:adults.map(row=>({row,institutions:row[0]===account&&row[3]==='approved'?
   featureRows(db,"SELECT DISTINCT institution,level FROM adult_shared_institutions WHERE parent_id=? AND adult_id=? ORDER BY institution,level",[row[0],row[1]]):[]})),
  children:guardianContext?featureRows(db,Q.children,own):[],
  parents:featureRows(db,Q.parents,own),
  quiz:featureRows(db,Q.quiz,own),
  age:Number(featureRows(db,Q.age,own)[0]?.[0]??0),
  balance:points(db,user),
  avatar:featureRows(db,Q.avatar,own)[0]?.[0]??'initials',
  token:featureRows(db,Q.token,own)[0]?.[0]??'',
  activity:featureRows(db,Q.activity,own),
  requests:featureRows(db,Q.requests,around),
 };
}

export function resolveDemoIdentity(db:Database,token:string){
 return /^[a-f0-9]{32}$/.test(token)?featureRows(db,Q.resolve,[token])[0]?.[0]??null:null;
}

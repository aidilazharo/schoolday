import {friendPolicy,friendPairAllowed} from './friend-policy.mjs';
const DAY=86400000;
const count=x=>{const n=Number(x);if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid menu count');return n;};
// Counts only, scoped to the same account and eligibility as the destination.
// No notification contents, peer names, links, or other account IDs leave here.
export async function menuNotificationCounts({pool,one,user,now,policy=friendPolicy()}){
 const id=user.id;
 const available=await one(pool,"SELECT to_regclass('public.notifications') IS NOT NULL AS notifications,to_regclass('public.tic_tac_toe_games') IS NOT NULL AS games,to_regclass('public.connect_contacts') IS NOT NULL AS contacts,to_regclass('public.connect_meetings') IS NOT NULL AS meetings",[]);
 const counts={};
 if(available?.notifications){
  const n=await one(pool,"SELECT count(*) AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL AND created>$2 AND kind IN ('private','group')",[id,now-30*DAY]);
  counts.Chats=count(n.n);
 }
 if(available?.games){
  const n=await one(pool,"SELECT count(*) AS n FROM (SELECT player_x,player_o,turn,result FROM tic_tac_toe_games WHERE player_x=$1 OR player_o=$1 ORDER BY updated DESC,id LIMIT 30) g WHERE player_o IS NOT NULL AND result IS NULL AND ((player_x=$1 AND turn='X') OR (player_o=$1 AND turn='O'))",[id]);
  counts.Games=count(n.n);
 }
 if(available?.contacts&&policy.classified(user.email)){
  // The same newest 200 contacts and shared-room policy as Connect > Contacts.
  const {rows}=await pool.query("SELECT c.requester_id=$1 AS outgoing,c.status,u.id AS peer_id,u.email AS peer_email FROM connect_contacts c JOIN users u ON u.id=CASE WHEN c.requester_id=$1 THEN c.recipient_id ELSE c.requester_id END WHERE (c.requester_id=$1 OR c.recipient_id=$1) AND (c.status='accepted' OR (c.status='pending' AND c.created>$2)) ORDER BY c.created DESC LIMIT 200",[id,now-30*DAY]);
  let incoming=0;
  for(const row of rows)if(row.status==='pending'&&row.outgoing===false&&await friendPairAllowed(pool,one,user,{id:row.peer_id,email:row.peer_email},policy))incoming++;
  counts.Friends=incoming;
 }
 if(available?.contacts&&available?.meetings&&policy.adults.has(user.email?.toLowerCase())){
  // Same adult/accepted-contact admission as the meetings destination; only
  // unexpired incoming invitations that the member can actually respond to.
  const n=await one(pool,"SELECT count(*) AS n FROM (SELECT m.organizer_id,m.status,m.starts,m.duration FROM connect_meetings m JOIN connect_contacts c ON c.id=m.contact_id AND c.status='accepted' JOIN users u ON u.id=CASE WHEN c.requester_id=$1 THEN c.recipient_id ELSE c.requester_id END WHERE (c.requester_id=$1 OR c.recipient_id=$1) AND lower(u.email)=ANY($2::text[]) AND m.starts+m.duration*60000>$4 ORDER BY m.starts LIMIT 100) m WHERE m.organizer_id<>$1 AND m.status='pending' AND m.starts+m.duration*60000>$3",[id,[...policy.adults],now,now-7*DAY]);
  counts.Calls=count(n.n);
 }
 return counts;
}

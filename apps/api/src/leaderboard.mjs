import {createHmac} from 'node:crypto';
const root='/v1/auth/awards/leaderboard';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const query=`WITH participants AS (
 SELECT u.id,u.welcome_points FROM users u
), quiz AS (
 SELECT q.user_id,sum(q.delta) AS points FROM startup_quiz_attempts q JOIN participants p ON p.id=q.user_id GROUP BY q.user_id
), game AS (
 SELECT player,sum(delta) AS points FROM (
 SELECT player_x AS player,CASE result WHEN 'X' THEN 1 WHEN 'O' THEN -1 ELSE 0 END AS delta FROM tic_tac_toe_games WHERE result IS NOT NULL
 UNION ALL SELECT player_o,CASE result WHEN 'O' THEN 1 WHEN 'X' THEN -1 ELSE 0 END FROM tic_tac_toe_games WHERE result IS NOT NULL
 ) g JOIN participants p ON p.id=g.player GROUP BY player
), ranked AS (
 SELECT p.id,p.welcome_points+COALESCE(q.points,0)+COALESCE(g.points,0) AS points
 FROM participants p LEFT JOIN quiz q ON q.user_id=p.id LEFT JOIN game g ON g.player=p.id
), selected AS (
 SELECT *,row_number() OVER(ORDER BY points DESC,id) AS rank FROM ranked
)
SELECT s.id,s.points,s.rank FROM selected s WHERE `;
 // Session-scoped opaque identifiers prevent public ranking entries exposing user IDs.
export function rankingView(r,viewerId,sessionKey){
 const hex=createHmac('sha256',sessionKey).update('schoolday-rank:'+r.id).digest('hex').slice(0,32);
 const id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 return {id,fullName:r.id===viewerId?'You':'Member '+Number(r.rank),points:Number(r.points),rank:Number(r.rank),institutions:[]};
}
export async function leaderboardRoute({path,req,res,user,pool,one,body,rate,send,fail,clock,currentDigest}){
 const id=user.id;
 if(typeof currentDigest!=='string'||!currentDigest)fail(503,'Rankings unavailable');
 const top=async()=>{const {rows}=await pool.query(query+'s.rank<=5 ORDER BY s.rank');return rows.map(r=>rankingView(r,id,currentDigest));};
 const ready=await one(pool,"SELECT to_regclass('leaderboard_members') IS NOT NULL AS ready",[]);
 if(!ready?.ready)fail(503,'Rankings require database migration 010');
 if(path===root&&req.method==='GET'){
  await rate('rank:read:'+id,120);
  return send(res,200,{leaders:await top(),enabled:true,automatic:true});
 }
 if(path===root+'/visibility'&&req.method==='POST'){
  await rate('rank:visibility:'+id,20);
  const b=await body(req);
  if(typeof b?.enabled!=='boolean')fail(400,'Choose whether to share your profile');
  // Legacy clients may still submit this action. It cannot change automatic anonymous participation.
  return send(res,200,{enabled:true,automatic:true});
 }
 const prefix=root+'/profile/';
 if(req.method==='GET'&&path.startsWith(prefix)){
  await rate('rank:profile:'+id,120);
  const target=path.slice(prefix.length);
  if(!uuid.test(target))fail(404,'Profile unavailable');
  const profile=(await top()).find(r=>r.id===target);
  if(!profile)fail(404,'Profile unavailable');
  return send(res,200,{profile});
 }
 fail(404,'Ranking action unavailable');
}

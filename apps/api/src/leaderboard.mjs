const root='/v1/auth/awards/leaderboard';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const query=`WITH participants AS (
 SELECT u.id,u.name,u.welcome_points FROM users u JOIN leaderboard_members l ON l.user_id=u.id WHERE l.enabled
), quiz AS (
 SELECT q.user_id,sum(q.delta) AS points FROM startup_quiz_attempts q JOIN participants p ON p.id=q.user_id GROUP BY q.user_id
), game AS (
 SELECT player,sum(delta) AS points FROM (
 SELECT player_x AS player,CASE result WHEN 'X' THEN 1 WHEN 'O' THEN -1 ELSE 0 END AS delta FROM tic_tac_toe_games WHERE result IS NOT NULL
 UNION ALL SELECT player_o,CASE result WHEN 'O' THEN 1 WHEN 'X' THEN -1 ELSE 0 END FROM tic_tac_toe_games WHERE result IS NOT NULL
 ) g JOIN participants p ON p.id=g.player GROUP BY player
), ranked AS (
 SELECT p.id,p.name,p.welcome_points+COALESCE(q.points,0)+COALESCE(g.points,0) AS points
 FROM participants p LEFT JOIN quiz q ON q.user_id=p.id LEFT JOIN game g ON g.player=p.id
), selected AS (
 SELECT *,row_number() OVER(ORDER BY points DESC,id) AS rank FROM ranked
)
SELECT s.*,ARRAY(SELECT DISTINCT i.name FROM institution_room_members m JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id
 WHERE m.user_id=s.id AND m.active AND r.active AND i.active ORDER BY i.name LIMIT 100) AS institutions
FROM selected s WHERE `;
const view=r=>({id:r.id,fullName:r.name,points:Number(r.points),rank:Number(r.rank),institutions:r.institutions});
export async function leaderboardRoute({path,req,res,user,pool,one,body,rate,send,fail,clock}){
 const id=user.id;
 const ready=await one(pool,"SELECT to_regclass('leaderboard_members') IS NOT NULL AS ready",[]);
 if(!ready?.ready)fail(503,'Rankings require database migration 010');
 if(path===root&&req.method==='GET'){
  await rate('rank:read:'+id,120);
  const {rows}=await pool.query(query+'s.rank<=5 ORDER BY s.rank');
  const own=await one(pool,'SELECT enabled FROM leaderboard_members WHERE user_id=$1',[id]);
  return send(res,200,{leaders:rows.map(view),enabled:own?.enabled===true});
 }
 if(path===root+'/visibility'&&req.method==='POST'){
  await rate('rank:visibility:'+id,20);
  const b=await body(req);
  if(typeof b?.enabled!=='boolean')fail(400,'Choose whether to share your profile');
  await pool.query('INSERT INTO leaderboard_members(user_id,enabled,updated) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled,updated=excluded.updated',[id,b.enabled,clock()]);
  return send(res,200,{enabled:b.enabled});
 }
 const prefix=root+'/profile/';
 if(req.method==='GET'&&path.startsWith(prefix)){
  await rate('rank:profile:'+id,120);
  const target=path.slice(prefix.length);
  if(!uuid.test(target))fail(404,'Profile unavailable');
  const r=await one(pool,query+'s.id=$1',[target]);
  if(!r)fail(404,'Profile unavailable');
  return send(res,200,{profile:view(r)});
 }
 fail(404,'Ranking action unavailable');
}

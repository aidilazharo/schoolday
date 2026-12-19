// Shared allowlist of non-monetary point events. Purchases and sandbox credits
// deliberately have no place in this query. Only the user ID is parameterized.
export function activityPointEvents({games=true,quiz=true,forUser=false}={}){
 const only=column=>forUser?' AND '+column+'=$1':'';
 const queries=[];
 if(games)queries.push(`SELECT id AS user_id,'welcome' AS kind,'welcome' AS id,welcome_points AS delta,created
  FROM users WHERE welcome_points>0${only('id')}`);
 if(quiz)queries.push(`SELECT user_id,'quiz',slot::text,delta,created FROM startup_quiz_attempts WHERE TRUE${only('user_id')}`);
 if(games)for(const mark of ['X','O']){
  const column='player_'+mark.toLowerCase();
  queries.push(`SELECT ${column},'game',id,CASE result WHEN '${mark}' THEN 1 WHEN 'draw' THEN 0 ELSE -1 END,updated
   FROM tic_tac_toe_games WHERE result IS NOT NULL${only(column)}`);
 }
 return queries.join(' UNION ALL ');
}
